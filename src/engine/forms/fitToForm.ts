/**
 * Makes a photo, signature or document meet an upload form's rules: exact pixel size,
 * format and a file-size window. Browser only (canvas + pdf.js).
 */
import { padJpeg, searchQuality, targetBox, type FormPreset } from './formPresets';

export interface FitResult {
  blob: Blob;
  name: string;
  width?: number;
  height?: number;
  pages?: number;
  quality?: number;
  /** Things the person should know: padding, rasterised pages, limits not reached. */
  notes: string[];
  /** True when the result is inside the preset's size window. */
  fits: boolean;
}

type Rules = Pick<FormPreset, 'width' | 'height' | 'squareMin' | 'squareMax' | 'minKB' | 'maxKB' | 'format' | 'kind'>;

const KB = 1024;
const baseName = (n: string) => n.replace(/\.[^/.]+$/, '');
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

const jpegBlob = (canvas: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode JPEG.'))), 'image/jpeg', q));

async function sourceCanvas(file: File): Promise<HTMLCanvasElement> {
  if (isPdf(file)) {
    const { openPdf, renderPageToCanvas } = await import('../pdf/pdfjs.ts');
    const pdf = await openPdf(await file.arrayBuffer());
    const canvas = await renderPageToCanvas(pdf, 1, 2);
    await pdf.cleanup();
    return canvas;
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`Could not read ${file.name} as an image.`);
  });
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  c.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return c;
}

/** Draws src into a w×h canvas: photos are centre-cropped, signatures and documents are fitted on white. */
function frame(src: HTMLCanvasElement, w: number, h: number, crop: boolean, kind: Rules['kind']): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  const cover = crop && kind === 'photo';
  const scale = cover ? Math.max(w / src.width, h / src.height) : Math.min(w / src.width, h / src.height);
  const dw = src.width * scale;
  const dh = src.height * scale;
  // Photos keep a little more of the top, where faces usually are.
  const dy = cover ? Math.min(0, (h - dh) * 0.35) : (h - dh) / 2;
  ctx.drawImage(src, (w - dw) / 2, dy, dw, dh);
  return out;
}

async function fitImage(file: File, rules: Rules): Promise<FitResult> {
  const notes: string[] = [];
  const src = await sourceCanvas(file);
  const box = targetBox(rules, src.width, src.height);
  let canvas = frame(src, box.width, box.height, box.crop, rules.kind);
  const max = rules.maxKB * KB;
  let found = await searchQuality((q) => jpegBlob(canvas, q), max);
  // Free-size presets may shrink the picture until it fits.
  for (let i = 0; !found && !box.crop && i < 10; i++) {
    canvas = frame(canvas, Math.max(16, Math.round(canvas.width * 0.8)), Math.max(16, Math.round(canvas.height * 0.8)), false, rules.kind);
    found = await searchQuality((q) => jpegBlob(canvas, q), max);
  }
  let blob = found?.blob ?? (await jpegBlob(canvas, 0.2));
  if (!found) notes.push(`Even at the lowest quality this is ${Math.round(blob.size / KB)} KB, above the ${rules.maxKB} KB limit.`);
  if (rules.minKB && blob.size < rules.minKB * KB) {
    blob = new Blob([padJpeg(new Uint8Array(await blob.arrayBuffer()), Math.min(rules.minKB * KB + 512, max)) as BlobPart], { type: 'image/jpeg' });
    notes.push(`Padded to ${rules.minKB} KB with an invisible comment, because the form rejects smaller files.`);
  }
  if (found && found.quality < 0.45) notes.push('Quality had to drop a lot to fit. Check the face or signature is still clear.');
  const fits = blob.size <= max && (!rules.minKB || blob.size >= rules.minKB * KB);
  return { blob, name: `${baseName(file.name)}-${canvas.width}x${canvas.height}.jpg`, width: canvas.width, height: canvas.height, quality: found?.quality, notes, fits };
}

async function imagesToPdf(jpegs: { bytes: Uint8Array; width: number; height: number }[]): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for (const j of jpegs) {
    const img = await pdf.embedJpg(j.bytes);
    // Pages at 150 dpi-ish so A4 scans come out A4.
    const w = (j.width * 72) / 150;
    const h = (j.height * 72) / 150;
    pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return pdf.save({ useObjectStreams: true });
}

async function fitPdf(file: File, rules: Rules): Promise<FitResult> {
  const max = rules.maxKB * KB;
  const notes: string[] = [];
  const name = `${baseName(file.name)}-${rules.maxKB >= 1024 ? `${+(rules.maxKB / 1024).toFixed(1)}MB` : `${rules.maxKB}KB`}.pdf`;
  if (!isPdf(file)) {
    // A photo of a document: one page at the best quality that fits.
    const src = await sourceCanvas(file);
    const scale = Math.min(1, 1754 / Math.max(src.width, src.height));
    const canvas = frame(src, Math.round(src.width * scale), Math.round(src.height * scale), false, 'document');
    const found = await searchQuality(async (q) => new Blob([(await imagesToPdf([{ bytes: new Uint8Array(await (await jpegBlob(canvas, q)).arrayBuffer()), width: canvas.width, height: canvas.height }])) as BlobPart]), max);
    const blob = found?.blob ?? new Blob([(await imagesToPdf([{ bytes: new Uint8Array(await (await jpegBlob(canvas, 0.2)).arrayBuffer()), width: canvas.width, height: canvas.height }])) as BlobPart]);
    return { blob: new Blob([blob], { type: 'application/pdf' }), name, pages: 1, notes, fits: blob.size <= max };
  }
  if (file.size <= max) return { blob: file, name, notes: ['Already under the limit, so it is unchanged.'], fits: !rules.minKB || file.size >= rules.minKB * KB };

  const { compressPdf } = await import('../pdf/pdfCompressor.ts');
  for (const preset of ['quality', 'balanced', 'max'] as const) {
    const r = await compressPdf(file, { preset, stripMetadata: true });
    if (r.blob.size <= max) return { blob: r.blob, name, notes, fits: true };
  }

  // Last resort: re-draw every page as a JPEG, smaller each round, until it fits.
  const { openPdf, renderPageToCanvas } = await import('../pdf/pdfjs.ts');
  const doc = await openPdf(await file.arrayBuffer());
  let best: Uint8Array | null = null;
  try {
    for (const [scale, q] of [[1.5, 0.7], [1.25, 0.55], [1, 0.45], [0.85, 0.35], [0.7, 0.3], [0.55, 0.25]] as const) {
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const c = await renderPageToCanvas(doc, n, scale);
        pages.push({ bytes: new Uint8Array(await (await jpegBlob(c, q)).arrayBuffer()), width: c.width * (150 / 72 / scale), height: c.height * (150 / 72 / scale) });
        c.width = c.height = 0;
      }
      best = await imagesToPdf(pages);
      if (best.length <= max) break;
    }
  } finally {
    await doc.cleanup();
  }
  notes.push('Pages were turned into images to reach the size, so text can no longer be selected. Run OCR on the result if you need that.');
  const blob = new Blob([best as BlobPart], { type: 'application/pdf' });
  if (blob.size > max) notes.push(`The smallest version is ${Math.round(blob.size / KB)} KB, still above ${rules.maxKB} KB. Try removing pages.`);
  return { blob, name, pages: doc.numPages, notes, fits: blob.size <= max };
}

export async function fitToForm(file: File, rules: Rules): Promise<FitResult> {
  return rules.format === 'pdf' ? fitPdf(file, rules) : fitImage(file, rules);
}
