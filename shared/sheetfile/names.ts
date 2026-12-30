/** Finds the library's entry for a name as somebody else wrote it. */
import type { Content, Item } from '../types.ts';
import { slug } from '../util.ts';

const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'in', 'to']);
const one = (w: string) =>
  w.length > 3 && !/(ss|us|is)$/.test(w)
    ? w
        .replace(/(?<=[^aeiou])ves$/, 'f')
        .replace(/ies$/, 'y')
        .replace(/s$/, '')
    : w;
/** The words that count, in the singular: "Potions of Healing" → ["potion", "healing"] */
export const wordsOf = (s: string) =>
  slug(s)
    .split('-')
    .filter((w) => w && !SMALL.has(w))
    .map(one);
export const norm = (s: string) => wordsOf(s).join(' ');

/** Everything a text names on its own: whole lines, and the parts between commas, colons and brackets. */
export class Says {
  parts = new Set<string>();
  all: string;
  constructor(texts: (string | undefined)[]) {
    const list = texts.filter((t): t is string => !!t);
    this.all = ` ${list.map((t) => t.split(/\n/).map(norm).join(' | ')).join(' | ')} `;
    for (const t of list)
      for (const line of t.split('\n'))
        for (const cut of [/[,;:•|()[\].*=/]|\s[-–—]+\s/, /[;:•|()[\].*=]/, /[•|()[\]*]/])
          for (const p of line.split(cut)) {
            const n = norm(p);
            if (n && n.length < 80) this.parts.add(n);
          }
  }
  /** The name stands alone somewhere, and isn't only words inside a longer one. */
  alone(name: string, label = ''): boolean {
    const n = norm(name);
    return !!n && (this.parts.has(n) || (!!label && this.parts.has(`${norm(label)} ${n}`)));
  }
  /** Names of one common word, such as Defense, only count when they stand alone. */
  has(name: string, label = ''): boolean {
    const n = norm(name);
    if (!n) return false;
    if (this.alone(name, label)) return true;
    return n.includes(' ') && this.all.includes(` ${n} `);
  }
}

/** Of several names whose words are all in the text, the one with most of them. */
function best<T>(text: string, list: T[], names: (x: T) => string[]): T | undefined {
  const have = new Set(wordsOf(text));
  let top: T | undefined;
  let most = 0;
  for (const x of list)
    for (const n of names(x)) {
      const w = [...new Set(wordsOf(n))];
      if (w.length && w.every((y) => have.has(y)) && w.length * 100 - n.length > most) {
        most = w.length * 100 - n.length;
        top = x;
      }
    }
  return top;
}

export function findSpecies(text: string, content: Content): { species?: string; subspecies?: string } {
  const subs = Object.values(content.subspecies);
  const all = Object.values(content.species);
  const sp = best(text, all, (s) => [s.name]);
  const sub = best(text, sp ? subs.filter((x) => x.speciesId === sp.id) : subs, (x) => {
    const over = content.species[x.speciesId]?.name ?? '';
    // "Lightfoot", "Hill Dwarf (dwarf)", "Drow" for "Dark Elf (Drow)"
    const short = wordsOf(x.name).filter((w) => !wordsOf(over).includes(w));
    const inner = /\(([^)]+)\)/.exec(x.name)?.[1];
    return [
      x.name,
      short.join(' '),
      x.name.replace(/\([^)]*\)/, ''),
      ...(inner && !/^[A-Z]{2,}\d*$/.test(inner) ? [inner] : []),
    ];
  });
  // an elf by name only: "Elf" alone must not pick a kind of elf
  const kind = sub && wordsOf(sub.name).some((w) => !wordsOf(content.species[sub.speciesId]?.name ?? '').includes(w));
  if (sub && (kind || !sp)) return { species: sub.speciesId, subspecies: sub.id };
  // "Kenku" is the usual kind of kenku, where the library wants to know which
  const usual =
    sp && !sp.subspeciesOptional && subs.find((x) => x.speciesId === sp.id && norm(x.name) === norm(sp.name));
  return { species: sp?.id, subspecies: usual ? usual.id : undefined };
}

