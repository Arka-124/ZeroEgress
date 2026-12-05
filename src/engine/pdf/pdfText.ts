import type { PDFDocumentProxy } from 'pdfjs-dist';

/** One positioned run of text, in points on the page as displayed (origin bottom-left). */
export interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontName?: string;
}

export interface TextLine {
  text: string;
  x: number;
  y: number;
  right: number;
  fontSize: number;
  items: PositionedText[];
}

export interface PageText {
  pageNumber: number;
  width: number;
  height: number;
  lines: TextLine[];
}

/**
 * Groups loose text runs into reading-order lines: runs whose baselines sit within a
 * fraction of the font size share a line, ordered left to right; lines run top to bottom.
 * A space is inserted between runs separated by a visible gap.
 */
export function groupIntoLines(items: PositionedText[]): TextLine[] {
  const usable = items.filter((it) => it.str.length > 0);
  const sorted = [...usable].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; fontSize: number; items: PositionedText[] }[] = [];

  for (const item of sorted) {
    const tolerance = Math.max(2, item.fontSize * 0.45);
    const line = lines.find((l) => Math.abs(l.y - item.y) <= tolerance);
    if (line) {
      line.items.push(item);
      line.fontSize = Math.max(line.fontSize, item.fontSize);
    } else {
      lines.push({ y: item.y, fontSize: item.fontSize, items: [item] });
    }
  }

  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => {
      const runs = line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let cursor = -Infinity;
      for (const run of runs) {
        const gap = run.x - cursor;
        const needsSpace =
          text.length > 0 && !text.endsWith(' ') && !run.str.startsWith(' ') && gap > run.fontSize * 0.15;
        text += (needsSpace ? ' ' : '') + run.str;
        cursor = Math.max(cursor, run.x + run.width);
      }
      return {
        text: text.replace(/\s+/g, ' ').trim(),
        x: runs[0].x,
        y: line.y,
        right: cursor,
        fontSize: line.fontSize,
        items: runs,
      };
    })
    .filter((l) => l.text.length > 0);
}

/** Reads every page's text with positions. */
export async function extractPdfText(
  source: ArrayBuffer | Uint8Array | PDFDocumentProxy,
  onProgress?: (ratio: number) => void
): Promise<PageText[]> {
  // Loaded lazily so the pure helpers in this module stay usable without pdf.js (tests).
  const pdf = 'numPages' in source ? source : await (await import('./pdfjs.ts')).openPdf(source);
  const pages: PageText[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: PositionedText[] = [];
    // Positions are mapped through the viewport, so they describe the page as it is shown
    // (after /Rotate and the crop box), with the origin at the bottom-left.
    const [va, vb, vc, vd, ve, vf] = viewport.transform as number[];
    for (const it of content.items) {
      if (!('str' in it) || typeof it.str !== 'string') continue;
      const [a, b, , , e, f] = it.transform as number[];
      const tx = va * e + vc * f + ve;
      const ty = vb * e + vd * f + vf;
      items.push({
        str: it.str,
        x: tx,
        y: viewport.height - ty,
        width: it.width,
        fontSize: Math.hypot(va * a + vc * b, vb * a + vd * b) || 10,
        fontName: it.fontName,
      });
    }
    pages.push({ pageNumber: n, width: viewport.width, height: viewport.height, lines: groupIntoLines(items) });
    onProgress?.(n / pdf.numPages);
  }
  return pages;
}

export function pagesToPlainText(pages: PageText[]): string {
  return pages.map((p) => p.lines.map((l) => l.text).join('\n')).join('\n\n');
}
