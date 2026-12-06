import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CornerDownLeft, Lock, Search, Star } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';
import {
  CATEGORY_DOT,
  CATEGORY_LABEL,
  isLocked,
  loadTools,
  openTool,
  searchTools,
  toolAccepts,
  type ToolDef,
} from '../../navigation/toolRegistry.ts';
import { getFavourites, getRecent, PREFS_EVENT, toggleFavourite } from '../../navigation/prefs.ts';
import { kindsOf } from '../../navigation/fileKinds.ts';

export interface PaletteCommand {
  id: string;
  title: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

type Row =
  | { type: 'tool'; key: string; tool: ToolDef }
  | { type: 'command'; key: string; command: PaletteCommand };

interface Section {
  title: string;
  rows: Row[];
}

const toolRow = (tool: ToolDef, prefix: string): Row => ({ type: 'tool', key: `${prefix}:${tool.id}`, tool });

/**
 * Ctrl/⌘+K: jump to any tool or run an app action. With files attached (from the
 * smart drop's "Search all tools"), only tools that can take those files are listed
 * and the files travel with the choice.
 */
export const CommandPalette: React.FC<{
  onClose: () => void;
  commands: PaletteCommand[];
  carryFiles?: File[] | null;
}> = ({ onClose, commands, carryFiles }) => {
  const [query, setQuery] = useState('');
  const [tools, setTools] = useState<ToolDef[]>([]);
  const [active, setActive] = useState(0);
  const [favs, setFavs] = useState<string[]>(() => getFavourites());
  const [recent, setRecent] = useState<string[]>(() => getRecent());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Mounted only while open, so state starts fresh each time.
  useEffect(() => {
    loadTools().then(setTools).catch(() => setTools([]));
  }, []);

  useEffect(() => {
    const refresh = () => {
      setFavs(getFavourites());
      setRecent(getRecent());
    };
    window.addEventListener(PREFS_EVENT, refresh);
    return () => window.removeEventListener(PREFS_EVENT, refresh);
  }, []);

  const usable = useMemo(() => {
    if (!carryFiles?.length) return tools;
    const kinds = kindsOf(carryFiles);
    return tools.filter((t) => !isLocked(t) && kinds.every((k) => toolAccepts(t, k)));
  }, [tools, carryFiles]);

  const sections: Section[] = useMemo(() => {
    const byId = new Map(usable.map((t) => [t.id, t]));
    const q = query.trim();
    if (q) {
      const words = q.toLowerCase().split(/\s+/);
      const cmds = carryFiles?.length
        ? []
        : commands.filter((c) => words.every((w) => `${c.title} ${c.keywords ?? ''}`.toLowerCase().includes(w)));
      return [
        { title: 'Tools', rows: searchTools(usable, q).slice(0, 40).map((t) => toolRow(t, 'r')) },
        { title: 'Actions', rows: cmds.map((c) => ({ type: 'command', key: `c:${c.id}`, command: c }) as Row) },
      ].filter((s) => s.rows.length > 0);
    }
    const out: Section[] = [];
    const fav = favs.map((id) => byId.get(id)).filter((t): t is ToolDef => Boolean(t));
    if (fav.length) out.push({ title: 'Favourites', rows: fav.map((t) => toolRow(t, 'f')) });
    const rec = recent.map((id) => byId.get(id)).filter((t): t is ToolDef => Boolean(t) && !favs.includes(t!.id));
    if (rec.length) out.push({ title: 'Recent', rows: rec.map((t) => toolRow(t, 'h')) });
    if (!carryFiles?.length) out.push({ title: 'Actions', rows: commands.map((c) => ({ type: 'command', key: `c:${c.id}`, command: c })) });
    const groups = new Map<string, ToolDef[]>();
    for (const t of usable) {
      const g = t.pdfTool ? 'PDF Studio' : CATEGORY_LABEL[t.category];
      groups.set(g, [...(groups.get(g) ?? []), t]);
    }
    for (const [title, list] of groups) out.push({ title, rows: list.map((t) => toolRow(t, 'a')) });
    return out;
  }, [usable, query, favs, recent, commands, carryFiles]);

  const flat = useMemo(() => sections.flatMap((s) => s.rows), [sections]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    if (row.type === 'tool') openTool(row.tool, carryFiles ?? undefined);
    else row.command.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(flat[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key.toLowerCase() === 's' && e.altKey) {
      const row = flat[active];
      if (row?.type === 'tool') {
        e.preventDefault();
        toggleFavourite(row.tool.id);
      }
    }
  };

  let index = -1;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh] bg-zinc-950/50 animate-in fade-in duration-100"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <GlassPanel
        variant="strong"
        liquid
        className="animate-pop-in w-full max-w-xl rounded-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 px-4 border-b border-zinc-800/80">
          <Search className="w-4 h-4 text-zinc-500 shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={carryFiles?.length ? `Pick a tool for ${carryFiles.length === 1 ? carryFiles[0].name : `${carryFiles.length} files`}…` : 'Search tools and actions…'}
            className="flex-1 bg-transparent py-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:outline-none"
            aria-label="Search tools and actions"
            aria-activedescendant={flat[active] ? `palette-row-${active}` : undefined}
            aria-controls="palette-list"
            role="combobox"
            aria-expanded="true"
          />
          <kbd className="text-[10px] font-mono text-zinc-500 border border-zinc-800 rounded px-1.5 py-0.5">Esc</kbd>
        </div>

        <div ref={listRef} id="palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto py-2">
          {sections.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-zinc-500">{tools.length ? `Nothing matches “${query}”.` : 'Loading tools…'}</p>
          )}
          {sections.map((section) => (
            <div key={section.title} className="pb-1">
              <p className="px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{section.title}</p>
              {section.rows.map((row) => {
                index += 1;
                const i = index;
                const isActive = i === active;
                return (
                  <div
                    key={row.key}
                    id={`palette-row-${i}`}
                    data-row-index={i}
                    role="option"
                    aria-selected={isActive}
                    onMouseMove={() => setActive(i)}
                    onClick={() => run(row)}
                    className={`mx-2 flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      isActive ? 'bg-zinc-800/70' : ''
                    }`}
                  >
                    {row.type === 'tool' ? (
                      <>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${CATEGORY_DOT[row.tool.category]}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 text-sm text-zinc-100">
                            <span className="truncate">{row.tool.title}</span>
                            {isLocked(row.tool) && (
                              <span className="inline-flex items-center gap-1 text-[9px] font-mono uppercase px-1.5 py-px rounded border border-amber-800/60 text-amber-300">
                                <Lock className="w-2.5 h-2.5" />
                                Desktop
                              </span>
                            )}
                          </span>
                          <span className="block text-[11px] text-zinc-500 truncate">{row.tool.description}</span>
                        </span>
                        <span className="hidden sm:inline text-[10px] font-mono text-zinc-500 shrink-0">{row.tool.group}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavourite(row.tool.id);
                          }}
                          className="p-1 rounded-md text-zinc-500 hover:text-amber-300 cursor-pointer"
                          aria-label={favs.includes(row.tool.id) ? `Remove ${row.tool.title} from favourites` : `Add ${row.tool.title} to favourites`}
                          title="Favourite (Alt+S)"
                        >
                          <Star className={`w-3.5 h-3.5 ${favs.includes(row.tool.id) ? 'fill-amber-300 text-amber-300' : ''}`} />
                        </button>
                      </>
                    ) : (
                      <>
                        <ArrowRight className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-sm text-zinc-100">{row.command.title}</span>
                        {row.command.hint && <kbd className="text-[10px] font-mono text-zinc-500 border border-zinc-800 rounded px-1.5 py-0.5">{row.command.hint}</kbd>}
                      </>
                    )}
                    {isActive && <CornerDownLeft className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 border-t border-zinc-800/80 text-[10px] font-mono text-zinc-500">
          <span>↑↓ move</span>
          <span>↵ open</span>
          <span>Alt+S favourite</span>
          {/* PDF Studio is the room the PDF tools live in, not a tool: not counted (as in ALL TOOLS). */}
          <span className="ml-auto">{usable.filter((t) => t.id !== 'documents:studio').length} tools</span>
        </div>
      </GlassPanel>
    </div>
  );
};
