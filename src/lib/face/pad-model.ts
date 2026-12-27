/** Loads MiniFASNet locally. No frame leaves the device. */
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { PAD_MODELS, PAD_SIZE, faceBoxFromMesh, padInput, scaledCrop, softmax } from "./minifasnet";

export async function loadPadModel() {
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  ort.env.wasm.numThreads = 1;
  const sessions = await Promise.all(PAD_MODELS.map(async (model) => ({
    scale: model.scale,
    session: await ort.InferenceSession.create("/models/minifasnet/" + model.file),
  })));
  /** Returns the averaged [class0, real, class2] probabilities. */
  return async (frame: HTMLCanvasElement, mesh: readonly (readonly (number | undefined)[])[]): Promise<number[] | undefined> => {
    const box = faceBoxFromMesh(mesh);
    const context = frame.getContext("2d");
    if (!box || !context) return undefined;
    const pixels = context.getImageData(0, 0, frame.width, frame.height).data;
    const total = [0, 0, 0];
    for (const { scale, session } of sessions) {
      const input = padInput(pixels, frame.width, scaledCrop(frame.width, frame.height, box, scale));
      const output = await session.run({ input: new ort.Tensor("float32", input, [1, 3, PAD_SIZE, PAD_SIZE]) });
      const logits = output["logits"]?.data as Float32Array | undefined;
      if (!logits || logits.length !== 3 || !logits.every(Number.isFinite)) return undefined;
      softmax(logits).forEach((p, i) => { total[i]! += p / sessions.length; });
    }
    return total;
  };
}
