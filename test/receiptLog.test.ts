import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addReceipt, clearReceipts, formatReceiptNo, getReceipts, receiptNo } from '../src/navigation/receiptLog.ts';
import type { ProcessingReceipt } from '../src/engine/workflow/receipt.ts';

const fake = (tool: string) => ({ tool }) as unknown as ProcessingReceipt;

describe('receipt spike', () => {
  it('numbers receipts in order, newest first, and never twice', () => {
    clearReceipts();
    const a = fake('Compress PDF');
    const b = fake('Universal Converter');
    const na = addReceipt(a);
    const nb = addReceipt(b);
    assert.equal(nb, na + 1);
    assert.equal(addReceipt(a), na, 'adding the same receipt again keeps its number');
    assert.deepEqual(getReceipts().map((r) => r.receipt.tool), ['Universal Converter', 'Compress PDF']);
    assert.equal(receiptNo(b), nb);
  });

  it('keeps at most 50 and clears', () => {
    clearReceipts();
    for (let i = 0; i < 60; i++) addReceipt(fake(`job ${i}`));
    assert.equal(getReceipts().length, 50);
    assert.equal(getReceipts()[0].receipt.tool, 'job 59');
    clearReceipts();
    assert.equal(getReceipts().length, 0);
  });

  it('formats the receipt number like a till', () => {
    assert.equal(formatReceiptNo(7), 'NO. 0007');
    assert.equal(formatReceiptNo(12345), 'NO. 12345');
  });
});
