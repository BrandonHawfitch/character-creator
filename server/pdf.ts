/**
 * Reads what a computer wrote into a PDF: the values of its form fields, and the text on its pages with where it is.
 * Pictures of text can't be read. Broken files are read as far as they go, and nothing here runs or loads anything.
 */
import zlib from 'node:zlib';

/** A piece of text on a page, in points from the top left. */
export interface PdfText {
  page: number;
  x: number;
  y: number;
  /** how wide it is */ w: number;
  size: number;
  text: string;
}
export interface Pdf {
  /** by full name; a box that isn't ticked is '' */
  fields: Record<string, string>;
  /** the filled ones, with where they are. For forms whose names say nothing */
  boxes: (PdfText & { h: number })[];
  text: PdfText[];
  pages: number;
}
/** With a message that can be shown as it is. */
export class PdfError extends Error {}

class Name {
  n: string;
  constructor(n: string) {
    this.n = n;
  }
}
class Ref {
  id: number;
  constructor(id: number) {
    this.id = id;
  }
}
/** The bytes of a string, one per character. */
class Bytes {
  s: string;
  constructor(s: string) {
    this.s = s;
  }
}
/** An operator in a page, or a word such as endobj. */
class Word {
  w: string;
  constructor(w: string) {
    this.w = w;
  }
}
type Dict = Map<string, unknown>;
interface Stream {
  dict: Dict;
  raw: Buffer;
}
const isStream = (v: unknown): v is Stream => !!v && typeof v === 'object' && 'raw' in v && 'dict' in v;
const END = new Word('');

/** At most this much is unpacked from one file, however small it looks. */
const MOST = 80_000_000;
const DEEP = 60;

// ---------------------------------------------------------------- the notation

const WHITE = /[\0\t\n\f\r ]/;
const DELIM = /[\0\t\n\f\r ()<>[\]{}/%]/;

