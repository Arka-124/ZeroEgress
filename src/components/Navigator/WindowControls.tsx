import React, { useEffect, useState } from 'react';
import { windowChrome } from '../../engine/windowChrome.ts';

const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

/* Line glyphs at the weight of the header's other icons (lucide, 1.5 px at this size). */
const Glyph: React.FC<{ d: string }> = ({ d }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Minimise, maximise / restore and close for the Windows desktop app, whose system title bar is hidden. */
export const WindowControls: React.FC = () => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let alive = true;
    void currentWindow().then(async (w) => {
      const refresh = () => w.isMaximized().then((m) => alive && setMaximized(m)).catch(() => {});
      refresh();
      const off = await w.onResized(refresh);
      if (alive) unlisten = off;
      else off();
    }).catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  if (windowChrome()?.kind !== 'windows') return null;

  const act = (fn: 'minimize' | 'toggleMaximize' | 'close') => () => void currentWindow().then((w) => w[fn]()).catch(() => {});

  return (
    <div className="window-controls" role="group" aria-label="Window">
      <button type="button" className="window-control" onClick={act('minimize')} aria-label="Minimise" title="Minimise">
        <Glyph d="M3 7h8" />
      </button>
      <button type="button" className="window-control" onClick={act('toggleMaximize')} aria-label={maximized ? 'Restore' : 'Maximise'} title={maximized ? 'Restore' : 'Maximise'}>
        {maximized ? (
          <Glyph d="M5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4M3.5 6h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 2 10.5v-3A1.5 1.5 0 0 1 3.5 6z" />
        ) : (
          <Glyph d="M4.5 3h5A1.5 1.5 0 0 1 11 4.5v5A1.5 1.5 0 0 1 9.5 11h-5A1.5 1.5 0 0 1 3 9.5v-5A1.5 1.5 0 0 1 4.5 3z" />
        )}
      </button>
      <button type="button" className="window-control window-control-close" onClick={act('close')} aria-label="Close" title="Close">
        <Glyph d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
      </button>
    </div>
  );
};
