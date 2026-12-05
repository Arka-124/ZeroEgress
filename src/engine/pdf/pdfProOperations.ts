import type { PdfRedactOptions, PdfOcrOptions } from '../types.ts';
import { toBlobUint8Array } from '../../utils/errorUtils.ts';
import { redactPdf, type RedactOptions, type RedactionReport } from './pdfRedact.ts';
import type { OcrLanguage } from './pdfOcr.ts';

/**
 * Verified redaction for the task API: matched words and personal data are burned out of
 * the affected pages, and the result is searched again before it is returned.
 * `deps` lets tests and other hosts supply text extraction and page rendering.
 */
export async function redactPdfVector(
  buffer: ArrayBuffer,
  options: PdfRedactOptions,
  onProgress?: (ratio: number) => void,
  deps: Pick<RedactOptions, 'extract' | 'render' | 'measure'> = {}
): Promise<Blob & { report?: RedactionReport }> {
  const { bytes, report } = await redactPdf(
    new Uint8Array(buffer),
    {
      terms: options.searchTerms,
      caseSensitive: options.caseSensitive,
      wholeWord: options.wholeWord,
      pii: options.pii,
    },
    { onProgress, removeMetadata: options.removeMetadata ?? true, ...deps }
  );
  if (!report.verified) {
    throw new Error(
      `Redaction could not be verified: ${report.residual.length} match${report.residual.length === 1 ? '' : 'es'} still readable (for example "${report.residual[0].text}" on page ${report.residual[0].page}). Nothing was saved.`
    );
  }
  const blob = new Blob([toBlobUint8Array(bytes)], { type: 'application/pdf' }) as Blob & { report?: RedactionReport };
  blob.report = report;
  return blob;
}

/** Real on-device OCR (Tesseract WebAssembly); browser and desktop webview only. */
export async function ocrPdf(buffer: ArrayBuffer, options: PdfOcrOptions, onProgress?: (ratio: number) => void): Promise<Blob> {
  const { ocrPdfDocument } = await import('./pdfOcr.ts');
  const languages = options.language.split('+').filter(Boolean) as OcrLanguage[];
  const result = await ocrPdfDocument(new Uint8Array(buffer), {
    languages: languages.length ? languages : ['eng'],
    onProgress: (p) => onProgress?.(p.ratio),
  });
  return new Blob([toBlobUint8Array(result.pdf)], { type: 'application/pdf' });
}