export function findBackground(text: string, content: Content): string | undefined {
  const n = norm(text.replace(/\([^)]*\)/g, ''));
  const all = Object.values(content.backgrounds).filter((b) => b.id !== 'custom');
  return (
    all.find((b) => norm(b.name) === n)?.id ??
    best(text, all, (b) => [b.name, b.name.replace(/\([^)]*\)/, '')])?.id ??
    all.find((b) => norm(b.name).startsWith(`${n} `))?.id
  );
}

/** "Oath of Devotion" → "devotion", "School of Evocation" → "evocation" */
const FORMS =
  /^(school of|college of(?: the)?|circle of(?: the)?|way of(?: the)?|warrior of(?: the)?|oath of(?: the)?|path of(?: the)?|order of(?: the)?|the)\s+|\s+(domain|patron|bloodline|sorcery|soul|conclave|magic)$/gi;
export const core = (name: string) => norm(name.replace(/\([^)]*\)/g, '').replace(FORMS, '')) || norm(name);
/** Which of these subclasses a sheet means: by its own field or class line first, then by its features. */
export function findSubclass<T extends { name: string }>(where: string, says: Says, list: T[]): T | undefined {
  const full = ` ${norm(where)} `;
  const named = (test: (x: T) => boolean) =>
    list.filter(test).sort((a, b) => norm(b.name).length - norm(a.name).length)[0];
  return (
    named((x) => full.includes(` ${norm(x.name)} `)) ??
    named((x) => full.includes(` ${core(x.name)} `)) ??
    named((x) => says.has(x.name)) ??
    named((x) => says.parts.has(core(x.name)) || says.parts.has(`${core(x.name)} domain`))
  );
}

/** Levels by class, in the order they are written: "Fighter 3 / Rogue 2", "Level 5 Paladin", "Champion Fighter 5". */
export function findClasses(
  text: string,
  content: Content,
): { found: { id: string; level?: number; text: string }[]; unknown: string[] } {
  const found: { id: string; level?: number; text: string }[] = [];
  const unknown: string[] = [];
  const classes = Object.values(content.classes);
  const subs = Object.values(content.subclasses);
  for (const raw of text.split(/[/,;&+\n|](?![^(]*\))|\band\b(?![^(]*\))/i)) {
    const part = raw.trim();
    if (!/[a-z]{3}/i.test(part)) continue;
    const words = ` ${norm(part.replace(/\d+/g, ' $& '))} `;
    const k =
      classes.filter((x) => words.includes(` ${norm(x.name)} `)).sort((a, b) => b.name.length - a.name.length)[0]?.id ??
      subs.filter((x) => norm(x.name).length > 4 && words.includes(` ${norm(x.name)} `))[0]?.classId;
    const n = /\d+/.exec(part.replace(/\([^)]*\)/g, ' ')) ?? /\d+/.exec(part);
    const level = n ? Math.min(20, Math.max(1, Number(n[0]))) : undefined;
    if (!k) {
      if (words.trim() !== 'level') unknown.push(part);
      continue;
    }
    const same = found.find((x) => x.id === k);
    if (same) same.level ??= level;
    else found.push({ id: k, level, text: part });
  }
  return { found, unknown };
}

