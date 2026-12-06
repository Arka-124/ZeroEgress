import React, { useState, useEffect } from 'react';
import { Moon, Sun, Wifi, WifiOff, FileCode2, Layers, Key, MonitorDown, Volume2, VolumeX, Search, Gauge } from 'lucide-react';
import { DESKTOP_APP_URL, webLimitsApply } from '../engine/webLimits.ts';
import { getStoredLicense } from '../engine/license/licenseVerifier.ts';
import type { LicenseVerificationResult } from '../engine/license/types.ts';
import { APP_VERSION } from '../version.ts';
import { isSoundEnabled, setSoundEnabled } from './ui/motion/feedback.ts';
import { PREFS_EVENT } from '../navigation/prefs.ts';
import { EgressTripwire } from './Privacy/EgressTripwire.tsx';
import { WindowControls } from './Navigator/WindowControls.tsx';
import { ReceiptSpike } from './Navigator/ReceiptSpike.tsx';

/** In the desktop app the header is the title bar: these areas drag the window (double-click maximises). */
const DRAG = { 'data-tauri-drag-region': true } as const;

export interface HeaderProps {
  onOpenPrivacyInfo?: () => void;
  onOpenLicense?: () => void;
  onOpenArchitecture?: () => void;
  isDark: boolean;
  /** Gets the click point so the new theme can grow out of the button. */
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  onOpenPalette?: () => void;
  proMode?: boolean;
  onTogglePro?: () => void;
  /** Breadcrumb after the brand, e.g. "CASE 02 / 07 · DOCUMENTS". */
  crumb?: string;
}

