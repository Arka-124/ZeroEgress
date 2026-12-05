import React, { useEffect, useRef, useState } from 'react';
import { CopyPlus, FilePlus2, LayoutGrid, RotateCcw, RotateCw, Scissors, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import type { OrganizedPage } from '../../engine/pdf/pdfPageOps';
import { parsePageRange } from '../../utils/fileUtils';
import { Drop, JobStatus, RunButton, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';
import { openPreviewDoc, renderPreviews } from './pageImages';

interface Tile extends OrganizedPage {
  key: string;
}

export type OrganizeIntent = 'organize' | 'remove' | 'extract';

const INTENT_TEXT: Record<OrganizeIntent, { title: string; description: string }> = {
  organize: {
    title: 'Organize PDF',
    description: 'Drag pages into a new order, rotate or delete them, add blank pages, and combine pages from several PDFs into one.',
  },
  remove: { title: 'Remove pages', description: 'Select the pages you do not want and delete them. Everything else stays exactly as it was.' },
  extract: { title: 'Extract pages', description: 'Select pages (click, or type a range like 1-3, 8) and save only those as a new PDF.' },
};

let keySeq = 0;
const nextKey = () => `t${++keySeq}`;

export const PdfOrganize: React.FC<{ intent?: OrganizeIntent }> = ({ intent = 'organize' }) => {
  const [sources, setSources] = useState<File[]>([]);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [range, setRange] = useState('');
  const [loading, setLoading] = useState(false);
  const dragKey = useRef<string | null>(null);
  const job = useJob();
  const cancel = useRef({ cancelled: false });

  useEffect(() => {
    const signal = cancel.current;
    return () => {
      signal.cancelled = true;
    };
  }, []);

  const addFiles = async (files: File[]) => {
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!pdfs.length) return;
    job.reset();
    setLoading(true);
    try {
      let index = sources.length;
      for (const file of pdfs) {
        const fileIndex = index++;
        const doc = await openPreviewDoc(await bytesOf(file));
        setSources((cur) => [...cur, file]);
        setTiles((cur) => [...cur, ...Array.from({ length: doc.numPages }, (_, i) => ({ key: nextKey(), file: fileIndex, page: i + 1, rotate: 0 as const }))]);
        await renderPreviews(doc, 150, {
          signal: cancel.current,
          onPage: (p) => setThumbs((cur) => ({ ...cur, [`${fileIndex}:${p.page}`]: p.url })),
        });
        await doc.cleanup();
      }
    } catch {
      job.fail('One of the files could not be opened. If it is password-protected, unlock it first.');
    } finally {
      setLoading(false);
    }
  };

  const toggle = (key: string, extend: boolean) => {
    setSelected((cur) => {
      const next = new Set(extend ? cur : []);
      if (cur.has(key) && (extend || cur.size === 1)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const rotate = (keys: string[], by: 90 | 270) =>
    setTiles((cur) => cur.map((t) => (keys.includes(t.key) ? { ...t, rotate: (((t.rotate + by) % 360) as Tile['rotate']) } : t)));
  const remove = (keys: string[]) => {
    setTiles((cur) => cur.filter((t) => !keys.includes(t.key)));
    setSelected(new Set());
  };
  const keepOnly = (keys: string[]) => {
    setTiles((cur) => cur.filter((t) => keys.includes(t.key)));
    setSelected(new Set());
  };
  const insertBlankAfter = (key: string | null) =>
    setTiles((cur) => {
      const at = key ? cur.findIndex((t) => t.key === key) + 1 : cur.length;
      return [...cur.slice(0, at), { key: nextKey(), file: null, page: 0, rotate: 0 }, ...cur.slice(at)];
    });
  const duplicate = (keys: string[]) =>
    setTiles((cur) => cur.flatMap((t) => (keys.includes(t.key) ? [t, { ...t, key: nextKey() }] : [t])));
  const move = (from: string, to: string) =>
    setTiles((cur) => {
      const a = cur.findIndex((t) => t.key === from);
      const b = cur.findIndex((t) => t.key === to);
      if (a < 0 || b < 0 || a === b) return cur;
      const next = [...cur];
      const [item] = next.splice(a, 1);
      next.splice(b, 0, item);
      return next;
    });

  const selectRange = () => {
    const nums = parsePageRange(range, tiles.length);
    setSelected(new Set(nums.map((n) => tiles[n - 1]?.key).filter(Boolean) as string[]));
  };

  const save = (onlySelected: boolean) => {
    const layout = onlySelected ? tiles.filter((t) => selected.has(t.key)) : tiles;
    const name = sources.length === 1 ? baseName(sources[0].name) : 'organized';
    void job.run(
      {
        tool: INTENT_TEXT[intent].title,
        steps: [step('pdf.organize', onlySelected ? 'Extract pages' : 'Organize pages', { pages: layout.length, sources: sources.length })],
        inputs: sources.map((f) => ({ name: f.name, data: f })),
      },
      async (report) => {
        report(0.2, 'Building the new PDF…');
        const { organizePdf } = await import('../../engine/pdf/pdfPageOps');
        const bytes = await organizePdf(
          await Promise.all(sources.map(bytesOf)),
          layout.map(({ file, page, rotate }) => ({ file, page, rotate }))
        );
        return [{ name: `${name}-${onlySelected ? 'extract' : intent === 'remove' ? 'trimmed' : 'organized'}.pdf`, blob: toBlob(bytes) }];
      }
    );
  };

  const sel = [...selected];
  const text = INTENT_TEXT[intent];

  return (
    <div className="space-y-5">
      <ToolHeader icon={<LayoutGrid className="w-5 h-5 text-blue-400" />} title={text.title} description={text.description} />

      {!sources.length ? (
        <Drop onFiles={(f) => void addFiles(f)} multiple title={`Drop PDF${intent === 'organize' ? 's' : ''} to ${intent === 'organize' ? 'organize' : intent === 'remove' ? 'remove pages from' : 'extract pages from'}`} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-xl border border-zinc-800 bg-zinc-900/60 sticky top-2 z-10 backdrop-blur">
            <span className="text-[11px] font-mono text-zinc-400 px-1">
              {tiles.length} page{tiles.length === 1 ? '' : 's'}
              {sel.length > 0 && ` · ${sel.length} selected`}
            </span>
            <Button size="sm" variant="ghost" disabled={!sel.length} onClick={() => rotate(sel, 270)} title="Rotate left">
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
            <Button size="sm" variant="ghost" disabled={!sel.length} onClick={() => rotate(sel, 90)} title="Rotate right">
              <RotateCw className="w-3.5 h-3.5" />
            </Button>
            <Button size="sm" variant="ghost" disabled={!sel.length} onClick={() => duplicate(sel)} title="Duplicate">
              <CopyPlus className="w-3.5 h-3.5" />
            </Button>
            <Button size="sm" variant="ghost" disabled={!sel.length} onClick={() => remove(sel)} title="Delete selected">
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </Button>
            <Button size="sm" variant="ghost" disabled={!sel.length} onClick={() => keepOnly(sel)} title="Keep only the selected pages">
              <Scissors className="w-3.5 h-3.5" />
              Keep only these
            </Button>
            <Button size="sm" variant="ghost" onClick={() => insertBlankAfter(sel.at(-1) ?? null)} title="Insert a blank page">
              <FilePlus2 className="w-3.5 h-3.5" />
              Blank page
            </Button>
            <span className="flex items-center gap-1.5 ml-auto">
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder="e.g. 1-3, 8" className={`${inputClass} w-28 py-1`} aria-label="Page range to select" />
              <Button size="sm" variant="outline" onClick={selectRange} disabled={!range.trim()}>
                Select
              </Button>
              <label className="text-xs text-zinc-300 hover:text-zinc-50 cursor-pointer px-2 py-1.5 rounded-md border border-zinc-800 hover:border-zinc-700">
                + Add PDF
                <input type="file" accept=".pdf,application/pdf" multiple className="hidden" onChange={(e) => void addFiles(Array.from(e.target.files ?? []))} />
              </label>
            </span>
          </div>

          <p className="text-[11px] text-zinc-500">Click to select, Ctrl/Shift-click to select several, drag to reorder.</p>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-3">
            {tiles.map((t, i) => {
              const url = t.file === null ? null : thumbs[`${t.file}:${t.page}`];
              const isSel = selected.has(t.key);
              return (
                <div
                  key={t.key}
                  draggable
                  onDragStart={() => (dragKey.current = t.key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragKey.current) move(dragKey.current, t.key);
                    dragKey.current = null;
                  }}
                  onClick={(e) => toggle(t.key, e.ctrlKey || e.metaKey || e.shiftKey)}
                  className={`group relative rounded-lg border p-1.5 cursor-pointer select-none transition-colors ${
                    isSel ? 'border-emerald-500 bg-emerald-950/30' : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-600'
                  }`}
                >
                  <div className="aspect-[3/4] flex items-center justify-center overflow-hidden rounded bg-zinc-950">
                    {t.file === null ? (
                      <span className="text-[10px] text-zinc-600">blank</span>
                    ) : url ? (
                      <img src={url} alt={`Page ${t.page}`} className="max-w-full max-h-full shadow transition-transform" style={{ transform: `rotate(${t.rotate}deg)` }} draggable={false} />
                    ) : (
                      <span className="w-4 h-4 rounded-full border-2 border-zinc-700 border-t-zinc-300 animate-spin" />
                    )}
                  </div>
                  <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-zinc-500">
                    <span>{i + 1}</span>
                    {sources.length > 1 && t.file !== null && <span title={sources[t.file].name}>F{t.file + 1}·p{t.page}</span>}
                  </div>
                  <div className="absolute top-2 right-2 hidden group-hover:flex gap-1">
                    <button
                      type="button"
                      className="p-1 rounded bg-zinc-900/90 border border-zinc-700 text-zinc-300 hover:text-zinc-50"
                      onClick={(e) => {
                        e.stopPropagation();
                        rotate([t.key], 90);
                      }}
                      aria-label="Rotate page"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded bg-zinc-900/90 border border-zinc-700 text-zinc-300 hover:text-red-300"
                      onClick={(e) => {
                        e.stopPropagation();
                        remove([t.key]);
                      }}
                      aria-label="Delete page"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
            {loading && <div className="aspect-[3/4] rounded-lg border border-dashed border-zinc-800 flex items-center justify-center text-[10px] text-zinc-500">Loading…</div>}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            {intent === 'extract' ? (
              <div className="flex-1">
                <RunButton onClick={() => save(true)} disabled={!sel.length} busy={job.busy} icon={<Scissors className="w-4 h-4" />}>
                  Extract {sel.length || ''} selected page{sel.length === 1 ? '' : 's'}
                </RunButton>
              </div>
            ) : (
              <>
                <div className="flex-1">
                  <RunButton onClick={() => save(false)} disabled={!tiles.length} busy={job.busy} icon={<LayoutGrid className="w-4 h-4" />}>
                    Save PDF ({tiles.length} page{tiles.length === 1 ? '' : 's'})
                  </RunButton>
                </div>
                <Button variant="outline" onClick={() => save(true)} disabled={!sel.length || job.busy}>
                  <Scissors className="w-4 h-4" />
                  Save selected only
                </Button>
              </>
            )}
          </div>
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default PdfOrganize;
