import {
  PDFDocument,
  PDFName,
  StandardFonts,
  LineCapStyle,
  degrees,
  rgb,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  PDFOptionList,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

/* ================================================================== shared helpers */

export type Bytes = ArrayBuffer | Uint8Array;
export type RGBTuple = [number, number, number];

const loadOpts = { ignoreEncryption: true, updateMetadata: false } as const;

export async function loadPdf(bytes: Bytes): Promise<PDFDocument> {
  const doc = await PDFDocument.load(bytes, loadOpts);
  if (doc.isEncrypted) {
    // pdf-lib cannot rewrite encrypted content correctly; ask for an unlocked copy.
    throw new Error('This PDF is password-protected. Unlock it first with the Unlock PDF tool.');
  }
  return doc;
}

const color = (c: RGBTuple | undefined, fallback: RGBTuple = [0, 0, 0]) => {
  const [r, g, b] = c ?? fallback;
  return rgb(r, g, b);
};

/**
 * The page as the reader sees it: size after /Rotate, and a mapping from visual
 * coordinates (origin bottom-left of the visible crop box) to PDF user space, plus the
 * rotation to give drawn text/images so they appear upright.
 */
export function visualFrame(page: PDFPage) {
  const crop = page.getCropBox();
  const rotation = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const w = crop.width;
  const h = crop.height;
  const swapped = rotation === 90 || rotation === 270;
  return {
    width: swapped ? h : w,
    height: swapped ? w : h,
    rotation,
    toUser(vx: number, vy: number): { x: number; y: number } {
      switch (rotation) {
        case 90:
          return { x: crop.x + w - vy, y: crop.y + vx };
        case 180:
          return { x: crop.x + w - vx, y: crop.y + h - vy };
        case 270:
          return { x: crop.x + vy, y: crop.y + h - vx };
        default:
          return { x: crop.x + vx, y: crop.y + vy };
      }
    },
  };
}

/* ================================================================== organize */

export interface OrganizedPage {
  /** Index into `sources`, or null for a blank page. */
  file: number | null;
  /** 1-based page number in that source. */
  page: number;
  /** Extra clockwise rotation to apply. */
  rotate: 0 | 90 | 180 | 270;
}

/** Builds a new PDF from pages of one or more PDFs, in any order, with rotation and blanks. */
export async function organizePdf(sources: Bytes[], layout: OrganizedPage[]): Promise<Uint8Array> {
  if (!layout.length) throw new Error('Keep at least one page.');
  const docs = await Promise.all(sources.map(loadPdf));
  const out = await PDFDocument.create();
  let lastSize: [number, number] = [595.28, 841.89];
  for (const item of layout) {
    let page: PDFPage;
    if (item.file === null) {
      page = out.addPage(lastSize);
    } else {
      const src = docs[item.file];
      if (!src || item.page < 1 || item.page > src.getPageCount()) throw new Error('A page in the layout no longer exists.');
      [page] = await out.copyPages(src, [item.page - 1]);
      out.addPage(page);
      lastSize = [page.getWidth(), page.getHeight()];
    }
    if (item.rotate) page.setRotation(degrees((page.getRotation().angle + item.rotate) % 360));
  }
  return out.save();
}

/* ================================================================== page numbers */

export type StampPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface PageNumberOptions {
  position: StampPosition;
  /** `{n}` is the number, `{total}` the count of numbered pages. */
  format: string;
  startAt: number;
  fontSize: number;
  margin: number;
  color?: RGBTuple;
  /** 1-based pages to number; default all. */
  pages?: number[];
}

function stampText(page: PDFPage, font: PDFFont, text: string, size: number, position: StampPosition, margin: number, c: RGBTuple | undefined) {
  const frame = visualFrame(page);
  const width = font.widthOfTextAtSize(text, size);
  const [vertical, horizontal] = position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const vx = horizontal === 'left' ? margin : horizontal === 'right' ? frame.width - margin - width : (frame.width - width) / 2;
  const vy = vertical === 'top' ? frame.height - margin - size : margin;
  const p = frame.toUser(vx, vy);
  page.drawText(text, { x: p.x, y: p.y, size, font, color: color(c, [0.2, 0.2, 0.22]), rotate: degrees(frame.rotation) });
}

export async function addPageNumbers(bytes: Bytes, opts: PageNumberOptions): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const targets = opts.pages?.length ? opts.pages : pages.map((_, i) => i + 1);
  const total = targets.length + opts.startAt - 1;
  targets.forEach((pageNo, i) => {
    const page = pages[pageNo - 1];
    if (!page) return;
    const label = opts.format.replace(/\{n\}/g, String(opts.startAt + i)).replace(/\{total\}/g, String(total));
    stampText(page, font, label, opts.fontSize, opts.position, opts.margin, opts.color);
  });
  return doc.save();
}

