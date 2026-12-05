/**
 * Universal Converter Router
 *
 * Sends each conversion to a local engine (pdf.js/pdf-lib, the document engine, image
 * codecs, FFmpeg.wasm, 7-Zip.wasm, fonts, CAD). Only routes listed by formatRegistry exist;
 * anything else is rejected with a clear message instead of a disguised fallback.
 */

import { zipSync, unzipSync } from 'fflate';
import { normalizeExtension, detectSourceCategory, isRawCameraFormat, listTargets } from './formatRegistry.ts';
import { toBlobUint8Array } from '../utils/errorUtils.ts';
import { desktopOnlyFormatError, oversizeError } from './webLimits.ts';

export interface ConversionOutput {
  blob: Blob;
  fileName: string;
  isZip?: boolean;
}

type Progress = ((ratio: number) => void) | undefined;

const blobOf = (bytes: Uint8Array, type: string) => new Blob([toBlobUint8Array(bytes)], { type });
const bytesOf = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
const naturalSort = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

const ARCHIVE_TARGETS = ['zip', '7z', 'tar', 'tar.gz', 'tar.bz2', 'tar.xz', 'gz', 'bz2', 'xz'];
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

/** Packs output files: one file is returned as is, several as a ZIP. */
function bundle(files: { name: string; data: Uint8Array; type: string }[], zipName: string): ConversionOutput {
  if (files.length === 1) return { blob: blobOf(files[0].data, files[0].type), fileName: files[0].name };
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) entries[f.name] = f.data;
  return { blob: blobOf(zipSync(entries, { level: 0 }), 'application/zip'), fileName: zipName, isZip: true };
}

/* ------------------------------------------------------------------ archives */

async function extractAny(file: File): Promise<{ path: string; data: Uint8Array }[]> {
  const { sevenZipExtract } = await import('./archives/sevenZip.ts');
  return sevenZipExtract(await bytesOf(file), file.name);
}

async function toArchive(file: File, target: string, base: string, onProgress: Progress): Promise<ConversionOutput> {
  const sourceIsArchive = detectSourceCategory(file.name) === 'Archive';
  const files = sourceIsArchive ? await extractAny(file) : [{ path: file.name, data: await bytesOf(file) }];
  onProgress?.(0.5);
  const { sevenZipCreate } = await import('./archives/sevenZip.ts');
  const archive = await sevenZipCreate(files, target as never, { level: 6 });
  onProgress?.(1);
  const name = ['gz', 'bz2', 'xz'].includes(target) ? `${file.name}.${target}` : `${base}.${target}`;
  return { blob: blobOf(archive, target === 'zip' ? 'application/zip' : 'application/octet-stream'), fileName: name, isZip: target === 'zip' };
}

/* ------------------------------------------------------------------ comics */

async function comicImages(file: File, ext: string): Promise<{ path: string; data: Uint8Array }[]> {
  const entries =
    ext === 'cbz'
      ? Object.entries(unzipSync(await bytesOf(file))).map(([path, data]) => ({ path, data }))
      : await extractAny(new File([await file.arrayBuffer()], file.name.replace(/\.cb([r7])$/i, (_, k: string) => (k === 'r' ? '.rar' : '.7z'))));
  const pages = entries.filter((e) => IMAGE_FILE.test(e.path) && !/(^|\/)(__MACOSX|\.)/.test(e.path)).sort((a, b) => naturalSort(a.path, b.path));
  if (!pages.length) throw new Error('No page images were found in this comic archive.');
  return pages;
}

/* ------------------------------------------------------------------ images */

async function imageInput(file: File, ext: string): Promise<{ blob: Blob; name: string }> {
  if (!isRawCameraFormat(ext)) return { blob: file, name: file.name };
  const { extractCameraRawPreview } = await import('./cad/cadEngine.ts');
  const preview = extractCameraRawPreview(await file.arrayBuffer());
  if (!preview) throw new Error('No embedded preview was found in this RAW file.');
  return { blob: blobOf(preview, 'image/jpeg'), name: file.name.replace(/\.[^.]+$/, '.jpg') };
}

/** Images → PDF; JPEGs are embedded as they are (no re-compression), others as PNG. */
async function imageFilesToPdf(images: { blob: Blob; name: string }[], onProgress: Progress): Promise<Uint8Array> {
  const { imagesToPdf } = await import('./pdf/pdfPageOps.ts');
  const { decodeImageFile, encodeImages } = await import('./image/imageConvert.ts');
  const pages: { data: Uint8Array; mime: 'image/png' | 'image/jpeg' }[] = [];
  for (let i = 0; i < images.length; i++) {
    const { blob, name } = images[i];
    if (/\.jpe?g$/i.test(name)) {
      pages.push({ data: await bytesOf(blob), mime: 'image/jpeg' });
    } else if (/\.png$/i.test(name)) {
      pages.push({ data: await bytesOf(blob), mime: 'image/png' });
    } else {
      for (const page of await decodeImageFile(blob, name)) {
        pages.push({ data: await bytesOf(await encodeImages([page], 'png')), mime: 'image/png' });
      }
    }
    onProgress?.(0.1 + ((i + 1) / images.length) * 0.7);
  }
  return imagesToPdf(pages, { pageSize: 'fit', orientation: 'auto', margin: 0 });
}

