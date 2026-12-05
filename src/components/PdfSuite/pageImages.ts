/**
 * Renders PDF pages to small images for previews (thumbnails, crop and edit views).
 * Rendering happens with the locally bundled pdf.js; nothing leaves the device.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface PagePreview {
  page: number;
  url: string;
  /** Page size in points as displayed (after rotation). */
  widthPt: number;
  heightPt: number;
  /** Rendered pixels per point. */
  scale: number;
}

export async function openPreviewDoc(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const { openPdf } = await import('../../engine/pdf/pdfjs');
  return openPdf(bytes);
}

/** Renders the given pages (1-based; default all) so that each is `width` pixels wide. */
export async function renderPreviews(
  doc: PDFDocumentProxy,
  width: number,
  opts: { pages?: number[]; onPage?: (preview: PagePreview) => void; signal?: { cancelled: boolean } } = {}
): Promise<PagePreview[]> {
  const { renderLoadedPage } = await import('../../engine/pdf/pdfjs');
  const pages = opts.pages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
  const out: PagePreview[] = [];
  for (const n of pages) {
    if (opts.signal?.cancelled) break;
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = width / base.width;
    const canvas = await renderLoadedPage(page, scale * (globalThis.devicePixelRatio > 1 ? 1.5 : 1));
    const preview: PagePreview = { page: n, url: canvas.toDataURL('image/jpeg', 0.82), widthPt: base.width, heightPt: base.height, scale };
    canvas.width = canvas.height = 0;
    out.push(preview);
    opts.onPage?.(preview);
  }
  return out;
}
