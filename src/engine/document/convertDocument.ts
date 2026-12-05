import { readDocument, readPptx } from './readers.ts';
import { docModelToHtml, docModelToMarkdown, docModelToText } from './docModel.ts';
import { renderDocModelToPdf, type PdfLayoutOptions } from './pdfLayout.ts';
import { docModelToDocx } from './docxWriter.ts';
import { docModelToEpub } from './epubWriter.ts';
import { presentationToPdf } from './slidesToPdf.ts';

export type DocumentTarget = 'pdf' | 'docx' | 'epub' | 'html' | 'md' | 'txt';

export const DOCUMENT_TARGETS: DocumentTarget[] = ['pdf', 'docx', 'epub', 'html', 'md', 'txt'];

const MIME: Record<DocumentTarget, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  epub: 'application/epub+zip',
  html: 'text/html',
  md: 'text/markdown',
  txt: 'text/plain',
};

export interface DocumentConversionOptions extends PdfLayoutOptions {
  onProgress?: (ratio: number) => void;
}

/** Converts any readable document (Word, ODT, RTF, HTML, Markdown, text, EPUB, MOBI, FB2,
 *  PowerPoint, spreadsheets, PDF text) to PDF, DOCX, EPUB, HTML, Markdown or plain text. */
export async function convertDocument(
  file: Blob,
  name: string,
  target: DocumentTarget,
  options: DocumentConversionOptions = {}
): Promise<{ blob: Blob; fileName: string }> {
  const base = name.replace(/\.[^/.]+$/, '');
  const ext = name.toLowerCase().split('.').pop();
  options.onProgress?.(0.05);

  let bytes: Uint8Array | string;
  if (ext === 'pptx' && target === 'pdf') {
    // Slides keep their real layout instead of being reflowed as a document.
    const pres = readPptx(new Uint8Array(await file.arrayBuffer()));
    bytes = await presentationToPdf(pres, base);
  } else {
    const model = await readDocument(file, name, (r) => options.onProgress?.(0.05 + r * 0.6));
    if (!model.title) model.title = base;
    options.onProgress?.(0.7);
    const isTabular = ['xlsx', 'xls', 'ods', 'csv', 'tsv'].includes(ext ?? '');
    switch (target) {
      case 'pdf':
        bytes = await renderDocModelToPdf(model, {
          ...options,
          // Wide tables read better across the page.
          landscape: options.landscape ?? (isTabular && model.blocks.some((b) => b.type === 'table' && b.rows[0]?.length > 5)),
        });
        break;
      case 'docx':
        bytes = docModelToDocx(model);
        break;
      case 'epub':
        bytes = docModelToEpub(model);
        break;
      case 'html':
        bytes = docModelToHtml(model);
        break;
      case 'md':
        bytes = docModelToMarkdown(model);
        break;
      case 'txt':
        bytes = docModelToText(model);
        break;
    }
  }
  options.onProgress?.(1);
  const part = typeof bytes === 'string' ? bytes : new Uint8Array(bytes);
  return { blob: new Blob([part], { type: MIME[target] }), fileName: `${base}.${target}` };
}
