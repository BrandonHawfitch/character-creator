import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import {
  act,
  type Encounter,
  newEncounter,
  type Op,
  type Person,
  personOf,
  playerView,
  SETTINGS,
  stuck,
  type World,
} from '../shared/fight/index.ts';
import { NoMove } from '../shared/map/index.ts';
import {
  at,
  beside,
  canSee,
  changedSince,
  feetLeft,
  newMap,
  pack,
  reach,
  sights,
  spots,
  stepTo,
  unpack,
  type BattleMap,
  type MapOp,
  type Walker,
} from '../shared/map/index.ts';
import { checkEncounter } from '../shared/schema.ts';
import type { Character } from '../shared/types.ts';
import { c14, make } from './helpers.ts';

const hero = (id: string, owner: string, over: Partial<Character['play']> = {}): Character => {
  const c = make('2014', 'fighter', 5, [16, 12, 14, 8, 10, 10], {}, { name: id });
  return { ...c, id, ownerId: owner, play: { ...c.play, ...over } };
};
/** Ann's Aria and Ben's Bo in one party, and a goblin. */
function table(chars = [hero('Aria', 'ann'), hero('Bo', 'ben')]) {
  let n = 0;
  const all = new Map(chars.map((c) => [c.id, c]));
  const t = {
    e: newEncounter('e', 'Test', '2014') as Encounter,
    all,
    people: (): Record<string, Person> =>
      Object.fromEntries([...all.values()].map((c) => [c.id, personOf(c, compute(c, c14))])),
    do(op: Op) {
      const w: World = { people: t.people(), settings: SETTINGS, id: () => `i${++n}`, d: () => 10, now: () => 0 };
      const r = act(t.e, op, w);
      t.e = checkEncounter(r.e);
      for (const x of r.chars) all.set(x.id, x.f(all.get(x.id)!, compute(all.get(x.id)!, c14)));
      return t;
    },
    map(map: MapOp) {
      return t.do({ do: 'map', map });
    },
    id: (name: string) => t.e.combatants.find((c) => c.character === name || c.name === name)!.id,
    scene: () => ({ combatants: t.e.combatants, map: t.e.map! }),
    level: (who: string, x: number, y: number) => sights(t.scene(), t.people()).of(t.id(who)).level[at(t.e.map!, x, y)],
    sees: (who: string, whom: string) =>
      spots(
        t.scene(),
        t.people(),
        sights(t.scene(), t.people()).of(t.id(who)),
        t.e.combatants.find((c) => c.id === t.id(whom))!,
      ),
    knows: (who: string, whom: string) =>
      sights(t.scene(), t.people()).sees(
        [t.id(who)],
        t.e.combatants.find((c) => c.id === t.id(whom))!,
      ),
    tok: (who: string) => t.e.map!.tokens[t.id(who)],
  };
  t.do({ do: 'add-characters', ids: chars.map((c) => c.id) })
    .do({ do: 'add-monsters', block: c14.monsters.goblin, qty: 1 })
    .map({ m: 'new', cols: 20, rows: 10 });
  return t;
}
/** A wall from top to bottom on the left side of column x, with a door in row d. */
const wall = (x: number, d?: number, kind: 'door' | 'open' = 'door') => ({
  m: 'walls' as const,
  set: Object.fromEntries(Array.from({ length: 10 }, (_, y) => [`${x},${y},v`, y === d ? kind : ('wall' as const)])),
});

