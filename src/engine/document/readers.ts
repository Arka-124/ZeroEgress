import { unzipSync, strFromU8 } from 'fflate';
import { findAll, findFirst, localName, parseMarkup, textOf, type MarkupElement, type MarkupNode } from './markup.ts';
import { htmlToDocModel, textToDocModel, type Block, type DocModel, type Run } from './docModel.ts';
import type { PageText } from '../pdf/pdfText.ts';

/* ================================================================== helpers */

function zipEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes);
  } catch {
    throw new Error('The file is not a valid ZIP-based document (it may be damaged or password-protected).');
  }
}

function resolvePath(base: string, relative: string): string {
  if (relative.startsWith('/')) return relative.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of decodeURIComponent(relative.split('#')[0]).split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function imageMime(path: string, data?: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (data && data[0] === 0x89 && data[1] === 0x50) return 'image/png';
  if (data && data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg';
  if (/\.png$/i.test(path)) return 'image/png';
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg';
  return null;
}

/* ================================================================== Markdown */

export async function markdownToDocModel(markdown: string, title?: string): Promise<DocModel> {
  const { marked } = await import('marked');
  const html = await marked.parse(markdown, { gfm: true, breaks: false });
  const model = htmlToDocModel(html);
  return { ...model, title: title ?? model.title };
}

/* ================================================================== Word (.docx) */

export async function docxToDocModel(bytes: Uint8Array, title?: string): Promise<DocModel> {
  const mod = await import('mammoth');
  // mammoth is CommonJS: depending on the bundler its API is the namespace or its default.
  const mammoth = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  // mammoth's browser build reads an ArrayBuffer; its Node build (tests) wants a Buffer.
  const NodeBuffer = (globalThis as { Buffer?: { from(data: Uint8Array): unknown } }).Buffer;
  const input = (NodeBuffer && typeof window === 'undefined' ? { buffer: NodeBuffer.from(bytes) } : { arrayBuffer }) as { arrayBuffer: ArrayBuffer };
  const result = await mammoth.convertToHtml(input);
  const model = htmlToDocModel(result.value);
  return { ...model, title: title ?? model.title };
}

/* ================================================================== OpenDocument text (.odt) */

export function odtToDocModel(bytes: Uint8Array, title?: string): DocModel {
  const files = zipEntries(bytes);
  const content = files['content.xml'];
  if (!content) throw new Error('This ODT file has no content.xml.');
  const root = parseMarkup(strFromU8(content), { xml: true });
  const styles = new Map<string, Partial<Run>>();
  const orderedLists = new Set<string>();
  for (const style of findAll(root, 'style')) {
    const name = style.attrs['style:name'];
    const props = findFirst(style, 'text-properties');
    if (!name || !props) continue;
    styles.set(name, {
      bold: props.attrs['fo:font-weight'] === 'bold' || undefined,
      italic: props.attrs['fo:font-style'] === 'italic' || undefined,
      underline: (props.attrs['style:text-underline-style'] ?? 'none') !== 'none' || undefined,
    });
  }
  for (const listStyle of findAll(root, 'list-style')) {
    if (findFirst(listStyle, 'list-level-style-number')) orderedLists.add(listStyle.attrs['style:name']);
  }

  const inline = (node: MarkupNode, style: Partial<Run>, out: Run[]) => {
    if (node.type === 'text') {
      out.push({ text: node.text, ...style });
      return;
    }
    const name = localName(node.name);
    if (name === 's') out.push({ text: ' '.repeat(Number(node.attrs['text:c'] ?? 1)), ...style });
    else if (name === 'tab') out.push({ text: '\t', ...style });
    else if (name === 'line-break') out.push({ text: '\n', ...style });
    else if (name === 'note' || name === 'annotation') return;
    else {
      const next = { ...style, ...(styles.get(node.attrs['text:style-name']) ?? {}) };
      if (name === 'a' && node.attrs['xlink:href']) next.link = node.attrs['xlink:href'];
      for (const child of node.children) inline(child, next, out);
    }
  };
  const runsOf = (el: MarkupElement) => {
    const out: Run[] = [];
    const base = styles.get(el.attrs['text:style-name']) ?? {};
    for (const child of el.children) {
      if (child.type === 'element' && localName(child.name) === 'frame') continue;
      inline(child, base, out);
    }
    return out.filter((r) => r.text);
  };

  const blocksOf = (el: MarkupElement): Block[] => {
    const out: Block[] = [];
    for (const child of el.children) {
      if (child.type !== 'element') continue;
      const name = localName(child.name);
      if (name === 'h') {
        const level = Math.min(6, Math.max(1, Number(child.attrs['text:outline-level'] ?? 1))) as 1 | 2 | 3 | 4 | 5 | 6;
        out.push({ type: 'heading', level, runs: runsOf(child) });
      } else if (name === 'p') {
        for (const image of findAll(child, 'image')) {
          const path = image.attrs['xlink:href'];
          const data = path ? files[path] : undefined;
          const mime = data ? imageMime(path, data) : null;
          if (data && mime) out.push({ type: 'image', data, mime });
        }
        const runs = runsOf(child);
        if (runs.some((r) => r.text.trim())) out.push({ type: 'paragraph', runs });
      } else if (name === 'list') {
        const items = child.children
          .filter((c): c is MarkupElement => c.type === 'element' && localName(c.name) === 'list-item')
          .map(blocksOf)
          .filter((b) => b.length);
        if (items.length) out.push({ type: 'list', ordered: orderedLists.has(child.attrs['text:style-name']), items });
      } else if (name === 'table') {
        const rows = findAll(child, 'table-row').map((row) =>
          row.children
            .filter((c): c is MarkupElement => c.type === 'element' && localName(c.name) === 'table-cell')
            .map((cell) => blocksOf(cell).flatMap((b) => ('runs' in b ? [...b.runs, { text: ' ' }] : [])))
        );
        if (rows.length) out.push({ type: 'table', rows, header: false });
      } else if (['section', 'text', 'body', 'index-body', 'table-of-content'].includes(name)) {
        out.push(...blocksOf(child));
      } else if (name === 'soft-page-break') {
        // ignore layout hints
      }
    }
    return out;
  };

  const body = findFirst(root, 'text') ?? root;
  return { title, blocks: blocksOf(body) };
}

/* ================================================================== Rich Text Format (.rtf) */

const CP1252_HIGH: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹',
  0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™',
  0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

const RTF_SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
  'footnote', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping',
  'latentstyles', 'datastore', 'object', 'fldinst', 'filetbl', 'revtbl', 'pgdsctbl', 'operator', 'author',
]);

