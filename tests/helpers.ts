import fs from 'node:fs';
import { mergePacks } from '../shared/engine.ts';
import { newCharacter, type Ability, type Character, type Edition, type Pack } from '../shared/types.ts';
const read = (y: Edition): Pack =>
  JSON.parse(fs.readFileSync(new URL(`../content/srd-${y}.json`, import.meta.url), 'utf8'));
export const book14 = read('2014');
export const c14 = mergePacks('2014', [book14]);
export const c24 = mergePacks('2024', [read('2024')]);
export function make(
  y: Edition,
  cls: string,
  level: number,
  base: number[],
  b: Partial<Character['build']> = {},
  rest: Partial<Character> = {},
): Character {
  const c = newCharacter(y, 'me', 't');
  const names: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  return {
    ...c,
    ...rest,
    build: {
      ...c.build,
      abilities: { method: 'manual', base: Object.fromEntries(names.map((n, i) => [n, base[i]])) },
      levels: Array.from({ length: level }, (_, i) => ({ class: cls, hp: i ? ('avg' as const) : ('max' as const) })),
      ...b,
    },
  };
}
export const gear = (...items: string[]) => items.map((item, i) => ({ id: `g${i}`, item, qty: 1, equipped: true }));
