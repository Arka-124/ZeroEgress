import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';
import { setTourDone } from '../../navigation/prefs.ts';

interface Step {
  target: string;
  title: string;
  body: string;
}

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const STEPS: Step[] = [
  {
    target: '[data-tour="workspace"]',
    title: 'Drop a file anywhere',
    body: `Drag files onto the page or paste one with ${MOD}+V. Everything runs on this device. Nothing is uploaded.`,
  },
  {
    target: '[data-tour="search"]',
    title: 'Pick an action',
    body: `When you drop a file, ZeroEgress suggests what you can do with it. Or press ${MOD}+K to search every tool.`,
  },
  {
    target: '[data-tour="privacy"]',
    title: 'Check the proof',
    body: 'Each job records how many network requests it made (zero). Open the live network audit here at any time.',
  },
];

const CARD_WIDTH = 340;

/** Three short steps on the first visit. Skippable; can be replayed from the command palette. */
export const FirstRunTour: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(STEPS[step].target);
    const r = el?.getBoundingClientRect();
    setRect(r && r.width > 0 && r.height > 0 ? r : null);
  }, [step]);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(STEPS[step].target);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const frame = requestAnimationFrame(measure);
    const t = window.setTimeout(measure, 350); // after the smooth scroll settles
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure]);

  const finish = useCallback(() => {
    setTourDone(true);
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (step < STEPS.length - 1) setStep(step + 1);
        else finish();
      } else if (e.key === 'ArrowLeft' && step > 0) setStep(step - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, finish]);

  const s = STEPS[step];
  const pad = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_WIDTH, vw - 32);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const below = rect.bottom + 16 + 200 < vh;
    const top = below ? rect.bottom + 14 : Math.max(16, rect.top - 14 - 200);
    const left = Math.max(16, Math.min(vw - width - 16, rect.left + rect.width / 2 - width / 2));
    cardStyle = { position: 'fixed', top, left, width };
  } else {
    cardStyle = { position: 'fixed', top: vh / 2 - 100, left: vw / 2 - width / 2, width };
  }

  return (
    <div className="fixed inset-0 z-[64]" role="presentation">
      {rect ? (
        <div
          className="tour-spotlight"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
          aria-hidden="true"
        />
      ) : (
        <div className="fixed inset-0 bg-black/55" aria-hidden="true" />
      )}
      <div style={{ ...cardStyle, zIndex: 66 }}>
        <GlassPanel key={step} variant="strong" liquid className="animate-pop-in rounded-2xl p-4" role="dialog" aria-modal="true" aria-labelledby="tour-title">
          <div className="flex items-center gap-2 pb-2">
            <Sparkles className="w-4 h-4 text-accent" />
            <span className="text-[10px] font-mono text-zinc-500">
              {step + 1} of {STEPS.length}
            </span>
            <button type="button" onClick={finish} className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-200 cursor-pointer">
              Skip tour
            </button>
          </div>
          <h2 id="tour-title" className="font-display text-base font-semibold text-zinc-100">
            {s.title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">{s.body}</p>
          <div className="mt-4 flex items-center gap-2">
            <div className="flex gap-1.5" aria-hidden="true">
              {STEPS.map((_, i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? 'w-5 bg-accent' : 'w-1.5 bg-zinc-700'}`} />
              ))}
            </div>
            <div className="ml-auto flex gap-2">
              {step > 0 && (
                <button
                  type="button"
                  onClick={() => setStep(step - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg text-zinc-300 hover:bg-zinc-800/70 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={() => (step < STEPS.length - 1 ? setStep(step + 1) : finish())}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-accent text-accent-contrast hover:opacity-90 active:scale-95 transition cursor-pointer"
              >
                {step < STEPS.length - 1 ? (
                  <>
                    Next
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Got it
                  </>
                )}
              </button>
            </div>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
};
