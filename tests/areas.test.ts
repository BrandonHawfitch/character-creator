import { describe, expect, it } from 'vitest';
import { newEncounter } from '../shared/fight/index.ts';
import {
  at,
  bodies,
  changedSince,
  newMap,
  reach,
  shiftArea,
  sights,
  sizeOf,
  stepTo,
  turnArea,
  floorLasts,
  newFloor,
  unfloored,
  viewMap,
  type Area,
} from '../shared/map/index.ts';
import { checkEncounter, checkOp } from '../shared/schema.ts';
import { rolls, table } from './table.ts';

const sq = (cols: number, l: [number, number][]) => l.map(([x, y]) => y * cols + x);
const box = (cols: number, x0: number, y0: number, w: number, h: number) =>
  Array.from({ length: w * h }, (_, i) => (y0 + Math.floor(i / w)) * cols + x0 + (i % w));
const area = (o: Partial<Area> & { at: number[] }): Area => ({ id: 'a', name: 'The Hill', color: '#aa3300', ...o });
const scene = (t: ReturnType<typeof table>) => ({ combatants: t.e.combatants, map: t.e.map!, ffa: t.e.ffa });
const look = (t: ReturnType<typeof table>, name: string) => {
  const on = sights(scene(t), t.people());
  const id = t.id(name);
  return viewMap(
    { ...t.e, map: t.e.map! },
    t.people(),
    on.any([id]),
    (c) => on.sees([id], c),
    (c) => ({ id: c.id, name: c.name, foe: false, tags: [] }),
    [id],
  );
};

describe('areas', () => {
  it('move and turn as one, and stay on the map', () => {
    const g = { cols: 8, rows: 8 };
    const a = area({ at: box(8, 0, 0, 3, 1) });
    expect(shiftArea(g, a, 2, 1).at).toEqual(
      sq(8, [
        [2, 1],
        [3, 1],
        [4, 1],
      ]),
    );
    expect(shiftArea(g, a, 99, -5).at).toEqual(
      sq(8, [
        [5, 0],
        [6, 0],
        [7, 0],
      ]),
    );
    // about its own middle it keeps its size and stays on the map; four turns about the map's middle bring it back
    expect(turnArea(g, a, 'self').at).toHaveLength(3);
    let q = area({ at: box(8, 0, 0, 4, 4) });
    expect(turnArea(g, q, 'map').at).toEqual(box(8, 4, 0, 4, 4));
    for (let i = 0; i < 4; i++) q = turnArea(g, q, 'map');
    expect(q.at).toEqual(box(8, 0, 0, 4, 4));
    // a wide one on a low map can't turn
    expect(turnArea({ cols: 10, rows: 3 }, area({ at: box(10, 0, 0, 6, 1) }), 'self').at).toEqual(box(10, 0, 0, 6, 1));
  });
  it('give points to whoever ends a turn there, once a round, fewer with a rival', () => {
    const t = table(['Ann', 'Bo']).map({ m: 'new', cols: 10, rows: 5 }).do({ do: 'ffa', on: true });
    t.do({ do: 'tally', put: { id: 'h', name: 'Hill Points', each: true, from: 0, show: 'all' } }).map({
      m: 'area',
      put: area({ at: box(10, 0, 0, 3, 3), gives: { counter: 'h', alone: 2, shared: 1 } }),
    });
    t.map({ m: 'place', at: { [t.id('Ann')]: [0, 0], [t.id('Bo')]: [8, 0] } }).do({
      do: 'start',
      rolls: rolls(t, { Ann: 20, Bo: 5 }),
    });
    t.do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 2 });
    t.do({ do: 'previous' }).do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 2 });
    t.map({ m: 'place', at: { [t.id('Bo')]: [1, 1] } }).do({ do: 'next' });
    expect(t.by('Bo').counts).toEqual({ h: 1 });
    // the area moves away, so standing in the old place is worth nothing
    t.map({ m: 'area-move', id: 'a', dx: 5, dy: 0 }).do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 2 });
    expect(t.view('bo').combatants.map((c) => c.counts)).toEqual([
      [{ name: 'Hill Points', value: 2 }],
      [{ name: 'Hill Points', value: 1 }],
    ]);
    t.do({ do: 'end' });
    expect(t.by('Ann').counts).toEqual({ h: 2 });
    t.do({ do: 'reset' });
    expect(t.by('Ann').counts).toBeUndefined();
  });
  it('can count as a turn starts instead: only for whoever held the place a whole round', () => {
    const t = table(['Ann', 'Bo']).map({ m: 'new', cols: 10, rows: 5 }).do({ do: 'ffa', on: true });
    t.do({ do: 'tally', put: { id: 'h', name: 'Hill Points', each: true, from: 0, show: 'all' } }).map({
      m: 'area',
      put: area({ at: box(10, 0, 0, 3, 3), gives: { counter: 'h', alone: 2, shared: 1, start: true } }),
    });
    const put = (who: string, x: number, y: number) => t.map({ m: 'place', at: { [t.id(who)]: [x, y] } });
    put('Ann', 0, 0);
    put('Bo', 8, 0).do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 5 }) });
    // the first turn of a fight holds nothing yet, and ending a turn there is worth nothing
    expect(t.by('Ann').counts).toBeUndefined();
    t.do({ do: 'next' });
    expect(t.by('Ann').counts).toBeUndefined();
    put('Bo', 1, 1).do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 1 });
    // once a round, however often a turn is taken back
    t.do({ do: 'previous' }).do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 1 });
    // pushed off before their turn comes round: nothing
    put('Bo', 6, 0).do({ do: 'next' });
    expect(t.by('Bo').counts).toBeUndefined();
    t.do({ do: 'next' });
    expect(t.by('Ann').counts).toEqual({ h: 3 });
  });
  it('are only shown where a player knows the map, and never when hidden', () => {
    const t = table(['Ann'])
      .map({ m: 'new', cols: 10, rows: 3 })
      .map({ m: 'walls', set: { '5,0,v': 'wall', '5,1,v': 'wall', '5,2,v': 'wall' } });
    t.map({ m: 'place', at: { [t.id('Ann')]: [0, 0] } })
      .map({ m: 'area', put: area({ at: box(10, 4, 0, 3, 1) }) })
      .map({ m: 'area', put: area({ id: 'b', name: 'Trap', at: [0], hidden: true }) });
    const v = look(t, 'Ann');
    expect(v.areas).toEqual([{ id: 'a', name: 'The Hill', color: '#aa3300', at: [4] }]);
    expect(JSON.stringify(v)).not.toContain('Trap');
  });
});

