import { describe, it } from 'node:test';
import assert from 'node:assert';
import JSZip from 'jszip';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { xrayFile, cleanFile, leakScore, maskValue, scoreLabel } from '../src/engine/xray/fileXray.ts';

describe('File X-Ray', () => {
  it('scores findings by severity and caps at 100', () => {
    const f = (severity: 'high' | 'medium' | 'low') => ({ id: severity, severity, title: '', detail: '', cleanable: true });
    assert.strictEqual(leakScore([]), 0);
    assert.strictEqual(leakScore([f('high'), f('medium'), f('low')]), 46);
    assert.strictEqual(leakScore([f('high'), f('high'), f('high'), f('high')]), 100);
    assert.strictEqual(scoreLabel(0), 'Clean');
    assert.strictEqual(scoreLabel(46), 'Moderate');
  });

  it('masks personal values', () => {
    assert.strictEqual(maskValue('ABCDE1234F'), 'AB••••••4F');
    assert.ok(!maskValue('someone@example.com').includes('someone'));
  });

  it('finds author, script and attachments in a PDF, then cleans them', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.setAuthor('Jane Reviewer');
    await pdf.attach(new Uint8Array([1, 2, 3]), 'secret.txt', { mimeType: 'text/plain' });
    const js = pdf.context.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of('app.alert(1)') });
    pdf.catalog.set(PDFName.of('OpenAction'), js);
    const file = new File([await pdf.save() as BlobPart], 'leaky.pdf', { type: 'application/pdf' });

    const before = await xrayFile(file);
    const ids = before.findings.map((x) => x.id);
    assert.ok(ids.includes('pdf-author'), ids.join());
    assert.ok(ids.includes('pdf-js'), ids.join());
    assert.ok(ids.includes('pdf-attachments'), ids.join());
    assert.ok(before.score >= 60);

    const after = await xrayFile(await cleanFile(file, before));
    const left = after.findings.map((x) => x.id);
    for (const gone of ['pdf-author', 'pdf-js', 'pdf-attachments', 'pdf-openaction']) assert.ok(!left.includes(gone), left.join());
    assert.ok(after.score < before.score);
  });

  it('finds people and tracked changes in a DOCX and scrubs the properties', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('docProps/core.xml', '<cp:coreProperties><dc:creator>Asha Rao</dc:creator><cp:lastModifiedBy>Vik</cp:lastModifiedBy></cp:coreProperties>');
    zip.file('docProps/app.xml', '<Properties><Company>Acme Pvt Ltd</Company></Properties>');
    zip.file('word/document.xml', '<w:document><w:body><w:del w:id="1"><w:r><w:delText>old</w:delText></w:r></w:del></w:body></w:document>');
    const file = new File([await zip.generateAsync({ type: 'uint8array' }) as BlobPart], 'memo.docx');

    const before = await xrayFile(file);
    assert.strictEqual(before.kind, 'office');
    const ids = before.findings.map((x) => x.id);
    assert.deepStrictEqual(ids.slice().sort(), ['office-author', 'office-org', 'office-tracked'].sort());
    assert.strictEqual(before.findings[0].id, 'office-tracked'); // high first

    const after = await xrayFile(await cleanFile(file, before));
    assert.deepStrictEqual(after.findings.map((x) => x.id), ['office-tracked']);
  });
});
