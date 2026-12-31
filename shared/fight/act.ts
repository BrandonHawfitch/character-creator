/** Running a fight. Every change is one action applied to the whole encounter, so the server can apply them in order whoever sends them. */
import { stow } from '../supplies.ts';
import * as K from '../combat.ts';
import {
  type Audience,
  type Combatant,
  type Encounter,
  isCondition,
  isDown,
  leaderOf,
  live,
  nameOf,
  notNow,
  type Person,
  type TableSettings,
  type Tag,
  type Tally,
  type Until,
  type Vote,
} from './encounter.ts';
import {
  actMap,
  begun,
  inside,
  listenFor,
  type MapOp,
  hasTag,
  mapShown,
  newRound,
  NoMove,
  over,
  type Part,
  remember,
  rested,
  restore,
  rivalsIn,
  spread,
  standsIn,
  tidy,
} from '../map/index.ts';
import { initOf, usesOf } from '../monsters.ts';
import { ordinal } from '../util.ts';

import type { Character, Monster, Sheet } from '../types.ts';

// ---------------------------------------------------------------- actions

export type HpKind = 'damage' | 'heal' | 'temp';

export type Op =
  | {
      do: 'add-monsters';
      block: Monster;
      qty: number;
      hp?: 'average' | 'rolled' | 'max' | 'minion';
      hidden?: boolean;
      side?: Combatant['side'];
      /** who runs it */ players?: string[];
      reserve?: boolean;
      /** only from the server: what a character called, and the hit points each has left */
      summon?: Combatant['summon'];
      left?: number[];
    }
  | {
      /** only from the server: some are gone with their spell, others turn on whoever called them */
      do: 'unsummon';
      gone: string[];
      loose: string[];
    }
  | { /** only from the server */ do: 'pass'; id: string; on: boolean }
  | { do: 'add-characters'; ids: string[] }
  | {
      do: 'add-quick';
      name: string;
      hp: number;
      ac: number;
      init: number;
      side: Combatant['side'];
      qty?: number;
      /** the number is the initiative itself, not a bonus */ exact?: boolean;
    }
  | { do: 'ffa'; on: boolean }
  | { do: 'knock-out'; ids: string[] }
  | { /** they reached the goal of a race: out of it, with the best place left */ do: 'finish'; ids: string[] }
  | { do: 'more-time'; seconds: number }
  | { /** seconds for a turn in this fight; null for as usual */ do: 'limit'; seconds: number | null }
  | { do: 'audience'; put: Pick<Audience, 'favors' | 'fresh'> | null }
  | { /** from their own device */ do: 'vote'; by: string; vote: Vote | null }
  | { do: 'favor'; vote: Vote }
  | { do: 'add-from'; combatants: Combatant[] }
  | { do: 'remove'; ids: string[] }
  | { do: 'duplicate'; ids: string[] }
  | { do: 'clean' }
  | { do: 'clear' }
  | {
      do: 'reset';
      /** the map stays as it is unless told otherwise */ map?: { to: 'start' | 'fight'; what: Part[] };
      /** players stop seeing the map */ close?: boolean;
    }
  | { do: 'start'; rolls?: Record<string, number>; /** who stays out of it */ out?: string[] }
  | { do: 'fight'; ids: string[]; on: boolean; /** out of the way entirely, for later */ reserve?: boolean }
  | { /** ready for another fight */ do: 'restore'; ids: string[] }
  | { do: 'end' }
  | { do: 'next' }
  | { do: 'previous' }
  | { do: 'turn'; id: string }
  | { do: 'initiative'; set: Record<string, number | null> }
  | { do: 'roll-initiative'; ids?: string[] }
  | { do: 'link'; ids: string[] }
  | { do: 'unlink'; ids: string[] }
  | { do: 'move'; id: string; by: 1 | -1 }
  | { do: 'hp'; ids: string[]; kind: HpKind; amount: number; half?: string[]; from?: string }
  | { do: 'set-hp'; id: string; hp?: number; max?: number }
  | { do: 'tag'; ids: string[]; text: string; hidden?: boolean; of?: string; until?: Until; left?: number }
  | { do: 'untag'; id: string; tag: string }
  | { do: 'uncondition'; id: string; text: string }
  | { do: 'concentrate'; id: string; on: string }
  | { do: 'check'; id: string; kept: boolean }
  | { do: 'use'; id: string; key: string; by: number }
  | { do: 'exhaustion'; id: string; by: number }
  | {
      do: 'set';
      ids: string[];
      put: Partial<
        Pick<
          Combatant,
          'alias' | 'side' | 'hidden' | 'showAc' | 'reaction' | 'color' | 'notes' | 'image' | 'players' | 'reserve'
        >
      >;
    }
  | { do: 'block'; id: string; block: Monster }
  | { do: 'about'; name?: string; folder?: string; notes?: string }
  | { /** adds one, or changes the one with this id */ do: 'tally'; put: Omit<Tally, 'value'> & { value?: number } }
  | { do: 'tally-off'; id: string }
  | { do: 'count'; id: string; /** for a tally of each one */ ids?: string[]; by?: number; to?: number }
  | { do: 'restore-party' }
  | { do: 'say'; text: string }
  | { do: 'map'; map: MapOp };

export interface World {
  people: Record<string, Person>;
  settings: TableSettings;
  id: () => string;
  d: (sides: number) => number;
  now: () => number;
}

export type CharChange = (c: Character, s: Sheet) => Character;

interface Outcome {
  e: Encounter;
  chars: { id: string; f: CharChange }[];
  /** worth telling whoever did it */ notes: string[];
}

const initBonus = (c: Combatant, w: Pick<World, 'people'>) =>
  c.character ? (w.people[c.character]?.init ?? 0) : c.block ? initOf(c.block) : 0;

const dexOf = (c: Combatant, w: World) => (c.fixed ? -999 : initBonus(c, w));

/** Whatever acts right after its caster stands there, with the same initiative. */
function trail(e: Encounter): Encounter {
  const after = new Map<string, Combatant[]>();
  for (const c of e.combatants) {
    const lead = leaderOf(e, c);
    if (!lead) continue;
    const put = { ...c, group: undefined, initiative: lead.initiative };
    after.set(lead.id, [...(after.get(lead.id) ?? []), put]);
  }
  if (!after.size) return e;
  const list = e.combatants.flatMap((c) => (leaderOf(e, c) ? [] : [c, ...(after.get(c.id) ?? [])]));
  const same = list.every((c, i) => {
    const x = e.combatants[i];
    return x.id === c.id && x.initiative === c.initiative && x.group === c.group;
  });
  return same ? e : { ...e, combatants: list };
}

/** Highest first; ties go to the higher bonus when the fight starts, and afterwards stay as the DM left them. Linked combatants stay together. */
function sort(e: Encounter, w: World, ties = false): Encounter {
  const place = new Map(e.combatants.map((c, i) => [c.id, i]));
  const lead = (c: Combatant) =>
    c.group ? Math.max(...e.combatants.filter((x) => x.group === c.group).map((x) => dexOf(x, w))) : dexOf(c, w);
  const first = (c: Combatant) =>
    c.group
      ? Math.min(...e.combatants.filter((x) => x.group === c.group).map((x) => place.get(x.id)!))
      : place.get(c.id)!;
  return trail({
    ...e,
    combatants: [...e.combatants].sort(
      (a, b) =>
        (b.initiative ?? -999) - (a.initiative ?? -999) ||
        (ties ? lead(b) - lead(a) : 0) ||
        first(a) - first(b) ||
        place.get(a.id)! - place.get(b.id)!,
    ),
  });
}

