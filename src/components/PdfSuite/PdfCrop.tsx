import React, { useEffect, useState } from 'react';
import { Crop, Wand2 } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { CropMargins } from '../../engine/pdf/pdfPageOps';
import { parsePageRange } from '../../utils/fileUtils';
import { Choice, Drop, Field, FileChip, JobStatus, Panel, RunButton, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';
import { openPreviewDoc, renderPreviews, type PagePreview } from './pageImages';

const ZERO: CropMargins = { top: 0, right: 0, bottom: 0, left: 0 };
const PT_PER_MM = 72 / 25.4;

/** Finds the content box of a rendered page: the smallest box holding every non-white pixel. */
async function contentMargins(doc: PDFDocumentProxy, pageNo: number, padPt: number): Promise<CropMargins | null> {
  const { renderLoadedPage } = await import('../../engine/pdf/pdfjs');
  const page = await doc.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const scale = 400 / Math.max(base.width, base.height);
  const canvas = await renderLoadedPage(page, scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  canvas.width = canvas.height = 0;
  if (maxX < 0) return null;
  const toPt = (px: number) => px / scale;
  const m = {
    left: Math.max(0, toPt(minX) - padPt),
    top: Math.max(0, toPt(minY) - padPt),
    right: Math.max(0, base.width - toPt(maxX + 1) - padPt),
    bottom: Math.max(0, base.height - toPt(maxY + 1) - padPt),
  };
  return m.left + m.right + m.top + m.bottom < 2 ? null : m;
}

export const PdfCrop: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [preview, setPreview] = useState<PagePreview | null>(null);
  const [mode, setMode] = useState<'manual' | 'auto'>('auto');
  const [unit, setUnit] = useState<'mm' | 'pt'>('mm');
  const [margins, setMargins] = useState<CropMargins>(ZERO);
  const [pad, setPad] = useState(12);
  const [pages, setPages] = useState('');
  const job = useJob();
  const failJob = job.fail;

  useEffect(() => {
    if (!file) return;
    let alive = true;
    void (async () => {
      const d = await openPreviewDoc(await bytesOf(file));
      if (!alive) return;
      setDoc(d);
      const [p] = await renderPreviews(d, 360, { pages: [1] });
      if (alive) setPreview(p);
    })().catch(() => failJob('This PDF could not be opened. If it is password-protected, unlock it first.'));
    return () => {
      alive = false;
    };
  }, [file, failJob]);

  const autoPreview = async () => {
    if (!doc) return;
    const m = await contentMargins(doc, 1, pad);
    setMargins(m ?? ZERO);
  };

  useEffect(() => {
    if (mode === 'auto' && doc) void autoPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, doc, pad]);

  const factor = unit === 'mm' ? PT_PER_MM : 1;
  const setSide = (side: keyof CropMargins, value: number) => setMargins((m) => ({ ...m, [side]: Math.max(0, value * factor) }));

  const run = () => {
    if (!file || !doc) return;
    void job.run(
      {
        tool: 'Crop PDF',
        steps: [step('pdf.crop', mode === 'auto' ? 'Trim white margins' : 'Crop margins', mode === 'auto' ? { padding: pad, pages: pages || 'all' } : { ...margins, pages: pages || 'all' })],
        inputs: [{ name: file.name, data: file }],
      },
      async (report) => {
        const { cropPdf } = await import('../../engine/pdf/pdfPageOps');
        const targets = pages.trim() ? parsePageRange(pages, doc.numPages) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
        let out: Uint8Array;
        if (mode === 'auto') {
          const found = new Map<number, CropMargins | null>();
          for (let i = 0; i < targets.length; i++) {
            report((i / targets.length) * 0.85, `Finding the content on page ${targets[i]}…`);
            found.set(targets[i], await contentMargins(doc, targets[i], pad));
          }
          out = await cropPdf(await bytesOf(file), (n) => found.get(n) ?? null, targets);
        } else {
          report(0.4, 'Cropping…');
          out = await cropPdf(await bytesOf(file), margins, targets);
        }
        return [{ name: `${baseName(file.name)}-cropped.pdf`, blob: toBlob(out) }];
      }
    );
  };

  const s = preview?.scale ?? 1;

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Crop className="w-5 h-5 text-lime-400" />}
        title="Crop PDF"
        description="Trim white margins automatically page by page, or cut the same margins from every page. The crop is applied the way you see the page, even on rotated pages."
      />
      {!file ? (
        <Drop onFiles={(f) => setFile(f[0] ?? null)} title="Drop a PDF to crop" />
      ) : (
        <div className="space-y-4">
          <FileChip
            file={file}
            detail={doc ? `${doc.numPages} pages` : undefined}
            onRemove={() => {
              setFile(null);
              setDoc(null);
              setPreview(null);
              job.reset();
            }}
          />
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4">
            <div className="space-y-4">
              <Panel title="How to crop">
                <Choice
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'auto' as const, label: 'Trim white margins' },
                    { value: 'manual' as const, label: 'Set margins' },
                  ]}
                />
                {mode === 'auto' ? (
                  <Field label={`Keep this much space around the content: ${pad} pt`} hint="Each page is measured on its own, so pages with different layouts are all trimmed tightly.">
                    <input type="range" min={0} max={48} value={pad} onChange={(e) => setPad(Number(e.target.value))} className="w-full accent-emerald-500" />
                  </Field>
                ) : (
                  <>
                    <Choice
                      value={unit}
                      onChange={setUnit}
                      options={[
                        { value: 'mm' as const, label: 'Millimetres' },
                        { value: 'pt' as const, label: 'Points' },
                      ]}
                    />
                    <div className="grid grid-cols-2 gap-3">
                      {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                        <Field key={side} label={side[0].toUpperCase() + side.slice(1)}>
                          <input
                            type="number"
                            min={0}
                            step={unit === 'mm' ? 1 : 2}
                            value={Math.round((margins[side] / factor) * 10) / 10}
                            onChange={(e) => setSide(side, Number(e.target.value) || 0)}
                            className={inputClass}
                          />
                        </Field>
                      ))}
                    </div>
                  </>
                )}
                <Field label="Pages" hint="Empty = all pages">
                  <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="e.g. 2-10" className={inputClass} />
                </Field>
              </Panel>
              <RunButton onClick={run} busy={job.busy} disabled={!doc} icon={mode === 'auto' ? <Wand2 className="w-4 h-4" /> : <Crop className="w-4 h-4" />}>
                {mode === 'auto' ? 'Trim margins' : 'Crop PDF'}
              </RunButton>
              <JobStatus job={job} />
            </div>
            <Panel title="Page 1 preview">
              {preview ? (
                <div className="relative mx-auto" style={{ width: preview.widthPt * s, height: preview.heightPt * s }}>
                  <img src={preview.url} alt="First page" className="w-full h-full" />
                  <div
                    className="absolute border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(9,9,11,0.6)] pointer-events-none"
                    style={{
                      left: margins.left * s,
                      top: margins.top * s,
                      right: margins.right * s,
                      bottom: margins.bottom * s,
                    }}
                  />
                </div>
              ) : (
                <p className="text-xs text-zinc-500">Rendering…</p>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfCrop;
