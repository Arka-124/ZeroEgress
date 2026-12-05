import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  organizePdf,
  addPageNumbers,
  cropPdf,
  readPdfMetadata,
  writePdfMetadata,
  repairPdf,
  imagesToPdf,
  applyPdfEdits,
  readFormFields,
  fillFormFields,
  visualFrame,
} from '../src/engine/pdf/pdfPageOps.ts';
import { extractPdfText, pagesToPlainText, type PageText } from '../src/engine/pdf/pdfText.ts';
import { pageToRows, compactColumns, tokenize, diffTokens, diffStats, detectPii, verhoeff, ibanValid, summarizeText } from '../src/engine/pdf/pdfIntel.ts';

/** A tiny valid 1×1 PNG. */
const PNG_1PX = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
);

async function makePdf(pages: number, opts: { rotate?: number; title?: string; text?: (n: number) => string } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([300, 400]);
    if (opts.rotate) page.setRotation(degrees(opts.rotate));
    page.drawText(opts.text?.(i) ?? `Page ${i}`, { x: 40, y: 340, size: 14, font });
  }
  if (opts.title) doc.setTitle(opts.title);
  doc.setAuthor('Someone Private');
  return doc.save();
}

async function textOf(bytes: Uint8Array): Promise<PageText[]> {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 }).promise;
  return extractPdfText(pdf as never);
}