function numbered(list: Combatant[], name: string): number {
  return list.reduce((n, c) => (c.name === name && c.block ? Math.max(n, c.number ?? 1) : n), 0);
}

function rollExpr(expr: string, d: World['d']): number {
  let n = 0;
  for (const m of expr.replace(/[−–]/g, '-').matchAll(/([+-]?)\s*(?:(\d+)d(\d+)|(\d+))/g)) {
    const v = m[2]
      ? Array.from({ length: Number(m[2]) }, () => d(Number(m[3]))).reduce((a, b) => a + b, 0)
      : Number(m[4]);
    n += m[1] === '-' ? -v : v;
  }
  return n;
}

export function act(was: Encounter, op: Op, w: World): Outcome {
  let e = was;
  const chars: Outcome['chars'] = [];
  const notes: string[] = [];
  const by = (id: string) => e.combatants.find((c) => c.id === id);
  const put = (id: string, f: (c: Combatant) => Combatant) => {
    e = { ...e, combatants: e.combatants.map((c) => (c.id === id ? f(c) : c)) };
  };
  const say = (text: string) => {
    e = { ...e, log: [{ at: new Date(w.now()).toISOString(), text }, ...e.log].slice(0, 300) };
  };
  const nm = (c: Combatant) => nameOf(c, w.people);
  const person = (c: Combatant) => (c.character ? w.people[c.character] : undefined);
  const names = (ids: string[]) =>
    ids
      .map(by)
      .filter((c) => !!c)
      .map((c) => nm(c!))
      .join(', ');
  const joining = () => {
    if (w.settings.group === 'none') return;
    const seen = new Map<string, string>();
    e = {
      ...e,
      combatants: e.combatants.map((c) => {
        if (c.fixed || leaderOf(e, c)) return c;
        if (c.group) {
          if (!c.character) seen.set(w.settings.group === 'sides' ? c.side : c.name, c.group);
          return c;
        }
        const key = w.settings.group === 'sides' ? c.side : c.character ? '' : c.name;
        if (!key) return c;
        const g = seen.get(key) ?? w.id();
        seen.set(key, g);
        return { ...c, group: g };
      }),
    };
  };
  const setInit = (id: string, n: number | null) => {
    const g = by(id)?.group;
    e = {
      ...e,
      combatants: e.combatants.map((c) => (c.id === id || (g && c.group === g) ? { ...c, initiative: n } : c)),
    };
  };
  /** From now on it has its own place in the order. */
  const free = (id: string) => {
    const s = by(id)?.summon;
    if (s?.follows) put(id, (c) => ({ ...c, summon: { ...s, follows: undefined } }));
  };
  const roll = (c: Combatant) => {
    const p = person(c);
    const a = w.d(20);
    return (p?.adv ? Math.max(a, w.d(20)) : a) + initBonus(c, w);
  };
  const rollFor = (list: Combatant[]) => {
    const done = new Set<string>();
    for (const c of list) {
      if ((c.fixed && c.initiative !== null) || (c.group && done.has(c.group)) || leaderOf(e, c)) continue;
      if (c.group) done.add(c.group);
      setInit(c.id, roll(c));
    }
  };
  /** Someone who joins a running fight has a place in it at once. */
  const enter = (list: Combatant[]) => {
    e = { ...e, combatants: [...e.combatants, ...list] };
    joining();
    if (e.running)
      for (const c of list) {
        const now = by(c.id)!;
        if (now.initiative !== null || leaderOf(e, now)) continue;
        const mate = now.group && e.combatants.find((x) => x.group === now.group && x.initiative !== null);
        setInit(c.id, mate ? mate.initiative : roll(now));
      }
    if (e.running) {
      e = sort(e, w);
      for (const c of list) ready(c);
    }
  };
  const fresh = (x: Partial<Combatant> & { name: string }): Combatant => ({
    id: w.id(),
    side: 'foe',
    initiative: null,
    hp: 0,
    max: 0,
    temp: 0,
    tags: [],
    used: {},
    rounds: 0,
    ms: 0,
    ...x,
  });
  const charDo = (c: Combatant, f: CharChange) => {
    if (c.character) chars.push({ id: c.character, f });
  };
  const ends = (c: Combatant, t: Tag) => {
    const x = isCondition(t.text);
    if (x && c.character) charDo(c, (ch) => (ch.play.conditions.includes(x) ? K.toggleCondition(ch, x) : ch));
  };
  /** Counts timers down (or back up, taking a turn back). */
  const tick = (of: string, until: Until, back = false) => {
    for (const c of e.combatants)
      for (const t of c.tags) {
        if (t.of !== of || t.until !== until || t.left === undefined || (!back && !live(t))) continue;
        const left = t.left + (back ? 1 : -1);
        if (!back && left <= 0) {
          say(`${t.text} ended on ${nm(c)}.`);
          notes.push(`${t.text} ended on ${nm(c)}.`);
          ends(c, t);
        }
        if (back && !live(t) && left > 0) {
          const x = isCondition(t.text);
          if (x) charDo(c, (ch) => (ch.play.conditions.includes(x) ? ch : K.toggleCondition(ch, x)));
        }
        put(c.id, (y) => ({
          ...y,
          tags: y.tags.map((z) => (z.id === t.id ? { ...z, left, over: left <= 0 ? e.round : undefined } : z)),
        }));
      }
  };
  /** Adds the time since the turn began to whoever had it. */
  const clock = () => {
    const now = w.now();
    const ms = e.turnAt ? Math.max(0, now - e.turnAt) : 0;
    const c = e.active ? by(e.active) : undefined;
    e = { ...e, ms: e.ms + ms, dmMs: e.dmMs + (c?.character || c?.players?.length ? 0 : ms), turnAt: now };
    if (c) put(c.id, (x) => ({ ...x, ms: x.ms + ms }));
  };
  const begin = (id: string, counting = true) => {
    e = { ...e, active: id, more: undefined };
    const c = by(id)!;
    if (counting) {
      tick(id, 'start');
      put(id, (x) => ({ ...x, rounds: x.rounds + 1 }));
    }
    const used = { ...by(id)!.used };
    if (used.legendary) delete used.legendary;
    if (c.block && counting && !isDown(c))
      for (const u of usesOf(c.block))
        if (u.per === 'recharge' && used[u.key]) {
          const r = w.d(6);
          const ok = r >= (u.on ?? 6);
          if (ok) delete used[u.key];
          const t = `${nm(c)}: ${u.name} ${ok ? 'recharged' : 'didn’t recharge'} (rolled ${r}).`;
          say(t);
          notes.push(t);
        }
    put(id, (x) => ({ ...x, reaction: undefined, used }));
    const round = e.round;
    if (e.map) e = { ...e, map: rested(e.map, id) };
    charDo(c, (ch, s) => {
      const n = ch.play.turn ? K.nextTurn(ch, s.buffs) : K.startTurns(ch);
      return { ...n, play: { ...n.play, turn: { round, action: false, bonus: false, reaction: false } } };
    });
  };
  /** Everyone's sheet follows the turns from the start, not only from their own first turn. */
  const ready = (c: Combatant) => {
    const round = e.round;
    charDo(c, (ch) => {
      const n = ch.play.turn ? ch : K.startTurns(ch);
      return { ...n, play: { ...n.play, turn: { round, action: false, bonus: false, reaction: false } } };
    });
  };
  const inIt = () => e.combatants.filter((c) => !c.out);
  const skip = (c: Combatant) => !!c.out || (w.settings.skipDown && !c.character && isDown(c));
  const step = () => {
    const list = e.combatants;
    const at = list.findIndex((c) => c.id === e.active);
    for (let i = 1; i <= list.length; i++) {
      const j = at + i;
      const c = list[j % list.length];
      if (!skip(c)) return { c, wraps: j >= list.length };
    }
    // everyone else is down: whoever follows gets the turn anyway
    for (let i = 1; i <= list.length; i++) {
      const j = at + i;
      const c = list[j % list.length];
      if (!c.out) return { c, wraps: j >= list.length };
    }
    return { c: list[Math.max(0, at)], wraps: true };
  };
  const bound = (t: Tally, n: number) => Math.max(-9999, Math.min(t.max ?? 9999, n));
  /** Ending a turn in the right place counts, or beginning one there: having held it for a whole round. */
  const scoreHere = (id: string, when: 'start' | 'end') => {
    const c = by(id);
    const map = e.map;
    const done = when === 'start' ? 'held' : 'scored';
    if (!c || !map || map.off || c.out || c[done] === e.round || isDown(c)) return;
    for (const a of map.areas ?? []) {
      const t = a.gives && e.tallies?.find((x) => x.id === a.gives!.counter);
      if (!a.gives || !t || (a.gives.start ? 'start' : 'end') !== when || !standsIn(map, a, c)) continue;
      const n = rivalsIn({ combatants: e.combatants, map, ffa: e.ffa }, w.people, a, id).length
        ? a.gives.shared
        : a.gives.alone;
      if (!n) continue;
      if (t.each)
        put(id, (x) => ({
          ...x,
          [done]: e.round,
          counts: { ...x.counts, [t.id]: bound(t, (x.counts?.[t.id] ?? t.from) + n) },
        }));
      else {
        put(id, (x) => ({ ...x, [done]: e.round }));
        e = { ...e, tallies: e.tallies!.map((x) => (x.id === t.id ? { ...x, value: bound(x, x.value + n) } : x)) };
      }
      say(
        `${nm(c)} ${when === 'start' ? 'began' : 'ended'} their turn in ${a.name}: ${n > 0 ? '+' : '−'}${Math.abs(n)} ${t.name}.`,
      );
    }
  };
  /** The floor goes on falling at the top of a round. */
  const floorFalls = () => {
    const r = e.map && !e.map.off ? newRound(e.map, e.round, w.d) : undefined;
    if (!r) return;
    e = { ...e, map: r.map };
    const t = [
      r.fell && `${r.fell} tile${r.fell === 1 ? '' : 's'} fell`,
      r.warned && `${r.warned} ${r.warned === 1 ? 'is' : 'are'} about to`,
    ]
      .filter(Boolean)
      .join(', ');
    if (t) {
      say(`${t}.`);
      notes.push(`${t}.`);
    }
  };
  /** Someone invisible has finished moving about: do those nearby notice? */
  const listen = (id: string) => {
    if (!e.map || !mapShown({ running: e.running, map: e.map })) return;
    const map = listenFor({ combatants: e.combatants, map: e.map, ffa: e.ffa }, w.people, id, w.settings.ears);
    if (map === e.map) return;
    e = { ...e, map };
    const by_ = map.heard?.find((h) => h.who === id)?.by;
    if (!by_) return;
    const t = `${names(by_)} noticed where ${nm(by(id)!)} is.`;
    say(t);
    notes.push(t);
  };
  /** The Blink spell: at the end of each turn, half the time, they are gone until their next one. */
  const blinks = (id: string) => {
    const c = by(id);
    if (!c || c.out || isDown(c) || !hasTag(c, person(c), 'Blinking') || hasTag(c, person(c), 'Vanished')) return;
    const [die, least] = e.edition === '2024' ? [6, 4] : [20, 11];
    const r = w.d(die);
    const t = `${nm(c)} rolled ${r} for Blink and ${r >= least ? 'vanished until their next turn' : 'is still here'}.`;
    say(t);
    notes.push(t);
    if (r < least) return;
    charDo(c, (ch) => (ch.play.conditions.includes('Vanished') ? ch : K.toggleCondition(ch, 'Vanished')));
    put(id, (x) => ({
      ...x,
      tags: [...x.tags, { id: w.id(), text: 'Vanished', of: id, until: 'start', left: 1 }],
    }));
  };
  const next = () => {
    if (!e.running || !e.combatants.length) return;
    clock();
    if (e.active) listen(e.active);
    if (e.active) scoreHere(e.active, 'end');
    if (e.active) tick(e.active, 'end');
    if (e.active) blinks(e.active);
    let { c, wraps } = step();
    if (wraps) {
      e = { ...e, round: e.round + 1 };
      say(`Round ${e.round}.`);
      floorFalls();
      if (w.settings.reroll) {
        rollFor(inIt().filter((x) => !x.character));
        e = sort({ ...e, active: null }, w, true);
        c = e.combatants.find((x) => !skip(x)) ?? inIt()[0] ?? c;
        say('Monsters rerolled initiative.');
      }
      // timers that ran out more than a round ago can't be taken back any more
      e = {
        ...e,
        combatants: e.combatants.map((x) => ({
          ...x,
          tags: x.tags.filter((t) => t.over === undefined || t.over >= e.round - 1),
        })),
      };
    }
    begin(c.id);
    scoreHere(c.id, 'start');
  };
  /** Before someone leaves: their timers move to whoever follows, and so does the turn. */
  const leave = (ids: string[]) => {
    const gone = new Set(ids);
    if (!e.combatants.some((c) => gone.has(c.id))) return;
    // with nobody left to fight, the fight is over
    if (e.running && !inIt().some((c) => !gone.has(c.id))) finish();
    if (e.combatants.every((c) => gone.has(c.id))) {
      e = { ...e, combatants: [], checks: [], active: null, running: false, turnAt: undefined };
      return;
    }
    const heir = (id: string) => {
      const i = e.combatants.findIndex((c) => c.id === id);
      for (let j = 1; j <= e.combatants.length; j++) {
        const c = e.combatants[(i + j) % e.combatants.length];
        if (!gone.has(c.id) && !c.out) return c.id;
      }
      return undefined;
    };
    const active = e.active && gone.has(e.active) ? e.active : null;
    const to = new Map(ids.map((id) => [id, heir(id)]));
    if (active) {
      let hop = 0;
      while (e.active && gone.has(e.active) && hop++ < 200) next();
      if (e.active && gone.has(e.active)) begin(to.get(active)!);
    }
    e = {
      ...e,
      checks: e.checks.filter((x) => !gone.has(x.who)),
      combatants: e.combatants
        .filter((c) => !gone.has(c.id))
        .map((c) => ({
          ...c,
          tags: c.tags.map((t) => (t.of && gone.has(t.of) ? { ...t, of: to.get(t.of), until: 'start' as const } : t)),
        })),
    };
  };
  const calm = (c: Combatant): Combatant => ({
    ...c,
    initiative: c.fixed ? c.initiative : null,
    out: undefined,
    reaction: undefined,
    scored: undefined,
    held: undefined,
    rounds: 0,
    ms: 0,
    tags: c.tags.filter((t) => t.left === undefined),
  });
  const stop = () => {
    if (!e.running) return;
    clock();
    for (const c of e.combatants) charDo(c, (ch) => (ch.play.turn ? K.endTurns(ch) : ch));
    e = { ...e, running: false, active: null, turnAt: undefined, checks: [] };
  };
  const finish = () => {
    if (!e.running) return;
    const rounds = e.round;
    stop();
    e = {
      ...e,
      stats: {
        rounds,
        ms: e.ms,
        dm: e.dmMs,
        people: e.combatants.filter((c) => c.character).map((c) => ({ name: nm(c), rounds: c.rounds, ms: c.ms })),
      },
      combatants: e.combatants.map(calm),
      ...(e.map ? { map: over(e.map) } : {}),
    };
    say(`The fight ended after ${rounds} round${rounds === 1 ? '' : 's'}.`);
  };

  switch (op.do) {
    case 'add-monsters': {
      const m = op.block;
      const mode = op.hp ?? w.settings.hpFrom;
      let n = numbered(e.combatants, m.name);
      const many = op.qty > 1 || n > 0;
      if (n > 0)
        e = {
          ...e,
          combatants: e.combatants.map((c) => (c.name === m.name && c.block && !c.number ? { ...c, number: 1 } : c)),
        };
      const top = m.hpDice ? rollExpr(m.hpDice, (x) => x) : m.hp;
      const flock = op.summon && !op.summon.follows && op.qty > 1 ? w.id() : undefined;
      const caller = op.summon && e.combatants.find((c) => c.character === op.summon!.by);
      const had = new Set(e.combatants.map((c) => c.id));
      enter(
        Array.from({ length: Math.min(50, Math.max(1, op.qty)) }, (_, i) => {
          const max = Math.max(
            1,
            mode === 'minion'
              ? 1
              : mode === 'max'
                ? top
                : mode === 'rolled' && m.hpDice
                  ? rollExpr(m.hpDice, w.d)
                  : m.hp,
          );
          return fresh({
            name: m.name,
            number: many ? ++n : undefined,
            block: m,
            hp: Math.max(1, Math.min(max, op.left?.[i] ?? max)),
            max,
            side: op.side ?? 'foe',
            hidden: op.hidden || undefined,
            image: m.image,
            ...(op.reserve ? { reserve: true, ...(e.running ? { out: true } : {}) } : {}),
            ...(op.players?.length ? { players: [...new Set(op.players)] } : {}),
            ...(op.summon ? { summon: op.summon } : {}),
            ...(flock ? { group: flock } : {}),
          });
        }),
      );
      say(
        caller
          ? `${nm(caller)} called ${m.name}${op.qty > 1 ? ` ×${op.qty}` : ''}.`
          : `Added ${m.name}${op.qty > 1 ? ` ×${op.qty}` : ''}.`,
      );
      if (caller && e.map) {
        const come = e.combatants.filter((c) => !had.has(c.id)).map((c) => c.id);
        const team = e.map.teams[caller.id];
        const at = e.map.tokens[caller.id];
        const scene = { combatants: e.combatants, map: e.map, ffa: e.ffa };
        const spots = at ? spread(scene, w.people, come, at.x, at.y) : {};
        e = {
          ...e,
          map: {
            ...e.map,
            ...(team === undefined
              ? {}
              : { teams: { ...e.map.teams, ...Object.fromEntries(come.map((id) => [id, team])) } }),
            tokens: {
              ...e.map.tokens,
              ...Object.fromEntries(Object.entries(spots).map(([id, [x, y]]) => [id, { x, y }])),
            },
          },
        };
      }
      break;
    }
    case 'unsummon': {
      const gone = op.gone.filter(by);
      if (gone.length) {
        const t = `${names(gone)} ${gone.length > 1 ? 'are' : 'is'} gone: the spell is over.`;
        say(t);
        notes.push(t);
        leave(gone);
      }
      for (const id of op.loose) {
        const c = by(id);
        if (!c?.summon) continue;
        const t = `${nm(c)} is no longer under control. It is yours to play now.`;
        say(t);
        notes.push(t);
        put(id, (x) => ({
          ...x,
          side: x.side === 'ally' ? 'foe' : 'ally',
          players: undefined,
          summon: { by: x.summon!.by, id: x.summon!.id, loose: true },
        }));
        if (e.map) e = { ...e, map: { ...e.map, teams: { ...e.map.teams, [id]: '' } } };
      }
      break;
    }
    case 'pass':
      e = {
        ...e,
        passed: [...(e.passed ?? []).filter((x) => x !== op.id), ...(op.on ? [op.id] : [])].slice(-100),
      };
      break;
    case 'add-characters': {
      const add = [...new Set(op.ids)].filter(
        (id) => w.people[id]?.edition === e.edition && !e.combatants.some((c) => c.character === id),
      );
      enter(add.map((id) => fresh({ name: w.people[id].name, character: id, side: 'ally' })));
      if (add.length) say(`${add.map((id) => w.people[id].name).join(', ')} joined.`);
      break;
    }
    case 'add-quick': {
      const block: Monster = {
        id: 'quick',
        name: op.name,
        size: '',
        type: '',
        ac: op.ac,
        hp: op.hp,
        speed: op.exact ? '' : '30 ft.',
        scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        initiative: op.init,
        cr: 0,
        xp: 0,
      };
      const had = new Set(e.combatants.map((c) => c.id));
      const out = act(
        e,
        {
          do: 'add-monsters',
          block: op.exact ? { ...block, initiative: 0 } : block,
          qty: op.qty ?? 1,
          hp: 'average',
          side: op.side,
        },
        op.exact ? { ...w, settings: { ...w.settings, group: 'none' } } : w,
      );
      if (!op.exact) return out;
      e = {
        ...out.e,
        combatants: out.e.combatants.map((c) => (had.has(c.id) ? c : { ...c, initiative: op.init, fixed: true })),
      };
      return { ...out, e: e.running ? sort(e, w) : e };
    }
    case 'ffa': {
      e = { ...e, ffa: op.on || undefined };
      const all = e.combatants.filter((c) => c.character || (c.summon && !c.summon.loose)).map((c) => c.id);
      // afterwards, whoever was on their own is back in the party
      if (e.map)
        e = {
          ...e,
          map: {
            ...e.map,
            teams: op.on
              ? { ...e.map.teams, ...Object.fromEntries(all.map((id) => [id, ''])) }
              : Object.fromEntries(Object.entries(e.map.teams).filter(([id, t]) => t || !all.includes(id))),
          },
        };
      say(
        op.on
          ? 'Free-for-all: every character is on their own.'
          : 'The free-for-all is over. The characters are one party again.',
      );
      break;
    }
    case 'finish':
    case 'knock-out': {
      const won = op.do === 'finish';
      const who = op.ids.map(by).filter((c): c is Combatant => !!c && !c.ko && !c.out);
      if (!e.running || !who.length) break;
      const gone = new Set(who.map((c) => c.id));
      const left = inIt().filter((c) => !gone.has(c.id));
      if (!left.length) {
        notes.push('Somebody has to stay in the fight. End it instead.');
        break;
      }
      const ahead = e.combatants.filter((c) => c.character && c.won).length;
      const place = ahead + 1 + (won ? 0 : left.filter((c) => c.character).length);
      const list = e.combatants;
      const heir = (id: string) => {
        const i = list.findIndex((c) => c.id === id);
        for (let j = 1; j <= list.length; j++) {
          const c = list[(i + j) % list.length];
          if (!gone.has(c.id) && !c.out) return c.id;
        }
        return undefined;
      };
      const to = new Map(who.map((c) => [c.id, heir(c.id)]));
      // off the map first, so that being knocked out on your own turn doesn't score the square you stood on
      if (e.map)
        e = {
          ...e,
          map: {
            ...e.map,
            tokens: Object.fromEntries(Object.entries(e.map.tokens).filter(([id]) => !gone.has(id))),
            // whoever finishes takes along what they carry; whoever is knocked out leaves it lying there
            ...(won && e.map.things ? { things: e.map.things.filter((t) => !t.by || !gone.has(t.by)) } : {}),
          },
        };
      let hop = 0;
      while (e.active && gone.has(e.active) && hop++ < 200) next();
      e = {
        ...e,
        checks: e.checks.filter((x) => !gone.has(x.who)),
        combatants: e.combatants.map((c) => ({
          ...c,
          tags: c.tags.map((t) => (t.of && gone.has(t.of) ? { ...t, of: to.get(t.of), until: 'start' as const } : t)),
          ...(gone.has(c.id)
            ? {
                out: true,
                group: undefined,
                reaction: undefined,
                initiative: c.fixed ? c.initiative : null,
                ...(c.character ? { ko: place, ...(won ? { won: true as const } : {}) } : {}),
              }
            : {}),
        })),
      };
      for (const c of who)
        charDo(c, (ch) => {
          const t = ch.play.turn ? K.endTurns(ch) : ch;
          return {
            ...t,
            play: {
              ...t.play,
              ...(t.play.hp !== null && t.play.hp <= 0 ? { hp: 1 } : {}),
              death: { success: 0, fail: 0 },
              conditions: t.play.conditions.filter((x) => x !== 'Unconscious'),
            },
          };
        });
      say(
        won
          ? `${names(op.ids)} finished${who.some((c) => c.character) ? `, in ${ordinal(place)} place` : ''}.`
          : `${names(op.ids)} ${who.length > 1 ? 'are' : 'is'} out.`,
      );
      const last = left.filter((c) => c.character);
      if (e.ffa && last.length === 1 && !won && !ahead) {
        const t = `${nm(last[0])} is the last one standing.`;
        say(t);
        notes.push(t);
      }
      break;
    }
    case 'more-time':
      if (e.running) {
        e = { ...e, more: Math.min(10_000, (e.more ?? 0) + op.seconds) };
        notes.push(`${op.seconds} more seconds for this turn.`);
      }
      break;
    case 'limit':
      e = { ...e, limit: op.seconds ?? undefined };
      break;
    case 'audience':
      e = { ...e, audience: op.put ? { ...e.audience, votes: {}, ...op.put } : undefined };
      break;
    case 'vote': {
      if (!e.audience) break;
      const { [op.by]: _, ...votes } = e.audience.votes;
      e = { ...e, audience: { ...e.audience, votes: op.vote ? { ...votes, [op.by]: op.vote } : votes } };
      break;
    }
    case 'favor': {
      const f = e.audience?.favors.find((x) => x.id === op.vote.favor);
      if (!e.audience || !f) break;
      const c = f.on === 'who' && op.vote.who ? by(op.vote.who) : undefined;
      const at = f.on === 'square' && e.map && op.vote.at && inside(e.map, ...op.vote.at) ? op.vote.at : undefined;
      const no = notNow({ ...e.audience, fresh: false }, { ...op.vote, who: c?.id, at });
      if (no) {
        notes.push(no);
        break;
      }
      if (c && f.tag)
        put(c.id, (x) => ({
          ...x,
          // on their own turn, that turn doesn't count
          tags: [...x.tags, { id: w.id(), text: f.tag!, of: c.id, until: 'end', left: e.active === c.id ? 2 : 1 }],
        }));
      if (at && f.thing)
        e = {
          ...e,
          map: {
            ...e.map!,
            things: [...(e.map!.things ?? []), { id: w.id(), x: at[0], y: at[1], ...f.thing }].slice(-200),
          },
        };
      e = {
        ...e,
        audience: {
          ...e.audience!,
          votes: {},
          last: { favor: f.id, name: f.name, round: e.round, ...(c ? { who: c.id } : {}), ...(at ? { at } : {}) },
        },
      };
      say(`The audience chose ${f.name}${c ? `, for ${nm(c)}` : ''}.`);
      break;
    }
    case 'add-from':
      enter(
        op.combatants
          .filter((c) => !c.character || !e.combatants.some((x) => x.character === c.character))
          .map((c) => {
            const id = w.id();
            return {
              ...calm(c),
              ...(c.reserve && e.running ? { out: true } : {}),
              id,
              summon: undefined,
              ko: undefined,
              won: undefined,
              group: undefined,
              tags: [],
              number: c.block
                ? e.combatants.some((x) => x.name === c.name && x.number === c.number)
                  ? numbered(e.combatants, c.name) + (c.number ?? 1)
                  : c.number
                : undefined,
            };
          }),
      );
      break;
    case 'remove':
      say(`Removed ${names(op.ids)}.`);
      // whoever called them still has them, but the DM needn't be asked again
      for (const s of new Set(op.ids.flatMap((id) => by(id)?.summon?.id ?? [])))
        e = { ...e, passed: [...(e.passed ?? []).filter((x) => x !== s), s].slice(-100) };
      leave(op.ids);
      break;
    case 'duplicate':
      for (const id of op.ids) {
        const c = by(id);
        if (!c?.block) continue;
        const n = numbered(e.combatants, c.name);
        if (!c.number) put(id, (x) => ({ ...x, number: 1 }));
        enter([
          {
            ...c,
            id: w.id(),
            summon: undefined,
            counts: undefined,
            scored: undefined,
            held: undefined,
            alias: undefined,
            number: n + 1,
            hp: c.max,
            temp: 0,
            tags: [],
            concentration: undefined,
            used: {},
            rounds: 0,
            ms: 0,
          },
        ]);
      }
      break;
    case 'clean': {
      const gone = e.combatants.filter((c) => !c.character && isDown(c)).map((c) => c.id);
      if (!gone.length) notes.push('Nobody is down.');
      else {
        say(`Cleared away ${names(gone)}.`);
        leave(gone);
      }
      break;
    }
    case 'clear':
      stop();
      leave(e.combatants.map((c) => c.id));
      e = { ...e, round: 0, ms: 0, dmMs: 0, log: [], stats: undefined };
      break;
    case 'reset': {
      let map = e.map && (e.running ? over(e.map) : e.map);
      const kept = op.map && map && (op.map.to === 'start' ? map.start : map.home);
      if (map && op.map && !kept) throw new NoMove('There is nothing saved to put the map back to.');
      if (map && op.map && kept) map = tidy(restore(map, kept, op.map.what, e.combatants), e.combatants);
      if (map && op.close) map = { ...map, open: undefined };
      stop();
      e = {
        ...e,
        round: 0,
        ms: 0,
        dmMs: 0,
        log: [],
        stats: undefined,
        combatants: e.combatants.map((c) => ({
          ...calm(c),
          ko: undefined,
          won: undefined,
          counts: undefined,
          hp: c.character ? 0 : c.max,
          temp: 0,
          tags: [],
          concentration: undefined,
          used: {},
        })),
        ...(e.audience ? { audience: { ...e.audience, votes: {}, last: undefined } } : {}),
        ...(e.tallies ? { tallies: e.tallies.map((t) => ({ ...t, value: t.from })) } : {}),
        ...(map ? { map } : {}),
      };
      break;
    }
    case 'start': {
      if (e.audience) e = { ...e, audience: { ...e.audience, votes: {}, last: undefined } };
      if (!e.combatants.length) {
        notes.push('Add someone first.');
        break;
      }
      if (e.running) break;
      const out = new Set(op.out ?? []);
      if (e.combatants.every((c) => out.has(c.id))) {
        notes.push('Choose at least one who takes part.');
        break;
      }
      e = {
        ...e,
        combatants: e.combatants.map((c) =>
          out.has(c.id)
            ? {
                ...c,
                ko: undefined,
                won: undefined,
                out: true,
                initiative: c.fixed ? c.initiative : null,
                group: undefined,
              }
            : { ...c, ko: undefined, won: undefined, out: undefined },
        ),
      };
      for (const [id, n] of Object.entries(op.rolls ?? {})) if (by(id) && !out.has(id)) setInit(id, n);
      rollFor(inIt().filter((c) => c.initiative === null));
      e = sort(
        {
          ...e,
          running: true,
          round: 1,
          ms: 0,
          dmMs: 0,
          turnAt: w.now(),
          stats: undefined,
          combatants: e.combatants.map((c) => ({ ...c, rounds: 0, ms: 0, scored: undefined, held: undefined })),
        },
        w,
        true,
      );
      if (e.map) e = { ...e, map: begun(e.map, w.now()) };
      say('The fight began.');
      floorFalls();
      const first = (e.combatants.find((c) => !skip(c)) ?? inIt()[0]).id;
      for (const c of inIt()) if (c.id !== first) ready(c);
      begin(first);
      break;
    }
    case 'fight': {
      if (op.on ? !e.running : op.reserve) {
        const ids = op.ids.filter((id) => by(id)?.block);
        for (const id of ids) put(id, (x) => ({ ...x, reserve: op.on ? undefined : true }));
        if (!op.on && e.map)
          e = {
            ...e,
            map: {
              ...e.map,
              tokens: Object.fromEntries(Object.entries(e.map.tokens).filter(([id]) => !ids.includes(id))),
            },
          };
      }
      const who = op.ids.map(by).filter((c): c is Combatant => !!c && !!c.out === op.on);
      if (!e.running || !who.length) break;
      if (op.on) {
        // whoever fell after them did one place worse than it seemed, and whoever finished after them one better
        for (const c of who) {
          if (c.ko) {
            const at = by(c.id)!.ko!;
            const first = !!by(c.id)!.won;
            const shift = (x: Combatant) =>
              !x.ko || !!x.won !== first ? 0 : first ? (x.ko > at ? -1 : 0) : x.ko < at ? 1 : 0;
            e = { ...e, combatants: e.combatants.map((x) => (shift(x) ? { ...x, ko: x.ko! + shift(x) } : x)) };
          }
          put(c.id, (x) => ({ ...x, out: undefined, ko: undefined, won: undefined }));
        }
        rollFor(who.map((c) => by(c.id)!).filter((c) => c.initiative === null));
        e = sort(e, w);
        who.forEach(ready);
        say(`${names(op.ids)} joined the fight.`);
        break;
      }
      const gone = new Set(who.map((c) => c.id));
      if (!inIt().some((c) => !gone.has(c.id))) {
        notes.push('Somebody has to stay in the fight. End it instead.');
        break;
      }
      let hop = 0;
      while (e.active && gone.has(e.active) && hop++ < 200) next();
      for (const c of who) {
        put(c.id, (x) => ({
          ...x,
          out: true,
          initiative: x.fixed ? x.initiative : null,
          group: undefined,
          reaction: undefined,
        }));
        charDo(c, (ch) => (ch.play.turn ? K.endTurns(ch) : ch));
      }
      say(`${names(op.ids)} left the fight.`);
      break;
    }
    case 'end':
      finish();
      break;
    case 'next':
      next();
      break;
    case 'previous': {
      if (!e.running || !e.active) break;
      const list = e.combatants;
      const at = list.findIndex((c) => c.id === e.active);
      let j = at;
      let wrap = false;
      for (let i = 1; i <= list.length; i++) {
        j = at - i;
        if (j < 0) {
          wrap = true;
          j += list.length;
        }
        if (!skip(list[j])) break;
      }
      if (wrap && e.round <= 1) {
        notes.push('This is the first turn.');
        break;
      }
      clock();
      tick(e.active, 'start', true);
      put(e.active, (c) => ({ ...c, rounds: Math.max(0, c.rounds - 1) }));
      if (wrap) e = { ...e, round: e.round - 1 };
      tick(list[j].id, 'end', true);
      begin(list[j].id, false);
      break;
    }
    case 'turn':
      if (e.running && by(op.id)) {
        if (by(op.id)!.out) {
          put(op.id, (c) => ({ ...c, out: undefined, ko: undefined, won: undefined }));
          rollFor([by(op.id)!]);
          e = sort(e, w);
        }
        clock();
        begin(op.id, false);
      }
      break;
    case 'initiative':
      for (const [id, n] of Object.entries(op.set))
        if (by(id)) {
          free(id);
          setInit(id, n);
          if (n !== null) say(`${nm(by(id)!)} has initiative ${n}.`);
        }
      if (e.running) e = sort(e, w);
      break;
    case 'roll-initiative':
      rollFor(e.combatants.filter((c) => (op.ids ? op.ids.includes(c.id) : !c.out)));
      say(op.ids ? `Rolled initiative for ${names(op.ids)}.` : 'Everyone’s initiative was rolled again.');
      if (e.running) e = sort(e, w, true);
      break;
    case 'link': {
      if (op.ids.length < 2) break;
      const g = w.id();
      const n = Math.max(...op.ids.map((id) => by(id)?.initiative ?? -999));
      op.ids.forEach(free);
      e = {
        ...e,
        combatants: e.combatants.map((c) =>
          op.ids.includes(c.id) ? { ...c, group: g, initiative: n === -999 ? null : n } : c,
        ),
      };
      if (e.running) e = sort(e, w);
      break;
    }
    case 'unlink':
      e = { ...e, combatants: e.combatants.map((c) => (op.ids.includes(c.id) ? { ...c, group: undefined } : c)) };
      break;
    case 'move': {
      free(op.id);
      const i = e.combatants.findIndex((c) => c.id === op.id);
      const j = i + op.by;
      if (i < 0 || j < 0 || j >= e.combatants.length) break;
      const l = [...e.combatants];
      const [c] = l.splice(i, 1);
      l.splice(j, 0, { ...c, initiative: l[j - (op.by > 0 ? 1 : 0)]?.initiative ?? c.initiative });
      e = { ...e, combatants: l };
      break;
    }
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
            if (conc && after > 0 && w.settings.concentration)
              e = {
                ...e,
                checks: [
                  ...e.checks,
                  {
                    id: w.id(),
                    who: id,
                    dc: K.concentrationDc(e.edition, n),
                    spell: conc,
                  },
                ],
              };
            if (p && p.hp > 0 && p.hp + p.temp - n <= 0) notes.push(`${nm(c)} is down.`);
          }
          chars.push({
            id: c.character,
            f: (ch, s) =>
              op.kind === 'damage' ? K.damage(ch, s, n).c : op.kind === 'heal' ? K.heal(ch, s, n) : K.gainTemp(ch, n),
          });
        } else if (op.kind === 'temp') put(id, (x) => ({ ...x, temp: Math.max(x.temp, n) }));
        else if (op.kind === 'heal') put(id, (x) => ({ ...x, hp: Math.min(x.max, Math.max(0, x.hp) + n) }));
        else {
          const rest = n - Math.min(c.temp, n);
          const hp = w.settings.negative ? c.hp - rest : Math.max(0, c.hp - rest);
          const down = hp <= 0 && c.hp > 0;
          put(id, (x) => ({ ...x, temp: x.temp - (n - rest), hp, ...(down ? { concentration: undefined } : {}) }));
          if (down) {
            notes.push(`${nm(c)} is down.`);
            if (c.concentration) say(`${nm(c)} lost concentration on ${c.concentration}.`);
          } else if (c.concentration && w.settings.concentration)
            e = {
              ...e,
              checks: [
                ...e.checks,
                {
                  id: w.id(),
                  who: id,
                  dc: K.concentrationDc(e.edition, n),
                  spell: c.concentration,
                },
              ],
            };
          if (down) say(`${nm(c)} is down.`);
        }
        say(
          `${nm(c)} ${op.kind === 'damage' ? `took ${n} damage` : op.kind === 'heal' ? `regained ${n} hit points` : `gained ${n} temporary hit points`}${op.from ? ` (${op.from})` : ''}.`,
        );
      }
      break;
    }
    case 'set-hp': {
      const c = by(op.id);
      if (!c) break;
      if (c.character) {
        if (op.hp !== undefined) charDo(c, (ch, s) => K.setHp(ch, s, op.hp!));
      } else
        put(op.id, (x) => {
          const max = Math.max(1, op.max ?? x.max);
          const hp = Math.min(max, op.hp ?? x.hp);
          return { ...x, max, hp, ...(hp <= 0 ? { concentration: undefined } : {}) };
        });
      break;
    }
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
        if (cond && c.character)
          charDo(c, (ch) => (ch.play.conditions.includes(cond) ? ch : K.toggleCondition(ch, cond)));
        // a character's own condition is already on their sheet; only a timer or a secret needs a note here
        if (!(cond && c.character) || timed || op.hidden)
          put(id, (x) => ({
            ...x,
            tags: [
              ...x.tags.filter((t) => t.text !== text),
              {
                id: w.id(),
                text,
                ...(op.hidden ? { hidden: true } : {}),
                ...(timed ? { of: op.of, until: op.until ?? 'start', left } : {}),
              },
            ],
          }));
        if (cond && K.BREAKS.includes(cond)) {
          if (c.concentration) {
            say(`${nm(c)} lost concentration on ${c.concentration}.`);
            put(id, (x) => ({ ...x, concentration: undefined }));
          }
          if (p?.concentration) e = { ...e, checks: e.checks.filter((x) => x.who !== id) };
        }
      }
      say(`${text}: ${names(op.ids)}${timed ? `, ${op.left} round${op.left === 1 ? '' : 's'}` : ''}.`);
      break;
    }
    case 'untag': {
      const c = by(op.id);
      const t = c?.tags.find((x) => x.id === op.tag);
      if (!c || !t) break;
      ends(c, t);
      put(c.id, (x) => ({ ...x, tags: x.tags.filter((y) => y.id !== t.id) }));
      say(`${t.text} ended on ${nm(c)}.`);
      break;
    }
    case 'uncondition': {
      const c = by(op.id);
      if (!c) break;
      charDo(c, (ch) => (ch.play.conditions.includes(op.text) ? K.toggleCondition(ch, op.text) : ch));
      put(c.id, (x) => ({ ...x, tags: x.tags.filter((t) => t.text !== op.text) }));
      say(`${op.text} ended on ${nm(c)}.`);
      break;
    }
    case 'concentrate': {
      const c = by(op.id);
      if (!c) break;
      const on = op.on.trim().slice(0, 200);
      if (c.character) {
        if (!on) charDo(c, (ch) => K.dropConcentration(ch));
      } else put(c.id, (x) => ({ ...x, concentration: on || undefined }));
      e = { ...e, checks: e.checks.filter((x) => x.who !== c.id) };
      say(on ? `${nm(c)} is concentrating on ${on}.` : `${nm(c)} stopped concentrating.`);
      break;
    }
    case 'check': {
      const k = e.checks.find((x) => x.id === op.id);
      const c = k && by(k.who);
      if (!k) break;
      e = { ...e, checks: e.checks.filter((x) => (op.kept ? x.id !== k.id : x.who !== k.who)) };
      if (!c) break;
      if (!op.kept) {
        if (c.character) charDo(c, (ch) => K.dropConcentration(ch, 'Lost'));
        else put(c.id, (x) => ({ ...x, concentration: undefined }));
      }
      say(`${nm(c)} ${op.kept ? 'held' : 'lost'} concentration on ${k.spell}.`);
      break;
    }
    case 'use': {
      const c = by(op.id);
      if (!c?.block) break;
      const u = usesOf(c.block).find((x) => x.key === op.key);
      if (!u) break;
      const n = Math.max(0, Math.min(u.max, (c.used[op.key] ?? 0) + op.by));
      put(c.id, (x) => {
        const used = { ...x.used, [op.key]: n };
        if (!n) delete used[op.key];
        return { ...x, used };
      });
      if (op.by > 0) say(`${nm(c)} used ${u.name}.`);
      break;
    }
    case 'restore':
      for (const id of op.ids)
        put(id, (c) =>
          c.block
            ? {
                ...c,
                hp: c.max,
                temp: 0,
                tags: [],
                concentration: undefined,
                reaction: undefined,
                // what works once in a whole event doesn't come back between its fights
                used: Object.fromEntries(Object.entries(c.used).filter(([k]) => /\/event/i.test(k))),
              }
            : c,
        );
      say(`${names(op.ids)}: full hit points, and everything they used is back.`);
      break;
    case 'exhaustion': {
      const c = by(op.id);
      if (c)
        charDo(c, (ch) => ({
          ...ch,
          play: { ...ch.play, exhaustion: Math.max(0, Math.min(6, ch.play.exhaustion + op.by)) },
        }));
      break;
    }
    case 'set': {
      const { reaction, ...rest } = op.put;
      const flags = Object.fromEntries(
        Object.entries({ ...rest, ...('reaction' in op.put ? { reaction } : {}) }).map(([k, v]) => [
          k,
          (Array.isArray(v) ? v.length && [...new Set(v)] : v) || undefined,
        ]),
      );
      e = {
        ...e,
        combatants: e.combatants.map((c) =>
          op.ids.includes(c.id) ? { ...c, ...flags, side: op.put.side ?? c.side } : c,
        ),
      };
      if ('reaction' in op.put)
        for (const id of op.ids) {
          const c = by(id);
          if (c)
            charDo(c, (ch) =>
              ch.play.turn ? { ...ch, play: { ...ch.play, turn: { ...ch.play.turn, reaction: !!reaction } } } : ch,
            );
        }
      if ('hidden' in op.put) say(`${names(op.ids)} ${op.put.hidden ? 'hidden from' : 'shown to'} the players.`);
      break;
    }
    case 'block': {
      const c = by(op.id);
      if (!c?.block) break;
      const grew = op.block.hp !== c.block.hp ? op.block.hp - c.max : 0;
      put(op.id, (x) => ({
        ...x,
        block: op.block,
        name: op.block.name,
        image: op.block.image ?? x.image,
        max: Math.max(1, x.max + grew),
        hp: Math.min(Math.max(1, x.max + grew), x.hp + Math.max(0, grew)),
      }));
      say(`${nm(c)}’s stat block was changed.`);
      break;
    }
    case 'about':
      e = {
        ...e,
        ...(op.name !== undefined ? { name: op.name.trim().slice(0, 200) || e.name } : {}),
        ...(op.folder !== undefined ? { folder: op.folder.trim().slice(0, 200) || undefined } : {}),
        ...(op.notes !== undefined ? { notes: op.notes.slice(0, 50_000) || undefined } : {}),
      };
      break;
    case 'restore-party':
      for (const c of e.combatants) charDo(c, (ch, s) => K.setHp(ch, s, s.hp.value));
      say('The party is back to full hit points.');
      break;
    case 'tally': {
      const l = e.tallies ?? [];
      const had = l.find((t) => t.id === op.put.id);
      const t: Tally = { ...op.put, value: op.put.value ?? had?.value ?? op.put.from };
      e = { ...e, tallies: had ? l.map((x) => (x === had ? t : x)) : [...l, t] };
      break;
    }
    case 'tally-off':
      e = {
        ...e,
        tallies: e.tallies?.filter((t) => t.id !== op.id),
        combatants: e.combatants.map((c) => {
          if (c.counts?.[op.id] === undefined) return c;
          const { [op.id]: _, ...counts } = c.counts;
          return { ...c, counts };
        }),
      };
      break;
    case 'count': {
      const t = e.tallies?.find((x) => x.id === op.id);
      if (!t) break;
      const to = (n: number) => bound(t, op.to ?? n + (op.by ?? 0));
      if (!t.each) {
        e = { ...e, tallies: e.tallies!.map((x) => (x === t ? { ...t, value: to(t.value) } : x)) };
        say(`${t.name}: ${to(t.value)}.`);
        break;
      }
      for (const id of op.ids ?? []) {
        const c = by(id);
        if (!c) continue;
        const n = to(c.counts?.[t.id] ?? t.from);
        put(id, (x) => ({ ...x, counts: { ...x.counts, [t.id]: n } }));
        say(`${nm(c)}, ${t.name}: ${n}.`);
      }
      break;
    }
    case 'say':
      say(op.text.slice(0, 500));
      break;
    case 'map': {
      const r = actMap(e, op.map, w.people, w.now(), w.d);
      const { map: _, ...rest } = e;
      e = r.map ? { ...rest, map: r.map } : rest;
      if (r.said) say(r.said);
      if (r.told) notes.push(r.told);
      const h = r.heals && by(r.heals.id);
      if (h) {
        const n = rollExpr(r.heals!.dice, w.d);
        if (h.character) charDo(h, (ch, s) => K.heal(ch, s, n));
        else put(h.id, (c) => ({ ...c, hp: Math.min(c.max, c.hp + n) }));
        const t = `${nm(h)} regained ${n} hit points.`;
        say(t);
        notes.push(t);
      }
      if (r.gain) {
        const ids = r.gain.loot.map(() => w.id());
        const { loot } = r.gain;
        chars.push({ id: r.gain.character, f: (ch) => loot.reduce((a, l, i) => stow(a, l, l.qty, ids[i]), ch) });
      }
      const x = r.sheet;
      if (x && !x.id && op.map.m === 'vanish')
        put(op.map.id, (c) => ({
          ...c,
          tags: [
            ...c.tags.filter((t) => t.text !== 'Invisible'),
            ...(x.invisible ? [{ id: w.id(), text: 'Invisible' }] : []),
          ],
        }));
      const sheet = x?.id;
      if (x && sheet)
        chars.push({
          id: sheet,
          f: (ch) => {
            const flip =
              x.stand && ch.play.conditions.includes('Prone')
                ? 'Prone'
                : x.invisible !== undefined && x.invisible !== ch.play.conditions.includes('Invisible')
                  ? 'Invisible'
                  : '';
            const next = flip ? K.toggleCondition(ch, flip) : ch;
            const turn = next.play.turn;
            return x.spend
              ? K.spendTurn(next, x.spend)
              : x.unspend && turn
                ? { ...next, play: { ...next.play, turn: { ...turn, [x.unspend]: false } } }
                : next;
          },
        });
      if (op.map.m === 'stand') put(op.map.id, (c) => ({ ...c, tags: c.tags.filter((t) => t.text !== 'Prone') }));
      break;
    }
  }
  // what was called vanishes when it drops
  for (const c of e.combatants.filter((x) => x.summon && !x.summon.loose && x.hp <= 0)) {
    const { by: caster, id } = c.summon!;
    say(`${nm(c)} is gone.`);
    chars.push({ id: caster, f: (ch) => K.summonFell(ch, id) });
    leave([c.id]);
  }
  if (e !== was) e = trail(e);
  // a group of one isn't a group
  const alone = (c: Combatant) => !!c.group && !e.combatants.some((x) => x !== c && x.group === c.group);
  if (e !== was && e.combatants.some(alone))
    e = { ...e, combatants: e.combatants.map((c) => (alone(c) ? { ...c, group: undefined } : c)) };
  if (e.map && e !== was) {
    let map = tidy(e.map, e.combatants);
    // in a free-for-all, someone new is on their own too
    if (e.ffa) {
      const late = e.combatants.filter(
        (c) => (c.character || (c.summon && !c.summon.loose)) && map.teams[c.id] === undefined,
      );
      if (late.length) map = { ...map, teams: { ...map.teams, ...Object.fromEntries(late.map((c) => [c.id, ''])) } };
    }
    // while a map is being prepared, nobody is looking yet
    if (mapShown({ running: e.running, map })) map = remember({ combatants: e.combatants, map }, w.people);
    if (map !== e.map) e = { ...e, map };
  }
  return { e, chars, notes };
}
