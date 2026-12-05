import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage, type RGB } from 'pdf-lib';
import type { Block, DocModel, Run } from './docModel.ts';

export interface PdfLayoutOptions {
  pageSize?: 'A4' | 'Letter';
  landscape?: boolean;
  margin?: number;
  fontSize?: number;
  pageNumbers?: boolean;
  /** Write the document title as a heading on page one when the content has none. */
  titleHeading?: boolean;
}

const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792] } as const;

/**
 * Characters the 14 standard PDF fonts can draw (WinAnsiEncoding). Anything else is
 * transliterated (accents stripped, typographic symbols mapped) or replaced with '?',
 * because pdf-lib throws on characters outside the encoding.
 */
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const TRANSLITERATE: Record<string, string> = {
  '‐': '-', '‑': '-', '‒': '-', '―': '—', '−': '-', '′': "'", '″': '"',
  '←': '<-', '→': '->', '↔': '<->', '⇒': '=>', '≤': '<=', '≥': '>=', '≠': '!=',
  '✓': 'v', '✔': 'v', '✗': 'x', '●': '•', '▪': '•', '◦': '•', '⁃': '-',
  '•': '•', '‣': '>', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '​': '',
  ' ': '\n', '﻿': '', '…': '…', '‚': '‚', '∙': '•',
};

export function toWinAnsi(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.has(ch) || ch === '\n') {
      out += ch;
      continue;
    }
    if (ch === '\t') {
      out += '    ';
      continue;
    }
    if (ch in TRANSLITERATE) {
      out += TRANSLITERATE[ch];
      continue;
    }
    const stripped = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    out += [...stripped].every((c) => (c.codePointAt(0) ?? 0) >= 0x20 && (c.codePointAt(0) ?? 0) <= 0xff) && stripped ? stripped : '?';
  }
  return out;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  mono: PDFFont;
}

interface Word {
  text: string;
  font: PDFFont;
  size: number;
  color: RGB;
  underline: boolean;
  link?: string;
  width: number;
  /** A forced line break follows this word. */
  breakAfter?: boolean;
  spaceBefore: boolean;
}

const TEXT_COLOR = rgb(0.1, 0.1, 0.12);
const LINK_COLOR = rgb(0.1, 0.32, 0.75);
const MUTED = rgb(0.4, 0.42, 0.47);
const HEADING_SIZES = { 1: 2, 2: 1.6, 3: 1.35, 4: 1.18, 5: 1.06, 6: 1 } as const;

class Layout {
  private doc: PDFDocument;
  private fonts: Fonts;
  private page!: PDFPage;
  private y = 0;
  private readonly width: number;
  private readonly height: number;
  private readonly margin: number;
  readonly base: number;
  private imageCache = new Map<Uint8Array, PDFImage>();

  constructor(doc: PDFDocument, fonts: Fonts, opts: Required<Pick<PdfLayoutOptions, 'margin' | 'fontSize'>> & { size: [number, number] }) {
    this.doc = doc;
    this.fonts = fonts;
    [this.width, this.height] = opts.size;
    this.margin = opts.margin;
    this.base = opts.fontSize;
    this.newPage();
  }

  get contentWidth() {
    return this.width - this.margin * 2;
  }

  newPage() {
    this.page = this.doc.addPage([this.width, this.height]);
    this.y = this.height - this.margin;
  }

  /** Starts a new page when fewer than `needed` points remain. */
  ensure(needed: number) {
    if (this.y - needed < this.margin) this.newPage();
  }

  gap(points: number) {
    this.y -= points;
    if (this.y < this.margin) this.newPage();
  }

  fontFor(run: Run, forceBold = false): PDFFont {
    if (run.code) return this.fonts.mono;
    const bold = forceBold || !!run.bold;
    if (bold && run.italic) return this.fonts.boldItalic;
    if (bold) return this.fonts.bold;
    if (run.italic) return this.fonts.italic;
    return this.fonts.regular;
  }