export function rtfToDocModel(source: string, title?: string): DocModel {
  if (!source.startsWith('{\\rtf')) throw new Error('This is not an RTF document.');
  const blocks: Block[] = [];
  let runs: Run[] = [];
  interface State {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    skip: boolean;
    uc: number;
  }
  const stack: State[] = [];
  let state: State = { bold: false, italic: false, underline: false, skip: false, uc: 1 };
  let skipChars = 0;
  let inTableRow: Run[][] | null = null;
  let tableRows: Run[][][] = [];

  const emit = (text: string) => {
    if (state.skip || !text) return;
    if (skipChars > 0) {
      const drop = Math.min(skipChars, text.length);
      skipChars -= drop;
      text = text.slice(drop);
      if (!text) return;
    }
    runs.push({ text, bold: state.bold || undefined, italic: state.italic || undefined, underline: state.underline || undefined });
  };
  const flushTable = () => {
    if (tableRows.length) blocks.push({ type: 'table', rows: tableRows, header: false });
    tableRows = [];
  };
  const endParagraph = () => {
    const clean = runs.filter((r) => r.text);
    runs = [];
    if (inTableRow) return;
    flushTable();
    if (clean.some((r) => r.text.trim())) blocks.push({ type: 'paragraph', runs: clean });
  };

  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '{') {
      stack.push({ ...state });
      i++;
      if (source.startsWith('\\*', i)) state.skip = true;
      continue;
    }
    if (ch === '}') {
      state = stack.pop() ?? state;
      i++;
      continue;
    }
    if (ch === '\\') {
      const next = source[i + 1];
      if (next === '\\' || next === '{' || next === '}') {
        emit(next);
        i += 2;
        continue;
      }
      if (next === "'") {
        const code = parseInt(source.slice(i + 2, i + 4), 16);
        emit(code >= 0x80 && code <= 0x9f ? CP1252_HIGH[code] ?? '' : String.fromCharCode(code));
        i += 4;
        continue;
      }
      if (next === '~') {
        emit(' ');
        i += 2;
        continue;
      }
      if (next === '\n' || next === '\r') {
        endParagraph();
        i += 2;
        continue;
      }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(source.slice(i, i + 40));
      if (!m) {
        i += 2;
        continue;
      }
      i += m[0].length;
      const word = m[1];
      const param = m[2] !== undefined ? Number(m[2]) : undefined;
      if (RTF_SKIP_DESTINATIONS.has(word)) {
        state.skip = true;
        continue;
      }
      switch (word) {
        case 'par':
        case 'sect':
          endParagraph();
          break;
        case 'line':
          emit('\n');
          break;
        case 'tab':
          emit('\t');
          break;
        case 'page':
          endParagraph();
          blocks.push({ type: 'pagebreak' });
          break;
        case 'b':
          state.bold = param !== 0;
          break;
        case 'i':
          state.italic = param !== 0;
          break;
        case 'ul':
          state.underline = param !== 0;
          break;
        case 'ulnone':
          state.underline = false;
          break;
        case 'plain':
          state.bold = state.italic = state.underline = false;
          break;
        case 'uc':
          state.uc = param ?? 1;
          break;
        case 'u': {
          let code = param ?? 0;
          if (code < 0) code += 65536;
          emit(String.fromCharCode(code));
          skipChars = state.uc;
          break;
        }
        case 'emdash':
          emit('—');
          break;
        case 'endash':
          emit('–');
          break;
        case 'bullet':
          emit('•');
          break;
        case 'lquote':
          emit('‘');
          break;
        case 'rquote':
          emit('’');
          break;
        case 'ldblquote':
          emit('“');
          break;
        case 'rdblquote':
          emit('”');
          break;
        case 'trowd':
          inTableRow = [];
          break;
        case 'cell':
          if (inTableRow) {
            inTableRow.push(runs.filter((r) => r.text));
            runs = [];
          }
          break;
        case 'row':
          if (inTableRow) {
            tableRows.push(inTableRow);
            inTableRow = null;
          }
          break;
        default:
          break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    const nextSpecial = source.slice(i).search(/[\\{}\r\n]/);
    const end = nextSpecial === -1 ? source.length : i + nextSpecial;
    emit(source.slice(i, end));
    i = end;
  }
  endParagraph();
  flushTable();
  return { title, blocks };
}

