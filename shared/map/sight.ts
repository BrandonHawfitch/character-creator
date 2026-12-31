/** Walls, light, and who sees what. The server decides with this what each player is sent. */
import type { Combatant, Person } from '../fight/index.ts';
import { smokeOf } from './layers.ts';
import {
  at,
  type BattleMap,
  feetBetween,
  type Grid,
  hasTag,
  inside,
  pack,
  type People,
  type Scene,
  shareOf,
  sizeOf,
  squaresOf,
  teamName,
  teamOf,
  unpack,
  type WallKind,
  isAway,
  unseen,
  whereIs,
} from './grid.ts';

// ---------------------------------------------------------------- walls and lines of sight

interface Plan {
  cols: number;
  rows: number;
  solid: Uint8Array;
  /** left sides and tops: 1 stops sight, 2 stops movement */ v: Uint8Array;
  h: Uint8Array;
  from: Map<number, Uint8Array>;
}

const plans = new Map<string, Plan>();

const known = new WeakMap<object, Map<string, Plan>>();

const STOPS: Record<WallKind, number> = { wall: 3, secret: 3, door: 3, locked: 3, window: 2, open: 0, ajar: 0 };

/** With smoke, its squares block sight like rock does; such a plan is only for looking, never for moving. */
export function planOf(g: Grid, smoke?: Uint8Array): Plan {
  const short = `${g.cols}|${g.rows}|${g.ground}|${smoke ? pack(smoke) : ''}`;
  let quick = known.get(g.walls);
  const hit = quick?.get(short);
  if (hit) return hit;
  const key = `${short}|${JSON.stringify(g.walls)}`;
  let p = plans.get(key);
  if (!p) {
    p = {
      cols: g.cols,
      rows: g.rows,
      solid: Uint8Array.from(g.ground, (c) => (c === '#' ? 1 : 0)).map((v, i) => v | (smoke?.[i] ?? 0)),
      v: new Uint8Array((g.cols + 1) * g.rows),
      h: new Uint8Array(g.cols * (g.rows + 1)),
      from: new Map(),
    };
    for (const [k, kind] of Object.entries(g.walls)) {
      const [x, y, d] = k.split(',');
      if (d === 'v') p.v[Number(y) * (g.cols + 1) + Number(x)] = STOPS[kind];
      else p.h[Number(y) * g.cols + Number(x)] = STOPS[kind];
    }
    plans.set(key, p);
    if (plans.size > 12) plans.delete(plans.keys().next().value!);
  }
  if (!quick || quick.size > 5) known.set(g.walls, (quick = new Map()));
  quick.set(short, p);
  return p;
}

/** What stands between a square and the one beside it. */
export const side = (p: Plan, x: number, y: number, dx: number, dy: number) =>
  dx ? p.v[y * (p.cols + 1) + x + (dx > 0 ? 1 : 0)] : p.h[(y + (dy > 0 ? 1 : 0)) * p.cols + x];

export const rock = (p: Plan, x: number, y: number) =>
  x < 0 || y < 0 || x >= p.cols || y >= p.rows || p.solid[y * p.cols + x] === 1;

