import type { MasterCategory } from '../App.tsx';
import { desktopOnly, type DesktopOnlyTool } from '../engine/webLimits.ts';
import type { FileKind } from './fileKinds.ts';
import { holdForNextReceiver } from './intake.ts';
import { recordRecent } from './prefs.ts';

/** One place a user can go: a category, a sub-tool inside it, or a PDF Studio tool. */
export interface ToolDef {
  id: string;
  title: string;
  description: string;
  category: MasterCategory;
  sub?: string;
  pdfTool?: string;
  /** Section label shown in the palette. */
  group: string;
  keywords?: string;
  /** File kinds this tool takes; 'any' for anything; empty for none. */
  accepts: FileKind[] | 'any';
  desktop?: DesktopOnlyTool;
}

export const CATEGORY_LABEL: Record<MasterCategory, string> = {
  universal: 'Universal Converter',
  documents: 'Documents & PDF',
  images: 'Images & Design',
  media: 'Video & Audio',
  data: 'Data & Archives',
  privacy: 'Privacy & Security',
  workflows: 'Workflows',
};

/** Colour dot per category (matches the tab icons). */
export const CATEGORY_DOT: Record<MasterCategory, string> = {
  universal: 'bg-amber-400',
  documents: 'bg-blue-500',
  images: 'bg-emerald-500',
  media: 'bg-purple-500',
  data: 'bg-amber-500',
  privacy: 'bg-teal-400',
  workflows: 'bg-violet-400',
};

const STATIC_TOOLS: ToolDef[] = [
  { id: 'universal', title: 'Universal Converter', description: 'Convert between 114 formats.', category: 'universal', group: 'Convert', accepts: 'any', keywords: 'convert format change heic webp avif mp4 mp3 wav docx png jpg' },
  { id: 'documents:studio', title: 'PDF Studio', description: 'All 36 PDF tools.', category: 'documents', sub: 'studio', group: 'Documents & PDF', accepts: ['pdf'], keywords: 'pdf tools' },
  { id: 'documents:ebooks', title: 'Word, Markdown & eBooks', description: 'DOCX, Markdown and EPUB to PDF and back.', category: 'documents', sub: 'ebooks', group: 'Documents & PDF', accepts: ['doc', 'html', 'text', 'ebook'], keywords: 'docx markdown epub mobi ebook word' },
  { id: 'images:form', title: 'Form-ready photo & document', description: 'Exact size and KB limit for exams, visas and portals.', category: 'images', sub: 'form', group: 'Images & Design', accepts: ['image', 'pdf'], keywords: 'ssc upsc ibps neet jee passport visa photo signature resize kb compress form exam government portal thumb' },
  { id: 'images:watermark', title: 'Image watermark', description: 'Stamp text or a logo on images.', category: 'images', sub: 'watermark', group: 'Images & Design', accepts: ['image'], keywords: 'stamp logo brand photo' },
  { id: 'images:vector_svgo', title: 'Vector tracing & SVG optimizer', description: 'Trace bitmaps to SVG, shrink SVGs.', category: 'images', sub: 'vector_svgo', group: 'Images & Design', accepts: ['image', 'svg'], desktop: 'vector', keywords: 'svg trace potrace svgo vector' },
  { id: 'images:font', title: 'Font converter', description: 'TTF, OTF, WOFF and WOFF2.', category: 'images', sub: 'font', group: 'Images & Design', accepts: ['font'], desktop: 'fonts', keywords: 'ttf otf woff woff2 typeface' },
  { id: 'images:cad_raw', title: 'CAD & camera RAW', description: 'DXF drawings and RAW photos.', category: 'images', sub: 'cad_raw', group: 'Images & Design', accepts: ['cad', 'raw'], desktop: 'cad-raw', keywords: 'dxf cr2 nef dng raw cad' },
  { id: 'media:gif_frames', title: 'Video to GIF & frames', description: 'Make GIFs and grab stills.', category: 'media', sub: 'gif_frames', group: 'Video & Audio', accepts: ['video'], keywords: 'gif frames screenshot still' },
  { id: 'media:trimmer', title: 'Trim audio & video', description: 'Cut clips without re-encoding.', category: 'media', sub: 'trimmer', group: 'Video & Audio', accepts: ['video', 'audio'], keywords: 'trim cut clip shorten' },
  { id: 'media:capture', title: 'Screen & page capture', description: 'Record the screen or capture a page.', category: 'media', sub: 'capture', group: 'Video & Audio', accepts: [], desktop: 'capture', keywords: 'record screenshot' },
  { id: 'data:archives', title: 'Archive manager', description: 'Open and make ZIP, 7z and TAR.', category: 'data', sub: 'archives', group: 'Data & Archives', accepts: ['archive'], keywords: 'zip unzip 7z rar tar extract compress' },
  { id: 'data:table_viewer', title: 'Table viewer', description: 'Explore CSV and spreadsheets.', category: 'data', sub: 'table_viewer', group: 'Data & Archives', accepts: ['sheet'], keywords: 'csv xlsx excel table sort filter' },
  { id: 'data:structured', title: 'Data transcoder', description: 'JSON, YAML, XML and CSV.', category: 'data', sub: 'structured', group: 'Data & Archives', accepts: ['data', 'sheet'], keywords: 'json yaml xml csv convert format' },
  { id: 'data:watch_folders', title: 'Watch folders', description: 'Process files as they land in a folder.', category: 'data', sub: 'watch_folders', group: 'Data & Archives', accepts: [], desktop: 'watch-folders', keywords: 'automation hot folder' },
  { id: 'privacy:xray', title: 'File X-Ray', description: 'See what a file leaks, then clean it.', category: 'privacy', sub: 'xray', group: 'Privacy & Security', accepts: 'any', keywords: 'xray leak scan hidden author tracked changes gps safe share inspect' },
  { id: 'privacy:metadata', title: 'Remove metadata & EXIF', description: 'Strip GPS, camera and author data.', category: 'privacy', sub: 'metadata', group: 'Privacy & Security', accepts: ['image', 'pdf'], keywords: 'exif gps location strip clean scrub privacy' },
  { id: 'privacy:redact', title: 'Verified redaction', description: 'Remove text for good, then prove it.', category: 'privacy', sub: 'redact', group: 'Privacy & Security', accepts: ['pdf'], desktop: 'redact', keywords: 'redact black out censor' },
  { id: 'privacy:hash_audit', title: 'Hash audit', description: 'SHA-256 and MD5 checksums.', category: 'privacy', sub: 'hash_audit', group: 'Privacy & Security', accepts: 'any', desktop: 'hash-audit', keywords: 'sha256 md5 checksum integrity verify' },
  { id: 'workflows:builder', title: 'Workflow builder', description: 'Chain PDF steps and run them in a batch.', category: 'workflows', sub: 'builder', group: 'Workflows', accepts: ['pdf'], desktop: 'workflows', keywords: 'batch automate chain pipeline' },
  { id: 'workflows:verify', title: 'Verify a receipt', description: 'Check a processing receipt.', category: 'workflows', sub: 'verify', group: 'Workflows', accepts: ['data'], desktop: 'receipts', keywords: 'receipt proof audit json' },
];

