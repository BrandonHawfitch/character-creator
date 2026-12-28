/** Reads Markdown into plain blocks, for documents. HTML in it is never used as HTML. */
export type Inline =
  | string
  | { t: 'b'; text: Inline[] }
  | { t: 'i'; text: Inline[] }
  | { t: 'code'; text: Inline[] }
  | { t: 'link'; to: string; text: Inline[] }
  | { t: 'img'; src: string; alt: string };
interface Item {
  text: string;
  sub: Block[];
}
export type Block =
  | { t: 'h'; level: number; text: string; id: string }
  | { t: 'p'; text: string }
  | { t: 'code'; text: string }
  | { t: 'list'; start?: number; items: Item[] }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'img'; src: string; alt: string }
  | { t: 'hr' };

const LINE = {
  head: /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  item: /^(\s*)([-*+•]|\d{1,4}[.)])\s+(.*)$/,
  rule: /^ {0,3}([-*_])(\s*\1){2,}\s*$/,
  fence: /^\s*(```|~~~)/,
  img: /^\s*!\[([^\]]*)\]\(\s*<?([^)>]*?)>?(?:\s+"[^"]*")?\s*\)\s*$/,
  divide: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
};
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((x) => x.trim().replace(/\\\|/g, '|'));

const slug = (t: string) =>
  plain(t)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'part';

export function parse(md: string): Block[] {
  const ids = new Map<string, number>();
  const lines = md
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\t/g, '    ')
    .split('\n');
  return blocks(lines, ids, 0);
}

function blocks(lines: string[], ids: Map<string, number>, deep: number): Block[] {
  const out: Block[] = [];
  let p: string[] = [];
  const flush = () => {
    if (p.length) out.push({ t: 'p', text: p.join('\n') });
    p = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) {
      flush();
      continue;
    }
    const fence = LINE.fence.exec(l);
    if (fence) {
      flush();
      const text: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) text.push(lines[i]);
      out.push({ t: 'code', text: text.join('\n') });
      continue;
    }
    const h = LINE.head.exec(l);
    if (h) {
      flush();
      const s = slug(h[2]);
      const n = (ids.get(s) ?? 0) + 1;
      ids.set(s, n);
      out.push({ t: 'h', level: h[1].length, text: h[2], id: n > 1 ? `${s}-${n}` : s });
      continue;
    }
    if (LINE.rule.test(l)) {
      flush();
      out.push({ t: 'hr' });
      continue;
    }
    const img = LINE.img.exec(l);
    if (img) {
      flush();
      out.push({ t: 'img', alt: img[1], src: img[2] });
      continue;
    }
    if (/^\s*>/.test(l) && deep < 6) {
      flush();
      const q: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*> ?/, ''));
      i--;
      out.push({ t: 'quote', blocks: blocks(q, ids, deep + 1) });
      continue;
    }
    if (l.includes('|') && LINE.divide.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      flush();
      const head = cells(l);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
        const r = cells(lines[i]);
        rows.push(head.map((_, n) => r[n] ?? ''));
      }
      i--;
      out.push({ t: 'table', head, rows });
      continue;
    }
    const it = LINE.item.exec(l);
    if (it && deep < 6) {
      flush();
      const base = it[1].length;
      const numbered = /\d/.test(it[2]);
      const items: Item[] = [];
      for (; i < lines.length; i++) {
        const x = LINE.item.exec(lines[i]);
        if (!x || x[1].length > base + 1 || x[1].length < base || /\d/.test(x[2]) !== numbered) break;
        const inner: string[] = [];
        const text = [x[3]];
        let gap = false;
        for (; i + 1 < lines.length; i++) {
          const n = lines[i + 1];
          if (!n.trim()) {
            // a blank line ends the item, unless what follows is still indented under it
            const after = lines.slice(i + 1).find((y) => y.trim());
            if (!after || after.search(/\S/) <= base + 1) break;
            gap = true;
            inner.push('');
            continue;
          }
          const dent = n.search(/\S/);
          if (dent <= base + 1) {
            // a line that simply runs on belongs to the text before it
            if (gap || LINE.item.test(n) || LINE.head.test(n) || LINE.rule.test(n) || /^\s*(>|\||```|~~~)/.test(n))
              break;
            text.push(n.trim());
            continue;
          }
          if (!inner.length && !LINE.item.test(n) && !gap) text.push(n.trim());
          else inner.push(n);
        }
        items.push({ text: text.join(' '), sub: inner.length ? blocks(dedent(inner), ids, deep + 1) : [] });
        // items may be spaced apart by one blank line
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        const next = LINE.item.exec(lines[j] ?? '');
        if (next && next[1].length >= base && next[1].length <= base + 1 && /\d/.test(next[2]) === numbered) i = j - 1;
        else {
          i++;
          break;
        }
      }
      i--;
      out.push({ t: 'list', ...(numbered ? { start: parseInt(it[2], 10) } : {}), items });
      continue;
    }
    p.push(l.trim());
  }
  flush();
  return out;
}
const dedent = (l: string[]) => {
  const n = Math.min(...l.filter((x) => x.trim()).map((x) => x.search(/\S/)));
  return l.map((x) => x.slice(n));
};

const SPAN =
  /\\([\\`*_[\]()#|>!-])|`([^`]+)`|!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)|\*\*\*(?=\S)([\s\S]*?\S)\*\*\*|\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)|\*(?=[^\s*])([^*]*[^\s*])\*|(?<![\p{L}\p{N}])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])_(?=[^\s_])([^_]*[^\s_])_(?![\p{L}\p{N}])/u;

