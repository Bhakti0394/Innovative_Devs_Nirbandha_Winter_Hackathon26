import vm from "node:vm";
import { describe, it, expect } from "vitest";
import {
  DEFAULT_VISUAL_SETTINGS,
  LOGIN_APPEARANCE_MIGRATION_KEY,
  VISUAL_SETTINGS_STORAGE_KEY,
  buildPreHydrationVisualScript,
  resetSignedOutAppearance,
  resolveThemeChange,
  resolveToggleTheme,
  sanitizeVisualSettings,
} from "@/lib/visual-settings";
import { parseVoiceCommand } from "@/lib/voice/command-parser";

describe("Visual settings pre-paint initialization and theme switching", () => {
  it("sanitizes corrupted or out-of-range localStorage visual settings safely", () => {
    expect(sanitizeVisualSettings(null)).toEqual(DEFAULT_VISUAL_SETTINGS);
    expect(sanitizeVisualSettings(["invalid"])).toEqual(DEFAULT_VISUAL_SETTINGS);

    const sanitized = sanitizeVisualSettings({
      theme: "sepia",
      highContrast: "yes",
      fontSize: "giant",
      motion: 123,
      dyslexiaFont: true,
      lineSpacing: "ultra",
      reducedDistraction: "true",
      activePreset: "unknown",
    });

    expect(sanitized).toEqual({
      theme: "light",
      highContrast: false,
      fontSize: "medium",
      motion: "normal",
      dyslexiaFont: true,
      lineSpacing: "normal",
      reducedDistraction: false,
      activePreset: "custom",
    });
  });

  it("exits high-contrast (.hc) when selecting light mode without resetting unrelated accessibility prefs", () => {
    const exitedFromBlind = resolveThemeChange(
      { theme: "light", highContrast: true, activePreset: "blind" },
      "light",
    );
    expect(exitedFromBlind).toEqual({
      theme: "light",
      highContrast: false,
      activePreset: "custom",
    });

    const exitedFromCognitiveHc = resolveThemeChange(
      { theme: "dark", highContrast: true, activePreset: "cognitive" },
      "light",
    );
    expect(exitedFromCognitiveHc).toEqual({
      theme: "light",
      highContrast: false,
      activePreset: "cognitive",
    });
  });

  it("treats high-contrast black background as visually dark when toggling theme", () => {
    const fromHcLight = resolveToggleTheme({
      theme: "light",
      highContrast: true,
      activePreset: "blind",
    });
    expect(fromHcLight).toEqual({
      theme: "light",
      highContrast: false,
      activePreset: "custom",
    });

    const fromLightToDark = resolveToggleTheme({
      theme: "light",
      highContrast: false,
      activePreset: "cognitive",
    });
    expect(fromLightToDark).toEqual({
      theme: "dark",
      highContrast: false,
      activePreset: "cognitive",
    });
  });

  it("applies saved theme, high-contrast, font-size, and dyslexia settings synchronously before paint", () => {
    const classes = new Set<string>();
    const dataset: Record<string, string> = {};
    const storage = new Map<string, string>([
      [
        VISUAL_SETTINGS_STORAGE_KEY,
        JSON.stringify({
          theme: "dark",
          highContrast: true,
          fontSize: "x-large",
          motion: "reduced",
          dyslexiaFont: true,
          lineSpacing: "loose",
          reducedDistraction: true,
        }),
      ],
    ]);

    const sandbox = {
      window: {
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
        },
      },
      document: {
        documentElement: {
          dataset,
          classList: {
            toggle: (cls: string, force: boolean) => {
              if (force) classes.add(cls);
              else classes.delete(cls);
            },
          },
        },
      },
    };

    vm.runInNewContext(buildPreHydrationVisualScript(), sandbox);

    expect(classes.has("dark")).toBe(true);
    expect(classes.has("hc")).toBe(true);
    expect(dataset["fontSize"]).toBe("x-large");
    expect(dataset["motion"]).toBe("reduced");
    expect(dataset["dyslexia"]).toBe("true");
    expect(dataset["lineSpacing"]).toBe("loose");
    expect(dataset["reducedDistraction"]).toBe("true");
  });

  it("migrates old dashboard appearance on the first direct login visit, before paint", () => {
    const classes = new Set<string>();
    const storage = new Map<string, string>([
      [VISUAL_SETTINGS_STORAGE_KEY, JSON.stringify({
        theme: "dark", highContrast: true, liveCaptions: true, activePreset: "blind",
        fontSize: "large", motion: "reduced", savedJobs: ["job-1"],
      })],
      ["face-enrollment", "preserve"],
    ]);
    const sandbox = {
      window: {
        location: { pathname: "/login" },
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => { storage.set(k, v); },
        },
      },
      document: {
        documentElement: {
          dataset: {},
          classList: {
            toggle: (cls: string, force: boolean) => {
              if (force) classes.add(cls);
              else classes.delete(cls);
            },
          },
        },
      },
    };
    vm.runInNewContext(buildPreHydrationVisualScript(), sandbox);
    expect(classes.has("hc")).toBe(false);
    expect(classes.has("dark")).toBe(false);
    expect(JSON.parse(storage.get(VISUAL_SETTINGS_STORAGE_KEY)!)).toMatchObject({
      theme: "light", highContrast: false, liveCaptions: false, activePreset: "custom",
      fontSize: "large", motion: "reduced", savedJobs: ["job-1"],
    });
    expect(storage.get("face-enrollment")).toBe("preserve");
    expect(storage.get(LOGIN_APPEARANCE_MIGRATION_KEY)).toBe("1");

    // A deliberate contrast choice made on the entrance must still survive refresh.
    storage.set(VISUAL_SETTINGS_STORAGE_KEY, JSON.stringify({
      theme: "dark", highContrast: true, liveCaptions: true,
    }));
    vm.runInNewContext(buildPreHydrationVisualScript(), sandbox);
    expect(classes.has("hc")).toBe(true);
  });

  it("ignores malformed JSON in pre-paint script without throwing", () => {
    const classes = new Set<string>();
    const dataset: Record<string, string> = {};
    const sandbox = {
      window: {
        localStorage: {
          getItem: () => "{not-valid-json",
        },
      },
      document: {
        documentElement: {
          dataset,
          classList: {
            toggle: (cls: string, force: boolean) => {
              if (force) classes.add(cls);
              else classes.delete(cls);
            },
          },
        },
      },
    };

    expect(() => vm.runInNewContext(buildPreHydrationVisualScript(), sandbox)).not.toThrow();
    expect(classes.size).toBe(0);
  });

  it("restores the illustrated login palette on sign-out without removing unrelated settings", () => {
    const storage = new Map<string, string>();
    const prefs = {
      theme: "dark",
      highContrast: true,
      liveCaptions: true,
      activePreset: "blind",
      fontSize: "large",
      motion: "reduced",
      savedJobs: ["job-1"],
      gestureConfig: { enabled: false, dwellMs: 900 },
    };
    storage.set(VISUAL_SETTINGS_STORAGE_KEY, JSON.stringify(prefs));
    resetSignedOutAppearance({
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => { storage.set(key, value); },
    });
    const updated = JSON.parse(storage.get(VISUAL_SETTINGS_STORAGE_KEY)!);
    expect(updated).toEqual({
      ...prefs,
      theme: "light",
      highContrast: false,
      liveCaptions: false,
      activePreset: "custom",
    });
    expect(sanitizeVisualSettings(updated).highContrast).toBe(false);
  });

  it("treats malformed or unavailable storage as a best-effort reset", () => {
    expect(() => resetSignedOutAppearance({
      getItem: () => "{invalid",
      setItem: () => { throw new Error("unexpected write"); },
    })).not.toThrow();
    expect(() => resetSignedOutAppearance({
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    })).not.toThrow();
  });

  it("parses explicit light mode and dark mode voice commands cleanly", () => {
    const light = parseVoiceCommand("Hey Janvi, light mode");
    expect(light?.type).toBe("toggle_theme");
    expect(light?.payload).toBe("light");

    const dark = parseVoiceCommand("Hey Janvi, dark mode");
    expect(dark?.type).toBe("toggle_theme");
    expect(dark?.payload).toBe("dark");
  });
});

