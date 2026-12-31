/** Moving on the grid: what a step costs, what is in the way, and how far someone gets. */
import { slowed } from '../conditions.ts';
import type { Combatant, Person } from '../fight/index.ts';
import { type Area, floorAt } from './layers.ts';
import {
  at,
  type BattleMap,
  edge,
  feetBetween,
  type Grid,
  inside,
  isAway,
  tagsOn,
  type People,
  type Scene,
  sizeOf,
  squaresOf,
  teamOf,
  type Token,
  type WallKind,
} from './grid.ts';
import { canSee, planOf, rock, side } from './sight.ts';
import type { Edition } from '../types.ts';

/** In a free-for-all, who someone is with: their group, or nobody but themselves. Monsters still stick together. */
export const campOf = (s: Scene, c: Combatant): string | undefined => {
  if (!s.ffa) return undefined;
  const caller = c.summon && !c.summon.loose && s.combatants.find((x) => x.character === c.summon!.by);
  if (caller) return campOf(s, caller);
  const team = teamOf(s.map, c);
  return team ? `t:${team}` : c.character ? `c:${c.id}` : c.side;
};

// ---------------------------------------------------------------- moving

export interface Body {
  id: string;
  x: number;
  y: number;
  size: number;
  foe: boolean;
  down?: boolean;
  height?: number;
  /** only in a free-for-all */ camp?: string;
}

export interface Walker extends Body {
  crawling?: boolean;
  diag?: number;
  /** water doesn't slow them */ swims?: boolean;
}

export interface Step {
  ok: boolean;
  cost: number;
  why?: string;
  /** in someone's space, so not a place to stop */ shared?: boolean;
}

export const DIRS: [number, number, string][] = [
  [-1, -1, 'up and left'],
  [0, -1, 'up'],
  [1, -1, 'up and right'],
  [-1, 0, 'left'],
  [1, 0, 'right'],
  [-1, 1, 'down and left'],
  [0, 1, 'down'],
  [1, 1, 'down and right'],
];

const touch = (a: { x: number; y: number; size: number }, b: { x: number; y: number; size: number }) =>
  a.x < b.x + b.size && b.x < a.x + a.size && a.y < b.y + b.size && b.y < a.y + a.size;

const against = (a: Body, b: Body) =>
  a.camp !== undefined && b.camp !== undefined ? a.camp !== b.camp : a.foe !== b.foe;

/** One flies over the other. */
const above = (a: Body, b: Body) =>
  Math.abs((a.height ?? 0) - (b.height ?? 0)) >= 5 * Math.max(1, (a.height ?? 0) > (b.height ?? 0) ? b.size : a.size);

export const sharing = (w: Body, others: Body[]) =>
  others.find((o) => o.id !== w.id && !o.down && touch(w, o) && !above(w, o));

const roughs = new WeakMap<object, Set<number>>();
/** Squares that an area makes difficult. */
const roughOf = (g: Pick<Grid, 'areas'>) => {
  if (!g.areas?.some((a) => a.slow)) return undefined;
  let s = roughs.get(g.areas);
  if (!s) roughs.set(g.areas, (s = new Set(g.areas.flatMap((a) => (a.slow ? a.at : [])))));
  return s;
};