/* ================================================================== EPUB */

export function epubToDocModel(bytes: Uint8Array): DocModel {
  const files = zipEntries(bytes);
  const container = files['META-INF/container.xml'];
  if (!container) throw new Error('This EPUB has no META-INF/container.xml.');
  const rootfile = findFirst(parseMarkup(strFromU8(container), { xml: true }), 'rootfile')?.attrs['full-path'];
  if (!rootfile || !files[rootfile]) throw new Error('This EPUB does not name its package document.');
  const opf = parseMarkup(strFromU8(files[rootfile]), { xml: true });
  const title = textOf(findFirst(opf, 'title') ?? { type: 'text', text: '' }).trim() || undefined;
  const author = textOf(findFirst(opf, 'creator') ?? { type: 'text', text: '' }).trim() || undefined;
  const manifest = new Map<string, string>();
  for (const item of findAll(opf, 'item')) manifest.set(item.attrs.id, resolvePath(rootfile, item.attrs.href ?? ''));
  const blocks: Block[] = [];
  for (const ref of findAll(opf, 'itemref')) {
    const path = manifest.get(ref.attrs.idref);
    if (!path || !files[path]) continue;
    const chapter = htmlToDocModel(strFromU8(files[path]), (src) => {
      const target = resolvePath(path, src);
      const data = files[target];
      const mime = data ? imageMime(target, data) : null;
      return data && mime ? { data, mime } : null;
    });
    if (blocks.length && chapter.blocks.length) blocks.push({ type: 'pagebreak' });
    blocks.push(...chapter.blocks);
  }
  return { title, author, blocks };
}

/* ================================================================== FictionBook (.fb2) */

export function fb2ToDocModel(source: string): DocModel {
  const root = parseMarkup(source, { xml: true });
  const titleInfo = findFirst(root, 'title-info');
  const title = titleInfo ? textOf(findFirst(titleInfo, 'book-title') ?? { type: 'text', text: '' }).trim() : undefined;
  const html = textOfFb2(findFirst(root, 'body') ?? root);
  return { ...htmlToDocModel(html), title };
}

