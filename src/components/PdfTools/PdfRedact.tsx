import React, { useMemo, useState } from 'react';
import { Eraser, Search, ShieldCheck, ShieldAlert, UserSearch } from 'lucide-react';
import { Button } from '../ui/Button';
import { PII_LABELS, type PiiType } from '../../engine/pdf/pdfIntel';
import type { RedactionMatch, RedactionReport, RedactionTarget } from '../../engine/pdf/pdfRedact';
import { getErrorMessage } from '../../utils/errorUtils';
import { Drop, ErrorNote, Field, FileChip, JobStatus, Panel, RunButton, Toggle, ToolHeader, inputClass } from '../PdfSuite/kit';
import { RedactionShredder } from '../Privacy/RedactionShredder';
import { baseName, bytesOf, step, toBlob, useJob } from '../PdfSuite/jobKit';

const ALL_PII = Object.keys(PII_LABELS) as PiiType[];
const DEFAULT_PII: PiiType[] = ['email', 'phone', 'credit-card', 'iban', 'aadhaar', 'pan', 'ssn'];

const splitTerms = (raw: string) =>
  raw
    .split(/\n|,/)
    .map((t) => t.trim())
    .filter(Boolean);

/**
 * Verified redaction: matched words are burned out of the page image and the result is read
 * back and searched again. If anything is still readable, no file is produced.
 */
