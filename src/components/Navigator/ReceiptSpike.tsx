import React, { useEffect, useRef, useState } from 'react';
import { Download, ReceiptText, Trash2, X } from 'lucide-react';
import { TillSlip } from '../ui/motion/TillSlip';
import { RECEIPTS_EVENT, clearReceipts, getReceipts, type SpikedReceipt } from '../../navigation/receiptLog';
import { desktopOnly, DESKTOP_APP_URL } from '../../engine/webLimits';
import { downloadBlob } from '../../utils/fileUtils';

/**
 * "Receipts on the spike": a title-bar button with the count, and a drawer holding every
 * receipt printed this session, newest first. Kept in memory only (see receiptLog.ts).
 */
export const ReceiptSpike: React.FC<{ buttonClassName: string }> = ({ buttonClassName }) => {
  const [list, setList] = useState<SpikedReceipt[]>(() => getReceipts());
  const [open, setOpen] = useState(false);
  const [bump, setBump] = useState(0);
  // Receipts newer than the last one you saw feed out with the printing animation.
  const [seenTop, setSeenTop] = useState<number>(() => getReceipts()[0]?.no ?? 0);
  const lastTop = useRef<number>(getReceipts()[0]?.no ?? 0);

  useEffect(() => {
    const sync = () => {
      const next = getReceipts();
      setList(next);
      const top = next[0]?.no ?? 0;
      if (top > lastTop.current) setBump((b) => b + 1); // a new one: flash the button
      lastTop.current = top;
    };
    window.addEventListener(RECEIPTS_EVENT, sync);
    return () => window.removeEventListener(RECEIPTS_EVENT, sync);
  }, []);

  const close = () => {
    setOpen(false);
    setSeenTop(lastTop.current);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSeenTop(lastTop.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const saveAll = () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const json = JSON.stringify(list.map((r) => r.receipt), null, 2);
    downloadBlob(new Blob([json], { type: 'application/json' }), `zeroegress-receipts-${stamp}.json`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${buttonClassName} relative gap-1.5`}
        title="Receipts printed this session: one for every job"
      >
        <ReceiptText className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Receipts</span>
        <span className="tabular-nums">{list.length}</span>
        {bump > 0 && <span key={bump} className="absolute -top-1 -right-1 h-2 w-2 bg-accent animate-ping-once" aria-hidden="true" />}
      </button>

      {open && (
        <div className="fixed inset-0 z-[60]" role="presentation">
          <div className="absolute inset-0 bg-black/30" onClick={close} aria-hidden="true" />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Receipts on the spike"
            className="animate-pop-in absolute right-0 top-0 bottom-0 flex w-[min(100vw,400px)] flex-col border-l-[1.5px] border-[var(--ze-line)] bg-zinc-800"
          >
            <div className="h-3.5 shrink-0 bg-[var(--ze-ink)]" aria-hidden="true" />
            <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
              <div>
                <p className="ze-label text-zinc-500">Receipts on the spike: {list.length}</p>
                <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-zinc-100">Every job prints a receipt.</h2>
              </div>
              <button type="button" onClick={close} className="ze-btn-line h-8 w-8 cursor-pointer" aria-label="Close receipts">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-5">
              {list.length === 0 ? (
                <p className="mt-6 text-sm leading-relaxed text-zinc-400">
                  No receipts yet. Run any job and its receipt prints here: what went in, what came out, each file's
                  SHA-256 fingerprint, and how many bytes left this device.
                </p>
              ) : (
                list.map((r) => <TillSlip key={r.no} receipt={r.receipt} animate={r.no > seenTop} />)
              )}
            </div>

            <div className="shrink-0 border-t-[1.5px] border-[var(--ze-line)] px-5 py-3 space-y-2">
              <p className="ze-label text-zinc-500">Kept only until you close the app. Never uploaded.</p>
              <div className="flex flex-wrap gap-2">
                {desktopOnly('receipts') ? (
                  <a href={DESKTOP_APP_URL} target="_blank" rel="noopener noreferrer" className="ze-btn-line h-8 px-3 text-xs">
                    <Download className="h-3.5 w-3.5" />
                    Save receipts: desktop app
                  </a>
                ) : (
                  <button type="button" onClick={saveAll} disabled={list.length === 0} className="ze-btn-ink h-8 px-3 text-xs cursor-pointer">
                    <Download className="h-3.5 w-3.5" />
                    Save all (JSON)
                  </button>
                )}
                <button type="button" onClick={clearReceipts} disabled={list.length === 0} className="ze-btn-line h-8 px-3 text-xs cursor-pointer disabled:opacity-40">
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear the spike
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
