/**
 * Receipts for tools that run their own jobs (the PDF Studio tools use useJob instead).
 * Call `beginReceipt` when the job starts: it notes the time and the network counters.
 * Call `print` with the files in and out when the job succeeds. The receipt is hashed in
 * the background and put on the spike; a failure here never breaks the tool.
 */
import { networkAuditor } from '../utils/networkAuditor';
import { createReceipt } from '../engine/workflow/receipt';
import { APP_VERSION } from '../version';
import { addReceipt } from './receiptLog';

export type ReceiptFileInput = { name: string; data: Blob | Uint8Array };

export function beginReceipt(tool: string, step?: string, settings: Record<string, unknown> = {}) {
  const startedAt = Date.now();
  const networkBefore = networkAuditor.getReport();
  return {
    print(inputs: (ReceiptFileInput | File)[], outputs: ReceiptFileInput[]): void {
      if (outputs.length === 0) return;
      void createReceipt({
        tool,
        steps: [{ id: tool.toLowerCase().replace(/\W+/g, '-'), label: step ?? tool, settings }],
        inputs: inputs.map((f) => (f instanceof File ? { name: f.name, data: f } : f)),
        outputs,
        startedAt,
        networkBefore,
        networkAfter: networkAuditor.getReport(),
        version: APP_VERSION,
      })
        .then((receipt) => addReceipt(receipt))
        .catch(() => {});
    },
  };
}
