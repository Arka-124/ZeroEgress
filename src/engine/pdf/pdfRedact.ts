import { PDFDocument } from 'pdf-lib';
import type { PageText, PositionedText } from './pdfText.ts';
import { detectPii, PII_LABELS, type PiiType } from './pdfIntel.ts';

/**
 * Verified redaction.
 *
 * 1. Matches (search terms and/or detected personal data) are located from the text layer.
 * 2. Every page with a match is re-drawn as an image with solid boxes burned in, so the
 *    words underneath are gone, not merely covered. Pages without matches stay untouched.
 * 3. The result is read back and searched again; the report says whether anything survived.
 */

export interface RedactionTarget {
  terms: string[];
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Personal-data detectors to apply as well. */
  pii?: PiiType[];
}

/** A rectangle in points on the page as displayed (after rotation and crop), origin bottom-left. */
export interface RedactionBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RedactionMatch {
  page: number;
  text: string;
  label: string;
}

export interface RedactionReport {
  matches: RedactionMatch[];
  pagesRedacted: number[];
  verified: boolean;
  residual: RedactionMatch[];
  metadataRemoved: boolean;
  notes: string[];
}

/** Measures text width in em-relative units; lets the browser use real glyph metrics. */
export type TextMeasure = (text: string) => number;

const proportional: TextMeasure = (text) => text.length;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termPattern(target: RedactionTarget): RegExp | null {
  const terms = target.terms.map((t) => t.trim()).filter(Boolean);
  if (!terms.length) return null;
  const body = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(t).replace(/\s+/g, '\\s+'))
    .join('|');
  const wrapped = target.wholeWord ? `(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])` : `(?:${body})`;
  return new RegExp(wrapped, target.caseSensitive ? 'gu' : 'giu');
}

interface Segment {
  item: PositionedText;
  start: number;
  end: number;
}

/** Rebuilds a line's text with a map from character offsets back to the runs that drew them. */
function lineLayout(items: PositionedText[]): { text: string; segments: Segment[] } {
  let text = '';
  const segments: Segment[] = [];
  let cursor = -Infinity;
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    if (!item.str) continue;
    const gap = item.x - cursor;
    if (text && !/\s$/.test(text) && !/^\s/.test(item.str) && gap > item.fontSize * 0.15) text += ' ';
    segments.push({ item, start: text.length, end: text.length + item.str.length });
    text += item.str;
    cursor = Math.max(cursor, item.x + item.width);
  }
  return { text, segments };
}

function findMatches(text: string, target: RedactionTarget): { index: number; length: number; label: string; value: string }[] {
  const found: { index: number; length: number; label: string; value: string }[] = [];
  const pattern = termPattern(target);
  if (pattern) {
    for (const m of text.matchAll(pattern)) found.push({ index: m.index ?? 0, length: m[0].length, label: 'Search term', value: m[0] });
  }
  if (target.pii?.length) {
    for (const m of detectPii(text, target.pii)) {
      const offset = text.indexOf(m.value, m.index);
      found.push({ index: offset === -1 ? m.index : offset, length: m.value.length, label: PII_LABELS[m.type], value: m.value });
    }
  }
  return found;
}

/** Locates every match on every page and returns padded boxes on the displayed page. */
export function findRedactionBoxes(
  pages: PageText[],
  target: RedactionTarget,
  measure: TextMeasure = proportional
): { boxes: RedactionBox[]; matches: RedactionMatch[] } {
  const boxes: RedactionBox[] = [];
  const matches: RedactionMatch[] = [];
  for (const page of pages) {
    for (const line of page.lines) {
      const { text, segments } = lineLayout(line.items);
      for (const hit of findMatches(text, target)) {
        matches.push({ page: page.pageNumber, text: hit.value, label: hit.label });
        const from = hit.index;
        const to = hit.index + hit.length;
        for (const seg of segments) {
          if (seg.end <= from || seg.start >= to) continue;
          const { item } = seg;
          const a = Math.max(from, seg.start) - seg.start;
          const b = Math.min(to, seg.end) - seg.start;
          const total = measure(item.str) || item.str.length || 1;
          const x0 = item.x + (item.width * measure(item.str.slice(0, a))) / total;
          const x1 = item.x + (item.width * measure(item.str.slice(0, b))) / total;
          const pad = Math.max(1, item.fontSize * 0.12);
          boxes.push({
            page: page.pageNumber,
            x: x0 - pad,
            y: item.y - item.fontSize * 0.3,
            width: x1 - x0 + pad * 2,
            height: item.fontSize * 1.3,
          });
        }
      }
    }
  }
  return { boxes, matches };
}

/** Searches the whole page text (lines joined) for anything that should have been removed. */
export function verifyRedaction(pages: PageText[], target: RedactionTarget): RedactionMatch[] {
  const residual: RedactionMatch[] = [];
  for (const page of pages) {
    const text = page.lines.map((l) => l.text).join(' ');
    for (const hit of findMatches(text, target)) residual.push({ page: page.pageNumber, text: hit.value, label: hit.label });
  }
  return residual;
}

