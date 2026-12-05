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
