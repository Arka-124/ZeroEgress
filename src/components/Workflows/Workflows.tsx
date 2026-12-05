import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, Plus, Save, Trash2, Upload, Workflow as WorkflowIcon } from 'lucide-react';
import { Button } from '../ui/Button';
import {
  BUILT_IN_RECIPES,
  STEPS,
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

const blank = (): Recipe => ({ id: `recipe-${Date.now().toString(36)}`, name: 'My workflow', description: '', steps: [] });
const defaults = (stepId: string): Record<string, ParamValue> => Object.fromEntries((STEP_INDEX.get(stepId)?.params ?? []).map((p) => [p.key, p.default]));

/**
 * Workflows: chain tools into a recipe and run it over a batch of files. Recipes are plain
 * JSON (passwords are never stored), and every run produces a processing receipt.
 */
export const Workflows: React.FC = () => {
  const [saved, setSaved] = useState<Recipe[]>(() => loadSavedRecipes());
  const [recipe, setRecipe] = useState<Recipe>(() => structuredClone(BUILT_IN_RECIPES[0]));
  const [dirty, setDirty] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useJob();

  const isBuiltIn = BUILT_IN_RECIPES.some((r) => r.id === recipe.id);
  const isSaved = saved.some((r) => r.id === recipe.id);

  const edit = (change: (r: Recipe) => Recipe) => {
    setRecipe((r) => change(structuredClone(r)));
    setDirty(true);
    setMessage(null);
  };

  const open = (r: Recipe) => {
    setRecipe(structuredClone(r));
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
              <input value={recipe.name} onChange={(e) => edit((r) => ({ ...r, name: e.target.value }))} className={`${inputClass} text-sm font-semibold`} aria-label="Workflow name" />
              <input
                value={recipe.description ?? ''}
                onChange={(e) => edit((r) => ({ ...r, description: e.target.value }))}
                placeholder="What it is for"
                className={inputClass}
                aria-label="Description"
              />
            </div>
            <ol className="space-y-2">
              {recipe.steps.map((s, i) => {
                const def = STEP_INDEX.get(s.step);
                return (
                  <li key={i} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-zinc-200">
                          <span className="font-mono text-zinc-500 mr-1.5">{i + 1}.</span>
                          {def?.label ?? s.step}
                          {def?.browserOnly && <span className="ml-2 text-[9px] font-mono text-zinc-500">app only</span>}
                        </p>
                        <p className="text-[11px] text-zinc-500">{def?.description}</p>
                      </div>
                      <span className="flex gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={i === 0}
                          onClick={() => edit((r) => ({ ...r, steps: r.steps.map((x, j) => (j === i - 1 ? r.steps[i] : j === i ? r.steps[i - 1] : x)) }))}
                          className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                          aria-label="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={i === recipe.steps.length - 1}
                          onClick={() => edit((r) => ({ ...r, steps: r.steps.map((x, j) => (j === i + 1 ? r.steps[i] : j === i ? r.steps[i + 1] : x)) }))}
                          className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                          aria-label="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => edit((r) => ({ ...r, steps: r.steps.filter((_, j) => j !== i) }))} className="p-1 text-zinc-500 hover:text-red-300" aria-label="Remove step">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    </div>
                    {def && (
                      <ParamForm
                        params={def.params}
                        values={s.params}
                        onChange={(key, value) => edit((r) => ({ ...r, steps: r.steps.map((x, j) => (j === i ? { ...x, params: { ...x.params, [key]: value } } : x)) }))}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
            <select
              value=""
              onChange={(e) => e.target.value && edit((r) => ({ ...r, steps: [...r.steps, { step: e.target.value, params: defaults(e.target.value) }] }))}
              className={inputClass}
              aria-label="Add a step"
            >
              <option value="">+ Add a step…</option>
              {STEPS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} — {d.description}
                </option>
              ))}
            </select>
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
