/**
 * Resting: what came back and what ended, and what a rest lets a character change. Which choices those are is read from
 * the features themselves ("Whenever you finish a long rest, you can replace …"), so imported ones work as well.
 */
import type { ActiveFeature, Character, Feature, Play, Sheet, Slot } from './types.ts';

export type RestKind = 'short' | 'long';

const REST =
  /\b(?:when(?:ever)?|each time|every time|at the end of|after|during)\s+(?:you\s+)?(?:(?:finish|complete|take|end)(?:ing)?\s+)?(?:a|your|each|any)\s+(short or long|long or short|short|long)\s+rest\b/i;
const MAY = /\b(?:change|replace|choose|swap|switch|pick|concoct|put a different)\b/i;
// "you can’t choose another until …" is a limit, and what is regained comes back by itself
const NOT = /\bcan[’']?t\b|\bcannot\b|\buntil you finish\b|\bregain|\bnew roll\b|slots? to recover/i;
/** What a text says you may change after a rest, sentence by sentence. A short rest will do where both are named. */
export const restSays = (text = ''): { at: RestKind; text: string }[] =>
  text
    .replace(/\*\*/g, '')
    .split(/(?<=[.!?:])\s+|\n+/)
    .flatMap((x) => {
      const m = REST.exec(x);
      return m && MAY.test(x) && !NOT.test(x) ? [{ at: /short/i.test(m[1]) ? 'short' : 'long', text: x.trim() }] : [];
    });

const KINDS = ['option', 'skill', 'expertise', 'tool', 'language', 'spell', 'mastery'];
/** The rest after which the answers to a feature's questions may change. */
export function restOf(f: Pick<Feature, 'text'>, choice: Slot['choice']): RestKind | undefined {
  if (choice.rest) return choice.rest;
  if (choice.given || !KINDS.includes(choice.kind)) return undefined;
  const all = restSays(f.text);
  return all.some((x) => x.at === 'short') ? 'short' : all.length ? 'long' : undefined;
}

export interface Recovery {
  name: string;
  /** the resource it spends */
  uses: string;
  /** levels of slots in all, and the highest one */
  levels: number;
  max: number;
}
export interface RestChanges {
  /** casters whose prepared spells may change: any of them, or only one */
  prepare: { caster: string; name: string; many: 'any' | 'one'; cantrip?: true }[];
  slots: Slot[];
  recover: Recovery[];
  /** whether there are things to make */
  makes: string[];
  /** what only the text knows */
  says: { name: string; text: string }[];
}

const SPELLS = /\bprepared\b|\bspells? on your list\b|\bprepared spells\b/i;
const CANTRIP = /\b(?:one of your|that) cantrips?\b/i;
export function restChanges(c: Character, s: Sheet, kind: RestKind): RestChanges {
  const now = (at?: RestKind) => at === 'short' || (at === 'long' && kind === 'long');
  const slots = s.allSlots.filter((x) => now(x.rest) && !x.choice.given);
  const out: RestChanges = { prepare: [], slots, recover: [], makes: [], says: [] };
  const from = (f: ActiveFeature, id?: string) => !!id && (f.key === id || f.key.startsWith(`${id}/`));
  const classOf = (f: ActiveFeature) =>
    s.classes.find((k) => from(f, k.id) || from(f, c.build.choices[`${k.id}/subclass`]?.[0]));
  const asked = new Set(slots.flatMap((x) => (x.feature ? [x.feature] : [])));

  for (const k of s.casters) {
    const said = s.features
      .filter((f) => from(f, k.classId))
      .flatMap((f) => restSays(f.feature.text))
      .filter((x) => x.at === kind);
    const spells = said.filter((x) => SPELLS.test(x.text));
    const cantrip = said.some((x) => CANTRIP.test(x.text));
    // a list of prepared spells is made anew after a long rest, whether or not the text got imported
    if (!spells.length && !cantrip && (kind === 'short' || k.mode === 'known')) continue;
    const one = spells.length > 0 && spells.every((x) => /\bone\b/i.test(x.text));
    out.prepare.push({ caster: k.id, name: k.name, many: one ? 'one' : 'any', ...(cantrip ? { cantrip: true } : {}) });
  }
  for (const f of s.features) {
    const { id, name, text } = f.feature;
    if (kind === 'short' && /slots? to recover/i.test(text)) {
      const r = f.feature.resources?.[0];
      const left = r && (s.resources.find((x) => x.id === r.id)?.max ?? 0) - (c.play.resourcesUsed[r.id] ?? 0);
      const level = classOf(f)?.level;
      if (r && left && level) out.recover.push({ name, uses: r.id, levels: Math.ceil(level / 2), max: 5 });
    }
    if (asked.has(id) || f.feature.makes) continue;
    for (const x of restSays(text))
      if (now(x.at) && !SPELLS.test(x.text) && !CANTRIP.test(x.text) && !out.says.some((y) => y.text === x.text))
        out.says.push({ name, text: x.text });
  }
  if (kind === 'long') out.makes = [...new Set(s.makes.map((m) => (m.making.infusion ? 'Infusions' : m.making.name)))];
  return out;
}
export const nothingToChange = (x: RestChanges) => Object.values(x).every((l) => !l.length);

/** Which slots a recovery can bring back, and how many levels of them are chosen. */
export const recoverable = (c: Character, s: Sheet, r: Recovery): { level: number; spent: number }[] =>
  s.slots.flatMap((max, i) => {
    const spent = Math.min(max, c.play.slotsUsed[i + 1] ?? 0);
    return spent && i + 1 <= Math.min(r.max, r.levels) ? [{ level: i + 1, spent }] : [];
  });
export const levelsOf = (picks: Record<number, number>) =>
  Object.entries(picks).reduce((n, [l, k]) => n + Number(l) * k, 0);
/** Brings back the chosen slots and spends the use. */
export function recover(c: Character, s: Sheet, r: Recovery, picks: Record<number, number>): Character {
  const n = levelsOf(picks);
  if (!n || n > r.levels) return c;
  const slotsUsed = { ...c.play.slotsUsed };
  const back = [...(c.play.rest?.back ?? [])];
  for (const { level, spent } of recoverable(c, s, r)) {
    const left = spent - Math.min(spent, picks[level] ?? 0);
    const max = s.slots[level - 1];
    if (left !== spent) back.push({ name: `Level ${level} spell slots`, from: max - spent, to: max - left });
    if (left) slotsUsed[level] = left;
    else delete slotsUsed[level];
  }
  return {
    ...c,
    play: {
      ...c.play,
      slotsUsed,
      ...(c.play.rest ? { rest: { ...c.play.rest, back } } : {}),
      resourcesUsed: { ...c.play.resourcesUsed, [r.uses]: (c.play.resourcesUsed[r.uses] ?? 0) + 1 },
    },
  };
}

/** What is different after a rest, for whoever took it. `hp`: what it was before any Hit Dice were rolled. */
export function restReport(
  kind: RestKind,
  before: Character,
  after: Character,
  s: Sheet,
  hp: { from: number; to: number },
): NonNullable<Play['rest']> {
  const [a, b] = [before.play, after.play];
  const back: { name: string; from: number; to: number }[] = [];
  const add = (name: string, from: number, to: number) => {
    if (from !== to) back.push({ name: name.slice(0, 200), from, to });
  };
  add('Hit points', hp.from, hp.to);
  s.slots.forEach((max, i) => {
    const left = (p: Play) => Math.max(0, max - (p.slotsUsed[i + 1] ?? 0));
    add(`Level ${i + 1} spell slots`, left(a), left(b));
  });
  if (s.pact) add(`Pact slots (level ${s.pact.level})`, s.pact.count - a.pactUsed, s.pact.count - b.pactUsed);
  for (const r of s.resources) {
    const left = (p: Play) => Math.max(0, r.max - (p.resourcesUsed[r.id] ?? 0));
    add(r.name, left(a), left(b));
  }
  for (const d of [...new Set(s.classes.map((x) => x.hitDie))]) {
    const max = s.classes.filter((x) => x.hitDie === d).reduce((n, x) => n + x.level, 0);
    if (kind === 'long')
      add(`Hit Dice (d${d})`, max - (a.hitDiceUsed[`d${d}`] ?? 0), max - (b.hitDiceUsed[`d${d}`] ?? 0));
  }
  add('Exhaustion', a.exhaustion, b.exhaustion);

  const kept = new Set((after.play.summons ?? []).map((x) => x.id));
  const made = new Set((after.made ?? []).map((x) => x.id));
  const held = a.concentration && !b.concentration ? a.concentration : null;
  const gone = [
    ...(held ? [`${held.name} (concentration)`] : []),
    ...a.buffs
      .filter((id) => !b.buffs.includes(id) && id !== held?.spell)
      .map(
        (id) =>
          s.buffs.find((x) => x.id === id)?.name ??
          id.replace(/(^|-)(.)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase()),
      ),
    ...(a.summons ?? []).filter((x) => !kept.has(x.id) && x.name !== held?.name).map((x) => x.name),
    ...(before.made ?? []).filter((x) => !made.has(x.id)).map((x) => x.name),
    ...a.conditions.filter((x) => !b.conditions.includes(x)),
    ...(a.temp && !b.temp ? ['Temporary hit points'] : []),
  ];
  return { kind, back: back.slice(0, 200), gone: gone.slice(0, 200).map((x) => x.slice(0, 200)) };
}
/** Read, and put away. */
export function restSeen(c: Character): Character {
  const { rest: _, ...play } = c.play;
  return { ...c, play };
}
