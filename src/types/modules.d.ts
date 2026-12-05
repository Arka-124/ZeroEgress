declare module 'pdf-lib-encrypt' {
  import type * as pdfLib from 'pdf-lib';
  export function configure(lib: typeof pdfLib): void;
  export function lock(
    plainBytes: Uint8Array | ArrayBuffer,
    password?: string,
    opts?: { permissions?: number; algo?: 'aes256' | 'rc4' }
  ): Promise<Uint8Array>;
  export function unlockInPlace(doc: pdfLib.PDFDocument, password?: string): Promise<boolean>;
}

declare module 'wawoff2' {
  export function compress(input: Uint8Array): Promise<Uint8Array>;
  export function decompress(input: Uint8Array): Promise<Uint8Array>;
}

declare module 'potrace-wasm' {
  export interface PotraceOptions {
    turnPolicy?: 'black' | 'white' | 'left' | 'right' | 'minority' | 'majority';
    turdSize?: number;
    alphaMax?: number;
    optCurve?: boolean;
    optTolerance?: number;
    threshold?: number;
    blackOnWhite?: boolean;
    color?: string;
    background?: string;
  }
  export function loadFromCanvas(canvas: HTMLCanvasElement, options?: PotraceOptions): Promise<string>;
  const defaultExport: {
    loadFromCanvas: typeof loadFromCanvas;
  };
  export default defaultExport;
}

declare module 'mammoth' {
  export interface MammothResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }
  export function convertToHtml(input: { arrayBuffer: ArrayBuffer } | { buffer: Buffer }): Promise<MammothResult>;
  export function extractRawText(input: { arrayBuffer: ArrayBuffer } | { buffer: Buffer }): Promise<MammothResult>;
  export function convertToMarkdown(input: { arrayBuffer: ArrayBuffer } | { buffer: Buffer }): Promise<MammothResult>;
}

declare module 'gifenc' {
  export type GifFormat = 'rgb565' | 'rgb444' | 'rgba4444';
  export type GifPalette = number[][];
  export interface GifFrameOptions {
    palette?: GifPalette;
    delay?: number;
    repeat?: number;
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number;
  }
  export interface GifEncoderInstance {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: GifFrameOptions): void;
    finish(): void;
    bytes(): Uint8Array;
    reset(): void;
  }
  export function GIFEncoder(opts?: { auto?: boolean; initialCapacity?: number }): GifEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    opts?: { format?: GifFormat; oneBitAlpha?: boolean | number; clearAlpha?: boolean; clearAlphaThreshold?: number; clearAlphaColor?: number }
  ): GifPalette;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: GifPalette, format?: GifFormat): Uint8Array;
}

declare module 'utif' {
  export interface UtifIfd {
    width: number;
    height: number;
    [tag: string]: unknown;
  }
  const UTIF: {
    encodeImage(rgba: Uint8Array, width: number, height: number, metadata?: Record<string, unknown>): ArrayBuffer;
    decode(buffer: ArrayBuffer): UtifIfd[];
    decodeImage(buffer: ArrayBuffer, ifd: UtifIfd, ifds?: UtifIfd[]): void;
    toRGBA8(ifd: UtifIfd): Uint8Array;
  };
  export default UTIF;
}