/** Reads values one after another. Bytes are characters 0 to 255, so places in the text are places in the file. */
class Lexer {
  s: string;
  at: number;
  constructor(s: string, at = 0) {
    this.s = s;
    this.at = at;
  }
  skip() {
    const { s } = this;
    for (;;) {
      const c = s[this.at];
      if (c === undefined) return;
      if (c === '%') while (this.at < s.length && s[this.at] !== '\n' && s[this.at] !== '\r') this.at++;
      else if (WHITE.test(c)) this.at++;
      else return;
    }
  }
  /** One token or value; END when there is nothing left. */
  next(deep = 0): unknown {
    this.skip();
    const { s } = this;
    const c = s[this.at];
    if (c === undefined) return END;
    if (c === '/') {
      this.at++;
      return new Name(this.run().replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === '(') return this.string();
    if (c === '<' && s[this.at + 1] !== '<') {
      const end = s.indexOf('>', this.at);
      const hex = s.slice(this.at + 1, end < 0 ? s.length : end).replace(/[^0-9a-f]/gi, '');
      this.at = end < 0 ? s.length : end + 1;
      return new Bytes((hex.length % 2 ? `${hex}0` : hex).replace(/../g, (h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (c === '<') {
      this.at += 2;
      const out: Dict = new Map();
      if (deep > DEEP) throw new PdfError('nested too deep');
      for (;;) {
        const k = this.next(deep + 1);
        if (!(k instanceof Name)) {
          if (k === END || (k instanceof Word && k.w === '>>')) return out;
          continue;
        }
        const v = this.value(deep + 1);
        if (v instanceof Word) return out;
        out.set(k.n, v);
      }
    }
    if (c === '[') {
      this.at++;
      const out: unknown[] = [];
      if (deep > DEEP) throw new PdfError('nested too deep');
      for (;;) {
        const v = this.value(deep + 1);
        if (v === END || (v instanceof Word && v.w === ']')) return out;
        out.push(v);
      }
    }
    if (c === '>' && s[this.at + 1] === '>') {
      this.at += 2;
      return new Word('>>');
    }
    if (DELIM.test(c)) {
      this.at++;
      return new Word(c);
    }
    const w = this.run();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return Number(w);
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    // some programs write numbers such as --5 or 1.2.3
    if (/^[+-]*\d[\d.+-]*$/.test(w)) return parseFloat(w.replace(/^[+-]*(?=[+-])/, '')) || 0;
    return new Word(w);
  }
  /** Like next, with "12 0 R" as one value. */
  value(deep = 0): unknown {
    const v = this.next(deep);
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return v;
    const m = /[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/y;
    m.lastIndex = this.at;
    const got = m.exec(this.s);
    if (!got) return v;
    this.at += got[0].length;
    return new Ref(v);
  }
  run(): string {
    const from = this.at;
    while (this.at < this.s.length && !DELIM.test(this.s[this.at])) this.at++;
    return this.s.slice(from, this.at);
  }
  string(): Bytes {
    const { s } = this;
    const out: string[] = [];
    let open = 1;
    this.at++;
    while (this.at < s.length) {
      const c = s[this.at++];
      if (c === '(') open++;
      else if (c === ')' && !--open) break;
      if (c === '\\') {
        const e = s[this.at++];
        const oct = /[0-7]{1,3}/y;
        oct.lastIndex = this.at - 1;
        const o = oct.exec(s);
        if (o) {
          this.at += o[0].length - 1;
          out.push(String.fromCharCode(parseInt(o[0], 8) & 255));
        } else if (e === '\r') {
          if (s[this.at] === '\n') this.at++;
        } else if (e !== '\n' && e !== undefined) out.push({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[e] ?? e);
      } else if (c === '\r') {
        if (s[this.at] === '\n') this.at++;
        out.push('\n');
      } else out.push(c);
    }
    return new Bytes(out.join(''));
  }
}

// ---------------------------------------------------------------- the file

class File {
  objects = new Map<number, unknown>();
  root: Dict | undefined;
  locked = false;
  private left = MOST;

  constructor(bytes: Buffer) {
    const s = bytes.toString('latin1');
    // read front to back instead of by the table at the end: a later version of an object replaces an earlier one,
    // and files that were cut off or put together by hand still work
    const head = /(\d{1,10})[\0\t\n\f\r ]+\d{1,5}[\0\t\n\f\r ]+obj(?![a-z])|(?<![a-z])trailer(?![a-z])/g;
    for (let m = head.exec(s); m; m = head.exec(s)) {
      const lex = new Lexer(s, head.lastIndex);
      let v: unknown;
      try {
        v = lex.value();
      } catch {
        continue;
      }
      if (v instanceof Map) {
        if (!m[1]) this.trailer(v);
        else {
          lex.skip();
          if (s.startsWith('stream', lex.at)) {
            let from = lex.at + 6;
            if (s[from] === '\r') from++;
            if (s[from] === '\n') from++;
            const said = v.get('Length');
            let end = typeof said === 'number' && said >= 0 ? from + said : -1;
            if (end < 0 || !/^[\0\t\n\f\r ]*endstream/.test(s.slice(end, end + 20))) end = s.indexOf('endstream', from);
            if (end < 0) end = s.length;
            v = { dict: v, raw: bytes.subarray(from, end) } satisfies Stream;
            lex.at = end;
          }
        }
      }
      if (m[1]) {
        this.objects.set(Number(m[1]), v);
        if (isStream(v)) {
          const type = v.dict.get('Type');
          if (type instanceof Name && type.n === 'ObjStm') this.unpack(v);
          if (type instanceof Name && type.n === 'XRef') this.trailer(v.dict);
        }
      }
      head.lastIndex = Math.max(lex.at, head.lastIndex);
    }
    if (!this.root)
      for (const v of this.objects.values())
        if (v instanceof Map && (v.get('Type') as Name | undefined)?.n === 'Catalog') this.root = v;
  }
  private trailer(d: Dict) {
    if (d.get('Encrypt')) this.locked = true;
    const r = d.get('Root');
    if (r instanceof Ref) {
      // it may come later in the file
      Object.defineProperty(this, 'root', { configurable: true, get: () => this.dict(r) });
    }
  }
  /** Objects packed together. */
  private unpack(v: Stream) {
    // an encrypted one is noise until it is unlocked
    if (this.locked) return;
    const s = this.data(v).toString('latin1');
    const first = this.num(v.dict.get('First'));
    const lex = new Lexer(s);
    const heads: [number, number][] = [];
    for (let i = Math.min(this.num(v.dict.get('N')), 100_000); i > 0; i--) {
      const [id, at] = [lex.next(), lex.next()];
      if (typeof id !== 'number' || typeof at !== 'number') break;
      heads.push([id, at]);
    }
    for (const [id, at] of heads)
      try {
        this.objects.set(id, new Lexer(s, first + at).value());
      } catch {
        // one that can't be read doesn't spoil the others
      }
  }
  get(v: unknown): unknown {
    for (let i = 0; v instanceof Ref && i < 20; i++) v = this.objects.get(v.id);
    return v instanceof Ref ? undefined : v;
  }
  dict(v: unknown): Dict | undefined {
    const g = this.get(v);
    return g instanceof Map ? g : isStream(g) ? g.dict : undefined;
  }
  list(v: unknown): unknown[] {
    const g = this.get(v);
    return Array.isArray(g) ? g : [];
  }
  num(v: unknown, or = 0): number {
    const g = this.get(v);
    return typeof g === 'number' ? g : or;
  }
  name(v: unknown): string {
    const g = this.get(v);
    return g instanceof Name ? g.n : '';
  }
  /** What is in a stream, unpacked. Empty for pictures and anything else that isn't text. */
  data(v: Stream): Buffer {
    const all = this.get(v.dict.get('Filter'));
    const how = this.get(v.dict.get('DecodeParms') ?? v.dict.get('DP'));
    let b = v.raw;
    (Array.isArray(all) ? all : all ? [all] : []).forEach((f, i) => {
      const parms = this.dict(Array.isArray(how) ? how[i] : how);
      const n = this.name(f);
      if (n === 'FlateDecode' || n === 'Fl') b = this.predict(this.inflate(b), parms);
      else if (n === 'ASCIIHexDecode' || n === 'AHx')
        b = Buffer.from(
          b
            .toString('latin1')
            .split('>')[0]
            .replace(/[^0-9a-f]/gi, ''),
          'hex',
        );
      else if (n === 'ASCII85Decode' || n === 'A85') b = ascii85(b.toString('latin1'));
      else b = Buffer.alloc(0);
    });
    return b;
  }
  private inflate(b: Buffer): Buffer {
    const options = { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: Math.max(1, this.left) };
    let out: Buffer;
    try {
      out = zlib.inflateSync(b, options);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE')
        throw new PdfError('That PDF unpacks to far more than a character sheet should. Try saving it again.');
      try {
        out = zlib.inflateRawSync(b.subarray(2), options);
      } catch {
        return Buffer.alloc(0);
      }
    }
    this.left -= out.length;
    return out;
  }
  /** Undoes the filters that make tables pack better. */
  private predict(b: Buffer, parms?: Dict): Buffer {
    if (this.num(parms?.get('Predictor'), 1) < 10) return b;
    const [colors, bits, columns] = [
      ['Colors', 1] as const,
      ['BitsPerComponent', 8] as const,
      ['Columns', 1] as const,
    ].map(([k, or]) => this.num(parms!.get(k), or));
    const px = Math.max(1, (colors * bits) >> 3);
    const row = Math.ceil((colors * bits * columns) / 8);
    if (!(row > 0)) return b;
    const rows = Math.ceil(b.length / (row + 1));
    const out = Buffer.alloc(rows * row);
    for (let r = 0; r < rows; r++) {
      const kind = b[r * (row + 1)];
      for (let i = 0; i < row; i++) {
        const at = r * row + i;
        const left = i >= px ? out[at - px] : 0;
        const up = r ? out[at - row] : 0;
        const corner = r && i >= px ? out[at - row - px] : 0;
        let add = 0;
        if (kind === 1) add = left;
        else if (kind === 2) add = up;
        else if (kind === 3) add = (left + up) >> 1;
        else if (kind === 4) {
          const p = left + up - corner;
          const [a, u, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
          add = a <= u && a <= c ? left : u <= c ? up : corner;
        }
        out[at] = ((b[r * (row + 1) + 1 + i] ?? 0) + add) & 255;
      }
    }
    return out;
  }
}
function ascii85(s: string): Buffer {
  const out: number[] = [];
  let five: number[] = [];
  const flush = () => {
    if (five.length < 2) return;
    const n = five.length;
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (five[i] ?? 84);
    for (let i = 0; i < n - 1; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255);
    five = [];
  };
  for (const c of s.replace(/^<~/, '').split('~')[0]) {
    if (c === 'z' && !five.length) out.push(0, 0, 0, 0);
    else if (c >= '!' && c <= 'u') {
      five.push(c.charCodeAt(0) - 33);
      if (five.length === 5) flush();
    }
  }
  flush();
  return Buffer.from(out);
}

// ---------------------------------------------------------------- text in strings

/** Where PDF's own encoding differs from Latin-1. */
const DOC: Record<number, string> = Object.fromEntries([
  ...[...'˘ˇˆ˙˝˛˚˜'].map((c, i) => [0x18 + i, c]),
  ...[...'•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž'].map((c, i) => [0x80 + i, c]),
  [0xa0, '€'],
]);
const win = new TextDecoder('windows-1252');
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const ligatures = (s: string) => s.replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC')).replace(/\u00ad/g, '');

/** A text value, such as what was typed into a field. */
export function textOf(s: string): string {
  let out: string;
  if (s.startsWith('\xfe\xff')) out = new TextDecoder('utf-16be').decode(bytesOf(s));
  else if (s.startsWith('\xff\xfe')) out = new TextDecoder('utf-16le').decode(bytesOf(s));
  else if (s.startsWith('\xef\xbb\xbf')) out = new TextDecoder().decode(bytesOf(s));
  else out = s.replace(/[\x18-\x1f\x80-\xa0]/g, (c) => DOC[c.charCodeAt(0)] ?? c);
  // a mark for the language can be in front
  return ligatures(out.replace(/^\ufeff/, '').replace(/\x1b[^\x1b]*\x1b/g, ''))
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\0-\x08\x0b-\x1f]/g, '');
}

// ---------------------------------------------------------------- form fields

function fieldsOf(f: File, pages: Dict[]): Pick<Pdf, 'fields' | 'boxes'> {
  const out: Record<string, string> = {};
  const boxes: Pdf['boxes'] = [];
  const pageOf = new Map(pages.flatMap((p, i) => f.list(p.get('Annots')).map((a) => [f.dict(a), i] as const)));
  const seen = new Set<unknown>();
  const say = (v: unknown): string => {
    const g = f.get(v);
    if (g instanceof Bytes) return textOf(g.s);
    if (g instanceof Name) return g.n === 'Off' ? '' : textOf(g.n);
    if (Array.isArray(g)) return g.map(say).filter(Boolean).join(', ');
    if (isStream(g)) return textOf(f.data(g).toString('latin1'));
    return typeof g === 'number' ? String(g) : '';
  };
  const walk = (ref: unknown, over: string, above: { v?: unknown; ft?: string }, deep: number) => {
    const d = f.dict(ref);
    if (!d || seen.has(d) || deep > DEEP) return;
    seen.add(d);
    const t = f.get(d.get('T'));
    const name = t instanceof Bytes ? [over, textOf(t.s)].filter(Boolean).join('.') : over;
    const own = { v: d.has('V') ? d.get('V') : above.v, ft: f.name(d.get('FT')) || above.ft };
    const kids = f.list(d.get('Kids'));
    // the parts of one field are its looks, unless they have names of their own
    const named = kids.filter((k) => f.dict(k)?.get('T') !== undefined);
    for (const k of named) walk(k, name, own, deep + 1);
    if (named.length || !name) return;
    let v = say(own.v);
    if (own.ft === 'Btn' && !v) {
      // some programs only change how the box looks
      const looks = (kids.length ? kids : [ref]).map((k) => f.name(f.dict(k)?.get('AS')));
      v = looks.find((x) => x && x !== 'Off') ?? '';
    }
    if (v || !(name in out)) out[name] = v.trim();
    if (!v.trim() || own.ft === 'Btn') return;
    const seat = (kids.length ? kids : [ref]).map((k) => f.dict(k)).find((k) => k && pageOf.has(k));
    const [a, b, c, e] = f.list(seat?.get('Rect')).map((x) => f.num(x));
    const page = pageOf.get(seat);
    if (page === undefined || e === undefined) return;
    const sheet = f.list(pages[page].get('MediaBox')).map((x) => f.num(x));
    const [top, left] = [Math.max(sheet[1] ?? 0, sheet[3] ?? 792), Math.min(sheet[0] ?? 0, sheet[2] ?? 612)];
    const h = Math.abs(e - b);
    boxes.push({
      page,
      x: Math.min(a, c) - left,
      y: top - Math.min(b, e),
      w: Math.abs(c - a),
      h,
      size: h,
      text: v.trim(),
    });
  };
  const form = f.dict(f.root?.get('AcroForm'));
  for (const k of f.list(form?.get('Fields'))) walk(k, '', {}, 0);
  // fields that are on a page and missing from the list
  const above = (d: Dict, deep = 0): string => {
    const t = f.get(d.get('T'));
    const p = deep < DEEP ? f.dict(d.get('Parent')) : undefined;
    return [p ? above(p, deep + 1) : '', t instanceof Bytes ? textOf(t.s) : ''].filter(Boolean).join('.');
  };
  for (const o of f.objects.values()) {
    if (!(o instanceof Map) || seen.has(o) || f.name(o.get('Subtype')) !== 'Widget' || !o.has('T')) continue;
    const p = f.dict(o.get('Parent'));
    walk(o, p ? above(p) : '', {}, 0);
  }
  return { fields: out, boxes };
}

// ---------------------------------------------------------------- text on pages

interface Font {
  /** two bytes per letter */ wide: boolean;
  /** how many bytes, where the font says so itself */ sizes?: { from: number; to: number; n: number }[];
  map: Map<number, string>;
  /** in thousandths of its size */ width: (code: number) => number;
}
const GLYPHS: Record<string, string> = {
  space: ' ',
  hyphen: '-',
  minus: '−',
  plus: '+',
  period: '.',
  comma: ',',
  colon: ':',
  semicolon: ';',
  slash: '/',
  parenleft: '(',
  parenright: ')',
  ampersand: '&',
  asterisk: '*',
  quotesingle: "'",
  quoteright: '’',
  quoteleft: '‘',
  quotedblleft: '“',
  quotedblright: '”',
  bullet: '•',
  endash: '–',
  emdash: '—',
  fi: 'fi',
  fl: 'fl',
  ff: 'ff',
  ffi: 'ffi',
  ffl: 'ffl',
  ...Object.fromEntries(
    ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].map((n, i) => [n, String(i)]),
  ),
};
const glyph = (n: string): string | undefined =>
  GLYPHS[n] ??
  (/^[A-Za-z]$/.test(n)
    ? n
    : /^uni[0-9A-F]{4}$/i.test(n)
      ? String.fromCharCode(parseInt(n.slice(3), 16))
      : /^[A-Za-z]\./.test(n)
        ? n[0]
        : undefined);

function toUnicode(s: string): Pick<Font, 'map' | 'sizes'> {
  const map: Font['map'] = new Map();
  const sizes: NonNullable<Font['sizes']> = [];
  const lex = new Lexer(s);
  const code = (b: unknown) => (b instanceof Bytes ? [...b.s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0) : 0);
  const text = (b: unknown) => (b instanceof Bytes ? new TextDecoder('utf-16be').decode(bytesOf(b.s)) : '');
  let args: unknown[] = [];
  for (let v = lex.next(); v !== END && map.size < 70_000; v = lex.next()) {
    if (!(v instanceof Word)) {
      args.push(v);
      continue;
    }
    if (v.w === 'endcodespacerange')
      for (let i = 0; i + 1 < args.length; i += 2)
        sizes.push({
          from: code(args[i]),
          to: code(args[i + 1]),
          n: args[i] instanceof Bytes ? (args[i] as Bytes).s.length : 1,
        });
    if (v.w === 'endbfchar') for (let i = 0; i + 1 < args.length; i += 2) map.set(code(args[i]), text(args[i + 1]));
    if (v.w === 'endbfrange')
      for (let i = 0; i + 2 < args.length; i += 3) {
        const [from, to, what] = [code(args[i]), Math.min(code(args[i + 1]), code(args[i]) + 65_535), args[i + 2]];
        for (let c = from; c <= to; c++) {
          if (Array.isArray(what)) map.set(c, text(what[c - from]));
          else {
            const t = text(what);
            map.set(c, t.slice(0, -1) + String.fromCharCode(t.charCodeAt(t.length - 1) + c - from));
          }
        }
      }
    args = [];
  }
  return { map, sizes };
}

function fontOf(f: File, d: Dict | undefined): Font {
  const wide = f.name(d?.get('Subtype')) === 'Type0';
  const uni = f.get(d?.get('ToUnicode'));
  const said = isStream(uni) ? toUnicode(f.data(uni).toString('latin1')) : { map: new Map<number, string>() };
  const widths = new Map<number, number>();
  let other = 500;
  if (wide) {
    const inner = f.dict(f.list(d?.get('DescendantFonts'))[0]);
    other = f.num(inner?.get('DW'), 1000);
    const w = f.list(inner?.get('W'));
    for (let i = 0; i < w.length;) {
      const from = f.num(w[i]);
      const l = f.get(w[i + 1]);
      if (Array.isArray(l)) {
        l.forEach((x, j) => widths.set(from + j, f.num(x)));
        i += 2;
      } else {
        for (let c = from; c <= Math.min(f.num(l), from + 65_535); c++) widths.set(c, f.num(w[i + 2]));
        i += 3;
      }
    }
    return { wide, sizes: said.sizes, map: said.map, width: (c) => widths.get(c) ?? other };
  }
  const first = f.num(d?.get('FirstChar'));
  f.list(d?.get('Widths')).forEach((x, i) => widths.set(first + i, f.num(x)));
  if (!said.map.size) {
    const enc = f.dict(d?.get('Encoding'));
    let at = 0;
    for (const x of f.list(enc?.get('Differences'))) {
      const v = f.get(x);
      if (typeof v === 'number') at = v;
      else if (v instanceof Name) {
        const g = glyph(v.n);
        if (g !== undefined) said.map.set(at, g);
        at++;
      }
    }
  }
  // Type 3 fonts have a scale of their own
  const scale = f.list(d?.get('FontMatrix'));
  const k = scale.length === 6 ? f.num(scale[0]) * 1000 : 1;
  return { wide, sizes: undefined, map: said.map, width: (c) => (widths.get(c) ?? other) * k };
}
type M = [number, number, number, number, number, number];
const times = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const ONE: M = [1, 0, 0, 1, 0, 0];

function pagesOf(f: File): Dict[] {
  const out: Dict[] = [];
  const seen = new Set<Dict>();
  const walk = (v: unknown, res: unknown, box: unknown, deep: number) => {
    const d = f.dict(v);
    if (!d || seen.has(d) || deep > DEEP || out.length >= 60) return;
    seen.add(d);
    const r = d.get('Resources') ?? res;
    const b = d.get('MediaBox') ?? box;
    if (d.has('Kids')) for (const k of f.list(d.get('Kids'))) walk(k, r, b, deep + 1);
    else out.push(new Map([...d, ['Resources', r], ['MediaBox', b]]));
  };
  walk(f.root?.get('Pages'), undefined, undefined, 0);
  if (!out.length)
    for (const o of f.objects.values()) if (o instanceof Map && f.name(o.get('Type')) === 'Page') walk(o, 0, 0, 0);
  return out;
}

function pageText(f: File, page: Dict, n: number, fonts: Map<Dict, Font>): PdfText[] {
  const out: PdfText[] = [];
  const box = f.list(page.get('MediaBox')).map((x) => f.num(x));
  const top = Math.max(box[1] ?? 0, box[3] ?? 792);
  const start = Math.min(box[0] ?? 0, box[2] ?? 612);
  let steps = 0;

  const draw = (code: string, resources: unknown, base: M, deep: number) => {
    const res = f.dict(resources);
    const fontOfName = f.dict(res?.get('Font'));
    const forms = f.dict(res?.get('XObject'));
    const lex = new Lexer(code);
    let ctm = base;
    let font: Font | undefined;
    let [size, tc, tw, tz, tl, rise] = [0, 0, 0, 1, 0, 0];
    let [tm, line]: [M, M] = [ONE, ONE];
    const saved: unknown[][] = [];
    let args: unknown[] = [];
    const num = (i: number) => (typeof args[i] === 'number' ? (args[i] as number) : 0);
    const move = (x: number, y: number) => {
      line = times([1, 0, 0, 1, x, y], line);
      tm = line;
    };
    const show = (parts: unknown[]) => {
      if (!font) return;
      const f_ = font;
      let text = '';
      const at = times([size * tz, 0, 0, size, 0, rise], times(tm, ctm));
      let went = 0;
      for (const p of parts) {
        if (typeof p === 'number') {
          went -= (p / 1000) * size * tz;
          // a gap as wide as a space is one
          if (p < -180 && text && !text.endsWith(' ')) text += ' ';
          continue;
        }
        if (!(p instanceof Bytes)) continue;
        const s = p.s;
        for (let i = 0; i < s.length;) {
          let by = f_.wide ? 2 : 1;
          let c = 0;
          if (f_.sizes?.length) {
            for (let k = 1, v = 0; k <= 4 && i + k <= s.length; k++) {
              v = v * 256 + s.charCodeAt(i + k - 1);
              if (f_.sizes.some((r) => r.n === k && v >= r.from && v <= r.to)) {
                by = k;
                break;
              }
            }
          }
          for (let k = 0; k < by; k++) c = c * 256 + (s.charCodeAt(i + k) || 0);
          i += by;
          const known = f_.map.get(c);
          text += known ?? (f_.wide ? '' : win.decode(Uint8Array.of(c)));
          went += ((f_.width(c) / 1000) * size + tc + (by === 1 && c === 32 ? tw : 0)) * tz;
        }
      }
      const to = times([1, 0, 0, 1, went, 0], times(tm, ctm));
      const from = times(tm, ctm);
      tm = times([1, 0, 0, 1, went, 0], tm);
      const high = Math.hypot(at[2], at[3]);
      const said = ligatures(text).replace(/[\0-\x1f\x7f]/g, ' ');
      // text on its side is decoration
      if (!said.trim() || Math.abs(at[1]) > Math.abs(at[0]) || high < 1) return;
      const lead = said.length - said.trimStart().length;
      const w = to[4] - from[4];
      const skip = lead ? (w * lead) / said.length : 0;
      out.push({
        page: n,
        x: from[4] + skip - start,
        y: top - from[5],
        w: Math.max(0, w - skip),
        size: high,
        text: said.trim(),
      });
    };
    for (let v = lex.next(); v !== END; v = lex.next()) {
      if (++steps > 1_500_000 || out.length > 40_000) return;
      if (!(v instanceof Word)) {
        if (args.length < 400) args.push(v);
        continue;
      }
      switch (v.w) {
        case 'q':
          if (saved.length < 500) saved.push([ctm, font, size, tc, tw, tz, tl, rise]);
          break;
        case 'Q': {
          const s = saved.pop();
          if (s)
            [ctm, font, size, tc, tw, tz, tl, rise] = s as [
              M,
              Font | undefined,
              number,
              number,
              number,
              number,
              number,
              number,
            ];
          break;
        }
        case 'cm':
          ctm = times([num(0), num(1), num(2), num(3), num(4), num(5)], ctm);
          break;
        case 'BT':
          tm = line = ONE;
          break;
        case 'Tf': {
          const d = args[0] instanceof Name ? f.dict(fontOfName?.get(args[0].n)) : undefined;
          size = num(1);
          if (d && !fonts.has(d)) fonts.set(d, fontOf(f, d));
          font = d ? fonts.get(d) : fontOf(f, undefined);
          break;
        }
        case 'Tc':
          tc = num(0);
          break;
        case 'Tw':
          tw = num(0);
          break;
        case 'Tz':
          tz = num(0) / 100 || 1;
          break;
        case 'TL':
          tl = num(0);
          break;
        case 'Ts':
          rise = num(0);
          break;
        case 'Td':
          move(num(0), num(1));
          break;
        case 'TD':
          tl = -num(1);
          move(num(0), num(1));
          break;
        case 'Tm':
          tm = line = [num(0), num(1), num(2), num(3), num(4), num(5)];
          break;
        case 'T*':
          move(0, -tl);
          break;
        case 'Tj':
          show(args);
          break;
        case 'TJ':
          show(Array.isArray(args[0]) ? args[0] : []);
          break;
        case "'":
          move(0, -tl);
          show(args);
          break;
        case '"':
          tw = num(0);
          tc = num(1);
          move(0, -tl);
          show([args[2]]);
          break;
        case 'Do': {
          const x = args[0] instanceof Name ? f.get(forms?.get(args[0].n)) : undefined;
          if (isStream(x) && f.name(x.dict.get('Subtype')) === 'Form' && deep < 8) {
            const m = f.list(x.dict.get('Matrix')).map((y) => f.num(y));
            draw(
              f.data(x).toString('latin1'),
              x.dict.get('Resources') ?? resources,
              times(m.length === 6 ? (m as M) : ONE, ctm),
              deep + 1,
            );
          }
          break;
        }
        case 'BI': {
          // a small picture in the middle of the page
          const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
          end.lastIndex = lex.at;
          lex.at = end.exec(code) ? end.lastIndex : code.length;
          break;
        }
      }
      args = [];
    }
  };
  const c = f.get(page.get('Contents'));
  const code = (Array.isArray(c) ? c : [c])
    .map((x) => f.get(x))
    .filter(isStream)
    .map((x) => f.data(x).toString('latin1'))
    .join('\n');
  draw(code, page.get('Resources'), ONE, 0);
  return out;
}

export function readPdf(bytes: Buffer): Pdf {
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw new PdfError('That isn’t a PDF.');
  const f = new File(bytes);
  if (f.locked)
    throw new PdfError(
      'That PDF is protected, so it can’t be read. Open it, print it to a new PDF without protection, and import that one.',
    );
  const pages = pagesOf(f);
  const fonts = new Map<Dict, Font>();
  return { ...fieldsOf(f, pages), text: pages.flatMap((p, i) => pageText(f, p, i, fonts)), pages: pages.length };
}
