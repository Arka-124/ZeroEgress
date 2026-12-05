import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rotateAndSkewTextDegreesAndTranslate,
  setFontAndSize,
  setTextRenderingMode,
  showText,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { toWinAnsi } from '../document/pdfLayout.ts';
import { visualFrame } from './pdfPageOps.ts';

/**
 * Real on-device OCR: each page is rendered, recognised by Tesseract (WebAssembly, language
 * data served from this origin) and given an invisible text layer placed over each word, so
 * the PDF becomes searchable and selectable while looking exactly the same.
 */

export type OcrLanguage = 'eng' | 'spa' | 'fra' | 'deu';

export const OCR_LANGUAGES: { id: OcrLanguage; label: string }[] = [
  { id: 'eng', label: 'English' },
  { id: 'spa', label: 'Spanish' },
  { id: 'fra', label: 'French' },
  { id: 'deu', label: 'German' },
];

export interface OcrWord {
  text: string;
  /** Pixel box in the rendered image, origin top-left. */
  bbox: { x0: number; y0: number; x1: number; y1: number };
  confidence: number;
}

export interface OcrPage {
  pageNumber: number;
  text: string;
  confidence: number;
  words: OcrWord[];
  /** True when the page already had a text layer and was left as it was. */
  skipped?: boolean;
}

export interface OcrResult {
  pdf: Uint8Array;
  text: string;
  pages: OcrPage[];
  /** Mean word confidence over recognised pages, 0–100. */
  confidence: number;
}

export interface OcrProgress {
  ratio: number;
  status: string;
}

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;

export async function createOcrWorker(languages: OcrLanguage[], onStatus?: (status: string, progress: number) => void): Promise<TesseractWorker> {
  const [{ createWorker }, { default: workerPath }, { default: corePath }] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-lstm.wasm.js?url'),
  ]);
  return createWorker(languages.join('+'), 1, {
    workerPath,
    corePath,
    langPath: `${window.location.origin}/tessdata`,
    logger: (m: { status: string; progress: number }) => onStatus?.(m.status, m.progress ?? 0),
  });
}

interface TesseractBlocks {
  paragraphs?: { lines?: { words?: { text: string; confidence: number; bbox: OcrWord['bbox'] }[] }[] }[];
}

export function wordsFromBlocks(blocks: TesseractBlocks[] | null | undefined): OcrWord[] {
  const words: OcrWord[] = [];
  for (const block of blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const w of line.words ?? []) {
          if (w.text.trim()) words.push({ text: w.text.trim(), bbox: w.bbox, confidence: w.confidence });
        }
      }
    }
  }
  return words;
}

/**
 * Draws each word as invisible text (rendering mode 3, no transparency, so PDF/A-safe)
 * over its pixel box. `pxPerPt` converts image pixels to points; boxes are in the page's
 * visual orientation, so rotated pages work.
 */
export function addInvisibleWords(page: PDFPage, font: PDFFont, words: OcrWord[], pxPerPt: number): number {
  const frame = visualFrame(page);
  const fontKey = page.node.newFontDictionary(font.name, font.ref);
  let drawn = 0;
  for (const w of words) {
    const text = toWinAnsi(w.text).replace(/\?+/g, (q) => (w.text.includes('?') ? q : '')).trim();
    if (!text) continue;
    const left = w.bbox.x0 / pxPerPt;
    const right = w.bbox.x1 / pxPerPt;
    const bottom = w.bbox.y1 / pxPerPt;
    const height = Math.max(1, (w.bbox.y1 - w.bbox.y0) / pxPerPt);
    const unit = font.widthOfTextAtSize(text, 1);
    let size = unit > 0 ? (right - left) / unit : height;
    size = Math.min(Math.max(size, height * 0.5), height * 1.6);
    if (!Number.isFinite(size) || size <= 0) continue;
    const baseline = frame.height - bottom + height * 0.18;
    const p = frame.toUser(left, baseline);
    page.pushOperators(
      pushGraphicsState(),
      beginText(),
      setFontAndSize(fontKey, size),
      setTextRenderingMode(TextRenderingMode.Invisible),
      rotateAndSkewTextDegreesAndTranslate(frame.rotation, 0, 0, p.x, p.y),
      showText(font.encodeText(`${text} `)),
      endText(),
      popGraphicsState()
    );
    drawn++;
  }
  return drawn;
}

export interface OcrPdfOptions {
  languages: OcrLanguage[];
  /** Render resolution for recognition. 200–300 dpi suits most scans. */
  dpi?: number;
  /** Leave pages that already have text alone (default true). */
  skipPagesWithText?: boolean;
  onProgress?: (p: OcrProgress) => void;
}

