import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseRecipeText, splitPhrases } from '../src/engine/workflow/recipeParser.ts';
import { validateRecipe } from '../src/engine/workflow/workflow.ts';

const ids = (text: string) => parseRecipeText(text).steps.map((s) => s.step);

describe('Plain-English recipes', () => {
  it('splits on then / and / commas but keeps ranges and quotes', () => {
    assert.deepStrictEqual(
      splitPhrases('Split 1-3, 4-end then watermark "Tom and Jerry", and zip it').map((p) => p.phrase),
      ['split 1-3, 4-end', 'watermark', 'zip it']
    );
    assert.strictEqual(splitPhrases('watermark "Tom and Jerry"')[0].quoted, 'Tom and Jerry');
  });

  it('reads a typical chain', () => {
    assert.deepStrictEqual(ids('merge, number the pages and protect it'), ['pdf.merge', 'pdf.pageNumbers', 'pdf.protect']);
    assert.deepStrictEqual(ids('OCR in German → compress strongly → convert to PDF/A-3'), ['pdf.ocr', 'pdf.compress', 'pdf.pdfa']);
    assert.deepStrictEqual(ids('resize to 1280 as webp, rename to holiday-{n} then zip as photos'), ['image.resize', 'rename', 'archive']);
  });

  it('fills settings from the words', () => {
    const r = parseRecipeText('OCR in German then compress strongly then pdf/a-3 then add page numbers top right "page x of y"');
    assert.strictEqual(r.steps[0].params.language, 'deu');
    assert.strictEqual(r.steps[1].params.preset, 'max');
    assert.strictEqual(r.steps[2].params.part, '3');
    assert.strictEqual(r.steps[3].params.position, 'top-right');
    assert.strictEqual(r.steps[3].params.format, 'Page {n} of {total}');

    const p = parseRecipeText('resize to 800x600 as png, rename to holiday-{n}, zip as photos.zip').steps;
    assert.deepStrictEqual([p[0].params.width, p[0].params.height, p[0].params.format], [800, 600, 'png']);
    assert.strictEqual(p[1].params.pattern, 'holiday-{n}');
    assert.strictEqual(p[2].params.name, 'photos');

    assert.strictEqual(parseRecipeText('watermark draft at 30%').steps[0].params.text, 'DRAFT');
    assert.strictEqual(parseRecipeText("stamp 'For review only'").steps[0].params.text, 'FOR REVIEW ONLY');
    assert.strictEqual(parseRecipeText('rotate left').steps[0].params.angle, '270');
    assert.deepStrictEqual(parseRecipeText('split 1-3, 4-end').steps[0].params, { mode: 'ranges', ranges: '1-3, 4-end' });
    assert.strictEqual(parseRecipeText('convert to jpeg').steps[0].params.target, 'jpg');
  });

  it('tells grayscale apart from black-out redaction', () => {
    assert.deepStrictEqual(ids('black out emails, then make it black and white'), ['pdf.redact', 'pdf.grayscale']);
  });

  it('hands back what it does not understand', () => {
    const r = parseRecipeText('compress, sing a song, protect');
    assert.deepStrictEqual(r.steps.map((s) => s.step), ['pdf.compress', 'pdf.protect']);
    assert.deepStrictEqual(r.unknown, ['sing a song']);
  });

  it('produces recipes the engine accepts', () => {
    const r = parseRecipeText('merge as bundle, add page numbers bottom right "page x of y", watermark confidential, remove metadata, protect');
    assert.doesNotThrow(() => validateRecipe({ name: r.name, steps: r.steps }));
    assert.strictEqual(r.steps[0].params.name, 'bundle.pdf');
  });
});
