/**
 * Non-visual helpers for the PDF Studio tools: the job runner that issues a processing
 * receipt for every run, file helpers and receipt download.
 */
import { useCallback, useRef, useState } from 'react';
import { downloadBlob } from '../../utils/fileUtils';
import { getErrorMessage, toBlobUint8Array } from '../../utils/errorUtils';
import { networkAuditor } from '../../utils/networkAuditor';
import { createReceipt, receiptFileName, type ProcessingReceipt, type ReceiptStep } from '../../engine/workflow/receipt';
import { APP_VERSION } from '../../version';
import { addReceipt } from '../../navigation/receiptLog';

export interface OutputFile {
  name: string;
  blob: Blob;
}

export const PDF_ACCEPT = '.pdf,application/pdf';
export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.tif,.tiff,.psd';

export const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());
export const toBlob = (bytes: Uint8Array, type = 'application/pdf'): Blob => new Blob([toBlobUint8Array(bytes)], { type });
export const baseName = (name: string): string => name.replace(/\.[^/.]+$/, '');
export const isPdfFile = (f: File): boolean => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Makes output names unique ("report.pdf", "report-2.pdf", …) so downloads and ZIPs never overwrite each other. */
export function uniqueNames(outputs: OutputFile[]): OutputFile[] {
  const seen = new Map<string, number>();
  return outputs.map((o) => {
    const key = o.name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return o;
    const dot = o.name.lastIndexOf('.');
    const name = dot > 0 ? `${o.name.slice(0, dot)}-${n}${o.name.slice(dot)}` : `${o.name}-${n}`;
    seen.set(name.toLowerCase(), 1);
    return { ...o, name };
  });
}

/* ------------------------------------------------------------------ job runner */

export interface JobMeta {
  tool: string;
  steps: ReceiptStep[];
  inputs: { name: string; data: Blob }[];
}

export type Report = (ratio: number, label?: string) => void;

export interface JobState {
  busy: boolean;
  progress: number;
  label: string;
  error: string | null;
  outputs: OutputFile[];
  receipt: ProcessingReceipt | null;
  /** Total size of the inputs of the last run, for the before → after size line. */
  inputBytes: number;
}

/**
 * Runs a tool, tracks progress and errors, and writes a receipt: SHA-256 of inputs and
 * outputs, the settings used, and how many requests left this device while it ran.
 */
export function useJob() {
  const [state, setState] = useState<JobState>({ busy: false, progress: 0, label: '', error: null, outputs: [], receipt: null, inputBytes: 0 });
  const running = useRef(false);

  const run = useCallback(async (meta: JobMeta, work: (report: Report) => Promise<OutputFile[]>): Promise<OutputFile[] | null> => {
    if (running.current) return null;
    running.current = true;
    setState({ busy: true, progress: 0, label: 'Starting…', error: null, outputs: [], receipt: null, inputBytes: 0 });
    const report: Report = (ratio, label) =>
      setState((s) => ({ ...s, progress: Math.max(0, Math.min(1, ratio)), label: label ?? s.label }));
    const networkBefore = networkAuditor.getReport();
    const startedAt = Date.now();
    try {
      const outputs = uniqueNames(await work(report));
      if (!outputs.length) throw new Error('The tool produced no output.');
      const receipt = await createReceipt({
        tool: meta.tool,
        steps: meta.steps,
        inputs: meta.inputs,
        outputs: outputs.map((o) => ({ name: o.name, data: o.blob })),
        startedAt,
        networkBefore,
        networkAfter: networkAuditor.getReport(),
        version: APP_VERSION,
      }).catch(() => null);
      // Every finished job prints its receipt onto the spike (this session only).
      if (receipt) addReceipt(receipt);
      const inputBytes = meta.inputs.reduce((sum, i) => sum + (i.data?.size ?? 0), 0);
      setState({ busy: false, progress: 1, label: 'Done', error: null, outputs, receipt, inputBytes });
      return outputs;
    } catch (err) {
      setState((s) => ({ ...s, busy: false, error: getErrorMessage(err, 'Something went wrong while processing the file.') }));
      return null;
    } finally {
      running.current = false;
    }
  }, []);

  const reset = useCallback(() => setState({ busy: false, progress: 0, label: '', error: null, outputs: [], receipt: null, inputBytes: 0 }), []);
  const fail = useCallback((message: string) => setState((s) => ({ ...s, error: message })), []);

  return { ...state, run, reset, fail };
}

export type Job = ReturnType<typeof useJob>;

export function downloadReceipt(receipt: ProcessingReceipt): void {
  downloadBlob(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }), receiptFileName(receipt));
}

/** Steps for a receipt from a tool's settings. */
export const step = (id: string, label: string, settings: Record<string, unknown> = {}): ReceiptStep => ({ id, label, settings });
