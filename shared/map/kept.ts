/** Starting points: keeping a map as it is, putting it back, and what a fight does to it. */
import type { Combatant, Encounter } from '../fight/index.ts';
import { crumble, type Floor, type Layers } from './layers.ts';
import { type BattleMap, type Kept, type Part, teamOf, type Token, type WallKind } from './grid.ts';

export const fresh = (t: Token): Token => {
  const { moved, dash, extra, diag, path, hid, tried, ...rest } = t;
  return rest;
};

/** Someone's turn begins: all their feet are back. */
export const rested = (m: BattleMap, id: string): BattleMap =>
  m.tokens[id] ? { ...m, tokens: { ...m.tokens, [id]: fresh(m.tokens[id]) } } : m;

const calmed = (m: BattleMap) => Object.fromEntries(Object.entries(m.tokens).map(([k, t]) => [k, fresh(t)]));

/** A fight always begins by turns. What was explored before it stays known. */
export const begun = (m: BattleMap, now?: number): BattleMap => {
  const next: BattleMap = {
    ...m,
    moves: 'turns',
    heard: undefined,
    tokens: calmed(m),
    seen: m.open ? m.seen : {},
    ...(m.floor ? { floor: { ...m.floor, round: undefined } } : {}),
  };
  return { ...next, home: keep(next, now) };
};

/** After a fight, whoever could see the map can go on exploring it. */
export const over = (m: BattleMap): BattleMap => ({
  ...m,
  heard: undefined,
  tokens: calmed(m),
  open: !m.off || undefined,
  off: undefined,
});

const layersOf = (m: Layers): Layers => ({
  areas: m.areas,
  floor: m.floor && { ...m.floor, round: undefined },
  things: m.things,
});

export const keep = (m: BattleMap, at?: number): Kept => ({
  ...(at ? { at } : {}),
  tokens: calmed(m),
  walls: m.walls,
  ground: m.ground,
  lamps: m.lamps,
  light: m.light,
  teams: m.teams,
  brush: m.brush,
  seen: m.seen,
  layers: layersOf(m),
  rooms: m.rooms ?? null,
});

const DOORS: (WallKind | undefined)[] = ['door', 'open', 'locked', 'secret', 'ajar'];

/** Puts the chosen parts back. Whoever wasn't on the map then stays where they are, and doors drawn since stay too. */
export function restore(m: BattleMap, k: Kept, what: readonly Part[], combatants: Pick<Combatant, 'id'>[]): BattleMap {
  const has = (p: Part) => what.includes(p);
  const here = (r: Record<string, Token>) =>
    Object.fromEntries(Object.entries(r).filter(([id]) => combatants.some((c) => c.id === id)));
  let walls = has('build') ? k.walls : m.walls;
  if (has('doors') !== has('build')) {
    // with "build" alone, doors that are still there stay as they are now
    const from = has('doors') ? k.walls : m.walls;
    walls = Object.fromEntries(
      Object.entries(walls).map(([e, w]) => [e, DOORS.includes(w) && DOORS.includes(from[e]) ? from[e] : w]),
    );
  }
  return {
    ...m,
    walls,
    ...(has('places') ? { heard: undefined, tokens: { ...calmed(m), ...here(k.tokens) } } : {}),
    ...(has('layers') && k.layers ? { areas: k.layers.areas, floor: k.layers.floor, things: k.layers.things } : {}),
    ...(has('seen') ? { seen: k.seen ?? {} } : {}),
    ...(has('fog') && k.brush ? { brush: k.brush } : {}),
    ...(has('groups') && k.teams ? { teams: k.teams } : {}),
    ...(has('build') ? { ground: k.ground ?? m.ground, lamps: k.lamps ?? m.lamps, light: k.light ?? m.light } : {}),
    ...(has('build') && k.rooms !== undefined ? { rooms: k.rooms ?? undefined } : {}),
  };
}

