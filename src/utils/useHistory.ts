import { useCallback, useMemo, useState } from 'react';
import { createHistory, currentValue, jumpHistory, pushHistory, redoHistory, undoHistory, HISTORY_LIMIT } from './history';

/** State with an undo timeline. `set(next, label)` records a step; `reset` starts over. */
export function useHistory<T>(initial: () => T, startLabel = 'Start') {
  const [h, setH] = useState(() => createHistory(initial(), startLabel));
  const set = useCallback(
    (next: T | ((cur: T) => T), label: string, coalesce = false) =>
      setH((cur) => pushHistory(cur, typeof next === 'function' ? (next as (c: T) => T)(currentValue(cur)) : next, label, HISTORY_LIMIT, coalesce ? 1500 : 0)),
    []
  );
  const reset = useCallback((value: T, label = startLabel) => setH(createHistory(value, label)), [startLabel]);
  const undo = useCallback(() => setH(undoHistory), []);
  const redo = useCallback(() => setH(redoHistory), []);
  const jump = useCallback((i: number) => setH((cur) => jumpHistory(cur, i)), []);
  return useMemo(
    () => ({
      value: currentValue(h),
      entries: h.entries,
      index: h.index,
      canUndo: h.index > 0,
      canRedo: h.index < h.entries.length - 1,
      set,
      reset,
      undo,
      redo,
      jump,
    }),
    [h, set, reset, undo, redo, jump]
  );
}