describe('smoke', () => {
  it('hides what is in and behind it, but blocks nobody', () => {
    const t = table(['Ann', 'Bo']).map({ m: 'new', cols: 12, rows: 3 }).do({ do: 'ffa', on: true });
    t.map({ m: 'place', at: { [t.id('Ann')]: [0, 1], [t.id('Bo')]: [10, 1] } });
    const sees = () => sights(scene(t), t.people()).sees([t.id('Ann')], t.by('Bo'));
    expect(sees()).toBe(true);
    t.map({ m: 'area', put: area({ smoke: true, at: box(12, 4, 0, 3, 3) }) });
    expect(sees()).toBe(false);
    t.map({ m: 'place', at: { [t.id('Bo')]: [5, 1] } });
    expect(sees()).toBe(false);
    expect(look(t, 'Ann').tokens.map((x) => x.id)).toEqual([t.id('Ann')]);
    // right beside each other, even in the smoke, they do
    t.map({ m: 'place', at: { [t.id('Ann')]: [4, 1] } });
    expect(sees()).toBe(true);
    t.map({ m: 'place', at: { [t.id('Bo')]: [6, 1] } });
    expect(sees()).toBe(false);
    const all = bodies(scene(t), t.people());
    expect(stepTo(t.e.map!, all[0], 1, 0, [], { edition: '2014', diagonals: 'simple' }).ok).toBe(true);
    t.map({ m: 'area-off', id: 'a' });
    expect(sees()).toBe(true);
  });
});

