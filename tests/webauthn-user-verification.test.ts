import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Source-level guard: passkeys must require the OS to verify the person.
describe("passkey user verification", () => {
  const source = readFileSync("src/lib/webauthn.server.ts", "utf8");
  it("is required at registration and sign-in", () => {
    expect(source).not.toContain('userVerification: "preferred"');
    expect(source).not.toContain("requireUserVerification: false");
    expect(source.match(/requireUserVerification: true/g)).toHaveLength(2);
  });
});
