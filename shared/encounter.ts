/** Running a fight. Every change is one action applied to the whole encounter, so the server can apply them in order whoever sends them. */
import * as K from './combat.ts';
import { initOf, usesOf, xpOf, difficulty, crText, type Difficulty } from './monsters.ts';
import { mapShown, over, actMap, begun, restore, type Part, NoMove, newRound, remember, rivalsIn, standsIn, rested, sharing, sizeOf, bodies, teamOf, tidy, type BattleMap, type MapOp } from './map.ts';
import type { Character, Edition, Monster, Sheet } from './types.ts';

export type Until = 'start' | 'end';
/** A condition or a note on a combatant, which may end by itself. */
export interface Tag { id: string; text: string; hidden?: boolean; /** ends at the start or end of this combatant's turn, after so many of them */ of?: string; until?: Until; left?: number; /** the round in which it ran out: kept a while so a turn can be taken back */ over?: number }
export interface Combatant {
  id: string;
  /** a character's name comes from the character */
  name: string;
  /** Goblin 1, Goblin 2 */
  number?: number;
  alias?: string;
  side: 'foe' | 'ally';
  character?: string;
  /** this combatant's own copy, so it can be changed for one fight */
  block?: Monster;
  initiative: number | null;
  /** combatants with the same group share an initiative */
  group?: string;
  /** for characters these live in the character file, and are left at 0 here */
  hp: number; max: number; temp: number;
  tags: Tag[];
  concentration?: string;
  reaction?: boolean;
  used: Record<string, number>;
  hidden?: boolean;
  showAc?: boolean;
  /** here, but not taking part in the fight that is on */
  out?: boolean;
  /** always acts on this initiative: it is never rolled, and loses ties */
  fixed?: boolean;
  /** knocked out, in this place */
  ko?: number;
  color?: string;
  notes?: string;
  image?: string;
  /** by the tally's id */
  counts?: Record<string, number>;
  /** the last round in which ending a turn somewhere counted, so that it counts once */
  scored?: number;
  rounds: number; ms: number;
}
/** Something being counted, once for the whole fight or for each one in it. */
export interface Tally { id: string; name: string; each?: boolean; value: number; /** where it begins, and goes back to */ from: number; max?: number; /** who may see it */ show: 'all' | 'own' | 'dm' }
/** A concentration save waiting to be made. */
export interface Check { id: string; who: string; dc: number; spell: string }
export interface Suggestion { id: string; from: string; by: string; targets: string[]; kind: 'damage' | 'heal' | 'tag'; amount?: number; text?: string }
export interface Stats { rounds: number; ms: number; dm: number; people: { name: string; rounds: number; ms: number }[] }
export interface Encounter {
  format: 'loreforge.encounter'; version: 1;
  id: string; rev: number; edition: Edition; name: string; folder?: string; notes?: string;
  created: string; updated: string;
  running: boolean; round: number; active: string | null;
  /** when this turn and this fight began, in ms */
  turnAt?: number; ms: number; dmMs: number;
  combatants: Combatant[];
  checks: Check[];
  log: { at: string; text: string }[];
  stats?: Stats;
  map?: BattleMap;
  /** made as a map to explore, not as a fight */
  place?: boolean;
  /** every character for themselves */
  ffa?: boolean;
  /** seconds the DM added to this turn */
  more?: number;
  tallies?: Tally[];
}
export type HpShown = 'words' | 'taken' | 'exact' | 'none';
export interface TableSettings {
  monsterHp: HpShown; playerHp: HpShown;
  /** players see the monsters before the fight starts */
  early: boolean;
  suggest: boolean; round: boolean; timer: boolean; reactions: boolean; colors: boolean; pictures: boolean;
  /** the list starts with whoever's turn it is */
  activeFirst: boolean;
  hpFrom: 'average' | 'rolled'; negative: boolean; concentration: boolean; skipDown: boolean;
  group: 'none' | 'name' | 'sides'; reroll: boolean; stats: 'none' | 'dm' | 'all';
  /** seconds a character's turn may take; 0 for as long as they like */
  limit: number;
  /** what someone who is out sees of the map */
  watch: 'all' | 'table';
}
export const SETTINGS: TableSettings = { monsterHp: 'words', playerHp: 'exact', early: false, suggest: true, round: true, timer: false, reactions: true, colors: true, pictures: true, activeFirst: false, hpFrom: 'average', negative: false, concentration: true, skipDown: true, group: 'none', reroll: false, stats: 'dm', limit: 0, watch: 'all' };

export const newEncounter = (id: string, name: string, edition: Edition): Encounter => { const at = new Date().toISOString(); return { format: 'loreforge.encounter', version: 1, id, rev: 0, edition, name, created: at, updated: at, running: false, round: 0, active: null, ms: 0, dmMs: 0, combatants: [], checks: [], log: [] }; };

/** What the fight needs to know about a character, worked out from their sheet. */
export interface Person {
  id: string; name: string; owner: string; edition: Edition; line: string; level: number;
  hp: number; max: number; temp: number; ac: number; init: number; adv: boolean; speed: number;
  conditions: string[]; exhaustion: number; concentration: string | null; death: { success: number; fail: number }; inspiration: boolean;
  saves: Record<string, number>; skills: Record<string, number>; checks: Record<string, number>; /** rolls that always have advantage or disadvantage */ lean: Record<string, 'adv' | 'dis'>; passive: Record<'perception' | 'insight' | 'investigation', number>;
  dcs: { name: string; dc: number; attack: number }[]; senses: string; defenses: string; languages: string;
  slots: { level: number | 'pact'; left: number; max: number }[]; resources: { name: string; left: number; max: number }[]; hitDice: { left: number; max: number };
}
export function personOf(c: Character, s: Sheet): Person {
  const passive = (k: string) => { const x = s.skills[k]; const adv = !!x.adv?.some((a) => !a.includes(': ')); const dis = !!x.dis?.some((a) => !a.includes(': ')); return 10 + x.value + (adv === dis ? 0 : adv ? 5 : -5); };
  const always = (l?: string[]) => !!l?.some((x) => !x.includes(': '));
  return {
    id: c.id, name: c.name || 'Unnamed', owner: c.ownerId, edition: c.edition, level: s.level, line: s.classes.map((k) => `${k.name} ${k.level}`).join(', '),
    hp: K.currentHp(c, s), max: s.hp.value, temp: c.play.temp, ac: s.ac.value, init: s.initiative.value, adv: s.advantages.some((a) => a.on === 'initiative' && !a.dis) || always((s.initiative as { adv?: string[] }).adv), speed: s.speed.value,
    conditions: c.play.conditions, exhaustion: c.play.exhaustion, concentration: c.play.concentration?.name ?? null, death: c.play.death, inspiration: c.play.inspiration,
    saves: Object.fromEntries(Object.entries(s.saves).map(([k, v]) => [k, v.value])), skills: Object.fromEntries(Object.entries(s.skills).map(([k, v]) => [k, v.value])),
    checks: { ...s.mods }, lean: Object.fromEntries([...Object.entries(s.skills), ...Object.entries(s.saves).map(([k, v]) => [`save.${k}`, v] as const)].flatMap(([k, v]) => { const [up, down] = [always(v.adv), always(v.dis)]; return up === down ? [] : [[k, up ? 'adv' as const : 'dis' as const]]; })),
    passive: { perception: s.passive.value, insight: passive('insight'), investigation: passive('investigation') },
    dcs: s.casters.map((k) => ({ name: k.name, dc: k.dc.value, attack: k.attack.value })), senses: s.senses.map((x) => `${x.name} ${x.range} ft`).join(', '),
    defenses: s.defenses.map((d) => `${d.kind === 'condition' ? 'can’t be' : d.kind === 'immunity' ? 'immune to' : d.kind === 'resistance' ? 'resists' : 'vulnerable to'} ${d.value}`).join(', '), languages: s.proficiencies.language.join(', '),
    slots: [...s.slots.flatMap((max, i) => (max ? [{ level: i + 1, max, left: K.slotsLeft(c, s, i + 1) }] : [])), ...(s.pact ? [{ level: 'pact' as const, max: s.pact.count, left: K.pactLeft(c, s) }] : [])],
    resources: s.resources.filter((r) => r.max > 0 && r.max < 99).map((r) => ({ name: r.name, max: r.max, left: r.max - (c.play.resourcesUsed[r.id] ?? 0) })),
    hitDice: (() => { const max = s.level; return { max, left: max - Object.values(c.play.hitDiceUsed).reduce((a, b) => a + b, 0) }; })(),
  };
}