describe('a falling floor', () => {
  const start = (dice: number[] = []) => {
    const t = table(['Ann', 'Bo'], {}, dice)
      .map({ m: 'new', cols: 14, rows: 14 })
      .map({ m: 'floor', put: { size: 2, auto: true, random: 1, ring: 2 } });
    return t
      .map({ m: 'place', at: { [t.id('Ann')]: [6, 6], [t.id('Bo')]: [0, 0] } })
      .do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 5 }) });
  };
  const count = (t: ReturnType<typeof table>, c: string) => [...t.e.map!.floor!.state].filter((x) => x === c).length;
  it('warns, then falls when the next round begins', () => {
    const t = start([1]);
    expect(t.e.map!.floor!.state).toHaveLength(49);
    expect([count(t, '!'), count(t, 'o')]).toEqual([1, 0]);
    expect(t.e.map!.floor!.state[0]).toBe('!');
    expect(unfloored(t.e.map!, t.e.combatants)).toEqual([]);
    t.do({ do: 'next' }).do({ do: 'next' });
    // round 2: the first is gone, the rest of the outer ring and one more give warning
    expect([t.e.round, count(t, 'o'), count(t, '!')]).toEqual([2, 1, 24]);
    expect(unfloored(t.e.map!, t.e.combatants).map((c) => c.character)).toEqual(['Bo']);
    // going back and forth over the same moment changes nothing
    const was = t.e.map!.floor!.state;
    t.do({ do: 'previous' }).do({ do: 'next' });
    expect(t.e.map!.floor!.state).toBe(was);
    t.map({ m: 'token', ids: [t.id('Bo')], put: { height: 10 } });
    expect(unfloored(t.e.map!, t.e.combatants)).toEqual([]);
  });
  it('stops walkers but not fliers, on the server and on their own device', () => {
    const t = start([49]);
    t.map({ m: 'tiles', at: [at(t.e.map!, 8, 6)], to: 'o' });
    const id = t.id('Ann');
    t.map({ m: 'step', id, dx: 1, dy: 0, from: [6, 6] });
    expect(() => t.map({ m: 'step', id, dx: 1, dy: 0, from: [7, 6] })).toThrow('The floor is gone there.');
    const v = look(t, 'Ann');
    expect(v.floor![at(t.e.map!, 8, 6)]).toBe('o');
    const g = { cols: 14, rows: 14, ground: v.ground, walls: {}, fell: v.floor };
    const me = { id, x: 7, y: 6, size: 1, foe: false };
    expect(stepTo(g, me, 1, 0, [], { edition: '2014', diagonals: 'simple' }).why).toBe('The floor is gone there.');
    expect(reach(g, me, 10, [], { edition: '2014', diagonals: 'simple' }).has(at(t.e.map!, 8, 6))).toBe(false);
    t.map({ m: 'token', ids: [id], put: { height: 5 } }).map({ m: 'step', id, dx: 1, dy: 0, from: [7, 6] });
    expect(t.e.map!.tokens[id].x).toBe(8);
  });
  it('drops and warns apart from each other, and says how long it lasts', () => {
    const t = start([1, 1, 1, 1]);
    t.map({ m: 'fall', only: 'drop' });
    expect([count(t, '!'), count(t, 'o')]).toEqual([0, 1]);
    t.map({ m: 'fall', only: 'warn' });
    // a ring is due whenever the DM asks for more, and one more tile by chance
    expect([count(t, '!'), count(t, 'o')]).toEqual([24, 1]);
    // the round itself still goes on as it would have
    t.do({ do: 'next' }).do({ do: 'next' });
    expect(count(t, 'o')).toBe(25);
    const g = { cols: 10, rows: 10 };
    const f = newFloor(g, 2);
    expect(floorLasts(g, { ...f, random: 0, ring: 1 }, 1)).toBe(4);
    expect(floorLasts(g, { ...f, random: 5, ring: 0 }, 1)).toBe(6);
    expect(floorLasts(g, { ...f, random: 0, ring: 0 }, 1)).toBeUndefined();
    expect(floorLasts(g, { ...f, random: 0, ring: 0, state: 'o'.repeat(24) + '!' }, 5)).toBe(5);
    expect(floorLasts(g, { ...f, random: 0, ring: 1, state: '#'.repeat(25) }, 5)).toBe(5);
  });
  it('can be run by hand, and put back', () => {
    const t = start([49]);
    t.map({ m: 'keep' }).map({ m: 'tiles', at: [0, 1, 14], to: '!' });
    expect(count(t, '!')).toBe(2);
    t.map({ m: 'fall' });
    expect(count(t, 'o')).toBe(2);
    expect(changedSince(t.e, t.e.map!.start!).layers).toBe(1);
    t.map({ m: 'return', to: 'start', what: ['layers'] });
    expect(count(t, 'o')).toBe(0);
    t.map({ m: 'size', cols: 10, rows: 9 });
    expect(t.e.map!.floor!.state).toHaveLength(25);
  });
});