/** Whether a straight line from the middle of one square reaches a point in another. */
export function clear(p: Plan, ax: number, ay: number, bx: number, by: number): boolean {
  let x = Math.floor(ax);
  let y = Math.floor(ay);
  const ex = Math.floor(bx);
  const ey = Math.floor(by);
  const dx = bx - ax;
  const dy = by - ay;
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const ddx = sx ? 1 / Math.abs(dx) : Infinity;
  const ddy = sy ? 1 / Math.abs(dy) : Infinity;
  let tx = sx ? (sx > 0 ? x + 1 - ax : ax - x) * ddx : Infinity;
  let ty = sy ? (sy > 0 ? y + 1 - ay : ay - y) * ddy : Infinity;
  for (let i = 0; i < 400 && (x !== ex || y !== ey); i++) {
    if (Math.abs(tx - ty) < 1e-9) {
      // exactly through a corner: enough that one way round it is open
      const a = !(side(p, x, y, sx, 0) & 1) && !rock(p, x + sx, y) && !(side(p, x + sx, y, 0, sy) & 1);
      const b = !(side(p, x, y, 0, sy) & 1) && !rock(p, x, y + sy) && !(side(p, x, y + sy, sx, 0) & 1);
      if (!a && !b) return false;
      x += sx;
      y += sy;
      tx += ddx;
      ty += ddy;
    } else if (tx < ty) {
      if (side(p, x, y, sx, 0) & 1) return false;
      x += sx;
      tx += ddx;
    } else {
      if (side(p, x, y, 0, sy) & 1) return false;
      y += sy;
      ty += ddy;
    }
    if ((x !== ex || y !== ey) && rock(p, x, y)) return false;
  }
  return true;
}

const POINTS = [
  [0.5, 0.5],
  [0.1, 0.1],
  [0.9, 0.1],
  [0.1, 0.9],
  [0.9, 0.9],
];

/** Every square with a clear line from the middle of this one. */
function linesFrom(p: Plan, x: number, y: number): Uint8Array {
  const k = y * p.cols + x;
  let out = p.from.get(k);
  if (out) return out;
  out = new Uint8Array(p.cols * p.rows);
  for (let j = 0; j < p.rows; j++)
    for (let i = 0; i < p.cols; i++)
      if ((i === x && j === y) || POINTS.some(([a, b]) => clear(p, x + 0.5, y + 0.5, i + a, j + b)))
        out[j * p.cols + i] = 1;
  if (p.from.size > 600) p.from.clear();
  p.from.set(k, out);
  return out;
}

export const canSee = (g: Grid, ax: number, ay: number, bx: number, by: number) =>
  linesFrom(planOf(g), ax, ay)[at(g, bx, by)] === 1;

export const far = (dx: number, dy: number) => Math.hypot(dx, dy) * 5 - 2;

interface Eyes {
  /** feet */ dark: number;
  /** blindsight, truesight and tremorsense */ sharp: number;
  blind: boolean;
}

export function eyesOf(c: Combatant, p?: Person): Eyes {
  const senses = p ? p.senses : (c.block?.senses ?? '');
  const range = (re: RegExp) => Math.max(0, ...[...senses.matchAll(re)].map((m) => Number(m[1])));
  return {
    dark: range(/darkvision\D{0,12}(\d+)/gi),
    sharp: range(/(?:blindsight|truesight|tremorsense)\D{0,12}(\d+)/gi),
    blind: hasTag(c, p, 'Blinded') || hasTag(c, p, 'Unconscious') || /blind beyond/i.test(senses),
  };
}

/** Someone's passive Perception. */
export function alertOf(c: Combatant, p?: Person): number {
  if (p) return p.passive.perception;
  const b = c.block;
  const said = /passive perception\D{0,3}(\d+)/i.exec(b?.senses ?? '');
  return said ? Number(said[1]) : 10 + (b?.skills?.perception ?? mod(b?.scores.wis));
}
const mod = (score = 10) => Math.floor((score - 10) / 2);

/** What someone adds to Stealth. */
export function sneak(c: Combatant, p?: Person): { bonus: number; lean?: 'adv' | 'dis' } {
  if (p) return { bonus: p.skills.stealth ?? 0, ...(p.lean.stealth ? { lean: p.lean.stealth } : {}) };
  return { bonus: c.block?.skills?.stealth ?? mod(c.block?.scores.dex) };
}

/** How near an invisible creature must be for someone to hear it, unless the DM says otherwise. */
export const EARSHOT = 30;