// ---------------------------------------------------------------- actions

export type HpKind = 'damage' | 'heal' | 'temp';
export type Op =
  | { do: 'add-monsters'; block: Monster; qty: number; hp?: 'average' | 'rolled' | 'max' | 'minion'; hidden?: boolean; side?: Combatant['side'] }
  | { do: 'add-characters'; ids: string[] }
  | { do: 'add-quick'; name: string; hp: number; ac: number; init: number; side: Combatant['side']; qty?: number; /** the number is the initiative itself, not a bonus */ exact?: boolean }
  | { do: 'ffa'; on: boolean } | { do: 'knock-out'; ids: string[] } | { do: 'more-time'; seconds: number }
  | { do: 'add-from'; combatants: Combatant[] }
  | { do: 'remove'; ids: string[] } | { do: 'duplicate'; ids: string[] } | { do: 'clean' } | { do: 'clear' }
  | { do: 'reset'; /** the map stays as it is unless told otherwise */ map?: { to: 'start' | 'fight'; what: Part[] }; /** players stop seeing the map */ close?: boolean }
  | { do: 'start'; rolls?: Record<string, number>; /** who stays out of it */ out?: string[] } | { do: 'fight'; ids: string[]; on: boolean } | { do: 'end' } | { do: 'next' } | { do: 'previous' } | { do: 'turn'; id: string }
  | { do: 'initiative'; set: Record<string, number | null> } | { do: 'roll-initiative'; ids?: string[] }
  | { do: 'link'; ids: string[] } | { do: 'unlink'; ids: string[] } | { do: 'move'; id: string; by: 1 | -1 }
  | { do: 'hp'; ids: string[]; kind: HpKind; amount: number; half?: string[]; from?: string } | { do: 'set-hp'; id: string; hp?: number; max?: number }
  | { do: 'tag'; ids: string[]; text: string; hidden?: boolean; of?: string; until?: Until; left?: number } | { do: 'untag'; id: string; tag: string } | { do: 'uncondition'; id: string; text: string }
  | { do: 'concentrate'; id: string; on: string } | { do: 'check'; id: string; kept: boolean }
  | { do: 'use'; id: string; key: string; by: number } | { do: 'exhaustion'; id: string; by: number }
  | { do: 'set'; ids: string[]; put: Partial<Pick<Combatant, 'alias' | 'side' | 'hidden' | 'showAc' | 'reaction' | 'color' | 'notes' | 'image'>> }
  | { do: 'block'; id: string; block: Monster }
  | { do: 'about'; name?: string; folder?: string; notes?: string }
  | { /** adds one, or changes the one with this id */ do: 'tally'; put: Omit<Tally, 'value'> & { value?: number } } | { do: 'tally-off'; id: string } | { do: 'count'; id: string; /** for a tally of each one */ ids?: string[]; by?: number; to?: number }
  | { do: 'restore-party' } | { do: 'say'; text: string } | { do: 'map'; map: MapOp };

export interface World { people: Record<string, Person>; settings: TableSettings; id: () => string; d: (sides: number) => number; now: () => number }
export type CharChange = (c: Character, s: Sheet) => Character;
export interface Outcome { e: Encounter; chars: { id: string; f: CharChange }[]; /** worth telling whoever did it */ notes: string[] }

export const isDown = (c: Combatant, p?: Person) => (c.character ? (p?.hp ?? 1) : c.hp) <= 0;
export const nameOf = (c: Combatant, p?: Record<string, Person>) => c.alias || (c.character && p?.[c.character]?.name) || `${c.name}${c.number ? ` ${c.number}` : ''}`;
const isCondition = (t: string) => K.CONDITIONS.find((x) => x.toLowerCase() === t.trim().toLowerCase());
export const live = (t: Tag) => t.over === undefined;
/** What is on a combatant now. A character's conditions come from their sheet, so one the player removed is gone here too. */
export const tagsOf = (c: Combatant, p?: Person): Tag[] => [
  ...(p?.conditions ?? []).filter((x) => !c.tags.some((t) => live(t) && t.text === x)).map((text) => ({ id: `sheet:${text}`, text })),
  ...c.tags.filter((t) => live(t) && !(p && isCondition(t.text) && !p.conditions.includes(t.text))),
];
/** Concentration saves that still matter. */
export const checksOf = (e: Encounter, people: Record<string, Person>) => e.checks.filter((k) => { const c = e.combatants.find((x) => x.id === k.who); return c && (c.character ? people[c.character]?.concentration : c.concentration) === k.spell; });
export const initBonus = (c: Combatant, w: Pick<World, 'people'>) => (c.character ? w.people[c.character]?.init ?? 0 : c.block ? initOf(c.block) : 0);
const dexOf = (c: Combatant, w: World) => (c.fixed ? -999 : initBonus(c, w));

/** Highest first; ties go to the higher bonus when the fight starts, and afterwards stay as the DM left them. Linked combatants stay together. */
function sort(e: Encounter, w: World, ties = false): Encounter {
  const place = new Map(e.combatants.map((c, i) => [c.id, i]));
  const lead = (c: Combatant) => (c.group ? Math.max(...e.combatants.filter((x) => x.group === c.group).map((x) => dexOf(x, w))) : dexOf(c, w));
  const first = (c: Combatant) => (c.group ? Math.min(...e.combatants.filter((x) => x.group === c.group).map((x) => place.get(x.id)!)) : place.get(c.id)!);
  return { ...e, combatants: [...e.combatants].sort((a, b) => (b.initiative ?? -999) - (a.initiative ?? -999) || (ties ? lead(b) - lead(a) : 0) || first(a) - first(b) || place.get(a.id)! - place.get(b.id)!) };
}
/** How a contest stands: whoever was knocked out last did best. Those who fell together share a place. */
export const fallen = (e: Encounter) => e.combatants.filter((c) => c.ko && c.character).sort((a, b) => a.ko! - b.ko!);
/** Seconds this turn may take, for a character's turn only. */
export const limitOf = (e: Encounter, s: TableSettings) => (e.running && s.limit && e.combatants.find((c) => c.id === e.active)?.character ? s.limit + (e.more ?? 0) : 0);

function numbered(list: Combatant[], name: string): number { return list.reduce((n, c) => (c.name === name && c.block ? Math.max(n, c.number ?? 1) : n), 0); }

