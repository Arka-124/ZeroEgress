/**
 * File X-Ray: looks inside a file for what it gives away about you — location, devices,
 * names, hidden edits, scripts, personal numbers — and scores how much it leaks.
 * Everything runs locally on the bytes; nothing is sent anywhere.
 */
import type { MetadataTag } from '../types';

export type XraySeverity = 'high' | 'medium' | 'low';
export type XrayKind = 'image' | 'pdf' | 'office' | 'video' | 'other';

export interface XrayFinding {
  id: string;
  severity: XraySeverity;
  title: string;
  /** What was found, already masked where it is personal data. */
  detail: string;
  /** "Clean it" can remove this without touching the visible content. */
  cleanable: boolean;
}

export interface XrayReport {
  kind: XrayKind;
  format: string;
  findings: XrayFinding[];
  score: number;
  cleanable: boolean;
}

export const SEVERITY_WEIGHT: Record<XraySeverity, number> = { high: 30, medium: 12, low: 4 };

export function leakScore(findings: XrayFinding[]): number {
  return Math.min(100, findings.reduce((sum, f) => sum + SEVERITY_WEIGHT[f.severity], 0));
}

export function scoreLabel(score: number): 'Clean' | 'Low' | 'Moderate' | 'High' {
  if (score === 0) return 'Clean';
  if (score < 25) return 'Low';
  if (score < 60) return 'Moderate';
  return 'High';
}

/** Keeps just enough of a value to recognise it: "ab••••yz". */
export function maskValue(value: string): string {
  const v = value.trim();
  if (v.length <= 4) return '•'.repeat(v.length);
  const keep = v.length > 10 ? 3 : 2;
  return `${v.slice(0, keep)}${'•'.repeat(Math.min(8, v.length - keep * 2))}${v.slice(-keep)}`;
}

function report(kind: XrayKind, format: string, findings: XrayFinding[]): XrayReport {
  const order: Record<XraySeverity, number> = { high: 0, medium: 1, low: 2 };
  const sorted = [...findings].sort((a, b) => order[a.severity] - order[b.severity]);
  return { kind, format, findings: sorted, score: leakScore(sorted), cleanable: sorted.some((f) => f.cleanable) };
}

function startsWith(bytes: Uint8Array, sig: number[], at = 0): boolean {
  return sig.every((b, i) => bytes[at + i] === b);
}

function sniff(bytes: Uint8Array, name: string): { kind: XrayKind; format: string } {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (startsWith(bytes, [0xff, 0xd8])) return { kind: 'image', format: 'JPEG' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { kind: 'image', format: 'PNG' };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { kind: 'image', format: 'WebP' };
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return { kind: 'pdf', format: 'PDF' };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && ['docx', 'xlsx', 'pptx', 'docm', 'xlsm', 'pptm'].includes(ext)) {
    return { kind: 'office', format: ext.toUpperCase() };
  }
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) return { kind: 'video', format: ext === 'mov' ? 'MOV' : 'MP4' };
  return { kind: 'other', format: ext ? ext.toUpperCase() : 'Unknown' };
}

/** Latin-1 view of (part of) the bytes, for marker searches. */
function latin1(bytes: Uint8Array, max = 64 * 1024 * 1024): string {
  return new TextDecoder('latin1').decode(bytes.length > max ? bytes.subarray(0, max) : bytes);
}

