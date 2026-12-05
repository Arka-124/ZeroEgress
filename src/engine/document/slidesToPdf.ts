import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { toWinAnsi } from './pdfLayout.ts';
import type { Presentation, SlideParagraph } from './readers.ts';

const EMU_PER_PT = 12700;
const INSET = 7.2; // PowerPoint's default 0.1" text inset

function hexColor(hex: string | undefined, fallback = rgb(0.1, 0.1, 0.12)) {
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return fallback;
  const n = parseInt(hex, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

interface LaidLine {
  pieces: { text: string; font: PDFFont; size: number; color: ReturnType<typeof rgb>; width: number }[];
  width: number;
  height: number;
  indent: number;
  align?: 'left' | 'center' | 'right';
  bullet: boolean;
}

function layoutParagraphs(paragraphs: SlideParagraph[], fonts: Fonts, scale: number, defaultSize: number, maxWidth: number): LaidLine[] {
  const lines: LaidLine[] = [];
  for (const para of paragraphs) {
    const indent = (para.bullet ? 18 : 0) + para.level * 22 * scale;
    let line: LaidLine = { pieces: [], width: 0, height: 0, indent, align: para.align, bullet: para.bullet };
    const push = () => {
      if (!line.height) line.height = defaultSize * scale * 1.2;
      lines.push(line);
      line = { pieces: [], width: 0, height: 0, indent, align: para.align, bullet: false };
    };
    for (const run of para.runs) {
      const font = run.bold && run.italic ? fonts.boldItalic : run.bold ? fonts.bold : run.italic ? fonts.italic : fonts.regular;
      const size = (run.size ?? defaultSize) * scale;
      const color = hexColor(run.color);
      const segments = toWinAnsi(run.text).split('\n');
      segments.forEach((segment, si) => {
        for (const token of segment.split(/(\s+)/)) {
          if (!token) continue;
          const width = font.widthOfTextAtSize(token, size);
          const isSpace = /^\s+$/.test(token);
          if (!isSpace && line.pieces.length && line.width + width > maxWidth - indent) push();
          if (isSpace && !line.pieces.length) continue;
          line.pieces.push({ text: token, font, size, color, width });
          line.width += width;
          line.height = Math.max(line.height, size * 1.2);
        }
        if (si < segments.length - 1) push();
      });
    }
    push();
  }
  return lines;
}

function drawTextBox(
  page: PDFPage,
  fonts: Fonts,
  box: { x: number; y: number; w: number; h: number },
  paragraphs: SlideParagraph[],
  defaultSize: number
) {
  const maxWidth = Math.max(10, box.w - INSET * 2);
  // Shrink text until it fits the box, like PowerPoint's "shrink text on overflow".
  let scale = 1;
  let lines = layoutParagraphs(paragraphs, fonts, scale, defaultSize, maxWidth);
  const total = () => lines.reduce((h, l) => h + l.height, 0);
  while (total() > box.h - INSET * 2 && scale > 0.35) {
    scale *= 0.9;
    lines = layoutParagraphs(paragraphs, fonts, scale, defaultSize, maxWidth);
  }
  let cursor = box.y + box.h - INSET; // top of the box in PDF coordinates
  for (const line of lines) {
    cursor -= line.height;
    const textWidth = line.width;
    let x = box.x + INSET + line.indent;
    if (line.align === 'center') x = box.x + (box.w - textWidth) / 2;
    if (line.align === 'right') x = box.x + box.w - INSET - textWidth;
    const baseline = cursor + line.height * 0.22;
    if (line.bullet && line.pieces.length) {
      const size = line.pieces[0].size;
      page.drawText('•', { x: x - 12 * scale, y: baseline, size, font: fonts.regular, color: line.pieces[0].color });
    }
    for (const piece of line.pieces) {
      if (piece.text.trim()) page.drawText(piece.text, { x, y: baseline, size: piece.size, font: piece.font, color: piece.color });
      x += piece.width;
    }
  }
}

/** Renders a parsed presentation as one PDF page per slide, at the slide's real size. */
export async function presentationToPdf(pres: Presentation, title?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const pageW = pres.width / EMU_PER_PT;
  const pageH = pres.height / EMU_PER_PT;

  for (const slide of pres.slides) {
    const page = doc.addPage([pageW, pageH]);
    page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(1, 1, 1) });
    for (const shape of slide.shapes) {
      const box = {
        x: shape.x / EMU_PER_PT,
        y: pageH - (shape.y + shape.h) / EMU_PER_PT,
        w: shape.w / EMU_PER_PT,
        h: shape.h / EMU_PER_PT,
      };
      if (shape.kind === 'image') {
        try {
          const img = shape.mime === 'image/png' ? await doc.embedPng(shape.data) : await doc.embedJpg(shape.data);
          page.drawImage(img, { x: box.x, y: box.y, width: box.w, height: box.h });
        } catch {
          // Unreadable image data: leave the area empty.
        }
      } else if (shape.kind === 'text') {
        if (shape.fill) page.drawRectangle({ ...{ x: box.x, y: box.y, width: box.w, height: box.h }, color: hexColor(shape.fill) });
        drawTextBox(page, fonts, box, shape.paragraphs, shape.isTitle ? 32 : 18);
      } else if (shape.kind === 'table') {
        const rows = shape.rows.length;
        const cols = Math.max(1, ...shape.rows.map((r) => r.length));
        const rowH = box.h / Math.max(1, rows);
        const colW = box.w / cols;
        shape.rows.forEach((row, ri) => {
          row.forEach((cell, ci) => {
            const cellBox = { x: box.x + ci * colW, y: box.y + box.h - (ri + 1) * rowH, w: colW, h: rowH };
            page.drawRectangle({
              x: cellBox.x,
              y: cellBox.y,
              width: cellBox.w,
              height: cellBox.h,
              borderColor: rgb(0.6, 0.62, 0.66),
              borderWidth: 0.6,
              color: ri === 0 ? rgb(0.92, 0.93, 0.95) : undefined,
            });
            drawTextBox(page, fonts, cellBox, [{ runs: [{ text: cell, bold: ri === 0 || undefined }], level: 0, bullet: false }], 12);
          });
        });
      }
    }
  }
  if (!pres.slides.length) doc.addPage([pageW, pageH]);
  if (title) doc.setTitle(title);
  doc.setProducer('ZeroEgress (local, offline)');
  return doc.save();
}
