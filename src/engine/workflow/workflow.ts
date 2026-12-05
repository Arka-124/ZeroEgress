/**
 * Workflows: chain tools into a recipe (for example "OCR → compress → number pages →
 * protect") and run it over a batch of files, entirely on this device. Recipes are plain
 * JSON, so they can be saved, shared and imported; a receipt records each run.
 */

export interface WorkFile {
  name: string;
  data: Uint8Array;
  type: string;
}

export type ParamValue = string | number | boolean;

export interface StepParam {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'password';
  default: ParamValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  help?: string;
}

export interface StepContext {
  onProgress?: (ratio: number) => void;
}

export interface StepDef {
  id: string;
  label: string;
  description: string;
  /** Which files the step changes; other files pass through untouched. */
  accepts: 'pdf' | 'image' | 'any';
  /** True when the step needs a browser (canvas, workers). */
  browserOnly?: boolean;
  params: StepParam[];
  run(files: WorkFile[], params: Record<string, ParamValue>, ctx: StepContext): Promise<WorkFile[]>;
}

export interface RecipeStep {
  step: string;
  params: Record<string, ParamValue>;
}

export interface Recipe {
  id: string;
  name: string;
  description?: string;
  steps: RecipeStep[];
}

const PDF = 'application/pdf';
const isPdf = (f: WorkFile) => f.type === PDF || /\.pdf$/i.test(f.name);
const isImage = (f: WorkFile) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|tiff?|avif|heic|psd)$/i.test(f.name);
const baseName = (name: string) => name.replace(/\.[^/.]+$/, '');
const withExt = (name: string, ext: string) => `${baseName(name)}.${ext}`;
const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** Applies `fn` to each matching file, keeping the order of the batch. */
async function mapFiles(
  files: WorkFile[],
  match: (f: WorkFile) => boolean,
  fn: (f: WorkFile) => Promise<WorkFile | WorkFile[]>,
  ctx: StepContext
): Promise<WorkFile[]> {
  const out: WorkFile[] = [];
  const targets = files.filter(match).length || 1;
  let done = 0;
  for (const f of files) {
    if (!match(f)) {
      out.push(f);
      continue;
    }
    const r = await fn(f);
    out.push(...(Array.isArray(r) ? r : [r]));
    ctx.onProgress?.(++done / targets);
  }
  return out;
}

function parseRanges(spec: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+|end))?$/i.exec(part);
    if (!m) throw new Error(`"${part}" is not a page range (use e.g. 1-3, 5, 7-end).`);
    const start = Number(m[1]);
    const end = m[2] ? (m[2].toLowerCase() === 'end' ? pageCount : Number(m[2])) : start;
    if (start < 1 || end > pageCount || start > end) throw new Error(`Pages ${part} are outside 1–${pageCount}.`);
    groups.push(Array.from({ length: end - start + 1 }, (_, i) => start + i));
  }
  if (!groups.length) throw new Error('Enter at least one page range.');
  return groups;
}

const POSITIONS = [
  { value: 'bottom-center', label: 'Bottom centre' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'top-center', label: 'Top centre' },
  { value: 'top-right', label: 'Top right' },
  { value: 'top-left', label: 'Top left' },
];

