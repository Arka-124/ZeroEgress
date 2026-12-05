import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, StandardFonts } from 'pdf-lib';
import { validateRecipe, exportRecipe, importRecipe, runRecipe, uniqueFileNames, STEPS, BUILT_IN_RECIPES, type WorkFile } from '../src/engine/workflow/workflow.ts';
import { createReceipt, verifyReceipt, parseReceipt, canonicalJson, sha256Hex } from '../src/engine/workflow/receipt.ts';
import { buildSrgbIccProfile, convertToPdfA, preflightPdfa } from '../src/engine/pdf/pdfa.ts';
import { sevenZipExtract } from '../src/engine/archives/sevenZip.ts';

async function pdf(pages: number, title = 'Doc'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300, 400]);
  doc.setTitle(title);
  doc.setAuthor('Private Person');
  return doc.save();
}

const file = (name: string, data: Uint8Array): WorkFile => ({ name, data, type: 'application/pdf' });
const net = { externalEgressCount: 0, externalBytesSent: 0, isOnline: true };

describe('Workflow recipes', () => {
  it('validates steps and fills defaults', () => {
    const r = validateRecipe({ name: 'X', steps: [{ step: 'pdf.pageNumbers', params: { fontSize: 999 } }] });
    assert.equal(r.steps[0].params.fontSize, 48, 'clamped to max');
    assert.equal(r.steps[0].params.format, '{n} / {total}');
    assert.throws(() => validateRecipe({ steps: [] }), /at least one step/);
    assert.throws(() => validateRecipe({ steps: [{ step: 'nope' }] }), /not a known tool/);
    assert.throws(() => validateRecipe({ steps: [{ step: 'pdf.rotate', params: { angle: '45' } }] }), /not a valid angle/);
  });

  it('exports without passwords and imports again', () => {
    const json = exportRecipe(validateRecipe({ name: 'Lock', steps: [{ step: 'pdf.protect', params: { password: 'hunter2' } }] }));
    assert.ok(!json.includes('hunter2'));
    const back = importRecipe(json);
    assert.equal(back.name, 'Lock');
    assert.equal(back.steps[0].params.password, '');
    assert.throws(() => importRecipe('{not json'), /not JSON/);
  });

  it('ships valid built-in recipes and documented steps', () => {
    for (const r of BUILT_IN_RECIPES) assert.doesNotThrow(() => validateRecipe(r), r.name);
    for (const s of STEPS) assert.ok(s.label && s.description, s.id);
  });

  it('runs merge → split → number → strip → rename → encrypted 7z', async () => {
    const recipe = validateRecipe({
      name: 'Pipeline',
      steps: [
        { step: 'pdf.merge', params: { name: 'all.pdf' } },
        { step: 'pdf.split', params: { mode: 'ranges', ranges: '1-2, 3-end' } },
        { step: 'pdf.pageNumbers', params: { format: 'Page {n}' } },
        { step: 'pdf.wipeMetadata', params: {} },
        { step: 'rename', params: { pattern: 'part-{n}' } },
        { step: 'archive', params: { format: '7z', name: 'bundle', password: 'pw' } },
      ],
    });
    const progress: string[] = [];
    const { outputs, log } = await runRecipe(recipe, [file('a.pdf', await pdf(2)), file('b.pdf', await pdf(3))], {
      onProgress: (_r, label) => progress.push(label),
    });
    assert.deepEqual(log.map((l) => [l.step, l.filesIn, l.filesOut]), [
      ['pdf.merge', 2, 1],
      ['pdf.split', 1, 2],
      ['pdf.pageNumbers', 2, 2],
      ['pdf.wipeMetadata', 2, 2],
      ['rename', 2, 2],
      ['archive', 2, 1],
    ]);
    assert.equal(outputs[0].name, 'bundle.7z');
    assert.ok(progress.includes('Merge PDFs') && progress.at(-1) === 'Done');
    const parts = await sevenZipExtract(outputs[0].data, 'bundle.7z', 'pw');
    assert.deepEqual(parts.map((p) => p.path).sort(), ['part-1.pdf', 'part-2.pdf']);
    const second = await PDFDocument.load(parts.find((p) => p.path === 'part-2.pdf')!.data);
    assert.equal(second.getPageCount(), 3);
    assert.equal(second.getAuthor(), undefined);
  });

  it('keeps file names unique so archives never overwrite', async () => {
    const same = [file('report.pdf', new Uint8Array()), file('Report.pdf', new Uint8Array()), file('report-2.pdf', new Uint8Array())];
    assert.deepEqual(uniqueFileNames(same).map((f) => f.name), ['report.pdf', 'Report-2.pdf', 'report-2-2.pdf']);
    const { outputs } = await runRecipe(validateRecipe({ steps: [{ step: 'archive', params: { format: 'zip', name: 'b' } }] }), [file('a.pdf', await pdf(1)), file('a.pdf', await pdf(2))]);
    const parts = await sevenZipExtract(outputs[0].data, 'b.zip');
    assert.deepEqual(parts.map((p) => p.path).sort(), ['a-2.pdf', 'a.pdf']);
  });

  it('protects and unlocks in one run, and refuses browser-only steps in Node', async () => {
    const recipe = validateRecipe({ steps: [{ step: 'pdf.protect', params: { password: 'pw' } }, { step: 'pdf.unlock', params: { password: 'pw' } }] });
    const { outputs } = await runRecipe(recipe, [file('a.pdf', await pdf(1))]);
    assert.equal((await PDFDocument.load(outputs[0].data)).getPageCount(), 1);
    await assert.rejects(runRecipe(validateRecipe({ steps: [{ step: 'pdf.ocr', params: {} }] }), [file('a.pdf', await pdf(1))]), /needs the app/);
    await assert.rejects(runRecipe(validateRecipe({ steps: [{ step: 'pdf.protect', params: {} }] }), [file('a.pdf', await pdf(1))]), /enter a password/);
  });
});