function textOfFb2(node: MarkupElement): string {
  const map: Record<string, string> = { title: 'h2', subtitle: 'h3', p: 'p', emphasis: 'em', strong: 'strong', section: 'section', epigraph: 'blockquote', cite: 'blockquote', poem: 'div', stanza: 'div', v: 'p' };
  return node.children
    .map((c) => {
      if (c.type === 'text') return c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const tag = map[localName(c.name)];
      const inner = textOfFb2(c);
      return tag ? `<${tag}>${inner}</${tag}>` : inner;
    })
    .join('');
}

/* ================================================================== MOBI / PRC (PalmDOC) */

function palmDocDecompress(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const c = data[i++];
    if (c >= 1 && c <= 8) {
      for (let k = 0; k < c && i < data.length; k++) out.push(data[i++]);
    } else if (c < 0x80) {
      out.push(c);
    } else if (c >= 0xc0) {
      out.push(0x20, c ^ 0x80);
    } else {
      const pair = (c << 8) | data[i++];
      const distance = (pair >> 3) & 0x7ff;
      const length = (pair & 7) + 3;
      for (let k = 0; k < length; k++) out.push(out[out.length - distance] ?? 0x20);
    }
  }
  return Uint8Array.from(out);
}

function trailingEntrySize(data: Uint8Array, end: number): number {
  let num = 0;
  for (let k = Math.max(0, end - 4); k < end; k++) {
    const v = data[k];
    if (v & 0x80) num = 0;
    num = (num << 7) | (v & 0x7f);
  }
  return num;
}

export function mobiToDocModel(bytes: Uint8Array): DocModel {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = strFromU8(bytes.subarray(60, 68), true);
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') throw new Error('This is not a MOBI/PRC e-book.');
  const recordCount = view.getUint16(76);
  const offsets = Array.from({ length: recordCount }, (_, i) => view.getUint32(78 + i * 8));
  const record = (n: number) => bytes.subarray(offsets[n], n + 1 < recordCount ? offsets[n + 1] : bytes.length);

  const r0 = record(0);
  const r0v = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
  const compression = r0v.getUint16(0);
  const textRecords = r0v.getUint16(8);
  const encryption = r0v.getUint16(12);
  if (encryption !== 0) throw new Error('This e-book is DRM-protected, so it cannot be converted.');
  if (compression === 17480) throw new Error('This MOBI uses HUFF/CDIC compression, which is not supported yet.');

  let encoding = 1252;
  let extraFlags = 0;
  let title: string | undefined;
  if (r0.length > 20 && strFromU8(r0.subarray(16, 20), true) === 'MOBI') {
    const headerLength = r0v.getUint32(20);
    encoding = r0v.getUint32(28);
    const nameOffset = r0v.getUint32(84);
    const nameLength = r0v.getUint32(88);
    if (nameOffset + nameLength <= r0.length) {
      const nameBytes = r0.subarray(nameOffset, nameOffset + nameLength);
      title = encoding === 65001 ? new TextDecoder('utf-8').decode(nameBytes) : new TextDecoder('windows-1252').decode(nameBytes);
    }
    if (headerLength >= 0xe4 && r0.length >= 16 + 0xe4) extraFlags = r0v.getUint16(16 + 0xe2);
  }

  const parts: Uint8Array[] = [];
  for (let n = 1; n <= textRecords && n < recordCount; n++) {
    let data = record(n);
    let end = data.length;
    for (let flags = extraFlags >> 1; flags; flags >>= 1) {
      if (flags & 1) end -= trailingEntrySize(data, end);
    }
    if (extraFlags & 1) end -= (data[end - 1] & 0x3) + 1;
    data = data.subarray(0, Math.max(0, end));
    parts.push(compression === 2 ? palmDocDecompress(data) : data);
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const all = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    all.set(p, pos);
    pos += p.length;
  }
  const text = new TextDecoder(encoding === 65001 ? 'utf-8' : 'windows-1252').decode(all);
  const model = /<\w/.test(text) ? htmlToDocModel(text) : textToDocModel(text);
  return { ...model, title: title ?? model.title };
}

/* ================================================================== PowerPoint (.pptx) */

export interface SlideRun extends Run {
  size?: number;
  color?: string;
}

export interface SlideParagraph {
  runs: SlideRun[];
  level: number;
  align?: 'left' | 'center' | 'right';
  bullet: boolean;
}

export type SlideShape =
  | { kind: 'text'; x: number; y: number; w: number; h: number; paragraphs: SlideParagraph[]; isTitle: boolean; fill?: string }
  | { kind: 'image'; x: number; y: number; w: number; h: number; data: Uint8Array; mime: 'image/png' | 'image/jpeg' }
  | { kind: 'table'; x: number; y: number; w: number; h: number; rows: string[][] };