export interface Notice {
  id: string;
  /** their passive Perception, and the Stealth it has to match; nothing when they aren't even hiding */ passive: number;
  needs?: number;
  feet: number;
  /** they see them; or only hear them, which players are never told by themselves; or neither */
  how: 'sees' | 'hears' | 'no';
  why: Why;
  /** the ally whose eyes it is, when it isn't their own */ via?: string;
}
/**
 * What decides it. Seen: plain view, dim light, Perception against Stealth, a sense like blindsight, or See Invisibility.
 * Not seen: a wall between, too dark, beaten by Stealth, invisible, on another plane, or the one looking is blind.
 */
export type Why =
  'open' | 'dim' | 'alert' | 'sense' | 'magic' | 'wall' | 'dark' | 'stealth' | 'gone' | 'away' | 'blind';

/** 0 dark, 1 dim, 2 bright, for every square. */
function lightOn(s: Scene): Uint8Array {
  const { map: m } = s;
  const out = new Uint8Array(m.cols * m.rows).fill(m.light === 'bright' ? 2 : m.light === 'dim' ? 1 : 0);
  if (m.light === 'bright') return out;
  const p = planOf(m);
  const lamps: { x: number; y: number; bright: number; dim: number }[] = [...m.lamps];
  for (const c of s.combatants) {
    const t = m.tokens[c.id];
    if (t?.lamp) lamps.push({ x: t.x, y: t.y, bright: t.lamp[0], dim: t.lamp[1] });
  }
  for (const t of m.things ?? [])
    if (t.lamp && !t.hidden) lamps.push({ ...whereIs(m, t), bright: t.lamp[0], dim: t.lamp[1] });
  for (const l of lamps) {
    if (!inside(m, l.x, l.y)) continue;
    const lines = linesFrom(p, l.x, l.y);
    const r = Math.ceil(l.dim / 5) + 1;
    for (let y = Math.max(0, l.y - r); y <= Math.min(m.rows - 1, l.y + r); y++)
      for (let x = Math.max(0, l.x - r); x <= Math.min(m.cols - 1, l.x + r); x++) {
        const i = at(m, x, y);
        const d = far(x - l.x, y - l.y);
        if (lines[i] && d <= l.dim) out[i] = Math.max(out[i], d <= l.bright ? 2 : 1);
      }
  }
  return out;
}

/** 0 never seen, 1 remembered, 2 seen dimly, 3 seen clearly. `sharp` marks where even the invisible show: 1 to a sense that needs no
    light, 2 to magic that only undoes invisibility. */
export interface Sight {
  level: Uint8Array;
  sharp: Uint8Array;
}