export function rollExpr(expr: string, d: World['d']): number { let n = 0; for (const m of expr.replace(/[−–]/g, '-').matchAll(/([+-]?)\s*(?:(\d+)d(\d+)|(\d+))/g)) { const v = m[2] ? Array.from({ length: Number(m[2]) }, () => d(Number(m[3]))).reduce((a, b) => a + b, 0) : Number(m[4]); n += m[1] === '-' ? -v : v; } return n; }

export function act(was: Encounter, op: Op, w: World): Outcome {
  let e = was;
  const chars: Outcome['chars'] = [];
  const notes: string[] = [];
  const by = (id: string) => e.combatants.find((c) => c.id === id);
  const put = (id: string, f: (c: Combatant) => Combatant) => { e = { ...e, combatants: e.combatants.map((c) => (c.id === id ? f(c) : c)) }; };
  const say = (text: string) => { e = { ...e, log: [{ at: new Date(w.now()).toISOString(), text }, ...e.log].slice(0, 300) }; };
  const nm = (c: Combatant) => nameOf(c, w.people);
  const person = (c: Combatant) => (c.character ? w.people[c.character] : undefined);
  const names = (ids: string[]) => ids.map(by).filter((c) => !!c).map((c) => nm(c!)).join(', ');
  const joining = () => {
    if (w.settings.group === 'none') return;
    const seen = new Map<string, string>();
    e = { ...e, combatants: e.combatants.map((c) => {
      if (c.fixed) return c;
      if (c.group) { if (!c.character) seen.set(w.settings.group === 'sides' ? c.side : c.name, c.group); return c; }
      const key = w.settings.group === 'sides' ? c.side : c.character ? '' : c.name;
      if (!key) return c;
      const g = seen.get(key) ?? w.id();
      seen.set(key, g);
      return { ...c, group: g };
    }) };
    // a group of one isn't a group
    e = { ...e, combatants: e.combatants.map((c) => (c.group && e.combatants.filter((x) => x.group === c.group).length < 2 ? { ...c, group: undefined } : c)) };
  };
  const setInit = (id: string, n: number | null) => { const g = by(id)?.group; e = { ...e, combatants: e.combatants.map((c) => (c.id === id || (g && c.group === g) ? { ...c, initiative: n } : c)) }; };
  const roll = (c: Combatant) => { const p = person(c); const a = w.d(20); return (p?.adv ? Math.max(a, w.d(20)) : a) + initBonus(c, w); };
  const rollFor = (list: Combatant[]) => { const done = new Set<string>(); for (const c of list) { if ((c.fixed && c.initiative !== null) || (c.group && done.has(c.group))) continue; if (c.group) done.add(c.group); setInit(c.id, roll(c)); } };
  /** Someone who joins a running fight has a place in it at once. */
  const enter = (list: Combatant[]) => {
    e = { ...e, combatants: [...e.combatants, ...list] };
    joining();
    if (e.running) for (const c of list) { const now = by(c.id)!; if (now.initiative !== null) continue; const mate = now.group && e.combatants.find((x) => x.group === now.group && x.initiative !== null); setInit(c.id, mate ? mate.initiative : roll(now)); }
    if (e.running) { e = sort(e, w); for (const c of list) ready(c); }
  };
  const fresh = (x: Partial<Combatant> & { name: string }): Combatant => ({ id: w.id(), side: 'foe', initiative: null, hp: 0, max: 0, temp: 0, tags: [], used: {}, rounds: 0, ms: 0, ...x });
  const charDo = (c: Combatant, f: CharChange) => { if (c.character) chars.push({ id: c.character, f }); };
  const ends = (c: Combatant, t: Tag) => { const x = isCondition(t.text); if (x && c.character) charDo(c, (ch) => (ch.play.conditions.includes(x) ? K.toggleCondition(ch, x) : ch)); };
  /** Counts timers down (or back up, taking a turn back). */
  const tick = (of: string, until: Until, back = false) => {
    for (const c of e.combatants) for (const t of c.tags) {
      if (t.of !== of || t.until !== until || t.left === undefined || (!back && !live(t))) continue;
      const left = t.left + (back ? 1 : -1);
      if (!back && left <= 0) { say(`${t.text} ended on ${nm(c)}.`); notes.push(`${t.text} ended on ${nm(c)}.`); ends(c, t); }
      if (back && !live(t) && left > 0) { const x = isCondition(t.text); if (x) charDo(c, (ch) => (ch.play.conditions.includes(x) ? ch : K.toggleCondition(ch, x))); }
      put(c.id, (y) => ({ ...y, tags: y.tags.map((z) => (z.id === t.id ? { ...z, left, over: left <= 0 ? e.round : undefined } : z)) }));
    }
  };
  /** Adds the time since the turn began to whoever had it. */
  const clock = () => { const now = w.now(); const ms = e.turnAt ? Math.max(0, now - e.turnAt) : 0; const c = e.active ? by(e.active) : undefined; e = { ...e, ms: e.ms + ms, dmMs: e.dmMs + (c?.character ? 0 : ms), turnAt: now }; if (c) put(c.id, (x) => ({ ...x, ms: x.ms + ms })); };
  const begin = (id: string, counting = true) => {
    e = { ...e, active: id, more: undefined };
    const c = by(id)!;
    if (counting) { tick(id, 'start'); put(id, (x) => ({ ...x, rounds: x.rounds + 1 })); }
    const used = { ...by(id)!.used };
    if (used.legendary) delete used.legendary;
    if (c.block && counting && !isDown(c)) for (const u of usesOf(c.block)) if (u.per === 'recharge' && used[u.key]) { const r = w.d(6); const ok = r >= (u.on ?? 6); if (ok) delete used[u.key]; const t = `${nm(c)}: ${u.name} ${ok ? 'recharged' : 'didn’t recharge'} (rolled ${r}).`; say(t); notes.push(t); }
    put(id, (x) => ({ ...x, reaction: undefined, used }));
    const round = e.round;
    if (e.map) e = { ...e, map: rested(e.map, id) };
    charDo(c, (ch) => { const n = ch.play.turn ? K.nextTurn(ch) : K.startTurns(ch); return { ...n, play: { ...n.play, turn: { round, action: false, bonus: false, reaction: false } } }; });
  };
  /** Everyone's sheet follows the turns from the start, not only from their own first turn. */
  const ready = (c: Combatant) => { const round = e.round; charDo(c, (ch) => { const n = ch.play.turn ? ch : K.startTurns(ch); return { ...n, play: { ...n.play, turn: { round, action: false, bonus: false, reaction: false } } }; }); };
  const inIt = () => e.combatants.filter((c) => !c.out);
  const skip = (c: Combatant) => !!c.out || (w.settings.skipDown && !c.character && isDown(c));
  const step = () => {
    const list = e.combatants;
    const at = list.findIndex((c) => c.id === e.active);
    for (let i = 1; i <= list.length; i++) { const j = at + i; const c = list[j % list.length]; if (!skip(c)) return { c, wraps: j >= list.length }; }
    // everyone else is down: whoever follows gets the turn anyway
    for (let i = 1; i <= list.length; i++) { const j = at + i; const c = list[j % list.length]; if (!c.out) return { c, wraps: j >= list.length }; }
    return { c: list[Math.max(0, at)], wraps: true };
  };
  const bound = (t: Tally, n: number) => Math.max(-9999, Math.min(t.max ?? 9999, n));
  /** Ending a turn in the right place counts. */
  const scoreHere = (id: string) => {
    const c = by(id);
    const map = e.map;
    if (!c || !map || map.off || c.out || c.scored === e.round || isDown(c)) return;
    for (const a of map.areas ?? []) {
      const t = a.gives && e.tallies?.find((x) => x.id === a.gives!.counter);
      if (!a.gives || !t || !standsIn(map, a, c)) continue;
      const n = rivalsIn({ combatants: e.combatants, map, ffa: e.ffa }, w.people, a, id).length ? a.gives.shared : a.gives.alone;
      if (!n) continue;
      if (t.each) put(id, (x) => ({ ...x, scored: e.round, counts: { ...x.counts, [t.id]: bound(t, (x.counts?.[t.id] ?? t.from) + n) } }));
      else { put(id, (x) => ({ ...x, scored: e.round })); e = { ...e, tallies: e.tallies!.map((x) => (x.id === t.id ? { ...x, value: bound(x, x.value + n) } : x)) }; }
      say(`${nm(c)} ended their turn in ${a.name}: ${n > 0 ? '+' : '−'}${Math.abs(n)} ${t.name}.`);
    }
  };
  /** The floor goes on falling at the top of a round. */
  const floorFalls = () => {
    const r = e.map && !e.map.off ? newRound(e.map, e.round, w.d) : undefined;
    if (!r) return;
    e = { ...e, map: r.map };
    const t = [r.fell && `${r.fell} tile${r.fell === 1 ? '' : 's'} fell`, r.warned && `${r.warned} ${r.warned === 1 ? 'is' : 'are'} about to`].filter(Boolean).join(', ');
    if (t) { say(`${t}.`); notes.push(`${t}.`); }
  };
  const next = () => {
    if (!e.running || !e.combatants.length) return;
    clock();
    if (e.active) scoreHere(e.active);
    if (e.active) tick(e.active, 'end');
    let { c, wraps } = step();
    if (wraps) {
      e = { ...e, round: e.round + 1 };
      say(`Round ${e.round}.`);
      floorFalls();
      if (w.settings.reroll) { rollFor(inIt().filter((x) => !x.character)); e = sort({ ...e, active: null }, w, true); c = e.combatants.find((x) => !skip(x)) ?? inIt()[0] ?? c; say('Monsters rerolled initiative.'); }
      // timers that ran out more than a round ago can't be taken back any more
      e = { ...e, combatants: e.combatants.map((x) => ({ ...x, tags: x.tags.filter((t) => t.over === undefined || t.over >= e.round - 1) })) };
    }
    begin(c.id);
  };
  /** Before someone leaves: their timers move to whoever follows, and so does the turn. */
  const leave = (ids: string[]) => {
    const gone = new Set(ids);
    if (!e.combatants.some((c) => gone.has(c.id))) return;
    if (e.combatants.every((c) => gone.has(c.id))) { e = { ...e, combatants: [], checks: [], active: null, running: false, turnAt: undefined }; return; }
    const heir = (id: string) => { const i = e.combatants.findIndex((c) => c.id === id); for (let j = 1; j <= e.combatants.length; j++) { const c = e.combatants[(i + j) % e.combatants.length]; if (!gone.has(c.id)) return c.id; } return undefined; };
    const active = e.active && gone.has(e.active) ? e.active : null;
    const to = new Map(ids.map((id) => [id, heir(id)]));
    if (active) { let hop = 0; while (e.active && gone.has(e.active) && hop++ < 200) next(); if (e.active && gone.has(e.active)) begin(to.get(active)!); }
    e = { ...e, checks: e.checks.filter((x) => !gone.has(x.who)), combatants: e.combatants.filter((c) => !gone.has(c.id)).map((c) => ({ ...c, tags: c.tags.map((t) => (t.of && gone.has(t.of) ? { ...t, of: to.get(t.of), until: 'start' as const } : t)) })) };
    e = { ...e, combatants: e.combatants.map((c) => (c.group && e.combatants.filter((x) => x.group === c.group).length < 2 ? { ...c, group: undefined } : c)) };
  };
  const calm = (c: Combatant): Combatant => ({ ...c, initiative: c.fixed ? c.initiative : null, out: undefined, reaction: undefined, scored: undefined, rounds: 0, ms: 0, tags: c.tags.filter((t) => t.left === undefined) });
  const stop = () => { if (!e.running) return; clock(); for (const c of e.combatants) charDo(c, (ch) => (ch.play.turn ? K.endTurns(ch) : ch)); e = { ...e, running: false, active: null, turnAt: undefined, checks: [] }; };

  switch (op.do) {
    case 'add-monsters': {
      const m = op.block;
      const mode = op.hp ?? w.settings.hpFrom;
      let n = numbered(e.combatants, m.name);
      const many = op.qty > 1 || n > 0;
      if (n > 0) e = { ...e, combatants: e.combatants.map((c) => (c.name === m.name && c.block && !c.number ? { ...c, number: 1 } : c)) };
      const top = m.hpDice ? rollExpr(m.hpDice, (x) => x) : m.hp;
      enter(Array.from({ length: Math.min(50, Math.max(1, op.qty)) }, () => { const max = Math.max(1, mode === 'minion' ? 1 : mode === 'max' ? top : mode === 'rolled' && m.hpDice ? rollExpr(m.hpDice, w.d) : m.hp); return fresh({ name: m.name, number: many ? ++n : undefined, block: m, hp: max, max, side: op.side ?? 'foe', hidden: op.hidden || undefined, image: m.image }); }));
      say(`Added ${m.name}${op.qty > 1 ? ` ×${op.qty}` : ''}.`);
      break;
    }
    case 'add-characters': { const add = [...new Set(op.ids)].filter((id) => w.people[id]?.edition === e.edition && !e.combatants.some((c) => c.character === id)); enter(add.map((id) => fresh({ name: w.people[id].name, character: id, side: 'ally' }))); if (add.length) say(`${add.map((id) => w.people[id].name).join(', ')} joined.`); break; }
    case 'add-quick': {
      const block: Monster = { id: 'quick', name: op.name, size: '', type: '', ac: op.ac, hp: op.hp, speed: '', scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, initiative: op.init, cr: 0, xp: 0 };
      const had = new Set(e.combatants.map((c) => c.id));
      const out = act(e, { do: 'add-monsters', block: op.exact ? { ...block, initiative: 0 } : block, qty: op.qty ?? 1, hp: 'average', side: op.side }, op.exact ? { ...w, settings: { ...w.settings, group: 'none' } } : w);
      if (!op.exact) return out;
      e = { ...out.e, combatants: out.e.combatants.map((c) => (had.has(c.id) ? c : { ...c, initiative: op.init, fixed: true })) };
      return { ...out, e: e.running ? sort(e, w) : e };
    }
    case 'ffa': {
      e = { ...e, ffa: op.on || undefined };
      const all = e.combatants.filter((c) => c.character).map((c) => c.id);
      // afterwards, whoever was on their own is back in the party
      if (e.map) e = { ...e, map: { ...e.map, teams: op.on ? { ...e.map.teams, ...Object.fromEntries(all.map((id) => [id, ''])) } : Object.fromEntries(Object.entries(e.map.teams).filter(([id, t]) => t || !all.includes(id))) } };
      say(op.on ? 'Free-for-all: every character is on their own.' : 'The free-for-all is over. The characters are one party again.');
      break;
    }
    case 'knock-out': {
      const who = op.ids.map(by).filter((c): c is Combatant => !!c && !c.ko && !c.out);
      if (!e.running || !who.length) break;
      const gone = new Set(who.map((c) => c.id));
      const left = inIt().filter((c) => !gone.has(c.id));
      if (!left.length) { notes.push('Somebody has to stay in the fight. End it instead.'); break; }
      const place = left.filter((c) => c.character).length + 1;
      const list = e.combatants;
      const heir = (id: string) => { const i = list.findIndex((c) => c.id === id); for (let j = 1; j <= list.length; j++) { const c = list[(i + j) % list.length]; if (!gone.has(c.id) && !c.out) return c.id; } return undefined; };
      const to = new Map(who.map((c) => [c.id, heir(c.id)]));
      let hop = 0;
      while (e.active && gone.has(e.active) && hop++ < 200) next();
      e = { ...e, checks: e.checks.filter((x) => !gone.has(x.who)), combatants: e.combatants.map((c) => ({ ...c, tags: c.tags.map((t) => (t.of && gone.has(t.of) ? { ...t, of: to.get(t.of), until: 'start' as const } : t)), ...(gone.has(c.id) ? { out: true, group: undefined, reaction: undefined, initiative: c.fixed ? c.initiative : null, ...(c.character ? { ko: place } : {}) } : {}) })) };
      if (e.map) e = { ...e, map: { ...e.map, tokens: Object.fromEntries(Object.entries(e.map.tokens).filter(([id]) => !gone.has(id))) } };
      for (const c of who) charDo(c, (ch) => { const t = ch.play.turn ? K.endTurns(ch) : ch; return { ...t, play: { ...t.play, ...(t.play.hp !== null && t.play.hp <= 0 ? { hp: 1 } : {}), death: { success: 0, fail: 0 }, conditions: t.play.conditions.filter((x) => x !== 'Unconscious') } }; });
      say(`${names(op.ids)} ${who.length > 1 ? 'are' : 'is'} out.`);
      const last = left.filter((c) => c.character);
      if (e.ffa && last.length === 1) { const t = `${nm(last[0])} is the last one standing.`; say(t); notes.push(t); }
      break;
    }
    case 'more-time': if (e.running) { e = { ...e, more: Math.min(10_000, (e.more ?? 0) + op.seconds) }; notes.push(`${op.seconds} more seconds for this turn.`); } break;
    case 'add-from': enter(op.combatants.filter((c) => !c.character || !e.combatants.some((x) => x.character === c.character)).map((c) => { const id = w.id(); return { ...calm(c), id, ko: undefined, group: undefined, tags: [], number: c.block ? (e.combatants.some((x) => x.name === c.name && x.number === c.number) ? numbered(e.combatants, c.name) + (c.number ?? 1) : c.number) : undefined }; })); break;
    case 'remove': say(`Removed ${names(op.ids)}.`); leave(op.ids); break;
    case 'duplicate': for (const id of op.ids) { const c = by(id); if (!c?.block) continue; const n = numbered(e.combatants, c.name); if (!c.number) put(id, (x) => ({ ...x, number: 1 })); enter([{ ...c, id: w.id(), counts: undefined, scored: undefined, alias: undefined, number: n + 1, hp: c.max, temp: 0, tags: [], concentration: undefined, used: {}, rounds: 0, ms: 0 }]); } break;
    case 'clean': { const gone = e.combatants.filter((c) => !c.character && isDown(c)).map((c) => c.id); if (!gone.length) notes.push('Nobody is down.'); else { say(`Cleared away ${names(gone)}.`); leave(gone); } break; }
    case 'clear': stop(); leave(e.combatants.map((c) => c.id)); e = { ...e, round: 0, ms: 0, dmMs: 0, log: [], stats: undefined }; break;
    case 'reset': {
      let map = e.map && (e.running ? over(e.map) : e.map);
      const kept = op.map && map && (op.map.to === 'start' ? map.start : map.home);
      if (map && op.map && !kept) throw new NoMove('There is nothing saved to put the map back to.');
      if (map && op.map && kept) map = tidy(restore(map, kept, op.map.what, e.combatants), e.combatants);
      if (map && op.close) map = { ...map, open: undefined };
      stop(); e = { ...e, round: 0, ms: 0, dmMs: 0, log: [], stats: undefined, combatants: e.combatants.map((c) => ({ ...calm(c), ko: undefined, counts: undefined, hp: c.character ? 0 : c.max, temp: 0, tags: [], concentration: undefined, used: {} })), ...(e.tallies ? { tallies: e.tallies.map((t) => ({ ...t, value: t.from })) } : {}), ...(map ? { map } : {}) }; break;
    }
    case 'start': {
      if (!e.combatants.length) { notes.push('Add someone first.'); break; }
      if (e.running) break;
      const out = new Set(op.out ?? []);
      if (e.combatants.every((c) => out.has(c.id))) { notes.push('Choose at least one who takes part.'); break; }
      e = { ...e, combatants: e.combatants.map((c) => (out.has(c.id) ? { ...c, ko: undefined, out: true, initiative: c.fixed ? c.initiative : null, group: undefined } : { ...c, ko: undefined, out: undefined })) };
      for (const [id, n] of Object.entries(op.rolls ?? {})) if (by(id) && !out.has(id)) setInit(id, n);
      rollFor(inIt().filter((c) => c.initiative === null));
      e = sort({ ...e, running: true, round: 1, ms: 0, dmMs: 0, turnAt: w.now(), stats: undefined, combatants: e.combatants.map((c) => ({ ...c, rounds: 0, ms: 0, scored: undefined })) }, w, true);
      if (e.map) e = { ...e, map: begun(e.map, w.now()) };
      say('The fight began.');
      floorFalls();
      const first = (e.combatants.find((c) => !skip(c)) ?? inIt()[0]).id;
      for (const c of inIt()) if (c.id !== first) ready(c);
      begin(first);
      break;
    }
    case 'fight': {
      const who = op.ids.map(by).filter((c): c is Combatant => !!c && !!c.out === op.on);
      if (!e.running || !who.length) break;
      if (op.on) {
        // whoever fell after them did one place worse than it seemed
        for (const c of who) { if (c.ko) { const at = by(c.id)!.ko!; e = { ...e, combatants: e.combatants.map((x) => (x.ko && x.ko < at ? { ...x, ko: x.ko + 1 } : x)) }; } put(c.id, (x) => ({ ...x, out: undefined, ko: undefined })); }
        rollFor(who.map((c) => by(c.id)!).filter((c) => c.initiative === null));
        e = sort(e, w);
        who.forEach(ready);
        say(`${names(op.ids)} joined the fight.`);
        break;
      }
      const gone = new Set(who.map((c) => c.id));
      if (!inIt().some((c) => !gone.has(c.id))) { notes.push('Somebody has to stay in the fight. End it instead.'); break; }
      let hop = 0;
      while (e.active && gone.has(e.active) && hop++ < 200) next();
      for (const c of who) { put(c.id, (x) => ({ ...x, out: true, initiative: x.fixed ? x.initiative : null, group: undefined, reaction: undefined })); charDo(c, (ch) => (ch.play.turn ? K.endTurns(ch) : ch)); }
      say(`${names(op.ids)} left the fight.`);
      break;
    }
    case 'end': {
      if (!e.running) break;
      const rounds = e.round;
      stop();
      e = { ...e, stats: { rounds, ms: e.ms, dm: e.dmMs, people: e.combatants.filter((c) => c.character).map((c) => ({ name: nm(c), rounds: c.rounds, ms: c.ms })) }, combatants: e.combatants.map(calm), ...(e.map ? { map: over(e.map) } : {}) };
      say(`The fight ended after ${rounds} round${rounds === 1 ? '' : 's'}.`);
      break;
    }
    case 'next': next(); break;
    case 'previous': {
      if (!e.running || !e.active) break;
      const list = e.combatants;
      const at = list.findIndex((c) => c.id === e.active);
      let j = at; let wrap = false;
      for (let i = 1; i <= list.length; i++) { j = at - i; if (j < 0) { wrap = true; j += list.length; } if (!skip(list[j])) break; }
      if (wrap && e.round <= 1) { notes.push('This is the first turn.'); break; }
      clock();
      tick(e.active, 'start', true);
      put(e.active, (c) => ({ ...c, rounds: Math.max(0, c.rounds - 1) }));
      if (wrap) e = { ...e, round: e.round - 1 };
      tick(list[j].id, 'end', true);
      begin(list[j].id, false);
      break;
    }
    case 'turn': if (e.running && by(op.id)) { if (by(op.id)!.out) { put(op.id, (c) => ({ ...c, out: undefined, ko: undefined })); rollFor([by(op.id)!]); e = sort(e, w); } clock(); begin(op.id, false); } break;
    case 'initiative': for (const [id, n] of Object.entries(op.set)) if (by(id)) { setInit(id, n); if (n !== null) say(`${nm(by(id)!)} has initiative ${n}.`); } if (e.running) e = sort(e, w); break;
    case 'roll-initiative': rollFor(e.combatants.filter((c) => (op.ids ? op.ids.includes(c.id) : !c.out))); say(op.ids ? `Rolled initiative for ${names(op.ids)}.` : 'Everyone’s initiative was rolled again.'); if (e.running) e = sort(e, w, true); break;
    case 'link': { if (op.ids.length < 2) break; const g = w.id(); const n = Math.max(...op.ids.map((id) => by(id)?.initiative ?? -999)); e = { ...e, combatants: e.combatants.map((c) => (op.ids.includes(c.id) ? { ...c, group: g, initiative: n === -999 ? null : n } : c)) }; if (e.running) e = sort(e, w); break; }
    case 'unlink': e = { ...e, combatants: e.combatants.map((c) => (op.ids.includes(c.id) ? { ...c, group: undefined } : c)) }; e = { ...e, combatants: e.combatants.map((c) => (c.group && e.combatants.filter((x) => x.group === c.group).length < 2 ? { ...c, group: undefined } : c)) }; break;
    case 'move': { const i = e.combatants.findIndex((c) => c.id === op.id); const j = i + op.by; if (i < 0 || j < 0 || j >= e.combatants.length) break; const l = [...e.combatants]; const [c] = l.splice(i, 1); l.splice(j, 0, { ...c, initiative: l[j - (op.by > 0 ? 1 : 0)]?.initiative ?? c.initiative }); e = { ...e, combatants: l }; break; }
    case 'hp': {
      const total = Math.max(0, Math.floor(op.amount));
      if (!total) break;
      for (const id of op.ids) {
        const c = by(id);
        if (!c) continue;
        const n = op.half?.includes(id) ? Math.floor(total / 2) : total;
        if (!n) continue;
        const p = person(c);
        if (c.character) {
          const conc = p?.concentration;
          if (op.kind === 'damage') {
            const after = Math.max(0, (p?.hp ?? 0) + (p?.temp ?? 0) - n);
            if (conc && after > 0 && w.settings.concentration) e = { ...e, checks: [...e.checks, { id: w.id(), who: id, dc: Math.min(e.edition === '2024' ? 30 : Infinity, Math.max(10, Math.floor(n / 2))), spell: conc }] };
            if (p && p.hp > 0 && p.hp + p.temp - n <= 0) notes.push(`${nm(c)} is down.`);
          }
          chars.push({ id: c.character, f: (ch, s) => (op.kind === 'damage' ? K.damage(ch, s, n).c : op.kind === 'heal' ? K.heal(ch, s, n) : K.gainTemp(ch, n)) });
        } else if (op.kind === 'temp') put(id, (x) => ({ ...x, temp: Math.max(x.temp, n) }));
        else if (op.kind === 'heal') put(id, (x) => ({ ...x, hp: Math.min(x.max, Math.max(0, x.hp) + n) }));
        else {
          const rest = n - Math.min(c.temp, n);
          const hp = w.settings.negative ? c.hp - rest : Math.max(0, c.hp - rest);
          const down = hp <= 0 && c.hp > 0;
          put(id, (x) => ({ ...x, temp: x.temp - (n - rest), hp, ...(down ? { concentration: undefined } : {}) }));
          if (down) { notes.push(`${nm(c)} is down.`); if (c.concentration) say(`${nm(c)} lost concentration on ${c.concentration}.`); }
          else if (c.concentration && w.settings.concentration) e = { ...e, checks: [...e.checks, { id: w.id(), who: id, dc: Math.min(e.edition === '2024' ? 30 : Infinity, Math.max(10, Math.floor(n / 2))), spell: c.concentration }] };
          if (down) say(`${nm(c)} is down.`);
        }
        say(`${nm(c)} ${op.kind === 'damage' ? `took ${n} damage` : op.kind === 'heal' ? `regained ${n} hit points` : `gained ${n} temporary hit points`}${op.from ? ` (${op.from})` : ''}.`);
      }
      break;
    }
    case 'set-hp': { const c = by(op.id); if (!c) break; if (c.character) { if (op.hp !== undefined) charDo(c, (ch, s) => ({ ...ch, play: { ...ch.play, hp: op.hp! >= s.hp.value ? null : Math.max(0, op.hp!) } })); } else put(op.id, (x) => { const max = Math.max(1, op.max ?? x.max); return { ...x, max, hp: Math.min(max, op.hp ?? x.hp) }; }); break; }
    case 'tag': {
      const text = isCondition(op.text) ?? op.text.trim().slice(0, 200);
      if (!text) break;
      const timed = e.running && op.left && op.left > 0 && op.of && by(op.of);
      // "until the end of your next turn", said during your turn, doesn't mean this one
      const left = timed ? op.left! + (op.until === 'end' && op.of === e.active ? 1 : 0) : undefined;
      for (const id of op.ids) {
        const c = by(id);
        if (!c) continue;
        const cond = isCondition(text);
        const p = person(c);
        if (cond && c.character) charDo(c, (ch) => (ch.play.conditions.includes(cond) ? ch : K.toggleCondition(ch, cond)));
        // a character's own condition is already on their sheet; only a timer or a secret needs a note here
        if (!(cond && c.character) || timed || op.hidden) put(id, (x) => ({ ...x, tags: [...x.tags.filter((t) => t.text !== text), { id: w.id(), text, ...(op.hidden ? { hidden: true } : {}), ...(timed ? { of: op.of, until: op.until ?? 'start', left } : {}) }] }));
        if (cond && ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].includes(cond)) { if (c.concentration) { say(`${nm(c)} lost concentration on ${c.concentration}.`); put(id, (x) => ({ ...x, concentration: undefined })); } if (p?.concentration) e = { ...e, checks: e.checks.filter((x) => x.who !== id) }; }
      }
      say(`${text}: ${names(op.ids)}${timed ? `, ${op.left} round${op.left === 1 ? '' : 's'}` : ''}.`);
      break;
    }
    case 'untag': { const c = by(op.id); const t = c?.tags.find((x) => x.id === op.tag); if (!c || !t) break; ends(c, t); put(c.id, (x) => ({ ...x, tags: x.tags.filter((y) => y.id !== t.id) })); say(`${t.text} ended on ${nm(c)}.`); break; }
    case 'uncondition': { const c = by(op.id); if (!c) break; charDo(c, (ch) => (ch.play.conditions.includes(op.text) ? K.toggleCondition(ch, op.text) : ch)); put(c.id, (x) => ({ ...x, tags: x.tags.filter((t) => t.text !== op.text) })); say(`${op.text} ended on ${nm(c)}.`); break; }
    case 'concentrate': { const c = by(op.id); if (!c) break; const on = op.on.trim().slice(0, 200); if (c.character) { if (!on) charDo(c, (ch) => K.dropConcentration(ch)); } else put(c.id, (x) => ({ ...x, concentration: on || undefined })); e = { ...e, checks: e.checks.filter((x) => x.who !== c.id) }; say(on ? `${nm(c)} is concentrating on ${on}.` : `${nm(c)} stopped concentrating.`); break; }
    case 'check': {
      const k = e.checks.find((x) => x.id === op.id);
      const c = k && by(k.who);
      if (!k) break;
      e = { ...e, checks: e.checks.filter((x) => (op.kept ? x.id !== k.id : x.who !== k.who)) };
      if (!c) break;
      if (!op.kept) { if (c.character) charDo(c, (ch) => K.dropConcentration(ch, 'Lost')); else put(c.id, (x) => ({ ...x, concentration: undefined })); }
      say(`${nm(c)} ${op.kept ? 'held' : 'lost'} concentration on ${k.spell}.`);
      break;
    }
    case 'use': { const c = by(op.id); if (!c?.block) break; const u = usesOf(c.block).find((x) => x.key === op.key); if (!u) break; const n = Math.max(0, Math.min(u.max, (c.used[op.key] ?? 0) + op.by)); put(c.id, (x) => { const used = { ...x.used, [op.key]: n }; if (!n) delete used[op.key]; return { ...x, used }; }); if (op.by > 0) say(`${nm(c)} used ${u.name}.`); break; }
    case 'exhaustion': { const c = by(op.id); if (c) charDo(c, (ch) => ({ ...ch, play: { ...ch.play, exhaustion: Math.max(0, Math.min(6, ch.play.exhaustion + op.by)) } })); break; }
    case 'set': {
      const { reaction, ...rest } = op.put;
      const flags = Object.fromEntries(Object.entries({ ...rest, ...('reaction' in op.put ? { reaction } : {}) }).map(([k, v]) => [k, v || undefined]));
      e = { ...e, combatants: e.combatants.map((c) => (op.ids.includes(c.id) ? { ...c, ...flags, side: op.put.side ?? c.side } : c)) };
      if ('reaction' in op.put) for (const id of op.ids) { const c = by(id); if (c) charDo(c, (ch) => (ch.play.turn ? { ...ch, play: { ...ch.play, turn: { ...ch.play.turn, reaction: !!reaction } } } : ch)); }
      if ('hidden' in op.put) say(`${names(op.ids)} ${op.put.hidden ? 'hidden from' : 'shown to'} the players.`);
      break;
    }
    case 'block': { const c = by(op.id); if (!c?.block) break; const grew = op.block.hp !== c.block.hp ? op.block.hp - c.max : 0; put(op.id, (x) => ({ ...x, block: op.block, name: op.block.name, image: op.block.image ?? x.image, max: Math.max(1, x.max + grew), hp: Math.min(Math.max(1, x.max + grew), x.hp + Math.max(0, grew)) })); say(`${nm(c)}’s stat block was changed.`); break; }
    case 'about': e = { ...e, ...(op.name !== undefined ? { name: op.name.trim().slice(0, 200) || e.name } : {}), ...(op.folder !== undefined ? { folder: op.folder.trim().slice(0, 200) || undefined } : {}), ...(op.notes !== undefined ? { notes: op.notes.slice(0, 50_000) || undefined } : {}) }; break;
    case 'restore-party': for (const c of e.combatants) charDo(c, (ch) => ({ ...ch, play: { ...ch.play, hp: null, death: { success: 0, fail: 0 } } })); say('The party is back to full hit points.'); break;
    case 'tally': { const l = e.tallies ?? []; const had = l.find((t) => t.id === op.put.id); const t: Tally = { ...op.put, value: op.put.value ?? had?.value ?? op.put.from }; e = { ...e, tallies: had ? l.map((x) => (x === had ? t : x)) : [...l, t] }; break; }
    case 'tally-off': e = { ...e, tallies: e.tallies?.filter((t) => t.id !== op.id), combatants: e.combatants.map((c) => { if (c.counts?.[op.id] === undefined) return c; const { [op.id]: _, ...counts } = c.counts; return { ...c, counts }; }) }; break;
    case 'count': {
      const t = e.tallies?.find((x) => x.id === op.id);
      if (!t) break;
      const to = (n: number) => bound(t, op.to ?? n + (op.by ?? 0));
      if (!t.each) { e = { ...e, tallies: e.tallies!.map((x) => (x === t ? { ...t, value: to(t.value) } : x)) }; say(`${t.name}: ${to(t.value)}.`); break; }
      for (const id of op.ids ?? []) { const c = by(id); if (!c) continue; const n = to(c.counts?.[t.id] ?? t.from); put(id, (x) => ({ ...x, counts: { ...x.counts, [t.id]: n } })); say(`${nm(c)}, ${t.name}: ${n}.`); }
      break;
    }
    case 'say': say(op.text.slice(0, 500)); break;
    case 'map': {
      const r = actMap(e, op.map, w.people, w.now(), w.d);
      const { map: _, ...rest } = e;
      e = r.map ? { ...rest, map: r.map } : rest;
      if (r.said) say(r.said);
      const x = r.sheet;
      if (x) chars.push({ id: x.id, f: (ch) => {
        const next = x.stand && ch.play.conditions.includes('Prone') ? K.toggleCondition(ch, 'Prone') : ch;
        const turn = next.play.turn;
        return x.spend ? K.spendTurn(next, x.spend) : x.unspend && turn ? { ...next, play: { ...next.play, turn: { ...turn, [x.unspend]: false } } } : next;
      } });
      if (op.map.m === 'stand') put(op.map.id, (c) => ({ ...c, tags: c.tags.filter((t) => t.text !== 'Prone') }));
      break;
    }
  }
  if (e.map && e !== was) {
    let map = tidy(e.map, e.combatants);
    // in a free-for-all, someone new is on their own too
    if (e.ffa) { const late = e.combatants.filter((c) => c.character && map.teams[c.id] === undefined); if (late.length) map = { ...map, teams: { ...map.teams, ...Object.fromEntries(late.map((c) => [c.id, ''])) } }; }
    // while a map is being prepared, nobody is looking yet
    if (mapShown({ running: e.running, map })) map = remember({ combatants: e.combatants, map }, w.people);
    if (map !== e.map) e = { ...e, map };
  }
  return { e, chars, notes };
}

