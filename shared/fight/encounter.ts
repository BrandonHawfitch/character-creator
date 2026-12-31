/** A fight and everyone in it, as it is saved, and what it needs to know about a character. */
import * as K from '../combat.ts';
import { isCondition } from '../conditions.ts';
import { type BattleMap, bodies, sharing, sizeOf } from '../map/index.ts';
import { type Difficulty, difficulty, xpOf } from '../monsters.ts';
import type { Character, Edition, Monster, Sheet } from '../types.ts';

export type Until = 'start' | 'end';

/** A condition or a note on a combatant, which may end by itself. */
export interface Tag {
  id: string;
  text: string;
  hidden?: boolean;
  /** ends at the start or end of this combatant's turn, after so many of them */ of?: string;
  until?: Until;
  left?: number;
  /** the round in which it ran out: kept a while so a turn can be taken back */ over?: number;
}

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
  hp: number;
  max: number;
  temp: number;
  tags: Tag[];
  concentration?: string;
  reaction?: boolean;
  used: Record<string, number>;
  hidden?: boolean;
  showAc?: boolean;
  /** here, but not taking part in the fight that is on */
  out?: boolean;
  /** kept ready outside the fight, until the DM brings it in */
  reserve?: boolean;
  /** always acts on this initiative: it is never rolled, and loses ties */
  fixed?: boolean;
  /** knocked out, in this place */
  ko?: number;
  /** got there instead of being knocked out: `ko` then counts from the front */ won?: true;
  color?: string;
  notes?: string;
  image?: string;
  /** the profiles of the players who run this one: a monster, a companion. Several share it */
  players?: string[];
  /** called by a character's spell: whose, and which of what they called */
  summon?: {
    by: string;
    id: string;
    /** acts right after them, on their initiative */ follows?: true;
    /** has turned on them, so it stays when the spell is over */ loose?: true;
  };
  /** by the tally's id */
  counts?: Record<string, number>;
  /** the last round in which ending a turn somewhere counted, so that it counts once */
  scored?: number;
  /** the same for beginning a turn somewhere */
  held?: number;
  rounds: number;
  ms: number;
}

/** Something being counted, once for the whole fight or for each one in it. */
export interface Tally {
  id: string;
  name: string;
  each?: boolean;
  value: number;
  /** where it begins, and goes back to */ from: number;
  max?: number;
  /** who may see it */ show: 'all' | 'own' | 'dm';
}

/** Something the audience can do: those who are out, or anyone else the DM lets watch and take part. */
export interface Favor {
  id: string;
  name: string;
  text: string;
  /** what they choose with it */ on: 'who' | 'square' | 'none';
  /** put on whoever is chosen, until the end of their next turn */ tag?: string;
  /** put down on the square that is chosen */ thing?: { name: string; color: string; heals?: string };
}
export interface Vote {
  favor: string;
  who?: string;
  at?: [number, number];
}
/** Once a round the audience agrees on a favor. They vote on their own devices, and the DM carries it out. */
export interface Audience {
  favors: Favor[];
  /** neither the same favor nor the same creature twice in a row */ fresh?: boolean;
  /** by profile */ votes: Record<string, Vote>;
  /** what came of it last */ last?: Vote & { round: number; name: string };
}

/** A concentration save waiting to be made. */
export interface Check {
  id: string;
  who: string;
  dc: number;
  spell: string;
}

export interface Suggestion {
  id: string;
  from: string;
  by: string;
  targets: string[];
  kind: 'damage' | 'heal' | 'tag';
  amount?: number;
  text?: string;
}

export interface Stats {
  rounds: number;
  ms: number;
  dm: number;
  people: { name: string; rounds: number; ms: number }[];
}

export interface Encounter {
  format: 'loreforge.encounter';
  version: 1;
  id: string;
  rev: number;
  edition: Edition;
  name: string;
  folder?: string;
  notes?: string;
  created: string;
  updated: string;
  running: boolean;
  round: number;
  active: string | null;
  /** when this turn and this fight began, in ms */
  turnAt?: number;
  ms: number;
  dmMs: number;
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
  /** seconds a turn may take here, when it isn't as usual; 0 for no limit */
  limit?: number;
  audience?: Audience;
  tallies?: Tally[];
  /** what characters called that the DM leaves out of this one */
  passed?: string[];
}

