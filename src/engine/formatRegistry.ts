/**
 * Universal Format Registry & Compatibility Matrix
 *
 * Every route listed here has a real, local implementation in converterRouter. Formats that
 * can only be read (camera RAW, PSD, HEIC where the browser decodes it, RAR, ISO…) appear as
 * sources but never as targets, and nothing is ever "converted" by renaming or zipping.
 */

import { AUDIO_TARGETS, VIDEO_TARGETS } from './media/codecArgs.ts';

export type FormatCategory =
  | 'Archive'
  | 'Audio'
  | 'Video'
  | 'Document'
  | 'Image'
  | 'Spreadsheet'
  | 'Presentation'
  | 'Vector'
  | 'Font'
  | 'Ebook';

export const ALL_CATEGORIES: FormatCategory[] = [
  'Archive',
  'Audio',
  'Video',
  'Document',
  'Image',
  'Spreadsheet',
  'Presentation',
  'Vector',
  'Font',
  'Ebook',
];

const up = (list: readonly string[]) => list.map((f) => f.toUpperCase());

const ARCHIVE_READ = [
  'zip', '7z', 'rar', 'tar', 'tar.gz', 'tgz', 'tar.bz2', 'tbz2', 'tar.xz', 'txz', 'gz', 'bz2', 'xz', 'iso', 'cab', 'arj',
  'lzh', 'cpio', 'rpm', 'deb', 'wim', 'dmg', 'jar', 'apk',
];
export const ARCHIVE_WRITE = ['zip', '7z', 'tar', 'tar.gz', 'tar.bz2', 'tar.xz'];
/** Compressing a single file. */
const PACK_TARGETS = ['ZIP', '7Z', 'TAR.GZ', 'GZ', 'XZ'];

const RAW_IMAGE = ['cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw'];
const IMAGE_READ = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'ico', 'tiff', 'tif', 'heic', 'heif', 'psd', ...RAW_IMAGE];
export const IMAGE_WRITE = ['webp', 'png', 'jpg', 'avif', 'gif', 'bmp', 'ico', 'tiff'];

const DOC_READ = ['pdf', 'docx', 'odt', 'rtf', 'html', 'htm', 'xhtml', 'md', 'markdown', 'txt'];
const DOC_WRITE = ['pdf', 'docx', 'html', 'md', 'txt'];
const SHEET_READ = ['xlsx', 'csv', 'ods', 'json', 'tsv'];
const SHEET_WRITE = ['xlsx', 'csv', 'ods', 'json', 'tsv', 'html'];
const EBOOK_READ = ['epub', 'mobi', 'azw', 'azw3', 'prc', 'fb2', 'cbz', 'cbr', 'cb7'];
const FONT_RW = ['ttf', 'otf', 'woff', 'woff2'];
const AUDIO_READ = [...AUDIO_TARGETS, 'aif', 'amr', 'voc', 'm4b', 'mka', 'caf'];
const VIDEO_READ = [...VIDEO_TARGETS.filter((v) => v !== 'gif'), '3g2', 'mts', 'm2ts', 'vob', 'f4v'];

/** Formats each category can read (shown in the catalogue). */
export const FORMAT_CATALOG: Record<FormatCategory, string[]> = {
  Archive: up(ARCHIVE_READ),
  Audio: up(AUDIO_READ),
  Video: up(VIDEO_READ),
  Document: up(DOC_READ),
  Image: up(IMAGE_READ),
  Spreadsheet: up(SHEET_READ),
  Presentation: ['PPTX'],
  Vector: ['SVG', 'DXF'],
  Font: up(FONT_RW),
  Ebook: up(EBOOK_READ),
};

