import React, { useState } from 'react';
import { BadgeCheck, CircleHelp, FileCheck2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ProcessingReceipt, ReceiptVerification } from '../../engine/workflow/receipt';
import { formatBytes } from '../../utils/fileUtils';
import { getErrorMessage } from '../../utils/errorUtils';
import { Drop, ErrorNote, Panel, RunButton, ToolHeader } from '../PdfSuite/kit';

/**
 * Checks a processing receipt: that it has not been edited since it was issued, and which of
 * the given files are exactly the inputs or outputs it describes (by SHA-256).
 */
export const ReceiptVerifier: React.FC = () => {
  const [receipt, setReceipt] = useState<ProcessingReceipt | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<ReceiptVerification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const take = async (incoming: File[]) => {
    setError(null);
    setResult(null);
    const json = incoming.find((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
    const others = incoming.filter((f) => f !== json);
    if (json) {
      try {
        const { parseReceipt } = await import('../../engine/workflow/receipt');
        setReceipt(parseReceipt(await json.text()));
      } catch (err) {
        setError(getErrorMessage(err));
      }
    }
    if (others.length) setFiles((cur) => [...cur, ...others]);
  };

  const verify = async () => {
    if (!receipt) return;
    setBusy(true);
    try {
      const { verifyReceipt } = await import('../../engine/workflow/receipt');
      setResult(await verifyReceipt(receipt, files.map((f) => ({ name: f.name, data: f }))));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<FileCheck2 className="w-5 h-5 text-emerald-400" />}
        title="Verify a receipt"
        description="Every ZeroEgress job can produce a processing receipt. Drop it here with the files to prove that the receipt is unedited and that each file is exactly what went in or came out — byte for byte."
      />
      <Drop onFiles={(f) => void take(f)} multiple accept="*/*" title="Drop the receipt (.json) and the files to check" subtitle="Files are hashed on this device; nothing is uploaded" />
      <ErrorNote message={error} />

      {receipt && (
        <Panel title="Receipt">
          <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="text-zinc-500">Tool</dt>
            <dd className="text-zinc-200">{receipt.tool}</dd>
            <dt className="text-zinc-500">When</dt>
            <dd className="text-zinc-200">
              {new Date(receipt.finishedAt).toLocaleString()} ({receipt.durationMs} ms)
            </dd>
            <dt className="text-zinc-500">Steps</dt>
            <dd className="text-zinc-200">{receipt.steps.map((s) => s.label).join(' → ')}</dd>
            <dt className="text-zinc-500">Network</dt>
            <dd className={receipt.network.externalRequests ? 'text-amber-300' : 'text-emerald-300'}>
              {receipt.network.externalRequests} requests to other hosts while it ran
            </dd>
            <dt className="text-zinc-500">App</dt>
            <dd className="text-zinc-200">
              ZeroEgress {receipt.environment.version} ({receipt.environment.platform})
            </dd>
          </dl>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {(
              [
                ['Inputs', receipt.inputs],
                ['Outputs', receipt.outputs],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <p className="text-[11px] font-semibold text-zinc-400 mb-1">{label}</p>
                <ul className="space-y-1">
                  {list.map((f) => (
                    <li key={f.sha256 + f.name} className="text-[11px]">
                      <span className="text-zinc-200">{f.name}</span> <span className="text-zinc-500">({formatBytes(f.size)})</span>
                      <span className="block font-mono text-[10px] text-zinc-500 break-all">{f.sha256}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500">{files.length} file{files.length === 1 ? '' : 's'} added to check.</p>
          <RunButton onClick={() => void verify()} busy={busy} icon={<BadgeCheck className="w-4 h-4" />}>
            Verify
          </RunButton>
        </Panel>
      )}

      {result && (
        <Panel>
          <p className={`flex items-center gap-2 text-sm font-semibold ${result.intact ? 'text-emerald-300' : 'text-red-300'}`}>
            {result.intact ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
            {result.intact ? 'The receipt is intact (its digest matches).' : 'The receipt has been edited since it was issued — do not trust it.'}
          </p>
          <ul className="space-y-1.5">
            {result.files.map((f) => (
              <li key={f.name + f.sha256} className="flex items-start gap-2 text-xs">
                {f.match === 'none' ? <CircleHelp className="w-4 h-4 text-amber-400 shrink-0" /> : <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />}
                <span>
                  <span className="text-zinc-200">{f.name}</span>{' '}
                  {f.match === 'none' ? (
                    <span className="text-amber-300">does not match any file in the receipt.</span>
                  ) : (
                    <span className="text-emerald-300">
                      is exactly the {f.match} “{f.matchedName}”.
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
};

export default ReceiptVerifier;
