/** Spells that bring creatures: what may come, how many, and its numbers, which follow those of whoever calls it. */
import { readMonsters } from './import/monsters.ts';
import type { Content, Monster, Power, Spell, SummonPick, Summons, Summoned } from './types.ts';
import { POWER_LISTS } from './types.ts';

/** What the caster lends to a creature. */
export type Lent = Summoned['with'];

const SIZE = 'tiny|small|medium|large|huge|gargantuan';
const TYPE = new RegExp(
  String.raw`^(?:${SIZE})\b.{0,60}\b(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)\b`,
  'i',
);

/** The lines of a stat block inside a spell's own text; none when there is no such thing. */
function blockLines(sp: Spell): string[] | undefined {
  for (const t of [sp.text, sp.higher]) {
    if (!t || !/armor class/i.test(t)) continue;
    const lines = t.split('\n').flatMap((raw) => {
      const l = raw.replace(/\*\*/g, '').trim();
      const cells = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/.exec(l);
      if (cells)
        return /^[-: ]+$/.test(cells[1]) ? [] : [/^scores$/i.test(cells[1]) ? cells[2] : `${cells[1]}: ${cells[2]}`];
      const head = new RegExp(String.raw`^([^.]{2,60})\.\s+((?:${SIZE})\b.*)$`, 'i').exec(l);
      return head && TYPE.test(head[2]) ? [head[1], head[2]] : l ? [l.replace(/^- /, '')] : [];
    });
    const at = lines.findIndex(
      (l, i) => i > 0 && TYPE.test(l) && lines.slice(i + 1, i + 5).some((x) => /^armor class\b.*\d/i.test(x)),
    );
    if (at > 0) return lines.slice(at - 1);
  }
  return undefined;
}

const title = (s: string) => s.replace(/(^|\s)[a-z]/g, (x) => x.toUpperCase());
const listOf = (s: string) =>
  s
    .split(/,|;|\band\b|\bor\b/i)
    .map((x) => title(x.trim()))
    .filter(Boolean);
const ONLY = /\(([^()]*?)\s+only(?:;[^()]*)?\)/gi;

/** The sorts a stat block tells apart: "Heated Body (Metal Only)". */
function kindsIn(lines: string[], sp: Spell): string[] {
  const found = [...new Set(lines.flatMap((l) => [...l.matchAll(ONLY)].flatMap((m) => listOf(m[1]))))];
  if (!found.length) return [];
  // one that has nothing of its own is only named where the caster chooses
  for (const m of sp.text.matchAll(
    /\bchoose\b[^.]*?((?:[A-Z][\w-]*(?: [A-Z][\w-]*)?, )+(?:(?:or|and) )?[A-Z][\w-]*(?: [A-Z][\w-]*)?)/g,
  )) {
    const l = listOf(m[1]);
    if (l.some((x) => found.includes(x))) for (const x of l) if (!found.includes(x)) found.push(x);
  }
  const text = sp.text.toLowerCase();
  const at = (k: string) => (text.includes(k.toLowerCase()) ? text.indexOf(k.toLowerCase()) : 1e9);
  return found.sort((a, b) => at(a) - at(b));
}

const GONE = '\u0000';
/** What is left of a line for one sort; nothing when the whole line is about another. */
function forKind(line: string, kind: string | undefined, kinds: string[]): string | undefined {
  if (!kinds.length) return line;
  const is = (s: string) => !!kind && listOf(s).includes(kind);
  // a trait or an action of one sort
  const name = /^([^.:]{2,80}?)\s*\(([^()]*?)\s+only(?:;\s*([^()]*))?\)([.:])/i.exec(line);
  if (name && !/^(speed|hit points|armor class|damage|resist|immun|condition|senses|languages)/i.test(line))
    return is(name[2])
      ? `${name[1]}${name[3] ? ` (${name[3]})` : ''}${name[4]}${line.slice(name[0].length)}`
      : undefined;
  if (/^(speed|damage \w+|resistances|immunities|condition immunities|senses)\b/i.test(line)) {
    const [, label, rest] = /^([^:]+:?\s*)(.*)$/.exec(line)!;
    const l = rest.split(/[,;](?![^()]*\))\s*/).flatMap((x) => {
      const m = [...x.matchAll(ONLY)][0];
      return !m ? [x] : is(m[1]) ? [x.replace(m[0], '').trim()] : [];
    });
    return l.length ? `${label}${l.join(', ')}` : undefined;
  }
  const any = kinds.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return line
    .replace(/(\d+|\w+ damage) \(([^()]*?) only\)/gi, (_, x, k) => (is(k) ? x : GONE))
    .replace(new RegExp(String.raw`(\w+) \((${any})\)`, 'gi'), (_, x, k) => (is(k) ? x : GONE))
    .replace(new RegExp(`${GONE}(?:,\\s*or\\s+|,\\s*|\\s+or\\s+)`, 'g'), '')
    .replace(new RegExp(`(?:,\\s*or\\s+|,\\s*|\\s+or\\s+)${GONE}`, 'g'), '')
    .replaceAll(GONE, '');
}

