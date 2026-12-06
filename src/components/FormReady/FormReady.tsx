import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileBadge2, Info, X } from 'lucide-react';
import { Dropzone } from '../ui/Dropzone';
import { Button } from '../ui/Button';
import { ToolHeader, inputClass } from '../PdfSuite/kit';
import { BeforeAfter } from '../ui/motion/BeforeAfter';
import { NextSteps } from '../Navigator/NextSteps';
import { listenForFiles } from '../../navigation/intake';
import { downloadBlob, formatBytes } from '../../utils/fileUtils';
import { FORM_PRESETS, PRESET_GROUPS, describePreset, type FormPreset } from '../../engine/forms/formPresets';
import type { FitResult } from '../../engine/forms/fitToForm';
import { beginReceipt } from '../../navigation/printReceipt';

type Rules = Pick<FormPreset, 'width' | 'height' | 'squareMin' | 'squareMax' | 'minKB' | 'maxKB' | 'format' | 'kind'>;

interface Item {
  id: string;
  file: File;
  status: 'working' | 'done' | 'error';
  result?: FitResult;
  error?: string;
}

const KB = 1024;
const isImage = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name);

/** Where the result's size falls in the allowed window, as a small bar. */
const SizeWindow: React.FC<{ size: number; rules: Rules }> = ({ size, rules }) => {
  const max = rules.maxKB * KB;
  const min = (rules.minKB ?? 0) * KB;
  const scale = max * 1.25;
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  const ok = size <= max && size >= min;
  return (
    <div className="space-y-1" aria-label={`${formatBytes(size)}, allowed ${rules.minKB ? `${rules.minKB}–` : 'up to '}${rules.maxKB} KB`}>
      <div className="relative h-1.5 rounded-full bg-zinc-800">
        <div className="absolute inset-y-0 rounded-full bg-emerald-500/25" style={{ left: pct(min), width: `calc(${pct(max)} - ${pct(min)})` }} />
        <div className={`absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{ left: pct(size), transition: 'left 500ms var(--ze-ease-out)' }} />
      </div>
      <p className="flex justify-between text-[10px] font-mono text-zinc-500">
        <span>{rules.minKB ? `min ${rules.minKB} KB` : '0'}</span>
        <span className={ok ? 'text-emerald-300' : 'text-amber-300'}>{formatBytes(size)}</span>
        <span>max {rules.maxKB} KB</span>
      </p>
    </div>
  );
};

/**
 * Form-ready: pick the exam, visa or portal and drop a photo, signature or document.
 * It comes out at the exact pixel size, format and file-size window the form asks for.
 */
const FormReady: React.FC = () => {
  const [group, setGroup] = useState(PRESET_GROUPS[0]);
  const [preset, setPreset] = useState<FormPreset>(FORM_PRESETS[0]);
  const [rules, setRules] = useState<Rules>(FORM_PRESETS[0]);
  const [items, setItems] = useState<Item[]>([]);
  const runSeq = useRef(0);

  const process = useCallback((files: { id: string; file: File }[], r: Rules) => {
    const seq = ++runSeq.current;
    setItems((prev) => {
      const ids = new Set(files.map((f) => f.id));
      const kept = prev.filter((p) => !ids.has(p.id));
      return [...files.map((f) => ({ ...f, status: 'working' as const })), ...kept];
    });
    void import('../../engine/forms/fitToForm').then(async ({ fitToForm }) => {
      for (const f of files) {
        try {
          const receipt = beginReceipt('Form-ready photo & document', 'Fit to the form rules');
          const result = await fitToForm(f.file, r);
          if (seq !== runSeq.current) return; // rules changed meanwhile; a newer run is going
          setItems((prev) => prev.map((p) => (p.id === f.id ? { ...p, status: 'done', result } : p)));
          receipt.print([f.file], [{ name: result.name, data: result.blob }]);
        } catch (e) {
          setItems((prev) => prev.map((p) => (p.id === f.id ? { ...p, status: 'error', error: e instanceof Error ? e.message : String(e) } : p)));
        }
      }
    });
  }, []);

  const addFiles = useCallback((files: File[]) => process(files.map((file) => ({ id: crypto.randomUUID(), file })), rules), [process, rules]);
  useEffect(() => listenForFiles((e) => addFiles(e.detail)), [addFiles]);

  const applyRules = (r: Rules) => {
    setRules(r);
    if (items.length) process(items.map(({ id, file }) => ({ id, file })), r);
  };
  const choose = (p: FormPreset) => {
    setPreset(p);
    applyRules(p);
  };
  const num = (v: string) => (v.trim() === '' ? undefined : Math.max(1, Math.round(Number(v)) || 1));

  const inGroup = FORM_PRESETS.filter((p) => p.group === group);

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<FileBadge2 className="w-5 h-5 text-teal-400" />}
        title="Form-ready photos & documents"
        badge="exam · visa · portal"
        description="Pick the form, drop your photo, signature or document, and get a file at the exact size, format and KB limit it asks for. Done on this device."
      />

      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Form groups">
          {PRESET_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              onClick={() => setGroup(g)}
              className={`rounded-none px-3 py-1 text-xs transition-colors cursor-pointer ${group === g ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'}`}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
          {inGroup.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => choose(p)}
              aria-pressed={preset.id === p.id}
              className={`lift rounded-xl border p-3 text-left transition-colors cursor-pointer ${preset.id === p.id ? 'border-accent/60 bg-accent-soft' : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'}`}
            >
              <span className="block text-sm font-medium text-zinc-100">{p.label}</span>
              <span className="mt-0.5 block text-[11px] text-zinc-400">{describePreset(p)}</span>
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-3 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-500">Width px</span>
              <input inputMode="numeric" value={rules.width ?? ''} placeholder={rules.squareMin ? `${rules.squareMin}–${rules.squareMax}` : 'any'} onChange={(e) => applyRules({ ...rules, width: num(e.target.value), squareMin: undefined, squareMax: undefined })} className={inputClass} disabled={rules.format === 'pdf'} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-500">Height px</span>
              <input inputMode="numeric" value={rules.height ?? ''} placeholder={rules.squareMin ? 'square' : 'any'} onChange={(e) => applyRules({ ...rules, height: num(e.target.value), squareMin: undefined, squareMax: undefined })} className={inputClass} disabled={rules.format === 'pdf'} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-500">Min KB</span>
              <input inputMode="numeric" value={rules.minKB ?? ''} placeholder="none" onChange={(e) => applyRules({ ...rules, minKB: num(e.target.value) })} className={inputClass} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-500">Max KB</span>
              <input inputMode="numeric" value={rules.maxKB} onChange={(e) => applyRules({ ...rules, maxKB: num(e.target.value) ?? 1 })} className={inputClass} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-500">Save as</span>
              <select value={rules.format} onChange={(e) => applyRules({ ...rules, format: e.target.value as Rules['format'] })} className={inputClass}>
                <option value="jpg">JPG</option>
                <option value="pdf">PDF</option>
              </select>
            </label>
          </div>
          <p className="flex items-start gap-1.5 text-[11px] text-zinc-500">
            <Info className="mt-px h-3 w-3 shrink-0" />
            Limits change from year to year. Check these numbers against your official notice and edit them if they differ.
          </p>
        </div>
      </div>

      <Dropzone
        onFilesSelected={addFiles}
        accept="image/*,.pdf,application/pdf"
        title={`Drop files for: ${preset.label}`}
        subtitle="Photos, scans, signatures or PDFs"
        hint="Resized and compressed on this device"
      />

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((it) => (
            <li key={it.id} className="glass animate-flip-in rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-100" title={it.file.name}>{it.file.name}</p>
                  <p className="text-xs text-zinc-500">
                    {formatBytes(it.file.size)}
                    {it.result && <> → {it.result.name}{it.result.width ? ` · ${it.result.width}×${it.result.height}` : ''}</>}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {it.status === 'done' && it.result && (
                    <Button size="sm" variant="primary" onClick={() => downloadBlob(it.result!.blob, it.result!.name)}>
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                  )}
                  <button type="button" onClick={() => setItems((p) => p.filter((x) => x.id !== it.id))} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer" aria-label={`Remove ${it.file.name}`}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {it.status === 'working' && <div className="xray-scan h-10 rounded-lg bg-zinc-900/60 text-xs text-zinc-400 grid place-items-center">Fitting to the rules…</div>}
              {it.status === 'error' && <p className="text-xs text-rose-300">{it.error}</p>}
              {it.status === 'done' && it.result && (
                <>
                  <p className={`flex items-center gap-1.5 text-xs ${it.result.fits ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {it.result.fits ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    {it.result.fits ? 'Meets the size rules' : 'Could not fully meet the size rules'}
                  </p>
                  <SizeWindow size={it.result.blob.size} rules={rules} />
                  {it.result.notes.map((n) => (
                    <p key={n} className="text-[11px] text-zinc-400">{n}</p>
                  ))}
                  {rules.format === 'jpg' && isImage(it.file) && <BeforeAfter before={it.file} after={it.result.blob} />}
                  <NextSteps files={[new File([it.result.blob], it.result.name, { type: it.result.blob.type })]} exclude={['images:form']} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default FormReady;
