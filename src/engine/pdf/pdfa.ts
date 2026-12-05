import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString } from 'pdf-lib';

/**
 * PDF/A (ISO 19005) conversion with an honest preflight.
 *
 * The converter adds what an archival file needs (sRGB OutputIntent, XMP metadata that
 * matches the Info dictionary, a file ID), removes what the standard forbids (JavaScript,
 * attachments, encryption is refused), then checks the result. Problems it cannot fix in
 * place, such as fonts that are not embedded, are reported; the strict mode re-draws pages
 * as images, which always conforms.
 */

export type PdfaPart = 1 | 2 | 3;

export interface PdfaIssue {
  code: 'encrypted' | 'font-not-embedded' | 'transparency' | 'javascript' | 'attachment' | 'no-output-intent' | 'no-xmp';
  message: string;
}

export interface PdfaResult {
  bytes: Uint8Array;
  part: PdfaPart;
  fixed: string[];
  remaining: PdfaIssue[];
  rasterized: boolean;
}

/* ------------------------------------------------------------------ sRGB ICC profile */

/** Builds a compact ICC v2 display profile with sRGB primaries (D50) and a 2.2 tone curve. */
export function buildSrgbIccProfile(): Uint8Array {
  const s15 = (v: number) => Math.round(v * 65536);
  const xyz = (x: number, y: number, z: number) => {
    const b = new Uint8Array(20);
    const v = new DataView(b.buffer);
    b.set([0x58, 0x59, 0x5a, 0x20]); // 'XYZ '
    v.setInt32(8, s15(x));
    v.setInt32(12, s15(y));
    v.setInt32(16, s15(z));
    return b;
  };
  const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));
  const desc = (() => {
    const text = ascii('sRGB IEC61966-2.1 (ZeroEgress)');
    const b = new Uint8Array(12 + text.length + 1 + 4 + 4 + 2 + 1 + 67);
    const v = new DataView(b.buffer);
    b.set(ascii('desc'));
    v.setUint32(8, text.length + 1);
    b.set(text, 12);
    return b;
  })();
  const cprt = new Uint8Array([...ascii('text'), 0, 0, 0, 0, ...ascii('No copyright, use freely'), 0]);
  const curv = new Uint8Array([...ascii('curv'), 0, 0, 0, 0, 0, 0, 0, 1, 0x02, 0x33]); // gamma 2.2 (u8Fixed8)
  const tags: [string, Uint8Array][] = [
    ['desc', desc],
    ['cprt', cprt],
    ['wtpt', xyz(0.9642, 1.0, 0.8249)],
    ['rXYZ', xyz(0.4361, 0.2225, 0.0139)],
    ['gXYZ', xyz(0.3851, 0.7169, 0.0971)],
    ['bXYZ', xyz(0.1431, 0.0606, 0.7141)],
    ['rTRC', curv],
    ['gTRC', curv],
    ['bTRC', curv],
  ];
  const tableSize = 4 + tags.length * 12;
  const pad4 = (n: number) => (n + 3) & ~3;
  // Identical data (the three curves) is stored once and shared.
  const blobs: Uint8Array[] = [];
  const offsets = new Map<Uint8Array, number>();
  let offset = 128 + tableSize;
  for (const [, data] of tags) {
    if (offsets.has(data)) continue;
    offsets.set(data, offset);
    blobs.push(data);
    offset = pad4(offset + data.length);
  }
  const total = offset;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, total);
  v.setUint32(8, 0x02100000); // version 2.1
  out.set(ascii('mntrRGB XYZ '), 12);
  v.setUint16(24, 2024);
  v.setUint16(26, 1);
  v.setUint16(28, 1);
  out.set(ascii('acsp'), 36);
  v.setInt32(68, s15(0.9642));
  v.setInt32(72, s15(1.0));
  v.setInt32(76, s15(0.8249));
  v.setUint32(128, tags.length);
  tags.forEach(([sig, data], i) => {
    out.set(ascii(sig), 132 + i * 12);
    v.setUint32(136 + i * 12, offsets.get(data) ?? 0);
    v.setUint32(140 + i * 12, data.length);
  });
  for (const data of blobs) out.set(data, offsets.get(data) ?? 0);
  return out;
}

/* ------------------------------------------------------------------ preflight */

function dictOf(doc: PDFDocument, value: unknown): PDFDict | undefined {
  const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
  if (resolved instanceof PDFDict) return resolved;
  if (resolved instanceof PDFStream) return resolved.dict;
  return undefined;
}

