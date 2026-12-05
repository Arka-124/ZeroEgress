/**
 * Visual comparison of two rendered pages: pixels that differ are painted over a faded copy
 * of the newer page (red where ink was removed, green where it was added).
 */
import type { RgbaImage } from './imageCodecs.ts';

export interface PixelDiff {
  image: RgbaImage;
  /** Pixels that differ, as a share of the page (0–1). */
  ratio: number;
  changed: number;
}

const lum = (d: Uint8Array | Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Both images must have the same size (render both pages at the same width). */
export function diffImages(a: RgbaImage, b: RgbaImage, threshold = 48): PixelDiff {
  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  const out = new Uint8ClampedArray(width * height * 4);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      const o = (y * width + x) * 4;
      const la = lum(a.data, ia);
      const lb = lum(b.data, ib);
      const d = Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2]);
      if (d > threshold) {
        changed++;
        // Darker in the new page = added; lighter = removed.
        if (lb < la) [out[o], out[o + 1], out[o + 2]] = [22, 163, 74];
        else [out[o], out[o + 1], out[o + 2]] = [220, 38, 38];
      } else {
        const faded = 255 - (255 - lb) * 0.25;
        out[o] = out[o + 1] = out[o + 2] = faded;
      }
      out[o + 3] = 255;
    }
  }
  // Size differences count as changed area.
  const total = Math.max(a.width * a.height, b.width * b.height);
  changed += total - width * height;
  return { image: { width, height, data: out }, ratio: total ? changed / total : 0, changed };
}
