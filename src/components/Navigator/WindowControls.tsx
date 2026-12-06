import React, { useEffect, useState } from 'react';
import { windowChrome } from '../../engine/windowChrome.ts';

const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

/* Drawn to Windows 11's own glyph sizes (10 px, 1 px strokes) so they sit right beside native apps. */
const Glyph: React.FC<{ d: string }> = ({ d }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1" shapeRendering="crispEdges" />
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
        <Glyph d="M0 5.5h10" />
      </button>
      <button type="button" className="window-control" onClick={act('toggleMaximize')} aria-label={maximized ? 'Restore' : 'Maximise'} title={maximized ? 'Restore' : 'Maximise'}>
        {maximized ? <Glyph d="M2.5 2.5V0.5h7v7h-2M0.5 2.5h7v7h-7z" /> : <Glyph d="M0.5 0.5h9v9h-9z" />}
      </button>
      <button type="button" className="window-control window-control-close" onClick={act('close')} aria-label="Close" title="Close">
        <Glyph d="M0 0l10 10M10 0L0 10" />
      </button>
    </div>
  );
};