function nameOf(value: unknown): string | undefined {
  return value instanceof PDFName ? value.decodeText() : undefined;
}

/** Checks a document against the PDF/A rules that matter most in practice. */
export function preflightDocument(doc: PDFDocument, part: PdfaPart): PdfaIssue[] {
  const issues: PdfaIssue[] = [];
  if (doc.isEncrypted) issues.push({ code: 'encrypted', message: 'The file is encrypted; PDF/A forbids encryption. Unlock it first.' });

  const fonts = new Set<string>();
  let transparency = false;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined;
    if (!dict) continue;
    const type = nameOf(dict.get(PDFName.of('Type')));
    if (type === 'Font') {
      const subtype = nameOf(dict.get(PDFName.of('Subtype')));
      if (subtype === 'Type3') continue;
      let descriptorHolder = dict;
      if (subtype === 'Type0') {
        const descendants = dict.lookup(PDFName.of('DescendantFonts'));
        const first = descendants instanceof PDFArray ? dictOf(doc, descendants.get(0)) : undefined;
        if (first) descriptorHolder = first;
      }
      const descriptor = dictOf(doc, descriptorHolder.get(PDFName.of('FontDescriptor')));
      const embedded = !!descriptor && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor.has(PDFName.of(k)));
      if (!embedded) fonts.add(nameOf(dict.get(PDFName.of('BaseFont'))) ?? 'unnamed font');
    } else if (type === 'ExtGState' && part === 1) {
      const ca = dict.get(PDFName.of('ca'));
      const CA = dict.get(PDFName.of('CA'));
      const smask = dict.get(PDFName.of('SMask'));
      if ((ca instanceof PDFNumber && ca.asNumber() < 1) || (CA instanceof PDFNumber && CA.asNumber() < 1) || (smask && nameOf(smask) !== 'None')) transparency = true;
    } else if (part === 1 && nameOf(dict.get(PDFName.of('Subtype'))) === 'Image' && dict.has(PDFName.of('SMask'))) {
      transparency = true;
    }
  }
  for (const font of fonts) {
    issues.push({ code: 'font-not-embedded', message: `The font "${font.replace(/^[A-Z]{6}\+/, '')}" is not embedded.` });
  }
  if (transparency) issues.push({ code: 'transparency', message: 'The file uses transparency, which PDF/A-1 does not allow (choose PDF/A-2).' });

  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names?.has(PDFName.of('JavaScript')) || doc.catalog.has(PDFName.of('AA'))) issues.push({ code: 'javascript', message: 'The file contains JavaScript.' });
  if (names?.has(PDFName.of('EmbeddedFiles')) && part < 3) issues.push({ code: 'attachment', message: 'The file has attachments, which this PDF/A part does not allow.' });
  if (!doc.catalog.has(PDFName.of('OutputIntents'))) issues.push({ code: 'no-output-intent', message: 'No colour profile (OutputIntent) is declared.' });
  if (!doc.catalog.has(PDFName.of('Metadata'))) issues.push({ code: 'no-xmp', message: 'No XMP metadata.' });
  return issues;
}

export async function preflightPdfa(bytes: Uint8Array, part: PdfaPart = 2): Promise<PdfaIssue[]> {
  return preflightDocument(await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }), part);
}

