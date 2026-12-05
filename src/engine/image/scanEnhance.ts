/**
 * Clean-up filters for photographed documents ("Scan to PDF"). Pure functions on RGBA
 * pixels, so they run the same in the browser, the desktop app and tests.
 */
import type { RgbaImage } from './imageCodecs.ts';

export type ScanFilter = 'none' | 'document' | 'gray' | 'bw';

const luminance = (d: Uint8Array | Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

function histogram(img: RgbaImage): Uint32Array {
  const h = new Uint32Array(256);
  for (let i = 0; i < img.data.length; i += 4) h[Math.round(luminance(img.data, i))]++;
  return h;
}

/** The levels below and above which `fraction` of the pixels fall. */
export function percentiles(hist: Uint32Array, fraction: number): [number, number] {
  const total = hist.reduce((a, b) => a + b, 0);
  const cut = total * fraction;
  let lo = 0;
  for (let acc = 0; lo < 255 && acc + hist[lo] <= cut; lo++) acc += hist[lo];
  let hi = 255;
  for (let acc = 0; hi > 0 && acc + hist[hi] <= cut; hi--) acc += hist[hi];
  return hi > lo ? [lo, hi] : [0, 255];
}

/** Otsu's method: the grey level that best separates ink from paper. */
export function otsuThreshold(hist: Uint32Array): number {
  const total = hist.reduce((a, b) => a + b, 0);
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (!weightB) continue;
    const weightF = total - weightB;
    if (!weightF) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Returns a new image; the input is not changed. */
export function enhanceScan(img: RgbaImage, filter: ScanFilter): RgbaImage {
  if (filter === 'none') return img;
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  const hist = histogram(img);

  if (filter === 'bw') {
    const t = otsuThreshold(hist);
    for (let i = 0; i < src.length; i += 4) {
      const v = luminance(src, i) > t ? 255 : 0;
      out[i] = out[i + 1] = out[i + 2] = v;
      out[i + 3] = 255;
    }
    return { width: img.width, height: img.height, data: out };
  }

  // Stretch the levels so paper becomes white and ink dark; "document" also lifts the
  // paper tone a little more, which removes shadows and the grey cast of phone photos.
  const [lo, hi] = percentiles(hist, filter === 'document' ? 0.01 : 0.002);
  const range = hi - lo;
  const lift = filter === 'document' ? 0.88 : 1;
  for (let i = 0; i < src.length; i += 4) {
    const y = luminance(src, i);
    let v = Math.min(1, Math.max(0, (y - lo) / range));
    v = Math.min(1, v / lift);
    const g = Math.round(v * 255);
    out[i] = out[i + 1] = out[i + 2] = g;
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}