export function inline(t: string): Inline[] {
  const out: Inline[] = [];
  let rest = t;
  for (let n = 0; rest && n < 5000; n++) {
    const m = SPAN.exec(rest);
    if (!m) break;
    if (m.index) out.push(rest.slice(0, m.index));
    const [, esc, code, alt, src, label, to, both, b, i, b2, i2] = m;
    if (esc) out.push(esc);
    else if (code) out.push({ t: 'code', text: [code] });
    else if (src) out.push({ t: 'img', src, alt: alt ?? '' });
    else if (label) out.push({ t: 'link', to: to ?? '', text: inline(label) });
    else if (both) out.push({ t: 'b', text: [{ t: 'i', text: inline(both) }] });
    else if (b ?? b2) out.push({ t: 'b', text: inline((b ?? b2)!) });
    else out.push({ t: 'i', text: inline((i ?? i2)!) });
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest) out.push(rest);
  return out;
}
const words = (l: Inline[]): string =>
  l.map((x) => (typeof x === 'string' ? x : x.t === 'img' ? '' : words(x.text))).join('');
/** The words alone. */
export const plain = (t: string) => words(inline(t)).replace(/\s+/g, ' ').trim();

export interface Part {
  /** '' for what comes before the first heading */ id: string;
  title: string;
  level: number;
  text: string;
}
/** A document cut at its headings, for the list of contents and for searching. */
export function parts(all: Block[]): Part[] {
  const out: Part[] = [{ id: '', title: '', level: 1, text: '' }];
  const put = (s: string) => {
    const x = out[out.length - 1];
    if (s) x.text += `${x.text ? ' ' : ''}${s}`;
  };
  const walk = (l: Block[]) => {
    for (const b of l) {
      if (b.t === 'h') out.push({ id: b.id, title: plain(b.text), level: b.level, text: '' });
      else if (b.t === 'p') put(plain(b.text));
      else if (b.t === 'code') put(b.text);
      else if (b.t === 'quote') walk(b.blocks);
      else if (b.t === 'table') for (const r of [b.head, ...b.rows]) put(r.map(plain).filter(Boolean).join(' · '));
      else if (b.t === 'list')
        for (const i of b.items) {
          put(plain(i.text));
          walk(i.sub);
        }
    }
  };
  walk(all);
  return out.filter((x) => x.id || x.text);
}
/** The pictures it shows, by file name. */
export function picturesIn(md: string): string[] {
  return [...md.matchAll(/!\[[^\]]*\]\(\s*<?([^)>]*?)>?(?:\s+"[^"]*")?\s*\)/g)].map((m) => fileOf(m[1]));
}
/** "pictures/The%20Hill.png" → "the hill.png" */
export const fileOf = (src: string) => {
  const last = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
  try {
    return decodeURIComponent(last).toLowerCase();
  } catch {
    return last.toLowerCase();
  }
};
export const titleOf = (md: string, file: string) => {
  const h = parse(md).find((b) => b.t === 'h');
  return (
    (h?.t === 'h' && plain(h.text)) ||
    file
      .replace(/\.\w+$/, '')
      .replace(/[-_]+/g, ' ')
      .trim() ||
    'Untitled'
  );
};

const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();
export interface Hit {
  doc: string;
  part: string;
  title: string;
  /** the words around the first match, cut into plain and matching pieces */ around: { text: string; hit?: boolean }[];
}
/** Sections that have every word. Those with the words in their heading come first. */
export function search(docs: { id: string; title: string; parts: Part[] }[], q: string, most = 40): Hit[] {
  const want = [...new Set(fold(q).split(/\s+/).filter(Boolean))];
  if (!want.length) return [];
  const hits: (Hit & { score: number })[] = [];
  for (const d of docs)
    for (const p of d.parts) {
      const [title, text, doc] = [fold(p.title), fold(p.text), fold(d.title)];
      if (!want.every((w) => title.includes(w) || text.includes(w) || doc.includes(w))) continue;
      const inTitle = want.filter((w) => title.includes(w)).length;
      const inText = want.some((w) => text.includes(w));
      if (!inTitle && !inText && p !== d.parts[0]) continue;
      hits.push({
        doc: d.id,
        part: p.id,
        title: p.title || d.title,
        around: around(p.text, want),
        score: inTitle * 10 + (title === fold(q).trim() ? 20 : 0) + (inText ? 1 : 0),
      });
    }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ score: _, ...h }) => h);
}
function around(text: string, want: string[]): Hit['around'] {
  // letters with marks fold to one letter each, so places in the folded text are places in the text
  const flat = [...text].map((c) => fold(c)[0] ?? c).join('');
  const at = Math.min(...want.map((w) => flat.indexOf(w)).filter((n) => n >= 0));
  const from = Number.isFinite(at) ? Math.max(0, at - 50) : 0;
  const start = from ? text.indexOf(' ', from) + 1 : 0;
  const bit = text.slice(start, start + 170);
  const low = flat.slice(start, start + 170);
  const out: Hit['around'] = start ? [{ text: '… ' }] : [];
  for (let i = 0; i < bit.length;) {
    const next = want
      .map((w) => [low.indexOf(w, i), w.length] as const)
      .filter(([n]) => n >= 0)
      .sort((a, b) => a[0] - b[0] || b[1] - a[1])[0];
    if (!next) {
      out.push({ text: bit.slice(i) });
      break;
    }
    if (next[0] > i) out.push({ text: bit.slice(i, next[0]) });
    out.push({ text: bit.slice(next[0], next[0] + next[1]), hit: true });
    i = next[0] + next[1];
  }
  if (start + 170 < text.length) out.push({ text: ' …' });
  return out;
}
