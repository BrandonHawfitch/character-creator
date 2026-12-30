/** Other ways to move: flying, jumping, teleporting and passing through things. And areas players put on the map. */
import { describe, expect, it } from 'vitest';
import { type BattleMap, edge, leapTo, type MapOp } from '../shared/map/index.ts';
import { hero, tableOf } from './table.ts';

/** Two heroes on a map 20 squares wide, with a fight under way and A's turn. */
function field(change: (t: ReturnType<typeof tableOf>) => void = () => {}) {
  const t = tableOf([hero('A'), hero('B')]);
  t.do({ do: 'add-characters', ids: ['A', 'B'] });
  t.map({ m: 'new', cols: 20, rows: 8 });
  t.map({ m: 'place', at: { [t.id('A')]: [2, 2], [t.id('B')]: [12, 6] } });
  change(t);
  t.do({ do: 'initiative', set: { [t.id('A')]: 20, [t.id('B')]: 10 } });
  t.do({ do: 'start' });
  const me = t.id('A');
  const token = () => t.e.map!.tokens[me];
  const go = (m: Record<string, unknown>) => t.map({ id: me, ...m } as MapOp);
  const walk = (dx: number, n = 1) => {
    for (let i = 0; i < n; i++) go({ m: 'step', dx, dy: 0, from: [token().x, token().y] });
  };
  return { t, me, token, go, walk };
}
const ground = (at: number[], to: string): MapOp => ({ m: 'ground', at, to }) as MapOp;

describe('jumping', () => {
  // Strength 17 or so jumps 15 feet with a run-up, and half that without
  it('clears rough ground, and needs a run-up for the full distance', () => {
    const { token, go, walk } = field((t) => t.map(ground([45, 46], 'd')));
    expect(() => go({ m: 'leap', to: [5, 2] })).toThrow(/you can jump 5/);
    walk(1, 2);
    expect(token().moved).toBe(10);
    go({ m: 'leap', to: [7, 2] });
    // on foot, the two rough squares would have cost 25 feet
    expect(token()).toMatchObject({ x: 7, y: 2, moved: 25 });
    expect(() => go({ m: 'leap', to: [10, 2] })).toThrow(/15 feet and you have 5 left/);
  });
  it('doesn’t go through walls, and can be taken back', () => {
    const { token, go, walk } = field((t) =>
      t.map({ m: 'walls', set: Object.fromEntries([...Array(8)].map((_, y) => [edge(5, y, 1, 0), 'wall'])) }),
    );
    walk(1, 2);
    expect(() => go({ m: 'leap', to: [7, 2] })).toThrow(/wall/);
    go({ m: 'leap', to: [4, 4] });
    go({ m: 'back' });
    expect(token()).toMatchObject({ x: 4, y: 2, moved: 10 });
  });
  it('is farther with magic', () => {
    const { token, go } = field();
    go({ m: 'leap', to: [5, 2], far: true });
    expect(token()).toMatchObject({ x: 5, moved: 15 });
  });
  it('crosses a floor that is gone, but not onto it', () => {
    const { t } = field((x) => {
      x.map({ m: 'floor', put: { size: 1 } });
      x.map({ m: 'tiles', at: [43], to: 'o' });
    });
    const m = t.e.map as BattleMap;
    const w = { id: 'A', x: 2, y: 2, size: 1, foe: false };
    const o = { edition: '2014' as const, diagonals: 'simple' as const, feet: 15 };
    expect(leapTo(m, w, [3, 2], [], o).why).toMatch(/floor is gone/);
    expect(leapTo(m, w, [4, 2], [], o)).toMatchObject({ ok: true, cost: 10 });
  });
});

describe('flying', () => {
  it('costs feet to climb, and passes over rough ground', () => {
    const { token, go, walk } = field((t) => t.map(ground([43, 44], 'd')));
    go({ m: 'rise', by: 10 });
    expect(token()).toMatchObject({ height: 10, moved: 10 });
    walk(1, 2);
    expect(token()).toMatchObject({ x: 4, moved: 20 });
    go({ m: 'back' });
    expect(token()).toMatchObject({ x: 3, height: 10 });
    go({ m: 'rise', by: -10 });
    expect(token().height).toBeUndefined();
    go({ m: 'back' });
    expect(token()).toMatchObject({ height: 10, moved: 15 });
    expect(() => go({ m: 'rise', by: -15 })).toThrow(/on the ground/);
  });
  it('stops at the ceiling', () => {
    const { go } = field((t) => t.map({ m: 'set', put: { ceiling: 5 } }));
    expect(() => go({ m: 'rise', by: 10 })).toThrow(/higher than 5/);
  });
});

describe('teleporting and passing through', () => {
  const walled = (t: ReturnType<typeof tableOf>) =>
    t.map({ m: 'walls', set: Object.fromEntries([...Array(8)].map((_, y) => [edge(4, y, 1, 0), 'window'])) });
  it('teleports past a window without using feet', () => {
    const { t, token, go } = field(walled);
    go({ m: 'blink', to: [8, 2], feet: 30 });
    expect(token()).toMatchObject({ x: 8, y: 2 });
    expect(token().moved ?? 0).toBe(0);
    expect(t.e.log.some((l) => /teleported 30 feet/.test(l.text))).toBe(true);
    expect(() => go({ m: 'blink', to: [18, 2], feet: 30 })).toThrow(/50 feet away/);
    expect(() => go({ m: 'blink', to: [12, 6], feet: 30 })).toThrow(/Someone is in that space/);
  });
  it('doesn’t land where nobody can see', () => {
    const { t, go } = field((t) =>
      t.map({ m: 'walls', set: Object.fromEntries([...Array(8)].map((_, y) => [edge(4, y, 1, 0), 'wall'])) }),
    );
    // an ally over there would see it for them
    t.map({ m: 'team', ids: [t.id('B')], to: '' });
    t.map({ m: 'forget', who: 'all', at: 'all' });
    expect(() => go({ m: 'blink', to: [8, 2], feet: 60 })).toThrow(/don’t know what’s there/);
  });
  it('walks through walls only when told to, and the log says so', () => {
    const { t, token, go, walk } = field(walled);
    walk(1, 2);
    expect(() => walk(1)).toThrow(/wall/);
    go({ m: 'step', dx: 1, dy: 0, from: [4, 2], through: true });
    expect(token()).toMatchObject({ x: 5, moved: 15 });
    expect(t.e.log.some((l) => /passed through something solid/.test(l.text))).toBe(true);
  });
});

describe('areas players put on the map', () => {
  const web = { m: 'lay', name: 'Web', shape: { kind: 'cube', feet: 20 }, to: [6, 3], slow: true };
  it('are difficult terrain until they are taken off', () => {
    const { t, token, go, walk } = field();
    go(web);
    const [a] = t.e.map!.areas!;
    expect(a.at).toHaveLength(16);
    walk(1, 2);
    expect(token()).toMatchObject({ x: 4, moved: 15 });
    // laid again, it moves instead of doubling
    go({ ...web, to: [15, 4] });
    expect(t.e.map!.areas).toHaveLength(1);
    expect(() => t.map({ m: 'unlay', id: t.id('B'), area: t.e.map!.areas![0].id })).toThrow(/already gone/);
    go({ m: 'unlay', area: t.e.map!.areas![0].id });
    expect(t.e.map!.areas).toHaveLength(0);
  });
});
