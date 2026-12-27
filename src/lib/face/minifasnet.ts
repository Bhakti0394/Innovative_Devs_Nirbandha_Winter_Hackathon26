/** MiniFASNet preprocessing and scoring. Pure functions; see public/models/minifasnet/README.md. */
export const PAD_SIZE = 80;
export const PAD_REAL_CLASS = 1;
export const PAD_MODELS = [
  { file: "minifasnet-v2-2.7.onnx", scale: 2.7 },
  { file: "minifasnet-v1se-4.0.onnx", scale: 4.0 },
] as const;

export type Box = [number, number, number, number];

/** The models expect a tight detector box. Derive it from the face mesh, sized to
 * match upstream's RetinaFace box (Human's own box is a much larger square). */
export function faceBoxFromMesh(mesh: readonly (readonly (number | undefined)[])[]): Box | null {
  const xs = mesh.map((p) => p[0]!).filter(Number.isFinite);
  const ys = mesh.map((p) => p[1]!).filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (!(w > 0 && h > 0)) return null;
  const cx = Math.min(...xs) + w / 2;
  const cy = Math.min(...ys) + h / 2 + 0.035 * h;
  const bw = w * 1.14;
  const bh = h * 1.01;
  return [cx - bw / 2, cy - bh / 2, bw, bh];
}

/** Port of upstream CropImage._get_new_box: returns inclusive corner coordinates. */
export function scaledCrop(width: number, height: number, box: Box, requested: number) {
  const [x, y, w, h] = box.map(Math.trunc) as Box;
  const scale = Math.min((height - 1) / h, (width - 1) / w, requested);
  const nw = w * scale, nh = h * scale;
  let left = x + w / 2 - nw / 2, top = y + h / 2 - nh / 2;
  let right = left + nw, bottom = top + nh;
  if (left < 0) { right -= left; left = 0; }
  if (top < 0) { bottom -= top; top = 0; }
  if (right > width - 1) { left -= right - width + 1; right = width - 1; }
  if (bottom > height - 1) { top -= bottom - height + 1; bottom = height - 1; }
  return { left: Math.trunc(left), top: Math.trunc(top), right: Math.trunc(right), bottom: Math.trunc(bottom) };
}

/** Bilinear resize matching OpenCV INTER_LINEAR, to planar BGR float32 (0-255). */
export function padInput(rgba: ArrayLike<number>, width: number, crop: ReturnType<typeof scaledCrop>): Float32Array {
  const sw = crop.right - crop.left + 1, sh = crop.bottom - crop.top + 1;
  const out = new Float32Array(3 * PAD_SIZE * PAD_SIZE);
  const axis = (i: number, size: number) => {
    const s = Math.min(size - 1, Math.max(0, (i + 0.5) * (size / PAD_SIZE) - 0.5));
    const a = Math.floor(s);
    return [a, Math.min(size - 1, a + 1), s - a] as const;
  };
  for (let dy = 0; dy < PAD_SIZE; dy++) {
    const [y0, y1, fy] = axis(dy, sh);
    for (let dx = 0; dx < PAD_SIZE; dx++) {
      const [x0, x1, fx] = axis(dx, sw);
      const at = (x: number, y: number, c: number) => rgba[((crop.top + y) * width + crop.left + x) * 4 + c]!;
      for (let channel = 0; channel < 3; channel++) {
        const c = 2 - channel; // RGB to BGR
        const top = at(x0, y0, c) * (1 - fx) + at(x1, y0, c) * fx;
        const bottom = at(x0, y1, c) * (1 - fx) + at(x1, y1, c) * fx;
        out[(channel * PAD_SIZE + dy) * PAD_SIZE + dx] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  return out;
}

export function softmax(logits: ArrayLike<number>): number[] {
  const values = Array.from(logits);
  const max = Math.max(...values);
  const exp = values.map((v) => Math.exp(v - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((v) => v / sum);
}
