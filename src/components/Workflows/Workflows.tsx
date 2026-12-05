import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Link2, Plus, Save, Sparkles, Trash2, Upload, Workflow as WorkflowIcon } from 'lucide-react';
import { Button } from '../ui/Button';
import {
  BUILT_IN_RECIPES,
  STEP_INDEX,
  exportRecipe,
  importRecipe,
  loadSavedRecipes,
  runRecipe,
  saveRecipes,
  validateRecipe,
  type ParamValue,
  type Recipe,
} from '../../engine/workflow/workflow';
import { downloadBlob } from '../../utils/fileUtils';
import { getErrorMessage } from '../../utils/errorUtils';
import { Drop, ErrorNote, FileChip, JobStatus, Panel, RunButton, ToolHeader, inputClass } from '../PdfSuite/kit';
import { bytesOf, step, useJob } from '../PdfSuite/jobKit';
import { ParamForm } from './ParamForm';
import { RecipeCanvas } from './RecipeCanvas';
import { UndoTimeline } from '../ui/UndoTimeline';
import { useHistory } from '../../utils/useHistory';
import { parseRecipeText } from '../../engine/workflow/recipeParser';
import { recipeLink } from '../../engine/workflow/recipeLink';
import { INCOMING_RECIPE_EVENT, clearRecipe, peekRecipe } from '../../navigation/recipeInbox';
import { toast } from '../ui/toast/toast';

const blank = (): Recipe => ({ id: `recipe-${Date.now().toString(36)}`, name: 'My workflow', description: '', steps: [] });
const defaults = (stepId: string): Record<string, ParamValue> => Object.fromEntries((STEP_INDEX.get(stepId)?.params ?? []).map((p) => [p.key, p.default]));

/**
 * Workflows: chain tools into a recipe and run it over a batch of files. Recipes are plain
 * JSON (passwords are never stored), and every run produces a processing receipt.
 */
