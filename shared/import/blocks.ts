/** Turns HTML, Markdown, CSV or plain text into one simple form: headings, paragraphs, lists and tables in order. */
import { parse, type HTMLElement, type Node } from 'node-html-parser';

export type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'li'; text: string }
  | { t: 'table'; rows: string[][] };
export type Format = 'html' | 'markdown' | 'csv' | 'text';

export function detectFormat(s: string, filename = ''): Format | 'json' {
  const head = s.trimStart().slice(0, 2000);
  if (/^[[{]/.test(head)) {
    try {
      JSON.parse(s);
      return 'json';
    } catch {
      /* something else */
    }
  }
  if (
    /^<(!doctype|html|\w+[\s>])/i.test(head) ||
    (/<\/(p|div|table|h\d|li|td)>/i.test(s) && /<(p|div|table|h\d|li|td)[\s>]/i.test(s))
  )
    return 'html';
  if (/\.csv$/i.test(filename)) return 'csv';
  const first = head.split('\n')[0];
  if (/\b(name|spell)\b/i.test(first) && first.split(/[,\t;]/).length >= 4 && !/[.!?]$/.test(first.trim()))
    return 'csv';
  if (/^#{1,6} \S/m.test(s) || /^\|.+\|\s*$/m.test(s) || /\*\*[^*\n]+\*\*/.test(s)) return 'markdown';
  return 'text';
}

const tidy = (s: string) =>
  s
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
const SKIP = new Set(['script', 'style', 'noscript', 'nav', 'footer', 'form', 'button', 'svg', 'iframe', 'aside']);

export function fromHtml(html: string): { title: string; blocks: Block[] } {
  const doc = parse(html, { comment: false, blockTextElements: { script: false, style: false } });
  const pageTitle = tidy(
    doc.querySelector('#page-title')?.text ??
      doc.querySelector('h1')?.text ??
      doc.querySelector('title')?.text?.split(/ [-|–] /)[0] ??
      '',
  );
  const root =
    doc.querySelector('#page-content') ??
    doc.querySelector('article') ??
    doc.querySelector('main') ??
    doc.querySelector('.mw-parser-output') ??
    doc.querySelector('body') ??
    doc;
  const blocks: Block[] = [];
  let run = '';
  const flush = () => {
    for (const line of run.split('\u0001')) {
      const text = tidy(line)
        .replace(/ ([,.;:!?)])/g, '$1')
        .replace(/\*\* +\*\*/g, ' ')
        .replace(/\*\*\s*\*\*/g, '');
      if (text) blocks.push({ t: 'p', text });
    }
    run = '';
  };
  const inline = (n: Node): string => {
    if (n.nodeType === 3) return (n as { text: string }).text;
    const el = n as HTMLElement;
    const tag = el.rawTagName?.toLowerCase();
    if (SKIP.has(tag)) return '';
    if (tag === 'br') return '\u0001';
    const inner = el.childNodes.map(inline).join('');
    return (tag === 'strong' || tag === 'b') && inner.trim() ? `**${inner.trim()}** ` : inner;
  };
  const visit = (n: Node): void => {
    if (n.nodeType === 3) {
      run += (n as { text: string }).text;
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    const tag = el.rawTagName?.toLowerCase();
    if (
      SKIP.has(tag) ||
      /\b(yui-nav|page-tags|breadcrumbs|toc)\b/.test(el.getAttribute('class') ?? '') ||
      el.getAttribute('id') === 'toc'
    )
      return;
    if (/^h[1-6]$/.test(tag)) {
      flush();
      const text = tidy(el.text);
      if (text) blocks.push({ t: 'h', level: Number(tag[1]), text });
      return;
    }
    if (tag === 'table') {
      flush();
      const rows = el
        .querySelectorAll('tr')
        .map((r) =>
          r.childNodes.filter((c): c is HTMLElement => c.nodeType === 1).map((c) => tidy(c.text).replace(/ ,/g, ',')),
        )
        .filter((r) => r.length);
      if (rows.length) blocks.push({ t: 'table', rows });
      return;
    }
    if (tag === 'li') {
      flush();
      const nested = el.querySelectorAll('ul,ol');
      const text = tidy(
        el.childNodes
          .filter((c) => !nested.includes(c as HTMLElement))
          .map(inline)
          .join('')
          .replace(/\u0001/g, ' '),
      );
      if (text) blocks.push({ t: 'li', text });
      nested.filter((x) => x.parentNode === el).forEach(visit);
      return;
    }
    if (['p', 'dd', 'dt', 'blockquote', 'pre'].includes(tag)) {
      flush();
      run = el.childNodes.map(inline).join('');
      flush();
      return;
    }
    if (['span', 'a', 'em', 'i', 'strong', 'b', 'br', 'sup', 'sub', 'u'].includes(tag)) {
      run += inline(el);
      return;
    }
    flush();
    el.childNodes.forEach(visit);
    flush();
  };
  root.childNodes.forEach(visit);
  flush();
  return { title: pageTitle, blocks };
}

const cells = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.replace(/\*\*/g, '').trim());
export function fromMarkdown(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: 'p', text: para.join(' ') });
    para = [];
  };
  const lines = md
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/\r/g, '')
    .replace(/(?<!\*)\*(?!\*)([^*\n]+)(?<!\*)\*(?!\*)/g, '$1')
    .replace(/\*\*\*/g, '**')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l);
    if (h) {
      flush();
      blocks.push({ t: 'h', level: h[1].length, text: h[2].replace(/\*\*/g, '') });
      continue;
    }
    if (/^\s*\|.*\|/.test(l)) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++)
        if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(cells(lines[i]));
      i--;
      blocks.push({ t: 'table', rows: rows.filter((r) => r.some(Boolean)) });
      continue;
    }
    const li = /^\s*(?:[-*+•]|\d+[.)])\s+(.+)$/.exec(l);
    if (li) {
      flush();
      blocks.push({ t: 'li', text: li[1] });
      continue;
    }
    if (!l.trim()) {
      flush();
      continue;
    }
    // "**Casting Time:** 1 action" lines stand alone even without blank lines between them
    if (/^\s*\*\*[^*]+\*\*/.test(l)) flush();
    para.push(l.trim());
  }
  flush();
  return blocks;
}