/** One step, by the rules for moving on a grid. Through: walls and creatures don't stop them, thanks to a spell or a feature. */
export function stepTo(
  g: Grid,
  w: Walker,
  dx: number,
  dy: number,
  others: Body[],
  o: { edition: Edition; diagonals: BattleMap['diagonals']; through?: boolean },
): Step {
  const no = (why: string): Step => ({ ok: false, cost: 0, why });
  const p = planOf(g);
  const to = { ...w, x: w.x + dx, y: w.y + dy };
  if (to.x < 0 || to.y < 0 || to.x + w.size > g.cols || to.y + w.size > g.rows)
    return no('That’s the edge of the map.');
  if (
    !w.height &&
    squaresOf(to, w.size).every(([x, y]) => (g.fell ? g.fell[at(g, x, y)] === 'o' : floorAt(g, x, y) === 'o'))
  )
    return no('The floor is gone there.');
  for (const [x, y] of o.through ? [] : squaresOf(w, w.size)) {
    if (rock(p, x + dx, y + dy)) return no('Something solid is in the way.');
    if (!dx || !dy) {
      if (side(p, x, y, dx, dy) & 2) {
        const k = edge(x, y, dx, dy);
        const kind = g.walls[k];
        return no(kind === 'door' || kind === 'locked' ? 'The door is closed.' : 'A wall is in the way.');
      }
      continue;
    }
    // the corner between the four squares has to be free
    if (
      side(p, x, y, dx, 0) & 2 ||
      side(p, x, y, 0, dy) & 2 ||
      side(p, x + dx, y, 0, dy) & 2 ||
      side(p, x, y + dy, dx, 0) & 2 ||
      rock(p, x + dx, y) ||
      rock(p, x, y + dy)
    )
      return no('You can’t cut that corner.');
  }
  const here = others.filter((b) => b.id !== w.id && touch(to, b) && !above(to, b));
  if (!o.through && here.some((b) => against(b, w) && !b.down && Math.abs(b.size - w.size) < 2))
    return no('An enemy is in the way.');
  const slow =
    (!w.height &&
      squaresOf(to, w.size).some(([x, y]) => {
        const k = g.ground[at(g, x, y)];
        return k === 'd' || (k === 'w' && !w.swims) || roughOf(g)?.has(at(g, x, y));
      })) ||
    here.some((b) => o.edition === '2014' || against(b, w));
  const base = dx && dy && o.diagonals === 'alternate' && (w.diag ?? 0) % 2 === 1 ? 10 : 5;
  return {
    ok: true,
    cost: base * (1 + Number(slow) + Number(!!w.crawling)),
    ...(here.some((b) => !b.down) ? { shared: true } : {}),
  };
}

