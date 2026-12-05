import React, { useEffect, useState } from 'react';
import {
  FolderSync,
  Play,
  Square,
  FolderOpen,
  ShieldCheck,
  CircleCheck,
  CircleX,
  SkipForward,
  RefreshCw,
  HardDrive,
  Clock,
  TriangleAlert,
  MonitorDown,
} from 'lucide-react';
import { engine, isTauriEnvironment } from '../../engine';
import type { WatchFolderConfig, WatchFolderEvent } from '../../engine/types.ts';
import { formatBytes } from '../../utils/fileUtils.ts';
import { FFMPEG_INSTALL_HINT, getNativeCapabilities } from '../../utils/nativeCapabilities.ts';
import { DESKTOP_APP_URL } from '../../engine/webLimits.ts';

export interface WatchFoldersProps {
  onOpenLicense?: () => void;
}

type WatchRule = 'webp' | 'metadata' | 'mp3';

const RULES: { id: WatchRule; label: string; hint: string }[] = [
  { id: 'webp', label: 'Image → WebP', hint: 'PNG, JPEG and WebP images are re-encoded to lossless WebP.' },
  {
    id: 'metadata',
    label: 'Image metadata stripper',
    hint: 'PNG, JPEG and WebP images are re-encoded in their own format, dropping EXIF, XMP and ICC data.',
  },
  {
    id: 'mp3',
    label: 'Media → MP3 audio',
    hint: 'Audio and video files have their audio track extracted to 192 kbps MP3. Needs FFmpeg installed.',
  },
];

const POLL_INTERVAL_MS = 1500;

const EventIcon: React.FC<{ status: WatchFolderEvent['status'] }> = ({ status }) => {
  if (status === 'processed') return <CircleCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />;
  if (status === 'error') return <CircleX className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />;
  if (status === 'skipped') return <SkipForward className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />;
  return <RefreshCw className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />;
};

