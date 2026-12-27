import { cosineSimilarity, FACE_MATCH_THRESHOLD } from "./face-match";

export const CAPTURE_FRAMES = 8;
export const CAPTURE_MS = 2_000;
export const CAPTURE_INTERVAL_MS = 220;
export const CAPTURE_WINDOW_LIMIT = 16;
export const STEP_TIMEOUT_MS = 25_000;
/** A complete capture gets a short, bounded opportunity to replace weak frames. */
export const VERIFICATION_REFINEMENT_MS = 4_500;
export const VERIFICATION_REFINEMENT_FRAMES = CAPTURE_WINDOW_LIMIT;
export const FACE_MODEL_TIMEOUT_MS = 20_000;
export const FACE_FRAME_TIMEOUT_MS = 6_000;

/** Time out only read-only model operations; never pretend to cancel account creation. */
export async function withFaceTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Face scanner timed out.")), timeoutMs);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

export function verificationBudgetExpired(startedAt: number | null, now: number, extraFrames: number) {
  return startedAt !== null && (now - startedAt >= VERIFICATION_REFINEMENT_MS || extraFrames >= VERIFICATION_REFINEMENT_FRAMES);
}

/** Capture percentage is not an authentication percentage. */
export function captureProgress(sampleCount: number, elapsed: number) {
  return Math.floor(100 * Math.max(0, Math.min(sampleCount / CAPTURE_FRAMES, elapsed / CAPTURE_MS, 1)));
}
export const LOCKOUT_MS = 10 * 60_000;

export type CaptureSample = {
  embedding: number[];
  pad?: number[] | undefined;
  blinking: boolean;
  center?: { x: number; y: number } | undefined;
  capturedAt?: number | undefined;
};

export function averageEmbedding(samples: readonly CaptureSample[]): number[] | null {
  const size = samples[0]?.embedding.length ?? 0;
  if (!size || samples.length < CAPTURE_FRAMES || samples.some((sample) =>
    sample.embedding.length !== size || sample.embedding.some((value) => !Number.isFinite(value)) ||
    !sample.embedding.some((value) => value !== 0))) return null;
  const mean = Array.from({ length: size }, (_, i) =>
    samples.reduce((sum, sample) => sum + sample.embedding[i]!, 0) / samples.length);
  const magnitude = Math.hypot(...mean);
  return magnitude > 0 && Number.isFinite(magnitude) ? mean.map((v) => v / magnitude) : null;
}

export function captureComplete(samples: readonly CaptureSample[], elapsed: number) {
  return samples.length >= CAPTURE_FRAMES && elapsed >= CAPTURE_MS;
}

/** Log-only unless explicitly enabled after testing on a real camera. */
export const PAD_ENFORCED = import.meta.env["VITE_FACE_PAD_ENFORCE"] === "true";

/** Upstream's rule is "class 1 has the highest probability". We require it for the
 * window average and for at least 75% of frames. */
const isReal = (p: readonly number[]) => p[1]! > p[0]! && p[1]! > p[2]!;
const validPad = (p: number[] | undefined): p is number[] =>
  !!p && p.length === 3 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
export function passiveEvidence(samples: readonly CaptureSample[]) {
  const scores = samples.map((sample) => sample.pad).filter(validPad);
  const mean = [0, 1, 2].map((i) => scores.reduce((sum, p) => sum + p[i]!, 0) / (scores.length || 1));
  const realFrames = scores.filter(isReal).length;
  const positive = scores.length >= CAPTURE_FRAMES && scores.length >= Math.ceil(samples.length * 0.8) &&
    isReal(mean) && realFrames >= Math.ceil(scores.length * 0.75);
  return { positive, average: scores.length ? mean[1]! : null, scoreCount: scores.length, realFrames };
}

export function matchesCapture(samples: readonly CaptureSample[], template: readonly number[], threshold = FACE_MATCH_THRESHOLD) {
  const mean = averageEmbedding(samples);
  if (!mean || cosineSimilarity(mean, template) < threshold) return false;
  // Require three consecutive frames, not a single favorable frame.
  let consecutive = 0;
  for (const sample of samples) {
    consecutive = cosineSimilarity(sample.embedding, template) >= threshold ? consecutive + 1 : 0;
    if (consecutive >= 3) return true;
  }
  return false;
}

/** A rolling window must be long enough, live, and internally consistent.
 * A temporary poor frame can be replaced rather than failing enrollment immediately. */
export function evaluateCapture(samples: readonly CaptureSample[], expected?: readonly number[]) {
  const elapsed = (samples.at(-1)?.capturedAt ?? 0) - (samples[0]?.capturedAt ?? 0);
  if (!captureComplete(samples, elapsed)) return "collecting" as const;
  const evidence = passiveEvidence(samples);
  if (!evidence.positive) return "liveness" as const;
  const mean = averageEmbedding(samples);
  if (!mean) return "quality" as const;
  // Anchor to an actual frame rather than only an average of potentially different faces.
  const consistent = samples.some(anchor => samples.filter(sample =>
    cosineSimilarity(sample.embedding, anchor.embedding) >= FACE_MATCH_THRESHOLD).length >= Math.ceil(samples.length * 0.8));
  if (!consistent || !matchesCapture(samples, mean)) return "quality" as const;
  if (expected && !matchesCapture(samples, expected)) return "identity" as const;
  return "ready" as const;
}

export type AttemptState = { failures: number; until: number };
export function recordFailure(state: AttemptState, now: number): AttemptState {
  if (state.until > now) return state;
  const failures = (state.until ? 0 : state.failures) + 1;
  return failures >= 3 ? { failures: 3, until: now + LOCKOUT_MS } : { failures, until: 0 };
}

export function readAttempts(raw: string | null, now: number): AttemptState {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<AttemptState> | null;
    if (!value || !Number.isInteger(value.failures) || typeof value.until !== "number" ||
      !Number.isFinite(value.until) || value.until < 0 || (value.failures ?? -1) < 0 || (value.failures ?? 4) > 3) return { failures: 0, until: 0 };
    if (value.until && value.until <= now) return { failures: 0, until: 0 };
    return { failures: value.failures!, until: value.until };
  } catch { return { failures: 0, until: 0 }; }
}