export const PdfRedact: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [terms, setTerms] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(true);
  const [usePii, setUsePii] = useState(true);
  const [piiTypes, setPiiTypes] = useState<PiiType[]>(DEFAULT_PII);
  const [removeMetadata, setRemoveMetadata] = useState(true);
  const [preview, setPreview] = useState<RedactionMatch[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [report, setReport] = useState<RedactionReport | null>(null);
  const job = useJob();

  const target: RedactionTarget = useMemo(
    () => ({ terms: splitTerms(terms), caseSensitive, wholeWord, pii: usePii ? piiTypes : [] }),
    [terms, caseSensitive, wholeWord, usePii, piiTypes]
  );
  const hasTarget = target.terms.length > 0 || (target.pii?.length ?? 0) > 0;

  const choose = (files: File[]) => {
    setFile(files[0] ?? null);
    setPreview(null);
    setReport(null);
    job.reset();
  };

  const findMatches = async () => {
    if (!file) return;
    setScanning(true);
    setScanError(null);
    try {
      const [{ extractPdfText }, { findRedactionBoxes }] = await Promise.all([import('../../engine/pdf/pdfText'), import('../../engine/pdf/pdfRedact')]);
      const pages = await extractPdfText(await bytesOf(file));
      if (!pages.some((p) => p.lines.length)) throw new Error('This PDF has no text layer (it is probably scanned). Run OCR PDF on it first.');
      setPreview(findRedactionBoxes(pages, target).matches);
    } catch (err) {
      setScanError(getErrorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  const redact = () => {
    if (!file) return;
    setReport(null);
    void job.run(
      {
        tool: 'Redact PDF',
        steps: [step('pdf.redact', 'Verified redaction', { terms: target.terms.length, caseSensitive, wholeWord, pii: target.pii?.join(', ') || 'none', removeMetadata })],
        inputs: [{ name: file.name, data: file }],
      },
      async (report) => {
        const { redactPdf } = await import('../../engine/pdf/pdfRedact');
        const result = await redactPdf(await bytesOf(file), target, {
          removeMetadata,
          onProgress: (r) => report(r, r < 0.25 ? 'Finding matches…' : r < 0.85 ? 'Burning out matches…' : 'Reading the result back to verify…'),
        });
        setReport(result.report);
        if (!result.report.matches.length) throw new Error('Nothing matched, so nothing was redacted. Check the spelling or turn off "Whole words only".');
        if (!result.report.verified) {
          throw new Error(
            `Verification failed: ${result.report.residual.length} match${result.report.residual.length === 1 ? ' is' : 'es are'} still readable, so no file was produced. Please report this document layout.`
          );
        }
        return [{ name: `${baseName(file.name)}-redacted.pdf`, blob: toBlob(result.bytes) }];
      }
    );
  };

  const grouped = useMemo(() => {
    const map = new Map<string, RedactionMatch[]>();
    for (const m of preview ?? []) map.set(m.label, [...(map.get(m.label) ?? []), m]);
    return [...map.entries()];
  }, [preview]);

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Eraser className="w-5 h-5 text-rose-400" />}
        title="Redact PDF"
        badge="verified"
        description="Black out words and personal data for good. Matching text is burned out of the page, then the file is searched again — if anything can still be read, you get no file."
      />

      {!file ? (
        <Drop onFiles={choose} title="Drop a PDF to redact" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} onRemove={() => choose([])} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Words and phrases" icon={<Search className="w-3.5 h-3.5 text-rose-400" />}>
              <Field label="One per line, or separated by commas" hint="Spaces inside a phrase also match line breaks.">
                <textarea
                  value={terms}
                  onChange={(e) => {
                    setTerms(e.target.value);
                    setPreview(null);
                  }}
                  rows={4}
                  placeholder={'Jane Doe\nProject Falcon\nACME-4471'}
                  className={`${inputClass} font-mono resize-y`}
                />
              </Field>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <Toggle checked={wholeWord} onChange={(v) => { setWholeWord(v); setPreview(null); }} label="Whole words only" />
                <Toggle checked={caseSensitive} onChange={(v) => { setCaseSensitive(v); setPreview(null); }} label="Match case" />
                <Toggle checked={removeMetadata} onChange={setRemoveMetadata} label="Remove title, author and XMP" />
              </div>
            </Panel>

            <Panel title="Personal data" icon={<UserSearch className="w-3.5 h-3.5 text-amber-400" />}>
              <Toggle
                checked={usePii}
                onChange={(v) => { setUsePii(v); setPreview(null); }}
                label="Find personal data automatically"
                hint="Card numbers are checked with Luhn, Aadhaar with Verhoeff and IBANs with mod-97, so random digits are not flagged."
              />
              {usePii && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {ALL_PII.map((t) => (
                    <Toggle
                      key={t}
                      checked={piiTypes.includes(t)}
                      onChange={(on) => {
                        setPiiTypes((cur) => (on ? [...cur, t] : cur.filter((x) => x !== t)));
                        setPreview(null);
                      }}
                      label={PII_LABELS[t]}
                    />
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => void findMatches()} disabled={!hasTarget || scanning || job.busy} loading={scanning} className="sm:w-56">
              {!scanning && <Search className="w-4 h-4" />}
              Preview matches
            </Button>
            <div className="flex-1">
              <RunButton onClick={redact} disabled={!hasTarget} busy={job.busy} icon={<Eraser className="w-4 h-4" />}>
                Redact &amp; verify
              </RunButton>
            </div>
          </div>

          <ErrorNote message={scanError} />

          {preview && (
            <Panel title={preview.length ? `${preview.length} match${preview.length === 1 ? '' : 'es'} will be removed` : 'No matches found'}>
              {preview.length === 0 ? (
                <p className="text-xs text-zinc-500">Nothing in the text layer matches. Check the spelling, or turn off “Whole words only”.</p>
              ) : (
                <div className="max-h-64 overflow-auto space-y-3 pr-1">
                  {grouped.map(([label, items]) => (
                    <div key={label}>
                      <p className="text-[11px] font-semibold text-zinc-300 mb-1">
                        {label} <span className="text-zinc-500 font-normal">· {items.length}</span>
                      </p>
                      <ul className="flex flex-wrap gap-1.5">
                        {items.slice(0, 60).map((m, i) => (
                          <li key={i} className="text-[11px] font-mono px-2 py-0.5 rounded bg-rose-950/40 border border-rose-900/60 text-rose-200">
                            p{m.page}: {m.text}
                          </li>
                        ))}
                        {items.length > 60 && <li className="text-[11px] text-zinc-500">+{items.length - 60} more</li>}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          <JobStatus job={job}>
            {report && (
              <div className="text-xs text-zinc-300 space-y-1.5">
                {report.verified && report.matches.length > 0 && <RedactionShredder matches={report.matches} />}
                <p className="flex items-center gap-2 text-emerald-300">
                  <ShieldCheck className="w-4 h-4" />
                  Verified: {report.matches.length} match{report.matches.length === 1 ? '' : 'es'} removed from {report.pagesRedacted.length} page
                  {report.pagesRedacted.length === 1 ? '' : 's'} ({report.pagesRedacted.join(', ')}); none can be found in the result.
                </p>
                {report.notes.map((n) => (
                  <p key={n} className="text-zinc-400 pl-6">
                    {n}
                  </p>
                ))}
              </div>
            )}
          </JobStatus>
          {report && !report.verified && (
            <p className="flex items-center gap-2 text-xs text-amber-300">
              <ShieldAlert className="w-4 h-4" />
              Still readable: {report.residual.map((r) => `p${r.page} “${r.text}”`).join(', ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default PdfRedact;