/** Renders one page with the given boxes painted solid, as an image the size of the visible page. */
export type RedactedPageRenderer = (
  pageNumber: number,
  boxes: RedactionBox[]
) => Promise<{ data: Uint8Array; mime: 'image/png' | 'image/jpeg'; widthPt: number; heightPt: number }>;

export interface RedactOptions {
  /** Removes title, author, keywords and the XMP packet (default true). */
  removeMetadata?: boolean;
  onProgress?: (ratio: number) => void;
  /** Overrides for tests and non-browser hosts. */
  extract?: (bytes: Uint8Array) => Promise<PageText[]>;
  render?: RedactedPageRenderer;
  measure?: TextMeasure;
}

export async function redactPdf(
  input: Uint8Array,
  target: RedactionTarget,
  opts: RedactOptions = {}
): Promise<{ bytes: Uint8Array; report: RedactionReport }> {
  const bytes = input.slice();
  if (!target.terms.some((t) => t.trim()) && !target.pii?.length) throw new Error('Add at least one word to redact or choose a type of personal data.');
  const extract = opts.extract ?? (async (b: Uint8Array) => (await import('./pdfText.ts')).extractPdfText(b));
  opts.onProgress?.(0.05);

  const pages = await extract(bytes);
  if (!pages.some((p) => p.lines.length)) {
    throw new Error('This PDF has no text layer (it is probably scanned). Run OCR on it first so the words can be found.');
  }
  const measure = opts.measure ?? browserMeasure() ?? proportional;
  const { boxes, matches } = findRedactionBoxes(pages, target, measure);
  opts.onProgress?.(0.25);

  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (src.isEncrypted) throw new Error('This PDF is password-protected. Unlock it first with the Unlock PDF tool.');
  const affected = [...new Set(boxes.map((b) => b.page))].sort((a, b) => a - b);
  const render = opts.render ?? defaultRenderer(bytes);
  const out = await PDFDocument.create();
  const notes: string[] = [];

  // A fresh document: untouched pages are copied, affected pages are replaced by images.
  // Document-level attachments, scripts and outlines are not carried over.
  for (let n = 1; n <= src.getPageCount(); n++) {
    if (affected.includes(n)) {
      const img = await render(n, boxes.filter((b) => b.page === n));
      const embedded = img.mime === 'image/png' ? await out.embedPng(img.data) : await out.embedJpg(img.data);
      const page = out.addPage([img.widthPt, img.heightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: img.widthPt, height: img.heightPt });
    } else {
      const [page] = await out.copyPages(src, [n - 1]);
      out.addPage(page);
    }
    opts.onProgress?.(0.25 + (n / src.getPageCount()) * 0.55);
  }

  const removeMetadata = opts.removeMetadata ?? true;
  if (!removeMetadata) {
    const title = src.getTitle();
    if (title) out.setTitle(title);
    const author = src.getAuthor();
    if (author) out.setAuthor(author);
  }
  out.setProducer('ZeroEgress verified redaction');
  out.setCreator('ZeroEgress');
  const result = await out.save();
  opts.onProgress?.(0.85);

  const after = await extract(result);
  const residual = verifyRedaction(after, target);
  if (affected.length) {
    notes.push(
      `${affected.length} page${affected.length === 1 ? ' was' : 's were'} flattened to an image so the redacted words cannot be recovered. Text on ${affected.length === 1 ? 'it' : 'them'} is no longer selectable; run OCR to make it searchable again.`
    );
  }
  notes.push('Attachments, scripts and bookmarks from the original are not carried over.');
  opts.onProgress?.(1);
  return {
    bytes: result,
    report: { matches, pagesRedacted: affected, verified: residual.length === 0, residual, metadataRemoved: removeMetadata, notes },
  };
}

function browserMeasure(): TextMeasure | null {
  if (typeof document === 'undefined') return null;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.font = '100px Helvetica, Arial, sans-serif';
  return (text) => ctx.measureText(text).width;
}

/** pdf.js renderer: draws the page at 200 dpi and burns the boxes into the pixels. */
function defaultRenderer(bytes: Uint8Array): RedactedPageRenderer {
  let pdfPromise: ReturnType<typeof import('./pdfjs.ts')['openPdf']> | null = null;
  return async (pageNumber, boxes) => {
    const pdfjs = await import('./pdfjs.ts');
    pdfPromise ??= pdfjs.openPdf(bytes);
    const pdf = await pdfPromise;
    const page = await pdf.getPage(pageNumber);
    const scale = Math.min(200 / 72, 6000 / Math.max(page.view[2] - page.view[0], page.view[3] - page.view[1]));
    const canvas = await pdfjs.renderLoadedPage(page, scale);
    const pageHeight = page.getViewport({ scale: 1 }).height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');
    ctx.fillStyle = '#000';
    for (const box of boxes) {
      ctx.fillRect(box.x * scale, (pageHeight - box.y - box.height) * scale, box.width * scale, box.height * scale);
    }
    const blob = await pdfjs.canvasToBlob(canvas, 'image/jpeg', 0.9);
    const data = new Uint8Array(await blob.arrayBuffer());
    const result = { data, mime: 'image/jpeg' as const, widthPt: canvas.width / scale, heightPt: canvas.height / scale };
    canvas.width = canvas.height = 0;
    return result;
  };
}
