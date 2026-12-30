/** What lies on top of a battle map's squares: named areas and smoke, a floor that falls away, and things to pick up. */
import type { Loot } from '../supplies.ts';
import { at, inside } from './grid.ts';

interface Size {
  cols: number;
  rows: number;
}

/** A named part of the map that can move. */
export interface Area {
  id: string;
  name: string;
  color: string;
  /** its squares, in order */
  at: number[];
  /** nobody sees into it, out of it or through it, except from right beside */
  smoke?: boolean;
  /** difficult terrain: every foot in it costs two, unless flying over it */
  slow?: boolean;
  /** what it does, for whoever taps it */
  text?: string;
  /** a spell or an effect somebody put here from their own device. Held: it goes when they stop concentrating on it */
  by?: string;
  held?: boolean;
  /** only the DM sees it */
  hidden?: boolean;
  /** whoever ends their turn here, or starts it, gets this much of a counter: alone, or with a rival here too */
  gives?: { counter: string; alone: number; shared: number; start?: boolean };
}
/** One letter per tile: standing, about to fall, gone, or never falling. */
export const TILES = { '.': 'Standing', '!': 'Warning', o: 'Fallen', '#': 'Never falls' } as const;
export type Tile = keyof typeof TILES;
export interface Floor {
  /** squares to a side of a tile */
  size: number;
  state: string;
  /** goes on by itself when a round begins */
  auto?: boolean;
  /** tiles chosen by chance each round */
  random: number;
  /** the outermost ring still standing goes too, every so many rounds; 0 is never */
  ring: number;
  /** the last round that was dealt with, so taking a turn back doesn't count twice */
  round?: number;
}
/** Something to pick up and carry. While it is carried, x and y follow whoever has it. */
export interface Thing {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  by?: string;
  /** feet of bright light, then dim */
  lamp?: [number, number];
  worth?: number;
  hidden?: boolean;
  /** only the DM can move it */
  fixed?: boolean;
  /** can be snatched from whoever carries it */
  grab?: boolean;
  /** used up to regain this many hit points, such as "2d4 + 2" */
  heals?: string;
  /** what it is or does, for whoever taps it */
  text?: string;
  /** what is in it. Something that can be picked up is gone once it is empty; a fixed chest stays */
  items?: Loot[];
  /** the shop or supply that is used from here */
  supply?: string;
}
export interface Layers {
  areas?: Area[];
  floor?: Floor;
  things?: Thing[];
}

export const tilesOf = (g: Size, size: number) => ({ w: Math.ceil(g.cols / size), h: Math.ceil(g.rows / size) });
export const tileAt = (g: Size, size: number, x: number, y: number) =>
  Math.floor(y / size) * tilesOf(g, size).w + Math.floor(x / size);
export const newFloor = (g: Size, size: number): Floor => {
  const { w, h } = tilesOf(g, size);
  return { size, state: '.'.repeat(w * h), random: 1, ring: 2 };
};
/** What is under one square. */
export const floorAt = (g: Size & { floor?: Floor }, x: number, y: number): Tile =>
  g.floor ? ((g.floor.state[tileAt(g, g.floor.size, x, y)] as Tile) ?? '.') : '.';
