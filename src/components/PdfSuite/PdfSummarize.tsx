import React, { useState } from 'react';
import { Copy, Sparkles, UserSearch } from 'lucide-react';
import { Button } from '../ui/Button';
import { PII_LABELS, type PiiType, type Summary } from '../../engine/pdf/pdfIntel';
import { Choice, Drop, FileChip, JobStatus, Panel, RunButton, ToolHeader } from './kit';
import { baseName, bytesOf, isPdfFile, step, useJob } from './jobKit';

interface Analysis extends Summary {
  pages: number | null;
  pii: [PiiType, number][];
}

async function readText(file: File): Promise<{ text: string; pages: number | null }> {
  if (isPdfFile(file)) {
    const { extractPdfText, pagesToPlainText } = await import('../../engine/pdf/pdfText');
    const pages = await extractPdfText(await bytesOf(file));
    return { text: pagesToPlainText(pages), pages: pages.length };
  }
  if (/\.(txt|md|markdown|csv)$/i.test(file.name) || file.type.startsWith('text/')) return { text: await file.text(), pages: null };
  const { readDocument } = await import('../../engine/document/readers');
  const { docModelToText } = await import('../../engine/document/docModel');
  return { text: docModelToText(await readDocument(file, file.name)), pages: null };
}

/**
 * Offline summary: TextRank picks the sentences that best represent the document, plus
 * keywords, reading time and a personal-data check. No AI service, nothing uploaded.
 */
export const PdfSummarize: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [length, setLength] = useState(6);
  const [result, setResult] = useState<Analysis | null>(null);
  const [copied, setCopied] = useState(false);
  const job = useJob();

  const run = () => {
    if (!file) return;
    setResult(null);
    void job.run(
      { tool: 'Summarize', steps: [step('text.summarize', 'Extractive summary (TextRank)', { sentences: length })], inputs: [{ name: file.name, data: file }] },
      async (report) => {
        report(0.2, 'Reading the text…');
        const { text, pages } = await readText(file);
        if (text.replace(/\s+/g, '').length < 40) throw new Error('There is almost no text to summarise. If this is a scan, run OCR PDF first.');
        report(0.6, 'Ranking sentences…');
        const { summarizeText, detectPii } = await import('../../engine/pdf/pdfIntel');
        const summary = summarizeText(text, length);
        const counts = new Map<PiiType, number>();
        for (const m of detectPii(text)) counts.set(m.type, (counts.get(m.type) ?? 0) + 1);
        const analysis: Analysis = { ...summary, pages, pii: [...counts.entries()] };
        setResult(analysis);
        const md = [
          `# Summary of ${file.name}`,
          '',
          `${summary.wordCount.toLocaleString()} words · about ${summary.readingMinutes} min to read${pages ? ` · ${pages} pages` : ''}`,
          '',
          '## Key points',
          ...summary.sentences.map((s) => `- ${s}`),
          '',
          '## Keywords',
          summary.keywords.join(', '),
          '',
        ].join('\n');
        return [{ name: `${baseName(file.name)}-summary.md`, blob: new Blob([md], { type: 'text/markdown;charset=utf-8' }) }];
      }
    );
  };

  return (
    <div className="space-y-5">
      <ToolHeader
        icon={<Sparkles className="w-5 h-5 text-yellow-300" />}
        title="Summarize"
        badge="offline"
        description="Get the key points of a long PDF or document in seconds: the most representative sentences, keywords, reading time, and a check for personal data — computed on this device, no AI service involved."
      />
      {!file ? (
        <Drop onFiles={(f) => { setFile(f[0] ?? null); setResult(null); }} accept=".pdf,.docx,.odt,.rtf,.txt,.md,.html,.epub,application/pdf" title="Drop a PDF or document" />
      ) : (
        <div className="space-y-4">
          <FileChip file={file} onRemove={() => { setFile(null); job.reset(); setResult(null); }} />
          <Panel title="Summary length">
            <Choice
              value={length}
              onChange={setLength}
              options={[
                { value: 3, label: 'Brief · 3' },
                { value: 6, label: 'Standard · 6' },
                { value: 10, label: 'Detailed · 10' },
                { value: 15, label: 'Long · 15' },
              ]}
            />
          </Panel>
          <RunButton onClick={run} busy={job.busy} icon={<Sparkles className="w-4 h-4" />}>
            Summarize
          </RunButton>
          {result && (
            <Panel>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-mono text-zinc-400">
                  {result.wordCount.toLocaleString()} words · ~{result.readingMinutes} min read{result.pages ? ` · ${result.pages} pages` : ''}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void navigator.clipboard?.writeText(result.sentences.map((s) => `• ${s}`).join('\n')).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    })
                  }
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <ul className="space-y-2">
                {result.sentences.map((s, i) => (
                  <li key={i} className="text-sm text-zinc-200 leading-relaxed flex gap-2">
                    <span className="text-emerald-400">•</span>
                    {s}
                  </li>
                ))}
              </ul>
              {result.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {result.keywords.map((k) => (
                    <span key={k} className="text-[11px] px-2 py-0.5 rounded-none bg-zinc-900 border border-zinc-800 text-zinc-300">
                      {k}
                    </span>
                  ))}
                </div>
              )}
              <p className={`text-xs flex items-start gap-2 pt-1 ${result.pii.length ? 'text-amber-300' : 'text-zinc-400'}`}>
                <UserSearch className="w-4 h-4 shrink-0" />
                {result.pii.length
                  ? `Contains personal data: ${result.pii.map(([t, n]) => `${n} × ${PII_LABELS[t]}`).join(', ')}. Use Redact PDF before sharing.`
                  : 'No personal data found (emails, phone, card, IBAN, ID numbers).'}
              </p>
            </Panel>
          )}
          <JobStatus job={job} />
        </div>
      )}
    </div>
  );
};

export default PdfSummarize;