  words(runs: Run[], size: number, opts: { bold?: boolean; italic?: boolean; color?: RGB } = {}): Word[] {
    const words: Word[] = [];
    let pendingSpace = false;
    for (const run of runs) {
      const font = this.fontFor({ ...run, italic: run.italic || opts.italic }, opts.bold);
      const runSize = run.code ? size * 0.92 : size;
      const color = run.link ? LINK_COLOR : opts.color ?? TEXT_COLOR;
      const text = toWinAnsi(run.text);
      const lines = text.split('\n');
      lines.forEach((line, li) => {
        const parts = line.split(/( +)/);
        for (const part of parts) {
          if (!part) continue;
          if (/^ +$/.test(part)) {
            pendingSpace = true;
            continue;
          }
          words.push({
            text: part,
            font,
            size: runSize,
            color,
            underline: !!run.underline || !!run.link,
            link: run.link,
            width: font.widthOfTextAtSize(part, runSize),
            spaceBefore: pendingSpace && words.length > 0 && !words[words.length - 1].breakAfter,
          });
          pendingSpace = false;
        }
        if (li < lines.length - 1) {
          if (words.length) words[words.length - 1].breakAfter = true;
          pendingSpace = false;
        }
      });
    }
    return words;
  }

  /** Splits a word wider than the line into pieces that fit. */
  private splitLongWord(word: Word, maxWidth: number): Word[] {
    if (word.width <= maxWidth) return [word];
    const pieces: Word[] = [];
    let current = '';
    for (const ch of word.text) {
      const next = current + ch;
      if (current && word.font.widthOfTextAtSize(next, word.size) > maxWidth) {
        pieces.push({ ...word, text: current, width: word.font.widthOfTextAtSize(current, word.size), breakAfter: true });
        current = ch;
      } else {
        current = next;
      }
    }
    pieces.push({ ...word, text: current, width: word.font.widthOfTextAtSize(current, word.size), spaceBefore: false });
    pieces.forEach((p, i) => {
      if (i > 0) p.spaceBefore = false;
    });
    pieces[pieces.length - 1].breakAfter = word.breakAfter;
    return pieces;
  }

  lineBreak(words: Word[], maxWidth: number): Word[][] {
    const lines: Word[][] = [];
    let line: Word[] = [];
    let width = 0;
    for (const original of words) {
      for (const word of this.splitLongWord(original, maxWidth)) {
        const space = word.spaceBefore && line.length ? word.font.widthOfTextAtSize(' ', word.size) : 0;
        if (line.length && width + space + word.width > maxWidth) {
          lines.push(line);
          line = [];
          width = 0;
        }
        const effectiveSpace = line.length ? space : 0;
        line.push({ ...word, spaceBefore: effectiveSpace > 0 });
        width += effectiveSpace + word.width;
        if (word.breakAfter) {
          lines.push(line);
          line = [];
          width = 0;
        }
      }
    }
    if (line.length) lines.push(line);
    return lines;
  }

  /** Draws wrapped text. Returns nothing; advances the cursor. */
  paragraph(
    runs: Run[],
    opts: { size?: number; bold?: boolean; italic?: boolean; color?: RGB; indent?: number; align?: 'left' | 'center' | 'right'; lineGap?: number } = {}
  ) {
    const size = opts.size ?? this.base;
    const indent = opts.indent ?? 0;
    const maxWidth = this.contentWidth - indent;
    const lines = this.lineBreak(this.words(runs, size, opts), maxWidth);
    const lineHeight = size * (opts.lineGap ?? 1.38);
    for (const line of lines) {
      this.ensure(lineHeight);
      const lineWidth = line.reduce((w, word) => w + word.width + (word.spaceBefore ? word.font.widthOfTextAtSize(' ', word.size) : 0), 0);
      let x = this.margin + indent;
      if (opts.align === 'center') x += (maxWidth - lineWidth) / 2;
      if (opts.align === 'right') x += maxWidth - lineWidth;
      const baseline = this.y - size;
      for (const word of line) {
        if (word.spaceBefore) x += word.font.widthOfTextAtSize(' ', word.size);
        this.page.drawText(word.text, { x, y: baseline, size: word.size, font: word.font, color: word.color });
        if (word.underline) {
          this.page.drawLine({
            start: { x, y: baseline - word.size * 0.12 },
            end: { x: x + word.width, y: baseline - word.size * 0.12 },
            thickness: Math.max(0.4, word.size * 0.05),
            color: word.color,
          });
        }
        x += word.width;
      }
      this.y -= lineHeight;
    }
  }

