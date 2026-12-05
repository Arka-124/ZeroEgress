import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { redactPdfVector } from '../src/engine/pdf/pdfProOperations.ts';
import { findRedactionBoxes, verifyRedaction, redactPdf, type RedactedPageRenderer } from '../src/engine/pdf/pdfRedact.ts';
import { addInvisibleWords, wordsFromBlocks } from '../src/engine/pdf/pdfOcr.ts';
import { extractPdfText, pagesToPlainText } from '../src/engine/pdf/pdfText.ts';

const PNG_1PX = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
);

const extract = async (bytes: Uint8Array) => {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 }).promise;
  return extractPdfText(pdf as never);
};

/** Stands in for the canvas renderer: a blank image the size of the page. */
const blankRender: RedactedPageRenderer = async () => ({ data: PNG_1PX, mime: 'image/png', widthPt: 500, heightPt: 500 });

async function samplePdf(lines: string[][]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const pageLines of lines) {
    const page = doc.addPage([500, 500]);
    pageLines.forEach((text, i) => page.drawText(text, { x: 50, y: 440 - i * 24, size: 14, font }));
  }
  doc.setTitle('Payroll – confidential');
  doc.setAuthor('HR Department');
  return doc.save();
}

describe('Verified redaction', () => {
  it('locates terms and personal data inside lines', async () => {
    const pages = await extract(await samplePdf([['Project SECRET-X is due', 'Mail: asha@example.in today']]));
    const { boxes, matches } = findRedactionBoxes(pages, { terms: ['secret-x'], pii: ['email'] });
    assert.deepEqual(matches.map((m) => m.text), ['SECRET-X', 'asha@example.in']);
    assert.equal(boxes.length, 2);
    // The term box starts after "Project " and stays on the first line.
    assert.ok(boxes[0].x > 50 && boxes[0].x < 140, `x=${boxes[0].x}`);
    assert.ok(boxes[0].y > 430 && boxes[0].y < 445);
    assert.equal(verifyRedaction(pages, { terms: ['SECRET-X'] }).length, 1);
    assert.equal(findRedactionBoxes(pages, { terms: ['secre'], wholeWord: true }).boxes.length, 0);
    assert.equal(findRedactionBoxes(pages, { terms: ['secret'], wholeWord: true }).boxes.length, 1);
  });

  it('burns out matches, leaves clean pages alone and proves the text is gone', async () => {
    const original = await samplePdf([['Clean page with nothing sensitive'], ['Employee SSN 123-45-6789', 'Code word: BLUEBIRD']]);
    const { bytes, report } = await redactPdf(original, { terms: ['bluebird'], pii: ['ssn'] }, { extract, render: blankRender });
    assert.equal(report.verified, true);
    assert.deepEqual(report.pagesRedacted, [2]);
    assert.equal(report.matches.length, 2);
    assert.equal(report.metadataRemoved, true);

    const text = pagesToPlainText(await extract(bytes));
    assert.ok(text.includes('Clean page with nothing sensitive'), 'untouched page keeps its text layer');
    assert.ok(!text.includes('123-45-6789'));
    assert.ok(!/bluebird/i.test(text));
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 2);
    assert.equal(doc.getTitle(), undefined);
    assert.equal(doc.getAuthor(), undefined);
  });

  it('refuses to return a file when verification fails', async () => {
    const original = await samplePdf([['Top secret plan']]);
    // A renderer that "forgets" to remove the text: copy the page back in unchanged.
    const leaky = async (bytes: Uint8Array) => {
      const pages = await extract(bytes);
      return pages.map((p) => ({ ...p, lines: p.lines.length ? p.lines : [{ text: 'Top secret plan', x: 0, y: 0, right: 0, fontSize: 10, items: [] }] }));
    };
    await assert.rejects(
      redactPdfVector(original.buffer as ArrayBuffer, { searchTerms: ['secret'] }, undefined, { extract: leaky, render: blankRender }),
      /could not be verified/
    );
  });

  it('asks for OCR when there is no text layer, and for a term or data type', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const empty = await doc.save();
    await assert.rejects(redactPdf(empty, { terms: ['x'] }, { extract, render: blankRender }), /OCR/);
    await assert.rejects(redactPdf(empty, { terms: [' '] }, { extract, render: blankRender }), /at least one word/);
  });
});

describe('OCR text layer', () => {
  it('flattens Tesseract blocks into words', () => {
    const words = wordsFromBlocks([
      { paragraphs: [{ lines: [{ words: [{ text: 'Hello', confidence: 91, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } }, { text: ' ', confidence: 0, bbox: { x0: 0, y0: 0, x1: 0, y1: 0 } }] }] }] },
    ]);
    assert.deepEqual(words.map((w) => w.text), ['Hello']);
    assert.deepEqual(wordsFromBlocks(null), []);
  });

  it('places invisible, extractable words at their image positions, also on rotated pages', async () => {
    for (const rotation of [0, 90]) {
      const doc = await PDFDocument.create();
      const page = doc.addPage([400, 300]);
      if (rotation) page.setRotation(degrees(rotation));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      // At 2 px per point, the word box sits at (40pt, 30pt) from the visual top-left.
      const drawn = addInvisibleWords(page, font, [
        { text: 'Invoice', confidence: 95, bbox: { x0: 80, y0: 60, x1: 200, y1: 92 } },
        { text: 'café', confidence: 90, bbox: { x0: 220, y0: 60, x1: 300, y1: 92 } },
      ], 2);
      assert.equal(drawn, 2);
      const pages = await extract(await doc.save());
      const line = pages[0].lines[0];
      assert.equal(line.text, 'Invoice café', `rotation ${rotation}`);
    }
  });
});
