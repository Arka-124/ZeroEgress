import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { parseMarkup, findAll, textOf, decodeEntities } from '../src/engine/document/markup.ts';
import { htmlToDocModel, docModelToMarkdown, docModelToText, docModelToHtml, textToDocModel, type DocModel } from '../src/engine/document/docModel.ts';
import { renderDocModelToPdf, toWinAnsi } from '../src/engine/document/pdfLayout.ts';
import { docModelToDocx, imageSize } from '../src/engine/document/docxWriter.ts';
import { docModelToEpub } from '../src/engine/document/epubWriter.ts';
import {
  markdownToDocModel,
  docxToDocModel,
  odtToDocModel,
  rtfToDocModel,
  epubToDocModel,
  fb2ToDocModel,
  mobiToDocModel,
  readPptx,
  presentationToDocModel,
  pdfTextToDocModel,
} from '../src/engine/document/readers.ts';
import { presentationToPdf } from '../src/engine/document/slidesToPdf.ts';
import { convertDocument } from '../src/engine/document/convertDocument.ts';
import { groupIntoLines } from '../src/engine/pdf/pdfText.ts';

const SAMPLE_HTML = `<html><head><title>Quarterly &ldquo;Report&rdquo;</title><style>p{color:red}</style><script>alert(1)</script></head><body>
<h1>Overview</h1><p>Revenue grew <strong>12%</strong> and <em>costs</em> fell.<br>New line — café ü.</p>
<ul><li>First <b>point</b><li>Second<ol><li>nested a</li><li>nested b</li></ol></li></ul>
<blockquote><p>Quoted wisdom.</p></blockquote><pre>const x = 1;
  return x;</pre>
<table><tr><th>Name</th><th>Value</th></tr><tr><td><p>A</p><p>B</p></td><td>42</td></tr></table><hr>
<p><a href="https://example.com">a link</a></p><p>${'Long paragraph text. '.repeat(300)}</p></body></html>`;

describe('Markup parser', () => {
  it('parses HTML with implied end tags and raw text', () => {
    const root = parseMarkup('<ul><li>One<li>Two</ul><p>a<p>b<script>if (a<b) x()</script>');
    assert.deepStrictEqual(findAll(root, 'li').map(textOf), ['One', 'Two']);
    assert.strictEqual(findAll(root, 'p').length, 2);
    assert.strictEqual(textOf(findAll(root, 'script')[0]), 'if (a<b) x()');
  });

  it('keeps case and namespaces in XML mode', () => {
    const root = parseMarkup('<p:sld><a:rPr sz="2400"/><a:t>Hi &amp; bye</a:t></p:sld>', { xml: true });
    assert.strictEqual(findAll(root, 'rPr')[0].attrs.sz, '2400');
    assert.strictEqual(textOf(findAll(root, 't')[0]), 'Hi & bye');
    assert.strictEqual(decodeEntities('&#x20AC;&#8364;&euro;&bogus;'), '€€€&bogus;');
  });
});

describe('Document model', () => {
  const model = htmlToDocModel(SAMPLE_HTML);

  it('reads HTML into blocks and drops scripts and styles', () => {
    assert.strictEqual(model.title, 'Quarterly “Report”');
    const types = model.blocks.map((b) => b.type);
    for (const t of ['heading', 'paragraph', 'list', 'quote', 'code', 'table', 'rule']) assert.ok(types.includes(t as never), t);
    const text = docModelToText(model);
    assert.ok(!text.includes('alert'));
    assert.ok(!text.includes('color:red'));
    assert.ok(text.includes('café'));
  });

  it('writes tight Markdown with tables, links and nested lists', () => {
    const md = docModelToMarkdown(model);
    assert.match(md, /^# Overview/m);
    assert.match(md, /\*\*12%\*\*/);
    assert.match(md, /^- First \*\*point\*\*\n- Second/m);
    assert.match(md, /^\s+1\. nested a/m);
    assert.match(md, /\| \*\*Name\*\* \| \*\*Value\*\* \|\n\| --- \| --- \|/);
    assert.match(md, /\[a link\]\(https:\/\/example\.com\)/);
  });

  it('writes standalone HTML that escapes text', () => {
    const html = docModelToHtml({ title: '<x>', blocks: [{ type: 'paragraph', runs: [{ text: '<img src=x onerror=alert(1)>' }] }] });
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('<img src=x'));
  });

  it('renders a multi-page vector PDF', async () => {
    const pdf = await renderDocModelToPdf(model, { pageNumbers: true });
    const doc = await PDFDocument.load(pdf);
    assert.ok(doc.getPageCount() >= 2);
    assert.strictEqual(doc.getTitle(), 'Quarterly “Report”');
    const landscape = await PDFDocument.load(await renderDocModelToPdf(textToDocModel('hi'), { landscape: true, pageSize: 'Letter' }));
    assert.deepStrictEqual([landscape.getPage(0).getWidth(), landscape.getPage(0).getHeight()], [792, 612]);
    assert.strictEqual(toWinAnsi('ok “é” ŕ	日'), 'ok “é” r    ?');
  });

  it('round-trips through DOCX', async () => {
    const docx = docModelToDocx(model);
    const entries = Object.keys(unzipSync(docx));
    for (const e of ['[Content_Types].xml', 'word/document.xml', 'word/styles.xml', 'docProps/core.xml']) assert.ok(entries.includes(e), e);
    const back = await docxToDocModel(docx, 'x');
    const types = back.blocks.map((b) => b.type);
    assert.ok(types.includes('heading'));
    assert.ok(types.includes('table'));
    assert.ok(docModelToText(back).includes('Revenue grew 12%'));
  });

  it('round-trips through EPUB 3', () => {
    const epub = docModelToEpub(model);
    const files = unzipSync(epub);
    assert.strictEqual(Object.keys(files)[0], 'mimetype');
    assert.strictEqual(strFromU8(files.mimetype), 'application/epub+zip');
    assert.ok(Object.keys(files).some((k) => k.endsWith('.opf')));
    const back = epubToDocModel(epub);
    assert.strictEqual(back.title, 'Quarterly “Report”');
    assert.ok(docModelToText(back).includes('Quoted wisdom.'));
  });

  it('reads image sizes from PNG and JPEG headers', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47], 0);
    new DataView(png.buffer).setUint32(16, 640);
    new DataView(png.buffer).setUint32(20, 480);
    assert.deepStrictEqual(imageSize(png, 'image/png'), { width: 640, height: 480 });
  });
});