  measureRuns(runs: Run[], size: number, maxWidth: number, bold = false): number {
    return this.lineBreak(this.words(runs, size, { bold }), maxWidth).length * size * 1.3;
  }

  async image(data: Uint8Array, mime: string, maxHeight?: number, indent = 0) {
    let img = this.imageCache.get(data);
    if (!img) {
      img = mime === 'image/png' ? await this.doc.embedPng(data) : await this.doc.embedJpg(data);
      this.imageCache.set(data, img);
    }
    const maxW = this.contentWidth - indent;
    const maxH = Math.min(maxHeight ?? Infinity, this.height - this.margin * 2);
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    this.ensure(h);
    this.page.drawImage(img, { x: this.margin + indent + (maxW - w) / 2, y: this.y - h, width: w, height: h });
    this.y -= h;
  }

  rule() {
    this.ensure(10);
    this.y -= 5;
    this.page.drawLine({
      start: { x: this.margin, y: this.y },
      end: { x: this.width - this.margin, y: this.y },
      thickness: 0.6,
      color: rgb(0.75, 0.76, 0.8),
    });
    this.y -= 5;
  }

  code(text: string, indent: number) {
    const size = this.base * 0.85;
    const lineHeight = size * 1.35;
    const font = this.fonts.mono;
    const maxWidth = this.contentWidth - indent - 12;
    const lines: string[] = [];
    for (const raw of toWinAnsi(text).split('\n')) {
      let line = raw;
      if (!line) lines.push('');
      while (line.length) {
        let cut = line.length;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > maxWidth) cut = Math.floor(cut * 0.9);
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    for (const line of lines) {
      this.ensure(lineHeight);
      this.page.drawRectangle({
        x: this.margin + indent,
        y: this.y - lineHeight,
        width: this.contentWidth - indent,
        height: lineHeight,
        color: rgb(0.95, 0.95, 0.96),
      });
      if (line) this.page.drawText(line, { x: this.margin + indent + 6, y: this.y - size * 1.05, size, font, color: rgb(0.15, 0.15, 0.2) });
      this.y -= lineHeight;
    }
  }

  table(rows: Run[][][], header: boolean, indent: number) {
    const cols = Math.max(...rows.map((r) => r.length));
    if (!cols) return;
    const size = this.base * (cols > 6 ? 0.78 : 0.9);
    const pad = 4;
    const available = this.contentWidth - indent;
    // Column widths follow the longest text in each column, within sensible bounds.
    const weights = Array.from({ length: cols }, (_, c) =>
      Math.min(40, Math.max(4, ...rows.map((r) => (r[c] ? r[c].map((x) => x.text).join('').length : 0))))
    );
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / total) * available);

    rows.forEach((row, ri) => {
      const isHeader = header && ri === 0;
      const cellLines = widths.map((w, c) => this.lineBreak(this.words(row[c] ?? [], size, { bold: isHeader }), w - pad * 2));
      const rowHeight = Math.max(...cellLines.map((l) => l.length), 1) * size * 1.3 + pad * 2;
      this.ensure(rowHeight);
      let x = this.margin + indent;
      cellLines.forEach((lines, c) => {
        this.page.drawRectangle({
          x,
          y: this.y - rowHeight,
          width: widths[c],
          height: rowHeight,
          borderColor: rgb(0.72, 0.73, 0.77),
          borderWidth: 0.5,
          color: isHeader ? rgb(0.93, 0.94, 0.96) : undefined,
        });
        let ty = this.y - pad - size;
        for (const line of lines) {
          let tx = x + pad;
          for (const word of line) {
            if (word.spaceBefore) tx += word.font.widthOfTextAtSize(' ', word.size);
            this.page.drawText(word.text, { x: tx, y: ty, size: word.size, font: word.font, color: word.color });
            tx += word.width;
          }
          ty -= size * 1.3;
        }
        x += widths[c];
      });
      this.y -= rowHeight;
    });
  }

  marker(text: string, indent: number, size: number) {
    this.ensure(size * 1.38);
    const font = this.fonts.regular;
    const w = font.widthOfTextAtSize(text, size);
    this.page.drawText(text, { x: this.margin + indent - w - 4, y: this.y - size, size, font, color: TEXT_COLOR });
  }

  quoteBar(fromY: number, fromPage: PDFPage, indent: number) {
    if (fromPage !== this.page) return; // spans pages: skip the bar rather than draw it wrong
    this.page.drawLine({
      start: { x: this.margin + indent - 8, y: fromY },
      end: { x: this.margin + indent - 8, y: this.y + 2 },
      thickness: 2,
      color: rgb(0.8, 0.81, 0.85),
    });
  }

  get cursor() {
    return { y: this.y, page: this.page };
  }

  pageNumbers() {
    const pages = this.doc.getPages();
    const size = 8;
    pages.forEach((p, i) => {
      const label = `${i + 1} / ${pages.length}`;
      const w = this.fonts.regular.widthOfTextAtSize(label, size);
      p.drawText(label, { x: (p.getWidth() - w) / 2, y: this.margin / 2 - size / 2, size, font: this.fonts.regular, color: MUTED });
    });
  }
}