describe('PDF page operations', () => {
  it('organizes pages from two files with rotation and a blank page', async () => {
    const a = await makePdf(3, { text: (n) => `A${n}` });
    const b = await makePdf(2, { text: (n) => `B${n}` });
    const out = await organizePdf([a, b], [
      { file: 1, page: 2, rotate: 0 },
      { file: 0, page: 1, rotate: 90 },
      { file: null, page: 0, rotate: 0 },
      { file: 0, page: 3, rotate: 0 },
    ]);
    const doc = await PDFDocument.load(out);
    assert.strictEqual(doc.getPageCount(), 4);
    assert.strictEqual(doc.getPage(1).getRotation().angle, 90);
    const text = (await textOf(out)).map((p) => p.lines.map((l) => l.text).join(' '));
    assert.deepStrictEqual(text, ['B2', 'A1', '', 'A3']);
    await assert.rejects(organizePdf([a], []), /at least one page/);
    await assert.rejects(organizePdf([a], [{ file: 0, page: 9, rotate: 0 }]), /no longer exists/);
  });

  it('numbers pages, including rotated ones, with {n} and {total}', async () => {
    const src = await makePdf(3, { rotate: 90 });
    const out = await addPageNumbers(src, { position: 'bottom-right', format: 'Page {n} of {total}', startAt: 1, fontSize: 10, margin: 24 });
    const pages = await textOf(out);
    assert.ok(pages[2].lines.some((l) => l.text.includes('Page 3 of 3')), JSON.stringify(pages[2].lines.map((l) => l.text)));
    const subset = await addPageNumbers(src, { position: 'top-center', format: '{n}', startAt: 5, fontSize: 10, margin: 24, pages: [2, 3] });
    const sub = await textOf(subset);
    const runs = (n: number) => sub[n].lines.flatMap((l) => l.items.map((i) => i.str));
    assert.ok(runs(1).includes('5'));
    assert.ok(runs(2).includes('6'));
    assert.ok(!runs(0).some((s) => /^\d+$/.test(s)));
  });

  it('maps visual coordinates through /Rotate', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 100]);
    page.setRotation(degrees(90));
    const frame = visualFrame(page);
    assert.strictEqual(frame.width, 100);
    assert.strictEqual(frame.height, 200);
    // Visual bottom-left is the user-space bottom-right corner on a 90° page.
    assert.deepStrictEqual(frame.toUser(0, 0), { x: 200, y: 0 });
  });

  it('crops the visible page and refuses crops that leave nothing', async () => {
    const src = await makePdf(2);
    const out = await cropPdf(src, { top: 10, right: 20, bottom: 30, left: 40 }, [1]);
    const doc = await PDFDocument.load(out);
    const box = doc.getPage(0).getCropBox();
    assert.deepStrictEqual([box.x, box.y, box.width, box.height], [40, 30, 240, 360]);
    assert.strictEqual(doc.getPage(1).getCropBox().width, 300);
    await assert.rejects(cropPdf(src, { top: 200, right: 0, bottom: 200, left: 0 }), /nothing visible/);
  });

  it('reads, edits and wipes metadata', async () => {
    const src = await makePdf(1, { title: 'Secret plan' });
    const meta = await readPdfMetadata(src);
    assert.strictEqual(meta.title, 'Secret plan');
    assert.strictEqual(meta.author, 'Someone Private');
    const edited = await writePdfMetadata(src, { title: 'Public plan', keywords: 'a, b' });
    assert.strictEqual((await readPdfMetadata(edited)).title, 'Public plan');
    const wiped = await writePdfMetadata(src, {}, { wipe: true });
    const after = await readPdfMetadata(wiped);
    assert.strictEqual(after.title, '');
    assert.strictEqual(after.author, '');
    assert.strictEqual(after.hasXmp, false);
    assert.ok(!Buffer.from(wiped).toString('latin1').includes('Someone Private'));
  });

  it('repairs a file with junk before the header and a broken xref', async () => {
    const good = await makePdf(2);
    const text = Buffer.from(good).toString('latin1').replace(/startxref\s+\d+/, 'startxref\n999999');
    const damaged = new Uint8Array(Buffer.concat([Buffer.from('GARBAGE-PREFIX\n'), Buffer.from(text, 'latin1')]));
    const result = await repairPdf(damaged);
    assert.strictEqual(result.method, 'rebuilt');
    assert.strictEqual(result.pages, 2);
    assert.ok(result.notes.some((n) => n.includes('junk')));
    assert.strictEqual((await PDFDocument.load(result.bytes)).getPageCount(), 2);
    await assert.rejects(repairPdf(new Uint8Array([1, 2, 3])));
  });

  it('turns images into pages (fit and A4)', async () => {
    const fit = await imagesToPdf([{ data: PNG_1PX, mime: 'image/png' }], { pageSize: 'fit', orientation: 'auto', margin: 0 });
    const f = await PDFDocument.load(fit);
    assert.strictEqual(f.getPage(0).getWidth(), 1);
    const a4 = await imagesToPdf(
      [
        { data: PNG_1PX, mime: 'image/png' },
        { data: PNG_1PX, mime: 'image/png' },
      ],
      { pageSize: 'A4', orientation: 'landscape', margin: 20 }
    );
    const d = await PDFDocument.load(a4);
    assert.strictEqual(d.getPageCount(), 2);
    assert.ok(d.getPage(0).getWidth() > d.getPage(0).getHeight());
    await assert.rejects(imagesToPdf([], { pageSize: 'fit', orientation: 'auto', margin: 0 }), /at least one image/);
  });

  it('adds text, a signature stroke, an image and a box at top-left coordinates', async () => {
    const src = await makePdf(1, { rotate: 270 });
    const out = await applyPdfEdits(src, [
      { kind: 'text', page: 1, x: 30, y: 30, text: 'Approved – café', size: 16, font: 'serif', bold: true },
      { kind: 'ink', page: 1, strokes: [[[10, 10], [40, 30], [60, 15]]], width: 2 },
      { kind: 'image', page: 1, x: 100, y: 100, width: 20, height: 20, data: PNG_1PX, mime: 'image/png' },
      { kind: 'rect', page: 1, x: 5, y: 5, width: 50, height: 10, fill: [1, 1, 0], opacity: 0.4 },
    ]);
    const pages = await textOf(out);
    const line = pages[0].lines.find((l) => l.text.includes('Approved'));
    assert.ok(line, 'stamped text is extractable');
    assert.ok(line!.text.includes('café'));
  });

  it('lists and fills form fields, then flattens', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const form = doc.getForm();
    form.createTextField('name').addToPage(page, { x: 20, y: 200, width: 200, height: 20 });
    form.createCheckBox('agree').addToPage(page, { x: 20, y: 160, width: 15, height: 15 });
    const dd = form.createDropdown('country');
    dd.addOptions(['India', 'Japan']);
    dd.addToPage(page, { x: 20, y: 120, width: 100, height: 20 });
    const bytes = await doc.save();

    const fields = await readFormFields(bytes);
    assert.deepStrictEqual(
      fields.map((f) => [f.name, f.type]),
      [
        ['name', 'text'],
        ['agree', 'checkbox'],
        ['country', 'dropdown'],
      ]
    );
    const filled = await fillFormFields(bytes, { name: 'Asha', agree: true, country: 'Japan', missing: 'x' });
    const back = await readFormFields(filled);
    assert.deepStrictEqual(back.map((f) => f.value), ['Asha', true, 'Japan']);
    const flat = await fillFormFields(bytes, { name: 'Asha' }, { flatten: true });
    assert.strictEqual((await readFormFields(flat)).length, 0);
    const reloaded = await PDFDocument.load(flat);
    assert.ok(!reloaded.catalog.lookup(PDFName.of('AcroForm')) || (await readFormFields(flat)).length === 0);
  });

  it('refuses encrypted input with a clear message', async () => {
    const { encryptPdf } = await import('../src/engine/pdf/pdfPowerTools.ts');
    const src = await makePdf(1);
    const locked = new Uint8Array(await (await encryptPdf(src.buffer as ArrayBuffer, { password: 'pw' })).arrayBuffer());
    await assert.rejects(addPageNumbers(locked, { position: 'bottom-center', format: '{n}', startAt: 1, fontSize: 9, margin: 20 }), /password-protected/);
  });
});

