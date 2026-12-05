import React, { Suspense, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Combine,
  Contrast,
  Crop,
  Eraser,
  FileCheck2,
  FileCog,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType2,
  FormInput,
  GitCompareArrows,
  Globe,
  Hash,
  Images,
  LayoutGrid,
  Lock,
  Minimize2,
  PenLine,
  Presentation,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  Search,
  Sparkles,
  SquarePen,
  Stamp,
  Trash2,
  Unlock,
  Workflow,
  Wrench,
} from 'lucide-react';
import { webLimitsApply, type DesktopOnlyTool } from '../../engine/webLimits';
import { DesktopGate, DesktopOnlyBadge } from '../WebLimits';

type Lazy = React.LazyExoticComponent<React.ComponentType<Record<string, unknown>>>;
const named = (loader: () => Promise<Record<string, unknown>>, name: string): Lazy =>
  React.lazy(() => loader().then((m) => ({ default: m[name] as React.ComponentType<Record<string, unknown>> })));

const C = {
  PdfTools: named(() => import('../PdfTools/PdfTools'), 'PdfTools'),
  PdfCompressor: named(() => import('../PdfTools/PdfCompressor'), 'PdfCompressor'),
  PdfRotate: named(() => import('../PdfTools/PdfRotate'), 'PdfRotate'),
  PdfSecurity: named(() => import('../PdfTools/PdfSecurity'), 'PdfSecurity'),
  PdfWatermark: named(() => import('../PdfTools/PdfWatermark'), 'PdfWatermark'),
  PdfOcr: named(() => import('../PdfTools/PdfOcr'), 'PdfOcr'),
  PdfRedact: named(() => import('../PdfTools/PdfRedact'), 'PdfRedact'),
  PdfaArchival: named(() => import('../PdfTools/PdfaArchival'), 'PdfaArchival'),
  PdfOrganize: named(() => import('./PdfOrganize'), 'PdfOrganize'),
  PdfPageNumbers: named(() => import('./PdfPageNumbers'), 'PdfPageNumbers'),
  PdfCrop: named(() => import('./PdfCrop'), 'PdfCrop'),
  PdfMetadataTool: named(() => import('./PdfMetadataTool'), 'PdfMetadataTool'),
  PdfRepairTool: named(() => import('./PdfRepairTool'), 'PdfRepairTool'),
  PdfForms: named(() => import('./PdfForms'), 'PdfForms'),
  ImagesToPdf: named(() => import('./ImagesToPdf'), 'ImagesToPdf'),
  PdfConvert: named(() => import('./PdfConvert'), 'PdfConvert'),
  PdfSummarize: named(() => import('./PdfSummarize'), 'PdfSummarize'),
  PdfCompare: named(() => import('./PdfCompare'), 'PdfCompare'),
  PdfEditor: named(() => import('./PdfEditor'), 'PdfEditor'),
  StepTool: named(() => import('./StepTool'), 'StepTool'),
  Workflows: named(() => import('../Workflows/Workflows'), 'Workflows'),
  ReceiptVerifier: named(() => import('../Workflows/ReceiptVerifier'), 'ReceiptVerifier'),
};

type Group = 'Organize' | 'Optimize' | 'Convert to PDF' | 'Convert from PDF' | 'Edit & sign' | 'Security' | 'Intelligence & automation';

interface ToolEntry {
  id: string;
  title: string;
  description: string;
  group: Group;
  icon: React.ReactNode;
  keywords?: string;
  tag?: 'new' | 'only here';
  /** Shown in the browser but run only in the desktop app. */
  desktop?: DesktopOnlyTool;
  render: () => React.ReactNode;
}

const OFFICE_TO_PDF = '.docx,.odt,.rtf,.pptx,.xlsx,.xls,.ods,.csv,.tsv,.html,.htm,.md,.txt,.epub,.mobi,.fb2,.json';

