import React, { useEffect, useState } from 'react';
import { CircleCheck, Download, LoaderCircle, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { isTauriEnvironment } from '../engine/platform.ts';
import {
  autoUpdateEnabled,
  checkForUpdates,
  getUpdateState,
  installAndRestart,
  setAutoUpdateEnabled,
  startAutoUpdates,
  subscribeUpdates,
  type UpdateState,
} from '../engine/desktopUpdater.ts';
import { APP_VERSION } from '../version.ts';

function useUpdateState(): UpdateState {
  const [s, setS] = useState<UpdateState>(getUpdateState);
  useEffect(() => subscribeUpdates(setS), []);
  return s;
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Starts background update checks and, once a new version is downloaded, offers a restart.
 * Renders nothing in the browser build.
 */
export const UpdateNotice: React.FC = () => {
  const s = useUpdateState();
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    startAutoUpdates();
  }, []);

  if (!isTauriEnvironment()) return null;
  if (s.phase !== 'ready' && s.phase !== 'installing') return null;
  if (s.phase === 'ready' && dismissed === s.version) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-[60] sm:max-w-sm p-4 rounded-xl border border-emerald-800/70 bg-zinc-950/95 backdrop-blur shadow-2xl text-xs text-zinc-300 flex items-start gap-3"
    >
      <Download className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
      <div className="flex-1 space-y-2">
        <p className="font-semibold text-zinc-100">
          {s.phase === 'installing' ? `Installing ZeroEgress ${s.version}…` : `ZeroEgress ${s.version} is ready to install.`}
        </p>
        <p className="text-zinc-400">
          {s.phase === 'installing'
            ? 'The app will close and reopen on the new version.'
            : `You are on ${APP_VERSION}. Restarting takes a few seconds; finish any running conversion first.`}
        </p>
        {s.phase === 'ready' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void installAndRestart()}
              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Restart and update
            </button>
            <button
              type="button"
              onClick={() => setDismissed(s.version)}
              className="px-3 py-1.5 rounded-md border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
            >
              Later
            </button>
          </div>
        )}
      </div>
      {s.phase === 'ready' && (
        <button
          type="button"
          onClick={() => setDismissed(s.version)}
          aria-label="Hide update notice"
          className="p-1 rounded-md text-zinc-500 hover:text-zinc-50 hover:bg-zinc-800 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

function statusLine(s: UpdateState): { icon: React.ReactNode; text: string } {
  switch (s.phase) {
    case 'checking':
      return { icon: <LoaderCircle className="w-3.5 h-3.5 animate-spin text-zinc-400" />, text: 'Checking for updates…' };
    case 'downloading':
      return {
        icon: <LoaderCircle className="w-3.5 h-3.5 animate-spin text-emerald-400" />,
        text: `Downloading ${s.version}: ${formatMb(s.received)}${s.total ? ` of ${formatMb(s.total)}` : ''}`,
      };
    case 'ready':
      return { icon: <Download className="w-3.5 h-3.5 text-emerald-400" />, text: `${s.version} is downloaded and ready to install.` };
    case 'installing':
      return { icon: <LoaderCircle className="w-3.5 h-3.5 animate-spin text-emerald-400" />, text: `Installing ${s.version}…` };
    case 'current':
      return {
        icon: <CircleCheck className="w-3.5 h-3.5 text-emerald-400" />,
        text: `You have the latest version (checked ${new Date(s.checkedAt).toLocaleTimeString()}).`,
      };
    case 'error':
      return { icon: <TriangleAlert className="w-3.5 h-3.5 text-amber-400" />, text: s.message };
    default:
      return { icon: <RefreshCw className="w-3.5 h-3.5 text-zinc-500" />, text: 'Not checked yet this session.' };
  }
}

/** Update controls for the Architecture screen (desktop only). */
export const UpdatePanel: React.FC = () => {
  const s = useUpdateState();
  const [auto, setAuto] = useState(autoUpdateEnabled);
  if (!isTauriEnvironment()) return null;

  const busy = s.phase === 'checking' || s.phase === 'downloading' || s.phase === 'installing';
  const line = statusLine(s);

  return (
    <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/40 space-y-2.5 text-xs">
      <div className="flex items-center justify-between text-zinc-100 font-semibold">
        <span>Updates</span>
        <span className="text-[10px] font-mono text-zinc-500">v{APP_VERSION}</span>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-zinc-300">
        {line.icon}
        <span>{line.text}</span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {s.phase === 'ready' ? (
          <button
            type="button"
            onClick={() => void installAndRestart()}
            className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
          >
            Restart and update
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void checkForUpdates(true)}
            className="px-3 py-1.5 rounded-md border border-zinc-700 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer disabled:cursor-default"
          >
            Check now
          </button>
        )}
        <label className="flex items-center gap-2 text-zinc-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => {
              setAuto(e.target.checked);
              setAutoUpdateEnabled(e.target.checked);
            }}
            className="accent-emerald-500"
          />
          Check for updates automatically
        </label>
      </div>
      <p className="text-[10px] text-zinc-500">
        This is the only network request the desktop app makes. It downloads the release list and the signed installer from
        GitHub and sends none of your files or settings. Updates whose signature does not match are refused.
      </p>
    </div>
  );
};