type HpShown = 'words' | 'taken' | 'exact' | 'none';

export interface TableSettings {
  monsterHp: HpShown;
  playerHp: HpShown;
  /** players see the monsters before the fight starts */
  early: boolean;
  suggest: boolean;
  round: boolean;
  timer: boolean;
  reactions: boolean;
  colors: boolean;
  pictures: boolean;
  /** the list starts with whoever's turn it is */
  activeFirst: boolean;
  hpFrom: 'average' | 'rolled';
  negative: boolean;
  concentration: boolean;
  skipDown: boolean;
  group: 'none' | 'name' | 'sides';
  reroll: boolean;
  stats: 'none' | 'dm' | 'all';
  /** seconds a character's turn may take; 0 for as long as they like */
  limit: number;
  /** what someone who is out sees of the map */
  watch: 'all' | 'table';
  /** feet within which an invisible creature that isn't hiding is noticed; 0 for never */
  ears: number;
  /** whoever hides is told who sees them, instead of only what they could tell by themselves */
  tellSeen: boolean;
}

export const SETTINGS: TableSettings = {
  monsterHp: 'words',
  playerHp: 'exact',
  early: false,
  suggest: true,
  round: true,
  timer: false,
  reactions: true,
  colors: true,
  pictures: true,
  activeFirst: false,
  hpFrom: 'average',
  negative: false,
  concentration: true,
  skipDown: true,
  group: 'none',
  reroll: false,
  stats: 'dm',
  limit: 0,
  watch: 'all',
  ears: 30,
  tellSeen: false,
};

export const newEncounter = (id: string, name: string, edition: Edition): Encounter => {
  const at = new Date().toISOString();
  return {
    format: 'loreforge.encounter',
    version: 1,
    id,
    rev: 0,
    edition,
    name,
    created: at,
    updated: at,
    running: false,
    round: 0,
    active: null,
    ms: 0,
    dmMs: 0,
    combatants: [],
    checks: [],
    log: [],
  };
};

/** What the fight needs to know about a character, worked out from their sheet. */
export interface Person {
  id: string;
  name: string;
  owner: string;
  edition: Edition;
  line: string;
  level: number;
  hp: number;
  max: number;
  temp: number;
  ac: number;
  init: number;
  adv: boolean;
  speed: number;
  /** other ways to get about, in feet */ fly?: number;
  swim?: number;
  /** their Strength score, for jumping */ str?: number;
  conditions: string[];
  exhaustion: number;
  concentration: string | null;
  death: { success: number; fail: number };
  inspiration: boolean;
  saves: Record<string, number>;
  skills: Record<string, number>;
  checks: Record<string, number>;
  /** rolls that always have advantage or disadvantage */ lean: Record<string, 'adv' | 'dis'>;
  passive: Record<'perception' | 'insight' | 'investigation', number>;
  dcs: { name: string; dc: number; attack: number }[];
  senses: string;
  defenses: string;
  languages: string;
  slots: { level: number | 'pact'; left: number; max: number }[];
  resources: { name: string; left: number; max: number }[];
  hitDice: { left: number; max: number };
}