describe('sight', () => {
  it('packs squares and brings them back', () => {
    const b = Uint8Array.from({ length: 23 }, (_, i) => Number(i % 3 === 0));
    expect([...unpack(pack(b), 23)]).toEqual([...b]);
  });
  it('walls, closed doors and solid squares stop it; windows and open doors don’t', () => {
    const g = newMap(10, 10);
    const w = (walls: BattleMap['walls'], ground = g.ground) => canSee({ ...g, walls, ground }, 2, 5, 7, 5);
    const line = (kind: any) => Object.fromEntries(Array.from({ length: 10 }, (_, y) => [`5,${y},v`, kind]));
    expect(w({})).toBe(true);
    for (const k of ['wall', 'secret', 'door', 'locked']) expect(w(line(k)), k).toBe(false);
    for (const k of ['window', 'open']) expect(w(line(k)), k).toBe(true);
    const rock = [...g.ground];
    for (let y = 0; y < 10; y++) rock[y * 10 + 5] = '#';
    expect(w({}, rock.join(''))).toBe(false);
    expect(canSee({ ...g, ground: rock.join('') }, 2, 5, 5, 5)).toBe(true); // the rock face itself
    // no peeking between two walls that meet at a corner
    expect(
      canSee({ ...g, walls: { '5,4,v': 'wall', '4,5,h': 'wall', '5,5,h': 'wall', '5,5,v': 'wall' } }, 4, 4, 5, 5),
    ).toBe(false);
  });
  it('light, darkvision and lamps', () => {
    const t = table([hero('Aria', 'ann')])
      .map({ m: 'place', at: {} })
      .map({ m: 'set', put: { light: 'dark' } });
    t.map({ m: 'place', at: { [t.id('Aria')]: [0, 5] } });
    expect(t.level('Aria', 0, 5)).toBe(2); // always knows where they stand
    expect(t.level('Aria', 3, 5)).toBe(0);
    t.map({ m: 'token', ids: [t.id('Aria')], put: { lamp: [20, 40] } });
    expect([t.level('Aria', 4, 5), t.level('Aria', 7, 5), t.level('Aria', 9, 5)]).toEqual([3, 2, 0]);
    t.map({ m: 'token', ids: [t.id('Aria')], put: { lamp: null } }).map({
      m: 'lamps',
      lamps: [{ id: 'l', x: 15, y: 5, bright: 10, dim: 20 }],
    });
    expect([t.level('Aria', 15, 5), t.level('Aria', 7, 5)]).toEqual([3, 0]);
    // the goblin's own darkvision
    t.map({ m: 'place', at: { [t.id('Goblin')]: [0, 0] } }).map({ m: 'lamps', lamps: [] });
    expect([t.level('Goblin', 5, 0), t.level('Goblin', 15, 0)]).toEqual([2, 0]);
  });
  it('being blinded, and being invisible', () => {
    const t = table([hero('Aria', 'ann', { conditions: ['Blinded'] }), hero('Bo', 'ben')]);
    t.map({ m: 'place', at: { [t.id('Aria')]: [1, 1], [t.id('Bo')]: [3, 1], [t.id('Goblin')]: [6, 1] } }).map({
      m: 'team',
      ids: [t.id('Aria')],
      to: '',
    });
    expect([t.sees('Aria', 'Goblin'), t.sees('Bo', 'Goblin')]).toEqual([false, true]);
    t.do({ do: 'tag', ids: [t.id('Goblin')], text: 'Invisible' });
    expect(t.sees('Bo', 'Goblin')).toBe(false);
  });
});

