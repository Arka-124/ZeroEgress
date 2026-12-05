import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, CameraOff, Images, ScanLine, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import type { ScanFilter } from '../../engine/image/scanEnhance';
import type { ImagesToPdfOptions } from '../../engine/pdf/pdfPageOps';
import { urlRegistry } from '../../utils/urlRegistry';
import { Choice, Drop, JobStatus, Panel, RunButton, Toggle, ToolHeader } from './kit';
import { IMAGE_ACCEPT, bytesOf, step, toBlob, useJob } from './jobKit';

interface Shot {
  id: string;
  file: File;
  url: string;
}

let seq = 0;

/** Images or camera shots → one PDF, with optional document clean-up and OCR. */
export const ImagesToPdf: React.FC<{ scan?: boolean }> = ({ scan = false }) => {
  const [shots, setShots] = useState<Shot[]>([]);
  const [filter, setFilter] = useState<ScanFilter>(scan ? 'document' : 'none');
  const [pageSize, setPageSize] = useState<ImagesToPdfOptions['pageSize']>(scan ? 'A4' : 'fit');
  const [orientation, setOrientation] = useState<ImagesToPdfOptions['orientation']>('auto');
  const [margin, setMargin] = useState(scan ? 0 : 18);
  const [ocr, setOcr] = useState(scan);
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const job = useJob();

  const add = (files: File[]) => {
    job.reset();
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|tiff?|psd|bmp)$/i.test(f.name));
    setShots((cur) => [...cur, ...imgs.map((file) => ({ id: `s${++seq}`, file, url: urlRegistry.create(file) }))]);
  };

  const remove = (id: string) =>
    setShots((cur) => {
      const s = cur.find((x) => x.id === id);
      if (s) urlRegistry.revoke(s.url);
      return cur.filter((x) => x.id !== id);
    });

  const move = (id: string, by: -1 | 1) =>
    setShots((cur) => {
      const i = cur.findIndex((x) => x.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const stopCamera = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2480 }, height: { ideal: 3508 } }, audio: false });
      stream.current = s;
      setCamera(true);
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
      });
    } catch {
      setCameraError('The camera could not be opened. Allow camera access for this app, or add photos instead.');
    }
  };

  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')?.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) add([new File([blob], `scan-${String(shots.length + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' })]);
        canvas.width = canvas.height = 0;
      },
      'image/jpeg',
      0.92
    );
  };

  const run = () => {
    if (!shots.length) return;
    const files = shots.map((s) => s.file);
    void job.run(
      {
        tool: scan ? 'Scan to PDF' : 'Images to PDF',
        steps: [
          step('image.enhance', 'Clean-up', { filter }),
          step('pdf.fromImages', 'Images to PDF', { pageSize, orientation, margin }),
          ...(ocr ? [step('pdf.ocr', 'OCR', { languages: 'eng' })] : []),
        ],
        inputs: files.map((f) => ({ name: f.name, data: f })),
      },
      async (report) => {
        const [{ decodeImageFile, rgbaToCanvas }, { enhanceScan }, { imagesToPdf }] = await Promise.all([
          import('../../engine/image/imageConvert'),
          import('../../engine/image/scanEnhance'),
          import('../../engine/pdf/pdfPageOps'),
        ]);
        const pages: { data: Uint8Array; mime: 'image/png' | 'image/jpeg' }[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          report((i / files.length) * (ocr ? 0.3 : 0.8), `Preparing image ${i + 1} of ${files.length}…`);
          const direct = f.type === 'image/jpeg' ? 'image/jpeg' : f.type === 'image/png' ? 'image/png' : null;
          if (filter === 'none' && direct) {
            pages.push({ data: await bytesOf(f), mime: direct });
            continue;
          }
          for (const img of await decodeImageFile(f, f.name)) {
            const canvas = rgbaToCanvas(enhanceScan(img, filter));
            const mime = filter === 'bw' ? 'image/png' : 'image/jpeg';
            const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mime, 0.88));
            canvas.width = canvas.height = 0;
            if (!blob) throw new Error(`Could not encode ${f.name}.`);
            pages.push({ data: await bytesOf(blob), mime });
          }
        }
        let pdf: Uint8Array;
        if (ocr) {
          const { ocrImagesToPdf } = await import('../../engine/pdf/pdfOcr');
          const out = await ocrImagesToPdf(
            pages.map((p) => new Blob([p.data.slice()], { type: p.mime })),
            { languages: ['eng'], onProgress: (p) => report(0.3 + p.ratio * 0.7, p.status) }
          );
          pdf = out.pdf;
        } else {
          report(0.85, 'Building the PDF…');
          pdf = await imagesToPdf(pages, { pageSize, orientation, margin });
        }
        return [{ name: scan ? `scan-${new Date().toISOString().slice(0, 10)}.pdf` : 'images.pdf', blob: toBlob(pdf) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={scan ? <ScanLine className="w-5 h-5 text-cyan-400" /> : <Images className="w-5 h-5 text-cyan-400" />}
        title={scan ? 'Scan to PDF' : 'JPG / images to PDF'}
        badge={scan ? 'camera' : undefined}
        description={
          scan
            ? 'Photograph pages with your camera, clean them up (white paper, dark ink) and make one searchable PDF. Photos never leave the device.'
            : 'Turn JPG, PNG, WebP, HEIC, TIFF and more into one PDF, in the order you choose.'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4">
        <div className="space-y-3">
          {camera ? (
            <div className="space-y-2">
              <video ref={video} playsInline muted className="w-full max-h-[60vh] rounded-xl bg-black object-contain" />
              <div className="flex gap-2">
                <Button onClick={capture} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white border-0">
                  <Camera className="w-4 h-4" />
                  Capture page
                </Button>
                <Button variant="outline" onClick={stopCamera}>
                  <CameraOff className="w-4 h-4" />
                  Close camera
                </Button>
              </div>
            </div>
          ) : (
            <Drop onFiles={add} multiple accept={IMAGE_ACCEPT} title="Drop images, or click to choose" />
          )}
          {!camera && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (
            <Button variant="outline" onClick={() => void startCamera()} className="w-full">
              <Camera className="w-4 h-4" />
              Use the camera
            </Button>
          )}
          {cameraError && <p className="text-xs text-amber-300">{cameraError}</p>}

          {shots.length > 0 && (
            <ol className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {shots.map((s, i) => (
                <li key={s.id} className="relative rounded-lg border border-zinc-800 bg-zinc-900/40 p-1.5">
                  <div className="aspect-[3/4] flex items-center justify-center overflow-hidden rounded bg-zinc-950">
                    <img src={s.url} alt={s.file.name} className={`max-w-full max-h-full ${filter === 'none' ? '' : 'grayscale contrast-125'}`} />
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[10px] font-mono text-zinc-500">{i + 1}</span>
                    <span className="flex gap-0.5">
                      <button type="button" onClick={() => move(s.id, -1)} className="p-1 text-zinc-500 hover:text-zinc-200" aria-label="Move earlier">
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => move(s.id, 1)} className="p-1 text-zinc-500 hover:text-zinc-200" aria-label="Move later">
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => remove(s.id)} className="p-1 text-zinc-500 hover:text-red-300" aria-label="Remove">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="space-y-3">
          <Panel title="Clean-up">
            <Choice
              value={filter}
              onChange={setFilter}
              columns={2}
              options={[
                { value: 'none' as const, label: 'Original' },
                { value: 'document' as const, label: 'Document' },
                { value: 'gray' as const, label: 'Greyscale' },
                { value: 'bw' as const, label: 'Black & white' },
              ]}
            />
          </Panel>
          <Panel title="Page">
            <Choice
              value={pageSize}
              onChange={setPageSize}
              options={[
                { value: 'fit' as const, label: 'Fit image' },
                { value: 'A4' as const, label: 'A4' },
                { value: 'Letter' as const, label: 'Letter' },
              ]}
            />
            {pageSize !== 'fit' && (
              <Choice
                value={orientation}
                onChange={setOrientation}
                options={[
                  { value: 'auto' as const, label: 'Auto' },
                  { value: 'portrait' as const, label: 'Portrait' },
                  { value: 'landscape' as const, label: 'Landscape' },
                ]}
              />
            )}
            <Choice
              value={margin}
              onChange={setMargin}
              options={[
                { value: 0, label: 'No margin' },
                { value: 18, label: 'Small' },
                { value: 36, label: 'Large' },
              ]}
            />
          </Panel>
          <Panel>
            <Toggle checked={ocr} onChange={setOcr} label="Make it searchable (OCR, English)" hint="Adds an invisible text layer. With OCR the page fits the image." />
          </Panel>
          <RunButton onClick={run} disabled={!shots.length} busy={job.busy} icon={<Images className="w-4 h-4" />}>
            Create PDF{shots.length ? ` (${shots.length} page${shots.length === 1 ? '' : 's'})` : ''}
          </RunButton>
          <JobStatus job={job} />
        </div>
      </div>
    </div>
  );
};

export default ImagesToPdf;
