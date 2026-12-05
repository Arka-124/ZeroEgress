/**
 * Ambient colour: when a photo comes in, the backdrop takes on its most vivid colour,
 * so the workspace quietly matches what you are working on. Computed from a 24×24
 * thumbnail on this device; never stored.
 */
const VAR = '--ambient-tint';
let lastFile: File | null = null;

export async function tintFromFiles(files: File[]): Promise<void> {
  const img = files.find((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml');
  if (!img || img === lastFile || typeof createImageBitmap !== 'function') return;
  lastFile = img;
  try {
    const bmp = await createImageBitmap(img, { resizeWidth: 24, resizeHeight: 24, resizeQuality: 'low' });
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const d = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0, g = 0, b = 0, w = 0;
    for (let i = 0; i < d.length; i += 4) {
      const max = Math.max(d[i], d[i + 1], d[i + 2]);
      const min = Math.min(d[i], d[i + 1], d[i + 2]);
      // Weight by saturation (and a little by brightness) so greys and black don't win.
      const weight = ((max - min) / 255) ** 2 * (0.3 + max / 255) * (d[i + 3] / 255) + 0.002;
      r += d[i] * weight;
      g += d[i + 1] * weight;
      b += d[i + 2] * weight;
      w += weight;
    }
    const rgb = [r / w, g / w, b / w].map((v) => Math.round(v)).join(' ');
    document.documentElement.style.setProperty(VAR, `rgb(${rgb})`);
    document.documentElement.classList.add('ze-tinted');
  } catch {
    // Unreadable image: keep the current backdrop.
  }
}

export function clearTint(): void {
  lastFile = null;
  document.documentElement.classList.remove('ze-tinted');
}
