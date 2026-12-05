/**
 * Plain-English recipes: "merge, number the pages and protect it" becomes workflow steps.
 * A small rule table, not a language model: every rule is visible here, and anything it
 * does not understand is handed back so the UI can say so instead of guessing.
 */
import { STEP_INDEX, type ParamValue, type RecipeStep } from './workflow.ts';

export interface ParsedRecipe {
  steps: RecipeStep[];
  /** Phrases no rule matched. */
  unknown: string[];
  name: string;
}

type Rule = { test: RegExp; step: string; params?: (chunk: string, quoted: string | undefined) => Record<string, ParamValue> };

const CONVERT_TARGETS = 'pdf|docx|doc|odt|rtf|txt|md|html|epub|png|jpe?g|webp|avif|gif|bmp|tiff?|ico|svg|mp3|wav|ogg|flac|m4a|mp4|webm|mov|gif|csv|xlsx|json|xml|yaml';

const position = (c: string): string | undefined => {
  const v = /\btop\b/.test(c) ? 'top' : /\bbottom\b/.test(c) ? 'bottom' : undefined;
  const h = /\bleft\b/.test(c) ? 'left' : /\bright\b/.test(c) ? 'right' : /\bcent(er|re)\b|\bmiddle\b/.test(c) ? 'center' : undefined;
  if (!v && !h) return undefined;
  return `${v ?? 'bottom'}-${h ?? 'center'}`;
};
const nameAfter = (c: string) => /\b(?:as|into|called|named)\s+["']?([\w][\w.-]*)/.exec(c)?.[1];
const firstNumber = (c: string) => {
  const m = /(\d+(?:\.\d+)?)/.exec(c);
  return m ? Number(m[1]) : undefined;
};

// Order matters: the first rule that matches a phrase wins.
const RULES: Rule[] = [
  { test: /\bunlock\b|remove (the )?password|decrypt/, step: 'pdf.unlock', params: (_c, q) => ({ password: q ?? '' }) },
  { test: /\bpdf\s*\/?\s*a\b|archiv(al|e quality)/, step: 'pdf.pdfa', params: (c) => ({ part: /\b(?:a-?|part\s*)([123])\b/.exec(c)?.[1] ?? '2' }) },
  {
    test: /\bredact|black ?out|censor|hide (personal|pii)/,
    step: 'pdf.redact',
    params: (c, q) => ({ terms: q ?? '', pii: !/\bonly\b/.test(c) || /personal|pii/.test(c) }),
  },
  { test: /\b(merge|combine|join)\b/, step: 'pdf.merge', params: (c) => ({ name: `${(nameAfter(c) ?? 'merged').replace(/\.pdf$/i, '')}.pdf` }) },
  {
    test: /\bsplit\b/,
    step: 'pdf.split',
    params: (c) => {
      const ranges = /(\d+\s*(?:-\s*(?:\d+|end))?(?:\s*,\s*\d+\s*(?:-\s*(?:\d+|end))?)*)/.exec(c)?.[1];
      return ranges ? { mode: 'ranges', ranges } : { mode: 'pages', ranges: '1-2, 3-end' };
    },
  },
  {
    test: /page\s*numbers?|number (the |all )?pages|paginat/,
    step: 'pdf.pageNumbers',
    params: (c, q) => ({
      // The wording often sits in quotes ("page x of y"), which are kept out of the phrase.
      format: /\bof\b/i.test(`${c} ${q ?? ''}`) ? 'Page {n} of {total}' : '{n} / {total}',
      ...(position(c) ? { position: position(c)! } : {}),
    }),
  },
  { test: /\brotat\w*|turn (the )?pages?/, step: 'pdf.rotate', params: (c) => ({ angle: /180|upside/.test(c) ? '180' : /270|left|counter|anti/.test(c) ? '270' : '90' }) },
  {
    test: /\bwatermark|\bstamp\b/,
    step: 'pdf.watermark',
    params: (c, q) => {
      const word = /\b(?:watermark|stamp)(?:\s+(?:it|them|with|as|saying|that says))*\s+([a-z][\w-]*)/.exec(c)?.[1];
      const text = q ?? (word && !['the', 'a', 'every', 'each', 'all', 'pages', 'page'].includes(word) ? word : undefined);
      const opacity = /(\d+)\s*%/.exec(c)?.[1];
      return { ...(text ? { text: text.toUpperCase() } : {}), ...(opacity ? { opacity: Number(opacity) } : {}) };
    },
  },
  { test: /\b(trim|crop)\b|margins?/, step: 'pdf.crop', params: (c): Record<string, ParamValue> => (firstNumber(c) ? { margin: firstNumber(c)! } : {}) },
  { test: /metadata|\bexif\b|properties|author info/, step: 'pdf.wipeMetadata' },
  { test: /\bocr\b|searchable|recogni[sz]e( the)? text/, step: 'pdf.ocr', params: (c) => ({ language: /german|deutsch/.test(c) ? 'deu' : /french/.test(c) ? 'fra' : /spanish/.test(c) ? 'spa' : 'eng' }) },
  { test: /gr[ae]y|black (and|&) white|\bb\/w\b|monochrome/, step: 'pdf.grayscale' },
  {
    test: /\bcompress|shrink|smaller|reduce (the )?size|optimi[sz]e/,
    step: 'pdf.compress',
    params: (c) => ({ preset: /strong|max|smallest|hard|a lot|tiny/.test(c) ? 'max' : /light|gentl|quality|slight/.test(c) ? 'quality' : 'balanced' }),
  },
  {
    test: /\b(protect|encrypt|password|lock)\b/,
    step: 'pdf.protect',
    params: (_c, q) => ({ password: q ?? '' }),
  },
  {
    test: /\bresize|\bscale\b|downsize|(max(imum)?|at most) \d+\s*(px|pixels)/,
    step: 'image.resize',
    params: (c) => {
      const box = /(\d+)\s*[x×]\s*(\d+)/.exec(c);
      const one = firstNumber(c);
      const format = /\bwebp\b/.test(c) ? 'webp' : /\bpng\b/.test(c) ? 'png' : /\bjpe?g\b/.test(c) ? 'jpg' : undefined;
      return {
        ...(box ? { width: Number(box[1]), height: Number(box[2]) } : one ? { width: one, height: one } : {}),
        ...(format ? { format } : {}),
      };
    },
  },
  {
    test: new RegExp(`\\b(convert|turn|save|export|make)\\b.*\\b(${CONVERT_TARGETS})\\b|^(to|as|into) (${CONVERT_TARGETS})$`),
    step: 'convert',
    params: (c) => ({ target: (new RegExp(`\\b(${CONVERT_TARGETS})\\b`).exec(c)?.[1] ?? 'pdf').replace('jpeg', 'jpg').replace('tif', 'tiff').replace('tifff', 'tiff') }),
  },
  { test: /\brename|name (them|it|the files)/, step: 'rename', params: (c, q) => ({ pattern: q ?? /\b(?:to|as)\s+([\w{}.-]+)/.exec(c)?.[1] ?? '{name}-{n}' }) },
  {
    test: /\bzip\b|\b7z\b|archive|\bpack\b|bundle/,
    step: 'archive',
    params: (c) => ({ format: /\b7z\b/.test(c) ? '7z' : 'zip', ...(nameAfter(c) ? { name: nameAfter(c)!.replace(/\.(zip|7z)$/i, '') } : {}) }),
  },
];

/** Splits on "then", "and", commas, arrows and semicolons, but keeps quoted text and page ranges whole. */
export function splitPhrases(text: string): { phrase: string; quoted?: string }[] {
  const quotes: string[] = [];
  const masked = text.replace(/["“”'‘’]([^"“”'‘’]{1,80})["“”'‘’]/g, (_m, inner: string) => {
    quotes.push(inner);
    return ` §${quotes.length - 1}§ `;
  });
  return masked
    .toLowerCase()
    .split(/\s*(?:→|->|=>|>|;|\.\s|\bthen\b|\band then\b|\bafter that\b|\bfinally\b|\band\b(?!\s*(?:white|\d))|,(?!\s*(?:\d|end\b)))\s*/)
    .map((p) => p.trim().replace(/^(please|also|and|then)\s+/, '').replace(/[.!]+$/, ''))
    .filter(Boolean)
    .map((p) => {
      const m = /§(\d+)§/.exec(p);
      return { phrase: p.replace(/\s*§\d+§\s*/g, ' ').trim(), quoted: m ? quotes[Number(m[1])] : undefined };
    });
}

export function parseRecipeText(text: string): ParsedRecipe {
  const steps: RecipeStep[] = [];
  const unknown: string[] = [];
  for (const { phrase, quoted } of splitPhrases(text)) {
    const rule = RULES.find((r) => r.test.test(phrase));
    if (!rule) {
      unknown.push(phrase);
      continue;
    }
    const def = STEP_INDEX.get(rule.step)!;
    const defaults = Object.fromEntries(def.params.map((p) => [p.key, p.default]));
    steps.push({ step: rule.step, params: { ...defaults, ...(rule.params?.(phrase, quoted) ?? {}) } });
  }
  const trimmed = text.trim().replace(/\s+/g, ' ');
  const name = trimmed ? `${trimmed[0].toUpperCase()}${trimmed.slice(1, 60)}${trimmed.length > 60 ? '…' : ''}` : 'Untitled workflow';
  return { steps, unknown, name };
}