/* ================================================================== crop */

export interface CropMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Trims each side of the visible page by the given points (as the reader sees the page). */
export async function cropPdf(bytes: Bytes, margins: CropMargins | ((pageNo: number) => CropMargins | null), pages?: number[]): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const all = doc.getPages();
  const targets = pages?.length ? pages : all.map((_, i) => i + 1);
  for (const pageNo of targets) {
    const page = all[pageNo - 1];
    if (!page) continue;
    const m = typeof margins === 'function' ? margins(pageNo) : margins;
    if (!m) continue;
    const frame = visualFrame(page);
    if (m.left + m.right >= frame.width - 10 || m.top + m.bottom >= frame.height - 10) {
      throw new Error(`The crop on page ${pageNo} would leave nothing visible.`);
    }
    const a = frame.toUser(m.left, m.bottom);
    const b = frame.toUser(frame.width - m.right, frame.height - m.top);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x);
    const h = Math.abs(a.y - b.y);
    page.setCropBox(x, y, w, h);
    // Keep TrimBox/ArtBox inside the new crop so viewers do not re-expand the page.
    page.node.delete(PDFName.of('TrimBox'));
    page.node.delete(PDFName.of('ArtBox'));
    page.node.delete(PDFName.of('BleedBox'));
  }
  return doc.save();
}

/* ================================================================== metadata */

export interface PdfMetadataFields {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate?: string;
  modificationDate?: string;
}

export async function readPdfMetadata(bytes: Bytes): Promise<PdfMetadataFields & { pageCount: number; hasXmp: boolean }> {
  const doc = await PDFDocument.load(bytes, loadOpts);
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? '',
    creationDate: doc.getCreationDate()?.toISOString(),
    modificationDate: doc.getModificationDate()?.toISOString(),
    pageCount: doc.getPageCount(),
    hasXmp: !!doc.catalog.get(PDFName.of('Metadata')),
  };
}

/**
 * Writes document properties. With `wipe`, every Info entry and the XMP packet are removed
 * first, so nothing about the author, software or edit history survives.
 */
export async function writePdfMetadata(bytes: Bytes, fields: Partial<PdfMetadataFields>, opts: { wipe?: boolean } = {}): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  if (opts.wipe) {
    doc.catalog.delete(PDFName.of('Metadata'));
    const infoRef = doc.context.trailerInfo.Info;
    if (infoRef) doc.context.delete(infoRef as Parameters<typeof doc.context.delete>[0]);
    doc.context.trailerInfo.Info = doc.context.register(doc.context.obj({}));
  }
  const set = (value: string | undefined, apply: (v: string) => void) => {
    if (value !== undefined && value.trim() !== '') apply(value.trim());
  };
  set(fields.title, (v) => doc.setTitle(v));
  set(fields.author, (v) => doc.setAuthor(v));
  set(fields.subject, (v) => doc.setSubject(v));
  set(fields.keywords, (v) => doc.setKeywords(v.split(/\s*[,;]\s*/).filter(Boolean)));
  set(fields.creator, (v) => doc.setCreator(v));
  set(fields.producer, (v) => doc.setProducer(v));
  set(fields.creationDate, (v) => {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) doc.setCreationDate(d);
  });
  set(fields.modificationDate, (v) => {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) doc.setModificationDate(d);
  });
  return doc.save({ updateFieldAppearances: false });
}

/* ================================================================== repair */

export interface RepairResult {
  bytes: Uint8Array;
  method: 'rebuilt' | 'rasterized';
  pages: number;
  notes: string[];
}

/** Drops junk before the header so parsers find the document. */
function trimToHeader(bytes: Uint8Array): Uint8Array {
  const limit = Math.min(bytes.length - 5, 4096);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return i === 0 ? bytes : bytes.subarray(i);
    }
  }
  return bytes;
}

/**
 * Rebuilds a damaged PDF: parses it leniently and copies every readable page into a fresh
 * file with a new cross-reference table. If the structure is beyond that, `rasterize`
 * (browser only) re-draws each page that pdf.js can still render.
 */
