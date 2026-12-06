import React from 'react';
import { Copy, ExternalLink, Link2, X } from 'lucide-react';
import { STEP_INDEX, exportRecipe, type Recipe } from '../../engine/workflow/workflow';
import { DESKTOP_APP_URL } from '../../engine/webLimits';
import { downloadBlob } from '../../utils/fileUtils';
import { toast } from '../ui/toast/toast';
import { useEscapeKey } from '../ui/useEscapeKey';

/**
 * Shown on the web when someone opens a recipe link: workflows run in the desktop app,
 * so this shows what the recipe does and lets them keep it for later.
 */
export const RecipeLinkCard: React.FC<{ recipe: Recipe; onClose: () => void }> = ({ recipe, onClose }) => {
  useEscapeKey(true, onClose);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-zinc-950/55 p-4" onClick={(e) => e.target === e.currentTarget && onClose()} role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="recipe-link-title" className="glass glass-strong animate-pop-in w-full max-w-md rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/15 text-violet-300">
              <Link2 className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-[11px] text-zinc-500">Someone shared a workflow</p>
              <h2 id="recipe-link-title" className="text-base font-semibold text-zinc-100">{recipe.name}</h2>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer" aria-label="Close" autoFocus>
            <X className="h-4 w-4" />
          </button>
        </div>
        {recipe.description && <p className="text-sm text-zinc-400">{recipe.description}</p>}
        <ol className="space-y-1.5">
          {recipe.steps.map((s, i) => (
            <li key={i} className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-sm text-zinc-200">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-zinc-800 text-[10px] font-mono text-zinc-400">{i + 1}</span>
              {STEP_INDEX.get(s.step)?.label ?? s.step}
            </li>
          ))}
        </ol>
        <p className="text-xs text-zinc-400">Workflows run in the free desktop app. Save the recipe, then open it there with Workflows → Import.</p>
        <div className="flex flex-wrap gap-2">
          <a href={DESKTOP_APP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-[var(--ze-accent-contrast)] hover:opacity-90">
            <ExternalLink className="h-3.5 w-3.5" />
            Get the desktop app
          </a>
          <button
            type="button"
            onClick={() => {
              downloadBlob(new Blob([exportRecipe(recipe)], { type: 'application/json' }), `${recipe.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'workflow'}.zeroegress.json`);
              toast('Recipe saved. Import it in the desktop app.', 'ok');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            Save recipe file
          </button>
        </div>
      </div>
    </div>
  );
};
