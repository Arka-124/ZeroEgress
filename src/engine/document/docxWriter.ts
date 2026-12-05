import { zipSync, strToU8 } from 'fflate';
import { escapeXml } from './markup.ts';
import type { Block, DocModel, ImageBlock, Run } from './docModel.ts';

/** Reads pixel dimensions from PNG/JPEG headers so images keep their aspect ratio. */
export function imageSize(data: Uint8Array, mime: string): { width: number; height: number } {
  if (mime === 'image/png' && data.length >= 24) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  // JPEG: walk segments to the first SOFn marker.
  let i = 2;
  while (i + 9 < data.length) {
    if (data[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = data[i + 1];
    const len = (data[i + 2] << 8) | data[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: (data[i + 5] << 8) | data[i + 6], width: (data[i + 7] << 8) | data[i + 8] };
    }
    i += 2 + len;
  }
  return { width: 600, height: 400 };
}

const EMU_PER_PX = 9525;
const MAX_WIDTH_EMU = 6 * 914400; // 6 inches of text width

function runXml(run: Run): string {
  const props: string[] = [];
  if (run.code) props.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>');
  if (run.bold) props.push('<w:b/>');
  if (run.italic) props.push('<w:i/>');
  if (run.underline || run.link) props.push('<w:u w:val="single"/>');
  if (run.link) props.push('<w:color w:val="1F4FBF"/>');
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  return run.text
    .split('\n')
    .map((part, i) => `${i > 0 ? `<w:r>${rPr}<w:br/></w:r>` : ''}<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`)
    .join('');
}

class DocxBuilder {
  body: string[] = [];
  media: { name: string; data: Uint8Array; mime: string }[] = [];
  private relId = 10;
  rels: string[] = [];

  paragraph(runs: Run[], opts: { style?: string; align?: string; indentTwips?: number; prefix?: string } = {}) {
    const pPr: string[] = [];
    if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`);
    if (opts.indentTwips) pPr.push(`<w:ind w:left="${opts.indentTwips}" w:hanging="300"/>`);
    if (opts.align) pPr.push(`<w:jc w:val="${opts.align === 'center' ? 'center' : opts.align === 'right' ? 'right' : 'left'}"/>`);
    const prefix = opts.prefix ? `<w:r><w:t xml:space="preserve">${escapeXml(opts.prefix)}</w:t></w:r>` : '';
    this.body.push(`<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${prefix}${runs.map(runXml).join('')}</w:p>`);
  }

  image(img: ImageBlock) {
    const id = `rId${this.relId++}`;
    const ext = img.mime === 'image/png' ? 'png' : 'jpeg';
    const name = `image${this.media.length + 1}.${ext}`;
    this.media.push({ name, data: img.data, mime: img.mime });
    this.rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
    const px = imageSize(img.data, img.mime);
    let cx = px.width * EMU_PER_PX;
    let cy = px.height * EMU_PER_PX;
    if (cx > MAX_WIDTH_EMU) {
      cy = Math.round((cy * MAX_WIDTH_EMU) / cx);
      cx = MAX_WIDTH_EMU;
    }
    const n = this.media.length;
    this.body.push(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${escapeXml(img.alt ?? '')}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
        `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    );
  }

  table(rows: Run[][][], header: boolean) {
    const cols = Math.max(...rows.map((r) => r.length));
    const grid = `<w:tblGrid>${'<w:gridCol w:w="2000"/>'.repeat(cols)}</w:tblGrid>`;
    const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="AAAAAA"/>`;
    const tblPr =
      `<w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>`;
    const rowXml = rows
      .map((row, ri) => {
        const cells = Array.from({ length: cols }, (_, c) => {
          const runs = (row[c] ?? []).map((r) => (header && ri === 0 ? { ...r, bold: true } : r));
          const shade = header && ri === 0 ? '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>' : '';
          return `<w:tc>${shade}<w:p>${runs.map(runXml).join('')}</w:p></w:tc>`;
        }).join('');
        return `<w:tr>${cells}</w:tr>`;
      })
      .join('');
    this.body.push(`<w:tbl>${tblPr}${grid}${rowXml}</w:tbl>`, '<w:p/>');
  }

  blocks(blocks: Block[], depth = 0) {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
          this.paragraph(b.runs, { style: `Heading${b.level}` });
          break;
        case 'paragraph':
          this.paragraph(b.runs, { align: b.align, indentTwips: depth ? depth * 360 + 300 : undefined });
          break;
        case 'list':
          b.items.forEach((item, i) => {
            const [first, ...rest] = item;
            const prefix = b.ordered ? `${i + 1}.\t` : '•\t';
            if (first && first.type === 'paragraph') {
              this.paragraph(first.runs, { indentTwips: (depth + 1) * 360 + 300, prefix });
              this.blocks(rest, depth + 1);
            } else {
              this.paragraph([], { indentTwips: (depth + 1) * 360 + 300, prefix });
              this.blocks(item, depth + 1);
            }
          });
          break;
        case 'quote':
          for (const inner of b.blocks) {
            if (inner.type === 'paragraph') this.paragraph(inner.runs, { style: 'Quote' });
            else this.blocks([inner], depth);
          }
          break;
        case 'code':
          for (const line of b.text.split('\n')) this.paragraph([{ text: line, code: true }], { style: 'Code' });
          break;
        case 'table':
          if (b.rows.length) this.table(b.rows, b.header);
          break;
        case 'image':
          this.image(b);
          break;
        case 'rule':
          this.body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr></w:pPr></w:p>');
          break;
        case 'pagebreak':
          this.body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
          break;
      }
    }
  }
}

const STYLES_XML = (() => {
  const heading = (level: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light"/><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    [heading(1, 36), heading(2, 30), heading(3, 26), heading(4, 24), heading(5, 22), heading(6, 22)].join('') +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="52"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="19"/></w:rPr></w:style>` +
    `</w:styles>`
  );
})();

/** Writes a .docx that Word, LibreOffice, Pages and Google Docs open without repair. */
export function docModelToDocx(model: DocModel): Uint8Array {
  const builder = new DocxBuilder();
  if (model.title && model.blocks[0]?.type !== 'heading') builder.paragraph([{ text: model.title }], { style: 'Title' });
  builder.blocks(model.blocks);

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${builder.body.join('')}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
    `</w:body></w:document>`;

  const docRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    builder.rels.join('') +
    `</Relationships>`;

  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${escapeXml(model.title ?? '')}</dc:title><dc:creator>${escapeXml(model.author ?? '')}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'docProps/core.xml': strToU8(core),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(STYLES_XML),
    'word/_rels/document.xml.rels': strToU8(docRels),
  };
  for (const m of builder.media) files[`word/media/${m.name}`] = m.data;
  return zipSync(files, { level: 6 });
}