/** What each PDF Studio tool takes (everything else takes PDFs). */
const PDF_TOOL_ACCEPTS: Record<string, FileKind[]> = {
  'jpg-to-pdf': ['image'],
  'scan-to-pdf': [],
  'word-to-pdf': ['doc'],
  'ppt-to-pdf': ['slides'],
  'excel-to-pdf': ['sheet'],
  'html-to-pdf': ['html', 'text', 'ebook', 'data'],
  'verify-receipt': ['data'],
};

let cache: ToolDef[] | null = null;

/** All tools. PDF Studio's list loads with its own chunk, so this is async. */
export async function loadTools(): Promise<ToolDef[]> {
  if (cache) return cache;
  const { PDF_TOOL_INDEX } = await import('../components/PdfSuite/pdfTools.tsx');
  const pdf: ToolDef[] = PDF_TOOL_INDEX.map((t) => ({
    id: `pdf:${t.id}`,
    title: t.title,
    description: t.description,
    category: 'documents',
    sub: 'studio',
    pdfTool: t.id,
    group: `PDF · ${t.group}`,
    keywords: `pdf ${t.keywords ?? ''}`,
    accepts: PDF_TOOL_ACCEPTS[t.id] ?? ['pdf'],
    desktop: t.desktop,
  }));
  cache = [...STATIC_TOOLS, ...pdf];
  return cache;
}

export const isLocked = (t: ToolDef): boolean => Boolean(t.desktop && desktopOnly(t.desktop));

export const toolAccepts = (t: ToolDef, kind: FileKind): boolean => t.accepts === 'any' || t.accepts.includes(kind);

/* ------------------------------------------------------------------ navigation */

export interface OpenToolDetail {
  category: MasterCategory;
  sub?: string;
  pdfTool?: string;
}

export const OPEN_TOOL_EVENT = 'zeroegress:open-tool';
export const OPEN_PDF_TOOL_EVENT = 'zeroegress:open-pdf-tool';

let requestedPdfTool: string | null = null;

