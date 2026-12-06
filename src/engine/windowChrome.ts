/**
 * The desktop window's frame. The Rust side decides it (src-tauri/src/lib.rs,
 * with_app_chrome) and tells the page through window.__ZE_CHROME__:
 * - windows: no system title bar, so the glass header draws the window buttons;
 *   on Windows 11 the window is see-through with Mica behind it.
 * - mac: the traffic lights sit inside the header.
 * Nothing here runs in the web app.
 */
import { isTauriEnvironment } from './platform.ts';

export type ChromeKind = 'windows' | 'mac';
interface ChromeInfo {
  kind: ChromeKind;
  mica: boolean;
}

export function windowChrome(): ChromeInfo | null {
  if (typeof window === 'undefined' || !isTauriEnvironment()) return null;
  const info = (window as Window & { __ZE_CHROME__?: ChromeInfo }).__ZE_CHROME__;
  return info?.kind ? info : null;
}

const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

/** Adds html classes for the frame and keeps the window's own theme (Mica, the macOS frame) in step with the app's. */
export function installWindowChrome(): void {
  const chrome = windowChrome();
  if (!chrome) return;
  const root = document.documentElement;
  root.classList.add(`ze-chrome-${chrome.kind}`);
  if (chrome.mica) root.classList.add('ze-mica');

  let last: 'dark' | 'light' | null = null;
  const syncTheme = () => {
    const theme = root.classList.contains('dark') ? 'dark' : 'light';
    if (theme === last) return;
    last = theme;
    void currentWindow().then((w) => w.setTheme(theme)).catch(() => {});
  };
  syncTheme();
  new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ['class'] });

  // Native apps look calmer when they are not the window you are using.
  const setFocused = (focused: boolean) => root.classList.toggle('ze-window-blurred', !focused);
  window.addEventListener('focus', () => setFocused(true));
  window.addEventListener('blur', () => setFocused(false));
}

/* ───────────────────────── Job progress on the window ─────────────────────────
   Any running job reports its progress here. The desktop app shows the combined value
   as a line along the top edge of the window and on the taskbar / Dock icon. */

const jobs = new Map<number, number>();
const listeners = new Set<(ratio: number | null) => void>();
let nextId = 1;
let taskbarPct: number | null = null;

export function windowProgress(): number | null {
  if (jobs.size === 0) return null;
  let sum = 0;
  for (const r of jobs.values()) sum += r;
  return sum / jobs.size;
}

function publish(): void {
  const ratio = windowProgress();
  listeners.forEach((l) => l(ratio));
  if (!isTauriEnvironment()) return;
  const pct = ratio === null ? null : Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  if (pct === taskbarPct) return;
  taskbarPct = pct;
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow, ProgressBarStatus }) =>
      getCurrentWindow().setProgressBar(pct === null ? { status: ProgressBarStatus.None } : { status: ProgressBarStatus.Normal, progress: pct })
    )
    .catch(() => {});
}

export function subscribeWindowProgress(listener: (ratio: number | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Starts a job's entry; returns update and end functions. */
export function startWindowProgress(): { update: (ratio: number) => void; end: () => void } {
  const id = nextId++;
  jobs.set(id, 0);
  publish();
  return {
    update: (ratio) => {
      if (!jobs.has(id)) return;
      jobs.set(id, Number.isFinite(ratio) ? ratio : 0);
      publish();
    },
    end: () => {
      if (jobs.delete(id)) publish();
    },
  };
}
