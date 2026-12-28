import {
  BASE_URL,
  findChrome,
  freshDbPath,
  gotoReady,
  seedDemoDb,
  signIn,
  startServer,
  stopServer,
  waitForHydration,
} from "./common.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const dbPath = freshDbPath("logout-appearance");
await seedDemoDb(dbPath);
const server = await startServer(dbPath);
let browser;
try {
  browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const context = await browser.newContext({ viewport: { width: 1536, height: 850 } });
  await context.addInitScript(() => localStorage.setItem("nirbandha:guide-seen-v1", "1"));
  const page = await signIn(context, "candidate");
  await gotoReady(page, `${BASE_URL}/dashboard`);
  await page.evaluate(() => {
    const key = "accesspath:state:v5";
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({
      ...saved, theme: "dark", highContrast: true, liveCaptions: true,
      activePreset: "blind",
    }));
  });
  await gotoReady(page, `${BASE_URL}/dashboard`);
  await page.waitForFunction(() => document.documentElement.classList.contains("hc"));
  const captions = page.getByRole("region", { name: "Real-time Subtitles and Audio Captions" });
  await captions.waitFor({ state: "visible" });
  const guideClose = page.getByRole("button", { name: /Close the guide|No thanks/i }).first();
  if (await guideClose.count()) await guideClose.click().catch(() => {});
  await page.locator('button[aria-label^="Account menu"]').click();
  await page.getByRole("menuitem", { name: /sign out/i }).click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await waitForHydration(page);
  await page.locator('.auth-stage-page[data-auth-theme="sand"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("hc")), false);
  assert.match(
    await page.locator(".auth-stage-page").evaluate((el) => getComputedStyle(el).backgroundImage),
    /emerald-reference-landscape\.webp/,
  );
  assert.equal(await captions.count(), 0);
  await gotoReady(page, `${BASE_URL}/dashboard`);
  await page.waitForURL(/\/login/);
  console.log("PASS: logout clears dashboard contrast and idle captions, restores artwork, and invalidates session");
} finally {
  await browser?.close();
  await stopServer(server);
}