const distance = (dx: number, dy: number, diagonals: BattleMap['diagonals']) => {
  const [a, b] = [Math.abs(dx), Math.abs(dy)];
  return 5 * (Math.max(a, b) + (diagonals === 'alternate' ? Math.floor(Math.min(a, b) / 2) : 0));
};
/** Whether they fit there: on the map, with something to stand on, and nobody in the way. */
function room(g: Grid, w: Body, others: Body[]): string | undefined {
  if (w.x < 0 || w.y < 0 || w.x + w.size > g.cols || w.y + w.size > g.rows) return 'That’s off the map.';
  const p = planOf(g);
  const l = squaresOf(w, w.size);
  if (l.some(([x, y]) => rock(p, x, y))) return 'Something solid is in the way.';
  if (!w.height && l.every(([x, y]) => (g.fell ? g.fell[at(g, x, y)] === 'o' : floorAt(g, x, y) === 'o')))
    return 'The floor is gone there.';
  return sharing(w, others) ? 'Someone is in that space.' : undefined;
}
/** A long jump in a straight line: over gaps, rough ground and friends, but not through walls or enemies. */
export function leapTo(
  g: Grid,
  w: Walker,
  to: [number, number],
  others: Body[],
  o: { edition: Edition; diagonals: BattleMap['diagonals']; feet: number },
): Step {
  const no = (why: string): Step => ({ ok: false, cost: 0, why });
  if (w.height) return no('You’re already in the air.');
  if (w.crawling) return no('Stand up first.');
  const [dx, dy] = [to[0] - w.x, to[1] - w.y];
  if (!dx && !dy) return no('Choose another square.');
  const cost = distance(dx, dy, o.diagonals);
  if (cost > o.feet) return no(`That’s ${cost} feet, and you can jump ${o.feet}.`);
  const why = room(g, { ...w, x: to[0], y: to[1] }, others);
  if (why) return no(why);
  // in the air, the ground doesn't matter
  const air: Grid = { cols: g.cols, rows: g.rows, walls: g.walls, ground: g.ground.replace(/[^#]/g, '.') };
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  let at_ = { x: w.x, y: w.y };
  for (let i = 1; i <= n; i++) {
    const x = w.x + Math.round((dx * i) / n);
    const y = w.y + Math.round((dy * i) / n);
    const s = stepTo(air, { ...w, ...at_ }, x - at_.x, y - at_.y, others, o);
    if (!s.ok) return no(s.why!);
    at_ = { x, y };
  }
  return { ok: true, cost };
}
/** From one square to another without anything between them mattering. */
export function blinkTo(g: Grid, w: Body, to: [number, number], others: Body[], feet?: number): Step {
  const no = (why: string): Step => ({ ok: false, cost: 0, why });
  if (to[0] === w.x && to[1] === w.y) return no('Choose another square.');
  const far = 5 * Math.max(Math.abs(to[0] - w.x), Math.abs(to[1] - w.y));
  if (feet !== undefined && far > feet) return no(`That’s ${far} feet away, and you can teleport ${feet}.`);
  const why = room(g, { ...w, x: to[0], y: to[1] }, others);
  return why ? no(why) : { ok: true, cost: 0 };
}

/** Doors someone could reach from where they stand. */
export function doorsBy(
  g: Grid,
  w: { x: number; y: number; size: number },
): { edge: string; kind: WallKind; side: string }[] {
  const out: { edge: string; kind: WallKind; side: string }[] = [];
  for (const [x, y] of squaresOf(w, w.size))
    for (const [dx, dy, name] of DIRS) {
      if (dx && dy) continue;
      const k = edge(x, y, dx, dy);
      const kind = g.walls[k];
      if (
        (kind === 'door' || kind === 'open' || kind === 'ajar' || kind === 'locked') &&
        !out.some((d) => d.edge === k)
      )
        out.push({ edge: k, kind, side: name });
    }
  return out;
}

/** Every square that can be reached with this many feet. */
export function reach(
  g: Grid,
  w: Walker,
  feet: number,
  others: Body[],
  o: { edition: Edition; diagonals: BattleMap['diagonals']; through?: boolean },
): Map<number, number> {
  const best = new Map<string, number>();
  const out = new Map<number, number>();
  // every cost is a multiple of five, so there is one pile per cost
  const piles: { x: number; y: number; diag: number; cost: number }[][] = [
    [{ x: w.x, y: w.y, diag: w.diag ?? 0, cost: 0 }],
  ];
  for (let k = 0; k < piles.length; k++)
    for (const q of piles[k] ?? []) {
      const key = `${q.x},${q.y},${q.diag % 2}`;
      if ((best.get(key) ?? Infinity) <= q.cost) continue;
      best.set(key, q.cost);
      for (const [dx, dy] of DIRS) {
        const s = stepTo(g, { ...w, ...q }, dx, dy, others, o);
        if (!s.ok || q.cost + s.cost > feet || g.ground[at(g, q.x + dx, q.y + dy)] === ' ') continue;
        const i = at(g, q.x + dx, q.y + dy);
        if (!s.shared && (out.get(i) ?? Infinity) > q.cost + s.cost) out.set(i, q.cost + s.cost);
        (piles[(q.cost + s.cost) / 5] ??= []).push({
          x: q.x + dx,
          y: q.y + dy,
          diag: q.diag + (dx && dy ? 1 : 0),
          cost: q.cost + s.cost,
        });
      }
    }
  return out;
}

/** In the air, a flying speed counts, if they have one. */
export const speedOf = (c: Combatant, p?: Person, t?: Pick<Token, 'height'>) =>
  p
    ? p.speed && t?.height
      ? Math.max(p.speed, p.fly ?? 0)
      : p.speed
    : slowed(
        Math.max(0, ...[...(c.block?.speed ?? '').matchAll(/(\d+)\s*(?:ft|feet)/gi)].map((m) => Number(m[1]))),
        tagsOn(c, p),
      );

/** The flying speed someone has of their own, if any. */
export const flightOf = (c: Combatant, p?: Person): number =>
  p ? (p.fly ?? 0) : Number(/fly\D{0,3}(\d+)/i.exec(c.block?.speed ?? '')?.[1] ?? 0);
const swims = (c: Combatant, p?: Person) => (p ? !!p.swim : /swim/i.test(c.block?.speed ?? ''));
/** How far someone jumps: with ten feet of run-up, from standing, and up. */
export const jumpOf = (c: Combatant, p?: Person) => {
  const str = p ? (p.str ?? 10) : (c.block?.scores.str ?? 10);
  const five = (n: number) => Math.max(5, Math.floor(n / 5) * 5);
  return { run: five(str), stand: five(str / 2), high: Math.max(0, 3 + Math.floor((str - 10) / 2)) };
};
export const walkerOf = (s: Scene, c: Combatant, t: Token, p?: Person): Walker => ({
  id: c.id,
  x: t.x,
  y: t.y,
  size: sizeOf(c, t),
  foe: c.side === 'foe',
  height: t.height,
  camp: campOf(s, c),
  diag: t.diag,
  ...(swims(c, p) ? { swims: true } : {}),
});

export const allowance = (t: Token, speed: number) => speed * (1 + (t.dash ?? 0)) + (speed ? (t.extra ?? 0) : 0);

export const feetLeft = (t: Token, speed: number) => Math.max(0, allowance(t, speed) - (t.moved ?? 0));

export const fallen = (c: Combatant, p?: Person) => (p ? p.hp : c.hp) <= 0;

export const bodies = (s: Scene, people: People): Body[] =>
  s.combatants.flatMap((c) => {
    const t = s.map.tokens[c.id];
    const p = c.character ? people[c.character] : undefined;
    // whoever is on another plane is in nobody's way
    return t && !isAway(c, p)
      ? [
          {
            id: c.id,
            x: t.x,
            y: t.y,
            size: sizeOf(c, t),
            foe: c.side === 'foe',
            down: fallen(c, p),
            ...(t.height ? { height: t.height } : {}),
            ...(s.ffa ? { camp: campOf(s, c) } : {}),
          },
        ]
      : [];
  });

/** Who shares an area with someone and isn't on their side. */
export function rivalsIn(s: Scene, people: People, area: Area, id: string): string[] {
  const all = bodies(s, people).filter((b) => !b.down && s.combatants.some((c) => c.id === b.id && !c.out));
  const me = all.find((b) => b.id === id);
  return me
    ? all
        .filter(
          (b) =>
            b.id !== id && against(b, me) && squaresOf(b, b.size).some(([x, y]) => area.at.includes(at(s.map, x, y))),
        )
        .map((b) => b.id)
    : [];
}

export const standsIn = (m: BattleMap, area: Area, c: Combatant) => {
  const t = m.tokens[c.id];
  return !!t && squaresOf(t, sizeOf(c, t)).some(([x, y]) => inside(m, x, y) && area.at.includes(at(m, x, y)));
};

/** Everyone with no floor left under them, unless they fly. */
export const unfloored = (m: BattleMap, combatants: Combatant[]) =>
  m.floor
    ? combatants.filter((c) => {
        const t = m.tokens[c.id];
        return !!t && !t.height && squaresOf(t, sizeOf(c, t)).every(([x, y]) => floorAt(m, x, y) === 'o');
      })
    : [];

/** Whether someone can pick this up from where they stand. */
export const inHand = (
  g: Grid,
  b: { x: number; y: number; size: number; height?: number },
  t: { x: number; y: number },
) =>
  feetBetween(b, { ...t, size: 1 }) <= 5 &&
  squaresOf(b, b.size).some(([x, y]) => (x === t.x && y === t.y) || canSee(g, x, y, t.x, t.y));

/** The nearest free places around a square, for putting down several at once. */
export function spread(
  s: Scene,
  people: People,
  ids: string[],
  x: number,
  y: number,
): Record<string, [number, number]> {
  const m = s.map;
  const taken = bodies(s, people).filter((b) => !ids.includes(b.id));
  const out: Record<string, [number, number]> = {};
  const places: [number, number][] = [];
  for (let j = 0; j < m.rows; j++) for (let i = 0; i < m.cols; i++) places.push([i, j]);
  places.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
  for (const id of ids) {
    const c = s.combatants.find((z) => z.id === id);
    if (!c) continue;
    const size = Math.min(sizeOf(c, m.tokens[id]), m.cols, m.rows);
    const spot =
      places.find(
        ([i, j]) =>
          i + size <= m.cols &&
          j + size <= m.rows &&
          squaresOf({ x: i, y: j }, size).every(
            ([a, b]) => m.ground[at(m, a, b)] !== '#' && floorAt(m, a, b) !== 'o',
          ) &&
          !taken.some((t) => touch({ x: i, y: j, size }, t)) &&
          (ids.length === 1 || canSee(m, x, y, i, j)),
      ) ?? places.find(([i, j]) => i + size <= m.cols && j + size <= m.rows);
    if (!spot) continue;
    out[id] = spot;
    taken.push({ id, x: spot[0], y: spot[1], size, foe: false });
  }
  return out;
}
