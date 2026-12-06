/**
 * Files handed to the desktop app from outside: the "ZeroEgress" submenu in Explorer's
 * right-click menu and "Open with". The Rust side (src-tauri/src/launch_files.rs) queues
 * them; this module drains the queue, reads each file into a File and hands the batch on.
 *
 * Explorer starts the app once per selected file, so files from one right-click arrive
 * one by one. They are collected for a moment and handed on together, which lets
 * "Open in ZeroEgress" on five PDFs offer Merge.
 */
import { isTauriEnvironment } from './platform.ts';

export type LaunchAction = 'open' | 'convert' | 'compress-pdf' | 'clean';

export interface LaunchBatch {
  action: LaunchAction;
  files: File[];
}

interface LaunchFileInfo {
  path: string;
  name: string;
  size: number;
  lastModified: number;
}

interface LaunchRequest {
  action: LaunchAction;
  files: LaunchFileInfo[];
}

const CHUNK_BYTES = 16 * 1024 * 1024;
/** How long to wait for the rest of a multi-file right-click. */
const GATHER_MS = 450;

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  json: 'application/json',
  xml: 'application/xml',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  epub: 'application/epub+zip',
};

/** The MIME type a browser would give a file with this name ('' when unknown). */
export function mimeForName(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return (m && MIME[m[1].toLowerCase()]) || '';
}

/**
 * Joins requests that arrived together: one batch per action, files in arrival order,
 * each path once. The first request's action leads.
 */
export function groupRequests<T extends { action: string; files: { path: string }[] }>(requests: T[]): T[] {
  const byAction = new Map<string, T>();
  for (const r of requests) {
    const existing = byAction.get(r.action);
    if (!existing) {
      byAction.set(r.action, { ...r, files: [...r.files] });
      continue;
    }
    for (const f of r.files) if (!existing.files.some((e) => e.path === f.path)) existing.files.push(f);
  }
  return [...byAction.values()];
}

async function readFile(info: LaunchFileInfo): Promise<File> {
  const { invoke } = await import('@tauri-apps/api/core');
  const parts: ArrayBuffer[] = [];
  for (let offset = 0; offset < info.size || (offset === 0 && info.size === 0); offset += CHUNK_BYTES) {
    const chunk = await invoke<ArrayBuffer>('launch_file_read', { path: info.path, offset, length: CHUNK_BYTES });
    parts.push(chunk);
    if (chunk.byteLength < CHUNK_BYTES) break;
  }
  return new File(parts, info.name, { type: mimeForName(info.name), lastModified: info.lastModified || Date.now() });
}

/**
 * Calls `onBatch` for files opened from outside the app: those it was started with and
 * any that arrive while it runs. Does nothing outside the desktop app.
 */
export function installLaunchFiles(onBatch: (batch: LaunchBatch) => void, onError: (message: string) => void): () => void {
  if (!isTauriEnvironment()) return () => {};
  let alive = true;
  let timer = 0;
  let unlisten: (() => void) | undefined;
  const gathered: LaunchRequest[] = [];

  const flush = async () => {
    timer = 0;
    const requests = groupRequests(gathered.splice(0));
    for (const request of requests) {
      const files: File[] = [];
      for (const info of request.files) {
        try {
          files.push(await readFile(info));
        } catch (e) {
          onError(`Could not open ${info.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (alive && files.length > 0) onBatch({ action: request.action, files });
    }
  };

  const drain = async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const requests = await invoke<LaunchRequest[]>('launch_requests_take');
    if (!alive || requests.length === 0) return;
    gathered.push(...requests);
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), GATHER_MS);
  };

  void import('@tauri-apps/api/event')
    .then(async ({ listen }) => {
      const off = await listen('ze-launch', () => void drain().catch(() => {}));
      if (alive) unlisten = off;
      else off();
      await drain();
    })
    .catch(() => {});

  return () => {
    alive = false;
    if (timer) window.clearTimeout(timer);
    unlisten?.();
  };
}
