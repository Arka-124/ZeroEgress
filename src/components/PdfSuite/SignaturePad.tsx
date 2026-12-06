import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, Type, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Choice, inputClass } from './kit';
import { useEscapeKey } from '../ui/useEscapeKey';

export interface SignatureImage {
  data: Uint8Array;
  width: number;
  height: number;
  url: string;
}

const COLORS = { black: '#111111', blue: '#1d3fbb' } as const;

/** Crops a canvas to its inked area and returns a transparent PNG. */
async function trimToPng(canvas: HTMLCanvasElement): Promise<SignatureImage | null> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (px[(y * width + x) * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pad = 6;
  const w = Math.min(width, maxX - minX + 1 + pad * 2);
  const h = Math.min(height, maxY - minY + 1 + pad * 2);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(canvas, Math.max(0, minX - pad), Math.max(0, minY - pad), w, h, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'));
  if (!blob) return null;
  return { data: new Uint8Array(await blob.arrayBuffer()), width: w, height: h, url: out.toDataURL('image/png') };
}

export const SignaturePad: React.FC<{ onDone: (sig: SignatureImage) => void; onCancel: () => void }> = ({ onDone, onCancel }) => {
  useEscapeKey(true, onCancel);
  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const [color, setColor] = useState<keyof typeof COLORS>('black');
  const [name, setName] = useState('');
  const [empty, setEmpty] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);

  const clear = () => {
    const c = canvas.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };

  useEffect(() => {
    if (mode !== 'type') return;
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!name.trim()) return;
    ctx.fillStyle = COLORS[color];
    let size = 96;
    ctx.font = `italic ${size}px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive`;
    while (ctx.measureText(name).width > c.width - 40 && size > 24) {
      size -= 4;
      ctx.font = `italic ${size}px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive`;
    }
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 20, c.height / 2);
  }, [mode, name, color]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * e.currentTarget.width, ((e.clientY - r.top) / r.height) * e.currentTarget.height];
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/55 flex items-center justify-center p-4" role="presentation">
      <div className="w-full max-w-xl glass glass-strong rounded-2xl p-5 space-y-4" role="dialog" aria-modal="true" aria-label="Create signature">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-zinc-100">Your signature</p>
          <button type="button" onClick={onCancel} className="p-1 text-zinc-400 hover:text-zinc-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Choice
            value={mode}
            onChange={(m) => {
              setMode(m);
              clear();
            }}
            options={[
              { value: 'draw' as const, label: 'Draw' },
              { value: 'type' as const, label: 'Type' },
            ]}
          />
          <Choice
            value={color}
            onChange={setColor}
            options={[
              { value: 'black' as const, label: 'Black' },
              { value: 'blue' as const, label: 'Blue' },
            ]}
          />
        </div>
        {mode === 'type' && <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Type your name" className={inputClass} />}
        <canvas
          ref={canvas}
          width={1000}
          height={320}
          className={`w-full rounded-lg bg-white touch-none ${mode === 'draw' ? 'cursor-crosshair' : ''}`}
          onPointerDown={(e) => {
            if (mode !== 'draw') return;
            e.currentTarget.setPointerCapture(e.pointerId);
            last.current = point(e);
          }}
          onPointerMove={(e) => {
            if (mode !== 'draw' || !last.current) return;
            const ctx = e.currentTarget.getContext('2d');
            if (!ctx) return;
            const p = point(e);
            ctx.strokeStyle = COLORS[color];
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(...last.current);
            ctx.lineTo(...p);
            ctx.stroke();
            last.current = p;
            setEmpty(false);
          }}
          onPointerUp={() => (last.current = null)}
        />
        <div className="flex justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={clear}>
            <Eraser className="w-3.5 h-3.5" />
            Clear
          </Button>
          <Button
            size="sm"
            disabled={mode === 'type' ? !name.trim() : empty}
            className="ze-btn-ink"
            onClick={() => {
              if (!canvas.current) return;
              void trimToPng(canvas.current).then((sig) => sig && onDone(sig));
            }}
          >
            {mode === 'draw' ? <PenLine className="w-3.5 h-3.5" /> : <Type className="w-3.5 h-3.5" />}
            Use this signature
          </Button>
        </div>
        <p className="text-[10px] text-zinc-500">Kept in memory only, for this session. It is never saved or sent anywhere.</p>
      </div>
    </div>
  );
};
