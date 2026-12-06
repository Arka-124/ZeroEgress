import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownToLine, Files, Search, X } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';
import { CATEGORY_DOT, loadTools, openTool, suggestTools, type ToolDef } from '../../navigation/toolRegistry.ts';
import { deliverToCurrent, hasReceiver } from '../../navigation/intake.ts';
import { KIND_LABEL, kindsOf } from '../../navigation/fileKinds.ts';
import { formatBytes } from '../../utils/fileUtils';

export interface SmartDropRequest {
  files: File[];
  /** Where the files were dropped; the menu opens there. Missing for paste and open. */
  point?: { x: number; y: number };
  /** open: from Explorer's right-click menu or "Open with" in the desktop app. */
  source: 'drop' | 'paste' | 'open';
}

type Choice =
  | { kind: 'current'; key: string }
  | { kind: 'tool'; key: string; tool: ToolDef }
  | { kind: 'search'; key: string };

const PANEL_WIDTH = 380;

/**
 * Drop (or paste) a file anywhere that isn't a drop zone and the actions that fit it
 * fan out from the drop point. The first choice is always the obvious one, so Enter
 * (or 1) does the expected thing; Esc cancels and nothing is kept.
 */
export const SmartDrop: React.FC<{
  request: SmartDropRequest;
  currentLabel: string;
  onClose: () => void;
  onSearchAll: (files: File[]) => void;
}> = ({ request, currentLabel, onClose, onSearchAll }) => {
  const [tools, setTools] = useState<ToolDef[]>([]);
  const [active, setActive] = useState(0);
  // Mounted once per drop (keyed by the request), so this reads the tool on screen right now.
  const [canAddHere] = useState(() => hasReceiver());

  useEffect(() => {
    loadTools().then(setTools).catch(() => setTools([]));
  }, []);

  const kinds = useMemo(() => kindsOf(request.files), [request]);

  const choices: Choice[] = useMemo(() => {
    const list: Choice[] = [];
    if (canAddHere) list.push({ kind: 'current', key: 'current' });
    for (const tool of suggestTools(tools, kinds, request.files.length, canAddHere ? 5 : 6)) {
      list.push({ kind: 'tool', key: tool.id, tool });
    }
    list.push({ kind: 'search', key: 'search' });
    return list;
  }, [request, tools, kinds, canAddHere]);

  const choose = (c: Choice | undefined) => {
    if (!c) return;
    const files = request.files;
    onClose();
    if (c.kind === 'current') deliverToCurrent(files);
    else if (c.kind === 'tool') openTool(c.tool, files);
    else onSearchAll(files);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((i) => Math.min(choices.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(choices[active]);
      } else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const c = choices[Number(e.key) - 1];
        if (c) {
          e.preventDefault();
          choose(c);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const total = request.files.reduce((s, f) => s + f.size, 0);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(PANEL_WIDTH, vw - 32);
  const estHeight = 120 + choices.length * 52;
  const point = request.point ?? { x: vw / 2, y: vh / 3 };
  const left = Math.max(16, Math.min(vw - width - 16, point.x - width / 2));
  const top = Math.max(16, Math.min(vh - estHeight - 16, point.y - 40));
  const origin = `${point.x - left}px ${point.y - top}px`;

  return (
    <div
      className="fixed inset-0 z-[60] bg-zinc-950/35"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className="absolute" style={{ left, top, width }}>
        <GlassPanel
          variant="strong"
          liquid
          specular
          className="smart-drop-panel rounded-2xl p-2"
          style={{ transformOrigin: origin }}
          role="dialog"
          aria-modal="true"
          aria-label="Choose what to do with these files"
        >
          <div className="flex items-start gap-3 px-2.5 pt-2 pb-3">
            <span className="w-9 h-9 rounded-xl bg-accent-soft border border-accent/30 grid place-items-center shrink-0">
              <Files className="w-4.5 h-4.5 text-accent" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-zinc-100 truncate">
                {request.files.length === 1 ? request.files[0].name : `${request.files.length} files`}
              </span>
              <span className="flex flex-wrap items-center gap-1.5 mt-1">
                {kinds.map((k) => (
                  <span key={k} className="text-[10px] font-mono px-1.5 py-px rounded bg-zinc-800/80 text-zinc-300">
                    {KIND_LABEL[k]}
                  </span>
                ))}
                <span className="text-[10px] font-mono text-zinc-500">{formatBytes(total, 1)}</span>
                {request.source === 'paste' && <span className="text-[10px] font-mono text-zinc-500">· pasted</span>}
                {request.source === 'open' && <span className="text-[10px] font-mono text-zinc-500">· opened</span>}
              </span>
            </span>
            <button type="button" onClick={onClose} className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer" aria-label="Cancel">
              <X className="w-4 h-4" />
            </button>
          </div>

          <ul className="space-y-0.5" role="listbox" aria-label="Actions">
            {choices.map((c, i) => {
              const isActive = i === active;
              return (
                <li
                  key={c.key}
                  role="option"
                  aria-selected={isActive}
                  style={{ animationDelay: `${40 + i * 38}ms` }}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(c)}
                  className={`smart-drop-item flex items-center gap-3 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                    isActive ? 'bg-zinc-800/70' : ''
                  }`}
                >
                  <kbd className="w-5 h-5 grid place-items-center text-[10px] font-mono rounded border border-zinc-700/80 text-zinc-400 shrink-0">
                    {i + 1}
                  </kbd>
                  {c.kind === 'current' && (
                    <>
                      <ArrowDownToLine className="w-4 h-4 text-accent shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-zinc-100">Add to the open tool</span>
                        <span className="block text-[11px] text-zinc-500 truncate">{currentLabel}</span>
                      </span>
                    </>
                  )}
                  {c.kind === 'tool' && (
                    <>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${CATEGORY_DOT[c.tool.category]}`} aria-hidden="true" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-zinc-100 truncate">{c.tool.title}</span>
                        <span className="block text-[11px] text-zinc-500 truncate">{c.tool.description}</span>
                      </span>
                    </>
                  )}
                  {c.kind === 'search' && (
                    <>
                      <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span className="flex-1 text-sm text-zinc-300">Search all tools…</span>
                      <kbd className="text-[10px] font-mono text-zinc-500 border border-zinc-800 rounded px-1.5 py-0.5">Ctrl K</kbd>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {tools.length === 0 && <p className="px-3 py-2 text-[11px] font-mono text-zinc-500">Finding tools…</p>}
        </GlassPanel>
      </div>
    </div>
  );
};
