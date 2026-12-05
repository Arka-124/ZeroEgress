import * as gifencModule from 'gifenc';
import UTIF from 'utif';

// The bundler loads gifenc's ES build (named exports); Node loads its CommonJS build, where
// the functions hang off the default export instead.
type Gifenc = typeof gifencModule;
const gifencDefault = (gifencModule as unknown as { default?: Partial<Gifenc> }).default;
const { GIFEncoder, quantize, applyPalette } = (gifencDefault?.GIFEncoder ? gifencDefault : gifencModule) as Gifenc;

/**
 * Pure image codecs: they take and return raw RGBA pixels, so they run in the page, a
 * worker or Node tests. Browsers decode PNG/JPEG/WebP/GIF/BMP/ICO/AVIF natively; these fill
 * the gaps (encoding BMP, ICO, GIF, TIFF; decoding TIFF and Photoshop PSD).
 */

export interface RgbaImage {
  width: number;
  height: number;
  /** width × height × 4 bytes, straight (non-premultiplied) alpha. */
  data: Uint8Array | Uint8ClampedArray;
}

function hasTransparency(img: RgbaImage): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 255) return true;
  return false;
}

/* ================================================================== BMP */

/**
 * Windows bitmap. Opaque images are written as classic 24-bit BMPs (readable everywhere);
 * images with transparency as 32-bit BGRA with a V4 header and alpha mask.
 */
