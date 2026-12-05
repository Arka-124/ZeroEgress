import React from 'react';
import type { ParamValue, StepParam } from '../../engine/workflow/workflow';
import { Field, Toggle, inputClass } from '../PdfSuite/kit';

/** Form fields generated from a workflow step's parameter list. */
export const ParamForm: React.FC<{ params: StepParam[]; values: Record<string, ParamValue>; onChange: (key: string, value: ParamValue) => void }> = ({
  params,
  values,
  onChange,
}) => {
  if (!params.length) return <p className="text-[11px] text-zinc-500">No settings.</p>;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {params.map((p) => {
        const v = values[p.key] ?? p.default;
        if (p.type === 'boolean') {
          return <Toggle key={p.key} checked={v === true} onChange={(on) => onChange(p.key, on)} label={p.label} hint={p.help} />;
        }
        return (
          <Field key={p.key} label={p.label} hint={p.help ?? (p.type === 'password' ? 'Not saved with the recipe; enter it each time.' : undefined)}>
            {p.type === 'select' ? (
              <select value={String(v)} onChange={(e) => onChange(p.key, e.target.value)} className={inputClass}>
                {p.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={p.type === 'number' ? 'number' : p.type === 'password' ? 'password' : 'text'}
                autoComplete={p.type === 'password' ? 'new-password' : 'off'}
                min={p.min}
                max={p.max}
                value={String(v)}
                onChange={(e) => onChange(p.key, p.type === 'number' ? Number(e.target.value) : e.target.value)}
                className={inputClass}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
};
