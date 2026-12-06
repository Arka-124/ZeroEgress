import { isTauriEnvironment } from './platform.ts';

/**
 * Limits of the browser build. The web app does everything inside one tab: a file is read into
 * memory and video runs on single-threaded WebAssembly, so it is meant for quick, light to
 * moderate jobs. The desktop app runs native FFmpeg on files on disk and has none of these
 * limits. Every check, notice and hint reads these numbers: tune them here.
 */
export const WEB_LIMITS = {
  /** Largest file the browser build opens (512 MB). */
  maxFileBytes: 512 * 1024 * 1024,
  /** Re-encoded video is scaled down until its shorter side is at most this many pixels (720p). */
  maxVideoShortSide: 720,
  /** Files taken from one selection or drop, and files the converter queue holds. */
  maxFiles: 20,
} as const;

/** Download section of the Portal. */
export const DESKTOP_APP_URL = 'https://zero-egress-portal.vercel.app/#downloads';

/** Fired on window when files are left out; WebLimitNotice shows it. */
export const WEB_LIMIT_EVENT = 'zeroegress:web-limit';

export interface WebLimitReport {
  /** Files left out for being larger than WEB_LIMITS.maxFileBytes. */
  tooLarge: { name: string; size: number }[];
  /** Files left out because the selection or the queue was full. */
  overCount: number;
  /** How many files there was room for. */
  room: number;
}

/** True in the browser build; the desktop app has no limits. */
export function webLimitsApply(): boolean {
  return !isTauriEnvironment();
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const MAX_SIZE = formatBytes(WEB_LIMITS.maxFileBytes);

/** Splits a selection into the files the browser build takes and a report on the rest. */
export function splitByWebLimits(
  files: readonly File[],
  room: number = WEB_LIMITS.maxFiles
): { accepted: File[]; report: WebLimitReport | null } {
  const free = Math.max(0, Math.min(room, WEB_LIMITS.maxFiles));
  const tooLarge: File[] = [];
  const fitting: File[] = [];
  for (const file of files) (file.size > WEB_LIMITS.maxFileBytes ? tooLarge : fitting).push(file);
  const accepted = fitting.slice(0, free);
  const overCount = fitting.length - accepted.length;
  const report =
    tooLarge.length > 0 || overCount > 0
      ? { tooLarge: tooLarge.map((f) => ({ name: f.name, size: f.size })), overCount, room: free }
      : null;
  return { accepted, report };
}

/** What a report says, one sentence per reason. */
export function describeWebLimitReport(report: WebLimitReport): string[] {
  const lines: string[] = [];
  const big = report.tooLarge;
  if (big.length === 1) {
    lines.push(`${big[0].name} (${formatBytes(big[0].size)}) is larger than the ${MAX_SIZE} the web app opens.`);
  } else if (big.length > 1) {
    const names = big.slice(0, 3).map((f) => f.name).join(', ') + (big.length > 3 ? ` and ${big.length - 3} more` : '');
    lines.push(`${big.length} files are larger than the ${MAX_SIZE} the web app opens: ${names}.`);
  }
  if (report.overCount > 0) {
    const files = report.overCount === 1 ? '1 file was' : `${report.overCount} files were`;
    lines.push(
      report.room === 0
        ? `The queue already holds ${WEB_LIMITS.maxFiles} files, the most the web app takes at once, so ${files} not added.`
        : `The web app takes ${WEB_LIMITS.maxFiles} files at a time, so ${files} not added.`
    );
  }
  return lines;
}

/**
 * Applies the limits to files a person just picked, dropped or pasted. In the browser build it
 * keeps the files within the limits and announces the rest (WEB_LIMIT_EVENT); the desktop app
 * gets every file. `room` is how many more files the receiving list can hold.
 */
export function limitIntake(files: File[], room?: number): File[] {
  if (!webLimitsApply()) return files;
  const { accepted, report } = splitByWebLimits(files, room);
  if (report && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<WebLimitReport>(WEB_LIMIT_EVENT, { detail: report }));
  }
  return accepted;
}

/**
 * Error for a file over the size limit that reached an engine without passing intake (a
 * workflow, a generated file). Null when the file is within the limit or on desktop.
 */
export function oversizeError(file: { name: string; size: number }): string | null {
  if (!webLimitsApply() || file.size <= WEB_LIMITS.maxFileBytes) return null;
  return `${file.name} is ${formatBytes(file.size)}, larger than the ${MAX_SIZE} the web app handles. The desktop app has no size limit (${DESKTOP_APP_URL}).`;
}

/**
 * Makes every <input type="file"> on the page hand its component only files within the
 * limits. It trims input.files in the capture phase, before any handler (React's included)
 * sees the change event, so each tool needs no check of its own. Returns an uninstaller.
 */
export function installWebIntakeGuard(target: Window = window): () => void {
  const onChange = (event: Event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'file' || !input.files?.length) return;
    const files = Array.from(input.files);
    const kept = limitIntake(files);
    if (kept.length === files.length) return;
    if (kept.length === 0) {
      input.value = '';
      event.stopImmediatePropagation();
      return;
    }
    const transfer = new DataTransfer();
    for (const file of kept) transfer.items.add(file);
    input.files = transfer.files;
  };
  target.addEventListener('change', onChange, true);
  return () => target.removeEventListener('change', onChange, true);
}

/* ------------------------------------------------------------ desktop-only tools */

/**
 * Tools the web app shows but does not run: opening one explains what it does and links to the
 * desktop app. Everyday jobs (merge, split, compress, convert, sign, protect…) stay on the web;
 * heavy, repeated or professional work is what the desktop app is for. To move a tool back to
 * the web, delete its entry here.
 */