async function renderBlocks(layout: Layout, blocks: Block[], indent: number): Promise<void> {
  const base = layout.base;
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const size = base * HEADING_SIZES[block.level];
        layout.gap(block.level <= 2 ? size * 0.7 : size * 0.5);
        layout.ensure(size * 3); // keep a heading with the text that follows it
        layout.paragraph(block.runs, { size, bold: true, indent, lineGap: 1.25 });
        layout.gap(size * 0.25);
        break;
      }
      case 'paragraph':
        layout.paragraph(block.runs, { indent, align: block.align });
        layout.gap(base * 0.55);
        break;
      case 'list': {
        const step = base * 1.6;
        let n = 1;
        for (const item of block.items) {
          layout.marker(block.ordered ? `${n++}.` : '•', indent + step, base);
          const [first, ...rest] = item;
          if (first && first.type === 'paragraph') {
            layout.paragraph(first.runs, { indent: indent + step });
            layout.gap(base * 0.2);
            await renderBlocks(layout, rest, indent + step);
          } else {
            await renderBlocks(layout, item, indent + step);
          }
        }
        layout.gap(base * 0.4);
        break;
      }
      case 'quote': {
        const start = layout.cursor;
        const inner = block.blocks.map((b) =>
          b.type === 'paragraph' ? { ...b, runs: b.runs.map((r) => ({ ...r, italic: true })) } : b
        );
        await renderBlocks(layout, inner, indent + base * 1.4);
        layout.quoteBar(start.y, start.page, indent + base * 1.4);
        break;
      }
      case 'code':
        layout.code(block.text, indent);
        layout.gap(base * 0.6);
        break;
      case 'table':
        layout.table(block.rows, block.header, indent);
        layout.gap(base * 0.8);
        break;
      case 'image':
        try {
          await layout.image(block.data, block.mime, undefined, indent);
          layout.gap(base * 0.6);
        } catch {
          if (block.alt) layout.paragraph([{ text: `[${block.alt}]`, italic: true }], { indent, color: MUTED });
        }
        break;
      case 'rule':
        layout.rule();
        break;
      case 'pagebreak':
        layout.newPage();
        break;
    }
  }
}

/** Lays out a document model as a paginated, text-selectable PDF. */
export async function renderDocModelToPdf(model: DocModel, options: PdfLayoutOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const [w, h] = PAGE_SIZES[options.pageSize ?? 'A4'];
  const size: [number, number] = options.landscape ? [h, w] : [w, h];
  const layout = new Layout(doc, fonts, { margin: options.margin ?? 54, fontSize: options.fontSize ?? 11, size });

  const blocks = [...model.blocks];
  if (options.titleHeading !== false && model.title && blocks[0]?.type !== 'heading') {
    blocks.unshift({ type: 'heading', level: 1, runs: [{ text: model.title }] });
  }
  if (!blocks.length) blocks.push({ type: 'paragraph', runs: [{ text: ' ' }] });
  await renderBlocks(layout, blocks, 0);
  if (options.pageNumbers !== false) layout.pageNumbers();

  if (model.title) doc.setTitle(toWinAnsi(model.title));
  if (model.author) doc.setAuthor(model.author);
  doc.setProducer('ZeroEgress (local, offline)');
  doc.setCreator('ZeroEgress');
  return doc.save();
}