export async function ocrPdfDocument(input: Uint8Array, opts: OcrPdfOptions): Promise<OcrResult> {
  const { openPdf, renderLoadedPage } = await import('./pdfjs.ts');
  const { loadPdf } = await import('./pdfPageOps.ts');
  const dpi = opts.dpi ?? 250;
  const skip = opts.skipPagesWithText ?? true;
  const report = (ratio: number, status: string) => opts.onProgress?.({ ratio, status });

  const doc = await loadPdf(input);
  const pdf = await openPdf(input);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  report(0.02, 'Loading the OCR engine…');
  const worker = await createOcrWorker(opts.languages, (status) => {
    if (status.startsWith('loading')) report(0.05, 'Loading language data (stored on this device)…');
  });

  const pages: OcrPage[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const base = (n - 1) / pdf.numPages;
      const span = 1 / pdf.numPages;
      const page = await pdf.getPage(n);
      if (skip) {
        const content = await page.getTextContent();
        const existing = content.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim();
        if (existing.length > 20) {
          pages.push({ pageNumber: n, text: existing, confidence: 100, words: [], skipped: true });
          report(0.08 + (base + span) * 0.88, `Page ${n} already has text — kept as it is`);
          continue;
        }
      }
      report(0.08 + base * 0.88, `Rendering page ${n} of ${pdf.numPages}…`);
      const [w, h] = [page.view[2] - page.view[0], page.view[3] - page.view[1]];
      const scale = Math.min(dpi / 72, 7000 / Math.max(w, h));
      const canvas = await renderLoadedPage(page, scale);
      report(0.08 + (base + span * 0.3) * 0.88, `Reading text on page ${n} of ${pdf.numPages}…`);
      const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
      canvas.width = canvas.height = 0;
      const words = wordsFromBlocks(data.blocks as TesseractBlocks[] | null);
      addInvisibleWords(doc.getPage(n - 1), font, words, scale);
      pages.push({ pageNumber: n, text: data.text.trim(), confidence: Math.round(data.confidence), words });
    }
  } finally {
    await worker.terminate().catch(() => undefined);
  }

  report(0.97, 'Saving the searchable PDF…');
  const recognised = pages.filter((p) => !p.skipped);
  const confidence = recognised.length ? Math.round(recognised.reduce((s, p) => s + p.confidence, 0) / recognised.length) : 100;
  const pdfBytes = await doc.save();
  report(1, 'Done');
  return {
    pdf: pdfBytes,
    text: pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n'),
    pages,
    confidence,
  };
}

/** Assumed scan resolution for photos and image files: 150 px per inch. */
const IMAGE_PX_PER_PT = 150 / 72;

/** Recognises images (scans, photos) and builds one searchable PDF page per image. */
export async function ocrImagesToPdf(images: Blob[], opts: Omit<OcrPdfOptions, 'skipPagesWithText' | 'dpi'>): Promise<OcrResult> {
  const report = (ratio: number, status: string) => opts.onProgress?.({ ratio, status });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  report(0.02, 'Loading the OCR engine…');
  const worker = await createOcrWorker(opts.languages);
  const pages: OcrPage[] = [];
  try {
    for (let i = 0; i < images.length; i++) {
      report(0.05 + (i / images.length) * 0.9, `Reading image ${i + 1} of ${images.length}…`);
      const bitmap = await createImageBitmap(images[i]);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
      const jpeg = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), 'image/jpeg', 0.9)
      );
      const img = await doc.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
      const page = doc.addPage([canvas.width / IMAGE_PX_PER_PT, canvas.height / IMAGE_PX_PER_PT]);
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      const words = wordsFromBlocks(data.blocks as TesseractBlocks[] | null);
      addInvisibleWords(page, font, words, IMAGE_PX_PER_PT);
      pages.push({ pageNumber: i + 1, text: data.text.trim(), confidence: Math.round(data.confidence), words });
      canvas.width = canvas.height = 0;
    }
  } finally {
    await worker.terminate().catch(() => undefined);
  }
  const confidence = pages.length ? Math.round(pages.reduce((s, p) => s + p.confidence, 0) / pages.length) : 0;
  report(1, 'Done');
  return {
    pdf: await doc.save(),
    text: pages.map((p) => (images.length > 1 ? `--- Image ${p.pageNumber} ---\n${p.text}` : p.text)).join('\n\n'),
    pages,
    confidence,
  };
}
