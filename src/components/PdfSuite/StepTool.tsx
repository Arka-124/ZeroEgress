import React, { useState } from 'react';
import { Wand2 } from 'lucide-react';
import { STEP_INDEX, runRecipe, validateRecipe, type ParamValue } from '../../engine/workflow/workflow';
import { ParamForm } from '../Workflows/ParamForm';
import { Drop, FileChip, JobStatus, Panel, RunButton, ToolHeader } from './kit';
import { bytesOf, step, useJob } from './jobKit';

/** Any single workflow step as a standalone tool (e.g. Grayscale PDF, Resize images). */
export const StepTool: React.FC<{ stepId: string; icon?: React.ReactNode; accept?: string }> = ({ stepId, icon, accept }) => {
  const def = STEP_INDEX.get(stepId)!;
  const [files, setFiles] = useState<File[]>([]);
  const [params, setParams] = useState<Record<string, ParamValue>>(() => Object.fromEntries(def.params.map((p) => [p.key, p.default])));
  const job = useJob();

  const run = () =>
    void job.run(
      { tool: def.label, steps: [step(def.id, def.label, params)], inputs: files.map((f) => ({ name: f.name, data: f })) },
      async (report) => {
        const recipe = validateRecipe({ name: def.label, steps: [{ step: def.id, params }] });
        const inputs = await Promise.all(files.map(async (f) => ({ name: f.name, data: await bytesOf(f), type: f.type || 'application/octet-stream' })));
        const { outputs } = await runRecipe(recipe, inputs, { onProgress: (r, label) => report(r, label) });
        return outputs.map((o) => ({ name: o.name, blob: new Blob([o.data.slice()], { type: o.type }) }));
      }
    );

  return (
    <div className="space-y-5">
      <ToolHeader icon={icon ?? <Wand2 className="w-5 h-5 text-zinc-300" />} title={def.label} description={def.description} />
      {!files.length ? (
        <Drop
          onFiles={(f) => {
            setFiles(f);
            job.reset();
          }}
          multiple
          accept={accept ?? (def.accepts === 'pdf' ? '.pdf,application/pdf' : def.accepts === 'image' ? 'image/*' : undefined)}
          title="Drop files"
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {files.map((f) => (
              <FileChip key={f.name + f.size} file={f} onRemove={() => setFiles((cur) => cur.filter((x) => x !== f))} />
            ))}
          </div>
          {def.params.length > 0 && (
            <Panel title="Settings">
              <ParamForm params={def.params} values={params} onChange={(k, v) => setParams((cur) => ({ ...cur, [k]: v }))} />
            </Panel>
          )}
          <RunButton onClick={run} busy={job.busy} icon={icon}>
            {def.label} ({files.length} file{files.length === 1 ? '' : 's'})
          </RunButton>
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default StepTool;
