import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScanSearch, Sparkles, Download, X, Check, Wrench, ArrowRight, ShieldCheck, Lightbulb, LightbulbOff } from 'lucide-react';
import { Dropzone } from '../ui/Dropzone';
import { Button } from '../ui/Button';
import { listenForFiles } from '../../navigation/intake.ts';
import { formatBytes, downloadBlob } from '../../utils/fileUtils';
import { confettiBurst } from '../ui/motion/feedback.ts';
import { xrayFile, cleanFile, scoreLabel, type XrayFinding, type XrayReport } from '../../engine/xray/fileXray.ts';
import { beginReceipt } from '../../navigation/printReceipt';

interface XrayItem {
  id: string;
  file: File;
  status: 'scanning' | 'ready' | 'cleaning' | 'cleaned' | 'error';
  report?: XrayReport;
  clean?: { file: File; report: XrayReport };
  error?: string;
}

const SEVERITY_STYLE: Record<XrayFinding['severity'], { dot: string; text: string; label: string }> = {
  high: { dot: 'bg-rose-400', text: 'text-rose-300', label: 'High' },
  medium: { dot: 'bg-amber-400', text: 'text-amber-300', label: 'Medium' },
  low: { dot: 'bg-zinc-500', text: 'text-zinc-400', label: 'Low' },
};

function scoreColor(score: number): string {
  if (score === 0) return 'var(--color-emerald-400)';
  if (score < 25) return 'var(--color-teal-400)';
  if (score < 60) return 'var(--color-amber-400)';
  return 'var(--color-rose-400)';
}

