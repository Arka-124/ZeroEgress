import React, { useState } from 'react';
import { ArrowRightLeft, FileOutput } from 'lucide-react';
import { listTargets } from '../../engine/formatRegistry';
import { Choice, Drop, FileChip, JobStatus, Panel, RunButton, ToolHeader } from './kit';
import { step, useJob } from './jobKit';

const FROM_PDF_TARGETS = [
  { value: 'docx', label: 'Word' },
  { value: 'pptx', label: 'PowerPoint' },
  { value: 'xlsx', label: 'Excel' },
  { value: 'jpg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
  { value: 'epub', label: 'EPUB' },
  { value: 'html', label: 'HTML' },
  { value: 'md', label: 'Markdown' },
  { value: 'txt', label: 'Text' },
] as const;

const NOTES: Record<string, string> = {
  docx: 'Text and paragraphs are rebuilt as editable Word content. Complex layouts are simplified.',
  pptx: 'One slide per page, with the page as a picture and its text in the speaker notes.',
  xlsx: 'Rows and columns are rebuilt from the text positions; numbers stay numbers.',
  jpg: 'One image per page (several pages come as a ZIP).',
  png: 'One lossless image per page (several pages come as a ZIP).',
  webp: 'One compact image per page (several pages come as a ZIP).',
  epub: 'A reflowable e-book for readers and phones.',
};

export interface PdfConvertProps {
  direction: 'from-pdf' | 'to-pdf';
  target?: string;
  title: string;
  description: string;
  accept?: string;
  icon?: React.ReactNode;
}

/** Wraps the universal converter for the PDF-centred tools ("PDF to Word", "Excel to PDF", …). */
export const PdfConvert: React.FC<PdfConvertProps> = ({ direction, target: preset, title, description, accept, icon }) => {
  const [files, setFiles] = useState<File[]>([]);
  const [target, setTarget] = useState(direction === 'to-pdf' ? 'pdf' : preset ?? 'docx');
  const job = useJob();

  const supported = (f: File) => listTargets(f.name, f.type).includes(target);
  const usable = files.filter(supported);
  const skipped = files.filter((f) => !supported(f));

  const run = () => {
    if (!usable.length) return;
    void job.run(
      {
        tool: title,
        steps: [step('convert', `Convert to ${target.toUpperCase()}`, { target })],
        inputs: usable.map((f) => ({ name: f.name, data: f })),
      },
      async (report) => {
        const { executeUniversalConversion } = await import('../../engine/converterRouter');
        const outputs = [];
        for (let i = 0; i < usable.length; i++) {
          const f = usable[i];
          report(i / usable.length, `Converting ${f.name}…`);
          const out = await executeUniversalConversion(f, target, (r) => report((i + r) / usable.length));
          outputs.push({ name: out.fileName, blob: out.blob });
        }
        return outputs;
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader icon={icon ?? <ArrowRightLeft className="w-5 h-5 text-blue-400" />} title={title} description={description} />
      {!files.length ? (
        <Drop
          onFiles={(f) => {
            setFiles(f);
            job.reset();
          }}
          multiple
          accept={accept ?? (direction === 'from-pdf' ? '.pdf,application/pdf' : undefined)}
          title={direction === 'from-pdf' ? 'Drop PDFs to convert' : 'Drop files to turn into PDF'}
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {files.map((f) => (
              <FileChip
                key={f.name + f.size}
                file={f}
                detail={supported(f) ? undefined : `can’t become ${target.toUpperCase()}`}
                onRemove={() => setFiles((cur) => cur.filter((x) => x !== f))}
              />
            ))}
          </div>
          {direction === 'from-pdf' && (
            <Panel title="Convert to">
              <Choice value={target} onChange={setTarget} columns={5} options={FROM_PDF_TARGETS.map((t) => ({ value: t.value as string, label: t.label }))} />
              {NOTES[target] && <p className="text-[11px] text-zinc-500">{NOTES[target]}</p>}
            </Panel>
          )}
          {skipped.length > 0 && (
            <p className="text-xs text-amber-300">
              {skipped.length} file{skipped.length === 1 ? '' : 's'} can’t be converted to {target.toUpperCase()} and will be skipped.
            </p>
          )}
          <RunButton onClick={run} disabled={!usable.length} busy={job.busy} icon={<FileOutput className="w-4 h-4" />}>
            Convert {usable.length} file{usable.length === 1 ? '' : 's'} to {target.toUpperCase()}
          </RunButton>
          <JobStatus job={job} zipName={`converted-${target}.zip`} />
        </div>
      )}
    </div>
  );
};

export default PdfConvert;
