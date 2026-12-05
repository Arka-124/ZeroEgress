import React, { useEffect, useRef } from 'react';

const SPACING = 22;
const HOVER_RADIUS = 130;
const WAVE_SPEED = 0.42; // px per ms
const WAVE_BAND = 22;
const WAVE_EVERY = 850; // ms between rings while a file is held over the zone
const WAVE_LIFE = 1500;

/**
 * A grid of dots behind a drop zone. Dots near the pointer light up in the accent colour;
 * while a file is dragged over the zone, rings ripple out from under it. It listens to its
 * parent element, so drop it in as the first child of any `relative` container.
 * Draws one still frame for reduced motion and stops its loop whenever nothing is moving.
 */
export const DotField: React.FC<{ className?: string }> = ({ className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !host || !ctx) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let width = 0;
    let height = 0;
    let px = -1e4;
    let py = -1e4;
    let hovering = false;
    let dragging = false;
    let waves: number[] = [];
    let lastWave = 0;
    let raf = 0;
    let colours = { dot: '#52525b', accent: '#2dd4bf' };

    const readColours = () => {
      const cs = getComputedStyle(document.documentElement);
      colours = {
        dot: cs.getPropertyValue('--color-zinc-600').trim() || colours.dot,
        accent: cs.getPropertyValue('--ze-accent').trim() || colours.accent,
      };
    };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      waves = waves.filter((w) => now - w < WAVE_LIFE);
      const offX = (width % SPACING) / 2 + SPACING / 2;
      const offY = (height % SPACING) / 2 + SPACING / 2;
      for (let y = offY; y < height; y += SPACING) {
        for (let x = offX; x < width; x += SPACING) {
          const dx = x - px;
          const dy = y - py;
          const d = Math.hypot(dx, dy);
          let glow = hovering || dragging ? Math.max(0, 1 - d / HOVER_RADIUS) : 0;
          let push = 0;
          for (const w of waves) {
            const age = now - w;
            const off = Math.abs(d - age * WAVE_SPEED);
            if (off < WAVE_BAND) {
              const k = (1 - off / WAVE_BAND) * (1 - age / WAVE_LIFE);
              glow = Math.max(glow, k);
              push += k * 4;
            }
          }
          const nx = d > 0 ? x + (dx / d) * push : x;
          const ny = d > 0 ? y + (dy / d) * push : y;
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = colours.dot;
          ctx.beginPath();
          ctx.arc(nx, ny, 1, 0, Math.PI * 2);
          ctx.fill();
          if (glow > 0.02) {
            ctx.globalAlpha = Math.min(1, glow * 0.95);
            ctx.fillStyle = colours.accent;
            ctx.beginPath();
            ctx.arc(nx, ny, 1 + glow * 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      raf = 0;
      if (dragging && now - lastWave > WAVE_EVERY) {
        waves.push(now);
        lastWave = now;
      }
      draw(now);
      if (hovering || dragging || waves.length > 0) raf = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (reduced) {
        draw(performance.now());
        return;
      }
      if (!raf) raf = requestAnimationFrame(loop);
    };

    const setPoint = (e: { clientX: number; clientY: number }) => {
      const rect = host.getBoundingClientRect();
      px = e.clientX - rect.left;
      py = e.clientY - rect.top;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      hovering = true;
      setPoint(e);
      kick();
    };
    const onPointerLeave = () => {
      hovering = false;
      kick();
    };
    const onDragOver = (e: DragEvent) => {
      setPoint(e);
      if (!dragging) {
        dragging = true;
        lastWave = 0;
      }
      kick();
    };
    const onDragEnd = (e: DragEvent) => {
      if (e.type === 'dragleave' && host.contains(e.relatedTarget as Node | null)) return;
      dragging = false;
      if (e.type === 'drop') {
        setPoint(e);
        waves.push(performance.now());
      }
      kick();
    };

    readColours();
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    const mo = new MutationObserver(() => {
      readColours();
      draw(performance.now());
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerleave', onPointerLeave);
    host.addEventListener('dragover', onDragOver);
    host.addEventListener('dragleave', onDragEnd);
    host.addEventListener('drop', onDragEnd);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('dragover', onDragOver);
      host.removeEventListener('dragleave', onDragEnd);
      host.removeEventListener('drop', onDragEnd);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full rounded-[inherit] ${className}`}
    />
  );
};
