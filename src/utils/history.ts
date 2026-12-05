/**
 * Undo timeline: a list of snapshots with labels and a cursor. Undo and redo move the
 * cursor; a new change after an undo drops the redo branch. Pure, so it is easy to test.
 */
export interface HistoryEntry<T> {
  value: T;
  label: string;
  at: number;
}

export interface History<T> {
  entries: HistoryEntry<T>[];
  index: number;
}

export const HISTORY_LIMIT = 60;

export function createHistory<T>(value: T, label = 'Start'): History<T> {
  return { entries: [{ value, label, at: Date.now() }], index: 0 };
}

/**
 * Adds a snapshot. With `coalesceMs`, a change with the same label made soon after the
 * previous one replaces it (so typing a word is one step, not one per letter).
 */
export function pushHistory<T>(h: History<T>, value: T, label: string, limit = HISTORY_LIMIT, coalesceMs = 0): History<T> {
  const last = h.entries[h.index];
  if (coalesceMs > 0 && h.index > 0 && h.index === h.entries.length - 1 && last.label === label && Date.now() - last.at < coalesceMs) {
    const entries = [...h.entries.slice(0, -1), { value, label, at: Date.now() }];
    return { entries, index: entries.length - 1 };
  }
  const kept = h.entries.slice(0, h.index + 1);
  kept.push({ value, label, at: Date.now() });
  const trimmed = kept.length > limit ? kept.slice(kept.length - limit) : kept;
  return { entries: trimmed, index: trimmed.length - 1 };
}

export const jumpHistory = <T>(h: History<T>, index: number): History<T> => ({ ...h, index: Math.max(0, Math.min(h.entries.length - 1, index)) });
export const undoHistory = <T>(h: History<T>): History<T> => jumpHistory(h, h.index - 1);
export const redoHistory = <T>(h: History<T>): History<T> => jumpHistory(h, h.index + 1);
export const currentValue = <T>(h: History<T>): T => h.entries[h.index].value;