const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const Header: React.FC<HeaderProps> = ({
  onOpenPrivacyInfo,
  onOpenLicense,
  onOpenArchitecture,
  isDark,
  onToggleTheme,
  onOpenPalette,
  proMode = false,
  onTogglePro,
  crumb,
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
    // The command palette can change the sound setting too.
    const refreshSound = () => setSoundOn(isSoundEnabled());
    window.addEventListener(PREFS_EVENT, refreshSound);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('zeroegress:license-updated', refreshLic);
      window.removeEventListener(PREFS_EVENT, refreshSound);
    };
  }, []);

  const tier = license?.isValid && license.payload?.tier ? license.payload.tier.toUpperCase() : null;

  // Square outline button for the title bar: mono label, ink line, fills with ink on hover.
  const btn = 'ze-btn-line h-8 px-2.5 text-[11px] font-mono tracking-[0.08em] uppercase cursor-pointer';

  return (
    <header
      className="app-titlebar sticky top-0 z-40 w-full flex items-stretch bg-[var(--ze-paper)] border-b-[1.5px] border-[var(--ze-line)]"
      {...DRAG}
    >
      <div className="app-titlebar-inner flex-1 min-w-0 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 h-14 flex items-center justify-between gap-4" {...DRAG}>
        {/* Left: ink mark + the case breadcrumb, as on the Portal */}
        <div className="flex items-center gap-3 min-w-0 xl:shrink-0" {...DRAG}>
          <div className="w-8 h-8 shrink-0 bg-[var(--ze-ink)] text-[var(--ze-paper)] flex items-center justify-center" {...DRAG}>
            <Layers className="w-4 h-4" />
          </div>
          <div className="ze-label text-[12px] min-w-0 truncate text-zinc-100" {...DRAG}>
            <span className="font-semibold">ZeroEgress</span>
            {crumb && <span className="hidden md:inline text-zinc-500">{' // '}{crumb}</span>}
          </div>
          {/* The version matters for desktop updates; the website always runs the latest. */}
          {!webLimitsApply() && (
            <span className="pro-only ze-label shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0.5 border border-[var(--glass-hairline)] text-zinc-500" {...DRAG}>
              v{APP_VERSION}
            </span>
          )}
        </div>

        {/* Center: live egress badge + tripwire log */}
        <div className="hidden sm:flex items-center" {...DRAG}>
          <EgressTripwire onOpenAudit={onOpenPrivacyInfo} />
        </div>

        {/* Right: Actions, License & Theme Toggle */}
        <div className="flex items-center gap-1.5" {...DRAG}>
          {/* Search every tool (Ctrl/⌘+K) */}
          <button
            type="button"
            onClick={onOpenPalette}
            data-tour="search"
            className={`${btn} gap-2`}
            aria-label="Search tools and actions"
            title={`Search tools and actions (${MOD_KEY}+K)`}
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden lg:inline whitespace-nowrap">Search</span>
            <kbd className="hidden sm:inline whitespace-nowrap text-[10px] font-mono opacity-60">{MOD_KEY}K</kbd>
          </button>

          {/* Pro mode: shows technical details and shortcut hints */}
          <button
            type="button"
            onClick={onTogglePro}
            aria-pressed={proMode}
            className={`${btn} hidden sm:inline-flex gap-1.5 ${proMode ? '!bg-[var(--ze-ink)] !text-[var(--ze-paper)]' : ''}`}
            title={proMode ? 'Pro mode on: technical details and shortcut hints are shown' : 'Pro mode off: turn on to show technical details and shortcut hints'}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Pro</span>
          </button>

          {/* Offline / Online Network Indicator (the website's offline cache; the desktop app is always offline-ready) */}
          {webLimitsApply() && (
          <div
            className="ze-label hidden md:flex items-center gap-1.5 h-8 px-2 text-zinc-500"
            title={
              isOnline
                ? 'Online (PWA cached for offline use)'
                : 'Offline Mode Active (Running 100% locally)'
            }
          >
            {isOnline ? (
              <>
                <Wifi className="w-3 h-3" />
                <span className="hidden 2xl:inline whitespace-nowrap">PWA ready</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-accent" />
                <span className="text-accent font-semibold">Offline</span>
              </>
            )}
          </div>
          )}

          {/* Web only: the desktop app has the pro tools and no limits. */}
          {webLimitsApply() && (
            <a
              href={DESKTOP_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ze-btn-ink h-8 px-2.5 text-[11px] font-mono tracking-[0.08em] uppercase gap-1.5"
              title="Free desktop app: OCR, verified redaction, Compare, Workflows and no file size limits"
            >
              <MonitorDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline whitespace-nowrap">Desktop app</span>
            </a>
          )}

          {/* Receipts printed this session */}
          <ReceiptSpike buttonClassName={btn} />

          {/* Offline Compliance & Ed25519 Attestation Button */}
          <button
            type="button"
            onClick={onOpenLicense}
            className={`${btn} gap-1.5`}
            title="Compliance audit report and optional organization audit key"
          >
            <Key className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {tier ? `${tier}` : 'Compliance'}
            </span>
            {tier && (
              <span className="w-1.5 h-1.5 bg-accent" aria-hidden="true" />
            )}
          </button>

          {/* Architecture Dialog Trigger */}
          <button
            type="button"
            onClick={onOpenArchitecture}
            className={`${btn} pro-only hidden lg:inline-flex gap-1.5`}
            title="View system architecture and technical blueprint"
          >
            <FileCode2 className="w-3.5 h-3.5" />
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
            className={`${btn} w-8 !px-0`}
            aria-label={soundOn ? 'Turn off completion sound' : 'Turn on completion sound'}
            aria-pressed={soundOn}
            title={soundOn ? 'Completion sound: on' : 'Completion sound: off'}
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          {/* Theme: day (paper) or night shift */}
          <button
            type="button"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onToggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
            }}
            className={`${btn} gap-1.5`}
            aria-label={isDark ? 'Switch to day (light) theme' : 'Switch to night shift (dark) theme'}
            title={isDark ? 'Switch to day (light) theme' : 'Switch to night shift (dark) theme'}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline whitespace-nowrap">{isDark ? 'Day' : 'Night shift'}</span>
          </button>
        </div>
      </div>
      <WindowControls />
    </header>
  );
};
