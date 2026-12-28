/** A fight with characters in it, worked by the same rules the server uses, without a server. */
import { compute } from '../shared/engine.ts';
import {
  act,
  newEncounter,
  personOf,
  playerView,
  SETTINGS,
  type Encounter,
  type Op,
  type Person,
  type TableSettings,
  type World,
} from '../shared/fight/index.ts';
import type { MapOp } from '../shared/map/index.ts';
import { checkEncounter } from '../shared/schema.ts';
import type { Character } from '../shared/types.ts';
import { c14, make } from './helpers.ts';

/** A level 5 fighter with 44 hit points, played by someone with the same name in lower case. */
export const hero = (id: string): Character => ({
  ...make('2014', 'fighter', 5, [16, 12, 14, 8, 10, 10], {}, { name: id }),
  id,
  ownerId: id.toLowerCase(),
});

export function tableOf(chars: Character[], settings: Partial<TableSettings> = {}, dice: number[] = []) {
  let n = 0;
  const s = { ...SETTINGS, ...settings };
  const all = new Map(chars.map((c) => [c.id, c]));
  const is = (name: string) => (c: Encounter['combatants'][number]) =>
    c.character === name || (c.number ? `${c.name} ${c.number}` : c.name) === name || c.name === name;
  const t = {
    e: newEncounter('e', 'Test', '2014') as Encounter,
    all,
    notes: [] as string[],
    settings: s,
    people: (): Record<string, Person> =>
      Object.fromEntries([...all.values()].map((c) => [c.id, personOf(c, compute(c, c14))])),
    do(op: Op) {
      const w: World = {
        people: t.people(),
        settings: s,
        id: () => `i${++n}`,
        d: () => dice.shift() ?? 10,
        now: () => n * 1000,
      };
      const r = act(t.e, op, w);
      // whatever an action leaves behind has to be something that can be saved and read again
      t.e = checkEncounter(r.e);
      t.notes = r.notes;
      for (const x of r.chars) all.set(x.id, x.f(all.get(x.id)!, compute(all.get(x.id)!, c14)));
      return t;
    },
    map: (map: MapOp) => t.do({ do: 'map', map }),
    by: (name: string) => t.e.combatants.find(is(name))!,
    id: (name: string) => t.e.combatants.find(is(name))!.id,
    ids: (...names: string[]) => names.map((x) => t.id(x)),
    play: (name: string) => all.get(name)!.play,
    order: () => t.e.combatants.filter((c) => !c.out).map((c) => c.character ?? c.name),
    active: () => {
      const c = t.e.combatants.find((x) => x.id === t.e.active)!;
      return c.number ? `${c.name} ${c.number}` : c.name;
    },
    view: (me?: string) => playerView(t.e, t.people(), s, me),
  };
  return t;
}
/** The same with level 5 fighters, already in the fight. */
export function table(names = ['Ann', 'Bo', 'Cy'], settings: Partial<TableSettings> = {}, dice: number[] = []) {
  return tableOf(names.map(hero), settings, dice).do({ do: 'add-characters', ids: names });
}
export const rolls = (t: ReturnType<typeof tableOf>, o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [t.id(k), v]));
