/** Ranges and areas, read from the words of a spell, and the squares they cover. */
import { describe, expect, it } from 'vitest';
import { aimOfAttack, aimOfSpell, coverOf, newMap, edge, shapeIn } from '../shared/map/index.ts';
import type { Content } from '../shared/types.ts';
import { c14, c24 } from './helpers.ts';

const spell = (c: Content, name: string) => aimOfSpell(Object.values(c.spells).find((s) => s.name === name)!);

describe('reading a spell', () => {
  it.each([
    ['Fireball', { range: 150, shape: { kind: 'ball', feet: 20 } }],
    ['Burning Hands', { range: 0, shape: { kind: 'cone', feet: 15, self: true } }],
    ['Lightning Bolt', { range: 0, shape: { kind: 'line', feet: 100, wide: 5, self: true } }],
    ['Web', { range: 60, shape: { kind: 'cube', feet: 20 }, lasts: true, slow: true }],
    ['Fog Cloud', { range: 120, shape: { kind: 'ball', feet: 20 }, lasts: true, smoke: true }],
    ['Thunderwave', { range: 0, shape: { kind: 'cube', feet: 15, self: true } }],
    ['Magic Missile', { range: 120 }],
    ['Cure Wounds', { range: 5 }],
  ])('%s, in both editions', (name, want) => {
    expect(spell(c14, name)).toMatchObject(want);
    expect(spell(c24, name)).toMatchObject(want);
  });
  it('doesn’t take light for an area', () => {
    expect(
      shapeIn('It sheds bright light in a 20-foot radius and dim light for an additional 20 feet.'),
    ).toBeUndefined();
    expect(spell(c14, 'Magic Missile').shape).toBeUndefined();
  });
  it('reads a line however it is written, and nothing from a summoned creature', () => {
    expect(spell(c14, 'Sunbeam').shape).toEqual({ kind: 'line', feet: 60, wide: 5, self: true });
    const s = { name: 'Summon Dragon', range: '60 feet', duration: '1 hour', text: 'It breathes a 30-foot cone.' };
    expect(aimOfSpell(s)).toEqual({ name: 'Summon Dragon', range: 60 });
  });
  it('reads an attack’s two ranges', () => {
    expect(aimOfAttack({ name: 'Shortbow', range: '80/320 ft' })).toEqual({ name: 'Shortbow', range: 80, long: 320 });
    expect(aimOfAttack({ name: 'Fist' })).toBeUndefined();
  });
});

describe('the squares it covers', () => {
  const m = newMap(20, 20);
  const me = { x: 5, y: 5, size: 1 };
  it('counts', () => {
    // a 20-foot radius on a grid
    expect(coverOf(m, { kind: 'ball', feet: 20 }, me, [10, 10]).length).toBe(52);
    expect(coverOf(m, { kind: 'cube', feet: 15 }, me, [10.5, 10.5])).toHaveLength(9);
    const line = coverOf(m, { kind: 'line', feet: 30, wide: 5, self: true }, me, [15.5, 5.5]);
    expect(line).toEqual([6, 7, 8, 9, 10, 11].map((x) => 5 * 20 + x));
    const cone = coverOf(m, { kind: 'cone', feet: 15, self: true }, me, [15.5, 5.5]);
    expect(cone).toContain(5 * 20 + 6);
    expect(cone).not.toContain(5 * 20 + 5);
    expect(cone.every((i) => i % 20 > 5 && i % 20 <= 8)).toBe(true);
  });
  it('stops at a wall', () => {
    const w = { ...m, walls: Object.fromEntries([...Array(20)].map((_, y) => [edge(10, y, 1, 0), 'wall' as const])) };
    expect(coverOf(w, { kind: 'ball', feet: 20 }, me, [10.4, 10.2]).every((i) => i % 20 <= 10)).toBe(true);
  });
});