export interface Presentation {
  width: number;
  height: number;
  slides: { shapes: SlideShape[]; notes?: string }[];
}

interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

function readFrame(el: MarkupElement | undefined): Frame | undefined {
  const xfrm = el ? findFirst(el, 'xfrm') : undefined;
  const off = xfrm ? findFirst(xfrm, 'off') : undefined;
  const ext = xfrm ? findFirst(xfrm, 'ext') : undefined;
  if (!off || !ext) return undefined;
  return { x: Number(off.attrs.x) || 0, y: Number(off.attrs.y) || 0, w: Number(ext.attrs.cx) || 0, h: Number(ext.attrs.cy) || 0 };
}

function relsOf(files: Record<string, Uint8Array>, partPath: string): Map<string, { target: string; type: string }> {
  const dir = partPath.split('/').slice(0, -1).join('/');
  const name = partPath.split('/').pop();
  const relsPath = `${dir}/_rels/${name}.rels`;
  const map = new Map<string, { target: string; type: string }>();
  if (!files[relsPath]) return map;
  for (const rel of findAll(parseMarkup(strFromU8(files[relsPath]), { xml: true }), 'Relationship')) {
    if (rel.attrs.TargetMode === 'External') continue;
    map.set(rel.attrs.Id, { target: resolvePath(partPath, rel.attrs.Target ?? ''), type: rel.attrs.Type ?? '' });
  }
  return map;
}

function placeholderKey(sp: MarkupElement): string | undefined {
  const ph = findFirst(sp, 'ph');
  if (!ph) return undefined;
  return `${ph.attrs.type ?? 'body'}|${ph.attrs.idx ?? ''}`;
}

function placeholderFrames(files: Record<string, Uint8Array>, partPath: string): Map<string, Frame> {
  const frames = new Map<string, Frame>();
  if (!files[partPath]) return frames;
  for (const sp of findAll(parseMarkup(strFromU8(files[partPath]), { xml: true }), 'sp')) {
    const key = placeholderKey(sp);
    const frame = readFrame(findFirst(sp, 'spPr'));
    if (!key || !frame) continue;
    frames.set(key, frame);
    const type = key.split('|')[0];
    if (!frames.has(`${type}|`)) frames.set(`${type}|`, frame);
  }
  return frames;
}