/** Works out what everyone sees. Light is worked out once, however many are asked about. */
export function sights(s: Scene, people: People) {
  const { map: m } = s;
  const n = m.cols * m.rows;
  const p = planOf(m);
  const smoke = smokeOf(m);
  const thin = smoke && planOf(m, smoke);
  /** Smoke hides a square, unless it is right beside whoever looks. */
  const hazy = (x0: number, y0: number, x: number, y: number) =>
    !!thin &&
    Math.max(Math.abs(x - x0), Math.abs(y - y0)) > 1 &&
    (smoke[at(m, x0, y0)] === 1 || smoke[at(m, x, y)] === 1 || !linesFrom(thin, x0, y0)[at(m, x, y)]);
  const light = lightOn(s);
  const own = new Map<string, Sight>();
  const eyes = (c: Combatant): Sight => {
    const hit = own.get(c.id);
    if (hit) return hit;
    const out: Sight = { level: new Uint8Array(n), sharp: new Uint8Array(n) };
    own.set(c.id, out);
    const t = m.tokens[c.id];
    if (!t) return out;
    const e = eyesOf(c, c.character ? people[c.character] : undefined);
    const magic = hasTag(c, c.character ? people[c.character] : undefined, 'See Invisibility');
    for (const [x0, y0] of squaresOf(t, sizeOf(c, t))) {
      if (!inside(m, x0, y0)) continue;
      const lines = linesFrom(p, x0, y0);
      for (let y = 0, i = 0; y < m.rows; y++)
        for (let x = 0; x < m.cols; x++, i++) {
          if (!lines[i]) continue;
          const d = far(x - x0, y - y0);
          const near = e.sharp > 0 && d <= e.sharp;
          if (near) out.sharp[i] = 1;
          const dark = e.dark > 0 && d <= e.dark;
          // the outside of a cloud shows, but not what is in it
          const v = near
            ? 3
            : e.blind
              ? 0
              : hazy(x0, y0, x, y)
                ? Number(smoke![at(m, x0, y0)] === 0 && smoke![i] === 1 && linesFrom(thin!, x0, y0)[i] === 1)
                : light[i] === 2
                  ? 3
                  : light[i] === 1
                    ? dark
                      ? 3
                      : 2
                    : dark
                      ? 2
                      : 0;
          if (v > out.level[i]) out.level[i] = v;
          if (magic && v >= 2 && !out.sharp[i]) out.sharp[i] = 2;
        }
      const i = at(m, x0, y0);
      out.level[i] = Math.max(2, out.level[i]);
    }
    return out;
  };
  const layers = (c: Combatant) => {
    const team = teamOf(m, c);
    return [`c:${c.id}`, ...(team ? [`t:${team}`] : []), 'all'];
  };
  const alone = new Map<string, Sight>();
  /** What someone sees and knows by themselves: their eyes, what the DM painted for them, and what they remember. */
  const solo = (c: Combatant): Sight => {
    const hit = alone.get(c.id);
    if (hit) return hit;
    const e = eyes(c);
    const out: Sight = { level: e.level.slice(), sharp: e.sharp };
    paint(m, layers(c), out.level, m.memory ? unpack(m.seen[c.id], n) : undefined);
    alone.set(c.id, out);
    return out;
  };
  const mates = (c: Combatant) => {
    const team = teamOf(m, c);
    return team ? s.combatants.filter((x) => x.id !== c.id && teamOf(m, x) === team) : [];
  };
  const done = new Map<string, Sight>();
  /** What one combatant sees, with what their allies share. The DM's strokes for this one person still win. */
  const of = (id: string): Sight => {
    const hit = done.get(id);
    if (hit) return hit;
    const c = s.combatants.find((x) => x.id === id);
    if (!c) return { level: new Uint8Array(n), sharp: new Uint8Array(n) };
    const me = solo(c);
    const with_ = shareOf(m) === 'sight' ? mates(c) : [];
    let out = me;
    if (with_.length) {
      out = { level: me.level.slice(), sharp: me.sharp.slice() };
      for (const mate of with_) {
        const e = solo(mate);
        for (let i = 0; i < n; i++) {
          if (e.level[i] > out.level[i]) out.level[i] = e.level[i];
          if (e.sharp[i] && out.sharp[i] !== 1) out.sharp[i] = e.sharp[i];
        }
      }
      const own = m.brush[`c:${id}`];
      if (own) for (let i = 0; i < n; i++) if (own[i] !== '.') out.level[i] = own[i] === '+' ? 3 : 0;
    }
    done.set(id, out);
    return out;
  };
  /** Whether one combatant knows where another is: they see them, or they are allies who share it. */
  const notices = (id: string, c: Combatant): boolean => {
    const v = s.combatants.find((x) => x.id === id);
    const t = m.tokens[c.id];
    if (!v || !t) return false;
    if (c.id === id) return true;
    // hiding someone keeps them from the players; their own side knows they are there
    if (c.hidden && (v.character || v.side !== c.side)) return false;
    const team = teamOf(m, v);
    if (team && shareOf(m) !== 'none' && teamOf(m, c) === team) {
      const keys = layers(v);
      return squaresOf(t, sizeOf(c, t)).some(([x, y]) => inside(m, x, y) && stroke(m, keys, at(m, x, y)) !== '-');
    }
    if (isAway(c, c.character ? people[c.character] : undefined)) return false;
    if (!spots(s, people, of(id), c.hidden ? { ...c, hidden: false } : c)) return false;
    return !t.stealth || (shareOf(m) === 'sight' ? [v, ...mates(v)] : [v]).some((x) => finds(x, c));
  };
  /** Whether someone's own eyes find a creature that is hiding: in plain view always, in dim light if they are alert enough. */
  const finds = (v: Combatant, c: Combatant): boolean => {
    const t = m.tokens[c.id];
    const { level, sharp } = solo(v);
    const gone = unseen(c, c.character ? people[c.character] : undefined);
    const alert = alertOf(v, v.character ? people[v.character] : undefined) >= (t.stealth ?? 0);
    return squaresOf(t, sizeOf(c, t)).some(([x, y]) => {
      if (!inside(m, x, y)) return false;
      const i = at(m, x, y);
      return sharp[i] === 1 || ((!gone || sharp[i] === 2) && (level[i] === 3 || (level[i] === 2 && alert)));
    });
  };
  /** What one pair of eyes makes of someone, and what decides it. */
  const look = (v: Combatant, c: Combatant): { sees: boolean; why: Why } => {
    const no = (why: Why) => ({ sees: false, why });
    const yes = (why: Why) => ({ sees: true, why });
    const t = m.tokens[c.id];
    const u = m.tokens[v.id];
    const q = c.character ? people[c.character] : undefined;
    if (isAway(c, q)) return no('away');
    const gone = unseen(c, q);
    const { level, sharp } = solo(v);
    const on = squaresOf(t, sizeOf(c, t)).flatMap(([x, y]) => (inside(m, x, y) ? [at(m, x, y)] : []));
    if (on.some((i) => sharp[i] === 1)) return yes('sense');
    const shows = on.filter((i) => level[i] >= 2);
    const can = gone ? shows.filter((i) => sharp[i] === 2) : shows;
    if (can.some((i) => level[i] === 3)) return yes(gone ? 'magic' : 'open');
    if (can.length && finds(v, c)) return yes(gone ? 'magic' : t.stealth ? 'alert' : 'dim');
    if (can.length) return no('stealth');
    if (shows.length) return no('gone');
    if (u && eyesOf(v, v.character ? people[v.character] : undefined).blind) return no('blind');
    const clear =
      !!u &&
      squaresOf(u, sizeOf(v, u)).some(([a, b]) => inside(m, a, b) && on.some((i) => linesFrom(p, a, b)[i] === 1));
    return no(clear ? (gone ? 'gone' : 'dark') : 'wall');
  };
  /** For the DM: everyone who might notice this one, the nearest first. */
  const noticing = (id: string, ears = EARSHOT): Notice[] => {
    const c = s.combatants.find((x) => x.id === id);
    const t = m.tokens[id];
    if (!c || !t) return [];
    const size = sizeOf(c, t);
    const needs = t.stealth;
    const away = isAway(c, c.character ? people[c.character] : undefined);
    const team = teamOf(m, c);
    return s.combatants
      .flatMap((v): Notice[] => {
        const u = m.tokens[v.id];
        const q = v.character ? people[v.character] : undefined;
        if (!u || v.id === id || v.out || (q ? q.hp : v.hp) <= 0) return [];
        if (team ? teamOf(m, v) === team : !c.character && !v.character && v.side === c.side) return [];
        const feet = feetBetween({ ...t, size }, { ...u, size: sizeOf(v, u) });
        const passive = alertOf(v, q);
        const open = squaresOf(u, sizeOf(v, u)).some(
          ([a, b]) =>
            inside(m, a, b) && squaresOf(t, size).some(([x, y]) => inside(m, x, y) && linesFrom(p, a, b)[at(m, x, y)]),
        );
        const how = notices(v.id, c)
          ? 'sees'
          : open &&
              feet <= (ears || EARSHOT) &&
              passive >= (needs ?? 0) &&
              !away &&
              !hasTag(v, q, 'Unconscious') &&
              !hasTag(v, q, 'Deafened')
            ? 'hears'
            : 'no';
        const own = look(v, c);
        const other =
          how === 'sees' && !own.sees && shareOf(m) === 'sight' ? mates(v).find((x) => look(x, c).sees) : undefined;
        const why = other ? look(other, c).why : how === 'sees' && !own.sees ? 'open' : own.why;
        return [{ id: v.id, passive, needs, feet, how, why, ...(other ? { via: other.id } : {}) }];
      })
      .sort((a, b) => a.feet - b.feet);
  };
  /** Whose eyes the table looks through: every character's, or, where none takes part, the creatures that players run. */
  const placed = () => {
    const on = s.combatants.filter((c) => m.tokens[c.id]);
    const own = on.filter((c) => c.character);
    return own.length ? own : on.filter((c) => c.players?.length && !c.hidden);
  };
  /** Whether any of these know where someone is; "all" is for the table, which needs every character to. */
  const sees = (ids: string[] | 'all', c: Combatant): boolean => {
    if (ids !== 'all') return ids.some((id) => notices(id, c));
    const on = placed();
    return on.length ? !c.hidden && on.every((x) => notices(x.id, c)) : spots(s, people, all(), c);
  };
  /** Says why someone does or doesn't see a square, so the DM never has to guess. */
  const why = (id: string, x: number, y: number, name: (c: Combatant) => string): string => {
    const c = s.combatants.find((z) => z.id === id);
    if (!c || !inside(m, x, y)) return '';
    const i = at(m, x, y);
    const key = layers(c).find((k) => m.brush[k] && m.brush[k][i] !== '.');
    const own = m.brush[`c:${id}`]?.[i] ?? '.';
    const said = (b: string, k: string) =>
      `${b === '+' ? 'Shown' : 'Hidden'}, because you painted it for ${k === 'all' ? 'everyone' : k.startsWith('t:') ? teamName(k.slice(2)) : name(c)}.`;
    if (own !== '.') return said(own, `c:${id}`);
    const me = solo(c).level[i];
    const best =
      shareOf(m) === 'sight'
        ? mates(c)
            .filter((z) => solo(z).level[i] > me)
            .sort((a, b) => solo(b).level[i] - solo(a).level[i])[0]
        : undefined;
    const got = best ? solo(best).level[i] : me;
    if (best && got >= 2) return `Seen through ${name(best)}, who shares sight.`;
    if (key) return said(m.brush[key][i], key);
    if (got === 3) return 'In clear view.';
    if (got === 2) return 'Seen dimly.';
    const t = m.tokens[id];
    const e = eyesOf(c, c.character ? people[c.character] : undefined);
    const lines = !!t && squaresOf(t, sizeOf(c, t)).some(([a, b]) => inside(m, a, b) && linesFrom(p, a, b)[i] === 1);
    const no = !t
      ? `${name(c)} isn’t on the map.`
      : !lines
        ? 'Something is in the way.'
        : e.blind
          ? `${name(c)} can’t see.`
          : squaresOf(t, sizeOf(c, t)).every(([a, b]) => !inside(m, a, b) || hazy(a, b, x, y))
            ? 'Smoke is in the way.'
            : `Too dark${e.dark ? `, and beyond ${e.dark} ft of darkvision` : ', and no darkvision'}.`;
    return got === 1 ? `Explored earlier, out of sight now. ${no}` : `Not seen. ${no}`;
  };
  /** Several characters of one player see what any of them sees. */
  const any = (ids: string[]): Sight => {
    const all = ids.map(of);
    return {
      level: Uint8Array.from({ length: n }, (_, i) => Math.max(0, ...all.map((a) => a.level[i]))),
      sharp: Uint8Array.from({ length: n }, (_, i) => Number(all.some((a) => a.sharp[i]))),
    };
  };
  /** The table shows only what every character may know, so it gives nothing away when the party splits. */
  const all = (): Sight => {
    const on = placed().map((c) => of(c.id));
    if (!on.length) {
      const level = new Uint8Array(n);
      paint(m, ['all'], level);
      return { level, sharp: new Uint8Array(n) };
    }
    return {
      level: Uint8Array.from({ length: n }, (_, i) => Math.min(...on.map((a) => a.level[i]))),
      sharp: Uint8Array.from({ length: n }, (_, i) => Number(on.every((a) => a.sharp[i]))),
    };
  };
  return { of, any, all, sees, why, noticing, look };
}

