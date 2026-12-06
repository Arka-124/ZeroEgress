/**
 * Shared UI building blocks for the PDF Studio tools, in the app's zinc style.
 * Non-visual helpers (job runner, receipts, file helpers) live in jobKit.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, Lock, Package, ReceiptText, ShieldCheck, X } from 'lucide-react';
import { DESKTOP_APP_URL, DESKTOP_ONLY_TOOLS, desktopOnly } from '../../engine/webLimits';
import { Button } from '../ui/Button';
import { Dropzone } from '../ui/Dropzone';
import { downloadBlob, downloadZip, formatBytes } from '../../utils/fileUtils';
import { PDF_ACCEPT, downloadReceipt, type Job } from './jobKit';
import { SizeDelta } from '../ui/motion/SizeDelta';
import { celebrate } from '../ui/motion/feedback';
import { quickLookRef } from '../../navigation/quickLook';
import { TillSlip } from '../ui/motion/TillSlip';
import { SelfDestructTimer } from '../Privacy/SelfDestruct';
import { NextSteps } from '../Navigator/NextSteps';
import { useWindowProgress } from '../../utils/useWindowProgress';

/* ------------------------------------------------------------------ layout */

export const ToolHeader: React.FC<{ icon: React.ReactNode; title: string; description: string; badge?: string }> = ({
  icon,
  title,
  description,
  badge,
}) => (
  <div className="flex items-start gap-3 pb-4 border-b border-zinc-800/80">
    <div className="w-10 h-10 shrink-0 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">{icon}</div>
    <div className="min-w-0">
      <h2 className="text-lg font-semibold tracking-tight text-zinc-100 flex flex-wrap items-center gap-2">
        {title}
        {badge && (
          <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">{badge}</span>
        )}
      </h2>
      <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{description}</p>
    </div>
  </div>
);

export const Panel: React.FC<{ title?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  title,
  icon,
  children,
  className = '',
}) => (
  <div className={`p-4 rounded-lg bg-zinc-950/60 border border-zinc-800/80 space-y-3 ${className}`}>
    {title && (
      <p className="text-xs font-medium text-zinc-300 flex items-center gap-2">
        {icon}
        {title}
      </p>
    )}
    {children}
  </div>
);

export const inputClass =
  'w-full px-3 py-1.5 text-xs bg-zinc-900 border border-zinc-700 rounded-md text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500';

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="text-[11px] font-medium text-zinc-400">{label}</span>
    {children}
    {hint && <span className="block text-[10px] text-zinc-500 leading-snug">{hint}</span>}
  </label>
);