export function personOf(c: Character, s: Sheet): Person {
  const passive = (k: string) => {
    const x = s.skills[k];
    const adv = !!x.adv?.some((a) => !a.includes(': '));
    const dis = !!x.dis?.some((a) => !a.includes(': '));
    return 10 + x.value + (adv === dis ? 0 : adv ? 5 : -5);
  };
  const always = (l?: string[]) => !!l?.some((x) => !x.includes(': '));
  return {
    id: c.id,
    name: c.name || 'Unnamed',
    owner: c.ownerId,
    edition: c.edition,
    level: s.level,
    line: s.classes.map((k) => `${k.name} ${k.level}`).join(', '),
    hp: K.currentHp(c, s),
    max: s.hp.value,
    temp: c.play.temp,
    ac: s.ac.value,
    init: s.initiative.value,
    adv: s.advantages.some((a) => a.on === 'initiative' && !a.dis) || always((s.initiative as { adv?: string[] }).adv),
    speed: s.speed.value,
    ...(s.speeds.fly ? { fly: s.speeds.fly } : {}),
    ...(s.speeds.swim ? { swim: s.speeds.swim } : {}),
    str: s.scores.str.value,
    conditions: c.play.conditions,
    exhaustion: c.play.exhaustion,
    concentration: c.play.concentration?.name ?? null,
    death: c.play.death,
    inspiration: c.play.inspiration,
    saves: Object.fromEntries(Object.entries(s.saves).map(([k, v]) => [k, v.value])),
    skills: Object.fromEntries(Object.entries(s.skills).map(([k, v]) => [k, v.value])),
    checks: { ...s.mods },
    lean: Object.fromEntries(
      [...Object.entries(s.skills), ...Object.entries(s.saves).map(([k, v]) => [`save.${k}`, v] as const)].flatMap(
        ([k, v]) => {
          const [up, down] = [always(v.adv), always(v.dis)];
          return up === down ? [] : [[k, up ? ('adv' as const) : ('dis' as const)]];
        },
      ),
    ),
    passive: { perception: s.passive.value, insight: passive('insight'), investigation: passive('investigation') },
    dcs: s.casters.map((k) => ({ name: k.name, dc: k.dc.value, attack: k.attack.value })),
    senses: s.senses.map((x) => `${x.name} ${x.range} ft`).join(', '),
    defenses: s.defenses
      .map(
        (d) =>
          `${d.kind === 'condition' ? 'can’t be' : d.kind === 'immunity' ? 'immune to' : d.kind === 'resistance' ? 'resists' : 'vulnerable to'} ${d.value}`,
      )
      .join(', '),
    languages: s.proficiencies.language.join(', '),
    slots: [
      ...s.slots.flatMap((max, i) => (max ? [{ level: i + 1, max, left: K.slotsLeft(c, s, i + 1) }] : [])),
      ...(s.pact ? [{ level: 'pact' as const, max: s.pact.count, left: K.pactLeft(c, s) }] : []),
    ],
    resources: s.resources
      .filter((r) => r.max > 0 && r.max < 99)
      .map((r) => ({ name: r.name, max: r.max, left: r.max - (c.play.resourcesUsed[r.id] ?? 0) })),
    hitDice: (() => {
      const max = s.level;
      return { max, left: max - Object.values(c.play.hitDiceUsed).reduce((a, b) => a + b, 0) };
    })(),
  };
}

export const isDown = (c: Combatant, p?: Person) => (c.character ? (p?.hp ?? 1) : c.hp) <= 0;

export const nameOf = (c: Combatant, p?: Record<string, Person>) =>
  c.alias || (c.character && p?.[c.character]?.name) || `${c.name}${c.number ? ` ${c.number}` : ''}`;

export { isCondition };

/** Prepared, but not in the fight (yet). */
export const inReserve = (e: Encounter, c: Combatant) => !!c.reserve && (!e.running || !!c.out);

export const live = (t: Tag) => t.over === undefined;

/** What is on a combatant now. A character's conditions come from their sheet, so one the player removed is gone here too. */
export const tagsOf = (c: Combatant, p?: Person): Tag[] => [
  ...(p?.conditions ?? [])
    .filter((x) => !c.tags.some((t) => live(t) && t.text === x))
    .map((text) => ({ id: `sheet:${text}`, text })),
  ...c.tags.filter((t) => live(t) && !(p && isCondition(t.text) && !p.conditions.includes(t.text))),
];

/** Concentration saves that still matter. */
export const checksOf = (e: Encounter, people: Record<string, Person>) =>
  e.checks.filter((k) => {
    const c = e.combatants.find((x) => x.id === k.who);
    return c && (c.character ? people[c.character]?.concentration : c.concentration) === k.spell;
  });

/** How a contest stands: whoever finished comes first, and whoever was knocked out last did best of the rest. Those who fell together share a place. */
export const fallen = (e: Encounter) => e.combatants.filter((c) => c.ko && c.character).sort((a, b) => a.ko! - b.ko!);

/** Whose it is to play: the owner of a character, or the players the DM gave a creature to. */
export const runBy = (c: Combatant, people: Record<string, Person>, who?: string): boolean =>
  !!who && (c.character ? people[c.character]?.owner === who : !!c.players?.includes(who));