/** The stroke that counts on a square, the most personal first. */
const stroke = (m: BattleMap, who: string[], i: number) => {
  for (const k of who) {
    const b = m.brush[k]?.[i];
    if (b && b !== '.') return b;
  }
  return '.';
};

/** The DM's brush always wins, and the most personal stroke wins over the others. */
function paint(m: BattleMap, who: string[], level: Uint8Array, seen?: Uint8Array) {
  const strokes = who.map((k) => m.brush[k]).filter((x) => !!x);
  for (let i = 0; i < level.length; i++) {
    const b = strokes.find((s) => s[i] !== '.')?.[i];
    level[i] = b === '+' ? 3 : b === '-' ? 0 : level[i] || (seen?.[i] ? 1 : 0);
  }
}

/** Whether someone looking with this sight sees this combatant. */
export function spots(s: Scene, people: People, sight: Sight, c: Combatant): boolean {
  const t = s.map.tokens[c.id];
  const q = c.character ? people[c.character] : undefined;
  if (!t || c.hidden || isAway(c, q)) return false;
  const gone = unseen(c, q);
  return squaresOf(t, sizeOf(c, t)).some(
    ([x, y]) => inside(s.map, x, y) && sight.level[at(s.map, x, y)] >= 2 && (!gone || sight.sharp[at(s.map, x, y)] > 0),
  );
}