export const STEPS: StepDef[] = [
  {
    id: 'pdf.merge',
    label: 'Merge PDFs',
    description: 'Joins every PDF in the batch into one, in order.',
    accepts: 'pdf',
    params: [{ key: 'name', label: 'Output name', type: 'text', default: 'merged.pdf' }],
    async run(files, params) {
      const pdfs = files.filter(isPdf);
      if (pdfs.length < 2) return files;
      const { organizePdf } = await import('../pdf/pdfPageOps.ts');
      const { PDFDocument } = await import('pdf-lib');
      const layout = [];
      for (let i = 0; i < pdfs.length; i++) {
        const count = (await PDFDocument.load(pdfs[i].data, { ignoreEncryption: true })).getPageCount();
        for (let p = 1; p <= count; p++) layout.push({ file: i, page: p, rotate: 0 as const });
      }
      const merged = await organizePdf(pdfs.map((p) => p.data), layout);
      const name = String(params.name || 'merged.pdf');
      return [{ name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, data: merged, type: PDF }, ...files.filter((f) => !isPdf(f))];
    },
  },
  {
    id: 'pdf.split',
    label: 'Split PDF',
    description: 'Splits each PDF into single pages or into the ranges you list.',
    accepts: 'pdf',
    params: [
      { key: 'mode', label: 'Split into', type: 'select', default: 'pages', options: [{ value: 'pages', label: 'One file per page' }, { value: 'ranges', label: 'Custom ranges' }] },
      { key: 'ranges', label: 'Ranges', type: 'text', default: '1-2, 3-end', help: 'Used with custom ranges, e.g. 1-3, 4, 5-end' },
    ],
    async run(files, params, ctx) {
      const { organizePdf } = await import('../pdf/pdfPageOps.ts');
      const { PDFDocument } = await import('pdf-lib');
      return mapFiles(files, isPdf, async (f) => {
        const count = (await PDFDocument.load(f.data, { ignoreEncryption: true })).getPageCount();
        const groups = params.mode === 'ranges' ? parseRanges(String(params.ranges), count) : Array.from({ length: count }, (_, i) => [i + 1]);
        const out: WorkFile[] = [];
        for (const group of groups) {
          const data = await organizePdf([f.data], group.map((page) => ({ file: 0, page, rotate: 0 as const })));
          const label = group.length === 1 ? `p${group[0]}` : `p${group[0]}-${group[group.length - 1]}`;
          out.push({ name: `${baseName(f.name)}_${label}.pdf`, data, type: PDF });
        }
        return out;
      }, ctx);
    },
  },
  {
    id: 'pdf.rotate',
    label: 'Rotate pages',
    description: 'Turns every page clockwise.',
    accepts: 'pdf',
    params: [{ key: 'angle', label: 'Angle', type: 'select', default: '90', options: [{ value: '90', label: '90°' }, { value: '180', label: '180°' }, { value: '270', label: '270°' }] }],
    async run(files, params, ctx) {
      const { rotatePdfPages } = await import('../pdf/pdfPowerTools.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await blobBytes(await rotatePdfPages(ab(f.data), { angle: Number(params.angle) as 90 | 180 | 270 })) }), ctx);
    },
  },
  {
    id: 'pdf.pageNumbers',
    label: 'Add page numbers',
    description: 'Stamps page numbers; {n} is the number and {total} the page count.',
    accepts: 'pdf',
    params: [
      { key: 'format', label: 'Format', type: 'text', default: '{n} / {total}' },
      { key: 'position', label: 'Position', type: 'select', default: 'bottom-center', options: POSITIONS },
      { key: 'startAt', label: 'First number', type: 'number', default: 1, min: 0, max: 100000 },
      { key: 'fontSize', label: 'Size', type: 'number', default: 10, min: 5, max: 48 },
    ],
    async run(files, params, ctx) {
      const { addPageNumbers } = await import('../pdf/pdfPageOps.ts');
      return mapFiles(files, isPdf, async (f) => ({
        ...f,
        data: await addPageNumbers(f.data, {
          format: String(params.format || '{n}'),
          position: params.position as never,
          startAt: Number(params.startAt) || 1,
          fontSize: Number(params.fontSize) || 10,
          margin: 24,
        }),
      }), ctx);
    },
  },
  {
    id: 'pdf.watermark',
    label: 'Watermark',
    description: 'Adds a diagonal text watermark to every page.',
    accepts: 'pdf',
    params: [
      { key: 'text', label: 'Text', type: 'text', default: 'CONFIDENTIAL' },
      { key: 'opacity', label: 'Opacity %', type: 'number', default: 20, min: 5, max: 100 },
    ],
    async run(files, params, ctx) {
      const { watermarkPdf } = await import('../pdf/pdfPowerTools.ts');
      return mapFiles(files, isPdf, async (f) => ({
        ...f,
        data: await blobBytes(await watermarkPdf(ab(f.data), { type: 'text', text: String(params.text), opacity: Number(params.opacity) / 100, position: 'diagonal', fontSize: 48, colorHex: '#dc2626' })),
      }), ctx);
    },
  },
  {
    id: 'pdf.crop',
    label: 'Trim margins',
    description: 'Crops the same margin (in points; 72 = 1 inch) from every side.',
    accepts: 'pdf',
    params: [{ key: 'margin', label: 'Margin (pt)', type: 'number', default: 18, min: 1, max: 300 }],
    async run(files, params, ctx) {
      const { cropPdf } = await import('../pdf/pdfPageOps.ts');
      const m = Number(params.margin) || 18;
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await cropPdf(f.data, { top: m, right: m, bottom: m, left: m }) }), ctx);
    },
  },
  {
    id: 'pdf.wipeMetadata',
    label: 'Remove metadata',
    description: 'Deletes title, author, software, dates and the XMP packet.',
    accepts: 'pdf',
    params: [],
    async run(files, _params, ctx) {
      const { writePdfMetadata } = await import('../pdf/pdfPageOps.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await writePdfMetadata(f.data, {}, { wipe: true }) }), ctx);
    },
  },
  {
    id: 'pdf.pdfa',
    label: 'Convert to PDF/A',
    description: 'Archival PDF/A with an sRGB profile and matching XMP; strict mode re-draws pages that cannot conform.',
    accepts: 'pdf',
    params: [
      { key: 'part', label: 'Part', type: 'select', default: '2', options: [{ value: '1', label: 'PDF/A-1b' }, { value: '2', label: 'PDF/A-2b' }, { value: '3', label: 'PDF/A-3b' }] },
      { key: 'strict', label: 'Strict (re-draw if needed)', type: 'boolean', default: false },
    ],
    async run(files, params, ctx) {
      const { convertToPdfA } = await import('../pdf/pdfa.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: (await convertToPdfA(f.data, { part: Number(params.part) as 1 | 2 | 3, strict: !!params.strict })).bytes }), ctx);
    },
  },
  {
    id: 'pdf.protect',
    label: 'Protect with password',
    description: 'Encrypts each PDF with AES-256.',
    accepts: 'pdf',
    params: [{ key: 'password', label: 'Password', type: 'password', default: '' }],
    async run(files, params, ctx) {
      if (!params.password) throw new Error('Protect: enter a password.');
      const { encryptPdf } = await import('../pdf/pdfPowerTools.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await blobBytes(await encryptPdf(ab(f.data), { password: String(params.password) })) }), ctx);
    },
  },
  {
    id: 'pdf.unlock',
    label: 'Unlock',
    description: 'Removes the password from PDFs you can open.',
    accepts: 'pdf',
    params: [{ key: 'password', label: 'Password', type: 'password', default: '' }],
    async run(files, params, ctx) {
      const { decryptPdf } = await import('../pdf/pdfPowerTools.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await blobBytes(await decryptPdf(ab(f.data), String(params.password ?? ''))) }), ctx);
    },
  },
  {
    id: 'pdf.compress',
    label: 'Compress',
    description: 'Re-compresses images and removes unused data.',
    accepts: 'pdf',
    browserOnly: true,
    params: [{ key: 'preset', label: 'Level', type: 'select', default: 'balanced', options: [{ value: 'quality', label: 'Light' }, { value: 'balanced', label: 'Recommended' }, { value: 'max', label: 'Strong' }] }],
    async run(files, params, ctx) {
      const { compressPdf } = await import('../pdf/pdfCompressor.ts');
      return mapFiles(files, isPdf, async (f) => {
        const result = await compressPdf(new File([ab(f.data)], f.name, { type: PDF }), { preset: params.preset as never });
        return { ...f, data: await blobBytes(result.blob) };
      }, ctx);
    },
  },
  {
    id: 'pdf.ocr',
    label: 'OCR (make searchable)',
    description: 'Recognises text on scanned pages and adds an invisible, searchable layer.',
    accepts: 'pdf',
    browserOnly: true,
    params: [{ key: 'language', label: 'Language', type: 'select', default: 'eng', options: [{ value: 'eng', label: 'English' }, { value: 'deu', label: 'German' }, { value: 'fra', label: 'French' }, { value: 'spa', label: 'Spanish' }] }],
    async run(files, params, ctx) {
      const { ocrPdfDocument } = await import('../pdf/pdfOcr.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: (await ocrPdfDocument(f.data, { languages: [params.language as never] })).pdf }), ctx);
    },
  },
  {
    id: 'pdf.redact',
    label: 'Redact & verify',
    description: 'Burns out words and personal data, then checks nothing is left.',
    accepts: 'pdf',
    browserOnly: true,
    params: [
      { key: 'terms', label: 'Words (comma-separated)', type: 'text', default: '' },
      { key: 'pii', label: 'Also personal data', type: 'boolean', default: true },
    ],
    async run(files, params, ctx) {
      const { redactPdf } = await import('../pdf/pdfRedact.ts');
      const terms = String(params.terms ?? '').split(',').map((t) => t.trim()).filter(Boolean);
      const pii = params.pii ? (['email', 'phone', 'credit-card', 'iban', 'aadhaar', 'pan', 'ssn', 'passport', 'date-of-birth'] as const) : undefined;
      return mapFiles(files, isPdf, async (f) => {
        const { bytes, report } = await redactPdf(f.data, { terms, pii: pii ? [...pii] : undefined });
        if (!report.verified) throw new Error(`Redaction of ${f.name} could not be verified.`);
        return { ...f, data: bytes };
      }, ctx);
    },
  },
  {
    id: 'pdf.grayscale',
    label: 'Grayscale',
    description: 'Converts pages to black and white (pages are re-drawn as images).',
    accepts: 'pdf',
    browserOnly: true,
    params: [],
    async run(files, _params, ctx) {
      const { rasterizePdf } = await import('../pdf/pdfOffice.ts');
      return mapFiles(files, isPdf, async (f) => ({ ...f, data: await rasterizePdf(f.data, { grayscale: true, dpi: 150 }) }), ctx);
    },
  },
  {
    id: 'convert',
    label: 'Convert format',
    description: 'Converts each file with the universal converter (e.g. docx → pdf, png → webp).',
    accepts: 'any',
    browserOnly: true,
    params: [{ key: 'target', label: 'Target format', type: 'text', default: 'pdf', help: 'An extension such as pdf, docx, png, webp, mp3, epub' }],
    async run(files, params, ctx) {
      const { executeUniversalConversion } = await import('../converterRouter.ts');
      const target = String(params.target || 'pdf').replace(/^\./, '').toLowerCase();
      return mapFiles(files, () => true, async (f) => {
        const out = await executeUniversalConversion(new File([ab(f.data)], f.name, { type: f.type }), target);
        return { name: out.fileName, data: await blobBytes(out.blob), type: out.blob.type || 'application/octet-stream' };
      }, ctx);
    },
  },
  {
    id: 'image.resize',
    label: 'Resize images',
    description: 'Fits images inside the given box, keeping their proportions.',
    accepts: 'image',
    browserOnly: true,
    params: [
      { key: 'width', label: 'Max width', type: 'number', default: 1920, min: 1, max: 16384 },
      { key: 'height', label: 'Max height', type: 'number', default: 1920, min: 1, max: 16384 },
      { key: 'format', label: 'Save as', type: 'select', default: 'jpg', options: [{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }] },
    ],
    async run(files, params, ctx) {
      const { decodeImageFile, resizeRgba, encodeImages } = await import('../image/imageConvert.ts');
      return mapFiles(files, isImage, async (f) => {
        const [img] = await decodeImageFile(new Blob([ab(f.data)]), f.name);
        const scale = Math.min(1, Number(params.width) / img.width, Number(params.height) / img.height);
        const resized = scale < 1 ? resizeRgba(img, { width: Math.round(img.width * scale), height: Math.round(img.height * scale), fit: 'stretch' }) : img;
        const target = params.format as 'jpg' | 'png' | 'webp';
        const blob = await encodeImages([resized], target, { quality: 0.85 });
        return { name: withExt(f.name, target), data: await blobBytes(blob), type: blob.type };
      }, ctx);
    },
  },
  {
    id: 'rename',
    label: 'Rename',
    description: 'Renames files with a pattern: {name} original name, {n} position, {date} today.',
    accepts: 'any',
    params: [{ key: 'pattern', label: 'Pattern', type: 'text', default: '{name}-{n}' }],
    async run(files, params) {
      const date = new Date().toISOString().slice(0, 10);
      const width = String(files.length).length;
      return files.map((f, i) => {
        const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')) : '';
        const stem = String(params.pattern || '{name}')
          .replace(/\{name\}/g, baseName(f.name))
          .replace(/\{n\}/g, String(i + 1).padStart(width, '0'))
          .replace(/\{date\}/g, date)
          .replace(/[\\/:*?"<>|]+/g, '_');
        return { ...f, name: `${stem}${ext}` };
      });
    },
  },
  {
    id: 'archive',
    label: 'Pack into archive',
    description: 'Packs every file into one ZIP or 7z, optionally AES-256 encrypted.',
    accepts: 'any',
    params: [
      { key: 'format', label: 'Format', type: 'select', default: 'zip', options: [{ value: 'zip', label: 'ZIP' }, { value: '7z', label: '7z' }] },
      { key: 'name', label: 'Archive name', type: 'text', default: 'bundle' },
      { key: 'password', label: 'Password (optional)', type: 'password', default: '' },
    ],
    async run(files, params) {
      const { sevenZipCreate } = await import('../archives/sevenZip.ts');
      const format = params.format === '7z' ? '7z' : 'zip';
      const data = await sevenZipCreate(files.map((f) => ({ path: f.name, data: f.data })), format, { level: 6, password: String(params.password || '') || undefined });
      return [{ name: `${String(params.name || 'bundle').replace(/\.(zip|7z)$/i, '')}.${format}`, data, type: format === 'zip' ? 'application/zip' : 'application/x-7z-compressed' }];
    },
  },
];

export const STEP_INDEX = new Map(STEPS.map((s) => [s.id, s]));

/** Checks a recipe (for example one imported from a file) and fills in missing settings. */
export function validateRecipe(input: unknown): Recipe {
  const r = input as Partial<Recipe>;
  if (!r || typeof r !== 'object' || !Array.isArray(r.steps)) throw new Error('A recipe needs a list of steps.');
  if (!r.steps.length) throw new Error('A recipe needs at least one step.');
  if (r.steps.length > 30) throw new Error('A recipe can have at most 30 steps.');
  const steps = r.steps.map((s, i) => {
    const def = STEP_INDEX.get((s as RecipeStep)?.step);
    if (!def) throw new Error(`Step ${i + 1} ("${(s as RecipeStep)?.step}") is not a known tool.`);
    const params: Record<string, ParamValue> = {};
    for (const p of def.params) {
      const raw = (s as RecipeStep).params?.[p.key];
      let value: ParamValue = raw === undefined ? p.default : raw;
      if (p.type === 'number') {
        value = Number(value);
        if (!Number.isFinite(value)) throw new Error(`${def.label}: ${p.label} must be a number.`);
        if (p.min !== undefined) value = Math.max(p.min, value);
        if (p.max !== undefined) value = Math.min(p.max, value);
      } else if (p.type === 'boolean') {
        value = value === true || value === 'true';
      } else {
        value = String(value);
        if (p.type === 'select' && p.options && !p.options.some((o) => o.value === value)) {
          throw new Error(`${def.label}: "${value}" is not a valid ${p.label.toLowerCase()}.`);
        }
      }
      params[p.key] = value;
    }
    return { step: def.id, params };
  });
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : 'Untitled workflow';
  return { id: typeof r.id === 'string' && r.id ? r.id : `recipe-${Date.now().toString(36)}`, name, description: typeof r.description === 'string' ? r.description.slice(0, 300) : undefined, steps };
}

/** Recipes are shared without passwords. */
export function exportRecipe(recipe: Recipe): string {
  const steps = recipe.steps.map((s) => {
    const def = STEP_INDEX.get(s.step);
    const params = { ...s.params };
    for (const p of def?.params ?? []) if (p.type === 'password') params[p.key] = '';
    return { step: s.step, params };
  });
  return JSON.stringify({ format: 'zeroegress-recipe/1', name: recipe.name, description: recipe.description, steps }, null, 2);
}

export function importRecipe(json: string): Recipe {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This file is not a valid recipe (it is not JSON).');
  }
  const recipe = validateRecipe(data);
  return { ...recipe, id: `recipe-${Date.now().toString(36)}` };
}

export interface RunLogEntry {
  step: string;
  label: string;
  settings: Record<string, ParamValue>;
  filesIn: number;
  filesOut: number;
  ms: number;
}

/** Keeps names unique within a batch ("a.pdf", "a-2.pdf") so later steps and archives never overwrite a file. */
export function uniqueFileNames(files: WorkFile[]): WorkFile[] {
  const seen = new Map<string, number>();
  return files.map((f) => {
    const key = f.name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return f;
    const dot = f.name.lastIndexOf('.');
    const name = dot > 0 ? `${f.name.slice(0, dot)}-${n}${f.name.slice(dot)}` : `${f.name}-${n}`;
    seen.set(name.toLowerCase(), 1);
    return { ...f, name };
  });
}

export async function runRecipe(
  recipe: Recipe,
  inputs: WorkFile[],
  opts: { onProgress?: (ratio: number, label: string) => void; signal?: AbortSignal } = {}
): Promise<{ outputs: WorkFile[]; log: RunLogEntry[] }> {
  const checked = validateRecipe(recipe);
  let files = uniqueFileNames(inputs);
  const log: RunLogEntry[] = [];
  for (let i = 0; i < checked.steps.length; i++) {
    if (opts.signal?.aborted) throw new Error('The workflow was cancelled.');
    const { step, params } = checked.steps[i];
    const def = STEP_INDEX.get(step)!;
    if (def.browserOnly && typeof document === 'undefined') throw new Error(`${def.label} needs the app (browser or desktop).`);
    const started = Date.now();
    const before = files.length;
    opts.onProgress?.(i / checked.steps.length, def.label);
    files = uniqueFileNames(await def.run(files, params, { onProgress: (r) => opts.onProgress?.((i + r) / checked.steps.length, def.label) }));
    if (!files.length) throw new Error(`${def.label} produced no files.`);
    log.push({ step, label: def.label, settings: params, filesIn: before, filesOut: files.length, ms: Date.now() - started });
  }
  opts.onProgress?.(1, 'Done');
  return { outputs: files, log };
}

export const BUILT_IN_RECIPES: Recipe[] = [
  {
    id: 'builtin-share-safely',
    name: 'Share safely',
    description: 'Redact personal data, strip metadata, then protect with a password.',
    steps: [
      { step: 'pdf.redact', params: { terms: '', pii: true } },
      { step: 'pdf.wipeMetadata', params: {} },
      { step: 'pdf.protect', params: { password: '' } },
    ],
  },
  {
    id: 'builtin-scan-cleanup',
    name: 'Scan clean-up',
    description: 'Make scans searchable, compress them and number the pages.',
    steps: [
      { step: 'pdf.ocr', params: { language: 'eng' } },
      { step: 'pdf.compress', params: { preset: 'balanced' } },
      { step: 'pdf.pageNumbers', params: { format: '{n} / {total}', position: 'bottom-center', startAt: 1, fontSize: 10 } },
    ],
  },
  {
    id: 'builtin-court-bundle',
    name: 'Court / archive bundle',
    description: 'Merge, number every page, convert to PDF/A-2b.',
    steps: [
      { step: 'pdf.merge', params: { name: 'bundle.pdf' } },
      { step: 'pdf.pageNumbers', params: { format: 'Page {n} of {total}', position: 'bottom-right', startAt: 1, fontSize: 9 } },
      { step: 'pdf.pdfa', params: { part: '2', strict: false } },
    ],
  },
  {
    id: 'builtin-photos-web',
    name: 'Photos for the web',
    description: 'Resize to 1920 px, save as WebP, rename and zip.',
    steps: [
      { step: 'image.resize', params: { width: 1920, height: 1920, format: 'webp' } },
      { step: 'rename', params: { pattern: 'photo-{n}' } },
      { step: 'archive', params: { format: 'zip', name: 'photos', password: '' } },
    ],
  },
];

const STORAGE_KEY = 'zeroegress-recipes';

export function loadSavedRecipes(): Recipe[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown[];
    return list.flatMap((r) => {
      try {
        return [validateRecipe(r)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function saveRecipes(recipes: Recipe[]): void {
  // Passwords are never written to storage.
  const safe = recipes.map((r) => JSON.parse(exportRecipe(r)) as Recipe).map((r, i) => ({ ...r, id: recipes[i].id }));
  globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(safe));
}
