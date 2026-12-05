/**
 * Desktop self-update.
 *
 * The Rust updater plugin downloads GitHub's `latest.json` for the newest published release
 * and the signed installer it names, and refuses anything whose signature does not match the
 * public key in `tauri.conf.json`. No file, setting or usage data is sent: it is the only
 * network request the desktop app makes, and it can be switched off.
 *
 * Flow: check shortly after launch and every few hours, download in the background, then ask
 * the user to restart. Installing on Windows closes the app, so it never happens unasked.
 */
import type { Update } from '@tauri-apps/plugin-updater';
import { isTauriEnvironment } from './platform.ts';

export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'current'; checkedAt: number }
  | { phase: 'downloading'; version: string; received: number; total?: number }
  | { phase: 'ready'; version: string; notes?: string }
  | { phase: 'installing'; version: string }
  | { phase: 'error'; message: string };

const AUTO_KEY = 'zeroegress-auto-update';
const FIRST_CHECK_MS = 15_000;
const RECHECK_MS = 6 * 60 * 60 * 1000;

let state: UpdateState = { phase: 'idle' };
let pending: Update | null = null;
const listeners = new Set<(s: UpdateState) => void>();

function setState(next: UpdateState): void {
  state = next;
  for (const listener of listeners) listener(state);
}

export function getUpdateState(): UpdateState {
  return state;
}

export function subscribeUpdates(listener: (s: UpdateState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function autoUpdateEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setAutoUpdateEnabled(on: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    // Storage unavailable: the choice lasts until the app closes.
  }
  if (on) startAutoUpdates();
  else stopAutoUpdates();
}

function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return /network|dns|connect|timed? ?out|offline|request/i.test(text)
    ? 'Could not reach GitHub to check for updates. Check the internet connection and try again.'
    : `Update check failed: ${text}`;
}

/** Checks for a newer release and downloads it. `manual` reports failures; background checks stay quiet. */
export async function checkForUpdates(manual = false): Promise<void> {
  if (!isTauriEnvironment()) return;
  if (state.phase === 'checking' || state.phase === 'downloading' || state.phase === 'installing') return;
  if (state.phase === 'ready') return;

  setState({ phase: 'checking' });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      setState({ phase: 'current', checkedAt: Date.now() });
      return;
    }
    const version = update.version;
    let received = 0;
    let total: number | undefined;
    setState({ phase: 'downloading', version, received });
    await update.download((event) => {
      if (event.event === 'Started') total = event.data.contentLength;
      else if (event.event === 'Progress') {
        received += event.data.chunkLength;
        setState({ phase: 'downloading', version, received, total });
      }
    });
    pending = update;
    setState({ phase: 'ready', version, notes: update.body });
  } catch (err) {
    setState(manual ? { phase: 'error', message: errorText(err) } : { phase: 'idle' });
  }
}

/** Installs the downloaded update and restarts into it. */
export async function installAndRestart(): Promise<void> {
  if (!pending || state.phase !== 'ready') return;
  const version = state.version;
  setState({ phase: 'installing', version });
  try {
    // On Windows the installer closes the app and starts the new version itself.
    await pending.install();
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (err) {
    setState({ phase: 'error', message: `Installing ${version} failed: ${err instanceof Error ? err.message : String(err)}` });
  }
}

let firstTimer: number | undefined;
let interval: number | undefined;

/** Schedules background checks while automatic updates are on (desktop only). */
export function startAutoUpdates(): void {
  if (!isTauriEnvironment() || !autoUpdateEnabled() || interval !== undefined) return;
  firstTimer = window.setTimeout(() => void checkForUpdates(false), FIRST_CHECK_MS);
  interval = window.setInterval(() => void checkForUpdates(false), RECHECK_MS);
}

export function stopAutoUpdates(): void {
  window.clearTimeout(firstTimer);
  window.clearInterval(interval);
  firstTimer = undefined;
  interval = undefined;
}