describe('fog and alliances', () => {
  const split = () => {
    const t = table();
    return t
      .map(wall(10))
      .map({ m: 'place', at: { [t.id('Aria')]: [2, 5], [t.id('Bo')]: [15, 5], [t.id('Goblin')]: [18, 5] } })
      .do({ do: 'start', rolls: { [t.id('Aria')]: 20, [t.id('Bo')]: 15, [t.id('Goblin')]: 5 } });
  };
  it('allies share sight; breaking up takes it away but not the memory; making up brings it back', () => {
    const t = split();
    expect([t.sees('Aria', 'Bo'), t.sees('Aria', 'Goblin'), t.level('Aria', 18, 5)]).toEqual([true, true, 3]);
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'two' });
    expect([t.sees('Aria', 'Bo'), t.sees('Aria', 'Goblin'), t.level('Aria', 18, 5), t.sees('Bo', 'Goblin')]).toEqual([
      false,
      false,
      1,
      true,
    ]);
    // out of sight, out of the turn order, with health no longer exact
    const s = sights(t.scene(), t.people()).of(t.id('Aria'));
    const v = playerView(
      t.e,
      t.people(),
      SETTINGS,
      'ann',
      [],
      (c) => c.character === 'Aria' || spots(t.scene(), t.people(), s, c),
    );
    expect(v.combatants.map((c) => c.name)).toEqual(['Aria']);
    // side by side but not allied: seen, in words only
    t.map({ m: 'place', at: { [t.id('Bo')]: [3, 5] } });
    expect(t.sees('Aria', 'Bo')).toBe(true);
    expect(playerView(t.e, t.people(), SETTINGS, 'ann').combatants.find((c) => c.name === 'Bo')).toMatchObject({
      health: 'healthy',
    });
    expect(playerView(t.e, t.people(), SETTINGS, 'ann').combatants.find((c) => c.name === 'Bo')!.hp).toBeUndefined();
    t.map({ m: 'place', at: { [t.id('Bo')]: [15, 5] } }).map({ m: 'team', ids: [t.id('Bo')], to: 'party' });
    expect(t.sees('Aria', 'Goblin')).toBe(true);
  });
  it('the brush always wins, the most personal stroke first', () => {
    const t = split().map({ m: 'team', ids: [], to: '' });
    const i = at(t.e.map!, 18, 5);
    const [a, b] = [`c:${t.id('Aria')}`, `c:${t.id('Bo')}`];
    t.map({ m: 'brush', who: 'all', at: [i], to: '-' });
    expect([t.level('Aria', 18, 5), t.level('Bo', 18, 5), t.sees('Bo', 'Goblin')]).toEqual([0, 0, false]);
    t.map({ m: 'brush', who: a, at: [i], to: '+' });
    // allies pass on what was painted for one of them, unless they share no sight
    expect([t.level('Aria', 18, 5), t.level('Bo', 18, 5)]).toEqual([3, 3]);
    t.map({ m: 'set', put: { share: 'place' } });
    expect([t.level('Aria', 18, 5), t.level('Bo', 18, 5)]).toEqual([3, 0]);
    t.map({ m: 'set', put: { share: 'sight' } });
    t.map({ m: 'brush', who: 't:party', at: [i], to: '+' }).map({ m: 'brush', who: b, at: [i], to: '-' });
    expect([t.sees('Aria', 'Goblin'), t.sees('Bo', 'Goblin')]).toEqual([true, false]);
    for (const who of ['all', a, b, 't:party']) t.map({ m: 'brush', who, at: 'all', to: '.' });
    expect(t.e.map!.brush).toEqual({});
    expect(t.level('Bo', 18, 5)).toBe(3);
  });
  it('allies share sight and position, position only, or nothing', () => {
    const t = split();
    const both = () => [t.knows('Aria', 'Bo'), t.knows('Aria', 'Goblin'), t.level('Aria', 18, 5) >= 2];
    expect(both()).toEqual([true, true, true]);
    t.map({ m: 'set', put: { share: 'place' } });
    expect(both()).toEqual([true, false, false]);
    t.map({ m: 'set', put: { share: 'none' } });
    expect(both()).toEqual([false, false, false]);
    // where an ally is stays known when nobody can see them, unless the DM hides that square
    t.map({ m: 'set', put: { share: 'place' } }).do({ do: 'tag', ids: [t.id('Bo')], text: 'Invisible' });
    expect(t.knows('Aria', 'Bo')).toBe(true);
    t.map({ m: 'brush', who: `c:${t.id('Aria')}`, at: [at(t.e.map!, 15, 5)], to: '-' });
    expect(t.knows('Aria', 'Bo')).toBe(false);
  });
  it('a new ally shares what they explored, for as long as they are allies', () => {
    const t = split();
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'two' })
      .map({ m: 'forget', who: 'all', at: 'all' })
      .map({ m: 'place', at: { [t.id('Bo')]: [16, 5] } })
      .map({ m: 'set', put: { light: 'dark' } });
    expect([t.level('Aria', 18, 5), t.level('Bo', 18, 5)]).toEqual([0, 1]);
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'party' });
    expect(t.level('Aria', 18, 5)).toBe(1);
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'two' });
    expect(t.level('Aria', 18, 5)).toBe(0);
  });
  it('monsters know about their own hidden side; players don’t', () => {
    const t = split().do({ do: 'add-monsters', block: c14.monsters.goblin, qty: 1, hidden: true });
    const [g, h] = [false, true].map((x) => t.e.combatants.find((c) => !c.character && !!c.hidden === x)!.id);
    t.map({ m: 'place', at: { [h]: [17, 5] } });
    const on = sights(t.scene(), t.people());
    const hid = t.e.combatants.find((c) => c.id === h)!;
    expect([hid.hidden, on.sees([g], hid), on.sees([h], hid), on.sees([t.id('Bo')], hid), on.sees('all', hid)]).toEqual(
      [true, true, true, false, false],
    );
  });
  it('says why a square is seen or not', () => {
    const t = split();
    const why = (who: string, x: number) =>
      sights(t.scene(), t.people()).why(t.id(who), x, 5, (c) => c.character ?? c.name);
    expect([why('Aria', 4), why('Aria', 18)]).toEqual(['In clear view.', 'Seen through Bo, who shares sight.']);
    t.map({ m: 'set', put: { share: 'none' } }).map({ m: 'forget', who: 'all', at: 'all' });
    expect(why('Aria', 18)).toMatch(/Not seen. Something is in the way/);
    t.map({ m: 'set', put: { light: 'dark' } }).map({ m: 'forget', who: 'all', at: 'all' });
    expect(why('Aria', 4)).toMatch(/Too dark, and no darkvision/);
    t.map({ m: 'brush', who: 'all', at: [at(t.e.map!, 4, 5)], to: '-' });
    expect(why('Aria', 4)).toBe('Hidden, because you painted it for everyone.');
  });
  it('a player opens a secret door only from beside it, and closed it is a secret again', () => {
    const t = split().map({ m: 'walls', set: { '10,5,v': 'secret' } });
    const try_ = (edge: string) => () => t.map({ m: 'door', edge, to: 'open', id: t.id('Aria') });
    t.map({ m: 'place', at: { [t.id('Aria')]: [7, 5] } });
    // from afar a secret door and a plain wall give the same answer
    expect(try_('10,5,v')).toThrow('There is no door there.');
    expect(try_('10,4,v')).toThrow('There is no door there.');
    t.map({ m: 'place', at: { [t.id('Aria')]: [9, 5] } });
    expect(try_('10,4,v')).toThrow('There is no door there.');
    try_('10,5,v')();
    expect(t.e.map!.walls['10,5,v']).toBe('ajar');
    t.map({ m: 'door', edge: '10,5,v', to: 'door', id: t.id('Aria') });
    expect(t.e.map!.walls['10,5,v']).toBe('secret');
    // out of reach it answers like any wall, and up close it opens again
    t.map({ m: 'place', at: { [t.id('Aria')]: [5, 5] } });
    expect(try_('10,5,v')).toThrow('There is no door there.');
    // the DM can open and close one from anywhere
    t.map({ m: 'door', edge: '10,5,v', to: 'open' });
    expect(t.e.map!.walls['10,5,v']).toBe('ajar');
    t.map({ m: 'door', edge: '10,5,v', to: 'door' });
    expect(t.e.map!.walls['10,5,v']).toBe('secret');
    // an ordinary door stays ordinary
    t.map({ m: 'walls', set: { '10,5,v': 'door' } })
      .map({ m: 'door', edge: '10,5,v', to: 'open' })
      .map({ m: 'door', edge: '10,5,v', to: 'door' });
    expect(t.e.map!.walls['10,5,v']).toBe('door');
  });
  it('someone large reaches the lines around their space, not the ones inside it', () => {
    const w = { x: 4, y: 4, size: 2 };
    expect(['4,4,v', '6,5,v', '5,4,h', '5,6,h'].every((k) => beside(w, k))).toBe(true);
    expect(['5,4,v', '4,5,h', '7,4,v', '4,3,h'].some((k) => beside(w, k))).toBe(false);
  });
  it('forgetting, and nothing remembered while the map is being prepared', () => {
    const t = table().map({ m: 'place', at: {} });
    t.map({ m: 'place', at: { [t.id('Aria')]: [2, 5] } });
    expect(t.e.map!.seen).toEqual({});
    t.do({ do: 'start' }).map({ m: 'set', put: { light: 'dark' } });
    expect(t.level('Aria', 9, 5)).toBe(1);
    t.map({ m: 'forget', who: 'all', at: 'all' });
    expect(t.level('Aria', 9, 5)).toBe(0);
  });
  it('the shared screen knows only what everyone knows', () => {
    const t = split();
    const all = () => {
      const s = sights(t.scene(), t.people()).all();
      return [s.level[at(t.e.map!, 2, 5)], s.level[at(t.e.map!, 15, 5)]];
    };
    expect(all()).toEqual([3, 3]);
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'two' });
    expect(all()).toEqual([1, 1]);
  });
  it('and in a fight without characters, what the creatures that players run see', () => {
    const t = table([]);
    for (const name of ['Golem', 'Rat', 'Ghost']) t.do({ do: 'add-quick', name, hp: 10, ac: 10, init: 0, side: 'foe' });
    t.do({ do: 'set', ids: [t.id('Ghost')], put: { hidden: true } });
    t.map({ m: 'new', cols: 20, rows: 10 }).map({
      m: 'place',
      at: { [t.id('Golem')]: [2, 5], [t.id('Rat')]: [15, 5], [t.id('Ghost')]: [18, 5] },
    });
    const all = () => {
      const s = sights(t.scene(), t.people());
      const there = (name: string) =>
        s.sees(
          'all',
          t.e.combatants.find((c) => c.name === name)!,
        );
      return [s.all().level[at(t.e.map!, 10, 5)], there('Golem'), there('Ghost')];
    };
    // the DM's own monsters give nothing away
    expect(all()).toEqual([0, false, false]);
    t.do({ do: 'set', ids: [t.id('Golem'), t.id('Ghost')], put: { players: ['ann'] } });
    expect(all()).toEqual([3, true, false]);
  });
});