/** The PDF tool PDF Studio is showing right now (null: its grid, or not mounted). */
export const PDF_TOOL_SHOWN_EVENT = 'zeroegress:pdf-tool-shown';
let shownPdfTool: string | null = null;
export const getShownPdfTool = (): string | null => shownPdfTool;
export function setShownPdfTool(id: string | null): void {
  if (shownPdfTool === id) return;
  shownPdfTool = id;
  window.dispatchEvent(new Event(PDF_TOOL_SHOWN_EVENT));
}

/**
 * PDF Studio reads this when it mounts after a navigation. Reading is side-effect free
 * because React may render (and throw away) a suspended first attempt; the grid clears
 * the request once it has actually mounted.
 */
export function peekRequestedPdfTool(): string | null {
  return requestedPdfTool;
}

export function clearRequestedPdfTool(): void {
  requestedPdfTool = null;
}

/** Go to a tool, optionally carrying files into it. */
export function openTool(tool: ToolDef, files?: File[]): void {
  recordRecent(tool.id);
  if (files && files.length > 0) holdForNextReceiver(files);
  if (tool.pdfTool) {
    requestedPdfTool = tool.pdfTool;
    window.dispatchEvent(new CustomEvent(OPEN_PDF_TOOL_EVENT, { detail: tool.pdfTool }));
  }
  window.dispatchEvent(new CustomEvent<OpenToolDetail>(OPEN_TOOL_EVENT, { detail: { category: tool.category, sub: tool.sub, pdfTool: tool.pdfTool } }));
}

/* ------------------------------------------------------------------ ranking */

/** Best first, per file kind. Tools not listed follow in registry order. */
const PRIORITY: Partial<Record<FileKind, string[]>> = {
  pdf: ['pdf:compress', 'pdf:merge', 'pdf:split', 'pdf:organize', 'pdf:pdf-to-word', 'pdf:sign', 'pdf:protect', 'images:form', 'privacy:xray', 'privacy:metadata', 'pdf:pdf-to-jpg', 'pdf:edit'],
  image: ['universal', 'images:form', 'pdf:jpg-to-pdf', 'privacy:xray', 'privacy:metadata', 'images:watermark', 'images:vector_svgo'],
  svg: ['images:vector_svgo', 'universal'],
  video: ['universal', 'media:gif_frames', 'media:trimmer', 'privacy:xray'],
  audio: ['universal', 'media:trimmer'],
  doc: ['pdf:word-to-pdf', 'universal', 'privacy:xray', 'documents:ebooks'],
  slides: ['pdf:ppt-to-pdf', 'universal', 'privacy:xray'],
  sheet: ['pdf:excel-to-pdf', 'data:table_viewer', 'universal', 'privacy:xray', 'data:structured'],
  ebook: ['documents:ebooks', 'universal', 'pdf:html-to-pdf'],
  html: ['pdf:html-to-pdf', 'documents:ebooks', 'universal'],
  text: ['pdf:html-to-pdf', 'universal'],
  data: ['data:structured', 'universal', 'workflows:verify'],
  archive: ['data:archives', 'universal'],
  font: ['images:font', 'universal'],
  cad: ['images:cad_raw', 'universal'],
  raw: ['images:cad_raw', 'universal'],
  other: ['universal', 'data:archives', 'privacy:hash_audit'],
};

/** Tools that can take every kind given, best first. Locked (desktop-only) tools are left out. */
export function suggestTools(all: ToolDef[], kinds: FileKind[], fileCount: number, limit = 6): ToolDef[] {
  if (kinds.length === 0) return [];
  const fits = all.filter((t) => !isLocked(t) && kinds.every((k) => toolAccepts(t, k)) && t.id !== 'documents:studio');
  const order = PRIORITY[kinds[0]] ?? [];
  const rank = (t: ToolDef) => {
    let i = order.indexOf(t.id);
    if (i < 0) i = 100 + all.indexOf(t);
    if (t.id === 'pdf:merge') i += fileCount > 1 ? -50 : 3; // merging needs several files
    return i;
  };
  return fits.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

/** Simple search: every word must appear; title hits rank above description and keyword hits. */
export function searchTools(all: ToolDef[], query: string): ToolDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  const scored: { t: ToolDef; s: number }[] = [];
  for (const t of all) {
    const title = t.title.toLowerCase();
    const hay = `${title} ${t.description} ${t.keywords ?? ''} ${t.group} ${CATEGORY_LABEL[t.category]}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    let s = 0;
    for (const w of words) {
      if (title.startsWith(w)) s += 6;
      else if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(title)) s += 4;
      else if (title.includes(w)) s += 2;
      else s += 1;
    }
    if (isLocked(t)) s -= 1;
    scored.push({ t, s });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.t);
}