export const Workflows: React.FC = () => {
  const [saved, setSaved] = useState<Recipe[]>(() => loadSavedRecipes());
  const history = useHistory<Recipe>(() => structuredClone(peekRecipe() ?? BUILT_IN_RECIPES[0]), 'Opened');
  const recipe = history.value;
  const [dirty, setDirty] = useState(() => !!peekRecipe());
  const [selected, setSelected] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const parsed = useMemo(() => (words.trim() ? parseRecipeText(words) : null), [words]);
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useJob();

  const isBuiltIn = BUILT_IN_RECIPES.some((r) => r.id === recipe.id);
  const isSaved = saved.some((r) => r.id === recipe.id);

  const edit = (change: (r: Recipe) => Recipe, label: string, coalesce = false) => {
    history.set((r) => change(structuredClone(r)), label, coalesce);
    setDirty(true);
    setMessage(null);
  };
  const setRecipe = (change: (r: Recipe) => Recipe) => history.set(change, 'Saved', true);

  const open = (r: Recipe, label = 'Opened') => {
    history.reset(structuredClone(r), label);
    setSelected(null);
    setDirty(false);
    setError(null);
    setMessage(null);
    job.reset();
  };

  const persist = () => {
    try {
      const checked = validateRecipe(recipe);
      const copy = isBuiltIn ? { ...checked, id: `recipe-${Date.now().toString(36)}`, name: `${checked.name} (copy)` } : { ...checked, id: recipe.id };
      const next = [...saved.filter((r) => r.id !== copy.id), copy];
      saveRecipes(next);
      setSaved(next);
      setRecipe((r) => ({ ...r, id: copy.id, name: copy.name }));
      setDirty(false);
      setError(null);
      setMessage('Saved on this device (passwords are not stored).');
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const remove = () => {
    const next = saved.filter((r) => r.id !== recipe.id);
    saveRecipes(next);
    setSaved(next);
    open(BUILT_IN_RECIPES[0]);
  };

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = importRecipe(await f.text());
      const next = [...saved, r];
      saveRecipes(next);
      setSaved(next);
      open(r);
      setMessage(`Imported “${r.name}”.`);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  // A recipe link opened this screen: show it once mounted, then forget it.
  useEffect(() => {
    if (peekRecipe()) {
      clearRecipe();
      toast('Recipe from the link is ready. Check the steps, then save or run it.', 'ok');
    }
    const onIncoming = () => {
      const r = peekRecipe();
      if (!r) return;
      clearRecipe();
      open(r, 'From link');
      setDirty(true);
    };
    window.addEventListener(INCOMING_RECIPE_EVENT, onIncoming);
    return () => window.removeEventListener(INCOMING_RECIPE_EVENT, onIncoming);
    // Mount-time listener: open() only uses stable setters.
  }, []);

  // Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) walk the timeline, except while typing.
  const { undo, redo } = history;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) undo();
      else if ((k === 'z' && e.shiftKey) || k === 'y') redo();
      else return;
      e.preventDefault();
      setDirty(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const copyLink = async () => {
    try {
      const link = recipeLink(validateRecipe(recipe), `${location.origin}${location.pathname}`);
      await navigator.clipboard.writeText(link);
      toast('Recipe link copied. Passwords are never included.', 'ok');
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const buildFromWords = () => {
    if (!parsed?.steps.length) return;
    open({ id: `recipe-${Date.now().toString(36)}`, name: parsed.name, description: words.trim().slice(0, 300), steps: parsed.steps }, 'From words');
    setDirty(true);
    setWords('');
  };

  // Protect and Unlock cannot run without a password; the archive password is optional.
  const needsPassword = recipe.steps.some((s) => (s.step === 'pdf.protect' || s.step === 'pdf.unlock') && !s.params.password);

  const run = () => {
    setError(null);
    let checked: Recipe;
    try {
      checked = validateRecipe(recipe);
    } catch (err) {
      setError(getErrorMessage(err));
      return;
    }
    void job.run(
      {
        tool: `Workflow: ${checked.name}`,
        steps: checked.steps.map((s) => step(s.step, STEP_INDEX.get(s.step)?.label ?? s.step, s.params)),
        inputs: files.map((f) => ({ name: f.name, data: f })),
      },
      async (report) => {
        const inputs = await Promise.all(files.map(async (f) => ({ name: f.name, data: await bytesOf(f), type: f.type || 'application/octet-stream' })));
        const { outputs } = await runRecipe(checked, inputs, { onProgress: (r, label) => report(r, label) });
        return outputs.map((o) => ({ name: o.name, blob: new Blob([o.data.slice()], { type: o.type }) }));
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<WorkflowIcon className="w-5 h-5 text-amber-400" />}
        title="Workflows"
        badge="batch · offline"
        description="Chain tools into a recipe — for example OCR → compress → number pages → protect — and run it on a whole batch of files at once. Save recipes, share them as JSON, and get a receipt for every run."
      />

      <div className="glass rounded-2xl p-3 space-y-2.5">
        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            buildFromWords();
          }}
        >
          <label className="relative flex-1">
            <span className="sr-only">Describe the workflow in words</span>
            <Sparkles className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
            <input
              value={words}
              onChange={(e) => setWords(e.target.value)}
              placeholder="Say it in words: merge, add page numbers bottom right, watermark draft, then protect"
              className={`${inputClass} pl-9 py-2.5 text-sm`}
            />
          </label>
          <Button type="submit" variant="primary" disabled={!parsed?.steps.length}>
            Build it
          </Button>
        </form>
        {parsed && (
          <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
            {parsed.steps.map((st, i) => (
              <span key={`${st.step}-${i}`} className="animate-pop-in inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[11px] text-zinc-100" style={{ animationDelay: `${i * 40}ms` }}>
                <span className="font-mono text-[10px] text-zinc-400">{i + 1}</span>
                {STEP_INDEX.get(st.step)?.label}
              </span>
            ))}
            {parsed.unknown.map((u) => (
              <span key={u} className="inline-flex items-center rounded-full border border-amber-900/60 px-2 py-0.5 text-[11px] text-amber-300/90 line-through decoration-amber-500/50" title="Not understood, so it will be left out">
                {u}
              </span>
            ))}
            {!parsed.steps.length && <span className="text-[11px] text-zinc-500">Try words like merge, compress, OCR, page numbers, watermark, protect, resize, rename, zip.</span>}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4">
        <div className="space-y-3">
          <Panel title="Ready-made">
            <ul className="space-y-1">
              {BUILT_IN_RECIPES.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => open(r)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs cursor-pointer ${recipe.id === r.id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-zinc-800/60'}`}
                  >
                    {r.name}
                    <span className={`block text-[10px] font-normal ${recipe.id === r.id ? 'text-zinc-600' : 'text-zinc-500'}`}>{r.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="My workflows">
            {saved.length === 0 && <p className="text-[11px] text-zinc-500">None yet. Edit one and save it, or start a new one.</p>}
            <ul className="space-y-1">
              {saved.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => open(r)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs cursor-pointer ${recipe.id === r.id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-zinc-800/60'}`}
                  >
                    {r.name}
                    <span className="block text-[10px] font-normal opacity-70">{r.steps.length} steps</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => open(blank())}>
                <Plus className="w-3.5 h-3.5" />
                New
              </Button>
              <label className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border border-zinc-800 text-zinc-300 hover:border-zinc-700 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Import
                <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
              </label>
            </div>
          </Panel>
        </div>

        <div className="space-y-4 min-w-0">
          <Panel>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input value={recipe.name} onChange={(e) => edit((r) => ({ ...r, name: e.target.value }), 'Rename', true)} className={`${inputClass} text-sm font-semibold`} aria-label="Workflow name" />
              <input
                value={recipe.description ?? ''}
                onChange={(e) => edit((r) => ({ ...r, description: e.target.value }), 'Describe', true)}
                placeholder="What it is for"
                className={inputClass}
                aria-label="Description"
              />
            </div>
            <RecipeCanvas
              steps={recipe.steps}
              selected={selected}
              running={job.busy}
              activeLabel={job.label}
              onSelect={setSelected}
              onMove={(from, to) => {
                edit((r) => {
                  const steps = [...r.steps];
                  const [item] = steps.splice(from, 1);
                  steps.splice(to, 0, item);
                  return { ...r, steps };
                }, `Move ${STEP_INDEX.get(recipe.steps[from].step)?.label ?? 'step'}`);
                setSelected(to);
              }}
              onRemove={(i) => {
                edit((r) => ({ ...r, steps: r.steps.filter((_, j) => j !== i) }), `Remove ${STEP_INDEX.get(recipe.steps[i].step)?.label ?? 'step'}`);
                setSelected(null);
              }}
              onAdd={(id) => {
                edit((r) => ({ ...r, steps: [...r.steps, { step: id, params: defaults(id) }] }), `Add ${STEP_INDEX.get(id)?.label ?? 'step'}`);
                setSelected(recipe.steps.length);
              }}
            />
            {selected !== null && recipe.steps[selected] && (() => {
              const s = recipe.steps[selected];
              const def = STEP_INDEX.get(s.step);
              return (
                <div className="animate-flip-in rounded-xl border border-accent/30 bg-zinc-900/50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-zinc-200">
                    <span className="font-mono text-zinc-500 mr-1.5">{selected + 1}.</span>
                    {def?.label ?? s.step}
                    {def?.browserOnly && <span className="ml-2 text-[9px] font-mono text-zinc-500">app only</span>}
                  </p>
                  <p className="text-[11px] text-zinc-500">{def?.description}</p>
                  {def && (
                    <ParamForm
                      params={def.params}
                      values={s.params}
                      onChange={(key, value) =>
                        edit((r) => ({ ...r, steps: r.steps.map((x, j) => (j === selected ? { ...x, params: { ...x.params, [key]: value } } : x)) }), `Edit ${def.label}`, true)
                      }
                    />
                  )}
                </div>
              );
            })()}
            <UndoTimeline
              entries={history.entries}
              index={history.index}
              onJump={(i) => {
                history.jump(i);
                setDirty(true);
              }}
              onUndo={() => {
                history.undo();
                setDirty(true);
              }}
              onRedo={() => {
                history.redo();
                setDirty(true);
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={persist} disabled={!dirty && isSaved}>
                <Save className="w-3.5 h-3.5" />
                {isBuiltIn ? 'Save as my workflow' : 'Save'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  try {
                    downloadBlob(new Blob([exportRecipe(validateRecipe(recipe))], { type: 'application/json' }), `${recipe.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'workflow'}.zeroegress.json`);
                  } catch (err) {
                    setError(getErrorMessage(err));
                  }
                }}
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </Button>
              <Button size="sm" variant="outline" onClick={() => void copyLink()} disabled={!recipe.steps.length} title="A link that opens this recipe in ZeroEgress. The steps live in the part after #, which browsers never send to a server.">
                <Link2 className="w-3.5 h-3.5" />
                Copy link
              </Button>
              <Button size="sm" variant="ghost" onClick={() => open({ ...recipe, id: `recipe-${Date.now().toString(36)}`, name: `${recipe.name} (copy)` })}>
                <Copy className="w-3.5 h-3.5" />
                Duplicate
              </Button>
              {isSaved && (
                <Button size="sm" variant="danger" onClick={remove}>
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </Button>
              )}
            </div>
            {message && <p className="text-[11px] text-emerald-300">{message}</p>}
          </Panel>

          <Panel title="Run it">
            {files.length === 0 ? (
              <Drop onFiles={setFiles} multiple accept="*/*" title="Drop the files to process" subtitle="PDFs, images or any files the steps accept" />
            ) : (
              <div className="space-y-2">
                {files.map((f) => (
                  <FileChip key={f.name + f.size} file={f} onRemove={() => setFiles((cur) => cur.filter((x) => x !== f))} />
                ))}
                <label className="inline-flex text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer underline underline-offset-2">
                  Add files
                  <input type="file" multiple className="hidden" onChange={(e) => setFiles((cur) => [...cur, ...Array.from(e.target.files ?? [])])} />
                </label>
              </div>
            )}
            {needsPassword && <p className="text-[11px] text-amber-300">This workflow needs a password in one of its steps.</p>}
            <RunButton onClick={run} disabled={!files.length || !recipe.steps.length} busy={job.busy} icon={<WorkflowIcon className="w-4 h-4" />}>
              Run on {files.length} file{files.length === 1 ? '' : 's'}
            </RunButton>
            <ErrorNote message={error} />
            <JobStatus job={job} zipName={`${recipe.name.replace(/[^\w-]+/g, '-').toLowerCase()}-output.zip`} />
          </Panel>
        </div>
      </div>
    </div>
  );
};

export default Workflows;
