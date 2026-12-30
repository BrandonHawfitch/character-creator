/** The text of a Word file, line by line, with table cells apart. Nothing else in the file is looked at. */
import zlib from 'node:zlib';

const MOST = 20_000_000;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const entities = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name] ?? all;
    const n = parseInt(hex ?? dec, hex ? 16 : 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });

/** One file out of a zip. */
function unzip(b: Buffer, name: string): Buffer | undefined {
  // the list of what is inside is at the end
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 66_000 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || b.readUInt32LE(end) !== 0x06054b50) return undefined;
  let at = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0 && at + 46 <= b.length && b.readUInt32LE(at) === 0x02014b50; n--) {
    const [how, size] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20)];
    const [long, extra, comment] = [b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32)];
    const from = b.readUInt32LE(at + 42);
    if (b.toString('utf8', at + 46, at + 46 + long) === name && from + 30 <= b.length) {
      const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
      const raw = b.subarray(start, start + size);
      return how === 0 ? raw : how === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MOST }) : undefined;
    }
    at += 46 + long + extra + comment;
  }
  return undefined;
}

export function readDocx(b: Buffer): string[] | undefined {
  let xml: string | undefined;
  try {
    xml = unzip(b, 'word/document.xml')?.toString('utf8');
  } catch {
    return undefined;
  }
  if (!xml) return undefined;
  let deep = 0;
  let out = '';
  // paragraphs end a line, except in a table, where the row does
  for (const m of xml.matchAll(/<(\/?)w:(tr|tc|p|tab|br|t|delText)(?:\s[^>]*?)?(\/?)>([^<]*)/g)) {
    const [, close, tag, empty, text] = m;
    if (tag === 't' && !close) out += entities(text);
    else if (tag === 'tab' && !close) out += '\t';
    else if (tag === 'br') out += deep ? ' ' : '\n';
    else if (tag === 'tr') {
      deep += close ? -1 : 1;
      if (close) out += '\n';
    } else if (tag === 'tc' && close) out = `${out.trimEnd()} | `;
    else if (tag === 'p' && (close || empty)) out += deep ? ' ' : '\n';
  }
  return out.split('\n').map((l) => l.replace(/(\s*\|\s*)+$/, '').trim());
}
