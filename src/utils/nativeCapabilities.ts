import { isTauriEnvironment, type NativeSystemCapabilities } from '../engine/adapters/desktopAdapter.ts';

let cached: Promise<NativeSystemCapabilities | null> | null = null;

/**
 * Native desktop capabilities (FFmpeg, headless browser, GPU encoders), fetched once.
 * Resolves to null in the browser build, where no native tools exist.
 */
export function getNativeCapabilities(): Promise<NativeSystemCapabilities | null> {
  if (!isTauriEnvironment()) return Promise.resolve(null);
  if (!cached) {
    cached = import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<NativeSystemCapabilities>('get_system_capabilities'))
      .catch(() => null);
  }
  return cached;
}

/** Install hints shown when a native tool is missing. */
export const FFMPEG_INSTALL_HINT =
  'Install FFmpeg and make sure `ffmpeg` is on your PATH (Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg · Linux: your package manager), then restart ZeroEgress.';

export const BROWSER_INSTALL_HINT =
  'Install Microsoft Edge, Google Chrome or Chromium to capture local pages headlessly.';

/** Where desktop builds are published. */
export const DESKTOP_DOWNLOAD_URL = 'https://github.com/Arka-124/ZeroEgress/releases';
