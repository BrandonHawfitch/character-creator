/** Spells once they are picked: how many count, and which don't fit the rules (any more). Nothing is ever taken away. */
import { picksFor } from './engine.ts';
import { learnable, spellTitle } from './spells.ts';
import type { Caster, Character, Content, Sheet, Spell } from './types.ts';

const NONE = { known: [], prepared: [] };
const andList = (a: string[]) => (a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const orList = (a: string[]) => andList(a).replace(/ and ([^,]+)$/, ' or $1');

/** Whether a feature gives this anyway, so that picking it with the class doesn't use one up. */
export const isFree = (id: string, k: Caster, sheet: Sheet, content: Content) =>
  sheet.granted.some((g) => g.spell === id && (g.classId === k.classId || content.spells[id]?.level === 0));
/** From one of the schools this class has to learn from. */
export const inSchool = (s: Spell, k: Pick<Caster, 'limit'>) =>
  !s.level || !k.limit || k.limit.schools.some((x) => x.toLowerCase() === s.school.toLowerCase());
export const schoolsOf = (k: Pick<Caster, 'limit'>) => orList(k.limit?.schools.map((s) => s.toLowerCase()) ?? []);
export const allowKey = (where: string, spell: string) => `${where}/${spell}`;
export const isAllowed = (c: Character, where: string, spell: string) => !!c.allowed?.includes(allowKey(where, spell));
/** The DM lets them have it, or no longer. */
export function allow(c: Character, where: string, spell: string, on = true): Character {
  const key = allowKey(where, spell);
  const allowed = [...(c.allowed ?? []).filter((x) => x !== key), ...(on ? [key] : [])];
  return { ...c, allowed: allowed.length ? allowed : undefined };
}

export interface Tally {
  cantrips: number;
  /** known or prepared */ spells: number;
  /** in the spellbook */ book: number;
  /** learned from outside the class's schools */ others: string[];
}
export function tally(c: Character, k: Caster, sheet: Sheet, content: Content): Tally {
  const s = c.spells[k.id] ?? NONE;
  const level = (id: string) => content.spells[id]?.level ?? 1;
  const counts = (id: string) => !isFree(id, k, sheet, content);
  const leveled = (ids: string[]) => ids.filter((x) => level(x) > 0);
  const have = k.mode === 'known' ? s.known : s.prepared;
  return {
    cantrips: s.known.filter((x) => level(x) === 0 && counts(x)).length,
    spells: leveled(have).filter(counts).length,
    book: leveled(s.known).length,
    others: leveled(k.mode === 'prepared' ? s.prepared : s.known).filter(
      (x) => content.spells[x] && counts(x) && !inSchool(content.spells[x], k) && !isAllowed(c, k.id, x),
    ),
  };
}

/** Why the rules don't let this class pick a spell; '' when they do. */
export function barred(s: Spell, k: Caster): string {
  if (learnable(s, k) === undefined) return `not on the ${k.list} spell list`;
  if (s.level > k.maxSpellLevel) return `level ${s.level}, and you can cast up to level ${k.maxSpellLevel}`;
  if (!s.level && !k.cantrips) return 'you learn no cantrips';
  return '';
}

export interface Misfit {
  step: 'spells' | 'class' | 'species' | 'background';
  /** the class, or the key of the choice */ where: string;
  /** who asks: "Rogue" or "Magical Secrets (Bard 10)" */ name: string;
  /** the spells to look at again */ spells: string[];
  text: string;
}
/** Picks that don't fit: from another list or school, of too high a level, no longer in the library, or too many. */
export function misfits(c: Character, sheet: Sheet, content: Content): Misfit[] {
  const out: Misfit[] = [];
  const name = (id: string) => content.spells[id]?.name ?? spellTitle(id);
  for (const k of sheet.casters) {
    const mine = c.spells[k.id];
    if (!mine) continue;
    const say = (spells: string[], text: string) =>
      out.push({ step: 'spells', where: k.id, name: k.name, spells, text });
    const n = tally(c, k, sheet, content);
    const why = new Map<string, string[]>();
    for (const id of new Set([...mine.known, ...mine.prepared])) {
      if (isAllowed(c, k.id, id) || isFree(id, k, sheet, content)) continue;
      const s = content.spells[id];
      const w = s ? barred(s, k) : 'no longer in the library';
      if (w) why.set(w, [...(why.get(w) ?? []), id]);
    }
    for (const [w, ids] of why) say(ids, `${andList(ids.map(name))}: ${w}.`);
    if (k.limit && n.others.length > k.limit.free) {
      const free = k.limit.free;
      say(
        n.others,
        `${n.others.length} spells are from other schools than ${schoolsOf(k)}, and ${free === 0 ? 'none' : `only ${free}`} may be: ${andList(n.others.map(name))}. Swap ${n.others.length - free} of them.`,
      );
    }
    const over = (now: number, max: number, one: string, many: string) => {
      if (now > max) say([], `You have ${now} ${now === 1 ? one : many}, and may have ${max}. Drop ${now - max}.`);
    };
    over(n.cantrips, k.cantrips, 'cantrip', 'cantrips');
    const how = k.mode === 'known' ? 'known' : 'prepared';
    over(n.spells, k.count, `spell ${how}`, `spells ${how}`);
  }
  for (const s of sheet.allSlots) {
    if (s.choice.kind !== 'spell' || s.choice.given || !s.chosen.length) continue;
    const may = new Set(picksFor(s, c, content, sheet).map((p) => p.id));
    const bad = s.chosen.filter((x) => !may.has(x) && !isAllowed(c, s.key, x));
    if (bad.length)
      out.push({
        step: s.group,
        where: s.key,
        name: `${s.choice.label} (${s.source})`,
        spells: bad,
        text: `${andList(bad.map(name))} can’t be picked here.`,
      });
  }
  return out;
}
