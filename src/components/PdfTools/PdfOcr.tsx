import React, { useState } from 'react';
import { Copy, Languages, ScanText, Settings2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { OCR_LANGUAGES, type OcrLanguage, type OcrResult } from '../../engine/pdf/pdfOcr';
import { Choice, Drop, FileChip, JobStatus, Panel, RunButton, Toggle, ToolHeader } from '../PdfSuite/kit';
import { baseName, bytesOf, isPdfFile, step, toBlob, useJob } from '../PdfSuite/jobKit';

/**
 * On-device OCR. Scanned PDFs get an invisible, correctly placed text layer so they become
 * searchable and selectable without looking any different; images become a searchable PDF.
 */
export const PdfOcr: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [languages, setLanguages] = useState<OcrLanguage[]>(['eng']);
  const [dpi, setDpi] = useState(250);
  const [skipText, setSkipText] = useState(true);
  const [result, setResult] = useState<OcrResult | null>(null);
  const [copied, setCopied] = useState(false);
  const job = useJob();

  const pdf = files.find(isPdfFile);
  const images = files.filter((f) => !isPdfFile(f));
  const mode: 'pdf' | 'images' | null = pdf ? 'pdf' : images.length ? 'images' : null;

  const add = (incoming: File[]) => {
    setResult(null);
    job.reset();
    const firstPdf = incoming.find(isPdfFile);
    // One PDF at a time, or any number of images.
    if (firstPdf) setFiles([firstPdf]);
    else setFiles((cur) => [...cur.filter((f) => !isPdfFile(f)), ...incoming.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(f.name))]);
  };

  const run = () => {
    if (!mode) return;
    setResult(null);
    const name = mode === 'pdf' ? baseName(pdf!.name) : images.length === 1 ? baseName(images[0].name) : 'scans';
    void job.run(
      {
        tool: 'OCR PDF',
        steps: [step('pdf.ocr', 'OCR (Tesseract, on device)', { languages: languages.join('+'), dpi: mode === 'pdf' ? dpi : 150, skipPagesWithText: mode === 'pdf' ? skipText : false })],
        inputs: files.map((f) => ({ name: f.name, data: f })),
      },
      async (report) => {
        const { ocrPdfDocument, ocrImagesToPdf } = await import('../../engine/pdf/pdfOcr');
        const onProgress = (p: { ratio: number; status: string }) => report(p.ratio, p.status);
        const out =
          mode === 'pdf'
            ? await ocrPdfDocument(await bytesOf(pdf!), { languages, dpi, skipPagesWithText: skipText, onProgress })
            : await ocrImagesToPdf(images, { languages, onProgress });
        setResult(out);
        return [
          { name: `${name}-searchable.pdf`, blob: toBlob(out.pdf) },
          { name: `${name}-text.txt`, blob: new Blob([out.text], { type: 'text/plain;charset=utf-8' }) },
        ];
      }
    );
  };

  const recognised = result?.pages.filter((p) => !p.skipped) ?? [];

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<ScanText className="w-5 h-5 text-purple-400" />}
        title="OCR PDF"
        badge="Tesseract · on device"
        description="Make scanned PDFs and photos searchable. Each word gets an invisible text layer in exactly the right place, so you can search, select and copy it — the page looks the same."
      />

      {!mode ? (
        <Drop onFiles={add} multiple accept=".pdf,application/pdf,image/*" title="Drop a scanned PDF, or one or more images" />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {files.map((f) => (
              <FileChip key={f.name + f.size} file={f} onRemove={() => setFiles((cur) => cur.filter((x) => x !== f))} />
            ))}
            {mode === 'images' && (
              <label className="inline-flex text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer underline underline-offset-2">
                Add more images
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => add(Array.from(e.target.files ?? []))} />
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Panel title="Languages in the document" icon={<Languages className="w-3.5 h-3.5 text-purple-400" />}>
              <div className="grid grid-cols-2 gap-1.5">
                {OCR_LANGUAGES.map((l) => (
                  <Toggle
                    key={l.id}
                    checked={languages.includes(l.id)}
                    onChange={(on) => setLanguages((cur) => (on ? [...cur, l.id] : cur.filter((x) => x !== l.id)))}
                    label={l.label}
                  />
                ))}
              </div>
              <p className="text-[10px] text-zinc-500">Language data ships with the app, so OCR works offline.</p>
            </Panel>
            {mode === 'pdf' && (
              <Panel title="Quality" icon={<Settings2 className="w-3.5 h-3.5 text-purple-400" />}>
                <Choice
                  value={dpi}
                  onChange={setDpi}
                  options={[
                    { value: 200, label: 'Fast · 200 dpi' },
                    { value: 250, label: 'Balanced · 250' },
                    { value: 300, label: 'Small print · 300' },
                  ]}
                />
                <Toggle checked={skipText} onChange={setSkipText} label="Skip pages that already have text" hint="Mixed documents keep their real text; only scanned pages are read." />
              </Panel>
            )}
          </div>

          <RunButton onClick={run} disabled={!languages.length} busy={job.busy} icon={<ScanText className="w-4 h-4" />}>
            {mode === 'pdf' ? 'Make PDF searchable' : `Recognise ${images.length} image${images.length === 1 ? '' : 's'} into a searchable PDF`}
          </RunButton>

          <JobStatus job={job} zipName={`${mode === 'pdf' ? baseName(pdf!.name) : 'scans'}-ocr.zip`}>
            {result && (
              <div className="space-y-2">
                <p className="text-xs text-zinc-300">
                  {recognised.length} page{recognised.length === 1 ? '' : 's'} recognised
                  {result.pages.length > recognised.length && `, ${result.pages.length - recognised.length} already had text`}
                  {recognised.length > 0 && <> · average confidence {result.confidence}%</>}
                </p>
                {recognised.length > 0 && result.confidence < 60 && (
                  <p className="text-[11px] text-amber-300">Low confidence: try 300 dpi, the right language, or a sharper scan.</p>
                )}
                <div className="relative">
                  <pre className="max-h-56 overflow-auto p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-300 whitespace-pre-wrap font-mono">
                    {result.text.slice(0, 20000) || '(no text found)'}
                  </pre>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="absolute top-2 right-2 h-7"
                    onClick={() => {
                      void navigator.clipboard?.writeText(result.text).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copied ? 'Copied' : 'Copy text'}
                  </Button>
                </div>
              </div>
            )}
          </JobStatus>
        </div>
      )}
    </div>
  );
};

export default PdfOcr;