describe('things to pick up', () => {
  const thing = { id: 'k', name: 'Trophy', color: '#cc2233', x: 3, y: 0, lamp: [0, 10] as [number, number], worth: 6 };
  const start = () => {
    const t = table(['Ann', 'Bo'])
      .map({ m: 'new', cols: 20, rows: 3 })
      .do({ do: 'ffa', on: true })
      .map({ m: 'thing', put: thing });
    return t
      .map({ m: 'place', at: { [t.id('Ann')]: [0, 0], [t.id('Bo')]: [19, 0] } })
      .do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 5 }) });
  };
  it('are taken from within reach, carried along, and dropped by whoever is knocked out', () => {
    const t = start();
    const id = t.id('Ann');
    expect(() => t.map({ m: 'take', id, thing: 'k' })).toThrow('out of reach');
    t.map({ m: 'step', id, dx: 1, dy: 0, from: [0, 0] })
      .map({ m: 'step', id, dx: 1, dy: 0, from: [1, 0] })
      .map({ m: 'take', id, thing: 'k' });
    expect(() => t.map({ m: 'take', id: t.id('Bo'), thing: 'k' })).toThrow('Someone else has it.');
    t.map({ m: 'step', id, dx: 1, dy: 1, from: [2, 0] });
    expect(t.e.map!.things![0]).toMatchObject({ by: id, x: 3, y: 1 });
    expect(t.view('bo').combatants.find((c) => c.name === 'Ann')!.counts).toEqual([{ name: 'Carried', value: 6 }]);
    t.do({ do: 'knock-out', ids: [id] });
    expect(t.e.map!.things).toEqual([{ ...thing, x: 3, y: 1 }]);
  });
  it('light up whoever has them, and stay secret while hidden', () => {
    const t = start().map({ m: 'set', put: { light: 'dark' } });
    const sees = () => sights(scene(t), t.people()).sees([t.id('Bo')], t.by('Ann'));
    expect(sees()).toBe(false);
    t.map({ m: 'give', thing: 'k', to: t.id('Ann') });
    expect(sees()).toBe(true);
    expect(look(t, 'Bo').things).toMatchObject([{ name: 'Trophy', by: t.id('Ann'), x: 0, y: 0 }]);
    t.map({ m: 'thing', put: { ...t.e.map!.things![0], hidden: true } });
    expect(sees()).toBe(false);
    expect(look(t, 'Bo').things).toBeUndefined();
    // a wall in between keeps hands off
    t.map({ m: 'thing', put: { ...thing, x: 1 } }).map({ m: 'walls', set: { '1,0,v': 'wall' } });
    expect(() => t.map({ m: 'take', id: t.id('Ann'), thing: 'k' })).toThrow('out of reach');
  });
});

describe('counters', () => {
  it('count for everyone or for each, within limits, and show only to whom they should', () => {
    const t = table(['Ann', 'Bo']);
    t.do({ do: 'tally', put: { id: 'dc', name: 'DC', from: 12, max: 30, show: 'all' } })
      .do({ do: 'tally', put: { id: 'cr', name: 'Cracks', from: 0, show: 'dm' } })
      .do({ do: 'tally', put: { id: 'bank', name: 'Banked', each: true, from: 0, show: 'own' } });
    t.do({ do: 'count', id: 'dc', by: 1 })
      .do({ do: 'count', id: 'dc', by: 99 })
      .do({ do: 'count', id: 'cr', by: 1 })
      .do({ do: 'count', id: 'bank', ids: [t.id('Ann')], by: 4 });
    expect(t.view('ann').tallies).toEqual([{ name: 'DC', value: 30, max: 30 }]);
    expect(JSON.stringify(t.view('ann'))).not.toContain('Cracks');
    expect(t.view('ann').combatants.map((c) => c.counts)).toEqual([[{ name: 'Banked', value: 4 }], undefined]);
    expect(JSON.stringify(t.view())).not.toContain('Banked');
    // renaming keeps the count; a reset begins again
    t.do({ do: 'tally', put: { id: 'dc', name: 'Core DC', from: 12, max: 30, show: 'all' } });
    expect(t.view().tallies).toEqual([{ name: 'Core DC', value: 30, max: 30 }]);
    t.do({ do: 'reset' });
    expect(t.view().tallies![0].value).toBe(12);
    t.do({ do: 'tally-off', id: 'bank' });
    expect(t.e.tallies).toHaveLength(2);
  });
  it('turns away what makes no sense', () => {
    expect(() =>
      checkOp({ do: 'map', map: { m: 'thing', put: { id: 'x', name: '', color: '#000000', x: 0, y: 0 } } }),
    ).toThrow();
    expect(() => checkOp({ do: 'map', map: { m: 'tiles', at: [0], to: '?' } })).toThrow();
    const e = {
      ...newEncounter('e', 'x', '2014'),
      map: { ...newMap(5, 5), floor: { size: 2, state: '...', random: 0, ring: 0 } },
    };
    expect(() => checkEncounter(e)).toThrow('tiles');
    expect(sizeOf({}, undefined)).toBe(1);
  });
});
