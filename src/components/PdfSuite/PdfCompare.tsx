import React, { useMemo, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import type { DiffOp } from '../../engine/pdf/pdfIntel';
import { escapeXml } from '../../engine/document/markup';
import { Choice, Drop, FileChip, JobStatus, Panel, RunButton, ToolHeader } from './kit';
import { baseName, bytesOf, step, useJob } from './jobKit';

interface VisualPage {
  page: number;
  ratio: number;
  /** Changed pixels. Both files are rendered by the same engine, so identical pages give 0. */
  changed: number;
  a: string | null;
  b: string | null;
  diff: string | null;
}

interface CompareResult {
  ops: DiffOp[];
  inserted: number;
  deleted: number;
  pagesA: number;
  pagesB: number;
  visual: VisualPage[];
}

const RENDER_WIDTH = 700;
/** A few pixels of difference already mean a real change (e.g. one digit). */
const isChanged = (v: VisualPage) => v.changed > 6;

function reportHtml(nameA: string, nameB: string, r: CompareResult): string {
  const body = r.ops
    .map((o) => (o.op === 'equal' ? escapeXml(o.text) : o.op === 'insert' ? `<ins>${escapeXml(o.text)}</ins>` : `<del>${escapeXml(o.text)}</del>`))
    .join('');
  const pages = r.visual.filter(isChanged).map((p) => `<li>Page ${p.page}: ${p.ratio >= 1 ? 'only in one file' : `${Math.max(0.01, p.ratio * 100).toFixed(2)}% of the page changed`}</li>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Comparison</title><style>
body{font:14px/1.6 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#18181b}
ins{background:#dcfce7;color:#14532d;text-decoration:none}del{background:#fee2e2;color:#7f1d1d}
pre{white-space:pre-wrap;font:inherit}</style></head><body>
<h1>Comparison</h1><p><b>Original:</b> ${escapeXml(nameA)} (${r.pagesA} pages)<br><b>Revised:</b> ${escapeXml(nameB)} (${r.pagesB} pages)</p>
<p>${r.inserted} words added, ${r.deleted} words removed.</p>${pages ? `<h2>Visual changes</h2><ul>${pages}</ul>` : ''}
<h2>Text changes</h2><pre>${body}</pre><p><small>Made with ZeroEgress on this device.</small></p></body></html>`;
}

export const PdfCompare: React.FC = () => {
  const [a, setA] = useState<File | null>(null);
  const [b, setB] = useState<File | null>(null);
  const [view, setView] = useState<'text' | 'visual'>('text');
  const [result, setResult] = useState<CompareResult | null>(null);
  const [page, setPage] = useState(1);
  const job = useJob();

  const run = () => {
    if (!a || !b) return;
    setResult(null);
    void job.run(
      { tool: 'Compare PDF', steps: [step('pdf.compare', 'Text and visual comparison', { renderWidth: RENDER_WIDTH })], inputs: [a, b].map((f) => ({ name: f.name, data: f })) },
      async (report) => {
        const [{ extractPdfText, pagesToPlainText }, intel, { openPdf, renderLoadedPage }, { diffImages }] = await Promise.all([
          import('../../engine/pdf/pdfText'),
          import('../../engine/pdf/pdfIntel'),
          import('../../engine/pdf/pdfjs'),
          import('../../engine/image/pixelDiff'),
        ]);
        report(0.05, 'Reading the text of both files…');
        const [bytesA, bytesB] = await Promise.all([bytesOf(a), bytesOf(b)]);
        const [textA, textB] = await Promise.all([extractPdfText(bytesA), extractPdfText(bytesB)]);
        report(0.2, 'Comparing words…');
        const ops = intel.diffTokens(intel.tokenize(pagesToPlainText(textA)), intel.tokenize(pagesToPlainText(textB)));
        const stats = intel.diffStats(ops);

        const [docA, docB] = await Promise.all([openPdf(bytesA), openPdf(bytesB)]);
        const pages = Math.max(docA.numPages, docB.numPages);
        const visual: VisualPage[] = [];
        const render = async (doc: typeof docA, n: number) => {
          if (n > doc.numPages) return null;
          const p = await doc.getPage(n);
          const canvas = await renderLoadedPage(p, RENDER_WIDTH / p.getViewport({ scale: 1 }).width);
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          const img = { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
          const url = canvas.toDataURL('image/jpeg', 0.8);
          canvas.width = canvas.height = 0;
          return { img, url };
        };
        for (let n = 1; n <= pages; n++) {
          report(0.25 + (n / pages) * 0.7, `Comparing page ${n} of ${pages}…`);
          const [ra, rb] = await Promise.all([render(docA, n), render(docB, n)]);
          if (!ra || !rb) {
            visual.push({ page: n, ratio: 1, changed: Infinity, a: ra?.url ?? null, b: rb?.url ?? null, diff: null });
            continue;
          }
          const d = diffImages(ra.img, rb.img);
          const c = document.createElement('canvas');
          c.width = d.image.width;
          c.height = d.image.height;
          c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(d.image.data), d.image.width, d.image.height), 0, 0);
          visual.push({ page: n, ratio: d.ratio, changed: d.changed, a: ra.url, b: rb.url, diff: c.toDataURL('image/png') });
          c.width = c.height = 0;
        }
        const res: CompareResult = { ops, inserted: stats.inserted, deleted: stats.deleted, pagesA: docA.numPages, pagesB: docB.numPages, visual };
        setResult(res);
        setPage(visual.find((v) => isChanged(v))?.page ?? 1);
        return [{ name: `compare-${baseName(a.name)}-vs-${baseName(b.name)}.html`, blob: new Blob([reportHtml(a.name, b.name, res)], { type: 'text/html' }) }];
      }
    );
  };

  const current = result?.visual.find((v) => v.page === page);
  const textView = useMemo(
    () =>
      result?.ops.map((o, i) =>
        o.op === 'equal' ? (
          <span key={i}>{o.text.length > 1200 ? `${o.text.slice(0, 500)} … ${o.text.slice(-500)}` : o.text}</span>
        ) : o.op === 'insert' ? (
          <ins key={i} className="bg-emerald-900/50 text-emerald-200 no-underline rounded-sm">
            {o.text}
          </ins>
        ) : (
          <del key={i} className="bg-red-900/40 text-red-200 rounded-sm">
            {o.text}
          </del>
        )
      ),
    [result]
  );

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<GitCompareArrows className="w-5 h-5 text-fuchsia-400" />}
        title="Compare PDF"
        description="See exactly what changed between two versions: added and removed words side by side, and a page-by-page visual diff that also catches changes in images, tables and layout."
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(
          [
            ['Original', a, setA],
            ['Revised', b, setB],
          ] as const
        ).map(([label, f, set]) => (
          <div key={label} className="space-y-1.5">
            <p className="text-[11px] font-medium text-zinc-400">{label}</p>
            {f ? (
              <FileChip
                file={f}
                onRemove={() => {
                  set(null);
                  setResult(null);
                }}
              />
            ) : (
              <Drop
                onFiles={(files) => {
                  set(files[0] ?? null);
                  setResult(null);
                  job.reset();
                }}
                title={`Drop the ${label.toLowerCase()} PDF`}
              />
            )}
          </div>
        ))}
      </div>
      <RunButton onClick={run} disabled={!a || !b} busy={job.busy} icon={<GitCompareArrows className="w-4 h-4" />}>
        Compare
      </RunButton>

      {result && (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-zinc-300">
              <span className="text-emerald-300">+{result.inserted} words</span> · <span className="text-red-300">−{result.deleted} words</span> ·{' '}
              {result.visual.filter((v) => isChanged(v)).length} of {result.visual.length} pages look different
            </p>
            <div className="w-56">
              <Choice
                value={view}
                onChange={setView}
                options={[
                  { value: 'text' as const, label: 'Text' },
                  { value: 'visual' as const, label: 'Visual' },
                ]}
              />
            </div>
          </div>
          {view === 'text' ? (
            <div className="max-h-[32rem] overflow-auto p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-400 whitespace-pre-wrap leading-relaxed">
              {result.inserted + result.deleted === 0 ? 'The text is identical.' : textView}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {result.visual.map((v) => (
                  <button
                    key={v.page}
                    type="button"
                    onClick={() => setPage(v.page)}
                    className={`text-[11px] font-mono px-2 py-1 rounded border cursor-pointer ${
                      v.page === page ? 'border-emerald-500 text-emerald-300' : isChanged(v) ? 'border-red-800 text-red-300' : 'border-zinc-800 text-zinc-500'
                    }`}
                    title={`${(v.ratio * 100).toFixed(2)}% changed`}
                  >
                    {v.page}
                  </button>
                ))}
              </div>
              {current && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(
                    [
                      ['Original', current.a],
                      ['Revised', current.b],
                      ['Differences', current.diff],
                    ] as const
                  ).map(([label, url]) => (
                    <figure key={label} className="space-y-1">
                      <figcaption className="text-[11px] text-zinc-400">{label}</figcaption>
                      {url ? <img src={url} alt={`${label}, page ${current.page}`} className="w-full rounded border border-zinc-800 bg-white" /> : <p className="text-xs text-zinc-500">No page {current.page}</p>}
                    </figure>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-zinc-500">Green = added, red = removed.</p>
            </div>
          )}
        </Panel>
      )}
      <JobStatus job={job} />
    </div>
  );
};

export default PdfCompare;
