import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';
import { networkAuditor, type AuditEvent, type NetworkAuditReport } from '../../utils/networkAuditor';
import { formatBytes } from '../../utils/fileUtils';

const KIND_LABEL: Record<AuditEvent['kind'], string> = {
  fetch: 'fetch',
  xhr: 'xhr',
  worker: 'worker',
  websocket: 'socket',
  beacon: 'beacon',
  blocked: 'refused',
};

const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Header badge with the live count of bytes that left this device (it should read 0),
 * and a dropdown log of every request the page made: local loads in grey, anything
 * aimed elsewhere in amber, and requests the security policy refused in red.
 */
export const EgressTripwire: React.FC<{ onOpenAudit?: () => void }> = ({ onOpenAudit }) => {
  const [report, setReport] = useState<NetworkAuditReport>(() => networkAuditor.getReport());
  const [events, setEvents] = useState<AuditEvent[]>(() => networkAuditor.getEvents());
  const [blocked, setBlocked] = useState(() => networkAuditor.getBlockedCount());
  const [open, setOpen] = useState(false);
  const [pulse, setPulse] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      networkAuditor.subscribe((r) => {
        setReport(r);
        setEvents(networkAuditor.getEvents());
        setBlocked(networkAuditor.getBlockedCount());
        setPulse((p) => p + 1);
      }),
    []
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const clean = report.externalEgressCount === 0 && report.externalBytesSent === 0;
  const Icon = clean ? ShieldCheck : ShieldAlert;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        data-tour="privacy"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`group flex items-center gap-2 px-3 py-1 rounded-full border transition-all cursor-pointer active:scale-95 ${
          clean
            ? 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-accent/40'
            : 'border-amber-800/70 bg-amber-950/40 hover:bg-amber-950/60'
        }`}
        title="Live network tripwire: what this page sent and where"
      >
        <span className="relative flex h-2 w-2">
          <span key={pulse} className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping-once ${clean ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          <span className={`relative inline-flex rounded-full h-2 w-2 ${clean ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        </span>
        <span className="whitespace-nowrap text-[11px] font-mono tabular-nums text-zinc-300 group-hover:text-zinc-100 tracking-tight">
          {formatBytes(report.externalBytesSent, 0).replace(/^0 Bytes$/, '0 bytes')} sent
          <span className="hidden lg:inline text-zinc-500"> · {blocked > 0 ? `${blocked} blocked` : `${report.externalEgressCount} out`}</span>
        </span>
        <Icon className={`w-3.5 h-3.5 ${clean ? 'text-emerald-400' : 'text-amber-400'}`} />
      </button>

      {open && (
        <GlassPanel
          variant="strong"
          className="animate-pop-in absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[min(92vw,420px)] rounded-2xl p-3 z-50 origin-top"
          role="dialog"
          aria-label="Network tripwire"
        >
          <div className="flex items-center gap-2 px-1 pb-2">
            <ShieldCheck className="w-4 h-4 text-accent" />
            <h2 className="font-display text-sm font-semibold text-zinc-100">Network tripwire</h2>
            <span className="ml-auto text-[10px] font-mono text-zinc-500">live</span>
          </div>

          <dl className="grid grid-cols-4 gap-1.5 pb-3">
            {[
              ['Sent out', formatBytes(report.externalBytesSent, 0), clean],
              ['Attempts out', String(report.externalEgressCount), report.externalEgressCount === 0],
              ['Refused', String(blocked), true],
              ['Local loads', String(report.localFetchCount), true],
            ].map(([label, value, ok]) => (
              <div key={label as string} className="rounded-lg bg-zinc-900/60 border border-zinc-800/80 px-2 py-1.5">
                <dt className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</dt>
                <dd className={`text-sm font-mono tabular-nums ${ok ? 'text-zinc-100' : 'text-amber-300'}`}>{value}</dd>
              </div>
            ))}
          </dl>

          <ul className="max-h-60 overflow-y-auto space-y-1 pr-1" aria-live="polite">
            {events.length === 0 && (
              <li className="px-2 py-6 text-center text-xs text-zinc-500">No requests yet. Your files are processed right here.</li>
            )}
            {events.map((e) => (
              <li
                key={e.id}
                className={`animate-queue-in flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] font-mono ${
                  e.kind === 'blocked' ? 'bg-red-950/40 text-red-300' : e.external ? 'bg-amber-950/40 text-amber-200' : 'text-zinc-400'
                }`}
              >
                {e.kind === 'blocked' ? <ShieldX className="w-3 h-3 shrink-0" /> : <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${e.external ? 'bg-amber-400' : 'bg-zinc-600'}`} />}
                <span className="w-12 shrink-0 text-zinc-500">{KIND_LABEL[e.kind]}</span>
                <span className="flex-1 min-w-0 truncate" title={e.target}>
                  {e.target}
                </span>
                <span className="shrink-0 text-zinc-600">{e.external ? (e.kind === 'blocked' ? 'blocked' : 'external') : 'local'}</span>
                <span className="shrink-0 text-zinc-600 hidden sm:inline">{timeOf(e.at)}</span>
              </li>
            ))}
          </ul>

          <p className="px-1 pt-2 text-[10px] leading-relaxed text-zinc-500">
            Local loads are the app's own code and workers. The security policy refuses anything aimed at another site, and refusals show in red.
          </p>
          {onOpenAudit && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAudit();
              }}
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/60 cursor-pointer"
            >
              Open the full network audit
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </GlassPanel>
      )}
    </div>
  );
};
