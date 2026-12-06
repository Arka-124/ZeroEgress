import React from 'react';
import { useWindowProgress } from '../../../utils/useWindowProgress';

/** Compact progress (0–100): a short redaction bar with the number beside it. */
export const ProgressRing: React.FC<{ value: number; size?: number; className?: string }> = ({ value, size = 30, className = '' }) => {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  useWindowProgress(pct < 100, pct / 100);
  // The Portal look: a short redaction bar (ink blacking out a line) with the number beside it.
  return (
    <span
      className={`inline-flex items-center gap-2 shrink-0 ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <span className="ze-redact-track block" style={{ width: size * 1.6 }} aria-hidden="true">
        <span className="ze-redact-bar block" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-[10px] font-mono tabular-nums text-zinc-300">{pct}%</span>
    </span>
  );
};