export function readPptx(bytes: Uint8Array): Presentation {
  const files = zipEntries(bytes);
  const presPath = 'ppt/presentation.xml';
  if (!files[presPath]) throw new Error('This file is not a PowerPoint (.pptx) presentation.');
  const pres = parseMarkup(strFromU8(files[presPath]), { xml: true });
  const size = findFirst(pres, 'sldSz');
  const width = Number(size?.attrs.cx) || 9144000;
  const height = Number(size?.attrs.cy) || 6858000;
  const presRels = relsOf(files, presPath);
  const slidePaths = findAll(pres, 'sldId')
    .map((s) => presRels.get(s.attrs['r:id'])?.target)
    .filter((p): p is string => !!p && !!files[p]);

  const slides = slidePaths.map((slidePath) => {
    const slideRels = relsOf(files, slidePath);
    const layoutPath = [...slideRels.values()].find((r) => r.type.endsWith('/slideLayout'))?.target;
    const layoutFrames = layoutPath ? placeholderFrames(files, layoutPath) : new Map<string, Frame>();
    const masterPath = layoutPath ? [...relsOf(files, layoutPath).values()].find((r) => r.type.endsWith('/slideMaster'))?.target : undefined;
    const masterFrames = masterPath ? placeholderFrames(files, masterPath) : new Map<string, Frame>();
    const inherited = (sp: MarkupElement): Frame | undefined => {
      const key = placeholderKey(sp);
      if (!key) return undefined;
      const type = key.split('|')[0];
      return layoutFrames.get(key) ?? layoutFrames.get(`${type}|`) ?? masterFrames.get(key) ?? masterFrames.get(`${type}|`);
    };

    const root = parseMarkup(strFromU8(files[slidePath]), { xml: true });
    const shapes: SlideShape[] = [];
    const spTree = findFirst(root, 'spTree');
    const map = (f: Frame, t: (f: Frame) => Frame) => t(f);

    const walk = (container: MarkupElement, transform: (f: Frame) => Frame) => {
      for (const child of container.children) {
        if (child.type !== 'element') continue;
        const name = localName(child.name);
        if (name === 'sp') {
          const frame = readFrame(findFirst(child, 'spPr')) ?? inherited(child);
          const txBody = findFirst(child, 'txBody');
          if (!frame || !txBody) continue;
          const phType = findFirst(child, 'ph')?.attrs.type;
          const isTitle = phType === 'title' || phType === 'ctrTitle';
          const isBody = !!findFirst(child, 'ph') && !isTitle && phType !== 'subTitle';
          const paragraphs: SlideParagraph[] = findAll(txBody, 'p')
            .filter((p) => p.name.endsWith(':p') || p.name === 'p')
            .map((p) => {
              const pPr = p.children.find((c): c is MarkupElement => c.type === 'element' && localName(c.name) === 'pPr');
              const algn = pPr?.attrs.algn;
              const runs: SlideRun[] = [];
              for (const r of p.children) {
                if (r.type !== 'element') continue;
                const rn = localName(r.name);
                if (rn === 'br') runs.push({ text: '\n' });
                if (rn !== 'r' && rn !== 'fld') continue;
                const rPr = findFirst(r, 'rPr');
                const t = findFirst(r, 't');
                const color = rPr ? findFirst(rPr, 'srgbClr')?.attrs.val : undefined;
                runs.push({
                  text: t ? textOf(t) : '',
                  bold: rPr?.attrs.b === '1' || undefined,
                  italic: rPr?.attrs.i === '1' || undefined,
                  underline: (rPr?.attrs.u ?? 'none') !== 'none' || undefined,
                  size: rPr?.attrs.sz ? Number(rPr.attrs.sz) / 100 : undefined,
                  color,
                });
              }
              const hasBuNone = pPr ? !!findFirst(pPr, 'buNone') : false;
              const hasBuChar = pPr ? !!findFirst(pPr, 'buChar') || !!findFirst(pPr, 'buAutoNum') : false;
              return {
                runs,
                level: Number(pPr?.attrs.lvl ?? 0),
                align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : undefined,
                bullet: hasBuChar || (isBody && !hasBuNone),
              } as SlideParagraph;
            })
            .filter((p) => p.runs.some((r) => r.text.trim()));
          const fill = findFirst(findFirst(child, 'spPr') ?? child, 'solidFill');
          const fillColor = fill ? findFirst(fill, 'srgbClr')?.attrs.val : undefined;
          if (paragraphs.length) shapes.push({ kind: 'text', ...map(frame, transform), paragraphs, isTitle, fill: fillColor });
        } else if (name === 'pic') {
          const frame = readFrame(findFirst(child, 'spPr'));
          const embed = findFirst(child, 'blip')?.attrs['r:embed'];
          const target = embed ? slideRels.get(embed)?.target : undefined;
          const data = target ? files[target] : undefined;
          const mime = target && data ? imageMime(target, data) : null;
          if (frame && data && mime) shapes.push({ kind: 'image', ...map(frame, transform), data, mime });
        } else if (name === 'graphicFrame') {
          const frame = readFrame(child);
          const tbl = findFirst(child, 'tbl');
          if (frame && tbl) {
            const rows = findAll(tbl, 'tr').map((tr) => findAll(tr, 'tc').map((tc) => findAll(tc, 't').map(textOf).join(' ').trim()));
            shapes.push({ kind: 'table', ...map(frame, transform), rows });
          }
        } else if (name === 'grpSp') {
          const grpPr = findFirst(child, 'grpSpPr');
          const xfrm = grpPr ? findFirst(grpPr, 'xfrm') : undefined;
          const off = xfrm ? findFirst(xfrm, 'off') : undefined;
          const ext = xfrm ? findFirst(xfrm, 'ext') : undefined;
          const chOff = xfrm ? findFirst(xfrm, 'chOff') : undefined;
          const chExt = xfrm ? findFirst(xfrm, 'chExt') : undefined;
          let inner = transform;
          if (off && ext && chOff && chExt) {
            const sx = (Number(ext.attrs.cx) || 1) / (Number(chExt.attrs.cx) || 1);
            const sy = (Number(ext.attrs.cy) || 1) / (Number(chExt.attrs.cy) || 1);
            const ox = Number(off.attrs.x) || 0;
            const oy = Number(off.attrs.y) || 0;
            const cx = Number(chOff.attrs.x) || 0;
            const cy = Number(chOff.attrs.y) || 0;
            inner = (f) => transform({ x: ox + (f.x - cx) * sx, y: oy + (f.y - cy) * sy, w: f.w * sx, h: f.h * sy });
          }
          walk(child, inner);
        }
      }
    };
    if (spTree) walk(spTree, (f) => f);

    const notesPath = [...slideRels.values()].find((r) => r.type.endsWith('/notesSlide'))?.target;
    // Only the notes body counts: the slide image, number, header and footer are layout.
    const notes = notesPath && files[notesPath]
      ? findAll(parseMarkup(strFromU8(files[notesPath]), { xml: true }), 'sp')
          .filter((sp) => {
            const type = findFirst(sp, 'ph')?.attrs.type;
            return !type || type === 'body';
          })
          .map((sp) => findAll(sp, 'p').map((para) => findAll(para, 't').map(textOf).join('')).join('\n'))
          .join('\n')
          .replace(/[ \t]+/g, ' ')
          .trim()
      : undefined;
    return { shapes, notes: notes || undefined };
  });

  return { width, height, slides };
}

