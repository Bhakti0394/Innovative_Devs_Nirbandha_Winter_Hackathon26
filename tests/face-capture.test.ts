import { describe, expect, it } from "vitest";
import { averageEmbedding, evaluateCapture, captureComplete, matchesCapture, passiveEvidence, readAttempts, recordFailure, LOCKOUT_MS, captureProgress, verificationBudgetExpired, VERIFICATION_REFINEMENT_MS, VERIFICATION_REFINEMENT_FRAMES, withFaceTimeout, type CaptureSample } from "../src/lib/face/face-capture";

const real = [0.05, 0.9, 0.05], fake = [0.05, 0.1, 0.85];
const samples = (embedding: number[], count = 8, pad?: number[]): CaptureSample[] =>
  Array.from({ length: count }, (_, i) => ({ embedding, blinking: false, pad, capturedAt: i * 300 }));

describe("face capture rules", () => {
  it("requires eight samples and two seconds, with no required blink or head turn", () => {
    expect(captureComplete(samples([1, 0], 7), 2100)).toBe(false);
    expect(captureComplete(samples([1, 0]), 1999)).toBe(false);
    expect(captureComplete(samples([1, 0]), 2000)).toBe(true);
  });
  it("averages valid samples and rejects invalid data", () => {
    expect(averageEmbedding(samples([2, 0]))).toEqual([1, 0]);
    expect(averageEmbedding(samples([0, 0]))).toBeNull();
    expect(averageEmbedding(samples([NaN, 1]))).toBeNull();
    expect(averageEmbedding(samples([1, 0], 7))).toBeNull();
  });
  it("matches a whole capture and three consecutive supporting frames", () => {
    expect(matchesCapture(samples([1, 0]), [1, 0])).toBe(true);
    expect(matchesCapture(samples([0, 1]), [1, 0])).toBe(false);
    const alternating = Array.from({ length: 8 }, (_, i) => ({ embedding: i % 2 ? [1, 0] : [0, 1], blinking: false }));
    expect(matchesCapture(alternating, [1, 0], 0.6)).toBe(false);
  });
  it("needs enough frames scored as real", () => {
    expect(passiveEvidence(samples([1, 0], 8, real)).positive).toBe(true);
    expect(passiveEvidence(samples([1, 0], 8, fake)).positive).toBe(false);
    expect(passiveEvidence(samples([1, 0])).positive).toBe(false);
    expect(passiveEvidence(samples([1, 0], 7, real)).positive).toBe(false);
    expect(passiveEvidence([...samples([1, 0], 7, real), ...samples([1, 0], 3, fake)]).positive).toBe(false);
  });
  it("requires liveness and identity together", () => {
    expect(evaluateCapture(samples([1, 0], 8, real), [1, 0])).toBe("ready");
    expect(evaluateCapture(samples([1, 0], 8, real), [0, 1])).toBe("identity");
    expect(evaluateCapture(samples([1, 0], 8, fake), [1, 0])).toBe("liveness");
    const mixed = samples([1, 0], 8, real).map((x, i) => ({ ...x, embedding: i % 2 ? [1, 0] : [0, 1] }));
    expect(evaluateCapture(mixed)).toBe("quality");
    expect(verificationBudgetExpired(1_000, 1_000 + VERIFICATION_REFINEMENT_MS, 0)).toBe(true);
    expect(verificationBudgetExpired(1_000, 1_001, VERIFICATION_REFINEMENT_FRAMES)).toBe(true);
    expect(captureProgress(16, 3_450)).toBe(100);
  });
  it("times out stalled scanner operations and passes through resolved results", async () => {
    expect(await withFaceTimeout(Promise.resolve("ready"), 100)).toBe("ready");
    await expect(withFaceTimeout(new Promise<never>(() => {}), 10)).rejects.toThrow("Face scanner timed out.");
  });
  it("pauses after three failed attempts, keeps the pause and resets after expiry", () => {
    let state = { failures: 0, until: 0 };
    state = recordFailure(state, 100);
    expect(state.failures).toBe(1);
    state = recordFailure(state, 200);
    state = recordFailure(state, 300);
    expect(state.until).toBe(300 + LOCKOUT_MS);
    expect(recordFailure(state, 301)).toEqual(state);
    expect(readAttempts(JSON.stringify(state), state.until + 1)).toEqual({ failures: 0, until: 0 });
    expect(readAttempts("invalid", 0)).toEqual({ failures: 0, until: 0 });
  });
});
