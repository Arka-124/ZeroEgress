import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

let workerReady: Promise<void> | null = null;

/** Points pdf.js at its locally bundled worker (no CDN). */
export async function ensurePdfWorker(): Promise<void> {
  if (typeof window === 'undefined' || pdfjsLib.GlobalWorkerOptions?.workerSrc) return;
  if (!workerReady) {
    workerReady = import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      .then((mod) => {
        pdfjsLib.GlobalWorkerOptions.workerSrc = mod.default;
      })
      .catch(() => {
        // pdf.js falls back to a main-thread "fake worker" if the URL import fails.
      });
  }
  await workerReady;
}

/**
 * Opens a PDF with pdf.js. pdf.js takes ownership of (detaches) the buffer it is given,
 * so it always receives a copy and the caller's bytes stay usable.
 */
export async function openPdf(data: ArrayBuffer | Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  await ensurePdfWorker();
  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  return pdfjsLib.getDocument({
    data: bytes,
    password,
  }).promise;
}

/** Renders one page (1-based) to a canvas at the given scale. Browser only. */
export async function renderPageToCanvas(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  background = '#ffffff'
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  return renderLoadedPage(page, scale, background);
}

export async function renderLoadedPage(page: PDFPageProxy, scale: number, background = '#ffffff'): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Canvas encoding failed.'))), type, quality);
  });
}