export function presentationToDocModel(pres: Presentation, title?: string): DocModel {
  const blocks: Block[] = [];
  pres.slides.forEach((slide, i) => {
    const titleShape = slide.shapes.find((s) => s.kind === 'text' && s.isTitle);
    const heading = titleShape && titleShape.kind === 'text' ? titleShape.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ') : '';
    blocks.push({ type: 'heading', level: 2, runs: [{ text: heading ? `Slide ${i + 1}: ${heading}` : `Slide ${i + 1}` }] });
    for (const shape of slide.shapes) {
      if (shape === titleShape) continue;
      if (shape.kind === 'text') {
        const bullets = shape.paragraphs.filter((p) => p.bullet);
        const plain = shape.paragraphs.filter((p) => !p.bullet);
        for (const p of plain) blocks.push({ type: 'paragraph', runs: p.runs });
        if (bullets.length) blocks.push({ type: 'list', ordered: false, items: bullets.map((p) => [{ type: 'paragraph', runs: p.runs }]) });
      } else if (shape.kind === 'image') {
        blocks.push({ type: 'image', data: shape.data, mime: shape.mime });
      } else if (shape.kind === 'table') {
        blocks.push({ type: 'table', header: true, rows: shape.rows.map((r) => r.map((c) => [{ text: c }])) });
      }
    }
    if (slide.notes) blocks.push({ type: 'quote', blocks: [{ type: 'paragraph', runs: [{ text: `Notes: ${slide.notes}` }] }] });
  });
  return { title, blocks };
}

/* ================================================================== PDF text → model */

const BULLET_RE = /^([•◦▪▫‣∙·●○■□\-*–])\s+/;
const NUMBERED_RE = /^(\d{1,3}|[a-zA-Z])[.)]\s+/;

export function pdfTextToDocModel(pages: PageText[], title?: string): DocModel {
  const sizes = pages.flatMap((p) => p.lines.map((l) => Math.round(l.fontSize * 2) / 2)).sort((a, b) => a - b);
  const body = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 11;
  const blocks: Block[] = [];

  pages.forEach((page, pi) => {
    if (pi > 0 && blocks.length) blocks.push({ type: 'pagebreak' });
    let para: string[] = [];
    let paraSize = body;
    let listItems: Block[][] = [];
    let listOrdered = false;
    let prevBottom: number | null = null;

    const flushPara = () => {
      if (!para.length) return;
      const text = para.join(' ').replace(/\s+/g, ' ').trim();
      para = [];
      if (text) blocks.push({ type: 'paragraph', runs: [{ text }] });
    };
    const flushList = () => {
      if (!listItems.length) return;
      blocks.push({ type: 'list', ordered: listOrdered, items: listItems });
      listItems = [];
    };

    for (const line of page.lines) {
      const gap = prevBottom === null ? 0 : prevBottom - line.y;
      prevBottom = line.y;
      const isHeading = line.fontSize >= body * 1.25 && line.text.length < 140;
      const bullet = BULLET_RE.exec(line.text);
      const numbered = NUMBERED_RE.exec(line.text);

      if (isHeading) {
        flushPara();
        flushList();
        const level = line.fontSize >= body * 1.9 ? 1 : line.fontSize >= body * 1.5 ? 2 : 3;
        const prev = blocks[blocks.length - 1];
        if (prev && prev.type === 'heading' && gap < line.fontSize * 1.6 && prev.level === level) {
          prev.runs[0].text += ` ${line.text}`;
        } else {
          blocks.push({ type: 'heading', level, runs: [{ text: line.text }] });
        }
        continue;
      }
      if (bullet || numbered) {
        flushPara();
        const ordered = !bullet;
        if (listItems.length && listOrdered !== ordered) flushList();
        listOrdered = ordered;
        const text = line.text.slice((bullet ?? numbered)?.[0].length ?? 0);
        listItems.push([{ type: 'paragraph', runs: [{ text }] }]);
        continue;
      }
      const continuesList = listItems.length && gap < line.fontSize * 1.5 && !para.length;
      if (continuesList) {
        const last = listItems[listItems.length - 1][0];
        if (last.type === 'paragraph') last.runs[0].text += ` ${line.text}`;
        continue;
      }
      flushList();
      const newParagraph = para.length && (gap > line.fontSize * 1.75 || Math.abs(line.fontSize - paraSize) > 1);
      if (newParagraph) flushPara();
      if (para.length && para[para.length - 1].endsWith('-') && /^[a-z]/.test(line.text)) {
        para[para.length - 1] = para[para.length - 1].slice(0, -1) + line.text;
      } else {
        para.push(line.text);
      }
      paraSize = line.fontSize;
    }
    flushPara();
    flushList();
  });
  return { title, blocks };
}

