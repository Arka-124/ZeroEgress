import type { PageText, PositionedText } from './pdfText.ts';

/* ================================================================== PDF → spreadsheet */

export type Cell = string | number | null;

function toCellValue(text: string): Cell {
  const t = text.trim();
  if (!t) return null;
  // 1,234.56  (1,234.56)  -12.5%  ₹1,200 — keep as text if it is not cleanly numeric.
  const m = /^\(?[-+]?[$€£₹¥]?\s?\d{1,3}(?:[,\s]\d{3})*(?:\.\d+)?\)?%?$|^\(?[-+]?[$€£₹¥]?\d+(?:\.\d+)?\)?%?$/.exec(t);
  if (!m) return t;
  const negative = t.startsWith('(') && t.endsWith(')');
  const num = Number(t.replace(/[()$€£₹¥,%\s+]/g, ''));
  if (!Number.isFinite(num)) return t;
  const value = (negative ? -1 : 1) * num;
  return t.endsWith('%') ? value / 100 : value;
}

/** Splits a line into cells wherever the horizontal gap between runs is wide. */
function lineCells(items: PositionedText[]): { x: number; text: string }[] {
  const cells: { x: number; right: number; text: string }[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    if (!item.str.trim()) continue;
    const last = cells[cells.length - 1];
    const gap = last ? item.x - last.right : Infinity;
    if (last && gap < Math.max(4, item.fontSize * 0.9)) {
      last.text += (gap > item.fontSize * 0.15 ? ' ' : '') + item.str;
      last.right = Math.max(last.right, item.x + item.width);
    } else {
      cells.push({ x: item.x, right: item.x + item.width, text: item.str });
    }
  }
  return cells.map((c) => ({ x: c.x, text: c.text.replace(/\s+/g, ' ').trim() }));
}

/**
 * Rebuilds tables from text positions: cells are split on wide gaps, then aligned into
 * columns by clustering their left edges across the whole page.
 */
export function pageToRows(page: PageText): Cell[][] {
  const lines = page.lines.map((l) => lineCells(l.items));
  const starts = lines.flat().map((c) => c.x).sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of starts) {
    const last = anchors[anchors.length - 1];
    if (last === undefined || x - last > 12) anchors.push(x);
  }
  if (!anchors.length) return [];
  return lines.map((cells) => {
    const row: Cell[] = new Array(anchors.length).fill(null);
    for (const cell of cells) {
      let best = 0;
      for (let i = 0; i < anchors.length; i++) if (Math.abs(anchors[i] - cell.x) < Math.abs(anchors[best] - cell.x)) best = i;
      while (row[best] !== null && best < anchors.length - 1) best++;
      row[best] = toCellValue(cell.text);
    }
    return row;
  });
}

/** Drops columns that are empty on every row. */
export function compactColumns(rows: Cell[][]): Cell[][] {
  if (!rows.length) return rows;
  const width = Math.max(...rows.map((r) => r.length));
  const keep = Array.from({ length: width }, (_, c) => rows.some((r) => r[c] !== null && r[c] !== undefined && r[c] !== ''));
  return rows.map((r) => r.filter((_, c) => keep[c]));
}

/* ================================================================== text diff (Compare) */

export type DiffOp = { op: 'equal' | 'insert' | 'delete'; text: string };

export function tokenize(text: string): string[] {
  return text.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

/** Word-level diff (longest common subsequence), merging adjacent tokens of the same kind. */
export function diffTokens(a: string[], b: string[]): DiffOp[] {
  // Trim the common head and tail so long identical documents stay cheap.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ma = a.slice(start, endA);
  const mb = b.slice(start, endB);
  const ops: DiffOp[] = [];
  const push = (op: DiffOp['op'], text: string) => {
    const last = ops[ops.length - 1];
    if (last && last.op === op) last.text += text;
    else ops.push({ op, text });
  };
  if (start) push('equal', a.slice(0, start).join(''));

  if (ma.length * mb.length > 4_000_000) {
    // Too large for an exact LCS: report the middle as replaced.
    if (ma.length) push('delete', ma.join(''));
    if (mb.length) push('insert', mb.join(''));
  } else {
    const n = ma.length;
    const m = mb.length;
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i][j] = ma[i] === mb[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ma[i] === mb[j]) {
        push('equal', ma[i]);
        i++;
        j++;
      } else if (table[i + 1][j] >= table[i][j + 1]) {
        push('delete', ma[i++]);
      } else {
        push('insert', mb[j++]);
      }
    }
    while (i < n) push('delete', ma[i++]);
    while (j < m) push('insert', mb[j++]);
  }
  if (endA < a.length) push('equal', a.slice(endA).join(''));
  return ops;
}

