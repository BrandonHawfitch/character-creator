/** What is added to an attack reaches every attack made with a weapon, also claws, fists and gauntlets. */
import { describe, expect, it } from 'vitest';
import { compute, mergePacks } from '../shared/engine.ts';
import { describeEffect } from '../shared/import/effects.ts';
import { checkPack } from '../shared/schema.ts';
import type { Character, Content, Pack } from '../shared/types.ts';
import { book14, c14, c24, gear, make } from './helpers.ts';

const on = (c: Character, ...buffs: string[]): Character => ({ ...c, play: { ...c.play, buffs } });
const hits = (c: Character, k: Content) => Object.fromEntries(compute(c, k).attacks.map((a) => [a.name, a.damage]));

describe('Enlarge and Reduce', () => {
  for (const [y, k] of [
    ['2014', c14],
    ['2024', c24],
  ] as const) {
    const c = make(y, 'fighter', 5, [16, 14, 14, 10, 10, 8], {}, { inventory: gear('longsword', 'longbow') });
    it(`add or take 1d4 on every weapon and on fists (${y})`, () => {
      const plain = hits(c, k);
      const big = hits(on(c, 'enlarge-reduce'), k);
      const small = hits(on(c, 'reduced'), k);
      expect(Object.keys(plain).length).toBeGreaterThan(2);
      for (const [name, d] of Object.entries(plain)) {
        expect(big[name], name).toBe(`${d} + 1d4`);
        expect(small[name], name).toBe(`${d} − 1d4`);
      }
    });
    it(`leave spells alone (${y})`, () => {
      const w = make(
        y,
        'wizard',
        5,
        [8, 14, 14, 16, 10, 8],
        {},
        { spells: { wizard: { known: ['fire-bolt'], prepared: [] } } },
      );
      const cast = (x: Character) => JSON.stringify(compute(x, k).attacks.filter((a) => /fire bolt/i.test(a.name)));
      expect(cast(on(w, 'enlarge-reduce'))).toBe(cast(w));
    });
  }
});

describe('weapons that come from a feature', () => {
  const feature = (name: string, text: string) => ({
    id: name.toLowerCase().replace(/\W+/g, '-'),
    name,
    text,
    level: 3,
  });
  const path = (id: string, f: object): Pack => ({
    format: 'loreforge.pack',
    version: 1,
    id,
    name: id,
    edition: '2014',
    subclasses: [{ id, name: id, classId: 'barbarian', features: [f as any] }],
  });
  const wild = (f: object) => {
    const k = mergePacks('2014', [book14, path('wild', f)]);
    const c = make('2014', 'barbarian', 3, [16, 14, 14, 10, 10, 8]);
    const slot = compute(c, k).allSlots.find((x) => x.choice.kind === 'subclass')!;
    return { k, c: { ...c, build: { ...c.build, choices: { [slot.key]: ['wild'] } } } };
  };
  it('claws are there while raging, with the rage and what else adds to a weapon', () => {
    const { k, c } = wild(feature('Form of the Beast', 'When you rage, you grow a natural weapon.'));
    expect(Object.keys(hits(c, k))).toEqual(['Unarmed strike']);
    const raging = hits(on(c, 'rage'), k);
    expect(Object.keys(raging)).toEqual(expect.arrayContaining(['Bite', 'Claws', 'Tail']));
    expect(raging.Bite).toBe('1d8 + 5');
    expect(hits(on(c, 'rage', 'enlarge-reduce'), k).Bite).toBe('1d8 + 5 + 1d4');
  });
  it('one a DM writes works the same, and says what it is', () => {
    const effect = { type: 'weapon' as const, id: 'horns', name: 'Horns', die: '6', damage: 'piercing' };
    const f = { ...feature('Horned', 'You have horns.'), effects: [effect] };
    expect(() => checkPack(path('wild', f))).not.toThrow();
    const { k, c } = wild(f);
    expect(hits(on(c, 'enlarge-reduce'), k).Horns).toBe('1d6 + 3 + 1d4');
    expect(describeEffect(effect)).toBe('A weapon of its own: Horns, 1d6 piercing');
  });
});