describe('PDF intelligence helpers', () => {
  it('rebuilds a table from positioned text', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([500, 300]);
    const rows = [
      ['Item', 'Qty', 'Price'],
      ['Widget large', '3', '1,200.50'],
      ['Gadget', '12', '(45.00)'],
      ['Tax rate', '', '18%'],
    ];
    rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell) page.drawText(cell, { x: 40 + c * 150, y: 250 - r * 20, size: 11, font });
      });
    });
    const pages = await textOf(await doc.save());
    const table = compactColumns(pageToRows(pages[0]));
    assert.deepStrictEqual(table, [
      ['Item', 'Qty', 'Price'],
      ['Widget large', 3, 1200.5],
      ['Gadget', 12, -45],
      ['Tax rate', null, 0.18],
    ]);
    assert.ok(pagesToPlainText(pages).includes('Widget large'));
  });

  it('diffs words and counts changes', () => {
    const a = tokenize('The quick brown fox jumps over the lazy dog.');
    const b = tokenize('The quick red fox leaps over the lazy dog!');
    const ops = diffTokens(a, b);
    assert.strictEqual(ops.map((o) => (o.op === 'insert' ? o.text : o.op === 'equal' ? o.text : '')).join(''), b.join(''));
    assert.strictEqual(ops.map((o) => (o.op === 'delete' ? o.text : o.op === 'equal' ? o.text : '')).join(''), a.join(''));
    const stats = diffStats(ops);
    assert.deepStrictEqual([stats.inserted, stats.deleted, stats.changed], [2, 2, true]);
    assert.strictEqual(diffStats(diffTokens(a, a)).changed, false);
  });

  it('validates checksums for cards, Aadhaar and IBAN', () => {
    assert.ok(verhoeff('234123412346'));
    assert.ok(!verhoeff('234123412347'));
    assert.ok(ibanValid('GB82 WEST 1234 5698 7654 32'));
    assert.ok(!ibanValid('GB82 WEST 1234 5698 7654 33'));
  });

  it('finds PII and ignores look-alikes that fail their checksum', () => {
    const text = [
      'Contact asha.rao@example.in or +91 98765 43210.',
      'Card 4111 1111 1111 1111 and invoice 4111 1111 1111 1112.',
      'Aadhaar 2341 2341 2346, PAN ABCPE1234F, SSN 123-45-6789.',
      'IBAN GB82 WEST 1234 5698 7654 32. Server 192.168.1.20. DOB: 04/07/1990.',
    ].join(' ');
    const found = detectPii(text);
    const byType = (t: string) => found.filter((f) => f.type === t).map((f) => f.value);
    assert.deepStrictEqual(byType('email'), ['asha.rao@example.in']);
    assert.deepStrictEqual(byType('credit-card'), ['4111 1111 1111 1111']);
    assert.deepStrictEqual(byType('aadhaar'), ['2341 2341 2346']);
    assert.deepStrictEqual(byType('pan'), ['ABCPE1234F']);
    assert.deepStrictEqual(byType('ssn'), ['123-45-6789']);
    assert.deepStrictEqual(byType('iban'), ['GB82 WEST 1234 5698 7654 32']);
    assert.deepStrictEqual(byType('ip-address'), ['192.168.1.20']);
    assert.strictEqual(byType('date-of-birth').length, 1);
    assert.strictEqual(byType('phone').length, 1);
    assert.ok(!found.some((f) => f.value.includes('1112')), 'invalid card number is not reported');
    assert.deepStrictEqual(detectPii(text, ['email']).map((f) => f.type), ['email']);
  });

  it('summarizes text offline', () => {
    const text = [
      'Solar power adoption grew rapidly across India during the last decade.',
      'Falling panel prices made rooftop solar power affordable for households.',
      'The weather on Tuesday was mild and pleasant in most cities.',
      'Government incentives for solar power further accelerated installations.',
      'Grid operators now plan for solar power peaks in the afternoon.',
      'A local bakery introduced a new kind of bread.',
      'Analysts expect solar power capacity in India to double again by 2030.',
    ].join(' ');
    const summary = summarizeText(text, 3);
    assert.strictEqual(summary.sentences.length, 3);
    assert.ok(summary.sentences.every((s) => s.toLowerCase().includes('solar')), JSON.stringify(summary.sentences));
    assert.ok(summary.keywords.includes('solar'));
    assert.strictEqual(summary.readingMinutes, 1);
    assert.ok(summary.wordCount > 60);
  });
});