describe('moving', () => {
  const w = (o: Partial<Walker> = {}): Walker => ({ id: 'a', x: 4, y: 4, size: 1, foe: false, ...o });
  const o = { edition: '2014', diagonals: 'simple' } as const;
  it('walls, corners, difficult ground, crawling, and other creatures', () => {
    const g = newMap(10, 10);
    expect(stepTo(g, w(), 1, 0, [], o)).toMatchObject({ ok: true, cost: 5 });
    expect(stepTo({ ...g, walls: { '5,4,v': 'wall' } }, w(), 1, 0, [], o).ok).toBe(false);
    expect(stepTo({ ...g, walls: { '5,4,v': 'wall' } }, w(), 1, 1, [], o).why).toMatch(/corner/);
    expect(stepTo({ ...g, walls: { '5,4,v': 'open' } }, w(), 1, 0, [], o).ok).toBe(true);
    expect(stepTo(g, w({ x: 0 }), -1, 0, [], o).ok).toBe(false);
    const ground = [...g.ground];
    ground[at(g, 5, 4)] = 'd';
    expect(stepTo({ ...g, ground: ground.join('') }, w(), 1, 0, [], o).cost).toBe(10);
    expect(stepTo({ ...g, ground: ground.join('') }, w({ crawling: true }), 1, 0, [], o).cost).toBe(15);
    const foe = { id: 'g', x: 5, y: 4, size: 1, foe: true };
    expect(stepTo(g, w(), 1, 0, [foe], o).ok).toBe(false);
    expect(stepTo(g, w(), 1, 0, [{ ...foe, size: 3 }], o)).toMatchObject({ ok: true, cost: 10 });
    expect(stepTo(g, w(), 1, 0, [{ ...foe, down: true }], o).ok).toBe(true);
    expect(stepTo(g, w(), 1, 0, [{ ...foe, foe: false }], o)).toMatchObject({ ok: true, cost: 10, shared: true });
    expect(stepTo(g, w(), 1, 0, [{ ...foe, foe: false }], { ...o, edition: '2024' }).cost).toBe(5);
    expect(stepTo(g, w({ diag: 1 }), 1, 1, [], { ...o, diagonals: 'alternate' }).cost).toBe(10);
  });
  it('shows how far you can get', () => {
    const r = reach(newMap(20, 20), w({ x: 10, y: 10 }), 30, [], o);
    expect(r.size).toBe(13 * 13); // six squares each way, and back to the start
    expect(
      reach(
        { ...newMap(20, 20), walls: { '11,10,v': 'wall', '10,10,v': 'wall', '10,10,h': 'wall', '10,11,h': 'wall' } },
        w({ x: 10, y: 10 }),
        30,
        [],
        o,
      ).size,
    ).toBe(0);
  });
  it('a turn: feet, taking steps back, dashing, standing up, doors, and a new turn', () => {
    const t = table([hero('Aria', 'ann', { conditions: ['Prone'] }), hero('Bo', 'ben')]).map(wall(5, 5));
    const id = t.id('Aria');
    t.map({ m: 'place', at: { [id]: [2, 5], [t.id('Bo')]: [2, 7], [t.id('Goblin')]: [8, 5] } }).do({
      do: 'start',
      rolls: { [id]: 20, [t.id('Bo')]: 15, [t.id('Goblin')]: 5 },
    });
    const left = () => feetLeft(t.tok('Aria'), 30);
    const step = (dx: number, dy = 0) => t.map({ m: 'step', id, dx, dy, from: [t.tok('Aria').x, t.tok('Aria').y] });
    t.map({ m: 'stand', id });
    expect([left(), t.all.get('Aria')!.play.conditions]).toEqual([15, []]);
    step(1);
    expect([left(), t.tok('Aria').x]).toEqual([10, 3]);
    t.map({ m: 'back', id });
    expect([left(), t.tok('Aria').x]).toEqual([15, 2]);
    expect(() => t.map({ m: 'door', edge: '5,5,v', to: 'open', id })).toThrow(/reach/);
    step(1);
    step(1);
    expect(() => step(1)).toThrow(/door is closed/);
    // opening it shows the goblin, so the steps so far stand
    t.map({ m: 'door', edge: '5,5,v', to: 'open', id });
    expect(t.sees('Aria', 'Goblin')).toBe(true);
    expect(() => t.map({ m: 'back', id })).toThrow(NoMove);
    step(1);
    expect(() => step(1)).toThrow(/takes 5 feet and you have 0/);
    t.map({ m: 'dash', id });
    expect([left(), t.all.get('Aria')!.play.turn?.action]).toEqual([30, true]);
    t.map({ m: 'back', id });
    expect([left(), t.all.get('Aria')!.play.turn?.action]).toEqual([0, false]);
    expect(() => t.map({ m: 'step', id, dx: 1, dy: 0, from: [0, 0] })).toThrow(/moved/);
    t.do({ do: 'next' }).do({ do: 'next' }).do({ do: 'next' });
    expect(left()).toBe(30);
    // running the encounter again leaves the map alone, unless asked to put it back to when the fight began
    const seen = t.e.map!.seen;
    t.do({ do: 'reset' });
    expect([t.tok('Aria').x, t.e.map!.walls['5,5,v'], t.e.map!.seen, t.e.map!.open]).toEqual([5, 'open', seen, true]);
    t.do({ do: 'reset', map: { to: 'fight', what: ['places', 'doors', 'seen'] }, close: true });
    expect([t.tok('Aria').x, t.e.map!.walls['5,5,v'], t.e.map!.seen, t.e.map!.open]).toEqual([
      2,
      'door',
      {},
      undefined,
    ]);
  });
  it('only the DM’s own starting point is the starting point, and each part goes back by itself', () => {
    const t = table();
    const [a, b, g] = ['Aria', 'Bo', 'Goblin'].map(t.id);
    const m = () => t.e.map!;
    expect(() => t.map({ m: 'return', to: 'start', what: ['places'] })).toThrow(/nothing saved/);
    t.map({ m: 'walls', set: { '5,5,v': 'secret', '9,1,v': 'wall' } })
      .map({ m: 'place', at: { [a]: [2, 5], [b]: [3, 5] } })
      .map({ m: 'token', ids: [a], put: { lamp: [20, 40] } })
      .map({ m: 'keep' });
    const start = m().start!;
    // two fights and some drawing later, it is still the same
    for (let i = 0; i < 2; i++)
      t.map({ m: 'place', at: { [a]: [7 + i, 7] } })
        .do({ do: 'start', rolls: { [a]: 20 } })
        .do({ do: 'end' });
    t.map({ m: 'place', at: { [g]: [12, 2] } })
      .map({ m: 'walls', set: { '5,5,v': 'open', '14,1,v': 'wall', '9,1,v': '', '15,1,v': 'door' } })
      .map({ m: 'team', ids: [b], to: 'two' })
      .map({ m: 'brush', who: 'all', at: [0], to: '-' })
      .map({ m: 'set', put: { light: 'dark' } });
    expect(m().start).toEqual(start);
    expect(m().home!.tokens[a]).toMatchObject({ x: 8 });
    expect(changedSince(t.e, start)).toMatchObject({ places: 1, doors: 1, fog: 1, groups: 1, build: 4 });
    // doors go back without losing what was drawn since
    t.map({ m: 'return', to: 'start', what: ['doors'] });
    expect(m().walls).toEqual({ '5,5,v': 'secret', '14,1,v': 'wall', '15,1,v': 'door' });
    expect(t.tok('Aria').x).toBe(8);
    t.map({ m: 'return', to: 'start', what: ['places', 'seen', 'fog', 'groups'] });
    expect([t.tok('Aria'), t.tok('Goblin'), m().brush, m().teams, m().light]).toEqual([
      { x: 2, y: 5, lamp: [20, 40] },
      { x: 12, y: 2 },
      {},
      {},
      'dark',
    ]);
    t.map({ m: 'return', to: 'start', what: ['build'] });
    expect([m().walls, m().light]).toEqual([{ '5,5,v': 'secret', '9,1,v': 'wall' }, 'bright']);
    expect(Object.values(changedSince(t.e, start)).every((n) => !n)).toBe(true);
    // it follows the map's size, and someone who has left isn't brought back
    t.map({ m: 'size', cols: 8, rows: 8 });
    expect(m().start!.walls).toEqual({ '5,5,v': 'secret' });
    t.do({ do: 'remove', ids: [b] }).map({ m: 'return', to: 'start', what: ['places'] });
    expect(Object.keys(m().tokens)).toEqual([a]);
    expect(t.map({ m: 'keep', clear: true }).e.map!.start).toBeUndefined();
  });
  it('nobody ends a turn in someone else’s space, and speed comes from the sheet', () => {
    const t = table([hero('Aria', 'ann'), hero('Bo', 'ben')]);
    const id = t.id('Aria');
    t.map({ m: 'place', at: { [id]: [2, 5], [t.id('Bo')]: [3, 5] } }).do({
      do: 'start',
      rolls: { [id]: 20, [t.id('Bo')]: 1, [t.id('Goblin')]: 1 },
    });
    t.map({ m: 'step', id, dx: 1, dy: 0, from: [2, 5] });
    expect(stuck(t.e, t.people())).toMatch(/someone else/);
    t.map({ m: 'back', id });
    expect(stuck(t.e, t.people())).toBeUndefined();
    t.all.set('Aria', K.toggleCondition(t.all.get('Aria')!, 'Grappled'));
    expect(() => t.map({ m: 'step', id, dx: 1, dy: 0, from: [2, 5] })).toThrow(/can’t move/);
  });
  it('those who leave the fight leave the map, and a smaller map keeps what fits', () => {
    const t = table();
    t.map({ m: 'place', at: { [t.id('Goblin')]: [2, 2], [t.id('Bo')]: [18, 8] } })
      .map({ m: 'walls', set: { '15,2,v': 'wall', '3,3,h': 'wall', '99,1,v': 'wall' } })
      .map({ m: 'size', cols: 10, rows: 12 });
    expect(Object.keys(t.e.map!.walls)).toEqual(['3,3,h']);
    expect(Object.keys(t.e.map!.tokens)).toEqual([t.id('Goblin')]);
    t.do({ do: 'remove', ids: [t.id('Goblin')] });
    expect(t.e.map!.tokens).toEqual({});
  });
});
