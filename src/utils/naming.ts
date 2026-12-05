/**
 * Output naming rules, applied to every download: a template plus tidy-up rules.
 * Tokens: {name} original name without extension, {ext} extension, {date} YYYY-MM-DD,
 * {time} HH-MM, {n} running number this session.
 */
export interface NamingRules {
  template: string;
  lowercase: boolean;
  dashes: boolean;
  plain: boolean;
}

export const DEFAULT_NAMING: NamingRules = { template: '{name}', lowercase: false, dashes: false, plain: false };
export const NAMING_KEY = 'zeroegress-naming';

const pad = (n: number) => String(n).padStart(2, '0');

export function applyNaming(fileName: string, rules: NamingRules, ctx: { n: number; now: Date }): string {
  const dot = fileName.lastIndexOf('.');
  const name = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot + 1) : '';
  const d = ctx.now;
  let out = (rules.template.trim() || '{name}')
    .replaceAll('{name}', name)
    .replaceAll('{ext}', ext)
    .replaceAll('{date}', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)
    .replaceAll('{time}', `${pad(d.getHours())}-${pad(d.getMinutes())}`)
    .replaceAll('{n}', String(ctx.n));
  if (rules.plain) out = out.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s.-]/g, '');
  if (rules.dashes) out = out.trim().replace(/[\s_]+/g, '-').replace(/-{2,}/g, '-');
  if (rules.lowercase) out = out.toLowerCase();
  // Never produce an empty or path-like name.
  out = out.replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '').trim() || 'file';
  const full = ext && !out.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? `${out}.${ext}` : out;
  return rules.lowercase ? full.toLowerCase() : full;
}

export function isDefaultNaming(r: NamingRules): boolean {
  return (r.template.trim() || '{name}') === '{name}' && !r.lowercase && !r.dashes && !r.plain;
}

export function loadNaming(): NamingRules {
  try {
    const v = JSON.parse(localStorage.getItem(NAMING_KEY) || 'null') as Partial<NamingRules> | null;
    return v ? { ...DEFAULT_NAMING, ...v, template: String(v.template ?? '{name}').slice(0, 120) } : DEFAULT_NAMING;
  } catch {
    return DEFAULT_NAMING;
  }
}

export function saveNaming(r: NamingRules): void {
  try {
    localStorage.setItem(NAMING_KEY, JSON.stringify(r));
  } catch {
    /* storage blocked */
  }
}