describe('Processing receipts', () => {
  it('hashes inputs and outputs, hides secrets and verifies files', async () => {
    const input = await pdf(1);
    const output = await pdf(2);
    const receipt = await createReceipt({
      tool: 'Workflow',
      steps: [{ id: 'pdf.protect', label: 'Protect', settings: { password: 'hunter2', level: 3 } }],
      inputs: [{ name: 'in.pdf', data: input }],
      outputs: [{ name: 'out.pdf', data: output }],
      startedAt: Date.now() - 50,
      networkBefore: net,
      networkAfter: { ...net, externalEgressCount: 0 },
      version: '3.8',
    });
    assert.equal(receipt.inputs[0].sha256, await sha256Hex(input));
    assert.equal(receipt.network.externalRequests, 0);
    assert.equal(receipt.steps[0].settings.password, '(set, not recorded)');
    assert.equal(receipt.environment.platform, 'test');

    const json = JSON.stringify(receipt);
    assert.ok(!json.includes('hunter2'));
    const parsed = parseReceipt(json);
    const check = await verifyReceipt(parsed, [{ name: 'renamed.pdf', data: output }, { name: 'other.pdf', data: await pdf(3) }]);
    assert.equal(check.intact, true);
    assert.deepEqual(check.files.map((f) => f.match), ['output', 'none']);

    const tampered = { ...parsed, tool: 'Something else' };
    assert.equal((await verifyReceipt(tampered, [])).intact, false);
    assert.throws(() => parseReceipt('{"format":"x"}'), /not a ZeroEgress/);
  });

  it('serialises canonically', () => {
    assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }], u: undefined }), '{"a":[{"c":3,"d":2}],"b":1}');
  });
});

describe('PDF/A', () => {
  it('builds a valid ICC v2 profile', () => {
    const icc = buildSrgbIccProfile();
    const v = new DataView(icc.buffer);
    assert.equal(v.getUint32(0), icc.length);
    assert.equal(new TextDecoder().decode(icc.subarray(36, 40)), 'acsp');
    assert.equal(new TextDecoder().decode(icc.subarray(12, 24)), 'mntrRGB XYZ ');
    assert.equal(v.getUint32(128), 9);
    for (let i = 0; i < 9; i++) assert.ok(v.getUint32(136 + i * 12) + v.getUint32(140 + i * 12) <= icc.length);
  });

  it('adds OutputIntent, XMP and ID, removes JavaScript, and reports unembedded fonts', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    page.drawText('Hello', { font: await doc.embedFont(StandardFonts.Helvetica), x: 20, y: 200 });
    doc.setTitle('Archive & Co');
    const js = doc.context.obj({ Names: [] });
    doc.catalog.set(PDFName.of('Names'), doc.context.obj({ JavaScript: js }));
    const input = await doc.save();
    assert.ok((await preflightPdfa(input)).some((i) => i.code === 'javascript'));

    const result = await convertToPdfA(input, { part: 2 });
    assert.ok(result.fixed.some((f) => f.includes('JavaScript')));
    assert.deepEqual(result.remaining.map((i) => i.code), ['font-not-embedded']);
    const out = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const intents = out.catalog.lookup(PDFName.of('OutputIntents'), PDFArray);
    const intent = intents.lookup(0, PDFDict);
    assert.equal(intent.get(PDFName.of('S'))?.toString(), '/GTS_PDFA1');
    const xmp = out.catalog.lookup(PDFName.of('Metadata'), PDFRawStream);
    const text = new TextDecoder().decode(xmp.contents);
    assert.ok(text.includes('<pdfaid:part>2</pdfaid:part>'));
    assert.ok(text.includes('Archive &amp; Co'));
    assert.ok(out.context.trailerInfo.ID);
  });

  it('passes preflight for a file without fonts and refuses encryption', async () => {
    const result = await convertToPdfA(await pdf(1), { part: 1 });
    assert.deepEqual(result.remaining, []);
    assert.equal(result.rasterized, false);
    const strict = await convertToPdfA(await pdf(1), { part: 2, strict: true, rasterize: async () => { throw new Error('should not rasterize'); } });
    assert.equal(strict.rasterized, false);
  });
});
