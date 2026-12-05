/**
 * Upload presets for exam forms, government portals and visa/passport photos: pixel size,
 * file-size window and format. Limits come from the published notices we know of, and
 * notices change, so every preset is editable and the UI asks people to check theirs.
 */

export type PresetKind = 'photo' | 'signature' | 'thumb' | 'document';

export interface FormPreset {
  id: string;
  group: string;
  label: string;
  kind: PresetKind;
  /** Exact output size in pixels (centre-cropped to fit). Omit for "any size within limits". */
  width?: number;
  height?: number;
  /** Square output whose side may be anywhere in this range. */
  squareMin?: number;
  squareMax?: number;
  minKB?: number;
  maxKB: number;
  format: 'jpg' | 'pdf';
  note?: string;
}

const P = (p: FormPreset) => p;

export const FORM_PRESETS: FormPreset[] = [
  // Indian exams
  P({ id: 'ssc-photo', group: 'SSC', label: 'SSC photo', kind: 'photo', width: 140, height: 180, minKB: 20, maxKB: 50, format: 'jpg', note: '3.5 × 4.5 cm' }),
  P({ id: 'ssc-sign', group: 'SSC', label: 'SSC signature', kind: 'signature', width: 160, height: 80, minKB: 10, maxKB: 20, format: 'jpg', note: '4 × 2 cm' }),
  P({ id: 'upsc-photo', group: 'UPSC', label: 'UPSC photo', kind: 'photo', squareMin: 350, squareMax: 1000, minKB: 20, maxKB: 300, format: 'jpg' }),
  P({ id: 'upsc-sign', group: 'UPSC', label: 'UPSC signature', kind: 'signature', squareMin: 350, squareMax: 1000, minKB: 20, maxKB: 300, format: 'jpg' }),
  P({ id: 'ibps-photo', group: 'IBPS / SBI', label: 'Bank exam photo', kind: 'photo', width: 200, height: 230, minKB: 20, maxKB: 50, format: 'jpg' }),
  P({ id: 'ibps-sign', group: 'IBPS / SBI', label: 'Bank exam signature', kind: 'signature', width: 140, height: 60, minKB: 10, maxKB: 20, format: 'jpg' }),
  P({ id: 'ibps-thumb', group: 'IBPS / SBI', label: 'Left thumb impression', kind: 'thumb', width: 240, height: 240, minKB: 20, maxKB: 50, format: 'jpg' }),
  P({ id: 'ibps-decl', group: 'IBPS / SBI', label: 'Handwritten declaration', kind: 'document', width: 800, height: 400, minKB: 50, maxKB: 100, format: 'jpg' }),
  P({ id: 'neet-photo', group: 'NEET / JEE (NTA)', label: 'NTA passport photo', kind: 'photo', minKB: 10, maxKB: 200, format: 'jpg' }),
  P({ id: 'neet-sign', group: 'NEET / JEE (NTA)', label: 'NTA signature', kind: 'signature', minKB: 4, maxKB: 30, format: 'jpg' }),
  P({ id: 'nta-doc', group: 'NEET / JEE (NTA)', label: 'Category / PwD certificate', kind: 'document', minKB: 50, maxKB: 300, format: 'pdf' }),
  // Visa and passport
  P({ id: 'in-evisa', group: 'Visa & passport', label: 'India e-Visa photo', kind: 'photo', squareMin: 350, squareMax: 1000, minKB: 10, maxKB: 1000, format: 'jpg' }),
  P({ id: 'us-visa', group: 'Visa & passport', label: 'US visa / passport photo', kind: 'photo', squareMin: 600, squareMax: 1200, maxKB: 240, format: 'jpg', note: '2 × 2 in' }),
  P({ id: 'schengen', group: 'Visa & passport', label: 'Schengen visa photo', kind: 'photo', width: 413, height: 531, maxKB: 500, format: 'jpg', note: '35 × 45 mm at 300 dpi' }),
  P({ id: 'uk-passport', group: 'Visa & passport', label: 'UK passport (digital)', kind: 'photo', width: 600, height: 750, minKB: 50, maxKB: 10_000, format: 'jpg' }),
  // Portals
  P({ id: 'portal-200', group: 'Government portals', label: 'Document ≤ 200 KB', kind: 'document', maxKB: 200, format: 'pdf' }),
  P({ id: 'portal-500', group: 'Government portals', label: 'Document ≤ 500 KB', kind: 'document', maxKB: 500, format: 'pdf' }),
  P({ id: 'portal-1mb', group: 'Government portals', label: 'Document ≤ 1 MB', kind: 'document', maxKB: 1024, format: 'pdf' }),
  P({ id: 'portal-2mb', group: 'Government portals', label: 'Document ≤ 2 MB', kind: 'document', maxKB: 2048, format: 'pdf' }),
  P({ id: 'photo-50', group: 'Government portals', label: 'Photo ≤ 50 KB', kind: 'photo', maxKB: 50, format: 'jpg' }),
  P({ id: 'sign-20', group: 'Government portals', label: 'Signature ≤ 20 KB', kind: 'signature', maxKB: 20, format: 'jpg' }),
];

