import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Target } from 'lucide-react';
import { GOALS, type Goal } from '../../navigation/goals';
import { CATEGORY_DOT, isLocked, loadTools, openTool, type ToolDef } from '../../navigation/toolRegistry';
import { GlassPanel } from '../ui/glass';

/**
 * "I want to…" chips under the category bar. Each opens a short list of the tools that
 * get that job done, so newcomers can start from the outcome instead of the tool name.
 */
export const GoalBar: React.FC = () => {
  const [tools, setTools] = useState<Map<string, ToolDef> | null>(null);
  const [open, setOpen] = useState<Goal | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void loadTools().then((all) => live && setTools(new Map(all.map((t) => [t.id, t]))));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choices = open && tools ? open.tools.map((id) => tools.get(id)).filter((t): t is ToolDef => !!t) : [];

  return (
    <div ref={wrap} className="relative mx-auto w-fit max-w-full">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-touch px-1 py-0.5" role="toolbar" aria-label="Start from a goal">
        <span className="flex shrink-0 items-center gap-1 pr-1 text-[11px] text-zinc-500">
          <Target className="h-3.5 w-3.5" />I want to
        </span>
        {GOALS.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setOpen((cur) => (cur?.id === g.id ? null : g))}
            aria-expanded={open?.id === g.id}
            title={g.hint}
            className={`lift shrink-0 inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
              open?.id === g.id ? 'border-accent/50 bg-accent-soft text-zinc-50' : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
            }`}
          >
            {g.label.toLowerCase()}
            <ChevronDown className={`h-3 w-3 opacity-60 transition-transform ${open?.id === g.id ? 'rotate-180' : ''}`} />
          </button>
        ))}
      </div>

      {open && (
        <GlassPanel variant="strong" role="menu" aria-label={open.label} className="animate-pop-in absolute left-1/2 top-full z-40 mt-2 w-[min(92vw,380px)] -translate-x-1/2 origin-top rounded-2xl p-2">
          <p className="px-2 pb-1.5 pt-1 text-[11px] text-zinc-500">{open.hint}</p>
          {!tools && <p className="px-2 py-2 text-xs text-zinc-400">Loading…</p>}
          {choices.map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="menuitem"
              autoFocus={i === 0}
              onClick={() => {
                setOpen(null);
                openTool(t);
              }}
              className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-zinc-800/60 focus-visible:bg-zinc-800/60 outline-none cursor-pointer"
            >
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT[t.category]}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-100">
                  {t.title}
                  {isLocked(t) && <span className="ml-2 rounded border border-amber-900/60 px-1 py-px text-[9px] font-normal text-amber-300/80">desktop app</span>}
                </span>
                <span className="block text-xs text-zinc-400">{t.description}</span>
              </span>
            </button>
          ))}
        </GlassPanel>
      )}
    </div>
  );
};