export const DESKTOP_ONLY_TOOLS = {
  ocr: { title: 'OCR PDF', pitch: 'Turn scanned documents into searchable, selectable PDFs, with per-page confidence and the text as a .txt. No page or file size limit.' },
  scan: { title: 'Scan to PDF', pitch: 'Clean up camera scans (flatten, de-shadow, sharpen) and make them searchable in one go.' },
  redact: { title: 'Verified Redaction', pitch: 'Remove names, emails, card and ID numbers from the page content itself, then prove none is left. Sensitive files stay in a local app.' },
  compare: { title: 'Compare PDF', pitch: 'See every word and every visual change between two versions, with a report you can share.' },
  summarize: { title: 'Summarize', pitch: 'Key points, keywords and a personal-data warning for long documents, worked out offline with no AI service.' },
  pdfa: { title: 'PDF to PDF/A', pitch: 'Archival PDF/A-1b, 2b and 3b with an honest preflight of what still blocks conformance.' },
  repair: { title: 'Repair PDF', pitch: 'Recover damaged or truncated PDFs that other readers refuse to open.' },
  workflows: { title: 'Workflows', pitch: 'Chain up to 22 steps (PDF, image, OCR, redaction, archives…) into recipes and run them on whole batches.' },
  receipts: { title: 'Saved receipts & verifier', pitch: 'Every job prints a receipt in the web app too. The desktop app saves it as JSON (SHA-256 of each input and output, the settings, the network audit) and checks it later, to prove a file is exactly what a job produced.' },
  'pdf-to-ppt': { title: 'PDF to PowerPoint', pitch: 'One slide per page, with the page text kept in the speaker notes.' },
  'pdf-to-epub': { title: 'PDF to EPUB & text', pitch: 'Reflowable e-books, or the text as HTML, Markdown or plain text.' },
  grayscale: { title: 'Grayscale PDF', pitch: 'Convert colour pages to black and white for printing.' },
  vector: { title: 'Vector Tracing & SVGO', pitch: 'Trace bitmaps into clean SVG and optimise SVG files for the web.' },
  fonts: { title: 'Font Converter', pitch: 'Convert TTF, OTF, WOFF and WOFF2, with font details and a live specimen.' },
  'cad-raw': { title: 'CAD & Camera RAW', pitch: 'Open DXF drawings and camera RAW photos (CR2, NEF, ARW, DNG…) at full resolution.' },
  capture: { title: 'Screen & Page Capture', pitch: 'Capture full web pages and screens as PNG or PDF with the browser already on your computer.' },
  'watch-folders': { title: 'Watch Folders', pitch: 'Drop files into a folder and they convert themselves: images to WebP, metadata stripped, audio to MP3.' },
  'hash-audit': { title: 'Cryptographic Hash Audit', pitch: 'SHA-256, SHA-512, SHA-1 and MD5 fingerprints of a file, with a chain-of-custody certificate as PDF or JSON.' },
  'archives-pro': { title: '7-Zip, RAR & disk images', pitch: 'Open 7z, RAR, ISO, DMG, CAB and other archives, and create 7z. The web app handles ZIP and TAR.' },
} as const satisfies Record<string, { title: string; pitch: string }>;

export type DesktopOnlyTool = keyof typeof DESKTOP_ONLY_TOOLS;

/** True when this tool is reserved for the desktop app and we are in the browser. */
export function desktopOnly(tool: DesktopOnlyTool): boolean {
  return webLimitsApply() && tool in DESKTOP_ONLY_TOOLS;
}

/** Archive formats only the desktop app opens or writes (ZIP, TAR and gzip/bzip2/xz stay on the web). */
export const DESKTOP_ONLY_ARCHIVES: readonly string[] = ['7z', 'rar', 'iso', 'dmg', 'cab', 'arj', 'lzh', 'cpio', 'rpm', 'deb', 'wim'];

const RAW_SOURCES = ['cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw'];
const FONT_FORMATS = ['ttf', 'otf', 'woff', 'woff2'];
const RASTER_SOURCES = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'ico', 'tiff', 'tif', 'heic', 'heif', 'psd'];

function sourceExtension(fileName: string): string {
  const lower = fileName.toLowerCase();
  return lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
}

/**
 * The desktop-only tool a Universal Converter job belongs to, so the converter cannot run in
 * the browser what the tool grid reserves for the desktop app. Null when it may run here.
 */
export function desktopOnlyConversion(fileName: string, target: string): DesktopOnlyTool | null {
  if (!webLimitsApply()) return null;
  const src = sourceExtension(fileName);
  const t = target.toLowerCase() === 'jpeg' ? 'jpg' : target.toLowerCase();
  if (DESKTOP_ONLY_ARCHIVES.includes(src) || DESKTOP_ONLY_ARCHIVES.includes(t)) return 'archives-pro';
  if (RAW_SOURCES.includes(src) || src === 'dxf') return 'cad-raw';
  if (FONT_FORMATS.includes(src) && FONT_FORMATS.includes(t)) return 'fonts';
  if ((RASTER_SOURCES.includes(src) || src === 'svg') && t === 'svg') return 'vector';
  if (src === 'pdf' && t === 'pptx') return 'pdf-to-ppt';
  if (src === 'pdf' && t === 'epub') return 'pdf-to-epub';
  return null;
}

/** The converter's error for a desktop-only job in the browser, or null when it may run. */
export function desktopOnlyFormatError(fileName: string, target: string): string | null {
  const tool = desktopOnlyConversion(fileName, target);
  if (!tool) return null;
  const src = sourceExtension(fileName) || '?';
  return `.${src} to .${target.toLowerCase()} uses ${DESKTOP_ONLY_TOOLS[tool].title}, which is in the free desktop app (${DESKTOP_APP_URL}).`;
}