/** What was about to fall falls, and the next ones give warning. Either half can be left out. */
export function crumble(
  g: Size,
  f: Floor,
  round: number,
  d: (sides: number) => number,
  fall = true,
  warn = true,
): { floor: Floor; fell: number; warned: number } {
  const { w, h } = tilesOf(g, f.size);
  const state = [...f.state];
  let [fell, warned] = [0, 0];
  if (fall)
    state.forEach((c, i) => {
      if (c === '!') {
        state[i] = 'o';
        fell++;
      }
    });
  if (!warn) return { floor: { ...f, state: state.join('') }, fell, warned };
  const depth = (i: number) => {
    const x = i % w;
    const y = Math.floor(i / w);
    return Math.min(x, y, w - 1 - x, h - 1 - y);
  };
  const left = () => state.flatMap((c, i) => (c === '.' ? [i] : []));
  if (f.ring && round % f.ring === 0) {
    const l = left();
    const edge = Math.min(...l.map(depth));
    for (const i of l)
      if (depth(i) === edge) {
        state[i] = '!';
        warned++;
      }
  }
  for (let n = 0; n < f.random; n++) {
    const l = left();
    if (!l.length) break;
    state[l[d(l.length) - 1]] = '!';
    warned++;
  }
  return { floor: { ...f, state: state.join(''), round }, fell, warned };
}
/** The round in which the last tile that can fall does, if `from` is the next to begin. Never, if some are left alone. */
export function floorLasts(g: Size, f: Floor, from: number): number | undefined {
  let now = f;
  for (let round = Math.max(1, from); round < from + 400; round++) {
    now = crumble(g, now, round, () => 1, round > 1).floor;
    if (!/[.!]/.test(now.state)) return round;
    if (!f.random && !f.ring && !now.state.includes('!')) return undefined;
  }
  return undefined;
}
export const smokeOf = (m: Size & Layers): Uint8Array | undefined => {
  const l = m.areas?.filter((a) => a.smoke);
  if (!l?.length) return undefined;
  const out = new Uint8Array(m.cols * m.rows);
  for (const a of l) for (const i of a.at) out[i] = 1;
  return out;
};
const sorted = (l: number[]) => [...new Set(l)].sort((a, b) => a - b);
const box = (g: Size, a: Area) => {
  const xs = a.at.map((i) => i % g.cols);
  const ys = a.at.map((i) => Math.floor(i / g.cols));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
/** Moves an area as far as it stays on the map. */
export function shiftArea(g: Size, a: Area, dx: number, dy: number): Area {
  if (!a.at.length) return a;
  const b = box(g, a);
  const [mx, my] = [Math.max(-b.x0, Math.min(g.cols - 1 - b.x1, dx)), Math.max(-b.y0, Math.min(g.rows - 1 - b.y1, dy))];
  return { ...a, at: sorted(a.at.map((i) => i + mx + my * g.cols)) };
}
/** A quarter turn clockwise, about its own middle or the middle of the map. */
export function turnArea(g: Size, a: Area, about: 'self' | 'map'): Area {
  if (!a.at.length) return a;
  const b = box(g, a);
  const [sx, sy] = about === 'map' ? [g.cols - 1, g.rows - 1] : [b.x0 + b.x1, b.y0 + b.y1];
  const to = a.at.map((i): [number, number] => [
    Math.floor((sx + sy) / 2) - Math.floor(i / g.cols),
    Math.floor((sy - sx) / 2) + (i % g.cols),
  ]);
  if (about === 'map') {
    const l = to.filter(([x, y]) => inside(g, x, y));
    return l.length ? { ...a, at: sorted(l.map(([x, y]) => at(g, x, y))) } : a;
  }
  // against the edge of the map it moves in a little; one that is too long to turn stays as it is
  const [xs, ys] = [to.map((p) => p[0]), to.map((p) => p[1])];
  if (Math.max(...xs) - Math.min(...xs) >= g.cols || Math.max(...ys) - Math.min(...ys) >= g.rows) return a;
  const push = (lo: number, hi: number, n: number) => (lo < 0 ? -lo : hi >= n ? n - 1 - hi : 0);
  const [px, py] = [push(Math.min(...xs), Math.max(...xs), g.cols), push(Math.min(...ys), Math.max(...ys), g.rows)];
  return { ...a, at: sorted(to.map(([x, y]) => at(g, x + px, y + py))) };
}
/** The same layers on a map of another size. */
export function refitLayers(was: Size, now: Size, l: Layers): Layers {
  const re = (i: number) => {
    const x = i % was.cols;
    const y = Math.floor(i / was.cols);
    return inside(now, x, y) ? [at(now, x, y)] : [];
  };
  const f = l.floor;
  const w = f && tilesOf(was, f.size).w;
  const to = f && tilesOf(now, f.size);
  return {
    ...(l.areas ? { areas: l.areas.map((a) => ({ ...a, at: a.at.flatMap(re) })) } : {}),
    ...(l.things ? { things: l.things.filter((t) => inside(now, t.x, t.y)) } : {}),
    ...(f && to
      ? {
          floor: {
            ...f,
            state: Array.from({ length: to.w * to.h }, (_, i) => {
              const x = i % to.w;
              const y = Math.floor(i / to.w);
              return (x < w! && f.state[y * w! + x]) || '.';
            }).join(''),
          },
        }
      : {}),
  };
}