const LeakGauge: React.FC<{ score: number; label: string; size?: number }> = ({ score, label, size = 84 }) => {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center shrink-0" style={{ width: size, height: size }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label={`Leak score ${score} of 100`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-zinc-800)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={scoreColor(score)}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(score, 2) / 100)}
          style={{ transition: 'stroke-dashoffset 700ms var(--ze-ease-out), stroke 400ms' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center leading-none">
        <span className="text-xl font-semibold tabular-nums text-zinc-100">{score}</span>
        <span className="mt-1 text-[9px] uppercase tracking-wider text-zinc-500">{label}</span>
      </div>
    </div>
  );
};

const FindingRow: React.FC<{ f: XrayFinding; index: number; removed?: boolean }> = ({ f, index, removed }) => {
  const s = SEVERITY_STYLE[f.severity];
  return (
    <li className="animate-queue-in flex gap-3 py-2.5" style={{ animationDelay: `${index * 45}ms` }}>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${removed ? 'bg-emerald-400' : s.dot}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-medium ${removed ? 'text-zinc-500 line-through decoration-emerald-400/70' : 'text-zinc-100'}`}>{f.title}</span>
          {removed ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400"><Check className="h-3 w-3" />Removed</span>
          ) : (
            <>
              <span className={`text-[10px] font-mono uppercase ${s.text}`}>{s.label}</span>
              {!f.cleanable && (
                <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 px-1.5 py-px text-[10px] text-zinc-400" title="Clean it can't remove this without changing what the document says">
                  <Wrench className="h-2.5 w-2.5" />Fix by hand
                </span>
              )}
            </>
          )}
        </div>
        {/* The leaked value is "invisible ink": the UV lamp makes it glow. */}
        {!removed && (
          <p className="mt-1 text-xs leading-relaxed break-words">
            <span className="ze-uv-ink">{f.detail}</span>
          </p>
        )}
      </div>
    </li>
  );
};

const XrayCard: React.FC<{ item: XrayItem; onClean: () => void; onRemove: () => void }> = ({ item, onClean, onRemove }) => {
  const { file, report, clean, status } = item;
  const shown = clean?.report ?? report;
  const removed = clean && report ? report.findings.filter((f) => !clean.report.findings.some((g) => g.id === f.id)) : [];

  return (
    <div data-xray-id={item.id} className={`glass rounded-2xl p-4 sm:p-5 animate-flip-in ${status === 'scanning' || status === 'cleaning' ? 'xray-scan' : ''}`}>
      <div className="flex items-start gap-4">
        {shown ? (
          <LeakGauge score={shown.score} label={scoreLabel(shown.score)} />
        ) : (
          <div className="grid h-[84px] w-[84px] shrink-0 place-items-center rounded-full border-[7px] border-zinc-800">
            <ScanSearch className="h-6 w-6 text-zinc-500 animate-pulse" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-zinc-100" title={file.name}>{file.name}</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {report?.format ?? '…'} · {formatBytes(file.size)}
                {clean && <> <ArrowRight className="inline h-3 w-3" /> {formatBytes(clean.file.size)}</>}
              </p>
            </div>
            <button type="button" onClick={onRemove} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer" aria-label={`Remove ${file.name}`}>
              <X className="h-4 w-4" />
            </button>
          </div>

          {status === 'scanning' && <p className="mt-3 text-xs text-zinc-400">Looking inside…</p>}
          {status === 'error' && <p className="mt-3 text-xs text-rose-300">{item.error}</p>}

          {shown && (
            <>
              {clean && report && (
                <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 animate-pop-in">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Leak score {report.score} <ArrowRight className="h-3 w-3" /> {clean.report.score}
                </p>
              )}
              {shown.findings.length === 0 && removed.length === 0 ? (
                <p className="mt-3 text-sm text-emerald-300">
                  {report?.kind === 'other' ? `Nothing ZeroEgress knows how to inspect in a ${report.format} file yet.` : 'Nothing hidden found. This file is safe to share as it is.'}
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-zinc-800/70">
                  {removed.map((f, i) => <FindingRow key={`r-${f.id}`} f={f} index={i} removed />)}
                  {shown.findings.map((f, i) => <FindingRow key={f.id} f={f} index={removed.length + i} />)}
                </ul>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!clean && report?.cleanable && (
                  <Button variant="primary" size="sm" onClick={onClean} disabled={status === 'cleaning'}>
                    <Sparkles className="h-3.5 w-3.5" />
                    {status === 'cleaning' ? 'Cleaning…' : 'Clean it'}
                  </Button>
                )}
                {clean && (
                  <Button variant="primary" size="sm" onClick={() => downloadBlob(clean.file, clean.file.name)}>
                    <Download className="h-3.5 w-3.5" />
                    Download clean copy
                  </Button>
                )}
                {shown.findings.some((f) => !f.cleanable) && (
                  <span className="text-[11px] text-zinc-500">Items marked "Fix by hand" are part of the content, so they are left for you to decide.</span>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const FileXray: React.FC = () => {
  const [items, setItems] = useState<XrayItem[]>([]);
  // The UV lamp: off, the leaked values are invisible ink; on, they glow. It switches itself
  // on when the first scan finishes, unless you have already flipped it yourself.
  const [uv, setUv] = useState(false);
  const touched = useRef(false);
  const lampOn = () => {
    if (!touched.current) window.setTimeout(() => setUv(true), 350);
  };

  const patch = (id: string, p: Partial<XrayItem>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...p } : i)));

  const addFiles = useCallback((files: File[]) => {
    const fresh = files.map((file) => ({ id: crypto.randomUUID(), file, status: 'scanning' as const }));
    setItems((prev) => [...fresh, ...prev]);
    for (const it of fresh) {
      // A short minimum keeps the scan sweep readable instead of a flash.
      Promise.all([xrayFile(it.file), new Promise((r) => setTimeout(r, 650))])
        .then(([report]) => {
          patch(it.id, { status: 'ready', report });
          if (report.findings.length > 0) lampOn();
        })
        .catch((e: unknown) => patch(it.id, { status: 'error', error: `Couldn't read this file: ${e instanceof Error ? e.message : String(e)}` }));
    }
    // lampOn only reads a ref and sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => listenForFiles((e) => addFiles(e.detail)), [addFiles]);

  const cleanItem = async (item: XrayItem, origin?: { x: number; y: number }) => {
    if (!item.report) return;
    patch(item.id, { status: 'cleaning' });
    const receipt = beginReceipt('File X-Ray', 'Clean what the file leaks');
    try {
      const file = await cleanFile(item.file, item.report);
      receipt.print([item.file], [{ name: file.name, data: file }]);
      const report = await xrayFile(file);
      patch(item.id, { status: 'cleaned', clean: { file, report } });
      if (report.score === 0 && origin) confettiBurst(origin.x, origin.y, 28);
    } catch (e) {
      patch(item.id, { status: 'error', error: `Cleaning failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  return (
    <div className={`space-y-5 ${uv ? 'ze-uv-on' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="ze-label text-accent">X-Ray · {items.length} {items.length === 1 ? 'file' : 'files'} on this device</p>
          <h2 className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] text-zinc-100">
            See what a file <span className="bg-[var(--ze-ink)] px-2 text-[var(--ze-paper)]">leaks.</span>
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">Location, names, old versions, scripts and personal numbers. Switch on the UV lamp to read what is hidden, then clean it in one click.</p>
        </div>
        <button
          type="button"
          aria-pressed={uv}
          onClick={() => {
            touched.current = true;
            setUv((v) => !v);
          }}
          className={`ze-uv-lamp h-11 px-4 inline-flex items-center gap-2 text-sm font-semibold cursor-pointer ${uv ? 'ze-uv-lamp-on' : ''}`}
        >
          {uv ? <Lightbulb className="h-4 w-4" /> : <LightbulbOff className="h-4 w-4" />}
          {uv ? 'Switch the UV lamp off' : 'Switch the UV lamp on'}
        </button>
      </div>

      <Dropzone
        onFilesSelected={addFiles}
        title="Drop any file to X-ray it"
        subtitle="Photos, PDFs, Word, Excel, PowerPoint and phone videos"
        hint="Scanned on this device · nothing is uploaded"
      />

      {items.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => (
            <XrayCard
              key={item.id}
              item={item}
              onClean={() => {
                const el = document.querySelector(`[data-xray-id="${item.id}"]`);
                const r = el?.getBoundingClientRect();
                void cleanItem(item, r ? { x: r.left + 42, y: r.top + 42 } : undefined);
              }}
              onRemove={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default FileXray;