export async function repairPdf(
  input: Bytes,
  rasterize?: (bytes: Uint8Array) => Promise<Uint8Array>
): Promise<RepairResult> {
  const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
  const bytes = trimToHeader(raw);
  const notes: string[] = [];
  if (bytes !== raw) notes.push(`Removed ${raw.length - bytes.length} bytes of junk before the PDF header.`);
  try {
    const src = await PDFDocument.load(bytes, { ...loadOpts, throwOnInvalidObject: false });
    const out = await PDFDocument.create();
    const indices = src.getPageIndices();
    let copied = 0;
    for (const i of indices) {
      try {
        const [page] = await out.copyPages(src, [i]);
        out.addPage(page);
        copied++;
      } catch {
        notes.push(`Page ${i + 1} could not be recovered and was skipped.`);
      }
    }
    if (!copied) throw new Error('No readable pages.');
    const title = src.getTitle();
    if (title) out.setTitle(title);
    notes.push(`Rebuilt ${copied} page${copied === 1 ? '' : 's'} with a fresh cross-reference table.`);
    return { bytes: await out.save(), method: 'rebuilt', pages: copied, notes };
  } catch (err) {
    if (!rasterize) throw err instanceof Error ? err : new Error('The PDF structure could not be read.');
    notes.push('The file structure was too damaged to rebuild, so each page was re-drawn from what could be rendered.');
    const rasterized = await rasterize(bytes);
    const pages = (await PDFDocument.load(rasterized)).getPageCount();
    return { bytes: rasterized, method: 'rasterized', pages, notes };
  }
}

/* ================================================================== images → PDF */

export interface ImagePageInput {
  data: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
}

export interface ImagesToPdfOptions {
  pageSize: 'fit' | 'A4' | 'Letter';
  orientation: 'auto' | 'portrait' | 'landscape';
  margin: number;
}

const SIZES = { A4: [595.28, 841.89], Letter: [612, 792] } as const;

