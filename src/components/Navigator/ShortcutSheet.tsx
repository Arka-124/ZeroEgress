import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, X } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';

const isTyping = (el: Element | null): boolean =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Anywhere',
    keys: [
      [`${MOD} K`, 'Search tools and actions'],
      ['/', 'Search tools and actions'],
      ['Alt 1 – 7', 'Jump to a category'],
      [`${MOD} V`, 'Paste a file to start'],
      ['?', 'Hold for this sheet'],
      ['Esc', 'Close any panel'],
      ['Esc Esc', 'Panic: wipe every file from this page'],
    ],
  },
  {
    title: 'Files',
    keys: [
      ['Space', 'Quick Look the file under the pointer'],
      ['Hold Space', 'Peek, then let go'],
      ['Drop', 'Suggest actions for the files'],
    ],
  },
  {
    title: 'PDF page grid',
    keys: [
      ['h j k l', 'Move between pages'],
      ['Space', 'Select the page'],
      ['r  /  R', 'Rotate right / left'],
      ['x', 'Delete'],
      ['y  /  o', 'Duplicate / blank page'],
      ['J  /  K', 'Move the page later / earlier'],
      ['u  /  U', 'Undo / redo'],
    ],
  },
  {
    title: 'Pickers',
    keys: [
      ['↑ ↓', 'Move'],
      ['↵', 'Open'],
      ['1 – 9', 'Pick an action in smart drop'],
      ['Alt S', 'Favourite a tool in search'],
      [`${MOD} Z`, 'Undo in workflows and the page grid'],
    ],
  },
];

const HOLD_MS = 300;

/** Hold "?" to see every shortcut; tap it to keep the sheet open. */
export const ShortcutSheet: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange }) => {
  const openedAt = useRef(0);
  const [heldOpen, setHeldOpen] = useState(false);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onOpenChange(false);
        return;
      }
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || isTyping(document.activeElement)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (open) {
        onOpenChange(false);
        return;
      }
      openedAt.current = performance.now();
      setHeldOpen(true);
      onOpenChange(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if ((e.key === '?' || e.key === '/') && heldOpen) {
        setHeldOpen(false);
        if (performance.now() - openedAt.current > HOLD_MS) onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [open, heldOpen, onOpenChange]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-zinc-950/45"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
      role="presentation"
    >
      <GlassPanel variant="strong" liquid className="animate-pop-in w-full max-w-2xl rounded-2xl p-5 sm:p-6" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="flex items-center gap-2.5 pb-4">
          <Keyboard className="w-4 h-4 text-accent" />
          <h2 className="font-display flex-1 text-sm font-semibold text-zinc-100">Keyboard shortcuts</h2>
          <button type="button" onClick={() => onOpenChange(false)} className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {GROUPS.map((g) => (
            <section key={g.title} className="space-y-2">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{g.title}</h3>
              <dl className="space-y-1.5">
                {g.keys.map(([k, label]) => (
                  <div key={k + label} className="flex items-start justify-between gap-3">
                    <dt className="text-xs text-zinc-300">{label}</dt>
                    <dd>
                      <kbd className="whitespace-nowrap text-[10px] font-mono text-zinc-300 border border-zinc-700/80 bg-zinc-900/60 rounded px-1.5 py-0.5">{k}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </GlassPanel>
    </div>
  );
};
