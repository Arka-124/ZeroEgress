import React, { useState } from 'react';
import { useEscapeKey } from '../ui/useEscapeKey';
import { FileSignature, X } from 'lucide-react';
import { DEFAULT_NAMING, applyNaming, loadNaming, saveNaming, type NamingRules } from '../../utils/naming';
import { toast } from '../ui/toast/toast';

const SAMPLES = ['Scan 12 Mar.pdf', 'IMG_2041.JPG', 'Résumé (final).docx'];
const TOKENS = ['{name}', '{date}', '{time}', '{n}', '{ext}'];

/** Settings for how downloaded files are named, with a live preview. */
export const NamingRulesDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useEscapeKey(true, onClose);
  const [rules, setRules] = useState<NamingRules>(loadNaming);
  const [now] = useState(() => new Date());
  const set = (p: Partial<NamingRules>) => setRules((r) => ({ ...r, ...p }));

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-zinc-950/55 p-4" onClick={(e) => e.target === e.currentTarget && onClose()} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="naming-title"
        className="glass glass-strong animate-pop-in w-full max-w-lg rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent">
              <FileSignature className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 id="naming-title" className="text-base font-semibold text-zinc-100">Output file names</h2>
              <p className="text-xs text-zinc-400">Applied to every file you download, and to files inside ZIPs.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-zinc-400">Template</span>
          <input
            autoFocus
            value={rules.template}
            onChange={(e) => set({ template: e.target.value })}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-accent focus:outline-none"
            spellCheck={false}
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {TOKENS.map((t) => (
            <button key={t} type="button" onClick={() => set({ template: `${rules.template}${t}` })} className="rounded-md border border-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-accent/50 cursor-pointer">
              {t}
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ['lowercase', 'lowercase'],
              ['dashes', 'spaces → dashes'],
              ['plain', 'plain letters only'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 rounded-lg border border-zinc-800 px-2.5 py-2 text-xs text-zinc-300 cursor-pointer">
              <input type="checkbox" checked={rules[key]} onChange={(e) => set({ [key]: e.target.checked })} className="accent-teal-500" />
              {label}
            </label>
          ))}
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-3 space-y-1.5" aria-live="polite">
          <p className="text-[11px] text-zinc-500">Preview</p>
          {SAMPLES.map((s, i) => (
            <p key={s} className="flex items-center gap-2 font-mono text-xs">
              <span className="truncate text-zinc-500">{s}</span>
              <span className="text-zinc-600">→</span>
              <span className="truncate text-zinc-100">{applyNaming(s, rules, { n: i + 1, now })}</span>
            </p>
          ))}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => setRules(DEFAULT_NAMING)} className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer">
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              saveNaming(rules);
              toast('Naming rules saved for this device.', 'ok');
              onClose();
            }}
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-[var(--ze-accent-contrast)] hover:opacity-90 cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