/* ------------------------------------------------------------------ conversion */

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function xmpPacket(part: PdfaPart, fields: { title?: string; author?: string; producer: string; created: Date; modified: Date; id: string }): string {
  const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const title = fields.title ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(fields.title)}</rdf:li></rdf:Alt></dc:title>` : '';
  const author = fields.author ? `<dc:creator><rdf:Seq><rdf:li>${xmlEscape(fields.author)}</rdf:li></rdf:Seq></dc:creator>` : '';
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/">
   <pdfaid:part>${part}</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
   <dc:format>application/pdf</dc:format>
   ${title}${author}
   <xmp:CreateDate>${iso(fields.created)}</xmp:CreateDate>
   <xmp:ModifyDate>${iso(fields.modified)}</xmp:ModifyDate>
   <xmp:MetadataDate>${iso(fields.modified)}</xmp:MetadataDate>
   <xmp:CreatorTool>ZeroEgress</xmp:CreatorTool>
   <pdf:Producer>${xmlEscape(fields.producer)}</pdf:Producer>
   <xmpMM:DocumentID>uuid:${fields.id}</xmpMM:DocumentID>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Applies the PDF/A structure to a loaded document; returns what it changed. */
export function applyPdfaStructure(doc: PDFDocument, part: PdfaPart): string[] {
  const fixed: string[] = [];
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names?.has(PDFName.of('JavaScript'))) {
    names.delete(PDFName.of('JavaScript'));
    fixed.push('Removed document JavaScript.');
  }
  if (doc.catalog.has(PDFName.of('AA'))) {
    doc.catalog.delete(PDFName.of('AA'));
    fixed.push('Removed automatic document actions.');
  }
  const open = doc.catalog.lookup(PDFName.of('OpenAction'));
  if (open instanceof PDFDict && nameOf(open.get(PDFName.of('S'))) === 'JavaScript') {
    doc.catalog.delete(PDFName.of('OpenAction'));
    fixed.push('Removed a script that ran on opening.');
  }
  if (part < 3 && names?.has(PDFName.of('EmbeddedFiles'))) {
    names.delete(PDFName.of('EmbeddedFiles'));
    fixed.push('Removed attachments (not allowed in this PDF/A part).');
  }
  for (const page of doc.getPages()) {
    if (page.node.has(PDFName.of('AA'))) {
      page.node.delete(PDFName.of('AA'));
      fixed.push('Removed page actions.');
    }
  }

  const icc = buildSrgbIccProfile();
  const profile = doc.context.register(doc.context.stream(icc, { N: 3, Length: icc.length }));
  const intent = doc.context.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    RegistryName: PDFString.of('http://www.color.org'),
    DestOutputProfile: profile,
  });
  doc.catalog.set(PDFName.of('OutputIntents'), doc.context.obj([intent]));
  fixed.push('Added an sRGB colour profile (OutputIntent).');

  const now = new Date();
  const created = doc.getCreationDate() ?? now;
  doc.setCreationDate(created);
  doc.setModificationDate(now);
  doc.setProducer('ZeroEgress PDF/A');
  doc.setCreator('ZeroEgress');
  const id = randomHex(16);
  const xmp = xmpPacket(part, { title: doc.getTitle(), author: doc.getAuthor(), producer: 'ZeroEgress PDF/A', created, modified: now, id: id.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5') });
  const xmpBytes = new TextEncoder().encode(xmp);
  const metadata = doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'Metadata', Subtype: 'XML', Length: xmpBytes.length }), xmpBytes));
  doc.catalog.set(PDFName.of('Metadata'), metadata);
  doc.context.trailerInfo.ID = doc.context.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  fixed.push(`Wrote PDF/A-${part}b identification and matching XMP metadata.`);
  return fixed;
}

export interface PdfaOptions {
  part?: PdfaPart;
  /** Re-draw every page as an image when the file cannot conform as it is. */
  strict?: boolean;
  /** Page rasteriser used by strict mode (browser: pdfOffice.rasterizePdf). */
  rasterize?: (bytes: Uint8Array) => Promise<Uint8Array>;
}

export async function convertToPdfA(input: Uint8Array, opts: PdfaOptions = {}): Promise<PdfaResult> {
  const part = opts.part ?? 2;
  let doc = await PDFDocument.load(input, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error('This PDF is password-protected. Unlock it first; PDF/A does not allow encryption.');

  let rasterized = false;
  const before = preflightDocument(doc, part).filter((i) => i.code === 'font-not-embedded' || i.code === 'transparency');
  if (before.length && opts.strict) {
    const rasterize = opts.rasterize ?? (async (b: Uint8Array) => (await import('./pdfOffice.ts')).rasterizePdf(b, { dpi: 200, quality: 0.9 }));
    const title = doc.getTitle();
    const author = doc.getAuthor();
    doc = await PDFDocument.load(await rasterize(input), { updateMetadata: false });
    if (title) doc.setTitle(title);
    if (author) doc.setAuthor(author);
    rasterized = true;
  }

  const fixed = applyPdfaStructure(doc, part);
  if (rasterized) fixed.unshift('Re-drew every page as an image so no fonts or transparency remain (text is no longer selectable; run OCR to restore it).');
  // PDF/A-1 does not allow object streams; later parts do, but plain objects suit every reader.
  const bytes = await doc.save({ useObjectStreams: false });
  const remaining = preflightDocument(await PDFDocument.load(bytes, { updateMetadata: false }), part);
  return { bytes, part, fixed, remaining, rasterized };
}