/** For someone who is out and may watch it all. What the DM hid from everyone by hand stays hidden. */
export function watching(m: BattleMap): Sight {
  const level = new Uint8Array(m.cols * m.rows).fill(3);
  paint(m, ['all'], level);
  return { level, sharp: new Uint8Array(level.length).fill(1) };
}

/** An invisible creature ends its turn: whoever is near enough and alert enough learns where it is, until its next one ends. */
export function listenFor(s: Scene, people: People, id: string, ears: number): BattleMap {
  const m = s.map;
  const c = s.combatants.find((x) => x.id === id);
  const t = m.tokens[id];
  const rest = (m.heard ?? []).filter((h) => h.who !== id);
  const gone = !!c && !!t && !c.hidden && !c.out && unseen(c, c.character ? people[c.character] : undefined);
  const by =
    gone && ears
      ? sights(s, people)
          .noticing(id, ears)
          .flatMap((n) => (n.how === 'hears' ? [n.id] : []))
      : [];
  if (!by.length && !m.heard) return m;
  const heard = by.length ? [...rest, { who: id, x: t.x, y: t.y, size: sizeOf(c!, t), by }] : rest;
  return { ...m, heard: heard.length ? heard : undefined };
}

/** Adds what everyone sees now to what they remember. */
export function remember(s: Scene, people: People): BattleMap {
  const m = s.map;
  const see = sights(s, people);
  let seen = m.seen;
  for (const c of s.combatants) {
    if (!m.tokens[c.id] || !(c.character || c.players?.length || teamOf(m, c))) continue;
    const had = unpack(m.seen[c.id], m.cols * m.rows);
    const { level } = see.of(c.id);
    let more = false;
    for (let i = 0; i < level.length; i++)
      if (level[i] >= 2 && !had[i]) {
        had[i] = 1;
        more = true;
      }
    if (more) seen = { ...seen, [c.id]: pack(had) };
  }
  return seen === m.seen ? m : { ...m, seen };
}
