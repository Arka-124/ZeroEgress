import React, { useEffect, useState } from 'react';
import { Check, Lock, MonitorDown, X } from 'lucide-react';
import {
  DESKTOP_APP_URL,
  DESKTOP_ONLY_TOOLS,
  desktopOnly,
  type DesktopOnlyTool,
  WEB_LIMIT_EVENT,
  WEB_LIMITS,
  describeWebLimitReport,
  formatBytes,
  webLimitsApply,
  type WebLimitReport,
} from '../engine/webLimits.ts';

const NOTICE_MS = 15000;

const DesktopLink: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <a
    href={DESKTOP_APP_URL}
    target="_blank"
    rel="noopener noreferrer"
    // Hints sit inside clickable drop areas; following the link must not open a file picker.
    onClick={(e) => e.stopPropagation()}
    className={`pointer-events-auto underline underline-offset-2 hover:text-zinc-50 ${className}`}
  >
    {children}
  </a>
);

/**
 * Says which files the browser build left out and why, with a link to the desktop app.
 * Listens for WEB_LIMIT_EVENT; renders nothing in the desktop app.
 */
export const WebLimitNotice: React.FC = () => {
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    if (!webLimitsApply()) return;
    let timer: number | undefined;
    const onLimit = (event: Event) => {
      const report = (event as CustomEvent<WebLimitReport>).detail;
      // One drop can trip both the picker and a tool's queue: show each reason once.
      setLines((prev) => [...new Set([...prev, ...describeWebLimitReport(report)])].slice(-4));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLines([]), NOTICE_MS);
    };
    window.addEventListener(WEB_LIMIT_EVENT, onLimit);
    return () => {
      window.removeEventListener(WEB_LIMIT_EVENT, onLimit);
      window.clearTimeout(timer);
    };
  }, []);

  if (lines.length === 0) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-[60] sm:max-w-md p-4 rounded-xl border border-amber-800/70 bg-zinc-950/95 backdrop-blur shadow-2xl text-xs text-zinc-300 flex items-start gap-3"
    >
      <MonitorDown className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
      <div className="flex-1 space-y-1.5">
        <p className="font-semibold text-zinc-100">Some files were not added</p>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p className="text-zinc-400">
          The desktop app has no size, count or resolution limits and converts video with native FFmpeg, which is included.
        </p>
        <DesktopLink className="inline-block font-semibold text-amber-300">Get the desktop app</DesktopLink>
      </div>
      <button
        type="button"
        onClick={() => setLines([])}
        aria-label="Dismiss"
        className="p-1 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

/**
 * One line naming the browser build's limits, for drop areas and media tools. `video` adds
 * the 720p cap. Renders nothing in the desktop app.
 */
export const WebLimitsHint: React.FC<{ video?: boolean; className?: string }> = ({ video = false, className = '' }) => {
  if (!webLimitsApply()) return null;
  return (
    <p className={`text-[11px] leading-relaxed text-zinc-500 ${className}`}>
      Web app: files up to {formatBytes(WEB_LIMITS.maxFileBytes)}, {WEB_LIMITS.maxFiles} at a time
      {video ? `, video saved at up to ${WEB_LIMITS.maxVideoShortSide}p` : ''}.{' '}
      <DesktopLink className="text-zinc-300">The desktop app has no limits</DesktopLink>.
    </p>
  );
};

/** Small "Desktop app" pill for cards and tabs of desktop-only tools. Nothing in the desktop app. */
export const DesktopOnlyBadge: React.FC<{ tool: DesktopOnlyTool; className?: string }> = ({ tool, className = '' }) => {
  if (!desktopOnly(tool)) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-800/60 text-amber-300 whitespace-nowrap ${className}`}
      title="Available in the desktop app"
    >
      <Lock className="w-2.5 h-2.5" />
      Desktop app
    </span>
  );
};

const DESKTOP_PERKS = [
  'Every tool, including OCR, verified redaction, Compare, Workflows and Watch Folders',
  'No file size, file count or video resolution limits',
  'Native FFmpeg with GPU encoding, included in the installer',
  'Still 100% offline: your files never leave the computer',
];

/** Shown in place of a desktop-only tool in the browser. */
export const DesktopOnlyScreen: React.FC<{ tool: DesktopOnlyTool }> = ({ tool }) => {
  const { title, pitch } = DESKTOP_ONLY_TOOLS[tool];
  return (
    <div className="max-w-2xl mx-auto my-6 p-6 sm:p-8 rounded-2xl border border-amber-900/60 bg-gradient-to-b from-amber-950/20 to-zinc-950 text-center space-y-5">
      <div className="mx-auto w-12 h-12 rounded-xl bg-amber-950/60 border border-amber-800/60 flex items-center justify-center">
        <MonitorDown className="w-6 h-6 text-amber-300" />
      </div>
      <div className="space-y-2">
        <p className="text-[10px] font-mono uppercase tracking-wider text-amber-400">Desktop app</p>
        <h2 className="text-xl font-semibold text-zinc-100">{title}</h2>
        <p className="text-sm text-zinc-400 leading-relaxed">{pitch}</p>
      </div>
      <ul className="text-left text-xs text-zinc-300 space-y-1.5 max-w-md mx-auto">
        {DESKTOP_PERKS.map((perk) => (
          <li key={perk} className="flex gap-2">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <span>{perk}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col items-center gap-2">
        <a
          href={DESKTOP_APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold"
        >
          <MonitorDown className="w-4 h-4" />
          Get the free desktop app
        </a>
        <p className="text-[11px] text-zinc-500">Windows, macOS and Linux. Free, no account.</p>
      </div>
    </div>
  );
};

/** Renders `children`, or the desktop-only screen when the tool is reserved for the desktop app. */
export const DesktopGate: React.FC<{ tool: DesktopOnlyTool; children: React.ReactNode }> = ({ tool, children }) =>
  desktopOnly(tool) ? <DesktopOnlyScreen tool={tool} /> : <>{children}</>;