/* ================================================================== dispatcher */

export const DOCUMENT_READ_EXTENSIONS = [
  'pdf', 'docx', 'odt', 'rtf', 'html', 'htm', 'xhtml', 'md', 'markdown', 'txt', 'epub', 'mobi', 'prc', 'azw', 'fb2', 'pptx',
  'xlsx', 'xls', 'ods', 'csv', 'tsv', 'json',
] as const;

export async function readDocument(file: Blob, name: string, onProgress?: (ratio: number) => void): Promise<DocModel> {
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '').toLowerCase();
  const title = name.replace(/\.[^/.]+$/, '');
  const bytes = () => file.arrayBuffer().then((b) => new Uint8Array(b));
  switch (ext) {
    case 'pdf': {
      const { extractPdfText } = await import('../pdf/pdfText.ts');
      const pages = await extractPdfText(await bytes(), onProgress);
      if (!pages.some((p) => p.lines.length)) {
        throw new Error('This PDF has no text layer (it is probably scanned). Run OCR on it first, then convert.');
      }
      return pdfTextToDocModel(pages, title);
    }
    case 'docx':
      return docxToDocModel(await bytes(), title);
    case 'odt':
      return odtToDocModel(await bytes(), title);
    case 'rtf':
      return rtfToDocModel(await file.text(), title);
    case 'html':
    case 'htm':
    case 'xhtml': {
      const model = htmlToDocModel(await file.text());
      return { ...model, title: model.title ?? title };
    }
    case 'md':
    case 'markdown':
      return markdownToDocModel(await file.text(), title);
    case 'txt':
      return textToDocModel(await file.text(), title);
    case 'epub': {
      const model = epubToDocModel(await bytes());
      return { ...model, title: model.title ?? title };
    }
    case 'mobi':
    case 'prc':
    case 'azw':
      return mobiToDocModel(await bytes());
    case 'fb2': {
      const model = fb2ToDocModel(await file.text());
      return { ...model, title: model.title || title };
    }
    case 'pptx':
      return presentationToDocModel(readPptx(await bytes()), title);
    case 'xlsx':
    case 'xls':
    case 'ods':
    case 'csv':
    case 'json':
    case 'tsv': {
      const { parseSpreadsheetToWorkbook } = await import('../spreadsheet/spreadsheetService.ts');
      const workbook = await parseSpreadsheetToWorkbook(file, name);
      const blocks: Block[] = [];
      for (const sheet of workbook.sheetNames) {
        const rows = (workbook.sheets[sheet] ?? []).filter((r) => r.some((c) => c !== null && c !== ''));
        if (!rows.length) continue;
        if (workbook.sheetNames.length > 1) blocks.push({ type: 'heading', level: 2, runs: [{ text: sheet }] });
        blocks.push({ type: 'table', header: true, rows: rows.map((r) => r.map((c) => [{ text: c === null ? '' : String(c) }])) });
      }
      return { title, blocks };
    }
    default:
      throw new Error(`Reading .${ext || '?'} documents is not supported.`);
  }
}