export const PRESET_GROUPS = [...new Set(FORM_PRESETS.map((p) => p.group))];

export function describePreset(p: FormPreset): string {
  const size = p.width && p.height ? `${p.width}×${p.height} px` : p.squareMin ? `square ${p.squareMin}–${p.squareMax} px` : 'any size';
  const kb = p.minKB ? `${p.minKB}–${p.maxKB} KB` : `up to ${p.maxKB >= 1024 ? `${+(p.maxKB / 1024).toFixed(1)} MB` : `${p.maxKB} KB`}`;
  return `${p.format.toUpperCase()} · ${size} · ${kb}${p.note ? ` · ${p.note}` : ''}`;
}

/**
 * Finds the highest quality whose output fits under maxBytes (binary search over 0.2–0.95).
 * Returns null when even the lowest quality is too big.
 */
export async function searchQuality(encode: (quality: number) => Promise<Blob>, maxBytes: number): Promise<{ blob: Blob; quality: number } | null> {
  const top = await encode(0.95);
  if (top.size <= maxBytes) return { blob: top, quality: 0.95 };
  let lo = 0.2;
  let hi = 0.95;
  const bottom = await encode(lo);
  if (bottom.size > maxBytes) return null;
  let best = { blob: bottom, quality: lo };
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    const b = await encode(mid);
    if (b.size <= maxBytes) {
      best = { blob: b, quality: mid };
      lo = mid;
    } else hi = mid;
  }
  return best;
}

/**
 * Portals that demand a minimum size reject small, clean JPEGs. A JPEG comment segment
 * (ignored by every viewer) pads the file up to the minimum without touching the picture.
 */
export function padJpeg(bytes: Uint8Array, minBytes: number): Uint8Array {
  if (bytes.length >= minBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const segments: Uint8Array[] = [];
  let missing = minBytes - bytes.length;
  while (missing > 0) {
    const payload = Math.min(65533, Math.max(1, missing - 4));
    const seg = new Uint8Array(4 + payload);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg[2] = (payload + 2) >> 8;
    seg[3] = (payload + 2) & 0xff;
    seg.fill(0x20, 4);
    segments.push(seg);
    missing -= seg.length;
  }
  const total = bytes.length + segments.reduce((n, s) => n + s.length, 0);
  const out = new Uint8Array(total);
  out.set(bytes.subarray(0, 2), 0);
  let at = 2;
  for (const s of segments) {
    out.set(s, at);
    at += s.length;
  }
  out.set(bytes.subarray(2), at);
  return out;
}

/** Target pixel box for a preset given the source size: exact, square-in-range, or unchanged. */
export function targetBox(p: Pick<FormPreset, 'width' | 'height' | 'squareMin' | 'squareMax'>, srcW: number, srcH: number): { width: number; height: number; crop: boolean } {
  if (p.width && p.height) return { width: p.width, height: p.height, crop: true };
  if (p.squareMin && p.squareMax) {
    const side = Math.max(p.squareMin, Math.min(p.squareMax, Math.min(srcW, srcH)));
    return { width: side, height: side, crop: true };
  }
  const longest = Math.max(srcW, srcH);
  const scale = longest > 2400 ? 2400 / longest : 1;
  return { width: Math.round(srcW * scale), height: Math.round(srcH * scale), crop: false };
}