/** Whoever called this one, when it acts right after them. */
export const leaderOf = (e: Pick<Encounter, 'combatants'>, c: Combatant): Combatant | undefined =>
  c.summon?.follows && !c.out ? e.combatants.find((x) => x.character === c.summon!.by && !x.out) : undefined;

/** Seconds this turn may take, for a player's turn only. */
export const limitOf = (e: Encounter, s: TableSettings) => {
  const c = e.running ? e.combatants.find((x) => x.id === e.active) : undefined;
  const most = e.limit ?? s.limit;
  return most && (c?.character || c?.players?.length) ? most + (e.more ?? 0) : 0;
};

/** The players all of whose characters are out of the fight. */
export function watchers(e: Encounter, people: Record<string, Person>): string[] {
  const own = new Map<string, boolean>();
  for (const c of e.combatants) {
    const o = c.character && people[c.character]?.owner;
    if (o) own.set(o, (own.get(o) ?? true) && !!c.ko);
  }
  return [...own].flatMap(([id, out]) => (out ? [id] : []));
}

/** Why the audience can't do this now; nothing when they can. */
export function notNow(a: Audience, v: Vote): string | undefined {
  const f = a.favors.find((x) => x.id === v.favor);
  if (!f) return 'That isn’t one of the choices any more.';
  if (f.on === 'who' && !v.who) return 'Choose who it is for.';
  if (f.on === 'square' && !v.at) return 'Choose a square.';
  if (!a.fresh || !a.last) return undefined;
  if (a.last.favor === f.id) return 'It can’t be the same as last time.';
  if (v.who && a.last.who === v.who) return 'It can’t be for the same creature twice in a row.';
  return undefined;
}

/** Whoever's turn it is can't end it in someone else's space. */
export function stuck(e: Encounter, people: Record<string, Person>): string | undefined {
  const c = e.combatants.find((x) => x.id === e.active);
  const t = c && e.map && !e.map.off ? e.map.tokens[c.id] : undefined;
  if (!c || !t || !t.path?.length) return undefined;
  const other = sharing(
    { id: c.id, x: t.x, y: t.y, size: sizeOf(c, t), foe: false },
    bodies({ combatants: e.combatants, map: e.map! }, people),
  );
  return other && 'You can’t stop in someone else’s space. Take a step or undo one.';
}

/** Who really goes after this turn, seen or not. */
export function upNext(e: Encounter, people: Record<string, Person>, s: TableSettings): Combatant | undefined {
  const at = e.combatants.findIndex((c) => c.id === e.active);
  if (!e.running || at < 0) return undefined;
  return [...e.combatants.slice(at + 1), ...e.combatants.slice(0, at)].find(
    (c) => c.initiative !== null && !c.out && !(s.skipDown && !c.character && isDown(c, people[c.character ?? ''])),
  );
}

export function howHard(e: Encounter, people: Record<string, Person>): Difficulty {
  const levels = e.combatants.filter((c) => c.character && people[c.character]).map((c) => people[c.character!].level);
  return difficulty(
    e.edition,
    levels,
    e.combatants.filter((c) => c.block && c.side === 'foe' && !inReserve(e, c)).map((c) => xpOf(c.block!)),
  );
}

/** A lair or a trap, say: it takes turns, but isn't anywhere and can't be hurt or lost from sight. */
export const isPlace = (e: Encounter, c: Combatant) =>
  !!c.fixed && (c.block?.id ?? 'quick') === 'quick' && !c.character && !e.map?.tokens[c.id];

/** What is counted for one of them, and what they carry is worth. */
export function countsOf(
  e: Encounter,
  c: Combatant,
): { id: string; name: string; value: number; max?: number; show: Tally['show'] }[] {
  if (isPlace(e, c)) return [];
  const held = (e.map?.things ?? []).filter((t) => t.by === c.id && t.worth && !t.hidden);
  return [
    ...(e.tallies ?? [])
      .filter((t) => t.each && (c.character || c.counts?.[t.id] !== undefined))
      .map((t) => ({
        id: t.id,
        name: t.name,
        value: c.counts?.[t.id] ?? t.from,
        ...(t.max !== undefined ? { max: t.max } : {}),
        show: t.show,
      })),
    ...(held.length
      ? [{ id: '', name: 'Carried', value: held.reduce((n, t) => n + t.worth!, 0), show: 'all' as const }]
      : []),
  ];
}
