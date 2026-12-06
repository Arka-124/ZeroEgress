import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Home } from 'lucide-react';
import type { MasterCategory } from '../../App.tsx';
import { CATEGORY_LABEL, isLocked, loadTools, openTool, type ToolDef } from '../../navigation/toolRegistry';
import { SENTENCE_VERBS } from '../../navigation/sentences';

/** Tab order, so the menu's columns carry the same case numbers as the folder tabs.
 *  The Universal Converter (case 01) is the Home button at the top of the menu instead. */
const CATEGORY_ORDER: MasterCategory[] = ['universal', 'documents', 'images', 'media', 'data', 'privacy', 'workflows'];
/** The most used PDF tools, listed in the menu itself; the submenu has all of them. */
const PDF_PICKS = ['pdf:compress', 'pdf:merge', 'pdf:split', 'pdf:organize', 'pdf:pdf-to-word', 'pdf:jpg-to-pdf', 'pdf:edit', 'pdf:sign', 'pdf:protect', 'pdf:ocr'];

/** A word in the sentence that opens a short list of alternatives. */
const WordPicker: React.FC<{
  label: string;
  value: string;
  options: string[];
  onPick: (index: number) => void;
}> = ({ label, value, options, onPick }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={wrap} className="relative inline-block">
      <button
        type="button"
        className="ze-word"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${value}. Change it`}
        onClick={() => setOpen((o) => !o)}
      >
        {value}
      </button>
      {open && (
        <span
          role="menu"
          aria-label={label}
          className="ze-folder animate-pop-in absolute left-0 top-full z-40 mt-3 flex min-w-[12rem] flex-col p-1.5 text-base font-semibold tracking-normal"
        >
          {options.map((o, i) => (
            <button
              key={o}
              type="button"
              role="menuitemradio"
              aria-checked={o === value}
              autoFocus={o === value}
              onClick={() => {
                onPick(i);
                setOpen(false);
              }}
              className={`flex items-center justify-between gap-3 px-3 py-2 text-left outline-none cursor-pointer hover:bg-[var(--ze-ink)] hover:text-[var(--ze-paper)] focus-visible:bg-[var(--ze-ink)] focus-visible:text-[var(--ze-paper)] ${
                o === value ? 'text-accent' : 'text-zinc-100'
              }`}
            >
              {o}
              {o === value && <span className="ze-label text-[10px]">now</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
};

const LockTag: React.FC = () => (
  <span className="ze-label ml-2 inline-block border border-current px-1 py-px align-middle text-[9px] text-amber-700 dark:text-amber-300">desktop app</span>
);

/**
 * The ALL TOOLS dropdown: every tool by category, in the folder tabs' order. PDF Studio's
 * full list opens as a submenu when you hover (or focus, or click) "All 36 PDF tools".
 * Picking a tool opens its page directly.
 */
const AllToolsMenu: React.FC<{ tools: Map<string, ToolDef> | null; current?: string }> = ({ tools, current }) => {
  const [open, setOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open) {
      setPdfOpen(false);
      return;
    }
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pdfOpen) setPdfOpen(false);
        else setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, pdfOpen]);

  const columns = useMemo(() => {
    if (!tools) return [];
    const all = [...tools.values()];
    return CATEGORY_ORDER.map((cat, i) => {
      const inCat = all.filter((t) => t.category === cat);
      // "PDF Studio" is the place the PDF tools live, not a tool of its own: not listed or counted.
      const own = inCat.filter((t) => !t.pdfTool && t.id !== 'documents:studio');
      const pdf = inCat.filter((t) => t.pdfTool);
      const picks = cat === 'documents' ? PDF_PICKS.map((id) => tools.get(id)).filter((t): t is ToolDef => !!t) : [];
      return { cat, no: String(i + 1).padStart(2, '0'), own, picks, pdf, total: own.length + pdf.length };
    }).filter((c) => c.cat !== 'universal');
  }, [tools]);

  /** The PDF tools not already listed in the menu, grouped as in the studio ("Organize", …). */
  const pdfRest = useMemo(() => {
    const docs = columns.find((c) => c.cat === 'documents');
    const listed = new Set(docs?.picks.map((t) => t.id));
    return (docs?.pdf ?? []).filter((t) => !listed.has(t.id));
  }, [columns]);
  const pdfGroups = useMemo(() => {
    const groups = new Map<string, ToolDef[]>();
    for (const t of pdfRest) {
      const g = t.group.replace(/^PDF · /, '');
      groups.set(g, [...(groups.get(g) ?? []), t]);
    }
    return [...groups.entries()];
  }, [pdfRest]);

  const home = tools?.get('universal');
  const toolCount = (home ? 1 : 0) + columns.reduce((n, c) => n + c.total, 0);

  // "You are here": the tool open right now is filled with ink, like a selected row.
  const here = '!bg-[var(--ze-ink)] !text-[var(--ze-paper)] !no-underline font-semibold';
  const currentInRest = pdfRest.some((t) => t.id === current);

  const pick = (t: ToolDef) => {
    setOpen(false);
    openTool(t);
  };

  // Keep the upward-opening submenu inside the window.
  const subRef = useRef<HTMLDivElement>(null);
  const [subShift, setSubShift] = useState(0);
  useLayoutEffect(() => {
    if (!pdfOpen) {
      setSubShift(0);
      return;
    }
    const el = subRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top - subShift;
    setSubShift(top < 8 ? 8 - top : 0);
    // Measured once per opening; subShift is read only to undo the previous nudge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfOpen]);

  // A short delay before the submenu closes, so moving the pointer into it doesn't drop it.
  const showPdf = () => {
    window.clearTimeout(closeTimer.current);
    setPdfOpen(true);
  };
  const hidePdf = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setPdfOpen(false), 180);
  };
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const item = 'block w-full py-1 px-2 -mx-2 text-left text-[13px] leading-snug text-zinc-300 outline-none hover:text-accent focus-visible:text-accent hover:underline underline-offset-4 cursor-pointer';

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`ze-label h-8 px-3 inline-flex items-center gap-2 border-[1.5px] border-[var(--ze-line)] cursor-pointer transition-colors ${
          open ? 'bg-[var(--ze-ink)] text-[var(--ze-paper)]' : 'text-zinc-100 hover:bg-[var(--ze-card)]'
        }`}
      >
        All tools{tools ? ` · ${toolCount}` : ''}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="All tools"
          className="ze-folder animate-pop-in absolute right-0 top-full z-50 mt-2 w-[min(96vw,1080px)] origin-top-right p-5"
        >
          {!tools && <p className="ze-label text-zinc-500">Loading tools…</p>}
          {home && current !== 'universal' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b-[1.5px] border-[var(--ze-line)] pb-4">
              {/* Home: the Universal Converter, where the app opens. */}
              <button
                type="button"
                role="menuitem"
                onClick={() => pick(home)}
                className="ze-btn-line h-9 px-4 text-sm cursor-pointer"
              >
                <Home className="h-4 w-4" />
                Home · Universal Converter
              </button>
              <p className="ze-label text-zinc-500">Any file to any format · 114 formats</p>
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-5">
            {columns.map((col) => {
              return (
              <div key={col.cat} className="min-w-0 px-2.5 pb-2">
                <p className="ze-label text-zinc-500">
                  {col.no} · {col.total} {col.total === 1 ? 'tool' : 'tools'}
                </p>
                <p className="mt-1 mb-1.5 pb-1.5 text-sm font-bold text-zinc-100 border-b border-[var(--glass-hairline)]">{CATEGORY_LABEL[col.cat]}</p>
                {[...col.own, ...col.picks].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitem"
                    title={t.description}
                    onClick={() => pick(t)}
                    aria-current={t.id === current ? 'page' : undefined}
                    className={t.id === current ? `${item} ${here}` : item}
                  >
                    {t.title}
                    {isLocked(t) && <span className="ml-1 text-[10px] text-zinc-500">· desktop</span>}
                  </button>
                ))}
                {col.pdf.length > 0 && (
                  <div className="relative" onPointerEnter={showPdf} onPointerLeave={hidePdf}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={pdfOpen}
                      onClick={() => setPdfOpen((o) => !o)}
                      onFocus={showPdf}
                      className={`ze-label mt-1 flex w-full items-center justify-between gap-1 py-1.5 px-2 -mx-2 whitespace-nowrap cursor-pointer outline-none ${
                        pdfOpen ? 'bg-[var(--ze-ink)] text-[var(--ze-paper)]' : 'text-accent hover:bg-[var(--ze-ink)] hover:text-[var(--ze-paper)]'
                      }`}
                    >
                      <span>
                        {pdfRest.length} more PDF tools
                        {/* The open tool is in here: say so on the button too. */}
                        {currentInRest && <span className="ml-1.5 inline-block h-1.5 w-1.5 bg-accent align-middle" aria-label="(the open tool is in this list)" />}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>

                    {pdfOpen && (
                      // pl-2 bridges the gap so the pointer can travel into the submenu.
                      // It opens upwards from the button (its bottom lines up with the button's), and is
                      // nudged down only if that would run off the top of the window.
                      <div ref={subRef} className="absolute left-full bottom-0 z-10 pl-2" style={{ transform: subShift ? `translateY(${subShift}px)` : undefined }}>
                        <div
                          role="menu"
                          aria-label="PDF tools"
                          className="ze-folder animate-pop-in w-[min(80vw,720px)] max-h-[70vh] overflow-y-auto p-4 grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-3"
                        >
                          {pdfGroups.map(([group, list]) => (
                            <div key={group} className="min-w-0">
                              <p className="ze-label text-zinc-500 mb-1">{group}</p>
                              {list.map((t) => (
                                <button
                    key={t.id}
                    type="button"
                    role="menuitem"
                    title={t.description}
                    onClick={() => pick(t)}
                    aria-current={t.id === current ? 'page' : undefined}
                    className={t.id === current ? `${item} ${here}` : item}
                  >
                                  {t.title}
                                  {isLocked(t) && <span className="ml-1 text-[10px] text-zinc-500">· desktop</span>}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * "I want to ___ this ___." with the three best tools for that sentence. It sits above the
 * folder tabs on every tab; the ALL TOOLS dropdown beside it lists everything else.
 */
export const SentenceHome: React.FC<{ currentToolId?: string }> = ({ currentToolId }) => {
  const [tools, setTools] = useState<Map<string, ToolDef> | null>(null);
  const [verbIndex, setVerbIndex] = useState(0);
  const [nounIndex, setNounIndex] = useState(0);

  useEffect(() => {
    let live = true;
    void loadTools().then((all) => live && setTools(new Map(all.map((t) => [t.id, t]))));
    return () => {
      live = false;
    };
  }, []);

  const verb = SENTENCE_VERBS[verbIndex];
  const noun = verb.nouns[Math.min(nounIndex, verb.nouns.length - 1)];
  const picks = tools ? noun.tools.map((id) => tools.get(id)).filter((t): t is ToolDef => !!t) : [];

  return (
    <section aria-label="Start here" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ze-label text-zinc-500">↳ Click the coloured words to change them</p>
        <AllToolsMenu tools={tools} current={currentToolId} />
      </div>

      <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.08] tracking-[-0.035em] text-zinc-100">
        I want to{' '}
        <WordPicker
          label="What to do"
          value={verb.word}
          options={SENTENCE_VERBS.map((v) => v.word)}
          onPick={(i) => {
            setVerbIndex(i);
            // Keep the noun if the new verb has it; otherwise start from its first.
            const same = SENTENCE_VERBS[i].nouns.findIndex((n) => n.word === noun.word);
            setNounIndex(same >= 0 ? same : 0);
          }}
        />{' '}
        this{' '}
        <WordPicker label="What to do it to" value={noun.word} options={verb.nouns.map((n) => n.word)} onPick={setNounIndex} />.
      </h1>

      <div className="grid grid-cols-1 sm:grid-cols-3 border-t-[1.5px] border-[var(--ze-line)]">
        {!tools && <p className="ze-label py-6 text-zinc-500">Loading tools…</p>}
        {picks.map((t, i) => (
          <button
            key={t.id}
            type="button"
            onClick={() => openTool(t)}
            className={`group flex flex-col items-start gap-1.5 py-5 pr-6 text-left cursor-pointer ${
              i < picks.length - 1 ? 'sm:mr-6 sm:border-r-[1.5px] sm:border-[var(--ze-line)] border-b sm:border-b-0 border-[var(--glass-hairline)]' : ''
            }`}
          >
            <span className="ze-label text-zinc-500">
              {String(i + 1).padStart(2, '0')} · {noun.word}
            </span>
            <span className="flex items-center gap-2 text-xl font-bold tracking-tight text-zinc-100 group-hover:text-accent">
              {t.title}
              <ArrowRight className="h-4 w-4 opacity-0 -translate-x-1 transition-all group-hover:opacity-100 group-hover:translate-x-0" />
            </span>
            <span className="text-sm leading-snug text-zinc-400">
              {t.description}
              {isLocked(t) && <LockTag />}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
};
