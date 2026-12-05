import React, { useCallback, useRef, useState } from 'react';
import { formatBytes } from '../../../utils/fileUtils';

function attach(el: HTMLImageElement | null, blob: Blob) {
  if (!el) return;
  const url = URL.createObjectURL(blob);
  el.src = url;
  return () => URL.revokeObjectURL(url);
}

/**
 * Drag (or use the arrow keys) to wipe between the original and the result.
 * Both images are drawn in the same box, so a size change shows as a change in detail.
 */
export const BeforeAfter: React.FC<{ before: Blob; after: Blob; className?: string }> = ({ before, after, className = '' }) => {
  // React 19 ref callbacks clean up after themselves, so each URL lives exactly as long as its <img>.
  const beforeRef = useCallback((el: HTMLImageElement | null) => attach(el, before), [before]);
  const afterRef = useCallback((el: HTMLImageElement | null) => attach(el, after), [after]);
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const moveTo = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setPos(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)));
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex justify-center rounded-xl border border-zinc-800 bg-[repeating-conic-gradient(var(--color-zinc-900)_0_25%,var(--color-zinc-950)_0_50%)] bg-[length:16px_16px] p-2">
      <div
        ref={box}
        className="relative inline-block max-w-full overflow-hidden rounded-lg select-none touch-none cursor-ew-resize"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
      >
        {/* The result sets the frame; the original is cropped into the same frame, as the tool crops it. */}
        <img ref={afterRef} alt="Result" className="block h-auto max-h-[320px] w-auto max-w-full min-w-[200px]" draggable={false} />
        <img
          ref={beforeRef}
          alt="Original"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
          draggable={false}
        />
        <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos}%` }}>
          <div className="absolute inset-y-0 -translate-x-1/2 w-0.5 bg-white/90 shadow-[0_0_8px_rgb(0_0_0/0.5)]" />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Compare original and result"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pos)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 5));
              if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 5));
            }}
            className="pointer-events-auto absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-zinc-950/70 backdrop-blur grid place-items-center text-[10px] text-white outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            ⇆
          </div>
        </div>
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-zinc-950/70 px-1.5 py-0.5 text-[10px] text-zinc-200">Before</span>
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-zinc-950/70 px-1.5 py-0.5 text-[10px] text-zinc-200">After</span>
      </div>
      </div>
      <p className="flex justify-between text-[11px] font-mono text-zinc-500">
        <span>{formatBytes(before.size)}</span>
        <span>{formatBytes(after.size)}</span>
      </p>
    </div>
  );
};
