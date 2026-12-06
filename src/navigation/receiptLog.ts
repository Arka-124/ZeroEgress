/**
 * The receipt spike: every processing receipt printed in this session, newest first.
 *
 * Receipts name the user's files, so they are kept in memory only. Nothing is written to
 * storage; closing the app or tab clears the spike. Saving a receipt is always the user's
 * own download.
 */
import type { ProcessingReceipt } from '../engine/workflow/receipt';

export interface SpikedReceipt {
  /** Running number for this session: 1, 2, 3… (shown as NO. 0001). */
  no: number;
  receipt: ProcessingReceipt;
}

export const RECEIPTS_EVENT = 'zeroegress:receipts-updated';
const MAX = 50;

let spike: SpikedReceipt[] = [];
let counter = 0;

export const getReceipts = (): SpikedReceipt[] => spike;

/** Puts a finished job's receipt on the spike and returns its number. */
export function addReceipt(receipt: ProcessingReceipt): number {
  const existing = spike.find((r) => r.receipt === receipt);
  if (existing) return existing.no;
  counter += 1;
  spike = [{ no: counter, receipt }, ...spike].slice(0, MAX);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RECEIPTS_EVENT));
  return counter;
}

/** The number a receipt got on the spike, if it is there. */
export const receiptNo = (receipt: ProcessingReceipt): number | undefined => spike.find((r) => r.receipt === receipt)?.no;

export function clearReceipts(): void {
  spike = [];
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RECEIPTS_EVENT));
}

export const formatReceiptNo = (n: number): string => `NO. ${String(n).padStart(4, '0')}`;

