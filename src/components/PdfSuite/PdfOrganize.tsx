import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CopyPlus, FilePlus2, LayoutGrid, RotateCcw, RotateCw, Scissors, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import type { OrganizedPage } from '../../engine/pdf/pdfPageOps';
import { parsePageRange } from '../../utils/fileUtils';
import { Drop, JobStatus, RunButton, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';
import { openPreviewDoc, renderPreviews } from './pageImages';
import { useHistory } from '../../utils/useHistory';
import { UndoTimeline } from '../ui/UndoTimeline';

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
  const tileHistory = useHistory<Tile[]>(() => [], 'Opened');
  const tiles = tileHistory.value;
  /** Every change to the page list goes through here, so it lands on the undo timeline. */
  const setTiles = (change: (cur: Tile[]) => Tile[], label: string) => tileHistory.set(change, label);
  const [cursor, setCursor] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const rects = useRef(new Map<string, DOMRect>());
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
        const added: Tile[] = Array.from({ length: doc.numPages }, (_, i) => ({ key: nextKey(), file: fileIndex, page: i + 1, rotate: 0 as const }));
        // The first PDF is the starting point of the timeline; later ones are steps on it.
        if (fileIndex === 0) tileHistory.reset(added, `Opened ${file.name}`);
        else setTiles((cur) => [...cur, ...added], `Add ${file.name}`);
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

  const pages = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
  const rotate = (keys: string[], by: 90 | 270) =>
    setTiles((cur) => cur.map((t) => (keys.includes(t.key) ? { ...t, rotate: (((t.rotate + by) % 360) as Tile['rotate']) } : t)), `Rotate ${pages(keys.length)} ${by === 90 ? 'right' : 'left'}`);
  const remove = (keys: string[]) => {
    setTiles((cur) => cur.filter((t) => !keys.includes(t.key)), `Delete ${pages(keys.length)}`);
    setSelected(new Set());
  };
  const keepOnly = (keys: string[]) => {
    setTiles((cur) => cur.filter((t) => keys.includes(t.key)), `Keep ${pages(keys.length)}`);
    setSelected(new Set());
  };
  const insertBlankAfter = (key: string | null) =>
    setTiles((cur) => {
      const at = key ? cur.findIndex((t) => t.key === key) + 1 : cur.length;
      return [...cur.slice(0, at), { key: nextKey(), file: null, page: 0, rotate: 0 }, ...cur.slice(at)];
    }, 'Blank page');
  const duplicate = (keys: string[]) =>
    setTiles((cur) => cur.flatMap((t) => (keys.includes(t.key) ? [t, { ...t, key: nextKey() }] : [t])), `Duplicate ${pages(keys.length)}`);
  const move = (from: string, to: string) =>
    setTiles((cur) => {
      const a = cur.findIndex((t) => t.key === from);
      const b = cur.findIndex((t) => t.key === to);
      if (a < 0 || b < 0 || a === b) return cur;
      const next = [...cur];
      const [item] = next.splice(a, 1);
      next.splice(b, 0, item);
      return next;
    }, 'Move page');

  // FLIP: pages glide to their new place after a move, delete or undo.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, DOMRect>();
    grid.querySelectorAll<HTMLElement>('[data-tile]').forEach((el) => {
      const key = el.dataset.tile!;
      const now = el.getBoundingClientRect();
      next.set(key, now);
      const before = rects.current.get(key);
      if (!before || reduce) return;
      const dx = before.left - now.left;
      const dy = before.top - now.top;
      if (!dx && !dy) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    });
    rects.current = next;
  }, [tiles]);

  /** Columns in the grid right now, for j/k (up/down) moves. */
  const columns = () => {
    const g = gridRef.current;
    return g ? Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').length) : 1;
  };
  const at = Math.min(cursor, Math.max(0, tiles.length - 1));
  const targets = () => (selected.size ? [...selected] : tiles[at] ? [tiles[at].key] : []);
  const shift = (delta: number) => {
    const t = tiles[at];
    const to = Math.max(0, Math.min(tiles.length - 1, at + delta));
    if (!t || to === at) return;
    move(t.key, tiles[to].key);
    setCursor(to);
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.tile) return;
    keyboardMode.current = true;
    const k = e.key;
    const cols = columns();
    const go = (i: number, extend: boolean) => {
      const next = Math.max(0, Math.min(tiles.length - 1, i));
      setCursor(next);
      if (extend && tiles[next]) setSelected((cur) => new Set([...cur, tiles[at].key, tiles[next].key]));
    };
    const mod = e.ctrlKey || e.metaKey;
    let handled = true;
    if (mod && k.toLowerCase() === 'z') {
      if (e.shiftKey) tileHistory.redo();
      else tileHistory.undo();
    } else if (mod && k.toLowerCase() === 'y') tileHistory.redo();
    else if (mod) handled = false;
    else if (k === 'h' || k === 'ArrowLeft') {
      if (e.altKey) shift(-1);
      else go(at - 1, e.shiftKey);
    } else if (k === 'l' || k === 'ArrowRight') {
      if (e.altKey) shift(1);
      else go(at + 1, e.shiftKey);
    } else if (k === 'k' || k === 'ArrowUp') {
      if (e.altKey) shift(-cols);
      else go(at - cols, e.shiftKey);
    } else if (k === 'j' || k === 'ArrowDown') {
      if (e.altKey) shift(cols);
      else go(at + cols, e.shiftKey);
    } else if (k === 'K' || k === 'H') shift(-1);
    else if (k === 'J' || k === 'L') shift(1);
    else if (k === 'g' || k === 'Home') go(0, false);
    else if (k === 'G' || k === 'End') go(tiles.length - 1, false);
    else if (k === ' ' || k === 'v') {
      if (tiles[at]) toggle(tiles[at].key, true);
    } else if (k === 'r') rotate(targets(), 90);
    else if (k === 'R') rotate(targets(), 270);
    else if (k === 'x' || k === 'd' || k === 'Delete' || k === 'Backspace') {
      const n = targets().length;
      remove(targets());
      setCursor((c) => Math.max(0, Math.min(c, tiles.length - 1 - n)));
    } else if (k === 'y') duplicate(targets());
    else if (k === 'o') insertBlankAfter(tiles[at]?.key ?? null);
    else if (k === 'u') tileHistory.undo();
    else if (k === 'U') tileHistory.redo();
    else if (k === 'Escape') setSelected(new Set());
    else handled = false;
    if (handled) e.preventDefault();
  };

  // While the grid is driven from the keyboard, keep focus on the cursor card, even when
  // the focused card was just deleted or moved (the browser would drop focus to <body>).
  const keyboardMode = useRef(false);
  useEffect(() => {
    const g = gridRef.current;
    if (!g || !keyboardMode.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && !g.contains(active)) {
      keyboardMode.current = false;
      return;
    }
    g.querySelector<HTMLElement>(`[data-index="${at}"]`)?.focus({ preventScroll: false });
  }, [at, tiles]);
  useEffect(() => {
    const off = (e: PointerEvent) => {
      if (!gridRef.current?.contains(e.target as Node)) keyboardMode.current = false;
    };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, []);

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

          <UndoTimeline entries={tileHistory.entries} index={tileHistory.index} onJump={tileHistory.jump} onUndo={tileHistory.undo} onRedo={tileHistory.redo} />

          <p className="text-[11px] text-zinc-500">
            Click to select, Ctrl/Shift-click for several, drag to reorder. Keys:{' '}
            <kbd className="font-mono text-zinc-400">h j k l</kbd> move · <kbd className="font-mono text-zinc-400">space</kbd> select ·{' '}
            <kbd className="font-mono text-zinc-400">r</kbd>/<kbd className="font-mono text-zinc-400">R</kbd> rotate · <kbd className="font-mono text-zinc-400">x</kbd> delete ·{' '}
            <kbd className="font-mono text-zinc-400">y</kbd> duplicate · <kbd className="font-mono text-zinc-400">o</kbd> blank · <kbd className="font-mono text-zinc-400">J</kbd>/<kbd className="font-mono text-zinc-400">K</kbd> move page ·{' '}
            <kbd className="font-mono text-zinc-400">u</kbd> undo
          </p>

          <div ref={gridRef} onKeyDown={onGridKey} role="grid" aria-label="Pages" className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-3">
            {tiles.map((t, i) => {
              const url = t.file === null ? null : thumbs[`${t.file}:${t.page}`];
              const isSel = selected.has(t.key);
              return (
                <div
                  key={t.key}
                  data-tile={t.key}
                  data-index={i}
                  role="gridcell"
                  tabIndex={i === at ? 0 : -1}
                  aria-selected={isSel}
                  aria-label={`Page ${i + 1}${t.file === null ? ', blank' : ''}${t.rotate ? `, rotated ${t.rotate}°` : ''}`}
                  onFocus={() => setCursor(i)}
                  draggable
                  onDragStart={() => (dragKey.current = t.key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragKey.current) move(dragKey.current, t.key);
                    dragKey.current = null;
                  }}
                  onClick={(e) => {
                    setCursor(i);
                    toggle(t.key, e.ctrlKey || e.metaKey || e.shiftKey);
                  }}
                  className={`page-card group relative rounded-xl border p-1.5 cursor-pointer select-none outline-none ${
                    isSel ? 'border-accent bg-accent-soft' : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-600'
                  } ${i === at ? 'page-card-cursor' : ''}`}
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
