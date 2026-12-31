/** Thousands of actions nobody would think to test, in random order. The same seed always plays the same fight. */
import { describe, expect, it } from 'vitest';
import type { Op } from '../shared/fight/index.ts';
import { NoMove, type MapOp } from '../shared/map/index.ts';
import { checkOp } from '../shared/schema.ts';
import { c14 } from './helpers.ts';
import { table } from './table.ts';

const goblin = { ...c14.monsters.goblin, name: 'Lurker' };

function dice(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number) => Math.floor(next() * n);
  return { upTo, of: <T>(l: readonly T[]): T => l[upTo(l.length)], maybe: () => next() < 0.5 };
}

function play(seed: number, steps: number) {
  const r = dice(seed);
  const names = ['Ann', 'Bo', 'Cy', 'Di'];
  const t = table(names, {
    skipDown: r.maybe(),
    negative: r.maybe(),
    group: r.of(['none', 'name', 'sides'] as const),
    concentration: true,
  });
  t.do({ do: 'add-monsters', block: goblin, qty: 3, hidden: true });
  t.do({ do: 'tally', put: { id: 'pts', name: 'Points', each: true, from: 0, show: 'all' } });
  t.map({ m: 'new', cols: 12, rows: 9 });
  const id = () => (t.e.combatants.length ? r.of(t.e.combatants).id : 'nobody');
  const some = () => Array.from({ length: 1 + r.upTo(3) }, id).filter((x, i, l) => l.indexOf(x) === i);
  const square = () => r.upTo((t.e.map?.cols ?? 12) * (t.e.map?.rows ?? 9));
  const squares = () => Array.from({ length: 1 + r.upTo(8) }, square);
  const spot = (): [number, number] => [r.upTo(t.e.map?.cols ?? 12), r.upTo(t.e.map?.rows ?? 9)];
  const edge = () => `${1 + r.upTo(8)},${1 + r.upTo(6)},${r.of(['v', 'h'])}`;
  const mapOps: (() => MapOp)[] = [
    () => ({ m: 'place', at: { [id()]: spot(), [id()]: spot() } }),
    () => ({ m: 'lift', ids: some() }),
    () => {
      const x = id();
      const at = t.e.map?.tokens[x];
      return { m: 'step', id: x, dx: r.upTo(3) - 1, dy: r.upTo(3) - 1, from: at ? [at.x, at.y] : [0, 0] };
    },
    () => ({ m: 'back', id: id() }),
    () => ({ m: 'dash', id: id() }),
    () => ({ m: 'stand', id: id() }),
    () => ({ m: 'walls', set: { [edge()]: r.of(['wall', 'door', 'secret', 'ajar', 'window', ''] as const) } }),
    () => ({
      m: 'door',
      edge: edge(),
      to: r.of(['open', 'door', 'locked'] as const),
      id: r.maybe() ? id() : undefined,
    }),
    () => ({ m: 'brush', who: 'all', at: squares(), to: r.of(['+', '-', '.'] as const) }),
    () => ({ m: 'forget', who: 'all', at: 'all' }),
    () => ({ m: 'team', ids: some(), to: r.of(['', 'party', 'two', 'three']) }),
    () => ({ m: 'set', put: { light: r.of(['bright', 'dim', 'dark'] as const) } }),
    () => ({ m: 'size', cols: 8 + r.upTo(8), rows: 8 + r.upTo(4) }),
    () => ({ m: 'token', ids: some(), put: { size: 1 + r.upTo(3), height: r.upTo(5) * 10 } }),
    () => ({
      m: 'area',
      put: {
        id: r.of(['hill', 'smoke']),
        name: 'Spot',
        color: '#aa3300',
        at: [...new Set(squares())],
        ...(r.maybe() ? { smoke: true } : {}),
        ...(r.maybe() ? { gives: { counter: 'pts', alone: 2, shared: 1 } } : {}),
      },
    }),
    () => ({ m: 'area-move', id: r.of(['hill', 'smoke']), dx: r.upTo(3) - 1, dy: r.upTo(3) - 1 }),
    () => ({ m: 'area-turn', id: r.of(['hill', 'smoke']), about: r.of(['self', 'map'] as const) }),
    () => ({ m: 'area-off', id: r.of(['hill', 'smoke']) }),
    () => ({
      m: 'floor',
      put: r.maybe() ? { size: 1 + r.upTo(3), auto: true, random: r.upTo(3), ring: r.upTo(3) } : null,
    }),
    () => ({ m: 'fall' }),
    () => ({ m: 'tiles', at: squares(), to: r.of(['.', '!', 'o', '#'] as const) }),
    () => ({
      m: 'thing',
      put: { id: r.of(['cup', 'key']), name: 'Prize', color: '#ffcc00', x: spot()[0], y: spot()[1] },
    }),
    () => ({ m: 'take', id: id(), thing: r.of(['cup', 'key']) }),
    () => ({ m: 'leave', id: id(), thing: r.of(['cup', 'key']) }),
    () => ({ m: 'give', thing: r.of(['cup', 'key']), to: r.maybe() ? id() : '' }),
    () => ({ m: 'thing-off', id: r.of(['cup', 'key']) }),
    () => ({ m: 'keep' }),
    () => ({ m: 'return', to: r.of(['start', 'fight'] as const), what: ['places', 'doors', 'fog', 'layers'] }),
  ];
  const ops: (() => Op)[] = [
    () => ({ do: 'start', ...(r.maybe() ? { out: some() } : {}) }),
    () => ({ do: 'next' }),
    () => ({ do: 'next' }),
    () => ({ do: 'next' }),
    () => ({ do: 'previous' }),
    () => ({ do: 'end' }),
    () => ({ do: 'reset', close: r.maybe() }),
    () => ({ do: 'turn', id: id() }),
    () => ({ do: 'ffa', on: r.maybe() }),
    () => ({ do: 'knock-out', ids: some() }),
    () => ({ do: 'finish', ids: some() }),
    () => ({ do: 'fight', ids: some(), on: r.maybe() }),
    () => ({ do: 'hp', ids: some(), kind: r.of(['damage', 'heal', 'temp'] as const), amount: r.upTo(40) }),
    () => ({ do: 'set-hp', id: id(), hp: r.upTo(50) }),
    () => ({
      do: 'tag',
      ids: some(),
      text: r.of(['Prone', 'Blinded', 'Marked']),
      of: id(),
      until: 'end',
      left: r.upTo(3),
    }),
    () => ({ do: 'uncondition', id: id(), text: 'Prone' }),
    () => ({ do: 'concentrate', id: id(), on: r.of(['', 'Bless']) }),
    () => ({ do: 'link', ids: some() }),
    () => ({ do: 'unlink', ids: some() }),
    () => ({ do: 'move', id: id(), by: r.maybe() ? 1 : -1 }),
    () => ({ do: 'initiative', set: { [id()]: r.maybe() ? r.upTo(25) : null } }),
    () => ({ do: 'duplicate', ids: some().slice(0, 1) }),
    () => ({ do: 'remove', ids: some().slice(0, 1) }),
    () => ({ do: 'add-characters', ids: names }),
    () => ({ do: 'count', id: 'pts', ids: some(), by: r.upTo(5) - 2 }),
    () => ({ do: 'restore-party' }),
    () => ({ do: 'clean' }),
    () => ({ do: 'map', map: r.of(mapOps)() }),
    () => ({ do: 'map', map: r.of(mapOps)() }),
    () => ({ do: 'map', map: r.of(mapOps)() }),
    () => ({ do: 'map', map: r.of(mapOps)() }),
  ];
  let refused = 0;
  for (let i = 0; i < steps; i++) {
    const op = r.of(ops)();
    const told = () => `seed ${seed}, step ${i}: ${JSON.stringify(op)}`;
    // only what the server would let through
    try {
      checkOp(structuredClone(op));
    } catch (e) {
      throw new Error(`The test sent something impossible. ${told()}`, { cause: e });
    }
    try {
      t.do(op);
    } catch (e) {
      if (!(e instanceof NoMove)) throw new Error(told(), { cause: e });
      refused++;
    }
    const ids = new Set(t.e.combatants.map((c) => c.id));
    if (ids.size !== t.e.combatants.length) throw new Error(`Someone is there twice. ${told()}`);
    if (t.e.running && !ids.has(t.e.active ?? '')) throw new Error(`Nobody’s turn. ${told()}`);
    const on = t.e.combatants.find((c) => c.id === t.e.active);
    if (t.e.running && on?.out) throw new Error(`The turn of someone who is out. ${told()}`);
    for (const x of Object.keys(t.e.map?.tokens ?? {}))
      if (!ids.has(x)) throw new Error(`A token nobody has. ${told()}`);
    for (const x of Object.values(t.e.map?.tokens ?? {}))
      if (x.x < 0 || x.y < 0 || x.x >= t.e.map!.cols || x.y >= t.e.map!.rows) throw new Error(`Off the map. ${told()}`);
    for (const c of all(t)) if (c.play.hp !== null && c.play.hp < 0) throw new Error(`Below 0. ${told()}`);
    for (const g of new Set(t.e.combatants.map((c) => c.group)))
      if (g && t.e.combatants.filter((c) => c.group === g).length < 2) throw new Error(`Linked to nobody. ${told()}`);
    if (JSON.stringify([t.view('ann'), t.view()]).includes('Lurker'))
      throw new Error(`Players heard of a hidden monster. ${told()}`);
  }
  return refused;
}
const all = (t: ReturnType<typeof table>) => [...t.all.values()];

describe('random play', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('fight %i never breaks, and hidden monsters stay hidden', (seed) => {
    expect(play(seed, 400)).toBeLessThan(400);
  });
});
