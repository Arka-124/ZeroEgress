import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { MasterCategory } from '../../App.tsx';
import { CATEGORY_LABEL, isLocked, loadTools, openTool, type ToolDef } from '../../navigation/toolRegistry';
import { SENTENCE_VERBS, getHomeView, setHomeView, type HomeView } from '../../navigation/sentences';

/** Tab order, so the grid's columns carry the same case numbers as the folder tabs. */
const CATEGORY_ORDER: MasterCategory[] = ['universal', 'documents', 'images', 'media', 'data', 'privacy', 'workflows'];
/** PDF Studio has 36 tools; the grid shows the most used ones and links to the rest. */
const PDF_PICKS = ['pdf:compress', 'pdf:merge', 'pdf:split', 'pdf:organize', 'pdf:pdf-to-word', 'pdf:sign', 'pdf:protect', 'pdf:edit'];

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
 * Home: "I want to ___ this ___." with the tools for that sentence, or (the switch at the
 * top right) every tool at a glance. The sentence is the default; the choice is remembered.
 */
export const SentenceHome: React.FC = () => {
  const [view, setView] = useState<HomeView>(() => getHomeView());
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

  const columns = useMemo(() => {
    if (!tools) return [];
    const all = [...tools.values()];
    return CATEGORY_ORDER.map((cat, i) => {
      const inCat = all.filter((t) => t.category === cat);
      let shown = inCat.filter((t) => !t.pdfTool);
      let more: ToolDef | undefined;
      if (cat === 'documents') {
        shown = [...shown, ...PDF_PICKS.map((id) => tools.get(id)).filter((t): t is ToolDef => !!t)];
        more = tools.get('documents:studio');
      }
      return { cat, no: String(i + 1).padStart(2, '0'), shown, total: inCat.length, more, pdfCount: inCat.filter((t) => t.pdfTool).length };
    });
  }, [tools]);

  const choose = (v: HomeView) => {
    setView(v);
    setHomeView(v);
  };

  return (
    <section aria-label="Start here" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ze-label text-zinc-500">
          {view === 'sentence' ? '↳ Click the coloured words to change them' : `Every tool · ${tools?.size ?? '…'} in all · the app remembers your choice`}
        </p>
        <div role="group" aria-label="Home view" className="flex border-[1.5px] border-[var(--ze-line)]">
          {(['sentence', 'grid'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => choose(v)}
              className={`ze-label h-8 px-3 cursor-pointer transition-colors ${
                view === v ? 'bg-[var(--ze-ink)] text-[var(--ze-paper)]' : 'text-zinc-100 hover:bg-[var(--ze-card)]'
              }`}
            >
              {v === 'sentence' ? 'Sentence' : 'All tools'}
            </button>
          ))}
        </div>
      </div>

      {view === 'sentence' ? (
        <>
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
        </>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-x-5 gap-y-6 border-t-[1.5px] border-[var(--ze-line)] pt-4">
          {!tools && <p className="ze-label text-zinc-500">Loading tools…</p>}
          {columns.map((col) => (
            <div key={col.cat} className="min-w-0">
              <p className="ze-label text-zinc-500">
                {col.no} · {col.total} {col.total === 1 ? 'tool' : 'tools'}
              </p>
              <h2 className="mt-1 mb-2 text-sm font-bold text-zinc-100">{CATEGORY_LABEL[col.cat]}</h2>
              <ul className="space-y-0.5">
                {col.shown.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => openTool(t)}
                      title={t.description}
                      className="w-full truncate py-0.5 text-left text-[13px] text-zinc-300 hover:text-accent hover:underline underline-offset-4 cursor-pointer"
                    >
                      {t.title}
                      {isLocked(t) && <span className="ml-1 text-[10px] text-zinc-500">· desktop</span>}
                    </button>
                  </li>
                ))}
                {col.more && (
                  <li>
                    <button
                      type="button"
                      onClick={() => col.more && openTool(col.more)}
                      className="ze-label mt-1 inline-flex items-center gap-1 text-accent hover:underline underline-offset-4 cursor-pointer"
                    >
                      All {col.pdfCount} PDF tools <ArrowRight className="h-3 w-3" />
                    </button>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
