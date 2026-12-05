import React, { useState } from 'react';
import { Archive, ClipboardCheck, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { Button } from '../ui/Button';
import type { PdfaIssue, PdfaPart, PdfaResult } from '../../engine/pdf/pdfa';
import { getErrorMessage } from '../../utils/errorUtils';
import { Choice, Drop, ErrorNote, FileChip, JobStatus, Panel, RunButton, Toggle, ToolHeader } from '../PdfSuite/kit';
import { baseName, bytesOf, step, toBlob, useJob } from '../PdfSuite/jobKit';

const PART_INFO: Record<PdfaPart, string> = {
  1: 'PDF/A-1b — oldest, strictest; no transparency. For archives that ask for it explicitly.',
  2: 'PDF/A-2b — the usual choice for long-term archiving and court filings.',
  3: 'PDF/A-3b — like 2b, and allows embedded source files.',
};

const IssueList: React.FC<{ issues: PdfaIssue[] }> = ({ issues }) => (
  <ul className="space-y-1.5">
    {issues.map((i) => (
      <li key={i.code + i.message} className="flex items-start gap-2 text-xs text-amber-200">
        <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-px" />
        {i.message}
      </li>
    ))}
  </ul>
);

/**
 * PDF/A conversion with an honest preflight: the archival structure is added (sRGB
 * OutputIntent, XMP identification, file ID), forbidden content is removed, and anything
 * that still blocks conformance is listed instead of being hidden.
 */
export const PdfaArchival: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [part, setPart] = useState<PdfaPart>(2);
  const [strict, setStrict] = useState(false);
  const [preflight, setPreflight] = useState<PdfaIssue[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfaResult | null>(null);
  const job = useJob();

  const choose = (files: File[]) => {
    setFile(files[0] ?? null);
    setPreflight(null);
    setResult(null);
    job.reset();
  };

  const check = async () => {
    if (!file) return;
    setChecking(true);
    setCheckError(null);
    try {
      const { preflightPdfa } = await import('../../engine/pdf/pdfa');
      setPreflight(await preflightPdfa(await bytesOf(file), part));
    } catch (err) {
      setCheckError(getErrorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const convert = () => {
    if (!file) return;
    setResult(null);
    void job.run(
      { tool: 'PDF to PDF/A', steps: [step('pdf.pdfa', `PDF/A-${part}b`, { part, strict })], inputs: [{ name: file.name, data: file }] },
      async (report) => {
        report(0.1, strict ? 'Checking fonts and transparency…' : 'Adding the archival structure…');
        const { convertToPdfA } = await import('../../engine/pdf/pdfa');
        const out = await convertToPdfA(await bytesOf(file), { part, strict });
        setResult(out);
        return [{ name: `${baseName(file.name)}-pdfa${part}b.pdf`, blob: toBlob(out.bytes) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Archive className="w-5 h-5 text-sky-400" />}
        title="PDF to PDF/A"
        badge="with preflight"
        description="Convert for long-term archiving. Adds an sRGB output intent, PDF/A identification and a file ID, removes JavaScript and attachments, then checks the result and tells you exactly what still blocks conformance."
      />

      {!file ? (
        <Drop onFiles={choose} title="Drop a PDF to archive" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} onRemove={() => choose([])} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Panel title="Conformance level">
              <Choice
                value={part}
                onChange={(p) => {
                  setPart(p);
                  setPreflight(null);
                }}
                options={[
                  { value: 1 as PdfaPart, label: 'PDF/A-1b' },
                  { value: 2 as PdfaPart, label: 'PDF/A-2b' },
                  { value: 3 as PdfaPart, label: 'PDF/A-3b' },
                ]}
              />
              <p className="text-[11px] text-zinc-500">{PART_INFO[part]}</p>
            </Panel>
            <Panel title="When the file cannot conform as it is">
              <Toggle
                checked={strict}
                onChange={setStrict}
                label="Strict: re-draw pages as images"
                hint="Fixes unembedded fonts and transparency by flattening each page. Text stops being selectable; run OCR afterwards to restore search."
              />
            </Panel>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => void check()} loading={checking} disabled={checking || job.busy} className="sm:w-48">
              {!checking && <ClipboardCheck className="w-4 h-4" />}
              Preflight only
            </Button>
            <div className="flex-1">
              <RunButton onClick={convert} busy={job.busy} icon={<Wrench className="w-4 h-4" />}>
                Convert to PDF/A-{part}b
              </RunButton>
            </div>
          </div>
          <ErrorNote message={checkError} />

          {preflight && (
            <Panel title={preflight.length ? `${preflight.length} issue${preflight.length === 1 ? '' : 's'} in the original` : 'No blocking issues found'}>
              {preflight.length ? (
                <>
                  <IssueList issues={preflight} />
                  <p className="text-[11px] text-zinc-500">Structure issues (output intent, XMP, JavaScript, attachments) are fixed automatically when you convert.</p>
                </>
              ) : (
                <p className="text-xs text-zinc-400">Convert to add the archival structure.</p>
              )}
            </Panel>
          )}

          <JobStatus job={job}>
            {result && (
              <div className="space-y-2 text-xs">
                {result.remaining.length === 0 ? (
                  <p className="flex items-center gap-2 text-emerald-300">
                    <ShieldCheck className="w-4 h-4" />
                    Passed preflight for PDF/A-{result.part}b.
                  </p>
                ) : (
                  <>
                    <p className="text-amber-300">The archival structure was added, but these still block PDF/A-{result.part}b:</p>
                    <IssueList issues={result.remaining} />
                    {!result.rasterized && <p className="text-zinc-400">Turn on “Strict” and convert again to fix them.</p>}
                  </>
                )}
                {result.fixed.length > 0 && (
                  <details className="text-zinc-400">
                    <summary className="cursor-pointer text-zinc-300">What was changed ({result.fixed.length})</summary>
                    <ul className="list-disc pl-5 mt-1 space-y-0.5">
                      {result.fixed.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </JobStatus>
        </div>
      )}
    </div>
  );
};

export default PdfaArchival;
