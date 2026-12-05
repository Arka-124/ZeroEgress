import React, { useEffect, useState } from 'react';
import { Timer, Pin } from 'lucide-react';
import { PREFS_EVENT, getSelfDestructMinutes } from '../../navigation/prefs';
import { toast } from '../ui/toast/toast';

// Keyed by the run (its outputs array), so a card that unmounts and comes back keeps its clock.
const startedAt = new WeakMap<object, number>();
const keptRuns = new WeakSet<object>();
const expiredRuns = new WeakSet<object>();

function startOf(run: object): number {
  let t = startedAt.get(run);
  if (t === undefined) {
    t = Date.now();
    startedAt.set(run, t);
  }
  return t;
}

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * When self-destruct is on, results wipe themselves after the chosen time.
 * Shows a countdown ring and a Keep button; does nothing when the setting is off.
 */
export const SelfDestructTimer: React.FC<{ run: object; onExpire: () => void; what?: string }> = ({ run, onExpire, what = 'Results' }) => {
  const [minutes, setMinutes] = useState(getSelfDestructMinutes);
  const [now, setNow] = useState(() => Date.now());
  const [, setKeptTick] = useState(0);
  const kept = keptRuns.has(run);
  const total = minutes * 60_000;
  const left = minutes ? Math.max(0, startOf(run) + total - now) : total;
  const expired = minutes > 0 && !kept && left === 0;

  useEffect(() => {
    const sync = () => setMinutes(getSelfDestructMinutes());
    window.addEventListener(PREFS_EVENT, sync);
    return () => window.removeEventListener(PREFS_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!minutes || kept) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [minutes, kept, run]);

  useEffect(() => {
    if (!expired || expiredRuns.has(run)) return;
    expiredRuns.add(run);
    onExpire();
    toast(`${what} self-destructed after ${minutes} min. Nothing is left on this page.`, 'ok');
  }, [expired, run, onExpire, what, minutes]);

  if (!minutes) return null;
  if (kept) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400" title="Self-destruct is off for these results">
        <Pin className="h-3 w-3" />
        Kept
      </span>
    );
  }

  const size = 22;
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  const urgent = left < 60_000;
  return (
    <span className="inline-flex items-center gap-1.5" title={`${what} wipe themselves when the ring runs out`}>
      <span className="relative grid place-items-center" style={{ width: size, height: size }} aria-hidden="true">
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-zinc-800)" strokeWidth={3} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={urgent ? 'var(--color-amber-400)' : 'var(--ze-accent)'}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - left / total)}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
        <Timer className={`absolute h-2.5 w-2.5 ${urgent ? 'text-amber-400' : 'text-zinc-400'}`} />
      </span>
      <span className={`font-mono text-[10px] tabular-nums ${urgent ? 'text-amber-300' : 'text-zinc-400'}`} role="timer" aria-label={`Wipes in ${fmt(left)}`}>
        {fmt(left)}
      </span>
      <button
        type="button"
        onClick={() => {
          keptRuns.add(run);
          setKeptTick((n) => n + 1);
        }}
        className="rounded-md border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100 cursor-pointer"
      >
        Keep
      </button>
    </span>
  );
};
