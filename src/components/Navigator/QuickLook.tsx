import React, { useEffect, useRef, useState } from 'react';
import { Eye, FileQuestion, X } from 'lucide-react';
import { GlassPanel } from '../ui/glass/GlassPanel.tsx';
import { quickLookItemAt, type QuickLookItem } from '../../navigation/quickLook.ts';
import { fileKind, KIND_LABEL } from '../../navigation/fileKinds.ts';
import { formatBytes } from '../../utils/fileUtils';

const TEXT_LIMIT = 512 * 1024;
const HOLD_MS = 280;

const isTyping = (el: Element | null): boolean =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/**
 * Space previews the file under the pointer (or the focused row), like macOS Quick Look.
 * Hold Space to peek and let go to close; tap Space to keep it open, then Space or Esc.
 */
export const QuickLook: React.FC = () => {
  const [view, setView] = useState<{ item: QuickLookItem; url: string } | null>(null);
  const [loadedText, setLoadedText] = useState<{ url: string; text: string } | null>(null);
  const pointer = useRef({ x: -1, y: -1 });
  const openedAt = useRef(0);
  const viewRef = useRef<{ item: QuickLookItem; url: string } | null>(null);

  // Opening and closing happen in event handlers, which own the object URL's lifetime.
  const open = (item: QuickLookItem) => {
    const next = { item, url: URL.createObjectURL(item.blob) };
    viewRef.current = next;
    setView(next);
  };
  const close = () => {
    if (viewRef.current) URL.revokeObjectURL(viewRef.current.url);
    viewRef.current = null;
    setView(null);
  };
  const closeRef = useRef(close);
  const openRef = useRef(open);
  useEffect(() => {
    closeRef.current = close;
    openRef.current = open;
  });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && viewRef.current) {
        closeRef.current();
        return;
      }
      if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (viewRef.current) {
        e.preventDefault();
        if (!e.repeat) closeRef.current();
        return;
      }
      if (e.repeat || isTyping(document.activeElement)) return;
      const under = pointer.current.x >= 0 ? document.elementFromPoint(pointer.current.x, pointer.current.y) : null;
      const found = quickLookItemAt(document.activeElement) ?? quickLookItemAt(under);
      if (!found) return;
      e.preventDefault(); // no page scroll, no button press
      openedAt.current = performance.now();
      openRef.current(found);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !viewRef.current) return;
      e.preventDefault();
      if (performance.now() - openedAt.current > HOLD_MS) closeRef.current();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      if (viewRef.current) URL.revokeObjectURL(viewRef.current.url);
    };
  }, []);

  // Small text-like files are shown as text (read asynchronously).
  useEffect(() => {
    if (!view) return;
    const { item, url } = view;
    const k = fileKind({ name: item.name, type: item.blob.type });
    const textual = k === 'text' || k === 'data' || k === 'html' || (k === 'sheet' && /\.(csv|tsv)$/i.test(item.name));
    if (!textual || item.blob.size > TEXT_LIMIT) return;
    let live = true;
    item.blob
      .text()
      .then((text) => {
        if (live) setLoadedText({ url, text });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [view]);

  if (!view) return null;
  const { item, url } = view;
  const text = loadedText?.url === url ? loadedText.text : null;
  const kind = fileKind({ name: item.name, type: item.blob.type });

  let body: React.ReactNode;
  if (kind === 'image' || kind === 'svg') {
    body = <img src={url} alt={item.name} className="max-h-[70vh] max-w-full mx-auto rounded-lg object-contain" />;
  } else if (kind === 'pdf') {
    body = <iframe src={url} title={item.name} className="w-full h-[70vh] rounded-lg bg-white" />;
  } else if (kind === 'video') {
    body = <video src={url} controls autoPlay muted className="max-h-[70vh] w-full rounded-lg bg-black" />;
  } else if (kind === 'audio') {
    body = <audio src={url} controls autoPlay className="w-full" />;
  } else if (text !== null) {
    body = (
      <pre className="max-h-[70vh] overflow-auto rounded-lg bg-zinc-950/70 border border-zinc-800 p-4 text-[12px] leading-relaxed font-mono text-zinc-300 whitespace-pre-wrap break-words">
        {text}
      </pre>
    );
  } else {
    body = (
      <div className="py-12 flex flex-col items-center gap-3 text-center">
        <FileQuestion className="w-10 h-10 text-zinc-500" />
        <p className="text-sm text-zinc-300">No preview for this kind of file.</p>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-8 bg-zinc-950/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      role="presentation"
    >
      <GlassPanel variant="strong" className="animate-pop-in w-full max-w-4xl rounded-2xl p-3 sm:p-4" role="dialog" aria-modal="true" aria-label={`Preview of ${item.name}`}>
        <div className="flex items-center gap-3 px-1 pb-3">
          <Eye className="w-4 h-4 text-accent shrink-0" />
          <p className="flex-1 min-w-0 text-sm font-medium text-zinc-100 truncate">{item.name}</p>
          <span className="text-[11px] font-mono text-zinc-500 shrink-0">
            {KIND_LABEL[kind]} · {formatBytes(item.blob.size, 1)}
          </span>
          <button type="button" onClick={close} className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer" aria-label="Close preview">
            <X className="w-4 h-4" />
          </button>
        </div>
        {body}
        <p className="pt-2 text-center text-[10px] font-mono text-zinc-500">Space or Esc to close · nothing leaves this device</p>
      </GlassPanel>
    </div>
  );
};
