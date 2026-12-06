import React from 'react';
import { ArrowRight, TrendingDown, TrendingUp } from 'lucide-react';
import { formatBytes } from '../../../utils/fileUtils';

/** "4.2 MB → 680 KB (−84%)". Smaller is highlighted; larger is shown plainly. */
export const SizeDelta: React.FC<{ before: number; after: number; className?: string }> = ({ before, after, className = '' }) => {
  if (!(before > 0) || !(after >= 0)) return null;
  const change = (after - before) / before;
  const pct = Math.round(Math.abs(change) * 100);
  const smaller = after < before && pct >= 1;
  const larger = after > before && pct >= 1;
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums ${className}`}>
      <span className="text-zinc-500">{formatBytes(before)}</span>
      <ArrowRight className="w-3 h-3 text-zinc-600" aria-hidden="true" />
      <span className="text-zinc-200">{formatBytes(after)}</span>
      {smaller && (
        <span className="animate-pop-in inline-flex items-center gap-0.5 px-1.5 py-px rounded-none bg-accent-soft text-accent font-semibold">
          <TrendingDown className="w-3 h-3" aria-hidden="true" />−{pct}%
        </span>
      )}
      {larger && (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-px rounded-none bg-zinc-800 text-zinc-400">
          <TrendingUp className="w-3 h-3" aria-hidden="true" />+{pct}%
        </span>
      )}
    </span>
  );
};
