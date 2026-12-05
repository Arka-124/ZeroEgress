import React, { useState } from 'react';
import { FileCog } from 'lucide-react';
import type { PdfMetadataFields } from '../../engine/pdf/pdfPageOps';
import { Drop, Field, FileChip, JobStatus, Panel, RunButton, Toggle, ToolHeader, inputClass } from './kit';
import { baseName, bytesOf, step, toBlob, useJob } from './jobKit';

type Fields = PdfMetadataFields & { pageCount: number; hasXmp: boolean };

const TEXT_FIELDS: { key: keyof PdfMetadataFields; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author' },
  { key: 'subject', label: 'Subject' },
  { key: 'keywords', label: 'Keywords (comma separated)' },
  { key: 'creator', label: 'Created with' },
  { key: 'producer', label: 'PDF producer' },
];

const toLocal = (iso?: string) => (iso ? iso.slice(0, 16) : '');

export const PdfMetadataTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [original, setOriginal] = useState<Fields | null>(null);
  const [fields, setFields] = useState<Partial<PdfMetadataFields>>({});
  const [wipe, setWipe] = useState(false);
  const job = useJob();

  const choose = async (files: File[]) => {
    const f = files[0];
    job.reset();
    setFile(f ?? null);
    setOriginal(null);
    if (!f) return;
    try {
      const { readPdfMetadata } = await import('../../engine/pdf/pdfPageOps');
      const meta = await readPdfMetadata(await bytesOf(f));
      setOriginal(meta);
      setFields({ ...meta, creationDate: toLocal(meta.creationDate), modificationDate: toLocal(meta.modificationDate) });
    } catch {
      job.fail('The document properties could not be read. If the PDF is password-protected, unlock it first.');
    }
  };

  const run = () => {
    if (!file) return;
    void job.run(
      {
        tool: 'Edit PDF metadata',
        steps: [step('pdf.metadata', wipe ? 'Wipe and rewrite properties' : 'Edit properties', { wipe, fields: Object.keys(fields).length })],
        inputs: [{ name: file.name, data: file }],
      },
      async (report) => {
        report(0.3, 'Writing document properties…');
        const { writePdfMetadata } = await import('../../engine/pdf/pdfPageOps');
        const out = await writePdfMetadata(await bytesOf(file), fields, { wipe });
        return [{ name: `${baseName(file.name)}${wipe ? '-clean' : ''}.pdf`, blob: toBlob(out) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<FileCog className="w-5 h-5 text-teal-400" />}
        title="PDF metadata"
        description="See and change the hidden document properties — title, author, software, dates — or wipe them all, including the XMP packet and edit history."
      />
      {!file ? (
        <Drop onFiles={(f) => void choose(f)} title="Drop a PDF to inspect" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} detail={original ? `${original.pageCount} pages${original.hasXmp ? ' · has XMP' : ''}` : undefined} onRemove={() => void choose([])} />
          {original && (
            <>
              <Panel title="Document properties">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {TEXT_FIELDS.map((f) => (
                    <Field key={f.key} label={f.label}>
                      <input value={fields[f.key] ?? ''} onChange={(e) => setFields((cur) => ({ ...cur, [f.key]: e.target.value }))} className={inputClass} />
                    </Field>
                  ))}
                  <Field label="Created">
                    <input type="datetime-local" value={fields.creationDate ?? ''} onChange={(e) => setFields((cur) => ({ ...cur, creationDate: e.target.value }))} className={inputClass} />
                  </Field>
                  <Field label="Modified">
                    <input type="datetime-local" value={fields.modificationDate ?? ''} onChange={(e) => setFields((cur) => ({ ...cur, modificationDate: e.target.value }))} className={inputClass} />
                  </Field>
                </div>
              </Panel>
              <Panel>
                <Toggle
                  checked={wipe}
                  onChange={setWipe}
                  label="Wipe everything first"
                  hint="Removes every property and the XMP packet, then writes only the fields you filled in above. Clear the fields to leave the file with no metadata at all."
                />
              </Panel>
              <RunButton onClick={run} busy={job.busy} icon={<FileCog className="w-4 h-4" />}>
                Save properties
              </RunButton>
            </>
          )}
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default PdfMetadataTool;