const NUMBER: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  ten: 10,
  twenty: 20,
};
export interface Thing {
  name: string;
  qty: number;
  bonus?: number;
  attuned?: boolean;
  equipped?: boolean;
}
/** "2x Potion of Healing (attuned)", "Arrows (20)", "+1 longsword" */
export function readThing(raw: string): Thing | undefined {
  let s = raw.replace(/^[\s\-–—*•□☐☑✓]+|[\s.,;]+$/g, '').replace(/\s+/g, ' ');
  let qty = 1;
  const attuned = /\battuned\b|\(a\)/i.test(s) || undefined;
  const equipped = /\b(equipped|worn|wielded)\b/i.test(s) || undefined;
  s = s.replace(/[([](?:[^()[\]]*\b(?:attuned|equipped|worn|wielded)\b[^()[\]]*)[)\]]/gi, '').trim();
  const take = (re: RegExp) => {
    const m = re.exec(s);
    if (!m) return false;
    const w = m[1].toLowerCase();
    qty = NUMBER[w] ?? Number(w);
    s = s.replace(re, '').trim();
    return true;
  };
  const plus = /(?:^|[\s,(])\+([1-3])\)?(?=$|[\s,)])/.exec(s);
  if (plus) s = s.replace(plus[0], ' ').replace(/\s+/g, ' ').trim();
  void (
    take(/^(\d{1,4}) ?[x×]?\s+(?=[a-z])/i) ||
    take(/\s*[([]?[x×] ?(\d{1,4})[)\]]?$/i) ||
    take(/\s*[([](\d{1,4})[)\]]$/) ||
    take(/[\s:]+(\d{1,4})$/) ||
    take(/^(an?|one|two|three|four|five|six|ten|twenty)\s+(?=[a-z])/i)
  );
  s = s.replace(/^(?:an?|the|some|x)\s+/i, '').trim();
  if (!/[a-z]{2}/i.test(s)) return undefined;
  return { name: s, qty: qty || 1, bonus: plus ? Number(plus[1]) : undefined, attuned, equipped };
}

/** The library's item for a name, and for magic weapons and armor what kind of one it is. */
export function itemMatcher(content: Content) {
  const all = Object.values(content.items);
  const by = new Map<string, Item>();
  const put = (k: string, i: Item) => {
    if (k && !by.has(k)) by.set(k, i);
  };
  const strip = (s: string) =>
    norm(s)
      .split(' ')
      .filter((w) => w !== 'armor' && w !== 'armour' && w !== 'set')
      .sort()
      .join(' ');
  const plain = all.filter((i) => i.kind !== 'magic');
  for (const i of [...plain, ...all]) put(norm(i.name), i);
  for (const i of [...plain, ...all]) put([...wordsOf(i.name)].sort().join(' '), i);
  for (const i of plain) if (i.kind === 'armor' || /crossbow/i.test(i.name)) put(strip(i.name), i);
  for (const [k, id] of [
    ['bolt', 'crossbow-bolt'],
    ['clothe', 'clothes-common'],
    ['ration', 'rations'],
    ['component pouch', 'component-pouch'],
  ])
    if (content.items[id]) put(k, content.items[id]);
  const bases = plain.filter((i) => i.kind === 'weapon' || i.kind === 'armor' || i.kind === 'shield');
  const magic = all.filter((i) => i.kind === 'magic');
  /** exact: the whole name, and nothing left over */
  return (name: string, exact = false): { item: Item; base?: Item } | undefined => {
    for (const s of [name, name.replace(/\([^)]*\)/g, ' ')]) {
      const hit = by.get(norm(s)) ?? by.get([...wordsOf(s)].sort().join(' ')) ?? by.get(strip(s));
      if (hit) return { item: hit };
    }
    if (exact) return undefined;
    // "Flame Tongue Longsword": the magic, and what it is on
    const have = wordsOf(name);
    const inside = (i: Item) => {
      const w = wordsOf(i.name.replace(/\([^)]*\)/g, ''));
      return w.length > 0 && w.every((x) => have.includes(x)) ? w.length : 0;
    };
    const top = (l: Item[]) => l.map((i) => ({ i, n: inside(i) })).sort((a, b) => b.n - a.n)[0];
    const m = top(magic);
    const b = top(bases);
    if (m?.n && m.n + (b?.n ?? 0) >= have.length && m.n > (have.length > 2 ? 1 : 0))
      return { item: m.i, base: b?.n && m.i.base?.includes(b.i.id) ? b.i : undefined };
    return undefined;
  };
}