const EXT_TO_CATEGORY: Record<string, FormatCategory> = {};
const assign = (exts: readonly string[], cat: FormatCategory) => exts.forEach((e) => (EXT_TO_CATEGORY[e] = cat));
assign(ARCHIVE_READ, 'Archive');
assign(AUDIO_READ, 'Audio');
assign(VIDEO_READ, 'Video');
assign(DOC_READ, 'Document');
assign(['doc', 'tex', 'pages', 'wpd'], 'Document'); // recognised, not readable
assign(IMAGE_READ, 'Image');
assign(SHEET_READ, 'Spreadsheet');
assign(['xls'], 'Spreadsheet'); // recognised, not readable
assign(['pptx'], 'Presentation');
assign(['ppt', 'odp', 'key'], 'Presentation'); // recognised, not readable
assign(['svg', 'dxf', 'eps', 'ai'], 'Vector');
assign([...FONT_RW, 'eot'], 'Font');
assign(EBOOK_READ, 'Ebook');

const MULTI_PART = ['tar.gz', 'tar.bz2', 'tar.xz'];

export function normalizeExtension(fileNameOrExt: string): string {
  const clean = fileNameOrExt.trim().toLowerCase().replace(/^\.+/, '');
  for (const ext of MULTI_PART) if (clean.endsWith(`.${ext}`) || clean === ext) return ext;
  const lastDot = clean.lastIndexOf('.');
  if (lastDot !== -1) return clean.slice(lastDot + 1);
  return EXT_TO_CATEGORY[clean] ? clean : '';
}

export function isRawCameraFormat(ext: string): boolean {
  return RAW_IMAGE.includes(ext);
}

/** Detect the primary category of an input file. */
export function detectSourceCategory(fileName: string, mimeType?: string): FormatCategory {
  const ext = normalizeExtension(fileName);
  if (EXT_TO_CATEGORY[ext]) return EXT_TO_CATEGORY[ext];
  if (mimeType) {
    if (mimeType.startsWith('image/svg')) return 'Vector';
    if (mimeType.startsWith('image/')) return 'Image';
    if (mimeType.startsWith('video/')) return 'Video';
    if (mimeType.startsWith('audio/')) return 'Audio';
    if (mimeType.includes('pdf')) return 'Document';
    if (mimeType.includes('presentation')) return 'Presentation';
    if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType.includes('csv')) return 'Spreadsheet';
    if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('compressed')) return 'Archive';
    if (mimeType.startsWith('font/')) return 'Font';
    if (mimeType.includes('epub')) return 'Ebook';
  }
  return 'Document';
}

const without = (list: string[], ext: string) => list.filter((f) => f.toLowerCase() !== ext && !(ext === 'jpeg' && f === 'JPG'));

/**
 * The output formats offered for a source file, by category. Anything returned here is
 * implemented end to end; an unreadable source (legacy .doc/.xls/.ppt, EPS…) can still be
 * packed into an archive.
 */