/** How many things of each kind would change by going back. */
export function changedSince(e: Pick<Encounter, 'combatants' | 'map'>, k: Kept): Partial<Record<Part, number>> {
  const m = e.map!;
  const edges = [...new Set([...Object.keys(m.walls), ...Object.keys(k.walls)])];
  const isDoor = (x: string) => DOORS.includes(m.walls[x]) && DOORS.includes(k.walls[x]);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const who = (f: (c: Combatant) => boolean) => e.combatants.filter(f).length;
  const blank = (v?: string) => !v || /^[0.]*$/.test(v);
  return {
    places: who((c) => {
      const [a, b] = [m.tokens[c.id], k.tokens[c.id]];
      return !!b && (!a || a.x !== b.x || a.y !== b.y || a.size !== b.size || !same(a.lamp, b.lamp));
    }),
    doors: edges.filter((x) => isDoor(x) && m.walls[x] !== k.walls[x]).length,
    layers: k.layers
      ? (() => {
          const [a, b] = [layersOf(m), k.layers!];
          const items = (x: { id: string }[] = [], y: { id: string }[] = []) =>
            [...new Set([...x, ...y].map((z) => z.id))].filter(
              (id) =>
                !same(
                  x.find((z) => z.id === id),
                  y.find((z) => z.id === id),
                ),
            ).length;
          const f = (x?: Floor) => (x ? { ...x, round: undefined } : undefined);
          return items(a.areas, b.areas) + items(a.things, b.things) + (same(f(a.floor), f(b.floor)) ? 0 : 1);
        })()
      : 0,
    seen: who((c) => {
      const [a, b] = [m.seen[c.id], k.seen?.[c.id]];
      return a !== b && !(blank(a) && blank(b));
    }),
    fog: k.brush
      ? [...new Set([...Object.keys(m.brush), ...Object.keys(k.brush)])].filter(
          (x) => m.brush[x] !== k.brush![x] && !(blank(m.brush[x]) && blank(k.brush![x])),
        ).length
      : 0,
    groups: k.teams ? who((c) => teamOf(m, c) !== teamOf({ ...m, teams: k.teams! }, c)) : 0,
    build:
      edges.filter((x) => !isDoor(x) && m.walls[x] !== k.walls[x]).length +
      (k.ground && k.ground !== m.ground ? 1 : 0) +
      (k.lamps && !same(k.lamps, m.lamps) ? 1 : 0) +
      (k.light && k.light !== m.light ? 1 : 0) +
      (k.rooms !== undefined && !same(k.rooms, m.rooms ?? null) ? 1 : 0),
  };
}

/** Nobody who has left keeps a place on it. */
export function tidy(m: BattleMap, combatants: Combatant[]): BattleMap {
  const here = new Set(combatants.map((c) => c.id));
  const only = <T>(r: Record<string, T>, id = (k: string) => k) =>
    Object.keys(r).every((k) => here.has(id(k)))
      ? r
      : Object.fromEntries(Object.entries(r).filter(([k]) => here.has(id(k))));
  const brush = Object.keys(m.brush).every((k) => !k.startsWith('c:') || here.has(k.slice(2)))
    ? m.brush
    : Object.fromEntries(Object.entries(m.brush).filter(([k]) => !k.startsWith('c:') || here.has(k.slice(2))));
  const [tokens, teams, seen] = [only(m.tokens), only(m.teams), only(m.seen)];
  // what someone carries goes with them, and stays where they were last once they are gone
  let things = m.things;
  if (
    things?.some((t) => {
      const by = t.by !== undefined && tokens[t.by];
      return t.by !== undefined && (!by || by.x !== t.x || by.y !== t.y);
    })
  )
    things = things.map((t) => {
      if (t.by === undefined) return t;
      const { by: _, ...rest } = t;
      const by = tokens[t.by];
      return by ? { ...t, x: by.x, y: by.y } : rest;
    });
  return tokens === m.tokens && teams === m.teams && seen === m.seen && brush === m.brush && things === m.things
    ? m
    : { ...m, tokens, teams, seen, brush, ...(things ? { things } : {}) };
}

/** A round begins: what gave warning falls. */
export function newRound(
  m: BattleMap,
  round: number,
  d: (sides: number) => number,
): { map: BattleMap; fell: number; warned: number } | undefined {
  if (!m.floor?.auto || (m.floor.round ?? 0) >= round) return undefined;
  const r = crumble(m, m.floor, round, d, round > 1);
  return { map: { ...m, floor: r.floor }, fell: r.fell, warned: r.warned };
}