async function svgToBitmap(file: Blob, target: 'png' | 'jpg' | 'webp'): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([await file.text()], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('The SVG could not be drawn.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = (img.naturalWidth || 800) * 2;
    canvas.height = (img.naturalHeight || 600) * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');
    if (target === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const mime = target === 'jpg' ? 'image/jpeg' : `image/${target}`;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.95));
    if (!blob || blob.type !== mime) throw new Error(`This browser cannot encode ${target.toUpperCase()} images.`);
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ------------------------------------------------------------------ router */

export async function executeUniversalConversion(file: File, targetFormat: string, onProgress?: (ratio: number) => void): Promise<ConversionOutput> {
  const base = file.name.replace(/\.(tar\.(gz|bz2|xz))$/i, '').replace(/\.[^/.]+$/, '');
  const ext = normalizeExtension(file.name);
  const target = targetFormat.toLowerCase() === 'jpeg' ? 'jpg' : targetFormat.toLowerCase();
  const category = detectSourceCategory(file.name, file.type);
  onProgress?.(0.03);

  if (!listTargets(file.name, file.type).includes(target)) {
    throw new Error(`Converting .${ext || '?'} to .${target} is not supported. Pick one of the formats offered for this file.`);
  }
  const tooLarge = oversizeError(file);
  if (tooLarge) throw new Error(tooLarge);
  const desktopOnlyJob = desktopOnlyFormatError(file.name, target);
  if (desktopOnlyJob) throw new Error(desktopOnlyJob);

  // Archives: pack any file, or repack an archive into another archive format.
  if (ARCHIVE_TARGETS.includes(target)) return toArchive(file, target, base, onProgress);

  // Audio and video through FFmpeg.wasm.
  if (category === 'Video' || category === 'Audio') {
    const { ffmpegService } = await import('./media/ffmpegService.ts');
    const result = await ffmpegService.convert(file, file.name, { targetFormat: target }, (r) => onProgress?.(r));
    if (!result.success) throw new Error(result.error || 'Media conversion failed.');
    if (!result.data) throw new Error('Media conversion returned no output.');
    return { blob: result.data, fileName: `${base}.${target}` };
  }

  // PDF sources.
  if (ext === 'pdf') {
    const bytes = await bytesOf(file);
    if (['png', 'jpg', 'webp'].includes(target)) {
      const { renderPdfPages } = await import('./pdf/pdfOffice.ts');
      const pages = await renderPdfPages(bytes, { dpi: 150, format: target === 'jpg' ? 'jpeg' : (target as 'png' | 'webp'), onProgress });
      const files = await Promise.all(pages.map(async (p) => ({ name: `${base}_page_${p.pageNumber}.${target}`, data: await bytesOf(p.blob), type: p.blob.type })));
      return bundle(files, `${base}_${target}_pages.zip`);
    }
    if (target === 'xlsx') {
      const { pdfToXlsx } = await import('./pdf/pdfOffice.ts');
      return { blob: await pdfToXlsx(bytes, { onProgress }), fileName: `${base}.xlsx` };
    }
    if (target === 'pptx') {
      const { pdfToPptx } = await import('./pdf/pdfOffice.ts');
      return { blob: await pdfToPptx(bytes, { onProgress }), fileName: `${base}.pptx` };
    }
    if (target === 'cbz') {
      const { renderPdfPages } = await import('./pdf/pdfOffice.ts');
      const pages = await renderPdfPages(bytes, { dpi: 150, format: 'jpeg', quality: 0.88, onProgress });
      const entries: Record<string, Uint8Array> = {};
      const width = String(pages.length).length;
      for (const p of pages) entries[`${String(p.pageNumber).padStart(width, '0')}.jpg`] = await bytesOf(p.blob);
      return { blob: blobOf(zipSync(entries, { level: 0 }), 'application/vnd.comicbook+zip'), fileName: `${base}.cbz` };
    }
  }

  // Word, OpenDocument, RTF, HTML, Markdown, text, PowerPoint, spreadsheets → documents,
  // and e-books (EPUB, MOBI/AZW, FB2) in either direction.
  const { DOCUMENT_TARGETS, convertDocument } = await import('./document/convertDocument.ts');
  const isComic = ['cbz', 'cbr', 'cb7'].includes(ext);
  if (!isComic && (DOCUMENT_TARGETS as string[]).includes(target) && ['Document', 'Presentation', 'Ebook', 'Spreadsheet'].includes(category)) {
    const spreadsheetToSheetFormat = category === 'Spreadsheet' && target === 'html';
    if (!spreadsheetToSheetFormat) {
      const { blob, fileName } = await convertDocument(file, file.name, target as never, { onProgress });
      return { blob, fileName };
    }
  }

  // Comics.
  if (isComic) {
    const pages = await comicImages(file, ext);
    if (target === 'pdf') {
      const pdf = await imageFilesToPdf(
        pages.map((p) => ({ blob: new Blob([toBlobUint8Array(p.data)]), name: p.path })),
        onProgress
      );
      return { blob: blobOf(pdf, 'application/pdf'), fileName: `${base}.pdf` };
    }
    if (target === 'cbz') {
      const entries: Record<string, Uint8Array> = {};
      for (const p of pages) entries[p.path.split('/').pop() ?? p.path] = p.data;
      return { blob: blobOf(zipSync(entries, { level: 0 }), 'application/vnd.comicbook+zip'), fileName: `${base}.cbz` };
    }
  }

  // Images (including TIFF, PSD, HEIC where decodable, and camera RAW previews).
  if (category === 'Image') {
    const input = await imageInput(file, ext);
    if (target === 'pdf') {
      const pdf = await imageFilesToPdf([input], onProgress);
      return { blob: blobOf(pdf, 'application/pdf'), fileName: `${base}.pdf` };
    }
    if (target === 'svg') {
      const { convertImage } = await import('./image/imageConvert.ts');
      const png = /\.(png|jpe?g|webp|gif|bmp)$/i.test(input.name) ? input.blob : (await convertImage(input.blob, input.name, 'png')).blob;
      const { traceBitmapToSvg } = await import('./vector/vectorEngine.ts');
      const traced = await traceBitmapToSvg(png);
      return { blob: traced.blob, fileName: `${base}.svg` };
    }
    const { convertImage } = await import('./image/imageConvert.ts');
    const { blob } = await convertImage(input.blob, input.name, target as never, { quality: 0.9 });
    onProgress?.(1);
    return { blob, fileName: `${base}.${target}` };
  }

  // SVG.
  if (ext === 'svg') {
    if (target === 'svg') {
      const { optimizeSvgString } = await import('./vector/vectorEngine.ts');
      const result = optimizeSvgString(await file.text());
      return { blob: new Blob([result.optimizedSvg], { type: 'image/svg+xml' }), fileName: `${base}.min.svg` };
    }
    if (target === 'pdf') {
      const png = await svgToBitmap(file, 'png');
      const pdf = await imageFilesToPdf([{ blob: png, name: `${base}.png` }], onProgress);
      return { blob: blobOf(pdf, 'application/pdf'), fileName: `${base}.pdf` };
    }
    return { blob: await svgToBitmap(file, target as 'png' | 'jpg' | 'webp'), fileName: `${base}.${target}` };
  }

  // CAD drawings.
  if (ext === 'dxf') {
    const { parseDxf, dxfToSvg, dxfToPdf } = await import('./cad/cadEngine.ts');
    const drawing = parseDxf(await file.text());
    if (target === 'svg') return { blob: new Blob([dxfToSvg(drawing)], { type: 'image/svg+xml' }), fileName: `${base}.svg` };
    return { blob: blobOf(await dxfToPdf(drawing, base), 'application/pdf'), fileName: `${base}.pdf` };
  }

  // Spreadsheet ↔ spreadsheet.
  if (category === 'Spreadsheet') {
    const { parseSpreadsheetToWorkbook, convertSpreadsheet } = await import('./spreadsheet/spreadsheetService.ts');
    const workbook = await parseSpreadsheetToWorkbook(file, file.name);
    const first = workbook.sheetNames[0];
    if (!first) throw new Error('No worksheets were found in this file.');
    onProgress?.(0.6);
    const sheets: Record<string, { name: string; rowCount: number; colCount: number; previewRows: never[] }> = {};
    for (const name of workbook.sheetNames) {
      const rows = workbook.sheets[name] || [];
      sheets[name] = { name, rowCount: rows.length, colCount: rows[0]?.length || 0, previewRows: [] };
    }
    const converted = await convertSpreadsheet(
      { fileName: file.name, originalSize: file.size, sheetNames: workbook.sheetNames, sheets, rawWorkbook: workbook },
      target as never,
      { selectedSheet: first }
    );
    onProgress?.(1);
    return { blob: converted.blob, fileName: converted.fileName, isZip: converted.isZip };
  }

  // Fonts.
  if (category === 'Font') {
    const { convertFont } = await import('./font/fontConverter.ts');
    const res = await convertFont(await file.arrayBuffer(), base, target as never);
    return { blob: res.blob, fileName: res.fileName };
  }

  throw new Error(`Converting .${ext} to .${target} is not supported.`);
}