/** Whoever's turn it is can't end it in someone else's space. */
export function stuck(e: Encounter, people: Record<string, Person>): string | undefined {
  const c = e.combatants.find((x) => x.id === e.active);
  const t = c && e.map && !e.map.off ? e.map.tokens[c.id] : undefined;
  if (!c || !t || !t.path?.length) return undefined;
  const other = sharing({ id: c.id, x: t.x, y: t.y, size: sizeOf(c, t), foe: false }, bodies({ combatants: e.combatants, map: e.map! }, people));
  return other && 'You can’t stop in someone else’s space. Take a step or undo one.';
}
/** Who really goes after this turn, seen or not. */
export function upNext(e: Encounter, people: Record<string, Person>, s: TableSettings): Combatant | undefined {
  const at = e.combatants.findIndex((c) => c.id === e.active);
  if (!e.running || at < 0) return undefined;
  return [...e.combatants.slice(at + 1), ...e.combatants.slice(0, at)].find((c) => c.initiative !== null && !(s.skipDown && !c.character && isDown(c, people[c.character ?? ''])));
}
export { NoMove };

export function howHard(e: Encounter, people: Record<string, Person>): Difficulty {
  const levels = e.combatants.filter((c) => c.character && people[c.character]).map((c) => people[c.character!].level);
  return difficulty(e.edition, levels, e.combatants.filter((c) => c.block && c.side === 'foe').map((c) => xpOf(c.block!)));
}
export { crText };

