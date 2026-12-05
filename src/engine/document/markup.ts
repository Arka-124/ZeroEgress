/**
 * A small, tolerant HTML/XML parser. It runs anywhere (page, worker, Node tests), unlike
 * DOMParser, and never executes or fetches anything: it only builds a tree of tags and text.
 */

export interface MarkupElement {
  type: 'element';
  name: string;
  attrs: Record<string, string>;
  children: MarkupNode[];
}

export interface MarkupText {
  type: 'text';
  text: string;
}

export type MarkupNode = MarkupElement | MarkupText;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);
/** Opening one of these closes an open element of the same kind (HTML's implied end tags). */
const SELF_CLOSING_SIBLINGS: Record<string, string[]> = {
  p: ['p'],
  li: ['li'],
  dt: ['dt', 'dd'],
  dd: ['dt', 'dd'],
  tr: ['tr', 'td', 'th'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  option: ['option'],
};
const BLOCK_CLOSES_P = new Set([
  'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'pre', 'section', 'table', 'ul',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…',
  mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', deg: '°',
  euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', times: '×', divide: '÷', laquo: '«', raquo: '»',
  shy: '­', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', iexcl: '¡', iquest: '¿', frac12: '½',
  frac14: '¼', frac34: '¾', plusmn: '±', micro: 'µ', larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? whole;
  });
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseAttributes(source: string, xml: boolean): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    attrs[xml ? m[1] : m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/**
 * Parses HTML (default: names lower-cased, HTML's implied end tags) or XML (`xml: true`:
 * names and attributes keep their case, e.g. `p:sldId`, `a:rPr`, `Target`). Namespace
 * prefixes are kept; findAll/findFirst match on the local name.
 */
export function parseMarkup(source: string, opts: { xml?: boolean } = {}): MarkupElement {
  const xml = !!opts.xml;
  const root: MarkupElement = { type: 'element', name: '#root', attrs: {}, children: [] };
  const stack: MarkupElement[] = [root];
  const top = () => stack[stack.length - 1];
  const closeTo = (name: string) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].name === name) {
        stack.length = i;
        return true;
      }
    }
    return false;
  };

  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      top().children.push({ type: 'text', text: decodeEntities(source.slice(i)) });
      break;
    }
    if (lt > i) top().children.push({ type: 'text', text: decodeEntities(source.slice(i, lt)) });

    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      const stop = end === -1 ? source.length : end;
      top().children.push({ type: 'text', text: source.slice(lt + 9, stop) });
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source[lt + 1] === '!' || source[lt + 1] === '?') {
      const end = source.indexOf('>', lt);
      i = end === -1 ? source.length : end + 1;
      continue;
    }

    const end = source.indexOf('>', lt);
    if (end === -1) {
      top().children.push({ type: 'text', text: decodeEntities(source.slice(lt)) });
      break;
    }
    const inner = source.slice(lt + 1, end);
    i = end + 1;

    if (inner.startsWith('/')) {
      const raw = inner.slice(1).trim();
      closeTo(xml ? raw : raw.toLowerCase());
      continue;
    }

    const nameMatch = /^([^\s/>]+)/.exec(inner);
    if (!nameMatch) {
      top().children.push({ type: 'text', text: '<' });
      i = lt + 1;
      continue;
    }
    const name = xml ? nameMatch[1] : nameMatch[1].toLowerCase();
    const selfClosed = inner.endsWith('/');
    const attrs = parseAttributes(inner.slice(nameMatch[1].length, selfClosed ? -1 : undefined), xml);

    if (!xml) {
      const implied = SELF_CLOSING_SIBLINGS[name];
      if (implied) {
        const current = top();
        if (implied.includes(current.name)) stack.pop();
        if ((name === 'td' || name === 'th') && ['td', 'th'].includes(top().name)) stack.pop();
      }
      if (BLOCK_CLOSES_P.has(name) && top().name === 'p') stack.pop();
    }

    const el: MarkupElement = { type: 'element', name, attrs, children: [] };
    top().children.push(el);

    if (selfClosed || (!xml && VOID_TAGS.has(name))) continue;

    if (!xml && RAW_TEXT_TAGS.has(name)) {
      const closeIdx = source.toLowerCase().indexOf(`</${name}`, i);
      const stop = closeIdx === -1 ? source.length : closeIdx;
      if (stop > i) el.children.push({ type: 'text', text: name === 'title' ? decodeEntities(source.slice(i, stop)) : source.slice(i, stop) });
      const after = closeIdx === -1 ? -1 : source.indexOf('>', closeIdx);
      i = after === -1 ? source.length : after + 1;
      continue;
    }
    stack.push(el);
  }
  return root;
}

/** Elements by local name (`p` matches `p` and `text:p`), depth-first. */
export function findAll(node: MarkupElement, name: string): MarkupElement[] {
  const out: MarkupElement[] = [];
  const visit = (n: MarkupElement) => {
    for (const child of n.children) {
      if (child.type !== 'element') continue;
      if (child.name === name || child.name.endsWith(`:${name}`)) out.push(child);
      visit(child);
    }
  };
  visit(node);
  return out;
}

export function findFirst(node: MarkupElement, name: string): MarkupElement | undefined {
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    if (child.name === name || child.name.endsWith(`:${name}`)) return child;
    const deep = findFirst(child, name);
    if (deep) return deep;
  }
  return undefined;
}

export function textOf(node: MarkupNode): string {
  if (node.type === 'text') return node.text;
  return node.children.map(textOf).join('');
}

export function localName(name: string): string {
  const colon = name.indexOf(':');
  return colon === -1 ? name : name.slice(colon + 1);
}
