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
