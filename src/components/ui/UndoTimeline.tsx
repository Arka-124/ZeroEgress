import React from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import type { HistoryEntry } from '../../utils/history';

/**
 * A strip of every change so far. Click any point to go back to it; later points stay
 * (dimmed) until you make a new change, so you can jump forward again.
 */
export const UndoTimeline: React.FC<{
  entries: HistoryEntry<unknown>[];
  index: number;
  onJump: (i: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  className?: string;
}> = ({ entries, index, onJump, onUndo, onRedo, className = '' }) => {
  if (entries.length < 2) return null;
  return (
    <div className={`flex items-center gap-2 ${className}`} aria-label="Undo timeline">
      <button type="button" onClick={onUndo} disabled={index === 0} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 cursor-pointer" aria-label="Undo" title="Undo (Ctrl+Z)">
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <ol className="flex min-w-0 flex-1 items-center overflow-x-auto no-scrollbar py-1">
        {entries.map((e, i) => (
          <li key={`${e.at}-${i}`} className="flex shrink-0 items-center">
            {i > 0 && <span className={`h-px w-4 sm:w-6 ${i <= index ? 'bg-accent/60' : 'bg-zinc-800'}`} aria-hidden="true" />}
            <button
              type="button"
              onClick={() => onJump(i)}
              aria-current={i === index ? 'step' : undefined}
              title={`${e.label} · ${new Date(e.at).toLocaleTimeString()}`}
              className={`group relative grid h-5 place-items-center rounded-none px-1.5 text-[10px] transition-colors cursor-pointer ${
                i === index ? 'bg-accent text-[var(--ze-accent-contrast)] font-semibold' : i < index ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-800 hover:text-zinc-400'
              }`}
            >
              <span className="max-w-[9rem] truncate">{i === index ? e.label : i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={onRedo} disabled={index === entries.length - 1} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 cursor-pointer" aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
        <Redo2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
