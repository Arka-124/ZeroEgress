import { escapeXml, parseMarkup, type MarkupElement, type MarkupNode } from './markup.ts';

/**
 * A format-neutral document: every reader (Word, Markdown, HTML, ODT, RTF, EPUB, MOBI,
 * PDF text, spreadsheets, slides) produces one, and every writer (PDF, DOCX, EPUB, HTML,
 * Markdown, text) consumes one. That is what makes any-to-any document conversion possible.
 */

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
}

export interface ImageBlock {
  type: 'image';
  data: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
  width?: number;
  height?: number;
  alt?: string;
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[] }
  | { type: 'paragraph'; runs: Run[]; align?: 'left' | 'center' | 'right' }
  | { type: 'list'; ordered: boolean; items: Block[][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: Run[][][]; header: boolean }
  | ImageBlock
  | { type: 'rule' }
  | { type: 'pagebreak' };

export interface DocModel {
  title?: string;
  author?: string;
  blocks: Block[];
}

export const runsText = (runs: Run[]): string => runs.map((r) => r.text).join('');

/* ------------------------------------------------------------------ HTML → model */

interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
}

const SKIP_TAGS = new Set(['head', 'script', 'style', 'noscript', 'template', 'svg', 'math', 'button', 'select', 'iframe', 'object', 'nav']);
const HEADING_LEVEL: Record<string, 1 | 2 | 3 | 4 | 5 | 6> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

