import React, { useState } from 'react';
import { Hash } from 'lucide-react';
import type { StampPosition } from '../../engine/pdf/pdfPageOps';
import { parsePageRange } from '../../utils/fileUtils';
import { Choice, Drop, Field, FileChip, JobStatus, Panel, RunButton, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';

const POSITIONS: { value: StampPosition; label: string }[] = [
  { value: 'top-left', label: '↖' },
  { value: 'top-center', label: '↑' },
  { value: 'top-right', label: '↗' },
  { value: 'bottom-left', label: '↙' },
  { value: 'bottom-center', label: '↓' },
  { value: 'bottom-right', label: '↘' },
];

const FORMATS = ['{n}', 'Page {n}', '{n} / {total}', 'Page {n} of {total}', '- {n} -'];

export const PdfPageNumbers: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [position, setPosition] = useState<StampPosition>('bottom-center');
  const [format, setFormat] = useState('{n} / {total}');
  const [startAt, setStartAt] = useState(1);
  const [fontSize, setFontSize] = useState(10);
  const [margin, setMargin] = useState(24);
  const [pages, setPages] = useState('');
  const [hex, setHex] = useState('#111111');
  const job = useJob();

  const run = () => {
    if (!file) return;
    void job.run(
      {
        tool: 'Add page numbers',
        steps: [step('pdf.pageNumbers', 'Page numbers', { position, format, startAt, fontSize, margin, pages: pages || 'all' })],
        inputs: [{ name: file.name, data: file }],
      },
      async (report) => {
        report(0.2, 'Stamping page numbers…');
        const { addPageNumbers, loadPdf } = await import('../../engine/pdf/pdfPageOps');
        const bytes = await bytesOf(file);
        const total = (await loadPdf(bytes)).getPageCount();
        const n = parseInt(hex.slice(1), 16);
        const out = await addPageNumbers(bytes, {
          position,
          format,
          startAt,
          fontSize,
          margin,
          color: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255],
          pages: pages.trim() ? parsePageRange(pages, total) : undefined,
        });
        return [{ name: `${baseName(file.name)}-numbered.pdf`, blob: toBlob(out) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Hash className="w-5 h-5 text-sky-400" />}
        title="Add page numbers"
        description="Number pages in any corner with your own format, starting number and page range. Rotated pages are numbered the way you read them."
      />
      {!file ? (
        <Drop onFiles={(f) => setFile(f[0] ?? null)} title="Drop a PDF to number" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} onRemove={() => { setFile(null); job.reset(); }} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Panel title="Position">
              <Choice value={position} onChange={setPosition} options={POSITIONS} columns={3} />
            </Panel>
            <Panel title="Format">
              <Field label="Text" hint="{n} is the page number, {total} the number of numbered pages.">
                <input value={format} onChange={(e) => setFormat(e.target.value)} className={`${inputClass} font-mono`} list="page-number-formats" />
              </Field>
              <datalist id="page-number-formats">
                {FORMATS.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </Panel>
            <Panel title="Pages and style">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Pages to number" hint="Empty = all pages">
                  <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="e.g. 3-12" className={inputClass} />
                </Field>
                <Field label="First number">
                  <input type="number" value={startAt} min={0} onChange={(e) => setStartAt(Number(e.target.value) || 0)} className={inputClass} />
                </Field>
                <Field label="Font size (pt)">
                  <input type="number" value={fontSize} min={6} max={48} onChange={(e) => setFontSize(Math.min(48, Math.max(6, Number(e.target.value) || 10)))} className={inputClass} />
                </Field>
                <Field label="Distance from edge (pt)">
                  <input type="number" value={margin} min={4} max={144} onChange={(e) => setMargin(Math.min(144, Math.max(4, Number(e.target.value) || 24)))} className={inputClass} />
                </Field>
              </div>
            </Panel>
            <Panel title="Colour">
              <input type="color" value={hex} onChange={(e) => setHex(e.target.value)} className="h-9 w-20 bg-transparent cursor-pointer" aria-label="Number colour" />
            </Panel>
          </div>
          <RunButton onClick={run} busy={job.busy} disabled={!format.includes('{n}')} icon={<Hash className="w-4 h-4" />}>
            Add page numbers
          </RunButton>
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default PdfPageNumbers;