/** Plain text, e.g. copied from a page or PDF: short title-like lines are taken as headings. */
export function fromText(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim());
  const isHeading = (l: string, i: number) =>
    l.length <= 60 &&
    !/[.,;:!?]$/.test(l) &&
    !/^(\d+\s*(feet|ft)|casting time|range|components|duration|level \d+ \w+ \()/i.test(l) &&
    (/^[A-Z][A-Za-z'’]*([ :/-]+(\d+|of|the|and|to|in|with|a|from|for|[A-Z(][\w'’()+-]*))*$/.test(l) ||
      /^[A-Z][A-Z '’&-]{3,}$/.test(l)) &&
    (i === 0 || !lines[i - 1] || /[.!?:)]$/.test(lines[i - 1]) || !!lines[i + 1]);
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: 'p', text: para.join(' ') });
    para = [];
  };
  lines.forEach((l, i) => {
    if (!l) return flush();
    if (/\t/.test(text.split('\n')[i] ?? '') && l.split('\t').length > 2) {
      flush();
      const last = blocks.at(-1);
      if (last?.t === 'table') last.rows.push(l.split('\t'));
      else blocks.push({ t: 'table', rows: [l.split('\t')] });
      return;
    }
    if (isHeading(l, i)) {
      flush();
      blocks.push({ t: 'h', level: i === 0 ? 1 : 3, text: l });
      return;
    }
    if (/^[-•*]\s+/.test(l)) {
      flush();
      blocks.push({ t: 'li', text: l.replace(/^[-•*]\s+/, '') });
      return;
    }
    if (
      /^(casting time|range|components?|duration|classes|hit (point )?di[ce]e?|ability score increases?|size|speed|prerequisites?|skill proficienc|tool proficienc|languages?|equipment|feat|armor|weapons|saving throws|skills)\b[^.]{0,40}:/i.test(
        l,
      )
    )
      flush();
    para.push(l);
    if (/^(casting time|range|components?|duration|prerequisites?)\b.*:/i.test(l)) flush();
  });
  flush();
  return blocks;
}

export function parseCsv(s: string): Record<string, string>[] {
  const sep = ['\t', ';', ',']
    .map((x) => [x, s.split('\n')[0].split(x).length] as const)
    .sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [[]];
  let cell = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"' && !cell) q = true;
    else if (ch === sep) {
      rows.at(-1)!.push(cell);
      cell = '';
    } else if (ch === '\n') {
      rows.at(-1)!.push(cell.replace(/\r$/, ''));
      cell = '';
      rows.push([]);
    } else cell += ch;
  }
  rows.at(-1)!.push(cell);
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  const keys = (head ?? []).map((h) => h.toLowerCase().trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
