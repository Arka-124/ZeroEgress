interface TauriWindow extends Window {
  __TAURI__?: unknown;
  __TAURI_INTERNALS__?: unknown;
}

/**
 * True inside the Tauri desktop app, false in the browser build. Kept free of imports so UI
 * code (intake limits, notices) can ask without pulling in an engine.
 */
export function isTauriEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as TauriWindow;
  return Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
}