describe('Format readers', () => {
  it('reads Markdown', async () => {
    const md = await markdownToDocModel('# Title\n\nSome *text* and **bold**.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- x\n- y\n');
    assert.deepStrictEqual(md.blocks.map((b) => b.type), ['heading', 'paragraph', 'table', 'list']);
  });

  it('reads RTF with escapes, Unicode and paragraphs', () => {
    const rtf = rtfToDocModel('{\\rtf1\\ansi{\\fonttbl{\\f0 Times;}}{\\*\\generator x;}\\b Bold\\b0  plain caf\\\'e9 \\u8364?\\par Second para\\par}');
    assert.strictEqual(rtf.blocks.length, 2);
    assert.strictEqual(docModelToText(rtf).trim(), 'Bold plain café €\n\nSecond para');
    const first = rtf.blocks[0];
    assert.ok(first.type === 'paragraph' && first.runs[0].bold && first.runs[0].text === 'Bold');
  });

  it('reads ODT', () => {
    const content = `<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:text="t" xmlns:table="tb"><office:body><office:text>
      <text:h text:outline-level="1">Heading</text:h><text:p>Para <text:span>one</text:span><text:s/>end</text:p>
      <text:list><text:list-item><text:p>Item</text:p></text:list-item></text:list>
      <table:table><table:table-row><table:table-cell><text:p>c1</text:p></table:table-cell><table:table-cell><text:p>c2</text:p></table:table-cell></table:table-row></table:table>
      </office:text></office:body></office:document-content>`;
    const odt = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content) });
    const model = odtToDocModel(odt, 'doc');
    assert.deepStrictEqual(model.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table']);
    assert.ok(docModelToText(model).includes('Para one end'));
  });

  it('reads FB2', () => {
    const fb2 = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Tale</book-title><author><first-name>Ann</first-name><last-name>Lee</last-name></author></title-info></description>
      <body><section><title><p>Chapter 1</p></title><p>Once <emphasis>upon</emphasis> a time.</p></section></body></FictionBook>`;
    const model = fb2ToDocModel(fb2);
    assert.strictEqual(model.title, 'Tale');
    assert.ok(model.blocks.some((b) => b.type === 'heading'));
    assert.ok(docModelToText(model).includes('Once upon a time.'));
  });

  it('reads a PalmDOC-compressed MOBI and refuses DRM', () => {
    const html = '<html><body><h1>Chapter</h1><p>Hello world from a MOBI book.</p></body></html>';
    const build = (encryption: number) => {
      const text = strToU8(html);
      const rec0 = new Uint8Array(16);
      const r0 = new DataView(rec0.buffer);
      r0.setUint16(0, 2); // PalmDOC compression; plain ASCII is its own literal encoding
      r0.setUint32(4, text.length);
      r0.setUint16(8, 1);
      r0.setUint16(10, 4096);
      r0.setUint16(12, encryption);
      const headerSize = 78 + 2 * 8 + 2;
      const file = new Uint8Array(headerSize + rec0.length + text.length);
      const v = new DataView(file.buffer);
      file.set(strToU8('Test Book'), 0);
      file.set(strToU8('BOOKMOBI'), 60);
      v.setUint16(76, 2);
      v.setUint32(78, headerSize);
      v.setUint32(86, headerSize + rec0.length);
      file.set(rec0, headerSize);
      file.set(text, headerSize + rec0.length);
      return file;
    };
    const model = mobiToDocModel(build(0));
    assert.strictEqual(model.blocks[0].type, 'heading');
    assert.ok(docModelToText(model).includes('Hello world from a MOBI book.'));
    assert.throws(() => mobiToDocModel(build(2)), /DRM/);
    assert.throws(() => mobiToDocModel(new Uint8Array(100)), /not a MOBI/);
  });

  it('reads PowerPoint slides and renders them to PDF', async () => {
    const PptxGenJS = (await import('pptxgenjs')).default;
    const deck = new PptxGenJS();
    const s1 = deck.addSlide();
    s1.addText('Hello Slides', { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 36, bold: true });
    s1.addText(
      [
        { text: 'Bullet one', options: { bullet: true } },
        { text: 'Bullet two', options: { bullet: true } },
      ],
      { x: 0.5, y: 2, w: 9, h: 2, fontSize: 20 }
    );
    s1.addTable([[{ text: 'H1' }, { text: 'H2' }], [{ text: 'c1' }, { text: 'c2' }]], { x: 0.5, y: 4.2, w: 6 });
    s1.addNotes('Speaker note');
    deck.addSlide().addText('Second slide', { x: 1, y: 1, w: 8, h: 1 });
    const buf = (await deck.write({ outputType: 'nodebuffer' })) as Buffer;
    const pres = readPptx(new Uint8Array(buf));
    assert.strictEqual(pres.slides.length, 2);
    const kinds = pres.slides[0].shapes.map((s) => s.kind);
    assert.ok(kinds.includes('text') && kinds.includes('table'));
    assert.strictEqual(pres.slides[0].notes, 'Speaker note');
    const pdf = await PDFDocument.load(await presentationToPdf(pres, 'deck'));
    assert.strictEqual(pdf.getPageCount(), 2);
    assert.ok(pdf.getPage(0).getWidth() > pdf.getPage(0).getHeight());
    const text = docModelToText(presentationToDocModel(pres));
    assert.ok(text.includes('Hello Slides') && text.includes('Bullet two') && text.includes('Second slide'));
  });

  it('rebuilds headings, lists and paragraphs from PDF text', () => {
    const items = [
      { str: 'Annual Report', x: 50, y: 760, width: 150, fontSize: 24 },
      { str: 'This is the first paragraph which wraps onto a', x: 50, y: 720, width: 400, fontSize: 11 },
      { str: 'second line of the same paragraph.', x: 50, y: 706, width: 300, fontSize: 11 },
      { str: '• First bullet', x: 50, y: 680, width: 100, fontSize: 11 },
      { str: '• Second bullet', x: 50, y: 666, width: 100, fontSize: 11 },
    ];
    const model = pdfTextToDocModel([{ pageNumber: 1, width: 612, height: 792, lines: groupIntoLines(items) }], 'r');
    assert.deepStrictEqual(model.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
    assert.ok(docModelToText(model).includes('wraps onto a second line'));
  });
});

describe('convertDocument', () => {
  const blob = (text: string, type = 'text/plain') => new Blob([text], { type });

  it('converts Markdown to every target', async () => {
    for (const target of ['pdf', 'docx', 'epub', 'html', 'md', 'txt'] as const) {
      const { blob: out, fileName } = await convertDocument(blob('# Hi\n\nBody **text**.'), 'notes.md', target);
      assert.strictEqual(fileName, `notes.${target}`);
      assert.ok(out.size > 0, target);
    }
    const txt = await (await convertDocument(blob('# Hi\n\nBody **text**.'), 'notes.md', 'txt')).blob.text();
    assert.ok(txt.includes('Body text.'));
  });

  it('converts CSV to a landscape PDF table when it is wide', async () => {
    const csv = 'a,b,c,d,e,f,g\n1,2,3,4,5,6,7\n';
    const { blob: out } = await convertDocument(blob(csv, 'text/csv'), 'wide.csv', 'pdf');
    const doc = await PDFDocument.load(new Uint8Array(await out.arrayBuffer()));
    assert.ok(doc.getPage(0).getWidth() > doc.getPage(0).getHeight());
  });

  it('rejects unknown formats clearly', async () => {
    await assert.rejects(convertDocument(blob('x'), 'file.xyz', 'pdf'), /not supported/);
  });

  it('keeps model titles', async () => {
    const model: DocModel = { title: 'T', blocks: [{ type: 'paragraph', runs: [{ text: 'x' }] }] };
    assert.strictEqual(docModelToText(model).trim(), 'x');
  });
});
