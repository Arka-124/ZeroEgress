import React, { useState, useEffect } from 'react';
import { ShieldCheck, Moon, Sun, Wifi, WifiOff, FileCode2, Layers, Key, MonitorDown, Volume2, VolumeX } from 'lucide-react';
import { DESKTOP_APP_URL, webLimitsApply } from '../engine/webLimits.ts';
import { getStoredLicense } from '../engine/license/licenseVerifier.ts';
import type { LicenseVerificationResult } from '../engine/license/types.ts';
import { APP_VERSION } from '../version.ts';
import { GlassPanel } from './ui/glass/GlassPanel.tsx';
import { isSoundEnabled, setSoundEnabled } from './ui/motion/feedback.ts';

export interface HeaderProps {
  onOpenPrivacyInfo?: () => void;
  onOpenLicense?: () => void;
  onOpenArchitecture?: () => void;
  isDark: boolean;
  /** Gets the click point so the new theme can grow out of the button. */
  onToggleTheme: (origin?: { x: number; y: number }) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenPrivacyInfo,
  onOpenLicense,
  onOpenArchitecture,
  isDark,
  onToggleTheme,
}) => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [license, setLicense] = useState<LicenseVerificationResult | null>(null);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const refreshLic = () => {
      getStoredLicense().then(setLicense).catch(() => {});
    };
    refreshLic();

    window.addEventListener('zeroegress:license-updated', refreshLic);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('zeroegress:license-updated', refreshLic);
    };
  }, []);

  const tier = license?.isValid && license.payload?.tier ? license.payload.tier.toUpperCase() : null;

  return (
    <GlassPanel
      as="header"
      liquid
      specular
      className="sticky top-0 z-40 w-full !border-x-0 !border-t-0 !rounded-none"
    >
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 h-14 flex items-center justify-between gap-4">
        {/* Left: Brand Identity */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent/30 flex items-center justify-center shadow-[0_0_18px_-4px_var(--ze-accent)]">
            <Layers className="w-4 h-4 text-accent" />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-display text-sm font-semibold tracking-tight text-zinc-100">
              ZeroEgress
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
              v-{APP_VERSION}
            </span>
          </div>
        </div>

        {/* Center: Privacy Indicator Badge */}
        <div className="hidden sm:flex items-center">
          <button
            type="button"
            onClick={onOpenPrivacyInfo}
            className="group flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-zinc-700 transition-all cursor-pointer"
            title="How ZeroEgress keeps your files on your device"
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <span className="whitespace-nowrap text-[11px] font-mono text-zinc-300 group-hover:text-zinc-100 tracking-tight">
              <span className="hidden xl:inline">100% on your device · </span>Files never uploaded
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 group-hover:text-emerald-300 transition-colors" />
          </button>
        </div>

        {/* Right: Actions, License & Theme Toggle */}
        <div className="flex items-center gap-2">
          {/* Offline / Online Network Indicator */}
          <div
            className="flex items-center gap-1.5 px-2 py-1 rounded border border-zinc-800/80 bg-zinc-900/40 text-[11px] font-mono text-zinc-400"
            title={
              isOnline
                ? 'Online (PWA cached for offline use)'
                : 'Offline Mode Active (Running 100% locally)'
            }
          >
            {isOnline ? (
              <>
                <Wifi className="w-3 h-3 text-zinc-400" />
                <span className="hidden md:inline text-zinc-400">PWA Ready</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-amber-400" />
                <span className="text-amber-400 font-medium">Offline</span>
              </>
            )}
          </div>

          {/* Web only: the desktop app has the pro tools and no limits. */}
          {webLimitsApply() && (
            <a
              href={DESKTOP_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-amber-800/70 bg-amber-950/30 hover:bg-amber-950/60 text-amber-200 hover:text-amber-100 transition-colors"
              title="Free desktop app: OCR, verified redaction, Compare, Workflows and no file size limits"
            >
              <MonitorDown className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline whitespace-nowrap font-mono text-[11px]">Desktop app</span>
            </a>
          )}

          {/* Offline Compliance & Ed25519 Attestation Button */}
          <button
            type="button"
            onClick={onOpenLicense}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
            title="Compliance audit report and optional organization audit key"
          >
            <Key className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline font-mono text-[11px]">
              {tier ? `${tier}` : 'Compliance'}
            </span>
            {tier && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>

          {/* Architecture Dialog Trigger */}
          <button
            type="button"
            onClick={onOpenArchitecture}
            className="hidden lg:flex items-center gap-1.5 px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 transition-colors rounded hover:bg-zinc-900 cursor-pointer"
            title="View system architecture and technical blueprint"
          >
            <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
            <span>Architecture</span>
          </button>

          {/* Completion sound (off by default) */}
          <button
            type="button"
            onClick={() => {
              const next = !soundOn;
              setSoundEnabled(next);
              setSoundOn(next);
            }}
            className="p-2 rounded-md border border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 transition-colors cursor-pointer active:scale-95"
            aria-label={soundOn ? 'Turn off completion sound' : 'Turn on completion sound'}
            aria-pressed={soundOn}
            title={soundOn ? 'Completion sound: on' : 'Completion sound: off'}
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5 text-accent" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          {/* Theme Toggle Button */}
          <button
            type="button"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onToggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
            }}
            className="p-2 rounded-md border border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 transition-colors cursor-pointer"
            aria-label="Toggle theme"
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </GlassPanel>
  );
};
