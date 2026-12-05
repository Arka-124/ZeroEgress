import type { NativeSystemCapabilities } from '../engine/adapters/desktopAdapter.ts';
import { isTauriEnvironment } from '../engine/platform.ts';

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

/**
 * Install hints shown when a native tool is missing. The installers bundle FFmpeg, so it is
 * missing only if that copy was removed or cannot run.
 */
export const FFMPEG_INSTALL_HINT =
  'The installer includes FFmpeg, so reinstalling ZeroEgress restores it. An FFmpeg on your PATH works too (Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg · Linux: your package manager); restart ZeroEgress afterwards.';

export const BROWSER_INSTALL_HINT =
  'Install Microsoft Edge, Google Chrome or Chromium to capture local pages headlessly.';