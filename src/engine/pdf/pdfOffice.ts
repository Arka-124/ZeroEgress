import type { PageText } from './pdfText.ts';
import { compactColumns, pageToRows, type Cell } from './pdfIntel.ts';
import type { ParsedWorkbook } from '../spreadsheet/spreadsheetService.ts';

/* ================================================================== PDF → Excel */

export type XlsxLayout = 'sheet-per-page' | 'single-sheet';

/** Turns page text into workbook rows: tables are rebuilt from column positions. */
export function pagesToWorkbook(pages: PageText[], layout: XlsxLayout): ParsedWorkbook {
  const sheets: Record<string, Cell[][]> = {};
  const sheetNames: string[] = [];
  if (layout === 'single-sheet') {
    const rows: Cell[][] = [];
    pages.forEach((page, i) => {
      const pageRows = compactColumns(pageToRows(page));
      if (i > 0 && pageRows.length) rows.push([]);
      rows.push(...pageRows);
    });
    sheetNames.push('Document');
    sheets.Document = rows;
  } else {
    for (const page of pages) {
      const name = `Page ${page.pageNumber}`;
      sheetNames.push(name);
      sheets[name] = compactColumns(pageToRows(page));
    }
  }
  return { sheetNames, sheets };
}

export async function pdfToXlsx(
  bytes: Uint8Array,
  opts: { layout?: XlsxLayout; onProgress?: (ratio: number) => void; extract?: (b: Uint8Array) => Promise<PageText[]> } = {}
): Promise<Blob> {
  const extract = opts.extract ?? (async (b: Uint8Array) => (await import('./pdfText.ts')).extractPdfText(b, (r) => opts.onProgress?.(r * 0.7)));
  const pages = await extract(bytes);
  if (!pages.some((p) => p.lines.length)) {
    throw new Error('This PDF has no text layer (it is probably scanned). Run OCR on it first, then convert.');
  }
  const { buildXlsxBlob } = await import('../spreadsheet/spreadsheetService.ts');
  const blob = await buildXlsxBlob(pagesToWorkbook(pages, opts.layout ?? 'sheet-per-page'));
  opts.onProgress?.(1);
  return blob;
}

/* ================================================================== rendering helpers (browser) */

export type RasterFormat = 'png' | 'jpeg' | 'webp';

export interface RenderedPage {
  pageNumber: number;
  blob: Blob;
  widthPx: number;
  heightPx: number;
  /** Visible page size in points. */
  widthPt: number;
  heightPt: number;
}

function toGrayscale(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(img, 0, 0);
}

/** Renders pages to image files. `pages` is 1-based; default all. */
export async function renderPdfPages(
  bytes: Uint8Array,
  opts: { dpi: number; format: RasterFormat; quality?: number; pages?: number[]; grayscale?: boolean; onProgress?: (ratio: number) => void }
): Promise<RenderedPage[]> {
  const { openPdf, renderLoadedPage, canvasToBlob } = await import('./pdfjs.ts');
  const pdf = await openPdf(bytes);
  const list = opts.pages?.length ? opts.pages.filter((n) => n >= 1 && n <= pdf.numPages) : Array.from({ length: pdf.numPages }, (_, i) => i + 1);
  const out: RenderedPage[] = [];
  for (let i = 0; i < list.length; i++) {
    const page = await pdf.getPage(list[i]);
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(opts.dpi / 72, 8000 / Math.max(viewport.width, viewport.height));
    const canvas = await renderLoadedPage(page, scale, '#ffffff');
    if (opts.grayscale) toGrayscale(canvas);
    const mime = opts.format === 'jpeg' ? 'image/jpeg' : opts.format === 'webp' ? 'image/webp' : 'image/png';
    const blob = await canvasToBlob(canvas, mime, opts.quality ?? 0.9);
    out.push({ pageNumber: list[i], blob, widthPx: canvas.width, heightPx: canvas.height, widthPt: viewport.width, heightPt: viewport.height });
    canvas.width = canvas.height = 0;
    opts.onProgress?.((i + 1) / list.length);
  }
  return out;
}

/**
 * Re-draws every page as an image: flattens forms, annotations and layers, removes the text
 * layer, and with `grayscale` converts colour. Used by Flatten, Grayscale and Repair.
 */
export async function rasterizePdf(
  bytes: Uint8Array,
  opts: { dpi?: number; quality?: number; grayscale?: boolean; onProgress?: (ratio: number) => void } = {}
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const rendered = await renderPdfPages(bytes, {
    dpi: opts.dpi ?? 150,
    format: 'jpeg',
    quality: opts.quality ?? 0.85,
    grayscale: opts.grayscale,
    onProgress: (r) => opts.onProgress?.(r * 0.9),
  });
  const doc = await PDFDocument.create();
  for (const page of rendered) {
    const img = await doc.embedJpg(new Uint8Array(await page.blob.arrayBuffer()));
    const p = doc.addPage([page.widthPt, page.heightPt]);
    p.drawImage(img, { x: 0, y: 0, width: page.widthPt, height: page.heightPt });
  }
  doc.setProducer('ZeroEgress (local, offline)');
  opts.onProgress?.(1);
  return doc.save();
}

/* ================================================================== PDF → PowerPoint */

/**
 * One slide per page, sized like the page, with the page as a sharp image. The page's text
 * goes into the speaker notes, so the deck stays searchable and the words are easy to reuse.
 */
export async function pdfToPptx(bytes: Uint8Array, opts: { dpi?: number; notes?: boolean; onProgress?: (ratio: number) => void } = {}): Promise<Blob> {
  const rendered = await renderPdfPages(bytes, { dpi: opts.dpi ?? 150, format: 'png', onProgress: (r) => opts.onProgress?.(r * 0.7) });
  let texts: string[] = [];
  if (opts.notes ?? true) {
    const { extractPdfText } = await import('./pdfText.ts');
    texts = (await extractPdfText(bytes)).map((p) => p.lines.map((l) => l.text).join('\n'));
  }
  const PptxGenJS = (await import('pptxgenjs')).default;
  const deck = new PptxGenJS();
  const first = rendered[0];
  if (!first) throw new Error('The PDF has no pages.');
  const inches = (pt: number) => pt / 72;
  deck.defineLayout({ name: 'PDF', width: inches(first.widthPt), height: inches(first.heightPt) });
  deck.layout = 'PDF';
  for (const page of rendered) {
    const slide = deck.addSlide();
    const dataUrl = await blobToDataUrl(page.blob);
    // Pages of a different shape are fitted inside the slide, centred.
    const sw = inches(first.widthPt);
    const sh = inches(first.heightPt);
    const fit = Math.min(sw / inches(page.widthPt), sh / inches(page.heightPt));
    const w = inches(page.widthPt) * fit;
    const h = inches(page.heightPt) * fit;
    slide.addImage({ data: dataUrl, x: (sw - w) / 2, y: (sh - h) / 2, w, h });
    const note = texts[page.pageNumber - 1];
    if (note) slide.addNotes(note);
  }
  const out = (await deck.write({ outputType: 'blob' })) as Blob;
  opts.onProgress?.(1);
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
  });
}
