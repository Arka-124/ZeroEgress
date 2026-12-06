import { useEffect, useRef } from 'react';
import { startWindowProgress } from '../engine/windowChrome.ts';

/**
 * While `active`, reports `ratio` (0–1) to the window: the progress line along the top
 * edge of the desktop app and the taskbar / Dock icon. Several running jobs are averaged.
 */
export function useWindowProgress(active: boolean, ratio: number): void {
  const entry = useRef<ReturnType<typeof startWindowProgress> | null>(null);

  useEffect(() => {
    if (!active) return;
    const e = startWindowProgress();
    entry.current = e;
    return () => {
      e.end();
      entry.current = null;
    };
  }, [active]);

  useEffect(() => {
    if (active) entry.current?.update(ratio);
  }, [active, ratio]);
}