export function getCompatibleOutputCategories(fileName: string, mimeType?: string): Partial<Record<FormatCategory, string[]>> {
  const sourceCat = detectSourceCategory(fileName, mimeType);
  const ext = normalizeExtension(fileName);
  const result: Partial<Record<FormatCategory, string[]>> = {};

  switch (sourceCat) {
    case 'Video':
      result.Video = without(up(VIDEO_TARGETS.filter((v) => v !== 'gif')), ext);
      result.Audio = up(AUDIO_TARGETS);
      result.Image = ['GIF', 'PNG', 'JPG'];
      break;
    case 'Audio':
      result.Audio = without(up(AUDIO_TARGETS), ext === 'aif' ? 'aiff' : ext);
      result.Video = ['MP4', 'WEBM'];
      break;
    case 'Image':
      result.Image = without(up(IMAGE_WRITE), ext === 'tif' ? 'tiff' : ext);
      result.Vector = ['SVG'];
      result.Document = ['PDF'];
      break;
    case 'Document':
      if (ext === 'pdf') {
        result.Document = ['DOCX', 'HTML', 'MD', 'TXT'];
        result.Spreadsheet = ['XLSX'];
        result.Presentation = ['PPTX'];
        result.Image = ['PNG', 'JPG', 'WEBP'];
        result.Ebook = ['EPUB', 'CBZ'];
      } else if (DOC_READ.includes(ext)) {
        result.Document = without(up(DOC_WRITE), ext === 'htm' || ext === 'xhtml' ? 'html' : ext === 'markdown' ? 'md' : ext);
        result.Ebook = ['EPUB'];
      }
      break;
    case 'Spreadsheet':
      if (SHEET_READ.includes(ext)) {
        result.Spreadsheet = without(up(SHEET_WRITE), ext);
        result.Document = ['PDF', 'DOCX', 'MD'];
      }
      break;
    case 'Presentation':
      if (ext === 'pptx') {
        result.Document = up(DOC_WRITE);
        result.Ebook = ['EPUB'];
      }
      break;
    case 'Vector':
      if (ext === 'dxf') {
        result.Vector = ['SVG'];
        result.Document = ['PDF'];
      } else if (ext === 'svg') {
        result.Vector = ['SVG'];
        result.Image = ['PNG', 'JPG', 'WEBP'];
        result.Document = ['PDF'];
      }
      break;
    case 'Font':
      if (FONT_RW.includes(ext)) result.Font = without(up(FONT_RW), ext);
      break;
    case 'Ebook':
      if (['cbz', 'cbr', 'cb7'].includes(ext)) {
        result.Document = ['PDF'];
        if (ext !== 'cbz') result.Ebook = ['CBZ'];
      } else {
        result.Document = up(DOC_WRITE);
        if (ext !== 'epub') result.Ebook = ['EPUB'];
        else result.Ebook = [];
      }
      break;
    case 'Archive':
      result.Archive = without(up(ARCHIVE_WRITE), ext === 'tgz' ? 'tar.gz' : ext === 'tbz2' ? 'tar.bz2' : ext === 'txz' ? 'tar.xz' : ext);
      break;
  }

  if (sourceCat !== 'Archive') result.Archive = PACK_TARGETS;
  for (const key of Object.keys(result) as FormatCategory[]) if (!result[key]?.length) delete result[key];
  return result;
}

/** Every target offered for a file, lower-case (e.g. 'tar.gz', 'pptx'). */
export function listTargets(fileName: string, mimeType?: string): string[] {
  return Object.values(getCompatibleOutputCategories(fileName, mimeType))
    .flat()
    .map((f) => (f as string).toLowerCase());
}

/** A recommended default target for a source file. */
export function getDefaultTargetFormat(fileName: string, mimeType?: string): string {
  const sourceCat = detectSourceCategory(fileName, mimeType);
  const ext = normalizeExtension(fileName);
  switch (sourceCat) {
    case 'Video':
      return ext === 'mp4' ? 'WEBM' : 'MP4';
    case 'Audio':
      return ext === 'mp3' ? 'WAV' : 'MP3';
    case 'Image':
      return ext === 'webp' ? 'PNG' : 'WEBP';
    case 'Document':
      if (ext === 'pdf') return 'PNG';
      return DOC_READ.includes(ext) ? 'PDF' : 'ZIP';
    case 'Presentation':
      return ext === 'pptx' ? 'PDF' : 'ZIP';
    case 'Spreadsheet':
      if (!SHEET_READ.includes(ext)) return 'ZIP';
      return ext === 'csv' ? 'XLSX' : 'CSV';
    case 'Vector':
      if (ext === 'svg') return 'PNG';
      return ext === 'dxf' ? 'SVG' : 'ZIP';
    case 'Font':
      if (!FONT_RW.includes(ext)) return 'ZIP';
      return ext === 'woff2' ? 'TTF' : 'WOFF2';
    case 'Ebook':
      return 'PDF';
    case 'Archive':
      return ext === 'zip' ? 'TAR.GZ' : 'ZIP';
    default:
      return 'ZIP';
  }
}