export function encodeBmp(img: RgbaImage): Uint8Array {
  const alpha = hasTransparency(img);
  const bpp = alpha ? 32 : 24;
  const rowSize = Math.ceil((img.width * bpp) / 32) * 4;
  const headerSize = alpha ? 108 : 40;
  const pixelOffset = 14 + headerSize;
  const size = pixelOffset + rowSize * img.height;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  v.setUint32(2, size, true);
  v.setUint32(10, pixelOffset, true);
  v.setUint32(14, headerSize, true);
  v.setInt32(18, img.width, true);
  v.setInt32(22, img.height, true); // positive: rows stored bottom-up
  v.setUint16(26, 1, true);
  v.setUint16(28, bpp, true);
  v.setUint32(30, alpha ? 3 : 0, true); // BI_BITFIELDS : BI_RGB
  v.setUint32(34, rowSize * img.height, true);
  v.setInt32(38, 2835, true); // 72 dpi
  v.setInt32(42, 2835, true);
  if (alpha) {
    v.setUint32(54, 0x00ff0000, true); // red mask
    v.setUint32(58, 0x0000ff00, true);
    v.setUint32(62, 0x000000ff, true);
    v.setUint32(66, 0xff000000, true); // alpha mask
    v.setUint32(70, 0x73524742, true); // 'sRGB'
  }
  for (let y = 0; y < img.height; y++) {
    const row = pixelOffset + (img.height - 1 - y) * rowSize;
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const d = row + x * (bpp / 8);
      out[d] = img.data[s + 2];
      out[d + 1] = img.data[s + 1];
      out[d + 2] = img.data[s];
      if (alpha) out[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

/* ================================================================== ICO */

/** Builds a Windows icon from PNG-encoded images (one per size, up to 256×256). */
export function encodeIco(entries: { width: number; height: number; png: Uint8Array }[]): Uint8Array {
  if (!entries.length) throw new Error('An icon needs at least one image.');
  const sorted = [...entries].sort((a, b) => a.width - b.width);
  const headerSize = 6 + 16 * sorted.length;
  const total = headerSize + sorted.reduce((s, e) => s + e.png.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, sorted.length, true);
  let offset = headerSize;
  sorted.forEach((e, i) => {
    if (e.width > 256 || e.height > 256) throw new Error('Icon images can be at most 256×256.');
    const at = 6 + i * 16;
    out[at] = e.width === 256 ? 0 : e.width;
    out[at + 1] = e.height === 256 ? 0 : e.height;
    v.setUint16(at + 4, 1, true); // planes
    v.setUint16(at + 6, 32, true); // bit depth
    v.setUint32(at + 8, e.png.length, true);
    v.setUint32(at + 12, offset, true);
    out.set(e.png, offset);
    offset += e.png.length;
  });
  return out;
}

export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256] as const;

/* ================================================================== GIF */

/**
 * GIF with a palette quantised per frame (256 colours, 1-bit transparency). Several frames
 * make an animation; `delayMs` is the time each frame is shown.
 */
export function encodeGif(frames: RgbaImage[], opts: { delayMs?: number; loop?: boolean } = {}): Uint8Array {
  if (!frames.length) throw new Error('A GIF needs at least one frame.');
  const gif = GIFEncoder();
  const { width, height } = frames[0];
  for (const frame of frames) {
    if (frame.width !== width || frame.height !== height) throw new Error('All GIF frames must be the same size.');
    const rgba = frame.data instanceof Uint8ClampedArray ? new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength) : frame.data;
    const transparent = hasTransparency(frame);
    const palette = quantize(rgba, 256, { format: transparent ? 'rgba4444' : 'rgb565', oneBitAlpha: transparent });
    const index = applyPalette(rgba, palette, transparent ? 'rgba4444' : 'rgb565');
    const transparentIndex = transparent ? palette.findIndex((c) => c.length > 3 && c[3] === 0) : -1;
    gif.writeFrame(index, width, height, {
      palette,
      delay: opts.delayMs ?? 100,
      repeat: opts.loop === false ? -1 : 0,
      transparent: transparentIndex >= 0,
      transparentIndex: Math.max(0, transparentIndex),
    });
  }
  gif.finish();
  return gif.bytes();
}

/* ================================================================== TIFF */

export function encodeTiff(img: RgbaImage): Uint8Array {
  const rgba = img.data instanceof Uint8Array ? img.data : new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  return new Uint8Array(UTIF.encodeImage(rgba, img.width, img.height));
}

/** Decodes every page of a TIFF (baseline, LZW, Deflate, PackBits, CCITT, JPEG-in-TIFF). */
export function decodeTiff(bytes: Uint8Array): RgbaImage[] {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const ifds = UTIF.decode(buffer);
  const pages: RgbaImage[] = [];
  for (const ifd of ifds) {
    UTIF.decodeImage(buffer, ifd, ifds);
    if (!ifd.width || !ifd.height) continue;
    pages.push({ width: ifd.width, height: ifd.height, data: new Uint8Array(UTIF.toRGBA8(ifd)) });
  }
  if (!pages.length) throw new Error('This TIFF has no readable images.');
  return pages;
}

/* ================================================================== PSD */

function unpackBits(src: Uint8Array, pos: number, length: number, out: Uint8Array, outPos: number, outLength: number): void {
  const end = pos + length;
  let o = outPos;
  const outEnd = outPos + outLength;
  while (pos < end && o < outEnd) {
    const n = (src[pos++] << 24) >> 24;
    if (n >= 0) {
      const count = n + 1;
      for (let i = 0; i < count && o < outEnd; i++) out[o++] = src[pos++];
    } else if (n !== -128) {
      const count = 1 - n;
      const value = src[pos++];
      for (let i = 0; i < count && o < outEnd; i++) out[o++] = value;
    }
  }
}

/**
 * Reads the flattened composite that Photoshop stores in every PSD/PSB ("maximise
 * compatibility"), in RGB, greyscale or CMYK, 8 or 16 bits per channel.
 */
export function decodePsd(bytes: Uint8Array): RgbaImage {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0x38425053) throw new Error('This is not a Photoshop file.');
  const version = v.getUint16(4);
  const psb = version === 2;
  const channels = v.getUint16(12);
  const height = v.getUint32(14);
  const width = v.getUint32(18);
  const depth = v.getUint16(22);
  const mode = v.getUint16(24);
  if (depth !== 8 && depth !== 16) throw new Error(`${depth}-bit Photoshop files are not supported.`);
  if (![1, 3, 4].includes(mode)) throw new Error('Only RGB, greyscale and CMYK Photoshop files are supported.');

  let pos = 26;
  pos += 4 + v.getUint32(pos); // colour mode data
  pos += 4 + v.getUint32(pos); // image resources
  const layerLen = psb ? Number(v.getBigUint64(pos)) : v.getUint32(pos);
  pos += (psb ? 8 : 4) + layerLen; // layer and mask information
  const compression = v.getUint16(pos);
  pos += 2;

  const bytesPerSample = depth / 8;
  const planeSize = width * height * bytesPerSample;
  const planes = new Uint8Array(planeSize * channels);
  if (compression === 0) {
    planes.set(bytes.subarray(pos, pos + planes.length));
  } else if (compression === 1) {
    const countSize = psb ? 4 : 2;
    const rows = channels * height;
    const counts: number[] = [];
    for (let r = 0; r < rows; r++) counts.push(psb ? v.getUint32(pos + r * 4) : v.getUint16(pos + r * 2));
    let data = pos + rows * countSize;
    const rowBytes = width * bytesPerSample;
    for (let r = 0; r < rows; r++) {
      unpackBits(bytes, data, counts[r], planes, r * rowBytes, rowBytes);
      data += counts[r];
    }
  } else {
    throw new Error('This Photoshop file uses ZIP compression for its composite, which is not supported.');
  }

  const sample = (channel: number, i: number) => planes[channel * planeSize + i * bytesPerSample];
  const out = new Uint8Array(width * height * 4);
  const hasAlpha = (mode === 3 && channels > 3) || (mode === 1 && channels > 1) || (mode === 4 && channels > 4);
  for (let i = 0; i < width * height; i++) {
    let r: number;
    let g: number;
    let b: number;
    let a = 255;
    if (mode === 3) {
      r = sample(0, i);
      g = sample(1, i);
      b = sample(2, i);
      if (hasAlpha) a = sample(3, i);
    } else if (mode === 1) {
      r = g = b = sample(0, i);
      if (hasAlpha) a = sample(1, i);
    } else {
      // Photoshop stores CMYK inverted (0 = full ink).
      const c = 255 - sample(0, i);
      const m = 255 - sample(1, i);
      const y = 255 - sample(2, i);
      const k = 255 - sample(3, i);
      r = Math.round(((255 - c) * (255 - k)) / 255);
      g = Math.round(((255 - m) * (255 - k)) / 255);
      b = Math.round(((255 - y) * (255 - k)) / 255);
      if (hasAlpha) a = sample(4, i);
    }
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  }
  return { width, height, data: out };
}
