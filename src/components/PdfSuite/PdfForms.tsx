import React, { useState } from 'react';
import { FormInput } from 'lucide-react';
import type { FormFieldInfo } from '../../engine/pdf/pdfPageOps';
import { Drop, Field, FileChip, JobStatus, Panel, RunButton, Toggle, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';

export const PdfForms: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<FormFieldInfo[] | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [flatten, setFlatten] = useState(false);
  const job = useJob();

  const choose = async (files: File[]) => {
    const f = files[0] ?? null;
    job.reset();
    setFile(f);
    setFields(null);
    if (!f) return;
    try {
      const { readFormFields } = await import('../../engine/pdf/pdfPageOps');
      const list = await readFormFields(await bytesOf(f));
      setFields(list);
      setValues(Object.fromEntries(list.map((x) => [x.name, x.value])));
    } catch {
      job.fail('The form could not be read. If the PDF is password-protected, unlock it first.');
    }
  };

  const run = () => {
    if (!file) return;
    void job.run(
      { tool: 'Fill PDF form', steps: [step('pdf.forms', flatten ? 'Fill and flatten form' : 'Fill form', { fields: fields?.length ?? 0, flatten })], inputs: [{ name: file.name, data: file }] },
      async (report) => {
        report(0.3, 'Filling the form…');
        const { fillFormFields } = await import('../../engine/pdf/pdfPageOps');
        const out = await fillFormFields(await bytesOf(file), values, { flatten });
        return [{ name: `${baseName(file.name)}-${flatten ? 'flattened' : 'filled'}.pdf`, blob: toBlob(out) }];
      }
    );
  };

  const set = (name: string, v: string | boolean) => setValues((cur) => ({ ...cur, [name]: v }));

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<FormInput className="w-5 h-5 text-indigo-400" />}
        title="Fill & flatten forms"
        description="Fill in the fields of an interactive PDF form, then keep it editable or flatten it so the answers become part of the page."
      />
      {!file ? (
        <Drop onFiles={(f) => void choose(f)} title="Drop a PDF form" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} detail={fields ? `${fields.length} field${fields.length === 1 ? '' : 's'}` : undefined} onRemove={() => void choose([])} />
          {fields && fields.length === 0 && (
            <p className="text-xs text-zinc-400">This PDF has no fillable fields. To write on it anyway, use Edit PDF.</p>
          )}
          {fields && fields.length > 0 && (
            <>
              <Panel title="Fields">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[28rem] overflow-auto pr-1">
                  {fields.map((f) => {
                    const v = values[f.name];
                    if (f.type === 'checkbox') return <Toggle key={f.name} checked={v === true} onChange={(on) => set(f.name, on)} label={f.name} />;
                    if (f.type === 'dropdown' || f.type === 'radio' || f.type === 'list') {
                      return (
                        <Field key={f.name} label={f.name}>
                          <select value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} className={inputClass}>
                            <option value="">—</option>
                            {f.options?.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </Field>
                      );
                    }
                    if (f.type === 'other') return null;
                    return (
                      <Field key={f.name} label={f.name}>
                        {f.multiline ? (
                          <textarea value={String(v ?? '')} rows={3} onChange={(e) => set(f.name, e.target.value)} className={inputClass} />
                        ) : (
                          <input value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} className={inputClass} />
                        )}
                      </Field>
                    );
                  })}
                </div>
              </Panel>
              <Toggle checked={flatten} onChange={setFlatten} label="Flatten the form" hint="The answers are drawn onto the page and the fields are removed, so nobody can change them." />
              <RunButton onClick={run} busy={job.busy} icon={<FormInput className="w-4 h-4" />}>
                Save filled form
              </RunButton>
            </>
          )}
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default PdfForms;