const plus = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
/** Puts the numbers in: "13 + the level of the spell", "your spell attack modifier to hit". */
export function filled(text: string, level: number, by: Lent): string {
  const half = Math.floor(level / 2);
  return (
    text
      .replace(/[’]/g, "'")
      .replace(
        /a number of ((?:\w+ )?attack)s equal to half (?:this|the) spell's level(?:,? \(?round(?:ed)? down\)?)?/gi,
        (_, a) => (half === 1 ? `one ${a}` : `${half} ${a}s`),
      )
      .replace(
        /\s*\+\s*(\d+)d(\d+) for each (?:spell )?(?:slot )?level above (\d+)(?:st|nd|rd|th)?/gi,
        (_, n, d, from) => (level > Number(from) ? ` + ${Number(n) * (level - Number(from))}d${d}` : ''),
      )
      .replace(/(\d+) for each (?:spell )?(?:slot )?level above (\d+)(?:st|nd|rd|th)?/gi, (_, n, from) =>
        String(Number(n) * Math.max(0, level - Number(from))),
      )
      // "Fly 60 ft. (requires level 4+ spell)"
      .replace(/,?\s*[^,|:]*\(requires level (\d+)\+ spell\)/gi, (all, n) =>
        level >= Number(n) ? all.replace(/\s*\(requires[^)]*\)/i, '') : '',
      )
      .replace(/(\d+) (?:per|for each) spell level/gi, (_, n) => String(Number(n) * level))
      .replace(/(?:the |this )?(?:spell's level|level of the spell)/gi, String(level))
      .replace(/your spell attack modifier to hit/gi, `${plus(by.attack)} to hit`)
      .replace(/bonus equals your spell attack modifier/gi, plus(by.attack))
      .replace(/(?:\b(?:a|an) )?\b(\w+) saving throw against your spell save dc/gi, `a DC ${by.dc} $1 saving throw`)
      .replace(/(?:dc equals )?your spell save dc/gi, `DC ${by.dc}`)
      .replace(/\+ your spellcasting ability modifier/gi, by.mod < 0 ? `- ${-by.mod}` : `+ ${by.mod}`)
      .replace(/equals your (?:proficiency )?bonus/gi, plus(by.prof))
      // 1d8 + 4 + 5: what is added to the dice becomes one number, and dice of one size one roll
      .replace(/(\d+)d(\d+) \+ (\d+)d\2\b/g, (_, a, d, b) => `${Number(a) + Number(b)}d${d}`)
      .replace(/(\d+d\d+)((?:\s*(?:\+|-|plus)\s*\d+(?![\dd]))+)/gi, (_, dice, more: string) => {
        const n = [...more.matchAll(/(\+|-|plus)\s*(\d+)/gi)].reduce(
          (a, m) => a + (m[1] === '-' ? -1 : 1) * Number(m[2]),
          0,
        );
        return n ? `${dice} ${n < 0 ? '-' : '+'} ${Math.abs(n)}` : dice;
      })
      .replace(/(\d) of (\w+ damage)/g, '$1 $2')
      .replace(/'/g, '’')
  );
}
const sum = (line: string) =>
  line.replace(
    /^((?:armor class|hit points)\b\D*)(\d+(?:\s*\+\s*\d+)*)/i,
    (_, a, n: string) => a + n.split('+').reduce((x, y) => x + Number(y), 0),
  );

interface Spirit {
  name: string;
  kinds: string[];
  lines: string[];
}
const read = new WeakMap<Spell, Spirit | null>();
/** The creature written into the spell itself. */
export function spiritOf(sp: Spell): Spirit | undefined {
  let hit = read.get(sp);
  if (hit === undefined) {
    const lines = blockLines(sp);
    hit = lines ? { name: lines[0].replace(/[.:]$/, ''), kinds: kindsIn(lines, sp), lines } : null;
    read.set(sp, hit);
  }
  return hit ?? undefined;
}

/** What a spell summons; nothing for any other spell. */
export function summonsOf(sp: Spell | undefined): Summons | undefined {
  if (!sp) return undefined;
  if (sp.summons) return sp.summons;
  if (!spiritOf(sp)) return undefined;
  return sp.concentration ? {} : { stays: true, one: true };
}

/** How many come, and up to which challenge rating, with this slot. */
export function reach(p: SummonPick, sp: Spell, slot: number, mod = 1): { n: number; cr?: number } {
  const above = Math.max(0, slot - sp.level);
  const at = Object.keys(p.at ?? {})
    .map(Number)
    .filter((k) => k <= slot)
    .sort((a, b) => b - a)[0];
  return {
    n: Math.min(
      50,
      p.share ? Math.max(1, Math.floor(mod / p.share)) : at === undefined ? p.n + above * (p.up?.n ?? 0) : p.at![at],
    ),
    ...(p.cr === undefined ? {} : { cr: p.cr + above * (p.up?.cr ?? 0) }),
  };
}
/** The choices there are with this slot, with their places in the list. */
export const picksAt = (s: Summons, slot: number) =>
  (s.from ?? []).map((p, i) => ({ p, i })).filter(({ p }) => slot >= (p.slot ?? 0) && slot <= (p.until ?? 99));

/** The creatures of the library that fit one of the choices. */
export function eligible(p: SummonPick, sp: Spell, slot: number, monsters: Iterable<Monster>): Monster[] {
  const { cr } = reach(p, sp, slot);
  if (p.block) return [p.block];
  return [...monsters]
    .filter((m) =>
      p.of
        ? p.of.includes(m.id)
        : (!p.types || p.types.some((t) => m.type.toLowerCase().startsWith(t))) && (cr === undefined || m.cr <= cr),
    )
    .sort((a, b) => b.cr - a.cr || a.name.localeCompare(b.name));
}

const withNumbers = (m: Monster, level: number, by: Lent): Monster => {
  const out: Monster = { ...m };
  for (const k of POWER_LISTS)
    if (m[k]) out[k] = m[k]!.map((p: Power) => ({ name: p.name, text: filled(p.text, level, by) }));
  return out;
};

/** The creature with all its numbers, or nothing when it still has to be chosen. */
export function bodyOf(sp: Spell, x: Pick<Summoned, 'slot' | 'kind' | 'from' | 'monster' | 'with'>, content: Content) {
  const s = summonsOf(sp);
  const own = !s?.from && spiritOf(sp);
  if (own) {
    const lines = own.lines.flatMap((l) => forKind(l, x.kind ?? own.kinds[0], own.kinds) ?? []);
    // "Large Celestial, Fey, or Fiend (Your Choice), Neutral"
    lines[1] = lines[1].replace(/\b\w+(?:, \w+)*,? or \w+ \(your choice\)/i, x.kind ?? own.kinds[0] ?? 'Creature');
    const m = readMonsters(lines.map((l) => sum(filled(l, x.slot, x.with))).join('\n'))[0]?.entry;
    return (
      m && {
        ...m,
        id: sp.id,
        name: x.kind ? `${own.name} (${x.kind})` : own.name,
        cr: 0,
        xp: 0,
        prof: x.with.prof,
        hpDice: undefined,
      }
    );
  }
  const p = s?.from?.[x.from ?? 0];
  const m = p?.block ?? (x.monster ? content.monsters[x.monster] : undefined);
  if (!m) return undefined;
  return {
    ...withNumbers(m, x.slot, x.with),
    ...(p?.hp === 'caster' ? { hp: x.with.hp, hpDice: undefined } : {}),
    ...(s?.speed ? { speed: s.speed } : {}),
    ...(s?.meek ? { traits: [...(m.traits ?? []), { name: 'Summoned', text: s.meek }] } : {}),
  };
}

/** What a spell brought, as it is noted on the caster’s sheet. */
export function called(
  sp: Spell,
  o: { id: string; slot: number; kind?: string; from?: number; monster?: { id: string; name: string } },
  by: Lent,
): Summoned {
  const s = summonsOf(sp) ?? {};
  const own = !s.from && spiritOf(sp);
  const p = s.from?.[o.from ?? 0];
  const kind = own ? (o.kind ?? own.kinds[0]) : undefined;
  return {
    id: o.id,
    spell: sp.id,
    name: own ? (kind ? `${own.name} (${kind})` : own.name) : (p?.block?.name ?? o.monster?.name ?? sp.name),
    slot: o.slot,
    n: p ? reach(p, sp, o.slot, by.mod).n : 1,
    ...(kind ? { kind } : {}),
    ...(p && (p.block || o.monster || o.from !== undefined) ? { from: o.from ?? 0 } : {}),
    ...(p && !p.block && o.monster ? { monster: o.monster.id } : {}),
    with: by,
    ...(sp.concentration ? { held: true as const } : {}),
    ...(s.stays ? { stays: true as const } : {}),
    ...(s.own ? { own: true as const } : {}),
    ...(s.wild ? { wild: true as const } : {}),
    ...(s.dm ? { dm: true as const } : {}),
  };
}
