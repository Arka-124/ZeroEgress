import React, { useEffect, useState } from 'react';
import { CircleCheck, TriangleAlert, X } from 'lucide-react';
import type { NativeSystemCapabilities } from '../engine/adapters/desktopAdapter.ts';
import {
  BROWSER_INSTALL_HINT,
  FFMPEG_INSTALL_HINT,
  getNativeCapabilities,
} from '../utils/nativeCapabilities.ts';

const DISMISS_KEY = 'zeroegress-ffmpeg-notice-dismissed';

function useNativeCapabilities(): NativeSystemCapabilities | null {
  const [caps, setCaps] = useState<NativeSystemCapabilities | null>(null);
  useEffect(() => {
    let cancelled = false;
    getNativeCapabilities().then((c) => {
      if (!cancelled) setCaps(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return caps;
}

/**
 * Desktop-only notice shown when FFmpeg is missing. Renders nothing in the browser build
 * or when every native tool is present.
 */
export const NativeToolsBanner: React.FC = () => {
  const caps = useNativeCapabilities();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!caps || caps.ffmpeg_cli_available || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Storage may be unavailable; the notice simply returns next launch.
    }
  };

  return (
    <div
      role="status"
      className="p-3 rounded-xl border border-amber-900/70 bg-amber-950/30 text-xs text-amber-200 flex items-start gap-3"
    >
      <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      <div className="flex-1 space-y-0.5">
        <p className="font-semibold">FFmpeg could not be started, so native video conversion is off.</p>
        <p className="text-amber-300/80">
          Media tools keep working through the built-in WebAssembly engine, but large files, GPU encoding and the MP3 watch-folder rule need FFmpeg. {FFMPEG_INSTALL_HINT}
        </p>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss FFmpeg notice"
        className="p-1 rounded-md text-amber-300 hover:text-zinc-50 hover:bg-amber-900/40 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

const ToolRow: React.FC<{ name: string; ok: boolean; detail: string; hint: string }> = ({ name, ok, detail, hint }) => (
  <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800/80 space-y-1 text-[11px]">
    <div className="flex items-center justify-between font-semibold text-zinc-200">
      <span className="flex items-center gap-1.5">
        {ok ? (
          <CircleCheck className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <TriangleAlert className="w-3.5 h-3.5 text-amber-400" />
        )}
        <span>{name}</span>
      </span>
      <span className={`text-[10px] font-mono ${ok ? 'text-emerald-400' : 'text-amber-400'}`}>{ok ? 'Found' : 'Not found'}</span>
    </div>
    <p className="text-zinc-400 text-[10px] break-all">{ok ? detail : hint}</p>
  </div>
);

/** Full native dependency list for the desktop app (nothing in the browser build). */
export const NativeToolsPanel: React.FC = () => {
  const caps = useNativeCapabilities();
  if (!caps) return null;

  return (
    <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/40 space-y-2">
      <div className="flex items-center justify-between text-zinc-100 font-semibold text-xs">
        <span>Native tools on this computer</span>
        <span className="text-[10px] font-mono text-zinc-500">
          {caps.os} / {caps.arch}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <ToolRow
          name="FFmpeg"
          ok={caps.ffmpeg_cli_available}
          detail={`Native transcoding and the MP3 watch rule are on. Best encoder: ${caps.hardware_acceleration?.best_encoder ?? 'CPU'}.`}
          hint={FFMPEG_INSTALL_HINT}
        />
        <ToolRow
          name="Headless browser"
          ok={Boolean(caps.headless_browser_available)}
          detail={caps.headless_browser_path ?? 'Available for local page capture.'}
          hint={BROWSER_INSTALL_HINT}
        />
      </div>
    </div>
  );
};
