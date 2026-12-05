import React, { useEffect, useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import {
  DESKTOP_APP_URL,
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
    className={`pointer-events-auto underline underline-offset-2 hover:text-white ${className}`}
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
        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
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
