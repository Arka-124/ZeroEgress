import React, { useState } from 'react';
import { Wrench } from 'lucide-react';
import type { RepairResult } from '../../engine/pdf/pdfPageOps';
import { Drop, FileChip, JobStatus, RunButton, Toggle, ToolHeader } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';

export const PdfRepairTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [allowRender, setAllowRender] = useState(true);
  const [result, setResult] = useState<RepairResult | null>(null);
  const job = useJob();

  const run = () => {
    if (!file) return;
    setResult(null);
    void job.run(
      { tool: 'Repair PDF', steps: [step('pdf.repair', 'Repair', { renderFallback: allowRender })], inputs: [{ name: file.name, data: file }] },
      async (report) => {
        report(0.2, 'Rebuilding the file structure…');
        const { repairPdf } = await import('../../engine/pdf/pdfPageOps');
        const rasterize = allowRender
          ? async (bytes: Uint8Array) => {
              report(0.5, 'Re-drawing pages from what can be rendered…');
              return (await import('../../engine/pdf/pdfOffice')).rasterizePdf(bytes, { dpi: 150, quality: 0.85 });
            }
          : undefined;
        const out = await repairPdf(await bytesOf(file), rasterize);
        setResult(out);
        return [{ name: `${baseName(file.name)}-repaired.pdf`, blob: toBlob(out.bytes) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Wrench className="w-5 h-5 text-orange-400" />}
        title="Repair PDF"
        description="Recover damaged or truncated PDFs. The pages are copied into a fresh file with a new cross-reference table; if the structure is too broken, pages are re-drawn from what can still be rendered."
      />
      {!file ? (
        <Drop
          onFiles={(f) => {
            setFile(f[0] ?? null);
            setResult(null);
            job.reset();
          }}
          title="Drop a damaged PDF"
        />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} onRemove={() => setFile(null)} />
          <Toggle checked={allowRender} onChange={setAllowRender} label="Re-draw pages as a last resort" hint="Only used when the structure cannot be rebuilt. Re-drawn text is not selectable." />
          <RunButton onClick={run} busy={job.busy} icon={<Wrench className="w-4 h-4" />}>
            Repair PDF
          </RunButton>
          <JobStatus job={job}>
            {result && (
              <ul className="text-xs text-zinc-300 list-disc pl-5 space-y-0.5">
                {result.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </JobStatus>
        </div>
      )}
    </div>
  );
};

export default PdfRepairTool;