const PDF_TOOLS: ToolEntry[] = [
  // Organize
  { id: 'merge', group: 'Organize', title: 'Merge PDF', description: 'Combine PDFs in the order you want.', icon: <Combine className="w-5 h-5 text-red-400" />, keywords: 'join combine', render: () => <C.PdfTools initialTab="merge" filterModes={['merge']} /> },
  { id: 'split', group: 'Organize', title: 'Split PDF', description: 'Split by ranges or into single pages.', icon: <Scissors className="w-5 h-5 text-red-400" />, keywords: 'separate', render: () => <C.PdfTools initialTab="split" filterModes={['split']} /> },
  { id: 'organize', group: 'Organize', title: 'Organize PDF', description: 'Reorder, rotate, delete and add pages visually.', icon: <LayoutGrid className="w-5 h-5 text-red-400" />, keywords: 'sort reorder thumbnails', render: () => <C.PdfOrganize intent="organize" /> },
  { id: 'remove-pages', group: 'Organize', title: 'Remove pages', description: 'Delete the pages you do not need.', icon: <Trash2 className="w-5 h-5 text-red-400" />, keywords: 'delete', render: () => <C.PdfOrganize intent="remove" /> },
  { id: 'extract-pages', group: 'Organize', title: 'Extract pages', description: 'Save selected pages as a new PDF.', icon: <FileText className="w-5 h-5 text-red-400" />, render: () => <C.PdfOrganize intent="extract" /> },
  { id: 'rotate', group: 'Organize', title: 'Rotate PDF', description: 'Turn all, odd, even or chosen pages.', icon: <RotateCw className="w-5 h-5 text-red-400" />, render: () => <C.PdfRotate /> },
  { id: 'crop', group: 'Organize', title: 'Crop PDF', description: 'Trim white margins automatically or by hand.', icon: <Crop className="w-5 h-5 text-red-400" />, keywords: 'trim margins', render: () => <C.PdfCrop /> },
  { id: 'page-numbers', group: 'Organize', title: 'Page numbers', description: 'Number pages with your own format.', icon: <Hash className="w-5 h-5 text-red-400" />, keywords: 'bates numbering', render: () => <C.PdfPageNumbers /> },

  // Optimize
  { id: 'compress', group: 'Optimize', title: 'Compress PDF', description: 'Make files smaller, keep them readable.', icon: <Minimize2 className="w-5 h-5 text-emerald-400" />, keywords: 'reduce size shrink', render: () => <C.PdfCompressor /> },
  { id: 'repair', desktop: 'repair', group: 'Optimize', title: 'Repair PDF', description: 'Recover damaged or truncated files.', icon: <Wrench className="w-5 h-5 text-emerald-400" />, keywords: 'fix corrupt broken', render: () => <C.PdfRepairTool /> },
  { id: 'ocr', desktop: 'ocr', group: 'Optimize', title: 'OCR PDF', description: 'Make scans searchable and selectable.', icon: <ScanText className="w-5 h-5 text-emerald-400" />, keywords: 'text recognition scan searchable', render: () => <C.PdfOcr /> },
  { id: 'grayscale', desktop: 'grayscale', group: 'Optimize', title: 'Grayscale PDF', description: 'Convert colour pages to black and white.', icon: <Contrast className="w-5 h-5 text-emerald-400" />, keywords: 'black white print', render: () => <C.StepTool stepId="pdf.grayscale" icon={<Contrast className="w-5 h-5 text-emerald-400" />} /> },

  // Convert to PDF
  { id: 'jpg-to-pdf', group: 'Convert to PDF', title: 'JPG to PDF', description: 'Images of any format into one PDF.', icon: <Images className="w-5 h-5 text-amber-400" />, keywords: 'png heic image photo', render: () => <C.ImagesToPdf /> },
  { id: 'scan-to-pdf', desktop: 'scan', group: 'Convert to PDF', title: 'Scan to PDF', description: 'Camera scans, cleaned up and searchable.', icon: <ScanLine className="w-5 h-5 text-amber-400" />, keywords: 'camera phone document', render: () => <C.ImagesToPdf scan /> },
  { id: 'word-to-pdf', group: 'Convert to PDF', title: 'Word to PDF', description: 'DOCX, ODT and RTF to PDF.', icon: <FileType2 className="w-5 h-5 text-amber-400" />, keywords: 'docx doc odt rtf', render: () => <C.PdfConvert direction="to-pdf" title="Word to PDF" description="Convert DOCX, ODT and RTF documents to PDF, with headings, lists, tables and images." accept=".docx,.odt,.rtf" /> },
  { id: 'ppt-to-pdf', group: 'Convert to PDF', title: 'PowerPoint to PDF', description: 'Slides to a PDF, one page per slide.', icon: <Presentation className="w-5 h-5 text-amber-400" />, keywords: 'pptx slides', render: () => <C.PdfConvert direction="to-pdf" title="PowerPoint to PDF" description="Turn PPTX slides into a PDF with one page per slide." accept=".pptx" /> },
  { id: 'excel-to-pdf', group: 'Convert to PDF', title: 'Excel to PDF', description: 'Spreadsheets as readable tables.', icon: <FileSpreadsheet className="w-5 h-5 text-amber-400" />, keywords: 'xlsx csv ods sheet', render: () => <C.PdfConvert direction="to-pdf" title="Excel to PDF" description="Turn XLSX, ODS and CSV sheets into PDF tables." accept=".xlsx,.xls,.ods,.csv,.tsv" /> },
  { id: 'html-to-pdf', group: 'Convert to PDF', title: 'HTML & Markdown to PDF', description: 'Web pages, Markdown, text and e-books.', icon: <Globe className="w-5 h-5 text-amber-400" />, keywords: 'web page md txt epub', render: () => <C.PdfConvert direction="to-pdf" title="HTML, Markdown & e-books to PDF" description="Convert saved web pages, Markdown, text and e-books (EPUB, MOBI, FB2) to PDF." accept={OFFICE_TO_PDF} /> },

  // Convert from PDF
  { id: 'pdf-to-word', group: 'Convert from PDF', title: 'PDF to Word', description: 'Editable DOCX from your PDF.', icon: <FileType2 className="w-5 h-5 text-blue-400" />, keywords: 'docx', render: () => <C.PdfConvert direction="from-pdf" target="docx" title="PDF to Word" description="Turn a PDF into an editable Word document." /> },
  { id: 'pdf-to-ppt', desktop: 'pdf-to-ppt', group: 'Convert from PDF', title: 'PDF to PowerPoint', description: 'Slides with the page text as notes.', icon: <Presentation className="w-5 h-5 text-blue-400" />, keywords: 'pptx slides', render: () => <C.PdfConvert direction="from-pdf" target="pptx" title="PDF to PowerPoint" description="One slide per page; each page's text goes into the speaker notes so it stays searchable." /> },
  { id: 'pdf-to-excel', group: 'Convert from PDF', title: 'PDF to Excel', description: 'Tables back into rows and columns.', icon: <FileSpreadsheet className="w-5 h-5 text-blue-400" />, keywords: 'xlsx table extract', render: () => <C.PdfConvert direction="from-pdf" target="xlsx" title="PDF to Excel" description="Rebuild tables from a PDF into an Excel workbook; numbers stay numbers." /> },
  { id: 'pdf-to-jpg', group: 'Convert from PDF', title: 'PDF to JPG', description: 'Every page as an image.', icon: <FileImage className="w-5 h-5 text-blue-400" />, keywords: 'png image webp', render: () => <C.PdfConvert direction="from-pdf" target="jpg" title="PDF to images" description="Save each page as a JPG, PNG or WebP image." /> },
  { id: 'pdf-to-epub', desktop: 'pdf-to-epub', group: 'Convert from PDF', title: 'PDF to EPUB & text', description: 'Reflowable e-book, HTML, Markdown or text.', icon: <BookOpen className="w-5 h-5 text-blue-400" />, keywords: 'ebook html markdown txt', render: () => <C.PdfConvert direction="from-pdf" target="epub" title="PDF to EPUB, HTML & text" description="Make a reflowable e-book, or extract the text as HTML, Markdown or plain text." /> },
  { id: 'pdf-to-pdfa', desktop: 'pdfa', group: 'Convert from PDF', title: 'PDF to PDF/A', description: 'Archival PDF with an honest preflight.', icon: <Archive className="w-5 h-5 text-blue-400" />, keywords: 'archive iso 19005 long term', render: () => <C.PdfaArchival /> },

  // Edit & sign
  { id: 'edit', group: 'Edit & sign', title: 'Edit PDF', description: 'Text, images, shapes, white-out, drawing.', icon: <SquarePen className="w-5 h-5 text-pink-400" />, keywords: 'annotate add text highlight', render: () => <C.PdfEditor initialTool="text" /> },
  { id: 'sign', group: 'Edit & sign', title: 'Sign PDF', description: 'Draw or type your signature and place it.', icon: <PenLine className="w-5 h-5 text-pink-400" />, keywords: 'signature esign', render: () => <C.PdfEditor initialTool="signature" /> },
  { id: 'watermark', group: 'Edit & sign', title: 'Watermark', description: 'Stamp text or a logo on pages.', icon: <Stamp className="w-5 h-5 text-pink-400" />, keywords: 'stamp', render: () => <C.PdfWatermark /> },
  { id: 'forms', group: 'Edit & sign', title: 'Fill forms', description: 'Fill in and flatten PDF forms.', icon: <FormInput className="w-5 h-5 text-pink-400" />, keywords: 'acroform flatten', render: () => <C.PdfForms /> },
  { id: 'metadata', group: 'Edit & sign', title: 'Metadata', description: 'Edit or wipe document properties.', icon: <FileCog className="w-5 h-5 text-pink-400" />, keywords: 'properties author title xmp', render: () => <C.PdfMetadataTool /> },

  // Security
  { id: 'protect', group: 'Security', title: 'Protect PDF', description: 'Encrypt with a password (AES-256).', icon: <Lock className="w-5 h-5 text-sky-400" />, keywords: 'password encrypt', render: () => <C.PdfSecurity /> },
  { id: 'unlock', group: 'Security', title: 'Unlock PDF', description: 'Remove a password you know.', icon: <Unlock className="w-5 h-5 text-sky-400" />, keywords: 'decrypt remove password', render: () => <C.PdfSecurity /> },
  { id: 'redact', desktop: 'redact', group: 'Security', title: 'Redact PDF', description: 'Remove words and personal data — verified.', icon: <Eraser className="w-5 h-5 text-sky-400" />, keywords: 'black out censor pii gdpr', tag: 'only here', render: () => <C.PdfRedact /> },

  // Intelligence & automation
  { id: 'compare', desktop: 'compare', group: 'Intelligence & automation', title: 'Compare PDF', description: 'Word and visual differences between versions.', icon: <GitCompareArrows className="w-5 h-5 text-violet-400" />, keywords: 'diff changes versions', render: () => <C.PdfCompare /> },
  { id: 'summarize', desktop: 'summarize', group: 'Intelligence & automation', title: 'Summarize', description: 'Key points and keywords, offline.', icon: <Sparkles className="w-5 h-5 text-violet-400" />, keywords: 'summary tldr ai', tag: 'only here', render: () => <C.PdfSummarize /> },
  { id: 'workflows', desktop: 'workflows', group: 'Intelligence & automation', title: 'Workflows', description: 'Chain tools and run them on a batch.', icon: <Workflow className="w-5 h-5 text-violet-400" />, keywords: 'automation batch recipe pipeline', tag: 'only here', render: () => <C.Workflows /> },
  { id: 'verify-receipt', desktop: 'receipts', group: 'Intelligence & automation', title: 'Verify a receipt', description: 'Prove a file is exactly what a job produced.', icon: <FileCheck2 className="w-5 h-5 text-violet-400" />, keywords: 'hash audit proof sha256', tag: 'only here', render: () => <C.ReceiptVerifier /> },
];