export function diffStats(ops: DiffOp[]): { inserted: number; deleted: number; changed: boolean } {
  const count = (op: DiffOp['op']) => ops.filter((o) => o.op === op).reduce((n, o) => n + (o.text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0);
  const inserted = count('insert');
  const deleted = count('delete');
  return { inserted, deleted, changed: inserted + deleted > 0 };
}

/* ================================================================== PII detection */

export type PiiType =
  | 'email'
  | 'phone'
  | 'credit-card'
  | 'iban'
  | 'aadhaar'
  | 'pan'
  | 'ssn'
  | 'ip-address'
  | 'date-of-birth'
  | 'passport';

export interface PiiMatch {
  type: PiiType;
  value: string;
  index: number;
}

export const PII_LABELS: Record<PiiType, string> = {
  email: 'Email address',
  phone: 'Phone number',
  'credit-card': 'Payment card number',
  iban: 'IBAN bank account',
  aadhaar: 'Aadhaar number',
  pan: 'PAN (India)',
  ssn: 'US Social Security number',
  'ip-address': 'IP address',
  'date-of-birth': 'Date of birth',
  passport: 'Passport number',
};

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** Aadhaar numbers carry a Verhoeff check digit. */
export function verhoeff(digits: string): boolean {
  let c = 0;
  const reversed = digits.split('').reverse();
  for (let i = 0; i < reversed.length; i++) c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(reversed[i])]];
  return c === 0;
}

/** ISO 13616 IBAN check (mod 97). */
export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/**
 * Finds personal data in text. Card numbers, Aadhaar numbers and IBANs are only reported
 * when their checksum is valid, which keeps false positives (invoice numbers, IDs) out.
 */