function decodeDataUri(src: string): { data: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null {
  const m = /^data:(image\/(?:png|jpe?g));base64,([\s\S]+)$/i.exec(src.trim());
  if (!m) return null;
  try {
    const bin = atob(m[2].replace(/\s+/g, ''));
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    return { data, mime: m[1].toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg' };
  } catch {
    return null;
  }
}

function normalizeRuns(runs: Run[]): Run[] {
  const merged: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !!prev.bold === !!run.bold &&
      !!prev.italic === !!run.italic &&
      !!prev.underline === !!run.underline &&
      !!prev.code === !!run.code &&
      prev.link === run.link
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  // Collapse HTML whitespace (keeping <br> breaks, marked U+2028) and trim the edges.
  for (const run of merged) run.text = run.text.replace(/[ \t\r\n\f]+/g, ' ').replace(/ ?\u2028 ?/g, '\n');
  if (merged.length) {
    merged[0].text = merged[0].text.replace(/^ +/, '');
    const last = merged[merged.length - 1];
    last.text = last.text.replace(/ +$/, '');
  }
  return merged.filter((r) => r.text.length > 0);
}

export interface HtmlImageResolver {
  /** Returns image bytes for a non-data `src` (e.g. a file inside an EPUB or ODT package). */
  (src: string): { data: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null;
}

class HtmlToModel {
  blocks: Block[] = [];
  private runs: Run[] = [];
  private resolveImage?: HtmlImageResolver;

  constructor(resolveImage?: HtmlImageResolver) {
    this.resolveImage = resolveImage;
  }

  private flush(target: Block[], align?: 'left' | 'center' | 'right') {
    const runs = normalizeRuns(this.runs);
    this.runs = [];
    if (runs.length) target.push(align ? { type: 'paragraph', runs, align } : { type: 'paragraph', runs });
  }

  private inline(node: MarkupNode, style: InlineStyle, target: Block[]) {
    if (node.type === 'text') {
      this.runs.push({ text: node.text, ...style });
      return;
    }
    const name = node.name;
    if (SKIP_TAGS.has(name)) return;
    if (name === 'br') {
      this.runs.push({ text: '\u2028', ...style });
      return;
    }
    if (name === 'img') {
      this.flush(target);
      this.image(node, target);
      return;
    }
    const next: InlineStyle = { ...style };
    if (name === 'b' || name === 'strong') next.bold = true;
    if (name === 'i' || name === 'em' || name === 'cite' || name === 'var') next.italic = true;
    if (name === 'u' || name === 'ins') next.underline = true;
    if (name === 'code' || name === 'kbd' || name === 'samp' || name === 'tt') next.code = true;
    if (name === 'a' && node.attrs.href && /^(https?:|mailto:)/i.test(node.attrs.href)) next.link = node.attrs.href;
    const css = node.attrs.style || '';
    if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(css)) next.bold = true;
    if (/font-style\s*:\s*italic/i.test(css)) next.italic = true;
    for (const child of node.children) {
      if (child.type === 'element' && this.isBlock(child.name)) {
        this.flush(target);
        this.block(child, target);
      } else {
        this.inline(child, next, target);
      }
    }
  }

  private image(node: MarkupElement, target: Block[]) {
    const src = node.attrs.src || node.attrs['xlink:href'] || node.attrs.href || '';
    const resolved = src.startsWith('data:') ? decodeDataUri(src) : this.resolveImage?.(src) ?? null;
    if (resolved) {
      target.push({ type: 'image', ...resolved, alt: node.attrs.alt });
    } else if (node.attrs.alt) {
      target.push({ type: 'paragraph', runs: [{ text: `[${node.attrs.alt}]`, italic: true }] });
    }
  }

  private isBlock(name: string): boolean {
    return (
      name in HEADING_LEVEL ||
      [
        'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'figure', 'figcaption', 'ul', 'ol',
        'li', 'blockquote', 'pre', 'table', 'hr', 'dl', 'dt', 'dd', 'body', 'html', 'center', 'address', 'details',
        'summary', 'mbp:pagebreak',
      ].includes(name)
    );
  }

  private alignOf(node: MarkupElement): 'left' | 'center' | 'right' | undefined {
    const value = (node.attrs.align || /text-align\s*:\s*(\w+)/i.exec(node.attrs.style || '')?.[1] || '').toLowerCase();
    if (node.name === 'center' || value === 'center') return 'center';
    if (value === 'right') return 'right';
    return undefined;
  }

  children(node: MarkupElement, target: Block[], align?: 'left' | 'center' | 'right') {
    for (const child of node.children) {
      if (child.type === 'element' && this.isBlock(child.name)) {
        this.flush(target, align);
        this.block(child, target);
      } else {
        this.inline(child, {}, target);
      }
    }
    this.flush(target, align);
  }

  block(node: MarkupElement, target: Block[]) {
    const name = node.name;
    if (SKIP_TAGS.has(name)) return;
    if (name in HEADING_LEVEL) {
      const before = this.runs;
      this.runs = [];
      for (const child of node.children) this.inline(child, {}, target);
      const runs = normalizeRuns(this.runs).map((r) => ({ ...r, text: r.text.replace(/\n/g, ' ') }));
      this.runs = before;
      if (runs.length) target.push({ type: 'heading', level: HEADING_LEVEL[name], runs });
      return;
    }
    if (name === 'hr') {
      target.push({ type: 'rule' });
      return;
    }
    if (name === 'mbp:pagebreak' || /page-break-(before|after)\s*:\s*always/i.test(node.attrs.style || '')) {
      target.push({ type: 'pagebreak' });
      if (name === 'mbp:pagebreak') return;
    }
    if (name === 'pre') {
      const text = node.children.map((c) => (c.type === 'text' ? c.text : textOfPre(c))).join('');
      target.push({ type: 'code', text: text.replace(/^\n/, '').replace(/\s+$/, '') });
      return;
    }
    if (name === 'ul' || name === 'ol') {
      const items: Block[][] = [];
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        const item: Block[] = [];
        if (child.name === 'li') this.children(child, item);
        else this.block(child, item);
        if (item.length) items.push(item);
      }
      if (items.length) target.push({ type: 'list', ordered: name === 'ol', items });
      return;
    }
    if (name === 'blockquote') {
      const inner: Block[] = [];
      this.children(node, inner);
      if (inner.length) target.push({ type: 'quote', blocks: inner });
      return;
    }
    if (name === 'table') {
      const rows: Run[][][] = [];
      let header = false;
      const visitRows = (el: MarkupElement) => {
        for (const child of el.children) {
          if (child.type !== 'element') continue;
          if (child.name === 'tr') {
            const cells: Run[][] = [];
            for (const cell of child.children) {
              if (cell.type !== 'element' || (cell.name !== 'td' && cell.name !== 'th')) continue;
              if (cell.name === 'th' && rows.length === 0) header = true;
              const before = this.runs;
              this.runs = [];
              const nested: Block[] = [];
              for (const c of cell.children) {
                // Separate paragraphs inside one cell instead of running them together.
                if (c.type === 'element' && this.isBlock(c.name) && this.runs.length) this.runs.push({ text: ' ' });
                this.inline(c, cell.name === 'th' ? { bold: true } : {}, nested);
              }
              const runs = normalizeRuns(this.runs);
              this.runs = before;
              const extra = nested.flatMap((b) => ('runs' in b ? [{ text: ' ' }, ...b.runs] : []));
              cells.push([...runs, ...extra]);
            }
            if (cells.length) rows.push(cells);
          } else if (['thead', 'tbody', 'tfoot'].includes(child.name)) {
            if (child.name === 'thead') header = true;
            visitRows(child);
          }
        }
      };
      visitRows(node);
      if (rows.length) target.push({ type: 'table', rows, header });
      return;
    }
    this.children(node, target, this.alignOf(node));
  }
}

function textOfPre(node: MarkupNode): string {
  if (node.type === 'text') return node.text;
  if (node.name === 'br') return '\n';
  return node.children.map(textOfPre).join('');
}

export function htmlToDocModel(html: string, resolveImage?: HtmlImageResolver): DocModel {
  const root = parseMarkup(html);
  const titleEl = findTitle(root);
  const converter = new HtmlToModel(resolveImage);
  converter.children(root, converter.blocks);
  return { title: titleEl, blocks: converter.blocks };
}

function findTitle(root: MarkupElement): string | undefined {
  const stack: MarkupNode[] = [...root.children];
  while (stack.length) {
    const node = stack.shift();
    if (!node || node.type !== 'element') continue;
    if (node.name === 'title') {
      const t = node.children.map((c) => (c.type === 'text' ? c.text : '')).join('').trim();
      return t || undefined;
    }
    stack.push(...node.children);
  }
  return undefined;
}

/* ------------------------------------------------------------------ plain text → model */

export function textToDocModel(text: string, title?: string): DocModel {
  const blocks: Block[] = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.replace(/\s+$/, ''))
    .filter((para) => para.trim().length > 0)
    .map((para) => ({ type: 'paragraph', runs: [{ text: para }] }) as Block);
  return { title, blocks };
}

