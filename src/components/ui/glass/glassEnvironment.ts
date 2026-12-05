/**
 * Decides, once at start-up, how much of the glass material this device should run.
 *
 * - `ze-liquid`: the SVG lens warp on panel backdrops. Only Chromium (Chrome, Edge and
 *   the Windows desktop app's WebView2) can apply an SVG filter inside backdrop-filter.
 * - `ze-lite`: low-power devices get a lighter blur and still background blobs.
 *
 * Accessibility preferences (reduced transparency, contrast, motion) are handled in CSS.
 */

interface NavigatorHints {
  userAgentData?: { brands?: { brand: string }[] };
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

export function isChromiumEngine(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hints = navigator as Navigator & NavigatorHints;
  const brands = hints.userAgentData?.brands;
  if (brands && brands.length > 0) {
    return brands.some((b) => /Chromium/i.test(b.brand));
  }
  const ua = navigator.userAgent;
  return /\bChrom(e|ium)\/\d+/.test(ua) && !/Firefox|FxiOS|CriOS|EdgiOS/.test(ua);
}

export function isLowPowerDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hints = navigator as Navigator & NavigatorHints;
  if (hints.connection?.saveData) return true;
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory <= 4) return true;
  const cores = navigator.hardwareConcurrency;
  return typeof cores === 'number' && cores > 0 && cores <= 2;
}

export function installGlassEnvironment(root: HTMLElement = document.documentElement): void {
  const lite = isLowPowerDevice();
  root.classList.toggle('ze-lite', lite);
  root.classList.toggle('ze-liquid', !lite && isChromiumEngine());
}