export function detectPii(text: string, types?: PiiType[]): PiiMatch[] {
  const want = (t: PiiType) => !types || types.includes(t);
  const found: PiiMatch[] = [];
  const add = (type: PiiType, re: RegExp, valid?: (v: string) => boolean) => {
    if (!want(type)) return;
    for (const m of text.matchAll(re)) {
      const value = m[0].trim();
      if (valid && !valid(value)) continue;
      found.push({ type, value, index: m.index ?? 0 });
    }
  };
  add('email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g);
  add('credit-card', /\b(?:\d[ -]?){12,18}\d\b/g, (v) => {
    const d = v.replace(/\D/g, '');
    return d.length >= 13 && d.length <= 19 && /^[3-6]/.test(d) && luhn(d);
  });
  add('aadhaar', /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, (v) => verhoeff(v.replace(/\D/g, '')));
  add('iban', /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, ibanValid);
  add('pan', /\b[A-Z]{3}[PCHABGJLFT][A-Z]\d{4}[A-Z]\b/g);
  add('ssn', /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g);
  add('passport', /\b(?:passport(?:\s*(?:no\.?|number|#))?\s*[:#]?\s*)([A-Z][0-9]{7,8})\b/gi);
  add('ip-address', /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g);
  add(
    'date-of-birth',
    /\b(?:d\.?o\.?b\.?|date of birth|born(?: on)?)\s*[:-]?\s*(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2} [A-Za-z]{3,9} \d{4})/gi
  );
  add('phone', /(?<![\w@+]|\d[ -])(?:\+\d{1,3}[ -]?)?(?:\(?\d{2,4}\)?[ -]?)?\d{3,5}[ -]?\d{4,5}(?![\w@]|[ -]\d)/g, (v) => {
    const d = v.replace(/\D/g, '');
    return d.length >= 10 && d.length <= 13 && !/^(\d)\1+$/.test(d);
  });

  // A span claimed by a stronger detector (card, Aadhaar, IBAN) is not also a phone number.
  found.sort((a, b) => a.index - b.index || b.value.length - a.value.length);
  const result: PiiMatch[] = [];
  let coveredTo = -1;
  for (const m of found) {
    if (m.index < coveredTo) continue;
    result.push(m);
    coveredTo = m.index + m.value.length;
  }
  return result;
}

/* ================================================================== offline summarizer */

const STOPWORDS = new Set(
  (
    'a about above after again against all am an and any are as at be because been before being below between both but by can ' +
    'could did do does doing down during each few for from further had has have having he her here hers herself him himself his ' +
    'how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves ' +
    'out over own same she should so some such than that the their theirs them themselves then there these they this those through ' +
    'to too under until up very was we were what when where which while who whom why will with would you your yours yourself ' +
    'yourselves also may might must shall one two new use used using within without upon per via et al etc'
  ).split(' ')
);

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/);
  // Re-join splits after common abbreviations ("e.g. The", "Dr. Smith").
  const out: string[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (prev && /\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|Prof|Inc|Ltd|No|Fig|approx)\.$/i.test(prev)) out[out.length - 1] = `${prev} ${part}`;
    else out.push(part);
  }
  return out.filter((s) => s.split(' ').length >= 4);
}

function terms(sentence: string): string[] {
  return (sentence.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

export interface Summary {
  sentences: string[];
  keywords: string[];
  wordCount: number;
  readingMinutes: number;
}

/**
 * Extractive summary with TextRank: sentences are ranked by how much they share with the
 * rest of the document, and the best ones are returned in their original order. Nothing
 * leaves the device and no model download is needed.
 */
export function summarizeText(text: string, maxSentences = 5): Summary {
  const sentences = splitSentences(text);
  const words = text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  const tokenLists = sentences.map(terms);
  const docFreq = new Map<string, number>();
  for (const list of tokenLists) for (const t of new Set(list)) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + sentences.length / (docFreq.get(t) ?? 1));
  const vectors = tokenLists.map((list) => {
    const v = new Map<string, number>();
    for (const t of list) v.set(t, (v.get(t) ?? 0) + idf(t));
    return v;
  });
  const norms = vectors.map((v) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1);
  const n = sentences.length;

  let ranked: number[] = sentences.map((_, i) => i);
  if (n > maxSentences) {
    const sim: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dot = 0;
        for (const [t, w] of vectors[i]) dot += w * (vectors[j].get(t) ?? 0);
        sim[i][j] = sim[j][i] = dot / (norms[i] * norms[j]);
      }
    }
    let score = new Array(n).fill(1 / n);
    const sums = sim.map((row) => row.reduce((a, b) => a + b, 0) || 1);
    for (let iter = 0; iter < 40; iter++) {
      score = score.map((_, i) => 0.15 / n + 0.85 * sim.reduce((acc, row, j) => acc + (row[i] / sums[j]) * score[j], 0));
    }
    // A small boost for early sentences, which usually state the topic.
    ranked = score
      .map((s, i) => ({ i, s: s * (1 + 0.15 / (1 + i / 5)) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, maxSentences)
      .map((x) => x.i)
      .sort((a, b) => a - b);
  }

  const termScore = new Map<string, number>();
  for (const list of tokenLists) for (const t of list) termScore.set(t, (termScore.get(t) ?? 0) + idf(t));
  const keywords = [...termScore.entries()]
    .filter(([t]) => !/^\d+$/.test(t))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([t]) => t);

  return {
    sentences: ranked.map((i) => sentences[i]),
    keywords,
    wordCount: words,
    readingMinutes: Math.max(1, Math.round(words / 230)),
  };
}