// ---------------------------------------------------------------- what players get to see

export type Health = 'healthy' | 'hurt' | 'bloodied' | 'critical' | 'down';
export const healthOf = (hp: number, max: number): Health => (hp <= 0 ? 'down' : hp >= max ? 'healthy' : hp * 4 <= max ? 'critical' : hp * 2 <= max ? 'bloodied' : 'hurt');
export interface Seen { id: string; name: string; initiative: number | null; character?: string; mine?: boolean; foe: boolean; active: boolean; health?: Health; hp?: string; ac?: number; tags: { text: string; left?: number }[]; reaction?: boolean; color?: string; image?: string; counts?: { name: string; value: number; max?: number }[] }
export interface PlayerView {
  name: string; running: boolean; round?: number; turnAt?: number; combatants: Seen[]; suggest: boolean; timer: boolean; activeFirst: boolean; stats?: Stats;
  /** waiting for this player: concentration saves of their characters */
  checks: Check[];
  /** the shown turn has passed to someone the players can't see */
  between?: boolean;
  /** seconds this turn may take */
  limit?: number;
  ffa?: boolean;
  /** who is out, the best place first */
  fallen: { id: string; name: string; place: number; mine?: boolean }[];
  /** all of this player's characters are out */
  out?: boolean;
  /** counted for everyone together */
  tallies?: { name: string; value: number; max?: number }[];
  /** my suggestions the DM hasn't answered */
  waiting: number;
}
/** The arena itself, say: it takes turns, but isn't anywhere and can't be hurt or lost from sight. */
export const isPlace = (e: Encounter, c: Combatant) => !!c.fixed && (c.block?.id ?? 'quick') === 'quick' && !c.character && !e.map?.tokens[c.id];
/** What is counted for one of them, and what they carry is worth. */
export function countsOf(e: Encounter, c: Combatant): { id: string; name: string; value: number; max?: number; show: Tally['show'] }[] {
  if (isPlace(e, c)) return [];
  const held = (e.map?.things ?? []).filter((t) => t.by === c.id && t.worth && !t.hidden);
  return [...(e.tallies ?? []).filter((t) => t.each && (c.character || c.counts?.[t.id] !== undefined)).map((t) => ({ id: t.id, name: t.name, value: c.counts?.[t.id] ?? t.from, ...(t.max !== undefined ? { max: t.max } : {}), show: t.show })), ...(held.length ? [{ id: '', name: 'Carried', value: held.reduce((n, t) => n + t.worth!, 0), show: 'all' as const }] : [])];
}
/** Built from scratch, field by field: nothing the DM keeps secret can slip through. */
export function playerView(e: Encounter, people: Record<string, Person>, s: TableSettings, me?: string, suggestions: Suggestion[] = [], sees?: (c: Combatant) => boolean): PlayerView {
  const own = (c: Combatant) => !!me && !!c.character && people[c.character]?.owner === me;
  const show = (c: Combatant) => own(c) || (!c.hidden && (e.running || s.early || !!c.character || mapShown(e)) && (!sees || sees(c) || isPlace(e, c)));
  // someone who has left the group no longer tells you exactly how they are
  const team = (c: Combatant) => (e.map ? teamOf(e.map, c) : '');
  const allied = (c: Combatant) => own(c) || (!e.ffa && (!mapShown(e) || !me)) || e.combatants.some((x) => own(x) && !!team(x) && team(x) === team(c));
  const seen = e.combatants.filter((c) => show(c) && !(e.running && c.out));
  let active = e.active;
  let between = false;
  if (active && !seen.some((c) => c.id === active)) {
    between = true;
    const at = e.combatants.findIndex((c) => c.id === active);
    active = null;
    for (let i = 1; i <= e.combatants.length; i++) { const c = e.combatants[(at - i + e.combatants.length * 2) % e.combatants.length]; if (seen.includes(c)) { active = c.id; break; } }
  }
  const limit = between ? 0 : limitOf(e, s);
  const ours = e.combatants.filter(own);
  const all = (e.tallies ?? []).filter((t) => !t.each && t.show === 'all').map((t) => ({ name: t.name, value: t.value, ...(t.max !== undefined ? { max: t.max } : {}) }));
  return {
    ...(all.length ? { tallies: all } : {}),
    fallen: fallen(e).map((c) => ({ id: c.id, name: nameOf(c, people), place: c.ko!, ...(own(c) ? { mine: true } : {}) })), ...(ours.length && ours.every((c) => c.ko) ? { out: true } : {}), ...(e.ffa ? { ffa: true } : {}), ...(limit ? { limit } : {}),
    name: e.running ? '' : mapShown(e) ? 'Exploring' : e.stats ? 'The fight is over' : 'Getting ready', running: e.running, ...(s.round && e.running ? { round: e.round } : {}), ...((s.timer || limit) && e.running ? { turnAt: e.turnAt } : {}), suggest: s.suggest && e.running, timer: s.timer, activeFirst: s.activeFirst, ...(between ? { between } : {}),
    ...(e.stats && s.stats === 'all' ? { stats: e.stats } : {}), waiting: suggestions.filter((x) => x.by === me).length,
    checks: me ? checksOf(e, people).filter((k) => { const c = e.combatants.find((x) => x.id === k.who); return c?.character && people[c.character]?.owner === me; }) : [],
    combatants: seen.map((c): Seen => {
      const p = c.character ? people[c.character] : undefined;
      const [hp, max, temp] = p ? [p.hp, p.max, p.temp] : [c.hp, c.max, c.temp];
      const mine = !!p && p.owner === me;
      const counts = countsOf(e, c).filter((t) => t.show === 'all' || (t.show === 'own' && mine)).map(({ show: _, id: __, ...t }) => t);
      const how = isPlace(e, c) ? 'none' : p ? (mine ? 'exact' : s.playerHp === 'exact' && !allied(c) ? 'words' : s.playerHp) : s.monsterHp;
      return {
        id: c.id, name: nameOf(c, people), initiative: c.initiative, foe: c.side === 'foe', active: c.id === active, ...(c.character ? { character: c.character } : {}), ...(mine ? { mine } : {}), ...(counts.length ? { counts } : {}),
        ...(how === 'exact' ? { hp: `${hp}${temp ? `+${temp}` : ''}/${max}`, health: healthOf(hp, max) } : how === 'taken' ? { hp: hp >= max ? '0' : `−${max - hp}` } : how === 'words' ? { health: healthOf(hp, max) } : {}),
        ...(p && (mine || c.showAc) ? { ac: p.ac } : c.showAc && c.block ? { ac: c.block.ac } : {}),
        tags: tagsOf(c, p).filter((t) => !t.hidden).map((t) => ({ text: t.text, ...(t.left !== undefined ? { left: t.left } : {}) })),
        ...(s.reactions && c.reaction ? { reaction: true } : {}), ...(s.colors && c.color ? { color: c.color } : {}), ...(s.pictures && c.image ? { image: c.image } : {}),
      };
    }),
  };
}
