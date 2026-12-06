import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { kindsOf } from '../../navigation/fileKinds';
import { CATEGORY_DOT, loadTools, openTool, suggestTools, type ToolDef } from '../../navigation/toolRegistry';

/**
 * "What next?" chips under a finished result: each sends the result straight into
 * another tool, so a chain like compress → protect → share is one click per step.
 */
export const NextSteps: React.FC<{ files: File[]; exclude?: string[]; /** Leave out the tool that made the result (matched by title). */ excludeTitle?: string; limit?: number }> = ({ files, exclude = [], excludeTitle, limit = 4 }) => {
  const [all, setAll] = useState<ToolDef[] | null>(null);

  useEffect(() => {
    let live = true;
    void loadTools().then((t) => live && setAll(t));
    return () => {
      live = false;
    };
  }, []);

  if (!all || !files.length) return null;
  const picks = suggestTools(all, kindsOf(files), files.length, limit + exclude.length + 1)
    .filter((t) => !exclude.includes(t.id) && t.id !== 'universal' && t.title.toLowerCase() !== excludeTitle?.toLowerCase())
    .slice(0, limit);
  if (!picks.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Suggested next steps">
      <span className="text-[11px] text-zinc-500">Next:</span>
      {picks.map((t, i) => (
        <button
          key={t.id}
          type="button"
          onClick={() => openTool(t, files)}
          title={`${t.description} The result goes straight in.`}
          style={{ animationDelay: `${200 + i * 60}ms` }}
          className="animate-queue-in lift inline-flex items-center gap-1.5 rounded-none border border-[var(--glass-hairline)] bg-transparent px-2.5 py-1 text-xs text-zinc-300 hover:border-[var(--ze-line)] hover:text-zinc-100 cursor-pointer"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${CATEGORY_DOT[t.category]}`} aria-hidden="true" />
          {t.title}
          <ArrowRight className="h-3 w-3 opacity-60" />
        </button>
      ))}
    </div>
  );
};
