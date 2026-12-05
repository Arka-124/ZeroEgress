import { decodePsd, decodeTiff, encodeBmp, encodeGif, encodeIco, encodeTiff, ICO_SIZES, type RgbaImage } from './imageCodecs.ts';

export const IMAGE_TARGETS = ['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'ico', 'tiff'] as const;
export type ImageTarget = (typeof IMAGE_TARGETS)[number];

export const IMAGE_MIME: Record<ImageTarget, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tiff: 'image/tiff',
};

export interface ImageConvertOptions {
  /** 0–1 for JPEG/WebP/AVIF. */
  quality?: number;
  width?: number;
  height?: number;
  fit?: 'contain' | 'cover' | 'stretch';
  /** Fill for formats without transparency (JPEG) and for letterboxing. */
  background?: string;
  /** Frame time when several images become an animated GIF. */
  gifDelayMs?: number;
}

const extOf = (name: string) => name.toLowerCase().split('.').pop() ?? '';

/** Decodes any supported image into RGBA pages (TIFF and GIF may have several). */
export async function decodeImageFile(file: Blob, name: string): Promise<RgbaImage[]> {
  const ext = extOf(name);
  if (ext === 'tif' || ext === 'tiff') return decodeTiff(new Uint8Array(await file.arrayBuffer()));
  if (ext === 'psd' || ext === 'psb') return [decodePsd(new Uint8Array(await file.arrayBuffer()))];
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (ext === 'heic' || ext === 'heif') {
      throw new Error('This browser cannot decode HEIC photos (Safari can). Open the file in Safari or the desktop app, or export it as JPEG on the device first.');
    }
    throw new Error(`Could not read ${name} as an image.`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.drawImage(bitmap, 0, 0);
  const { width, height } = bitmap;
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;
  return [{ width, height, data }];
}

export function rgbaToCanvas(img: RgbaImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  const pixels = new Uint8ClampedArray(img.data.buffer as ArrayBuffer, img.data.byteOffset, img.data.byteLength);
  ctx.putImageData(new ImageData(pixels, img.width, img.height), 0, 0);
  return canvas;
}

function canvasToRgba(canvas: HTMLCanvasElement): RgbaImage {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

/** Resizes to the requested box (keeping aspect ratio unless `stretch`). */
export function resizeRgba(img: RgbaImage, opts: Pick<ImageConvertOptions, 'width' | 'height' | 'fit' | 'background'>): RgbaImage {
  if (!opts.width && !opts.height) return img;
  const fit = opts.fit ?? 'contain';
  const ratio = img.width / img.height;
  let boxW = opts.width ?? Math.round((opts.height ?? img.height) * ratio);
  let boxH = opts.height ?? Math.round((opts.width ?? img.width) / ratio);
  boxW = Math.max(1, Math.min(16384, Math.round(boxW)));
  boxH = Math.max(1, Math.min(16384, Math.round(boxH)));
  let drawW = boxW;
  let drawH = boxH;
  if (fit !== 'stretch' && opts.width && opts.height) {
    const scale = fit === 'contain' ? Math.min(boxW / img.width, boxH / img.height) : Math.max(boxW / img.width, boxH / img.height);
    drawW = img.width * scale;
    drawH = img.height * scale;
  }
  const src = rgbaToCanvas(img);
  const out = document.createElement('canvas');
  out.width = boxW;
  out.height = boxH;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  if (opts.background && fit === 'contain') {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, boxW, boxH);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (boxW - drawW) / 2, (boxH - drawH) / 2, drawW, drawH);
  src.width = src.height = 0;
  return canvasToRgba(out);
}

async function canvasBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  // Browsers silently fall back to PNG for types they cannot encode; never mislabel output.
  if (!blob || blob.type !== mime) {
    const label = mime.split('/')[1].toUpperCase();
    throw new Error(`This browser cannot encode ${label} images. Choose WebP or PNG instead${label === 'AVIF' ? ' (AVIF encoding is available in some browsers only)' : ''}.`);
  }
  return blob;
}

export async function canEncode(mime: string): Promise<boolean> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime));
  return !!blob && blob.type === mime;
}

export async function encodeImages(images: RgbaImage[], target: ImageTarget, opts: ImageConvertOptions = {}): Promise<Blob> {
  const first = images[0];
  if (!first) throw new Error('There is no image to encode.');
  const mime = IMAGE_MIME[target];
  switch (target) {
    case 'gif':
      return new Blob([encodeGif(images, { delayMs: opts.gifDelayMs ?? 500 }) as Uint8Array<ArrayBuffer>], { type: mime });
    case 'bmp':
      return new Blob([encodeBmp(first) as Uint8Array<ArrayBuffer>], { type: mime });
    case 'tiff':
      return new Blob([encodeTiff(first) as Uint8Array<ArrayBuffer>], { type: mime });
    case 'ico': {
      const max = Math.min(256, Math.max(first.width, first.height));
      const sizes = ICO_SIZES.filter((s) => s <= max);
      if (!sizes.length) sizes.push(16);
      const entries = [];
      for (const size of sizes) {
        const square = resizeRgba(first, { width: size, height: size, fit: 'contain' });
        const png = await canvasBlob(rgbaToCanvas(square), 'image/png');
        entries.push({ width: size, height: size, png: new Uint8Array(await png.arrayBuffer()) });
      }
      return new Blob([encodeIco(entries) as Uint8Array<ArrayBuffer>], { type: mime });
    }
    default: {
      const canvas = rgbaToCanvas(first);
      if (target === 'jpg') {
        // JPEG has no transparency: composite onto the background colour.
        const flat = document.createElement('canvas');
        flat.width = canvas.width;
        flat.height = canvas.height;
        const ctx = flat.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available.');
        ctx.fillStyle = opts.background ?? '#ffffff';
        ctx.fillRect(0, 0, flat.width, flat.height);
        ctx.drawImage(canvas, 0, 0);
        return canvasBlob(flat, mime, opts.quality ?? 0.9);
      }
      return canvasBlob(canvas, mime, target === 'png' ? undefined : opts.quality ?? 0.9);
    }
  }
}

/** Converts one image file. Multi-page sources keep every page only where the target can (GIF). */
export async function convertImage(file: Blob, name: string, target: ImageTarget, opts: ImageConvertOptions = {}): Promise<{ blob: Blob; fileName: string }> {
  const pages = (await decodeImageFile(file, name)).map((p) => resizeRgba(p, opts));
  const blob = await encodeImages(target === 'gif' ? pages : pages.slice(0, 1), target, opts);
  return { blob, fileName: `${name.replace(/\.[^/.]+$/, '')}.${target}` };
}

/** Builds an animated GIF from several images (frames are fitted to the first one's size). */
export async function imagesToAnimatedGif(files: { file: Blob; name: string }[], opts: { delayMs: number; width?: number }): Promise<Blob> {
  const frames: RgbaImage[] = [];
  let size: { width: number; height: number } | null = null;
  for (const { file, name } of files) {
    const [img] = await decodeImageFile(file, name);
    if (!size) {
      const scale = opts.width ? opts.width / img.width : Math.min(1, 800 / Math.max(img.width, img.height));
      size = { width: Math.round(img.width * scale), height: Math.round(img.height * scale) };
    }
    frames.push(resizeRgba(img, { ...size, fit: 'contain', background: '#ffffff' }));
  }
  return new Blob([encodeGif(frames, { delayMs: opts.delayMs }) as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
}
