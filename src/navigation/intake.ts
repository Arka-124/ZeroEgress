/**
 * Hands files to whichever tool is on screen.
 *
 * Tools register a receiver while mounted (drop zones and the older
 * `zeroegress:files-dropped` listeners both go through here). Files sent with
 * `deliverToCurrent` go to the most recently registered receiver. Files sent with
 * `holdForNextReceiver` wait for the next tool that mounts (after navigating to it),
 * and fall back to the current receiver if nothing new mounts in time.
 */

import { tintFromFiles } from '../components/ui/glass/ambientTint';

type Receiver = (files: File[]) => void;

const receivers: { id: number; fn: Receiver }[] = [];
let nextId = 1;
let pending: { files: File[]; timer: number } | null = null;

const PENDING_TIMEOUT_MS = 1500;

export function registerReceiver(fn: Receiver): () => void {
  const id = nextId++;
  receivers.push({ id, fn });
  if (pending) {
    const { files, timer } = pending;
    pending = null;
    window.clearTimeout(timer);
    // Let the tool finish mounting before it gets files.
    queueMicrotask(() => fn(files));
  }
  return () => {
    const i = receivers.findIndex((r) => r.id === id);
    if (i >= 0) receivers.splice(i, 1);
  };
}

export function hasReceiver(): boolean {
  return receivers.length > 0;
}

export function deliverToCurrent(files: File[]): boolean {
  const top = receivers[receivers.length - 1];
  if (!top || files.length === 0) return false;
  void tintFromFiles(files);
  top.fn(files);
  return true;
}

/** Keep files for the tool that is about to open. */
export function holdForNextReceiver(files: File[]): void {
  if (pending) window.clearTimeout(pending.timer);
  const timer = window.setTimeout(() => {
    if (!pending) return;
    const held = pending.files;
    pending = null;
    // Nothing new mounted (the tool was already open): give them to the current one.
    deliverToCurrent(held);
  }, PENDING_TIMEOUT_MS);
  pending = { files, timer };
}

/**
 * For tools that took files from the old `zeroegress:files-dropped` event: same
 * handler, now also reachable through the receiver stack.
 */
export function listenForFiles(handler: (e: CustomEvent<File[]>) => void): () => void {
  return registerReceiver((files) => handler(new CustomEvent('zeroegress:files-dropped', { detail: files })));
}

/** Panic wipe: forget files waiting for a tool to mount. */
export function clearPending(): void {
  if (pending) window.clearTimeout(pending.timer);
  pending = null;
}
