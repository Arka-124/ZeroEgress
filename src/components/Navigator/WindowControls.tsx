import React, { useEffect, useState } from 'react';
import { windowChrome } from '../../engine/windowChrome.ts';

const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

/* Doodle buttons: a hand-drawn square with a hand-drawn glyph, in ink, like the Portal's
   margin sketches. The frame wobbles a little and overshoots one corner, as a pen would. */
const FRAME = 'M3.4 3.7 C11 3 21 3.5 28.5 3.2 C29 11 28.6 21 28.9 28.6 C21 29.1 11 28.5 3.5 28.9 C3 21 3.6 11 3.4 3.7 Z M2.6 4.4 L5.2 2.6';
const Doodle: React.FC<{ d: string }> = ({ d }) => (
  <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <path className="doodle-frame" d={FRAME} />
    <path className="doodle-glyph" d={d} />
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
        <Doodle d="M10.4 16.5 C13 16 18.6 16.7 21.7 16.1" />
      </button>
      <button type="button" className="window-control" onClick={act('toggleMaximize')} aria-label={maximized ? 'Restore' : 'Maximise'} title={maximized ? 'Restore' : 'Maximise'}>
        {maximized ? (
          <Doodle d="M13.6 10.3 C16 10 19 10.4 21.7 10.2 C21.9 12.6 21.5 15.6 21.8 18.3 M10.2 13.6 C12.8 13.3 15.6 13.8 18.3 13.5 C18.5 16.2 18.1 19 18.4 21.8 C15.7 22 12.9 21.6 10.3 21.9 C10.5 19.1 10 16.3 10.2 13.6 Z" />
        ) : (
          <Doodle d="M10.8 11.1 C14 10.7 18 11.3 21.3 10.9 C21.5 14 21 18 21.4 21.2 C18 21.5 14 20.9 10.9 21.3 C11.2 18 10.6 14 10.8 11.1 Z" />
        )}
      </button>
      <button type="button" className="window-control window-control-close" onClick={act('close')} aria-label="Close" title="Close">
        <Doodle d="M10.9 10.8 C14.2 14 17.7 17.7 21.3 21.2 M21.1 10.7 C17.8 14.1 14.3 17.8 10.8 21.3" />
      </button>
    </div>
  );
};