function countOf(haystack: string, needle: string | RegExp): number {
  if (typeof needle === 'string') {
    let n = 0;
    for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
    return n;
  }
  return haystack.match(needle)?.length ?? 0;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ── Images ─────────────────────────────────────────────────────────────────

function imageFindings(tags: MetadataTag[]): XrayFinding[] {
  const by = (cat: MetadataTag['category']) => tags.filter((t) => t.category === cat);
  const list = (ts: MetadataTag[]) => ts.slice(0, 3).map((t) => `${t.label}: ${t.value}`).join(' · ');
  const out: XrayFinding[] = [];
  const gps = by('gps');
  if (gps.length) out.push({ id: 'img-gps', severity: 'high', title: 'Exact location (GPS)', detail: `The photo records where it was taken. ${list(gps)}`, cleanable: true });
  const camera = by('camera');
  const serial = camera.filter((t) => /serial/i.test(t.key));
  if (serial.length) out.push({ id: 'img-serial', severity: 'medium', title: 'Camera serial number', detail: `Links every photo to one device: ${maskValue(serial[0].value)}`, cleanable: true });
  const gear = camera.filter((t) => !/serial/i.test(t.key));
  if (gear.length) out.push({ id: 'img-camera', severity: 'low', title: 'Camera and lens', detail: list(gear), cleanable: true });
  const people = by('document');
  if (people.length) out.push({ id: 'img-people', severity: 'medium', title: 'Names and rights', detail: list(people), cleanable: true });
  const time = by('timestamp');
  if (time.length) out.push({ id: 'img-time', severity: 'low', title: 'When it was taken', detail: list(time), cleanable: true });
  const sw = by('software');
  if (sw.length) out.push({ id: 'img-software', severity: 'low', title: 'Editing software', detail: list(sw), cleanable: true });
  const other = by('other');
  if (other.length) out.push({ id: 'img-other', severity: 'low', title: 'Other hidden tags', detail: `${plural(other.length, 'extra tag')} (XMP, ICC, comments)`, cleanable: true });
  return out;
}

// ── PDF ────────────────────────────────────────────────────────────────────

const HIGH_PII = new Set(['aadhaar', 'pan', 'credit-card', 'passport', 'ssn', 'iban']);

/** Calls fn on a dict and the direct (non-referenced) dicts nested in it, a few levels deep. */
function visitDicts(obj: unknown, Dict: typeof import('pdf-lib').PDFDict, fn: (d: import('pdf-lib').PDFDict) => void, depth = 0): void {
  if (depth > 4 || !(obj instanceof Dict)) return;
  fn(obj);
  for (const [, v] of obj.entries()) visitDicts(v, Dict, fn, depth + 1);
}

async function pdfFindings(buffer: ArrayBuffer, bytes: Uint8Array, tags: MetadataTag[]): Promise<XrayFinding[]> {
  const out: XrayFinding[] = [];
  const raw = latin1(bytes);

  const docTags = tags.filter((t) => t.category === 'document' || t.category === 'software' || t.category === 'timestamp');
  const author = docTags.filter((t) => t.key === 'Author');
  if (author.length) out.push({ id: 'pdf-author', severity: 'medium', title: 'Author name', detail: author.map((t) => `${t.label}: ${t.value}`).join(' · '), cleanable: true });
  const rest = docTags.filter((t) => !author.includes(t));
  if (rest.length) out.push({ id: 'pdf-info', severity: 'low', title: 'Document properties', detail: rest.slice(0, 3).map((t) => `${t.label}: ${t.value}`).join(' · '), cleanable: true });
  if (raw.includes('<x:xmpmeta') || raw.includes('/Metadata')) {
    out.push({ id: 'pdf-xmp', severity: 'low', title: 'XMP metadata packet', detail: 'A hidden block of properties that often repeats the author and editing history.', cleanable: true });
  }

  const revisions = countOf(raw, '%%EOF') - (raw.slice(0, 2048).includes('/Linearized') ? 1 : 0);
  if (revisions > 1) {
    out.push({ id: 'pdf-revisions', severity: 'medium', title: 'Earlier versions inside', detail: `Saved ${revisions} times on top of itself. Deleted or changed text can often be recovered from older versions.`, cleanable: true });
  }

  let catalogJs = false, openAction = false, embedded = 0, acroForm = false, launch = false;
  try {
    const { PDFDocument, PDFName, PDFDict } = await import('pdf-lib');
    const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
    const cat = pdf.catalog;
    openAction = cat.has(PDFName.of('OpenAction')) || cat.has(PDFName.of('AA'));
    acroForm = cat.has(PDFName.of('AcroForm'));
    const names = cat.lookupMaybe(PDFName.of('Names'), PDFDict);
    if (names) {
      catalogJs = names.has(PDFName.of('JavaScript'));
      const ef = names.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
      if (ef) embedded = Math.max(embedded, 1);
    }
    // Object streams hide markers from the raw scan, so walk the parsed objects too.
    for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
      visitDicts(obj, PDFDict, (d) => {
        const s = d.get(PDFName.of('S'));
        if (s === PDFName.of('JavaScript')) catalogJs = true;
        if (s === PDFName.of('Launch')) launch = true;
        if (d.get(PDFName.of('Type')) === PDFName.of('Filespec')) embedded++;
      });
    }
    visitDicts(cat, PDFDict, (d) => {
      const s = d.get(PDFName.of('S'));
      if (s === PDFName.of('JavaScript')) catalogJs = true;
      if (s === PDFName.of('Launch')) launch = true;
    });
  } catch {
    // Damaged or encrypted: fall back to the raw marker scan below.
  }

  const jsMarkers = countOf(raw, /\/(JavaScript|JS)[\s(<[/]/g);
  if (catalogJs || jsMarkers) out.push({ id: 'pdf-js', severity: 'high', title: 'Embedded JavaScript', detail: 'Code that runs when the PDF is opened. It can phone home or fingerprint the reader.', cleanable: true });
  if (launch || /\/Launch[\s/<]/.test(raw)) out.push({ id: 'pdf-launch', severity: 'high', title: 'Launch action', detail: 'Asks the viewer to start another program or open a file.', cleanable: true });
  if (openAction) out.push({ id: 'pdf-openaction', severity: 'low', title: 'Auto-run on open', detail: 'Something happens automatically when the document opens.', cleanable: true });
  if (embedded || raw.includes('/EmbeddedFiles')) out.push({ id: 'pdf-attachments', severity: 'medium', title: 'Hidden attachments', detail: `${plural(Math.max(1, embedded), 'file')} tucked inside the PDF.`, cleanable: true });
  if (/\/URI\s*\(/.test(raw)) {
    const n = countOf(raw, /\/URI\s*\(/g);
    out.push({ id: 'pdf-links', severity: 'low', title: 'Web links', detail: `${plural(n, 'link')}. Clicking one tells that site you opened this document.`, cleanable: false });
  }
  const comments = countOf(raw, /\/Subtype\s*\/(Text|Popup|FreeText)\b/g);
  if (comments) out.push({ id: 'pdf-comments', severity: 'low', title: 'Comments and notes', detail: `${plural(comments, 'comment')} that may show reviewer names and remarks.`, cleanable: false });
  if (acroForm) out.push({ id: 'pdf-form', severity: 'low', title: 'Form fields', detail: 'Typed-in answers are stored separately from the page and may still be there.', cleanable: false });

  try {
    const { extractPdfText, pagesToPlainText } = await import('../pdf/pdfText.ts');
    const { detectPii, PII_LABELS } = await import('../pdf/pdfIntel.ts');
    const text = pagesToPlainText(await extractPdfText(buffer.slice(0))).slice(0, 400_000);
    const groups = new Map<string, string[]>();
    for (const m of detectPii(text)) groups.set(m.type, [...(groups.get(m.type) ?? []), m.value]);
    for (const [type, values] of groups) {
      const label = PII_LABELS[type as keyof typeof PII_LABELS] ?? type;
      out.push({
        id: `pdf-pii-${type}`,
        severity: HIGH_PII.has(type) ? 'high' : 'medium',
        title: `${label} in the text`,
        detail: `${plural(values.length, 'match')}: ${values.slice(0, 3).map(maskValue).join(', ')}. Use Verified Redaction to remove it.`,
        cleanable: false,
      });
    }
  } catch {
    // Scanned or unreadable text: nothing to report.
  }
  return out;
}

// ── Office (DOCX / XLSX / PPTX) ────────────────────────────────────────────

function xmlField(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]+)</${tag}>`));
  return m?.[1]?.trim() || undefined;
}

const OFFICE_CORE_PEOPLE = ['dc:creator', 'cp:lastModifiedBy'];
const OFFICE_APP_PEOPLE = ['Company', 'Manager'];

async function officeFindings(bytes: Uint8Array): Promise<XrayFinding[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  const out: XrayFinding[] = [];

  const core = await read('docProps/core.xml');
  const people = OFFICE_CORE_PEOPLE.map((t) => xmlField(core, t)).filter(Boolean) as string[];
  if (people.length) out.push({ id: 'office-author', severity: 'medium', title: 'Author names', detail: [...new Set(people)].join(' · '), cleanable: true });
  const app = await read('docProps/app.xml');
  const org = OFFICE_APP_PEOPLE.map((t) => xmlField(app, t)).filter(Boolean) as string[];
  if (org.length) out.push({ id: 'office-org', severity: 'medium', title: 'Company or manager', detail: org.join(' · '), cleanable: true });
  const template = xmlField(app, 'Template');
  const created = xmlField(core, 'dcterms:created');
  const revision = xmlField(core, 'cp:revision');
  const misc = [template && `Template: ${template}`, created && `Created: ${created}`, revision && `Revision ${revision}`].filter(Boolean);
  if (misc.length) out.push({ id: 'office-props', severity: 'low', title: 'Document properties', detail: misc.join(' · '), cleanable: true });
  if (zip.file('docProps/custom.xml')) out.push({ id: 'office-custom', severity: 'low', title: 'Custom properties', detail: 'Extra fields added by templates or company tools.', cleanable: false });

  const commentFiles = zip.file(/(^|\/)comments\d*\.xml$|\/comments\/|commentAuthors\.xml$/);
  if (commentFiles.length) {
    let n = 0;
    for (const f of commentFiles) n += countOf(await f.async('string'), /<(w:comment|comment|p:cm)[\s>]/g);
    out.push({ id: 'office-comments', severity: 'medium', title: 'Comments', detail: `${plural(Math.max(1, n), 'comment')} with reviewer names. Delete them in the app before sharing.`, cleanable: false });
  }

  const doc = await read('word/document.xml');
  const ins = countOf(doc, /<w:ins\s/g), del = countOf(doc, /<w:del\s/g);
  if (ins + del) out.push({ id: 'office-tracked', severity: 'high', title: 'Tracked changes', detail: `${plural(ins, 'insertion')} and ${plural(del, 'deletion')} still stored. Deleted text is readable. Accept or reject all changes before sharing.`, cleanable: false });
  if (/<w:vanish\s*\/>/.test(doc)) out.push({ id: 'office-hidden', severity: 'medium', title: 'Hidden text', detail: 'Text formatted as hidden is still in the file.', cleanable: false });

  const workbook = await read('xl/workbook.xml');
  const hiddenSheets = countOf(workbook, /state="(hidden|veryHidden)"/g);
  if (hiddenSheets) out.push({ id: 'office-sheets', severity: 'medium', title: 'Hidden sheets', detail: `${plural(hiddenSheets, 'sheet')} not visible in the workbook.`, cleanable: false });

  const notes = zip.file(/^ppt\/notesSlides\/.+\.xml$/).length;
  if (notes) out.push({ id: 'office-notes', severity: 'low', title: 'Speaker notes', detail: `${plural(notes, 'slide')} with notes that travel with the deck.`, cleanable: false });

  if (zip.file(/vbaProject\.bin$/).length) out.push({ id: 'office-macros', severity: 'high', title: 'Macros', detail: 'The file contains VBA code.', cleanable: false });
  return out;
}

async function cleanOffice(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const blank = (xml: string, tags: string[]) =>
    tags.reduce((s, t) => s.replace(new RegExp(`(<${t}(?:\\s[^>]*)?>)[^<]*(</${t}>)`, 'g'), '$1$2'), xml);
  const core = await zip.file('docProps/core.xml')?.async('string');
  if (core) zip.file('docProps/core.xml', blank(core, [...OFFICE_CORE_PEOPLE, 'dc:title', 'dc:subject', 'dc:description', 'cp:keywords', 'cp:revision', 'dcterms:created', 'dcterms:modified', 'cp:lastPrinted']));
  const app = await zip.file('docProps/app.xml')?.async('string');
  if (app) zip.file('docProps/app.xml', blank(app, [...OFFICE_APP_PEOPLE, 'Template']));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ── Video ──────────────────────────────────────────────────────────────────

function videoFindings(bytes: Uint8Array): XrayFinding[] {
  // Location atoms usually sit in moov, at either end of the file.
  const span = 8 * 1024 * 1024;
  const head = latin1(bytes.subarray(0, span));
  const tail = bytes.length > span ? latin1(bytes.subarray(bytes.length - span)) : '';
  const scan = head + tail;
  const out: XrayFinding[] = [];
  const xyz = scan.match(/\xa9xyz.{4}([+-]\d+\.\d+[+-]\d+\.\d+)/s);
  if (xyz || scan.includes('com.apple.quicktime.location.ISO6709')) {
    out.push({ id: 'video-gps', severity: 'high', title: 'Recording location (GPS)', detail: xyz ? `Coordinates ${xyz[1]}` : 'The clip stores where it was filmed.', cleanable: false });
  }
  const make = scan.match(/com\.apple\.quicktime\.(make|model)/g);
  if (make) out.push({ id: 'video-device', severity: 'low', title: 'Recording device', detail: 'Phone or camera make and model.', cleanable: false });
  return out;
}

// ── Public API ─────────────────────────────────────────────────────────────

export async function xrayFile(file: File): Promise<XrayReport> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const { kind, format } = sniff(bytes, file.name);
  if (kind === 'image' || kind === 'pdf') {
    const { parseFileMetadata } = await import('../metadata/exifParser.ts');
    const meta = await parseFileMetadata(new Blob([buffer]));
    return report(kind, format, kind === 'image' ? imageFindings(meta.tags) : await pdfFindings(buffer, bytes, meta.tags));
  }
  if (kind === 'office') return report(kind, format, await officeFindings(bytes));
  if (kind === 'video') return report(kind, format, videoFindings(bytes));
  return report(kind, format, []);
}

async function cleanPdf(buffer: ArrayBuffer): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFDict, PDFStream } = await import('pdf-lib');
  const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
  pdf.setTitle(''); pdf.setAuthor(''); pdf.setSubject(''); pdf.setKeywords([]); pdf.setProducer(''); pdf.setCreator('');
  const cat = pdf.catalog;
  for (const key of ['Metadata', 'OpenAction', 'AA']) cat.delete(PDFName.of(key));
  const names = cat.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names) { names.delete(PDFName.of('JavaScript')); names.delete(PDFName.of('EmbeddedFiles')); }
  for (const page of pdf.getPages()) page.node.delete(PDFName.of('AA'));
  // Drop script/launch actions and attached files wherever they live; pdf-lib would
  // otherwise write unreferenced objects back out.
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined;
    if (!dict) continue;
    const s = dict.get(PDFName.of('S'));
    const type = dict.get(PDFName.of('Type'));
    if (s === PDFName.of('JavaScript') || s === PDFName.of('Launch') || type === PDFName.of('Filespec') || type === PDFName.of('EmbeddedFile')) {
      pdf.context.delete(ref);
    }
  }
  // A fresh save writes one clean revision, so older versions are gone too.
  return pdf.save({ useObjectStreams: true });
}

/** Removes everything marked cleanable; returns the clean copy with the same name. */
export async function cleanFile(file: File, rep: XrayReport): Promise<File> {
  const buffer = await file.arrayBuffer();
  let out: Uint8Array;
  if (rep.kind === 'image') {
    const { stripMetadataFromBuffer } = await import('../metadata/binaryStripper.ts');
    out = (await stripMetadataFromBuffer(buffer)).cleanBytes;
  } else if (rep.kind === 'pdf') {
    out = await cleanPdf(buffer);
  } else if (rep.kind === 'office') {
    out = await cleanOffice(new Uint8Array(buffer));
  } else {
    out = new Uint8Array(buffer);
  }
  return new File([out as BlobPart], file.name, { type: file.type, lastModified: Date.now() });
}
