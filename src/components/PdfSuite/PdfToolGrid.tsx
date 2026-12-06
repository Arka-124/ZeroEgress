import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { webLimitsApply } from '../../engine/webLimits';
import { PDF_TOOLS, type Group } from './pdfTools';
import { DesktopGate, DesktopOnlyBadge } from '../WebLimits';
import { OPEN_PDF_TOOL_EVENT, clearRequestedPdfTool, peekRequestedPdfTool, setShownPdfTool } from '../../navigation/toolRegistry';
import { recordRecent } from '../../navigation/prefs';

const GROUP_ORDER: Group[] = ['Organize', 'Optimize', 'Convert to PDF', 'Convert from PDF', 'Edit & sign', 'Security', 'Intelligence & automation'];

const Loading: React.FC = () => (
  <div className="py-20 flex flex-col items-center justify-center space-y-3">
    <div className="w-8 h-8 rounded-full border-2 border-zinc-700 border-t-zinc-200 animate-spin" />
    <p className="text-xs font-mono text-zinc-400">Loading tool…</p>
  </div>
);

/** PDF Studio: every PDF tool in one searchable grid. */
export const PdfToolGrid: React.FC<{ initialTool?: string }> = ({ initialTool }) => {
  const [active, setActiveRaw] = useState<string | null>(() => peekRequestedPdfTool() ?? initialTool ?? null);
  const [query, setQuery] = useState('');

  const setActive = (id: string | null) => {
    if (id) recordRecent(`pdf:${id}`);
    setActiveRaw(id);
  };

  // The command palette and smart drop can open a tool while PDF Studio is already showing.
  useEffect(() => {
    clearRequestedPdfTool(); // mounted: a pending request (if any) is now in state
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (PDF_TOOLS.some((t) => t.id === id)) {
        clearRequestedPdfTool();
        setActiveRaw(id);
      }
    };
    window.addEventListener(OPEN_PDF_TOOL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PDF_TOOL_EVENT, onOpen);
  }, []);

  // Tell the ALL TOOLS menu which PDF tool is open, so it can mark it.
  useEffect(() => setShownPdfTool(active), [active]);
  useEffect(() => () => setShownPdfTool(null), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PDF_TOOLS;
    return PDF_TOOLS.filter((t) => `${t.title} ${t.description} ${t.keywords ?? ''} ${t.group}`.toLowerCase().includes(q));
  }, [query]);

  const tool = PDF_TOOLS.find((t) => t.id === active);
  if (tool) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setActive(null)}
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 px-2 py-1 -ml-2 rounded-md hover:bg-zinc-900 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All PDF tools
        </button>
        {tool.desktop ? (
          <DesktopGate tool={tool.desktop}>
            <Suspense fallback={<Loading />}>{tool.render()}</Suspense>
          </DesktopGate>
        ) : (
          <Suspense fallback={<Loading />}>{tool.render()}</Suspense>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-100">PDF Studio</h2>
          <p className="text-xs text-zinc-400 mt-1">
            {PDF_TOOLS.length} tools. Everything runs on this device — no uploads, no account.{webLimitsApply() ? ` Tools marked Desktop app run in the free desktop app.` : ''}
          </p>
        </div>
        <label className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools (e.g. sign, excel, ocr)"
            className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
            aria-label="Search PDF tools"
          />
        </label>
      </div>

      {GROUP_ORDER.map((group) => {
        const items = filtered.filter((t) => t.group === group);
        if (!items.length) return null;
        return (
          <section key={group} className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{group}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActive(t.id)}
                  className="lift group text-left p-4 rounded-xl border border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 cursor-pointer flex gap-3"
                >
                  <span className="w-10 h-10 shrink-0 rounded-lg bg-zinc-950 border border-zinc-800 group-hover:border-zinc-700 flex items-center justify-center">{t.icon}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                      {t.title}
                      {t.tag && (
                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-950/60 border border-violet-800/60 text-violet-300">{t.tag}</span>
                      )}
                      {t.desktop && <DesktopOnlyBadge tool={t.desktop} />}
                    </span>
                    <span className="block text-xs text-zinc-400 mt-0.5 leading-snug">{t.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!filtered.length && <p className="text-sm text-zinc-500 text-center py-10">No tool matches “{query}”.</p>}
    </div>
  );
};

export default PdfToolGrid;