export function Choice<T extends string | number>({
  value,
  options,
  onChange,
  columns,
}: {
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  columns?: number;
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns ?? Math.min(options.length, 4)}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          title={o.hint}
          aria-pressed={value === o.value}
          className={`py-2 px-2 text-xs rounded-lg border text-center transition-all cursor-pointer ${
            value === o.value
              ? 'border-emerald-500 bg-emerald-950/40 text-emerald-300 font-semibold'
              : 'border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }> = ({ checked, onChange, label, hint }) => (
  <label className="flex items-start gap-2.5 cursor-pointer select-none">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-emerald-500" />
    <span>
      <span className="text-xs text-zinc-300">{label}</span>
      {hint && <span className="block text-[10px] text-zinc-500 leading-snug">{hint}</span>}
    </span>
  </label>
);

export const FileChip: React.FC<{ file: File; detail?: string; onRemove?: () => void }> = ({ file, detail, onRemove }) => (
  <div ref={quickLookRef(file)} className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-800 bg-zinc-900/60">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-9 h-9 shrink-0 rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center text-zinc-400">
        <FileText className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-zinc-200 truncate">{file.name}</p>
        <p className="text-[11px] text-zinc-500 font-mono">
          {formatBytes(file.size)}
          {detail ? ` · ${detail}` : ''}
        </p>
      </div>
    </div>
    {onRemove && (
      <button type="button" onClick={onRemove} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer" aria-label={`Remove ${file.name}`}>
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

export const Drop: React.FC<{ onFiles: (files: File[]) => void; accept?: string; multiple?: boolean; title: string; subtitle?: string }> = ({
  onFiles,
  accept = PDF_ACCEPT,
  multiple = false,
  title,
  subtitle = 'Files stay on this device — nothing is uploaded',
}) => <Dropzone onFilesSelected={onFiles} accept={accept} multiple={multiple} title={title} subtitle={subtitle} />;

export const RunButton: React.FC<{ onClick: () => void; disabled?: boolean; busy?: boolean; icon?: React.ReactNode; children: React.ReactNode }> = ({
  onClick,
  disabled,
  busy,
  icon,
  children,
}) => (
  <Button onClick={onClick} disabled={disabled || busy} loading={busy} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium border-0">
    {!busy && icon}
    {children}
  </Button>
);

/* ------------------------------------------------------------------ status & results */

export const ErrorNote: React.FC<{ message: string | null }> = ({ message }) =>
  message ? (
    <div role="alert" className="p-3 rounded-lg bg-red-950/30 border border-red-800/80 text-red-200 text-xs flex items-start gap-2.5">
      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-px" />
      <span className="leading-relaxed">{message}</span>
    </div>
  ) : null;

export const ProgressBar: React.FC<{ ratio: number; label: string }> = ({ ratio, label }) => {
  useWindowProgress(true, ratio);
  return (
  <div className="space-y-2" aria-live="polite">
    <div className="ze-label flex justify-between gap-3 text-zinc-400">
      <span className="truncate">{label}</span>
      <span className="text-zinc-100 tabular-nums">{Math.round(ratio * 100)}%</span>
    </div>
    {/* A redaction bar: ink blacks out the line as the job runs. */}
    <div className="ze-redact-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <div className="ze-redact-bar" style={{ width: `${Math.round(ratio * 100)}%` }} />
    </div>
  </div>
  );
};

const celebratedRuns = new WeakSet<object>();

/** Progress while running, the error if it failed, and downloads plus the receipt when done. */
export const JobStatus: React.FC<{ job: Job; zipName?: string; children?: React.ReactNode }> = ({ job, zipName = 'zeroegress-output.zip', children }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  // Every job prints its receipt: it shows by default, and can be folded away.
  const [hiddenFor, setHiddenFor] = useState<object | null>(null);
  const showSlip = !!job.receipt && hiddenFor !== job.receipt;
  const outputBytes = job.outputs.reduce((sum, o) => sum + o.blob.size, 0);

  // One celebration per finished run, even if this card unmounts and comes back
  // (outputs is a new array each run, so it identifies the run).
  useEffect(() => {
    if (job.busy || job.outputs.length === 0 || celebratedRuns.has(job.outputs)) return;
    celebratedRuns.add(job.outputs);
    const rect = cardRef.current?.getBoundingClientRect();
    celebrate({
      inputBytes: job.inputBytes,
      outputBytes: job.outputs.reduce((sum, o) => sum + o.blob.size, 0),
      origin: rect ? { x: rect.left + rect.width / 2, y: rect.top + 24 } : undefined,
    });
  }, [job.busy, job.outputs, job.inputBytes]);

  if (job.busy) return <ProgressBar ratio={job.progress} label={job.label} />;
  return (
    <>
      <ErrorNote message={job.error} />
      {job.outputs.length > 0 && (
        <div ref={cardRef} className="animate-flip-in p-4 rounded-xl border border-emerald-900/60 bg-emerald-950/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-emerald-300 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              {job.outputs.length === 1 ? 'Your file is ready' : `${job.outputs.length} files are ready`}
            </p>
            {job.inputBytes > 0 && <SizeDelta before={job.inputBytes} after={outputBytes} />}
            <SelfDestructTimer run={job.outputs} onExpire={job.reset} />
            {job.receipt && (
              <span
                className={`flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded border ${
                  job.receipt.network.externalRequests === 0
                    ? 'border-emerald-800/70 text-emerald-300 bg-emerald-950/40'
                    : 'border-amber-800/70 text-amber-300 bg-amber-950/40'
                }`}
                title="Requests to other hosts recorded by the network auditor while this job ran"
              >
                <ShieldCheck className="w-3 h-3" />
                {job.receipt.network.externalRequests === 0
                  ? '0 network requests during this job'
                  : `${job.receipt.network.externalRequests} outside requests seen (not from this tool's data)`}
              </span>
            )}
          </div>
          {children}
          <ul className="space-y-1.5">
            {job.outputs.map((o, i) => (
              <li key={o.name} ref={quickLookRef(o.blob, o.name)} style={{ animationDelay: `${120 + Math.min(i, 6) * 45}ms` }} className="animate-queue-in flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-zinc-950/60 border border-zinc-800/80">
                <span className="text-xs text-zinc-200 truncate">{o.name}</span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-zinc-500">{formatBytes(o.blob.size)}</span>
                  <Button size="sm" onClick={() => downloadBlob(o.blob, o.name)} className="bg-emerald-600 hover:bg-emerald-500 text-white border-0 h-7">
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {job.outputs.length > 1 && (
              <Button size="sm" variant="outline" onClick={() => void downloadZip(job.outputs, zipName)}>
                <Package className="w-3.5 h-3.5" />
                Download all (ZIP)
              </Button>
            )}
            {job.receipt && (
              <Button
                size="sm"
                variant="outline"
                aria-expanded={showSlip}
                onClick={() => setHiddenFor(showSlip ? job.receipt : null)}
                title="See what happened in this run: files in and out, their fingerprints, and the network check"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                {showSlip ? 'Hide receipt' : 'View receipt'}
              </Button>
            )}
            {job.receipt && desktopOnly('receipts') && (
              <a
                href={DESKTOP_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                title={DESKTOP_ONLY_TOOLS.receipts.pitch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-dashed border-amber-900/60 text-xs text-amber-300/80 hover:text-amber-200"
              >
                <Lock className="w-3 h-3" />
                Processing receipt: desktop app
              </a>
            )}
            {job.receipt && !desktopOnly('receipts') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => downloadReceipt(job.receipt!)}
                title="A JSON record with the SHA-256 of every input and output, the settings used and the network audit. Check it later under Workflows → Verify a receipt."
              >
                <Download className="w-3.5 h-3.5" />
                Save receipt (JSON)
              </Button>
            )}
          </div>
          <NextSteps files={job.outputs.map((o) => new File([o.blob], o.name, { type: o.blob.type }))} excludeTitle={job.receipt?.tool} />
          {showSlip && job.receipt && <TillSlip receipt={job.receipt} />}
        </div>
      )}
    </>
  );
};
