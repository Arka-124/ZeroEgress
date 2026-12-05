import React from 'react';
import { Check } from 'lucide-react';
import type { RedactionMatch } from '../../engine/pdf/pdfRedact';

const STRIPS = 7;
const SHOWN = 6;

/**
 * Plays back what verified redaction did: each match is blacked out, shredded into strips
 * that fall away, and ticked once the read-back confirmed it is gone.
 */
export const RedactionShredder: React.FC<{ matches: RedactionMatch[] }> = ({ matches }) => {
  const shown = matches.slice(0, SHOWN);
  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3" aria-label={`${matches.length} matches shredded and verified gone`}>
      <ul className="space-y-1.5">
        {shown.map((m, i) => (
          <li key={`${m.page}-${i}`} className="flex items-center gap-2 text-xs" style={{ '--d': `${i * 180}ms` } as React.CSSProperties}>
            <span className="w-9 shrink-0 font-mono text-[10px] text-zinc-500">p{m.page}</span>
            <span className="shred-row">
              <span className="shred-text">{m.text}</span>
              <span className="shred-bar" aria-hidden="true" />
              {Array.from({ length: STRIPS }, (_, s) => (
                <span
                  key={s}
                  className="shred-strip"
                  aria-hidden="true"
                  style={{ left: `${(s / STRIPS) * 100}%`, width: `${100 / STRIPS + 0.5}%`, '--r': `${(s % 2 ? 1 : -1) * (6 + ((s * 7) % 11))}deg`, '--y': `${18 + ((s * 13) % 14)}px` } as React.CSSProperties}
                />
              ))}
            </span>
            <span className="shred-ok inline-flex items-center gap-1 text-[10px] text-emerald-400">
              <Check className="h-3 w-3" />
              {m.label}
            </span>
          </li>
        ))}
      </ul>
      {matches.length > SHOWN && <p className="mt-1.5 pl-11 text-[11px] text-zinc-500">+ {matches.length - SHOWN} more</p>}
    </div>
  );
};