export const WatchFolders: React.FC<WatchFoldersProps> = ({ onOpenLicense }) => {
  const isDesktop = isTauriEnvironment();

  const [inputDir, setInputDir] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [ruleType, setRuleType] = useState<WatchRule>('webp');
  const [watcherId, setWatcherId] = useState<string | null>(null);
  const [status, setStatus] = useState<WatchFolderConfig | null>(null);
  const [localEvents, setLocalEvents] = useState<WatchFolderEvent[]>([]);
  const [ffmpegAvailable, setFfmpegAvailable] = useState<boolean | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const isWatching = Boolean(watcherId && status?.isActive !== false);

  useEffect(() => {
    let cancelled = false;
    getNativeCapabilities().then((caps) => {
      if (!cancelled) setFfmpegAvailable(caps ? caps.ffmpeg_cli_available : null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll the native watcher for real counts and its event log.
  useEffect(() => {
    if (!watcherId || !engine.getWatchFolderStatuses) return;
    let cancelled = false;
    const poll = async () => {
      const statuses = await engine.getWatchFolderStatuses!();
      if (cancelled) return;
      const current = statuses.find((s) => s.id === watcherId);
      if (current) setStatus(current);
    };
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [watcherId]);

  const handleStartWatching = async () => {
    if (!engine.startWatchFolder || !inputDir.trim() || !outputDir.trim()) return;
    setIsStarting(true);
    setLocalEvents([]);
    setStatus(null);

    const config: WatchFolderConfig = {
      id: `watch_${Date.now()}`,
      name: `Pipeline [${ruleType.toUpperCase()}]`,
      inputPath: inputDir.trim(),
      outputPath: outputDir.trim(),
      targetFormat: ruleType,
      isActive: true,
      filesProcessed: 0,
    };

    try {
      const handle = await engine.startWatchFolder(config, (event) => {
        setLocalEvents((prev) => [event, ...prev].slice(0, 20));
      });
      // An empty id means the engine refused the rule or folder and already logged why.
      if (handle.id) setWatcherId(handle.id);
    } finally {
      setIsStarting(false);
    }
  };

  const handleStopWatching = async () => {
    if (!watcherId) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('stop_watch_folder_native', { watcherId });
    } catch {
      // The watcher may already be gone; the poll below reports the final state.
    }
    const statuses = (await engine.getWatchFolderStatuses?.()) ?? [];
    setStatus(statuses.find((s) => s.id === watcherId) ?? null);
    setWatcherId(null);
  };

  const events = [...(status?.recentEvents ?? []), ...localEvents].sort((a, b) => b.timestamp - a.timestamp);
  const selectedRule = RULES.find((r) => r.id === ruleType)!;
  const mp3Blocked = ruleType === 'mp3' && ffmpegAvailable === false;
  const canStart = isDesktop && !isStarting && !mp3Blocked && inputDir.trim() !== '' && outputDir.trim() !== '';

  return (
    <div className="space-y-6">
      {/* Title & Introduction */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <FolderSync className="w-6 h-6 text-emerald-400" />
            <span>Watch Folders</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-800 text-emerald-400 font-semibold">
              DESKTOP
            </span>
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Files dropped into a folder on this computer are converted automatically into another folder. Originals are never changed, and nothing leaves the device.
          </p>
        </div>

        {onOpenLicense && (
          <button
            type="button"
            onClick={onOpenLicense}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer border-emerald-800 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/40"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Compliance Audit</span>
          </button>
        )}
      </div>

      {!isDesktop && (
        <div className="p-4 rounded-xl border border-sky-900/70 bg-sky-950/30 text-xs text-sky-200 flex items-start gap-3">
          <MonitorDown className="w-5 h-5 text-sky-400 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Watch folders need the ZeroEgress desktop app.</p>
            <p className="text-sky-300/80">
              A web page cannot watch folders on your disk. Install the desktop build for Windows, macOS or Linux to run these pipelines in the background.
            </p>
            <a
              href={DESKTOP_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block mt-1 font-mono underline underline-offset-2 hover:text-zinc-50"
            >
              Get the desktop app →
            </a>
          </div>
        </div>
      )}

      {/* Folder configuration */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 space-y-3">
          <label htmlFor="watch-input-dir" className="flex items-center justify-between text-xs font-semibold text-zinc-300">
            <span className="flex items-center gap-1.5">
              <FolderOpen className="w-4 h-4 text-zinc-400" />
              <span>Folder to watch</span>
            </span>
            <span className="text-[10px] font-mono text-zinc-500">Must already exist</span>
          </label>
          <input
            id="watch-input-dir"
            type="text"
            value={inputDir}
            onChange={(e) => setInputDir(e.target.value)}
            disabled={isWatching || !isDesktop}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-zinc-700 disabled:opacity-60"
            placeholder="C:\Users\you\Documents\ZeroEgress\Incoming"
          />
          <p className="text-[10px] text-zinc-500">New or changed files here are converted once they finish copying.</p>
        </div>

        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 space-y-3">
          <label htmlFor="watch-output-dir" className="flex items-center justify-between text-xs font-semibold text-zinc-300">
            <span className="flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-zinc-400" />
              <span>Output folder</span>
            </span>
            <span className="text-[10px] font-mono text-zinc-500">Must already exist</span>
          </label>
          <input
            id="watch-output-dir"
            type="text"
            value={outputDir}
            onChange={(e) => setOutputDir(e.target.value)}
            disabled={isWatching || !isDesktop}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-zinc-700 disabled:opacity-60"
            placeholder="C:\Users\you\Documents\ZeroEgress\Converted"
          />
          <p className="text-[10px] text-zinc-500">Results are saved as &lt;name&gt;_converted.&lt;ext&gt;.</p>
        </div>
      </div>

      {/* Rule selector & controls */}
      <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-zinc-300">Rule:</span>
            <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-1 gap-1 text-xs font-mono">
              {RULES.map((rule) => (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() => setRuleType(rule.id)}
                  disabled={isWatching}
                  aria-pressed={ruleType === rule.id}
                  className={`px-3 py-1 rounded transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    ruleType === rule.id ? 'bg-zinc-200 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {rule.label}
                </button>
              ))}
            </div>
          </div>

          {isWatching ? (
            <button
              type="button"
              onClick={() => void handleStopWatching()}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop watching</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartWatching()}
              disabled={!canStart}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isStarting ? 'Starting…' : 'Start watching'}</span>
            </button>
          )}
        </div>
        <p className="text-[11px] text-zinc-500">{selectedRule.hint}</p>
        {mp3Blocked && (
          <div className="p-3 rounded-lg border border-amber-900/70 bg-amber-950/30 text-[11px] text-amber-200 flex items-start gap-2">
            <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>FFmpeg was not found on this computer. {FFMPEG_INSTALL_HINT}</span>
          </div>
        )}
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/60">
          <div className="text-[10px] font-mono text-zinc-500 uppercase">Status</div>
          <div className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
            <span className={`w-2 h-2 rounded-full ${isWatching ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-600'}`} />
            <span className={isWatching ? 'text-emerald-400' : 'text-zinc-400'}>{isWatching ? 'WATCHING' : 'IDLE'}</span>
          </div>
        </div>
        <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/60">
          <div className="text-[10px] font-mono text-zinc-500 uppercase">Files converted</div>
          <div className="text-sm font-bold text-zinc-200 mt-0.5 font-mono">{status?.filesProcessed ?? 0}</div>
        </div>
        <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/60">
          <div className="text-[10px] font-mono text-zinc-500 uppercase">Input read</div>
          <div className="text-sm font-bold text-zinc-200 mt-0.5 font-mono">{formatBytes(status?.bytesProcessed ?? 0)}</div>
        </div>
        <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/60">
          <div className="text-[10px] font-mono text-zinc-500 uppercase">Network</div>
          <div className="text-sm font-bold text-emerald-400 mt-0.5 font-mono">Not used</div>
        </div>
      </div>

      {/* Activity log */}
      <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/40 space-y-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-zinc-400" />
          <h3 className="text-xs font-semibold text-zinc-300">Activity</h3>
        </div>

        <div className="max-h-56 overflow-y-auto space-y-2 font-mono text-xs pr-1" aria-live="polite">
          {events.length === 0 ? (
            <p className="text-[11px] text-zinc-500">
              {isDesktop ? 'Nothing yet. Start watching, then copy a file into the watched folder.' : 'Available in the desktop app.'}
            </p>
          ) : (
            events.map((evt, idx) => (
              <div
                key={`${evt.timestamp}-${idx}`}
                className="flex items-start justify-between p-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 text-[11px]"
              >
                <div className="flex items-start gap-2">
                  <EventIcon status={evt.status} />
                  <div>
                    <span className="font-semibold text-zinc-300">{evt.fileName}: </span>
                    <span className="text-zinc-400">{evt.details}</span>
                  </div>
                </div>
                <span className="text-[10px] text-zinc-500 shrink-0 ml-2">{new Date(evt.timestamp).toLocaleTimeString()}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default WatchFolders;
