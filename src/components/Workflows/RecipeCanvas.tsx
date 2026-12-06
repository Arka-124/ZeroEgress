import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { STEPS, STEP_INDEX, type ParamValue, type RecipeStep } from '../../engine/workflow/workflow';

const ACCEPT_LABEL = { pdf: 'PDF', image: 'Images', any: 'Any file' } as const;

/** One short line that says what a step's settings are, e.g. "Strong" or "Page {n} of {total}". */
function summary(s: RecipeStep): string {
  const def = STEP_INDEX.get(s.step);
  if (!def) return '';
  const bits: string[] = [];
  for (const p of def.params) {
    const v: ParamValue | undefined = s.params[p.key];
    if (v === undefined || v === '' || p.type === 'password') continue;
    if (p.type === 'select') bits.push(p.options?.find((o) => o.value === v)?.label ?? String(v));
    else if (p.type === 'boolean') {
      if (v) bits.push(p.label);
    } else bits.push(String(v));
  }
  const needsPassword = def.params.some((p) => p.type === 'password' && p.key === 'password' && !s.params[p.key] && s.step !== 'archive');
  return needsPassword ? 'password needed' : bits.slice(0, 2).join(' · ');
}

const Wire: React.FC<{ live: boolean }> = ({ live }) => (
  <span className={`recipe-wire ${live ? 'recipe-wire-live' : ''}`} aria-hidden="true">
    <span />
  </span>
);

/** EXHIBIT A, B, … Z, then AA, AB… (nobody chains that many, but it never breaks). */
const exhibit = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : `${exhibit(Math.floor(i / 26) - 1)}${String.fromCharCode(65 + (i % 26))}`);

/**
 * The recipe as an evidence board: index cards pinned up in order (files in → exhibits →
 * the verdict), joined by red string. Drag a card to reorder it: files in → steps → results. Drag a node to
 * reorder it, click it to edit its settings, × to remove it, + to add a step.
 */
export const RecipeCanvas: React.FC<{
  steps: RecipeStep[];
  selected: number | null;
  running: boolean;
  activeLabel?: string;
  onSelect: (i: number | null) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (i: number) => void;
  onAdd: (stepId: string) => void;
}> = ({ steps, selected, running, activeLabel, onSelect, onMove, onRemove, onAdd }) => {
  const drag = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!picker) return;
    const close = (e: PointerEvent) => !pickerRef.current?.contains(e.target as Node) && setPicker(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPicker(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [picker]);

  const activeIndex = running && activeLabel ? steps.findIndex((s) => STEP_INDEX.get(s.step)?.label === activeLabel) : -1;

  return (
    <div className="recipe-canvas p-4 sm:p-6" onClick={(e) => e.target === e.currentTarget && onSelect(null)}>
      <ol className="flex flex-wrap items-center gap-y-6 pt-2">
        <li className="flex items-center">
          <div className="recipe-node recipe-node-io">
            <span className="recipe-pin" aria-hidden="true" />
            <span className="recipe-exhibit">Evidence in</span>
            <span className="recipe-title">Your files</span>
            <span className="recipe-note">Never leave this device</span>
          </div>
        </li>
        {steps.map((s, i) => {
          const def = STEP_INDEX.get(s.step);
          const isActive = i === activeIndex;
          const done = activeIndex > i;
          return (
            <li
              key={`${s.step}-${i}`}
              className="flex items-center"
              onDragOver={(e) => {
                if (drag.current === null) return;
                e.preventDefault();
                setOver(i);
              }}
              onDragLeave={() => setOver((o) => (o === i ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (drag.current !== null && drag.current !== i) onMove(drag.current, i);
                drag.current = null;
                setOver(null);
              }}
            >
              <Wire live={running && (isActive || done || activeIndex === -1)} />
              <div
                role="button"
                tabIndex={0}
                draggable
                aria-pressed={selected === i}
                aria-label={`Step ${i + 1}: ${def?.label ?? s.step}`}
                onDragStart={(e) => {
                  drag.current = i;
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  drag.current = null;
                  setOver(null);
                }}
                onClick={() => onSelect(selected === i ? null : i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(selected === i ? null : i);
                  }
                  if (e.altKey && e.key === 'ArrowLeft' && i > 0) onMove(i, i - 1);
                  if (e.altKey && e.key === 'ArrowRight' && i < steps.length - 1) onMove(i, i + 1);
                  if (e.key === 'Delete' || e.key === 'Backspace') onRemove(i);
                }}
                className={`recipe-node group ${selected === i ? 'recipe-node-selected' : ''} ${over === i ? 'recipe-node-over' : ''} ${isActive ? 'recipe-node-active' : ''} ${done ? 'recipe-node-done' : ''}`}
              >
                <span className="recipe-pin" aria-hidden="true" />
                <span className="recipe-exhibit">Exhibit {exhibit(i)}</span>
                <span className="recipe-title w-full break-words">{def?.label ?? s.step}</span>
                <span className={`recipe-note w-full truncate ${summary(s) === 'password needed' ? '!text-[#b45309] font-semibold' : ''}`}>
                  {summary(s) || (def ? ACCEPT_LABEL[def.accepts] : '')}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(i);
                  }}
                  className="absolute right-1.5 top-1.5 p-0.5 text-[#6b6356] opacity-0 transition-opacity hover:text-[#c8102e] group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 cursor-pointer"
                  aria-label={`Remove ${def?.label ?? s.step}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </li>
          );
        })}
        <li className="relative flex items-center" ref={pickerRef as React.Ref<HTMLLIElement>}>
          <Wire live={false} />
          <button type="button" onClick={() => setPicker((p) => !p)} aria-expanded={picker} className="recipe-node recipe-node-add cursor-pointer" aria-label="Add a step">
            <Plus className="h-5 w-5" />
            <span className="text-xs font-semibold">Pin a step</span>
          </button>
          {picker && (
            <div role="menu" className="ze-folder animate-pop-in absolute left-0 top-full z-30 mt-2 max-h-80 w-72 overflow-y-auto p-1.5">
              {STEPS.map((d, k) => (
                <button
                  key={d.id}
                  type="button"
                  role="menuitem"
                  autoFocus={k === 0}
                  onClick={() => {
                    onAdd(d.id);
                    setPicker(false);
                  }}
                  className="block w-full px-2.5 py-1.5 text-left hover:bg-zinc-800 focus-visible:bg-zinc-800 outline-none cursor-pointer"
                >
                  <span className="block text-xs font-medium text-zinc-100">{d.label}</span>
                  <span className="block text-[10px] text-zinc-500">{d.description}</span>
                </button>
              ))}
            </div>
          )}
        </li>
        <li className="flex items-center">
          <Wire live={running} />
          <div className="recipe-node recipe-node-verdict">
            <span className="recipe-pin" aria-hidden="true" />
            <span className="recipe-exhibit">Verdict</span>
            <span className="recipe-title">Results</span>
            <span className="recipe-note">A receipt for every run</span>
          </div>
        </li>
      </ol>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <p className="ze-label text-[10px] text-[#3d3830] dark:text-zinc-400">
          Red string = the order files move through · drag a card to reorder · Alt+← → moves it · Delete removes it
        </p>
        <p className="recipe-sticky">A workflow is a case you solve once,<br />then reuse on every file.</p>
      </div>
    </div>
  );
};