/* ------------------------------------------------------------------ model → text formats */

export function docModelToText(model: DocModel): string {
  const out: string[] = [];
  const walk = (blocks: Block[], indent: string) => {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
        case 'paragraph':
          out.push(indent + runsText(b.runs));
          break;
        case 'list':
          b.items.forEach((item, i) => {
            const marker = b.ordered ? `${i + 1}. ` : '• ';
            const [first, ...rest] = item;
            if (first && 'runs' in first) {
              out.push(indent + marker + runsText(first.runs));
              walk(rest, indent + '   ');
            } else {
              walk(item, indent + '   ');
            }
          });
          break;
        case 'quote':
          walk(b.blocks, indent + '> ');
          break;
        case 'code':
          out.push(b.text.split('\n').map((l) => indent + l).join('\n'));
          break;
        case 'table':
          for (const row of b.rows) out.push(indent + row.map(runsText).join('\t'));
          break;
        case 'image':
          if (b.alt) out.push(`${indent}[${b.alt}]`);
          break;
        case 'rule':
          out.push(indent + '----------');
          break;
        case 'pagebreak':
          out.push('\f');
          break;
      }
    }
  };
  walk(model.blocks, '');
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function mdEscape(text: string): string {
  return text.replace(/([\\`*_[\]#<>])/g, '\\$1');
}

function runsToMarkdown(runs: Run[]): string {
  return runs
    .map((r) => {
      if (r.code) return '`' + r.text.replace(/`/g, '') + '`';
      let t = mdEscape(r.text).replace(/\n/g, '  \n');
      if (!t.trim()) return t;
      if (r.bold && r.italic) t = `***${t}***`;
      else if (r.bold) t = `**${t}**`;
      else if (r.italic) t = `*${t}*`;
      if (r.link) t = `[${t}](${r.link})`;
      return t;
    })
    .join('');
}

export function docModelToMarkdown(model: DocModel): string {
  const out: string[] = [];
  const walk = (blocks: Block[], indent: string) => {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
          out.push(`${indent}${'#'.repeat(b.level)} ${runsToMarkdown(b.runs)}`);
          break;
        case 'paragraph':
          out.push(indent + runsToMarkdown(b.runs));
          break;
        case 'list': {
          // A tight list: items on consecutive lines, nested content indented under them.
          const start = out.length;
          b.items.forEach((item, i) => {
            const marker = b.ordered ? `${i + 1}. ` : '- ';
            const [first, ...rest] = item;
            if (first && first.type === 'paragraph') {
              out.push(indent + marker + runsToMarkdown(first.runs));
              walk(rest, indent + '   ');
            } else {
              walk(item, indent + '   ');
            }
          });
          out.push(out.splice(start).join('\n'));
          break;
        }
        case 'quote': {
          const start = out.length;
          walk(b.blocks, '');
          const quoted = out.splice(start).join('\n\n').split('\n').map((l) => `${indent}> ${l}`).join('\n');
          out.push(quoted);
          break;
        }
        case 'code':
          out.push(`${indent}\`\`\`\n${b.text}\n\`\`\``);
          break;
        case 'table': {
          if (!b.rows.length) break;
          const width = Math.max(...b.rows.map((r) => r.length));
          const cell = (runs: Run[] | undefined) => (runs ? runsToMarkdown(runs).replace(/\|/g, '\\|').replace(/\n/g, ' ') : '');
          const line = (row: Run[][]) => `| ${Array.from({ length: width }, (_, i) => cell(row[i])).join(' | ')} |`;
          const lines = [line(b.rows[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...b.rows.slice(1).map(line)];
          out.push(lines.map((l) => indent + l).join('\n'));
          break;
        }
        case 'image':
          out.push(`${indent}![${b.alt ?? ''}](${b.mime === 'image/png' ? 'image.png' : 'image.jpg'})`);
          break;
        case 'rule':
          out.push(`${indent}---`);
          break;
        case 'pagebreak':
          break;
      }
    }
  };
  if (model.title && !(model.blocks[0]?.type === 'heading')) out.push(`# ${mdEscape(model.title)}`);
  walk(model.blocks, '');
  return out.join('\n\n').trim() + '\n';
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function runsToHtml(runs: Run[]): string {
  return runs
    .map((r) => {
      let t = escapeXml(r.text).replace(/\n/g, '<br/>');
      if (r.code) t = `<code>${t}</code>`;
      if (r.bold) t = `<strong>${t}</strong>`;
      if (r.italic) t = `<em>${t}</em>`;
      if (r.underline) t = `<u>${t}</u>`;
      if (r.link) t = `<a href="${escapeXml(r.link)}">${t}</a>`;
      return t;
    })
    .join('');
}

/**
 * Serializes blocks as well-formed XHTML (valid HTML too). `imageSrc` lets EPUB point at
 * packaged files; by default images are inlined as data URIs.
 */
export function blocksToXhtml(blocks: Block[], imageSrc?: (img: ImageBlock, index: number) => string): string {
  let imageIndex = 0;
  const walk = (list: Block[]): string =>
    list
      .map((b) => {
        switch (b.type) {
          case 'heading':
            return `<h${b.level}>${runsToHtml(b.runs)}</h${b.level}>`;
          case 'paragraph':
            return b.align ? `<p style="text-align:${b.align}">${runsToHtml(b.runs)}</p>` : `<p>${runsToHtml(b.runs)}</p>`;
          case 'list': {
            const tag = b.ordered ? 'ol' : 'ul';
            return `<${tag}>${b.items.map((item) => `<li>${walk(item)}</li>`).join('')}</${tag}>`;
          }
          case 'quote':
            return `<blockquote>${walk(b.blocks)}</blockquote>`;
          case 'code':
            return `<pre><code>${escapeXml(b.text)}</code></pre>`;
          case 'table': {
            const rows = b.rows
              .map((row, ri) => {
                const tag = b.header && ri === 0 ? 'th' : 'td';
                return `<tr>${row.map((cell) => `<${tag}>${runsToHtml(cell)}</${tag}>`).join('')}</tr>`;
              })
              .join('');
            return `<table>${rows}</table>`;
          }
          case 'image': {
            const src = imageSrc ? imageSrc(b, imageIndex++) : `data:${b.mime};base64,${bytesToBase64(b.data)}`;
            return `<p><img src="${escapeXml(src)}" alt="${escapeXml(b.alt ?? '')}"/></p>`;
          }
          case 'rule':
            return '<hr/>';
          case 'pagebreak':
            return '<div style="page-break-after:always"></div>';
        }
        return '';
      })
      .join('\n');
  return walk(blocks);
}

export const DOCUMENT_CSS =
  'body{font-family:Georgia,"Times New Roman",serif;line-height:1.55;max-width:46em;margin:2em auto;padding:0 1em;color:#1a1a1a}' +
  'h1,h2,h3,h4,h5,h6{font-family:Helvetica,Arial,sans-serif;line-height:1.25}' +
  'pre{background:#f4f4f5;padding:.8em;overflow:auto;white-space:pre-wrap}code{font-family:Menlo,Consolas,monospace;font-size:.92em}' +
  'table{border-collapse:collapse;margin:1em 0}td,th{border:1px solid #bbb;padding:.3em .6em;vertical-align:top}th{background:#f0f0f0}' +
  'blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1em;color:#555}img{max-width:100%;height:auto}';

export function docModelToHtml(model: DocModel): string {
  const title = escapeXml(model.title || 'Document');
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${title}</title><style>${DOCUMENT_CSS}</style></head><body>\n${blocksToXhtml(model.blocks)}\n</body></html>\n`;
}
