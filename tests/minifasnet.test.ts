import { describe, expect, it } from "vitest";
import { PAD_SIZE, faceBoxFromMesh, padInput, scaledCrop, softmax } from "../src/lib/face/minifasnet";

describe("MiniFASNet preprocessing", () => {
  it("matches upstream crop scaling and stays inside the frame", () => {
    expect(scaledCrop(480, 640, [106, 147, 207, 213], 2.7)).toEqual({ left: 0, top: 7, right: 479, bottom: 499 });
  });
  it("outputs planar BGR in the 0-255 range", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) rgba.set([10, 20, 200, 255], i * 4);
    const out = padInput(rgba, 4, { left: 0, top: 0, right: 3, bottom: 3 });
    const plane = PAD_SIZE * PAD_SIZE;
    expect([out[0], out[plane], out[2 * plane]]).toEqual([200, 20, 10]);
  });
  it("rejects an empty mesh and normalises scores", () => {
    expect(faceBoxFromMesh([])).toBeNull();
    expect(softmax([1, 1, 1])).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });
});