export async function imagesToPdf(images: ImagePageInput[], opts: ImagesToPdfOptions): Promise<Uint8Array> {
  if (!images.length) throw new Error('Add at least one image.');
  const doc = await PDFDocument.create();
  for (const image of images) {
    const img = image.mime === 'image/png' ? await doc.embedPng(image.data) : await doc.embedJpg(image.data);
    if (opts.pageSize === 'fit') {
      // One image pixel per point (72 dpi) plus the margin, capped to a sensible size.
      const scale = Math.min(1, 1440 / Math.max(img.width, img.height));
      const w = img.width * scale;
      const h = img.height * scale;
      const page = doc.addPage([w + opts.margin * 2, h + opts.margin * 2]);
      page.drawImage(img, { x: opts.margin, y: opts.margin, width: w, height: h });
      continue;
    }
    let [pw, ph]: number[] = [...SIZES[opts.pageSize]];
    const landscape = opts.orientation === 'landscape' || (opts.orientation === 'auto' && img.width > img.height);
    if (landscape) [pw, ph] = [ph, pw];
    const page = doc.addPage([pw, ph]);
    const maxW = pw - opts.margin * 2;
    const maxH = ph - opts.margin * 2;
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  doc.setProducer('ZeroEgress (local, offline)');
  return doc.save();
}

/* ================================================================== edit & sign */

/** Coordinates are in points on the page as the reader sees it, origin top-left. */
export type PdfEdit =
  | { kind: 'text'; page: number; x: number; y: number; text: string; size: number; color?: RGBTuple; font?: 'sans' | 'serif' | 'mono' | 'script'; bold?: boolean }
  | { kind: 'image'; page: number; x: number; y: number; width: number; height: number; data: Uint8Array; mime: 'image/png' | 'image/jpeg' }
  | { kind: 'rect'; page: number; x: number; y: number; width: number; height: number; fill?: RGBTuple; stroke?: RGBTuple; opacity?: number; strokeWidth?: number }
  | { kind: 'ink'; page: number; strokes: [number, number][][]; color?: RGBTuple; width: number };

function fontKey(edit: Extract<PdfEdit, { kind: 'text' }>): StandardFonts {
  switch (edit.font) {
    case 'serif':
      return edit.bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
    case 'mono':
      return edit.bold ? StandardFonts.CourierBold : StandardFonts.Courier;
    case 'script':
      return StandardFonts.TimesRomanBoldItalic;
    default:
      return edit.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
  }
}

export async function applyPdfEdits(bytes: Bytes, edits: PdfEdit[]): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const pages = doc.getPages();
  const fonts = new Map<StandardFonts, PDFFont>();
  const fontFor = async (key: StandardFonts) => {
    let f = fonts.get(key);
    if (!f) {
      f = await doc.embedFont(key);
      fonts.set(key, f);
    }
    return f;
  };

  for (const edit of edits) {
    const page = pages[edit.page - 1];
    if (!page) continue;
    const frame = visualFrame(page);
    const rotate = degrees(frame.rotation);
    // Converts a top-left visual point to user space.
    const at = (x: number, yTop: number) => frame.toUser(x, frame.height - yTop);

    if (edit.kind === 'text') {
      const font = await fontFor(fontKey(edit));
      const { toWinAnsi } = await import('../document/pdfLayout.ts');
      const lines = toWinAnsi(edit.text).split('\n');
      lines.forEach((line, i) => {
        const p = at(edit.x, edit.y + edit.size * (i + 1) * 1.05);
        page.drawText(line, { x: p.x, y: p.y, size: edit.size, font, color: color(edit.color), rotate });
      });
    } else if (edit.kind === 'image') {
      const img = edit.mime === 'image/png' ? await doc.embedPng(edit.data) : await doc.embedJpg(edit.data);
      const p = at(edit.x, edit.y + edit.height);
      page.drawImage(img, { x: p.x, y: p.y, width: edit.width, height: edit.height, rotate });
    } else if (edit.kind === 'rect') {
      const p = at(edit.x, edit.y + edit.height);
      page.drawRectangle({
        x: p.x,
        y: p.y,
        width: edit.width,
        height: edit.height,
        rotate,
        color: edit.fill ? color(edit.fill) : undefined,
        borderColor: edit.stroke ? color(edit.stroke) : undefined,
        borderWidth: edit.stroke ? edit.strokeWidth ?? 1 : 0,
        opacity: edit.opacity,
        borderOpacity: edit.opacity,
      });
    } else if (edit.kind === 'ink') {
      for (const stroke of edit.strokes) {
        for (let i = 1; i < stroke.length; i++) {
          const a = at(stroke[i - 1][0], stroke[i - 1][1]);
          const b = at(stroke[i][0], stroke[i][1]);
          page.drawLine({ start: a, end: b, thickness: edit.width, color: color(edit.color), lineCap: LineCapStyle.Round });
        }
      }
    }
  }
  return doc.save();
}

/* ================================================================== forms */

export interface FormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'list' | 'other';
  value: string | boolean;
  options?: string[];
  multiline?: boolean;
}

export async function readFormFields(bytes: Bytes): Promise<FormFieldInfo[]> {
  const doc = await PDFDocument.load(bytes, loadOpts);
  return doc.getForm().getFields().map((field) => {
    const name = field.getName();
    if (field instanceof PDFTextField) return { name, type: 'text', value: field.getText() ?? '', multiline: field.isMultiline() };
    if (field instanceof PDFCheckBox) return { name, type: 'checkbox', value: field.isChecked() };
    if (field instanceof PDFDropdown) return { name, type: 'dropdown', value: field.getSelected()[0] ?? '', options: field.getOptions() };
    if (field instanceof PDFRadioGroup) return { name, type: 'radio', value: field.getSelected() ?? '', options: field.getOptions() };
    if (field instanceof PDFOptionList) return { name, type: 'list', value: field.getSelected()[0] ?? '', options: field.getOptions() };
    return { name, type: 'other', value: '' };
  });
}

export async function fillFormFields(bytes: Bytes, values: Record<string, string | boolean>, opts: { flatten?: boolean } = {}): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values)) {
    let field;
    try {
      field = form.getField(name);
    } catch {
      continue;
    }
    if (field instanceof PDFTextField) field.setText(String(value));
    else if (field instanceof PDFCheckBox) {
      if (value === true) field.check();
      else field.uncheck();
    } else if (field instanceof PDFDropdown && value) field.select(String(value));
    else if (field instanceof PDFRadioGroup && value) field.select(String(value));
    else if (field instanceof PDFOptionList && value) field.select(String(value));
  }
  if (opts.flatten) form.flatten();
  return doc.save();
}
