import React from 'react';
import type { ProcessingReceipt } from '../../../engine/workflow/receipt';
import { formatBytes } from '../../../utils/fileUtils';

type Line = { left: string; right?: string; strong?: boolean } | 'rule';

const short = (hash: string) => `${hash.slice(0, 8)}…${hash.slice(-4)}`;
const clip = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * A processing receipt printed like a shop till slip: lines feed out one by one and
 * the run is stamped at the end. Purely a view of the receipt; the JSON is the record.
 */
export const TillSlip: React.FC<{ receipt: ProcessingReceipt }> = ({ receipt }) => {
  const when = new Date(receipt.finishedAt);
  const out = receipt.network.externalRequests;
  const lines: Line[] = [
    { left: 'ZEROEGRESS', strong: true },
    { left: 'processing receipt' },
    'rule',
    { left: receipt.tool.toUpperCase(), strong: true },
    { left: when.toLocaleDateString(), right: when.toLocaleTimeString() },
    'rule',
    ...receipt.inputs.slice(0, 4).map((f) => ({ left: `IN  ${clip(f.name)}`, right: formatBytes(f.size, 1) })),
    ...(receipt.inputs.length > 4 ? [{ left: `    + ${receipt.inputs.length - 4} more` }] : []),
    ...receipt.outputs.slice(0, 4).map((f) => ({ left: `OUT ${clip(f.name)}`, right: formatBytes(f.size, 1) })),
    ...(receipt.outputs.length > 4 ? [{ left: `    + ${receipt.outputs.length - 4} more` }] : []),
    'rule',
    ...receipt.steps.slice(0, 3).map((s) => ({ left: `· ${clip(s.label, 30)}` })),
    { left: 'TIME', right: `${(receipt.durationMs / 1000).toFixed(2)} s` },
    { left: 'NETWORK', right: out === 0 ? '0 requests' : `${out} seen` },
    'rule',
    ...receipt.outputs.slice(0, 2).map((f) => ({ left: 'SHA-256', right: short(f.sha256) })),
    { left: 'DIGEST', right: short(receipt.digest), strong: true },
  ];
  const stampDelay = lines.length * 70 + 150;

  return (
    <div className="till-slip-wrap" aria-label="Processing receipt">
      <div className="till-slip">
        {lines.map((l, i) =>
          l === 'rule' ? (
            <div key={i} className="till-line till-rule" style={{ '--i': i } as React.CSSProperties} aria-hidden="true" />
          ) : (
            <div key={i} className={`till-line ${l.strong ? 'font-bold' : ''} ${l.right ? 'flex justify-between gap-3' : 'text-center'}`} style={{ '--i': i } as React.CSSProperties}>
              <span className="truncate">{l.left}</span>
              {l.right && <span className="shrink-0 tabular-nums">{l.right}</span>}
            </div>
          )
        )}
        <div className="h-14" />
        <div className={`till-stamp ${out === 0 ? 'till-stamp-ok' : 'till-stamp-warn'}`} style={{ animationDelay: `${stampDelay}ms` }}>
          <span>{out === 0 ? 'VERIFIED' : 'CHECK LOG'}</span>
          <span className="text-[9px] tracking-[0.2em]">{out === 0 ? '0 BYTES OUT' : `${out} REQUESTS SEEN`}</span>
        </div>
      </div>
    </div>
  );
};
