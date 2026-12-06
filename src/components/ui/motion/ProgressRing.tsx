import React from 'react';
import { useWindowProgress } from '../../../utils/useWindowProgress';

/** Compact circular progress (0–100) with the number in the middle. */
export const ProgressRing: React.FC<{ value: number; size?: number; className?: string }> = ({ value, size = 30, className = '' }) => {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  useWindowProgress(pct < 100, pct / 100);
  const stroke = 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span
      className={`relative inline-grid place-items-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-zinc-800)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--ze-accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: 'stroke-dashoffset 200ms var(--ze-ease-out)' }}
        />
      </svg>
      <span className="absolute text-[9px] font-mono tabular-nums text-zinc-300">{pct}</span>
    </span>
  );
};
