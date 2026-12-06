import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Highlighter, ImagePlus, MousePointer2, PenLine, PenTool, Square, SquarePen, Trash2, Type } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Button } from '../ui/Button';
import type { PdfEdit, RGBTuple } from '../../engine/pdf/pdfPageOps';
import { Choice, Drop, Field, FileChip, JobStatus, Panel, RunButton, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';
import { openPreviewDoc, renderPreviews, type PagePreview } from './pageImages';
import { SignaturePad, type SignatureImage } from './SignaturePad';

type Tool = 'select' | 'text' | 'signature' | 'image' | 'whiteout' | 'highlight' | 'rect' | 'draw';
type Item = PdfEdit & { id: string; url?: string };
type TextItem = Extract<Item, { kind: 'text' }>;

type Drag =
  | { kind: 'move'; id: string; x: number; y: number; orig: Item }
  | { kind: 'resize'; id: string; x: number; y: number; orig: Item }
  | { kind: 'rect'; x0: number; y0: number; x1?: number; y1?: number }
  | { kind: 'draw'; points: [number, number][] };

const VIEW_WIDTH = 760;
let idSeq = 0;
const newId = () => `e${++idSeq}`;

const hexToRgb = (hex: string): RGBTuple => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const rgbToCss = (c?: RGBTuple, alpha = 1) => (c ? `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})` : 'transparent');

const FONT_CSS: Record<NonNullable<TextItem['font']>, React.CSSProperties> = {
  sans: { fontFamily: 'Helvetica, Arial, sans-serif' },
  serif: { fontFamily: '"Times New Roman", Times, serif' },
  mono: { fontFamily: '"Courier New", Courier, monospace' },
  script: { fontFamily: '"Times New Roman", Times, serif', fontStyle: 'italic', fontWeight: 700 },
};

const TOOLS: { id: Tool; label: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select / move', icon: <MousePointer2 className="w-4 h-4" /> },
  { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
  { id: 'signature', label: 'Signature', icon: <PenLine className="w-4 h-4" /> },
  { id: 'image', label: 'Image', icon: <ImagePlus className="w-4 h-4" /> },
  { id: 'whiteout', label: 'White-out', icon: <SquarePen className="w-4 h-4" /> },
  { id: 'highlight', label: 'Highlight', icon: <Highlighter className="w-4 h-4" /> },
  { id: 'rect', label: 'Box', icon: <Square className="w-4 h-4" /> },
  { id: 'draw', label: 'Draw', icon: <PenTool className="w-4 h-4" /> },
];

async function imageToEmbeddable(file: File): Promise<{ data: Uint8Array; mime: 'image/png' | 'image/jpeg'; width: number; height: number; url: string }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  let data: Uint8Array;
  let mime: 'image/png' | 'image/jpeg';
  if (file.type === 'image/png' || file.type === 'image/jpeg') {
    data = await bytesOf(file);
    mime = file.type;
  } else {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d')!.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!blob) throw new Error('The image could not be read.');
    data = await bytesOf(blob);
    mime = 'image/png';
  }
  bitmap.close();
  return { data, mime, width, height, url: URL.createObjectURL(new Blob([data.slice()], { type: mime })) };
}

export const PdfEditor: React.FC<{ initialTool?: Tool }> = ({ initialTool = 'text' }) => {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [previews, setPreviews] = useState<Record<number, PagePreview>>({});
  const [items, setItems] = useState<Item[]>([]);
  const [tool, setTool] = useState<Tool>(initialTool);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Drag | null>(null);
  const [signature, setSignature] = useState<SignatureImage | null>(null);
  const [padOpen, setPadOpen] = useState(false);
  const [color, setColor] = useState('#111111');
  const [fontSize, setFontSize] = useState(14);
  const [font, setFont] = useState<NonNullable<TextItem['font']>>('sans');
  const [pendingImage, setPendingImage] = useState<Awaited<ReturnType<typeof imageToEmbeddable>> | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const textBox = useRef<HTMLTextAreaElement>(null);
  const job = useJob();
  const failJob = job.fail;

  // Object URLs made for placed images; each is let go once nothing shows it.
  const imageUrls = useRef(new Set<string>());
  const trackImage = useCallback((img: Awaited<ReturnType<typeof imageToEmbeddable>>) => {
    imageUrls.current.add(img.url);
    setPendingImage(img);
  }, []);
  useEffect(() => {
    const live = new Set(items.map((i) => (i.kind === 'image' ? i.url : '')));
    if (pendingImage) live.add(pendingImage.url);
    for (const url of imageUrls.current) {
      if (!live.has(url)) {
        URL.revokeObjectURL(url);
        imageUrls.current.delete(url);
      }
    }
  }, [items, pendingImage]);
  useEffect(() => {
    const urls = imageUrls.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const preview = previews[pageNo];
  const s = preview?.scale ?? 1;
  const sel = items.find((i) => i.id === selected) ?? null;

  useEffect(() => {
    if (!file) return;
    let alive = true;
    void (async () => {
      const d = await openPreviewDoc(await bytesOf(file));
      if (alive) setDoc(d);
    })().catch(() => failJob('This PDF could not be opened. If it is password-protected, unlock it first.'));
    return () => {
      alive = false;
    };
  }, [file, failJob]);

  useEffect(() => {
    if (!doc || previews[pageNo]) return;
    void renderPreviews(doc, VIEW_WIDTH, { pages: [pageNo] }).then(([p]) => p && setPreviews((cur) => ({ ...cur, [pageNo]: p })));
  }, [doc, pageNo, previews]);

  const update = useCallback((id: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? ({ ...i, ...patch } as Item) : i))), []);
  const removeItem = useCallback((id: string) => {
    setItems((cur) => cur.filter((i) => i.id !== id));
    setSelected(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (!selected || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Delete' || e.key === 'Backspace') removeItem(selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, removeItem]);

  const toPt = (e: React.PointerEvent): [number, number] => {
    const r = overlay.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / s, (e.clientY - r.top) / s];
  };

  const add = (item: PdfEdit & { url?: string }) => {
    const id = newId();
    setItems((cur) => [...cur, { ...item, id } as Item]);
    setSelected(id);
    // Ready to type, without jumping the page to the side panel on narrow screens.
    if (item.kind === 'text') {
      setTimeout(() => {
        textBox.current?.focus({ preventScroll: true });
        textBox.current?.select();
      }, 30);
    }
    return id;
  };

  const onDown = (e: React.PointerEvent) => {
    if (!preview) return;
    overlay.current?.setPointerCapture(e.pointerId);
    const [x, y] = toPt(e);
    if (tool === 'text') {
      add({ kind: 'text', page: pageNo, x, y: y - fontSize * 0.6, text: 'Your text', size: fontSize, color: hexToRgb(color), font });
      setTool('select');
    } else if (tool === 'signature' && signature) {
      const w = 160;
      const h = (w * signature.height) / signature.width;
      add({ kind: 'image', page: pageNo, x: x - w / 2, y: y - h / 2, width: w, height: h, data: signature.data, mime: 'image/png', url: signature.url });
      setTool('select');
    } else if (tool === 'image' && pendingImage) {
      const w = Math.min(220, pendingImage.width);
      const h = (w * pendingImage.height) / pendingImage.width;
      add({ kind: 'image', page: pageNo, x: x - w / 2, y: y - h / 2, width: w, height: h, data: pendingImage.data, mime: pendingImage.mime, url: pendingImage.url });
      setPendingImage(null);
      setTool('select');
    } else if (tool === 'whiteout' || tool === 'highlight' || tool === 'rect') {
      drag.current = { kind: 'rect', x0: x, y0: y };
      setDraft(drag.current);
    } else if (tool === 'draw') {
      drag.current = { kind: 'draw', points: [[x, y]] };
      setDraft({ ...drag.current });
    } else {
      setSelected(null);
    }
  };

  const startItemDrag = (e: React.PointerEvent, item: Item, kind: 'move' | 'resize') => {
    if (tool !== 'select' && kind === 'move' && tool !== 'text') return;
    e.stopPropagation();
    overlay.current?.setPointerCapture(e.pointerId);
    setSelected(item.id);
    drag.current = { kind, id: item.id, x: e.clientX, y: e.clientY, orig: item };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'move' || d.kind === 'resize') {
      const dx = (e.clientX - d.x) / s;
      const dy = (e.clientY - d.y) / s;
      const o = d.orig;
      if (d.kind === 'move') {
        if (o.kind === 'ink') update(d.id, { strokes: o.strokes.map((st) => st.map(([px, py]) => [px + dx, py + dy] as [number, number])) });
        else update(d.id, { x: o.x + dx, y: o.y + dy });
      } else if (o.kind === 'image') {
        const width = Math.max(12, o.width + dx);
        update(d.id, { width, height: (width * o.height) / o.width });
      } else if (o.kind === 'rect') {
        update(d.id, { width: Math.max(4, o.width + dx), height: Math.max(4, o.height + dy) });
      } else if (o.kind === 'text') {
        update(d.id, { size: Math.max(6, Math.min(96, o.size + dy / 2)) });
      }
    } else if (d.kind === 'rect') {
      const [x, y] = toPt(e);
      drag.current = { ...d, x1: x, y1: y };
      setDraft(drag.current);
    } else if (d.kind === 'draw') {
      d.points.push(toPt(e));
      setDraft({ kind: 'draw', points: [...d.points] });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDraft(null);
    if (!d) return;
    if (d.kind === 'rect') {
      const [x1, y1] = toPt(e);
      const x = Math.min(d.x0, x1);
      const y = Math.min(d.y0, y1);
      const width = Math.abs(x1 - d.x0);
      const height = Math.abs(y1 - d.y0);
      if (width < 3 || height < 3) return;
      const rgb = hexToRgb(color);
      if (tool === 'whiteout') add({ kind: 'rect', page: pageNo, x, y, width, height, fill: [1, 1, 1] });
      else if (tool === 'highlight') add({ kind: 'rect', page: pageNo, x, y, width, height, fill: [1, 0.92, 0.23], opacity: 0.4 });
      else add({ kind: 'rect', page: pageNo, x, y, width, height, stroke: rgb, strokeWidth: 1.5 });
    } else if (d.kind === 'draw' && d.points.length > 1) {
      add({ kind: 'ink', page: pageNo, strokes: [d.points], color: hexToRgb(color), width: 2 });
    }
  };

  const save = () => {
    if (!file) return;
    void job.run(
      {
        tool: 'Edit & sign PDF',
        steps: [step('pdf.edit', 'Edit and sign', { edits: items.length, signatures: items.filter((i) => i.kind === 'image' && i.url === signature?.url).length })],
        inputs: [{ name: file.name, data: file }],
      },
      async (report) => {
        report(0.3, 'Writing your changes into the PDF…');
        const { applyPdfEdits } = await import('../../engine/pdf/pdfPageOps');
        const edits = items.map((item) => {
          const { id, url, ...rest } = item;
          void id;
          void url;
          return rest as PdfEdit;
        });
        const out = await applyPdfEdits(await bytesOf(file), edits);
        return [{ name: `${baseName(file.name)}-edited.pdf`, blob: toBlob(out) }];
      }
    );
  };

  const draftRect =
    draft?.kind === 'rect' && draft.x1 !== undefined && draft.y1 !== undefined
      ? {
          left: Math.min(draft.x0, draft.x1) * s,
          top: Math.min(draft.y0, draft.y1) * s,
          width: Math.abs(draft.x1 - draft.x0) * s,
          height: Math.abs(draft.y1 - draft.y0) * s,
        }
      : null;

  const pageItems = items.filter((i) => i.page === pageNo);

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<SquarePen className="w-5 h-5 text-pink-400" />}
        title={initialTool === 'signature' ? 'Sign PDF' : 'Edit PDF'}
        description="Add text, your signature, images, white-out, highlights, boxes and freehand drawing to any page. Everything is drawn into the PDF on this device."
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void imageToEmbeddable(f).then(trackImage).catch(() => job.fail('That image could not be read.'));
        }}
      />
      {padOpen && (
        <SignaturePad
          onCancel={() => {
            setPadOpen(false);
            if (!signature) setTool('select');
          }}
          onDone={(sig) => {
            setSignature(sig);
            setPadOpen(false);
            setTool('signature');
          }}
        />
      )}

      {!file ? (
        <Drop
          onFiles={(f) => {
            setFile(f[0] ?? null);
            setItems([]);
            setPreviews({});
            setPageNo(1);
            if (f[0] && initialTool === 'signature' && !signature) setPadOpen(true);
          }}
          title={`Drop a PDF to ${initialTool === 'signature' ? 'sign' : 'edit'}`}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-4">
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl border border-zinc-800 bg-zinc-900/60">
              {TOOLS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.label}
                  aria-pressed={tool === t.id}
                  onClick={() => {
                    if (t.id === 'signature') {
                      setTool('signature');
                      if (!signature) setPadOpen(true);
                    } else if (t.id === 'image') {
                      setTool('image');
                      imageInput.current?.click();
                    } else setTool(t.id);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg cursor-pointer ${
                    tool === t.id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
                  }`}
                >
                  {t.icon}
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              ))}
              {doc && (
                <span className="ml-auto flex items-center gap-1 text-xs font-mono text-zinc-400">
                  <button type="button" disabled={pageNo <= 1} onClick={() => setPageNo((n) => n - 1)} className="p-1 disabled:opacity-30" aria-label="Previous page">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  {pageNo} / {doc.numPages}
                  <button type="button" disabled={pageNo >= doc.numPages} onClick={() => setPageNo((n) => n + 1)} className="p-1 disabled:opacity-30" aria-label="Next page">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">
              {tool === 'text' && 'Click where the text should go.'}
              {tool === 'signature' && (signature ? 'Click where to place your signature.' : 'Create your signature first.')}
              {tool === 'image' && (pendingImage ? 'Click where to place the image.' : 'Choose an image to place.')}
              {(tool === 'whiteout' || tool === 'highlight' || tool === 'rect') && 'Drag over the page to draw the area.'}
              {tool === 'draw' && 'Draw with the mouse, pen or finger.'}
              {tool === 'select' && 'Drag items to move them; drag the corner handle to resize. Delete removes the selected item.'}
            </p>
            <div className="overflow-auto rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
              {preview ? (
                <div
                  ref={overlay}
                  className={`relative mx-auto select-none touch-none ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
                  style={{ width: preview.widthPt * s, height: preview.heightPt * s }}
                  onPointerDown={onDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                >
                  <img src={preview.url} alt={`Page ${pageNo}`} className="absolute inset-0 w-full h-full pointer-events-none shadow-lg" draggable={false} />
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    {pageItems
                      .filter((i): i is Extract<Item, { kind: 'ink' }> => i.kind === 'ink')
                      .map((i) =>
                        i.strokes.map((st, k) => (
                          <polyline
                            key={`${i.id}-${k}`}
                            points={st.map(([x, y]) => `${x * s},${y * s}`).join(' ')}
                            fill="none"
                            stroke={rgbToCss(i.color)}
                            strokeWidth={i.width * s}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={selected === i.id ? 'drop-shadow-[0_0_2px_#10b981]' : ''}
                          />
                        ))
                      )}
                    {draft?.kind === 'draw' && (
                      <polyline points={draft.points.map(([x, y]) => `${x * s},${y * s}`).join(' ')} fill="none" stroke={color} strokeWidth={2 * s} strokeLinecap="round" />
                    )}
                  </svg>
                  {pageItems.map((item) => {
                    const isSel = selected === item.id;
                    const ring = isSel ? 'outline outline-2 outline-emerald-400' : 'hover:outline hover:outline-1 hover:outline-zinc-400';
                    if (item.kind === 'ink') {
                      const xs = item.strokes.flat().map((p) => p[0]);
                      const ys = item.strokes.flat().map((p) => p[1]);
                      const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
                      return (
                        <div
                          key={item.id}
                          onPointerDown={(e) => startItemDrag(e, item, 'move')}
                          className={`absolute ${isSel ? 'outline outline-1 outline-dashed outline-emerald-400' : ''}`}
                          style={{ left: x0 * s - 4, top: y0 * s - 4, width: (Math.max(...xs) - x0) * s + 8, height: (Math.max(...ys) - y0) * s + 8 }}
                        />
                      );
                    }
                    const handle = isSel && item.kind !== 'text' && (
                      <span
                        onPointerDown={(e) => startItemDrag(e, item, 'resize')}
                        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-sm bg-emerald-400 cursor-nwse-resize"
                      />
                    );
                    if (item.kind === 'text') {
                      return (
                        <div
                          key={item.id}
                          onPointerDown={(e) => startItemDrag(e, item, 'move')}
                          className={`absolute whitespace-pre cursor-move ${ring}`}
                          style={{
                            left: item.x * s,
                            top: item.y * s,
                            fontSize: item.size * s,
                            lineHeight: 1.05,
                            paddingTop: item.size * s * 0.12,
                            color: rgbToCss(item.color ?? [0, 0, 0]),
                            ...FONT_CSS[item.font ?? 'sans'],
                          }}
                        >
                          {item.text}
                        </div>
                      );
                    }
                    if (item.kind === 'image') {
                      return (
                        <div
                          key={item.id}
                          onPointerDown={(e) => startItemDrag(e, item, 'move')}
                          className={`absolute cursor-move ${ring}`}
                          style={{ left: item.x * s, top: item.y * s, width: item.width * s, height: item.height * s }}
                        >
                          <img src={item.url} alt="" className="w-full h-full pointer-events-none" draggable={false} />
                          {handle}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={item.id}
                        onPointerDown={(e) => startItemDrag(e, item, 'move')}
                        className={`absolute cursor-move ${ring}`}
                        style={{
                          left: item.x * s,
                          top: item.y * s,
                          width: item.width * s,
                          height: item.height * s,
                          background: rgbToCss(item.fill, item.opacity ?? 1),
                          border: item.stroke ? `${(item.strokeWidth ?? 1) * s}px solid ${rgbToCss(item.stroke)}` : undefined,
                        }}
                      >
                        {handle}
                      </div>
                    );
                  })}
                  {draftRect && (
                    <div
                      className="absolute border border-dashed border-emerald-400"
                      style={{ ...draftRect, background: tool === 'whiteout' ? 'rgba(255,255,255,0.9)' : tool === 'highlight' ? 'rgba(255,235,59,0.4)' : 'transparent' }}
                    />
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 py-20 text-center">Rendering page…</p>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <FileChip
              file={file}
              detail={doc ? `${doc.numPages} pages` : undefined}
              onRemove={() => {
                setFile(null);
                setDoc(null);
                setItems([]);
                setPreviews({});
                job.reset();
              }}
            />
            <Panel title="Style">
              <div className="flex items-center gap-3">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-12 bg-transparent cursor-pointer" aria-label="Colour" />
                <Field label={`Text size ${fontSize} pt`}>
                  <input type="range" min={6} max={48} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full accent-emerald-500" />
                </Field>
              </div>
              <Choice
                value={font}
                onChange={setFont}
                columns={4}
                options={[
                  { value: 'sans' as const, label: 'Sans' },
                  { value: 'serif' as const, label: 'Serif' },
                  { value: 'mono' as const, label: 'Mono' },
                  { value: 'script' as const, label: 'Script' },
                ]}
              />
              {signature && (
                <div className="flex items-center justify-between gap-2">
                  <img src={signature.url} alt="Your signature" className="h-10 bg-white rounded px-1" />
                  <Button size="sm" variant="ghost" onClick={() => setPadOpen(true)}>
                    Change
                  </Button>
                </div>
              )}
            </Panel>
            {sel && (
              <Panel title="Selected item">
                {sel.kind === 'text' && (
                  <>
                    <textarea ref={textBox} value={sel.text} rows={3} onChange={(e) => update(sel.id, { text: e.target.value })} className={inputClass} aria-label="Text" />
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Size (pt)">
                        <input type="number" min={6} max={96} value={Math.round(sel.size)} onChange={(e) => update(sel.id, { size: Number(e.target.value) || 12 })} className={inputClass} />
                      </Field>
                      <Field label="Font">
                        <select value={sel.font ?? 'sans'} onChange={(e) => update(sel.id, { font: e.target.value as TextItem['font'] })} className={inputClass}>
                          <option value="sans">Sans</option>
                          <option value="serif">Serif</option>
                          <option value="mono">Mono</option>
                          <option value="script">Script</option>
                        </select>
                      </Field>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => update(sel.id, { color: hexToRgb(color) })}>
                      Apply current colour
                    </Button>
                  </>
                )}
                <Button size="sm" variant="danger" onClick={() => removeItem(sel.id)}>
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </Button>
              </Panel>
            )}
            <p className="text-[11px] text-zinc-500">
              {items.length} change{items.length === 1 ? '' : 's'} on {new Set(items.map((i) => i.page)).size} page{new Set(items.map((i) => i.page)).size === 1 ? '' : 's'}
            </p>
            <RunButton onClick={save} disabled={!items.length} busy={job.busy} icon={<SquarePen className="w-4 h-4" />}>
              Save PDF
            </RunButton>
            <JobStatus job={job} />
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfEditor;