const GROUP_ORDER: Group[] = ['Organize', 'Optimize', 'Convert to PDF', 'Convert from PDF', 'Edit & sign', 'Security', 'Intelligence & automation'];

const Loading: React.FC = () => (
  <div className="py-20 flex flex-col items-center justify-center space-y-3">
    <div className="w-8 h-8 rounded-full border-2 border-zinc-700 border-t-zinc-200 animate-spin" />
    <p className="text-xs font-mono text-zinc-400">Loading tool…</p>
  </div>
);

/** PDF Studio: every PDF tool in one searchable grid. */
export const PdfToolGrid: React.FC<{ initialTool?: string }> = ({ initialTool }) => {
  const [active, setActive] = useState<string | null>(initialTool ?? null);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PDF_TOOLS;
    return PDF_TOOLS.filter((t) => `${t.title} ${t.description} ${t.keywords ?? ''} ${t.group}`.toLowerCase().includes(q));
  }, [query]);

  const tool = PDF_TOOLS.find((t) => t.id === active);
  if (tool) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setActive(null)}
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 px-2 py-1 -ml-2 rounded-md hover:bg-zinc-900 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All PDF tools
        </button>
        {tool.desktop ? (
          <DesktopGate tool={tool.desktop}>
            <Suspense fallback={<Loading />}>{tool.render()}</Suspense>
          </DesktopGate>
        ) : (
          <Suspense fallback={<Loading />}>{tool.render()}</Suspense>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-100">PDF Studio</h2>
          <p className="text-xs text-zinc-400 mt-1">
            {PDF_TOOLS.length} tools. Everything runs on this device — no uploads, no account.{webLimitsApply() ? ` Tools marked Desktop app run in the free desktop app.` : ''}
          </p>
        </div>
        <label className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools (e.g. sign, excel, ocr)"
            className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
            aria-label="Search PDF tools"
          />
        </label>
      </div>

      {GROUP_ORDER.map((group) => {
        const items = filtered.filter((t) => t.group === group);
        if (!items.length) return null;
        return (
          <section key={group} className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{group}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActive(t.id)}
                  className="group text-left p-4 rounded-xl border border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 transition-colors cursor-pointer flex gap-3"
                >
                  <span className="w-10 h-10 shrink-0 rounded-lg bg-zinc-950 border border-zinc-800 group-hover:border-zinc-700 flex items-center justify-center">{t.icon}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                      {t.title}
                      {t.tag && (
                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-950/60 border border-violet-800/60 text-violet-300">{t.tag}</span>
                      )}
                      {t.desktop && <DesktopOnlyBadge tool={t.desktop} />}
                    </span>
                    <span className="block text-xs text-zinc-400 mt-0.5 leading-snug">{t.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!filtered.length && <p className="text-sm text-zinc-500 text-center py-10">No tool matches “{query}”.</p>}
    </div>
  );
};

export default PdfToolGrid;
