/**
 * The battle map: a grid with walls, light, and a separate view for everyone at the table.
 * The server uses this to decide what each player is sent; the browser uses the same rules to show where a step can go.
 */
import type { Combatant, Encounter, Person } from './encounter.ts';
import { crumble, floorAt, newFloor, refitLayers, shiftArea, smokeOf, tileAt, turnArea, type Area, type Floor, type Layers, type Thing, type Tile } from './layers.ts';
import type { Edition } from './types.ts';

export * from './layers.ts';

export const MAX_SIDE = 80;
export type WallKind = 'wall' | 'window' | 'secret' | 'door' | 'open' | 'locked';
export const WALLS: WallKind[] = ['wall', 'window', 'secret', 'door', 'open', 'locked'];
/** One letter per square. */
export const GROUND = { '.': 'Floor', g: 'Grass', d: 'Difficult', w: 'Water', x: 'Hazard', '#': 'Solid' } as const;
export type Ground = keyof typeof GROUND;
/** Squares are counted from the top left. An edge is "x,y,h" (the top of square x,y) or "x,y,v" (its left side). */
export interface Grid { cols: number; rows: number; ground: string; walls: Record<string, WallKind>; floor?: Floor; /** where the floor is gone, for a device that isn't told about the tiles: one letter per square */ fell?: string }
export interface Lamp { id: string; x: number; y: number; bright: number; dim: number }
/** Where someone was, so a slip can be taken back while it has shown them nothing new. */
interface Was { x: number; y: number; moved: number; diag: number; dash?: 'action' | 'bonus' }
export interface Token {
  x: number; y: number;
  /** squares across, when it isn't what the stat block says */
  size?: number;
  /** feet above the ground */
  height?: number;
  /** a light they carry: feet of bright, then dim */
  lamp?: [number, number];
  /** feet used this turn, what a Dash or the DM added, and diagonals counted so far */
  moved?: number; dash?: number; extra?: number; diag?: number;
  path?: Was[];
}
export type Moves = 'turns' | 'free' | 'locked';
/** What people in one group share: all they see, only where they are, or nothing. */
export type Share = 'sight' | 'place' | 'none';
export interface Picture { id: string; source: string; across: number; dx: number; dy: number }
export interface BattleMap extends Grid, Layers {
  image?: Picture;
  light: 'bright' | 'dim' | 'dark';
  lamps: Lamp[];
  tokens: Record<string, Token>;
  /** who shares sight with whom. Characters start in the party; '' is on their own */
  teams: Record<string, string>;
  /** what a group shares; everything unless set */
  share?: Share;
  /** painted by the DM, for "all", "t:<team>" or "c:<combatant>": + shown, - hidden, . automatic */
  brush: Record<string, string>;
  /** squares each combatant has seen, packed */
  seen: Record<string, string>;
  moves: Moves;
  diagonals: 'simple' | 'alternate';
  memory: boolean;
  /** the turn order lists only who a player can see */
  order: boolean;
  /** hidden from the players altogether, during a fight */
  off?: boolean;
  /** outside a fight: players see it and may explore */
  open?: boolean;
  /** whether they may move while exploring; freely unless set */
  roam?: 'free' | 'locked';
  /** as high as anyone can fly, in feet */
  ceiling?: number;
  /** its starting point. Only the DM saves it */
  start?: Kept;
  /** how it stood when combat last started. Kept by itself, only used when asked for */
  home?: Kept;
}
/** A map at some moment. Those from before starting points have only the first two. */
export interface Kept extends Partial<Pick<BattleMap, 'ground' | 'lamps' | 'light' | 'teams' | 'brush' | 'seen'>> { at?: number; tokens: Record<string, Token>; walls: Record<string, WallKind>; /** areas, floor and things */ layers?: Layers }
/** What can be put back separately. */
export const PARTS = ['places', 'doors', 'layers', 'seen', 'fog', 'groups', 'build'] as const;
export type Part = (typeof PARTS)[number];
/** Whether players can see the map now: in a fight unless hidden, otherwise only once the DM has opened it. */
export const mapShown = <E extends Pick<Encounter, 'running' | 'map'>>(e: E): e is E & { map: BattleMap } => !!e.map && (e.running ? !e.map.off : !!e.map.open);
/** Who may move now. Turns only count in a fight. */
export const movesNow = (e: Pick<Encounter, 'running'>, m: BattleMap): Moves => (e.running ? m.moves : m.roam ?? 'free');
export const TEAMS = [{ id: 'party', name: 'Party' }, { id: 'two', name: 'Group 2' }, { id: 'three', name: 'Group 3' }, { id: 'four', name: 'Group 4' }];
export const teamName = (t: string) => TEAMS.find((x) => x.id === t)?.name ?? 'On their own';

export const newMap = (cols: number, rows: number): BattleMap => ({ cols, rows, ground: '.'.repeat(cols * rows), walls: {}, light: 'bright', lamps: [], tokens: {}, teams: {}, brush: {}, seen: {}, moves: 'turns', diagonals: 'simple', memory: true, order: true });

// ---------------------------------------------------------------- squares

export const at = (g: { cols: number }, x: number, y: number) => y * g.cols + x;
export const inside = (g: { cols: number; rows: number }, x: number, y: number) => x >= 0 && y >= 0 && x < g.cols && y < g.rows;
const HEX = '0123456789abcdef';
export function pack(bits: Uint8Array): string { let s = ''; for (let i = 0; i < bits.length; i += 4) s += HEX[(bits[i] ? 1 : 0) | (bits[i + 1] ? 2 : 0) | (bits[i + 2] ? 4 : 0) | (bits[i + 3] ? 8 : 0)]; return s; }
export function unpack(s: string | undefined, n: number): Uint8Array { const out = new Uint8Array(n); if (s) for (let i = 0; i < n; i++) out[i] = (parseInt(s[i >> 2] ?? '0', 16) >> (i & 3)) & 1; return out; }
export const SIZES: Record<string, number> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
/** Squares across. */
export const sizeOf = (c: Pick<Combatant, 'block'>, t?: Token) => t?.size ?? SIZES[(c.block?.size ?? '').toLowerCase().split(/\s/)[0]] ?? 1;
export function squaresOf(t: { x: number; y: number }, size: number): [number, number][] { const out: [number, number][] = []; for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) out.push([t.x + i, t.y + j]); return out; }
/** Feet between two tokens, counting diagonals like any other square. */
export function feetBetween(a: { x: number; y: number; size: number; height?: number }, b: { x: number; y: number; size: number; height?: number }) { const gap = (p: number, s: number, q: number, r: number) => Math.max(0, q - (p + s - 1), p - (q + r - 1)); return Math.max(5 * gap(a.x, a.size, b.x, b.size), 5 * gap(a.y, a.size, b.y, b.size), Math.abs((a.height ?? 0) - (b.height ?? 0))); }

// ---------------------------------------------------------------- walls and lines of sight

interface Plan { cols: number; rows: number; solid: Uint8Array; /** left sides and tops: 1 stops sight, 2 stops movement */ v: Uint8Array; h: Uint8Array; from: Map<number, Uint8Array> }
const plans = new Map<string, Plan>();
const known = new WeakMap<object, Map<string, Plan>>();
const STOPS: Record<WallKind, number> = { wall: 3, secret: 3, door: 3, locked: 3, window: 2, open: 0 };
/** With smoke, its squares block sight like rock does; such a plan is only for looking, never for moving. */
function planOf(g: Grid, smoke?: Uint8Array): Plan {
  const short = `${g.cols}|${g.rows}|${g.ground}|${smoke ? pack(smoke) : ''}`;
  let quick = known.get(g.walls);
  const hit = quick?.get(short);
  if (hit) return hit;
  const key = `${short}|${JSON.stringify(g.walls)}`;
  let p = plans.get(key);
  if (!p) {
    p = { cols: g.cols, rows: g.rows, solid: Uint8Array.from(g.ground, (c) => (c === '#' ? 1 : 0)).map((v, i) => v | (smoke?.[i] ?? 0)), v: new Uint8Array((g.cols + 1) * g.rows), h: new Uint8Array(g.cols * (g.rows + 1)), from: new Map() };
    for (const [k, kind] of Object.entries(g.walls)) { const [x, y, d] = k.split(','); if (d === 'v') p.v[Number(y) * (g.cols + 1) + Number(x)] = STOPS[kind]; else p.h[Number(y) * g.cols + Number(x)] = STOPS[kind]; }
    plans.set(key, p);
    if (plans.size > 12) plans.delete(plans.keys().next().value!);
  }
  if (!quick || quick.size > 5) known.set(g.walls, quick = new Map());
  quick.set(short, p);
  return p;
}
/** What stands between a square and the one beside it. */
const side = (p: Plan, x: number, y: number, dx: number, dy: number) => (dx ? p.v[y * (p.cols + 1) + x + (dx > 0 ? 1 : 0)] : p.h[(y + (dy > 0 ? 1 : 0)) * p.cols + x]);
const rock = (p: Plan, x: number, y: number) => x < 0 || y < 0 || x >= p.cols || y >= p.rows || p.solid[y * p.cols + x] === 1;

/** Whether a straight line from the middle of one square reaches a point in another. */
function clear(p: Plan, ax: number, ay: number, bx: number, by: number): boolean {
  let x = Math.floor(ax); let y = Math.floor(ay);
  const ex = Math.floor(bx); const ey = Math.floor(by);
  const dx = bx - ax; const dy = by - ay;
  const sx = Math.sign(dx); const sy = Math.sign(dy);
  const ddx = sx ? 1 / Math.abs(dx) : Infinity; const ddy = sy ? 1 / Math.abs(dy) : Infinity;
  let tx = sx ? (sx > 0 ? x + 1 - ax : ax - x) * ddx : Infinity;
  let ty = sy ? (sy > 0 ? y + 1 - ay : ay - y) * ddy : Infinity;
  for (let i = 0; i < 400 && (x !== ex || y !== ey); i++) {
    if (Math.abs(tx - ty) < 1e-9) {
      // exactly through a corner: enough that one way round it is open
      const a = !(side(p, x, y, sx, 0) & 1) && !rock(p, x + sx, y) && !(side(p, x + sx, y, 0, sy) & 1);
      const b = !(side(p, x, y, 0, sy) & 1) && !rock(p, x, y + sy) && !(side(p, x, y + sy, sx, 0) & 1);
      if (!a && !b) return false;
      x += sx; y += sy; tx += ddx; ty += ddy;
    } else if (tx < ty) { if (side(p, x, y, sx, 0) & 1) return false; x += sx; tx += ddx; } else { if (side(p, x, y, 0, sy) & 1) return false; y += sy; ty += ddy; }
    if ((x !== ex || y !== ey) && rock(p, x, y)) return false;
  }
  return true;
}
const POINTS = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
/** Every square with a clear line from the middle of this one. */
function linesFrom(p: Plan, x: number, y: number): Uint8Array {
  const k = y * p.cols + x;
  let out = p.from.get(k);
  if (out) return out;
  out = new Uint8Array(p.cols * p.rows);
  for (let j = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++) if ((i === x && j === y) || POINTS.some(([a, b]) => clear(p, x + 0.5, y + 0.5, i + a, j + b))) out[j * p.cols + i] = 1;
  if (p.from.size > 600) p.from.clear();
  p.from.set(k, out);
  return out;
}
export const canSee = (g: Grid, ax: number, ay: number, bx: number, by: number) => linesFrom(planOf(g), ax, ay)[at(g, bx, by)] === 1;
const far = (dx: number, dy: number) => Math.hypot(dx, dy) * 5 - 2;

// ---------------------------------------------------------------- who sees what

export const shareOf = (m: BattleMap): Share => m.share ?? 'sight';
export interface Eyes { /** feet */ dark: number; /** blindsight, truesight and tremorsense */ sharp: number; blind: boolean }
type People = Record<string, Person>;
type Scene = Pick<Encounter, 'combatants' | 'ffa'> & { map: BattleMap };
const hasTag = (c: Combatant, p: Person | undefined, t: string) => !!p?.conditions.includes(t) || c.tags.some((x) => x.over === undefined && x.text === t && !(p && !p.conditions.includes(t)));
export function eyesOf(c: Combatant, p?: Person): Eyes {
  const senses = p ? p.senses : c.block?.senses ?? '';
  const range = (re: RegExp) => Math.max(0, ...[...senses.matchAll(re)].map((m) => Number(m[1])));
  return { dark: range(/darkvision\D{0,12}(\d+)/gi), sharp: range(/(?:blindsight|truesight|tremorsense)\D{0,12}(\d+)/gi), blind: hasTag(c, p, 'Blinded') || hasTag(c, p, 'Unconscious') || /blind beyond/i.test(senses) };
}
export const teamOf = (m: BattleMap, c: Combatant) => m.teams[c.id] ?? (c.character ? 'party' : '');
/** In a free-for-all, who someone is with: their group, or nobody but themselves. Monsters still stick together. */
const campOf = (s: Scene, c: Combatant) => { if (!s.ffa) return undefined; const team = teamOf(s.map, c); return team ? `t:${team}` : c.character ? `c:${c.id}` : c.side; };

/** Where a thing is: on its square, or with whoever carries it. */
export const whereIs = (m: Pick<BattleMap, 'tokens'>, t: Thing) => { const by = t.by ? m.tokens[t.by] : undefined; return { x: by?.x ?? t.x, y: by?.y ?? t.y }; };
/** 0 dark, 1 dim, 2 bright, for every square. */
function lightOn(s: Scene): Uint8Array {
  const { map: m } = s;
  const out = new Uint8Array(m.cols * m.rows).fill(m.light === 'bright' ? 2 : m.light === 'dim' ? 1 : 0);
  if (m.light === 'bright') return out;
  const p = planOf(m);
  const lamps: { x: number; y: number; bright: number; dim: number }[] = [...m.lamps];
  for (const c of s.combatants) { const t = m.tokens[c.id]; if (t?.lamp) lamps.push({ x: t.x, y: t.y, bright: t.lamp[0], dim: t.lamp[1] }); }
  for (const t of m.things ?? []) if (t.lamp && !t.hidden) lamps.push({ ...whereIs(m, t), bright: t.lamp[0], dim: t.lamp[1] });
  for (const l of lamps) {
    if (!inside(m, l.x, l.y)) continue;
    const lines = linesFrom(p, l.x, l.y);
    const r = Math.ceil(l.dim / 5) + 1;
    for (let y = Math.max(0, l.y - r); y <= Math.min(m.rows - 1, l.y + r); y++) for (let x = Math.max(0, l.x - r); x <= Math.min(m.cols - 1, l.x + r); x++) {
      const i = at(m, x, y); const d = far(x - l.x, y - l.y);
      if (lines[i] && d <= l.dim) out[i] = Math.max(out[i], d <= l.bright ? 2 : 1);
    }
  }
  return out;
}
/** 0 never seen, 1 remembered, 2 seen dimly, 3 seen clearly. `sharp` marks where even the invisible show. */
export interface Sight { level: Uint8Array; sharp: Uint8Array }

/** Works out what everyone sees. Light is worked out once, however many are asked about. */
export function sights(s: Scene, people: People) {
  const { map: m } = s;
  const n = m.cols * m.rows;
  const p = planOf(m);
  const smoke = smokeOf(m);
  const thin = smoke && planOf(m, smoke);
  /** Smoke hides a square, unless it is right beside whoever looks. */
  const hazy = (x0: number, y0: number, x: number, y: number) => !!thin && Math.max(Math.abs(x - x0), Math.abs(y - y0)) > 1 && (smoke[at(m, x0, y0)] === 1 || smoke[at(m, x, y)] === 1 || !linesFrom(thin, x0, y0)[at(m, x, y)]);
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
    for (const [x0, y0] of squaresOf(t, sizeOf(c, t))) {
      if (!inside(m, x0, y0)) continue;
      const lines = linesFrom(p, x0, y0);
      for (let y = 0, i = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++, i++) {
        if (!lines[i]) continue;
        const d = far(x - x0, y - y0);
        const near = e.sharp > 0 && d <= e.sharp;
        if (near) out.sharp[i] = 1;
        const dark = e.dark > 0 && d <= e.dark;
        // the outside of a cloud shows, but not what is in it
        const v = near ? 3 : e.blind ? 0 : hazy(x0, y0, x, y) ? Number(smoke![at(m, x0, y0)] === 0 && smoke![i] === 1 && linesFrom(thin!, x0, y0)[i] === 1) : light[i] === 2 ? 3 : light[i] === 1 ? (dark ? 3 : 2) : dark ? 2 : 0;
        if (v > out.level[i]) out.level[i] = v;
      }
      const i = at(m, x0, y0);
      out.level[i] = Math.max(2, out.level[i]);
    }
    return out;
  };
  const layers = (c: Combatant) => { const team = teamOf(m, c); return [`c:${c.id}`, ...(team ? [`t:${team}`] : []), 'all']; };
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
  const mates = (c: Combatant) => { const team = teamOf(m, c); return team ? s.combatants.filter((x) => x.id !== c.id && teamOf(m, x) === team) : []; };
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
      for (const mate of with_) { const e = solo(mate); for (let i = 0; i < n; i++) { if (e.level[i] > out.level[i]) out.level[i] = e.level[i]; if (e.sharp[i]) out.sharp[i] = 1; } }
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
    if (team && shareOf(m) !== 'none' && teamOf(m, c) === team) { const keys = layers(v); return squaresOf(t, sizeOf(c, t)).some(([x, y]) => inside(m, x, y) && stroke(m, keys, at(m, x, y)) !== '-'); }
    return spots(s, people, of(id), c.hidden ? { ...c, hidden: false } : c);
  };
  const placed = () => s.combatants.filter((c) => c.character && m.tokens[c.id]);
  /** Whether any of these know where someone is; "all" is for the table, which needs every character to. */
  const sees = (ids: string[] | 'all', c: Combatant): boolean => { if (ids !== 'all') return ids.some((id) => notices(id, c)); const on = placed(); return on.length ? !c.hidden && on.every((x) => notices(x.id, c)) : spots(s, people, all(), c); };
  /** Says why someone does or doesn't see a square, so the DM never has to guess. */
  const why = (id: string, x: number, y: number, name: (c: Combatant) => string): string => {
    const c = s.combatants.find((z) => z.id === id);
    if (!c || !inside(m, x, y)) return '';
    const i = at(m, x, y);
    const key = layers(c).find((k) => m.brush[k] && m.brush[k][i] !== '.');
    const own = m.brush[`c:${id}`]?.[i] ?? '.';
    const said = (b: string, k: string) => `${b === '+' ? 'Shown' : 'Hidden'}, because you painted it for ${k === 'all' ? 'everyone' : k.startsWith('t:') ? teamName(k.slice(2)) : name(c)}.`;
    if (own !== '.') return said(own, `c:${id}`);
    const me = solo(c).level[i];
    const best = shareOf(m) === 'sight' ? mates(c).filter((z) => solo(z).level[i] > me).sort((a, b) => solo(b).level[i] - solo(a).level[i])[0] : undefined;
    const got = best ? solo(best).level[i] : me;
    if (best && got >= 2) return `Seen through ${name(best)}, who shares sight.`;
    if (key) return said(m.brush[key][i], key);
    if (got === 3) return 'In clear view.';
    if (got === 2) return 'Seen dimly.';
    const t = m.tokens[id];
    const e = eyesOf(c, c.character ? people[c.character] : undefined);
    const lines = !!t && squaresOf(t, sizeOf(c, t)).some(([a, b]) => inside(m, a, b) && linesFrom(p, a, b)[i] === 1);
    const no = !t ? `${name(c)} isn’t on the map.` : !lines ? 'Something is in the way.' : e.blind ? `${name(c)} can’t see.` : squaresOf(t, sizeOf(c, t)).every(([a, b]) => !inside(m, a, b) || hazy(a, b, x, y)) ? 'Smoke is in the way.' : `Too dark${e.dark ? `, and beyond ${e.dark} ft of darkvision` : ', and no darkvision'}.`;
    return got === 1 ? `Explored earlier, out of sight now. ${no}` : `Not seen. ${no}`;
  };
  /** Several characters of one player see what any of them sees. */
  const any = (ids: string[]): Sight => { const all = ids.map(of); return { level: Uint8Array.from({ length: n }, (_, i) => Math.max(0, ...all.map((a) => a.level[i]))), sharp: Uint8Array.from({ length: n }, (_, i) => Number(all.some((a) => a.sharp[i]))) }; };
  /** The table shows only what every character may know, so it gives nothing away when the party splits. */
  const all = (): Sight => {
    const on = placed().map((c) => of(c.id));
    if (!on.length) { const level = new Uint8Array(n); paint(m, ['all'], level); return { level, sharp: new Uint8Array(n) }; }
    return { level: Uint8Array.from({ length: n }, (_, i) => Math.min(...on.map((a) => a.level[i]))), sharp: Uint8Array.from({ length: n }, (_, i) => Number(on.every((a) => a.sharp[i]))) };
  };
  return { of, any, all, sees, why };
}
/** The stroke that counts on a square, the most personal first. */
const stroke = (m: BattleMap, who: string[], i: number) => { for (const k of who) { const b = m.brush[k]?.[i]; if (b && b !== '.') return b; } return '.'; };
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
  if (!t || c.hidden) return false;
  const gone = hasTag(c, c.character ? people[c.character] : undefined, 'Invisible');
  return squaresOf(t, sizeOf(c, t)).some(([x, y]) => inside(s.map, x, y) && sight.level[at(s.map, x, y)] >= 2 && (!gone || sight.sharp[at(s.map, x, y)] === 1));
}
/** For someone who is out and may watch it all. What the DM hid from everyone by hand stays hidden. */
export function watching(m: BattleMap): Sight { const level = new Uint8Array(m.cols * m.rows).fill(3); paint(m, ['all'], level); return { level, sharp: new Uint8Array(level.length).fill(1) }; }
/** Adds what everyone sees now to what they remember. */
export function remember(s: Scene, people: People): BattleMap {
  const m = s.map;
  const see = sights(s, people);
  let seen = m.seen;
  for (const c of s.combatants) {
    if (!m.tokens[c.id] || !(c.character || teamOf(m, c))) continue;
    const had = unpack(m.seen[c.id], m.cols * m.rows);
    const { level } = see.of(c.id);
    let more = false;
    for (let i = 0; i < level.length; i++) if (level[i] >= 2 && !had[i]) { had[i] = 1; more = true; }
    if (more) seen = { ...seen, [c.id]: pack(had) };
  }
  return seen === m.seen ? m : { ...m, seen };
}

// ---------------------------------------------------------------- moving

export interface Body { id: string; x: number; y: number; size: number; foe: boolean; down?: boolean; height?: number; /** only in a free-for-all */ camp?: string }
export interface Walker extends Body { crawling?: boolean; diag?: number }
export interface Step { ok: boolean; cost: number; why?: string; /** in someone's space, so not a place to stop */ shared?: boolean }
export const DIRS: [number, number, string][] = [[-1, -1, 'up and left'], [0, -1, 'up'], [1, -1, 'up and right'], [-1, 0, 'left'], [1, 0, 'right'], [-1, 1, 'down and left'], [0, 1, 'down'], [1, 1, 'down and right']];
const touch = (a: { x: number; y: number; size: number }, b: { x: number; y: number; size: number }) => a.x < b.x + b.size && b.x < a.x + a.size && a.y < b.y + b.size && b.y < a.y + a.size;
const against = (a: Body, b: Body) => (a.camp !== undefined && b.camp !== undefined ? a.camp !== b.camp : a.foe !== b.foe);
/** One flies over the other. */
const above = (a: Body, b: Body) => Math.abs((a.height ?? 0) - (b.height ?? 0)) >= 5 * Math.max(1, (a.height ?? 0) > (b.height ?? 0) ? b.size : a.size);
export const sharing = (w: Body, others: Body[]) => others.find((o) => o.id !== w.id && !o.down && touch(w, o) && !above(w, o));

/** One step, by the rules for moving on a grid. */
export function stepTo(g: Grid, w: Walker, dx: number, dy: number, others: Body[], o: { edition: Edition; diagonals: BattleMap['diagonals'] }): Step {
  const no = (why: string): Step => ({ ok: false, cost: 0, why });
  const p = planOf(g);
  const to = { ...w, x: w.x + dx, y: w.y + dy };
  if (to.x < 0 || to.y < 0 || to.x + w.size > g.cols || to.y + w.size > g.rows) return no('That’s the edge of the map.');
  if (!w.height && squaresOf(to, w.size).every(([x, y]) => (g.fell ? g.fell[at(g, x, y)] === 'o' : floorAt(g, x, y) === 'o'))) return no('The floor is gone there.');
  for (const [x, y] of squaresOf(w, w.size)) {
    if (rock(p, x + dx, y + dy)) return no('Something solid is in the way.');
    if (!dx || !dy) { if (side(p, x, y, dx, dy) & 2) { const k = edge(x, y, dx, dy); const kind = g.walls[k]; return no(kind === 'door' || kind === 'locked' ? 'The door is closed.' : 'A wall is in the way.'); } continue; }
    // the corner between the four squares has to be free
    if (side(p, x, y, dx, 0) & 2 || side(p, x, y, 0, dy) & 2 || side(p, x + dx, y, 0, dy) & 2 || side(p, x, y + dy, dx, 0) & 2 || rock(p, x + dx, y) || rock(p, x, y + dy)) return no('You can’t cut that corner.');
  }
  const here = others.filter((b) => b.id !== w.id && touch(to, b) && !above(to, b));
  if (here.some((b) => against(b, w) && !b.down && Math.abs(b.size - w.size) < 2)) return no('An enemy is in the way.');
  const slow = (!w.height && squaresOf(to, w.size).some(([x, y]) => 'dw'.includes(g.ground[at(g, x, y)]))) || here.some((b) => o.edition === '2014' || against(b, w));
  const base = dx && dy && o.diagonals === 'alternate' && (w.diag ?? 0) % 2 === 1 ? 10 : 5;
  return { ok: true, cost: base * (1 + Number(slow) + Number(!!w.crawling)), ...(here.some((b) => !b.down) ? { shared: true } : {}) };
}
export const edge = (x: number, y: number, dx: number, dy: number) => (dx ? `${x + (dx > 0 ? 1 : 0)},${y},v` : `${x},${y + (dy > 0 ? 1 : 0)},h`);
/** The squares an edge lies between. */
export function besides(k: string): [number, number][] { const [a, b, d] = k.split(','); const x = Number(a); const y = Number(b); return d === 'v' ? [[x - 1, y], [x, y]] : [[x, y - 1], [x, y]]; }
export const onEdge = (g: { cols: number; rows: number }, k: string) => { const m = /^(\d{1,2}),(\d{1,2}),([hv])$/.exec(k); return !!m && (m[3] === 'v' ? Number(m[1]) <= g.cols && Number(m[2]) < g.rows : Number(m[1]) < g.cols && Number(m[2]) <= g.rows); };
/** Whether a grid line is on the edge of someone's space, so that they can touch it. */
export const beside = (w: { x: number; y: number; size: number }, k: string) => squaresOf(w, w.size).some(([x, y]) => DIRS.some(([dx, dy]) => (!dx || !dy) && edge(x, y, dx, dy) === k)) && !besides(k).every(([x, y]) => x >= w.x && x < w.x + w.size && y >= w.y && y < w.y + w.size);
/** Doors someone could reach from where they stand. */
export function doorsBy(g: Grid, w: { x: number; y: number; size: number }): { edge: string; kind: WallKind; side: string }[] {
  const out: { edge: string; kind: WallKind; side: string }[] = [];
  for (const [x, y] of squaresOf(w, w.size)) for (const [dx, dy, name] of DIRS) { if (dx && dy) continue; const k = edge(x, y, dx, dy); const kind = g.walls[k]; if ((kind === 'door' || kind === 'open' || kind === 'locked') && !out.some((d) => d.edge === k)) out.push({ edge: k, kind, side: name }); }
  return out;
}
/** Every square that can be reached with this many feet. */
export function reach(g: Grid, w: Walker, feet: number, others: Body[], o: { edition: Edition; diagonals: BattleMap['diagonals'] }): Map<number, number> {
  const best = new Map<string, number>();
  const out = new Map<number, number>();
  // every cost is a multiple of five, so there is one pile per cost
  const piles: { x: number; y: number; diag: number; cost: number }[][] = [[{ x: w.x, y: w.y, diag: w.diag ?? 0, cost: 0 }]];
  for (let k = 0; k < piles.length; k++) for (const q of piles[k] ?? []) {
    const key = `${q.x},${q.y},${q.diag % 2}`;
    if ((best.get(key) ?? Infinity) <= q.cost) continue;
    best.set(key, q.cost);
    for (const [dx, dy] of DIRS) {
      const s = stepTo(g, { ...w, ...q }, dx, dy, others, o);
      if (!s.ok || q.cost + s.cost > feet || g.ground[at(g, q.x + dx, q.y + dy)] === ' ') continue;
      const i = at(g, q.x + dx, q.y + dy);
      if (!s.shared && (out.get(i) ?? Infinity) > q.cost + s.cost) out.set(i, q.cost + s.cost);
      (piles[(q.cost + s.cost) / 5] ??= []).push({ x: q.x + dx, y: q.y + dy, diag: q.diag + (dx && dy ? 1 : 0), cost: q.cost + s.cost });
    }
  }
  return out;
}
export const speedOf = (c: Combatant, p?: Person) => (p ? p.speed : Math.max(0, ...[...(c.block?.speed ?? '').matchAll(/(\d+)\s*(?:ft|feet)/gi)].map((m) => Number(m[1]))));
export const allowance = (t: Token, speed: number) => speed * (1 + (t.dash ?? 0)) + (speed ? t.extra ?? 0 : 0);
export const feetLeft = (t: Token, speed: number) => Math.max(0, allowance(t, speed) - (t.moved ?? 0));
const fallen = (c: Combatant, p?: Person) => (p ? p.hp : c.hp) <= 0;
export const bodies = (s: Scene, people: People): Body[] => s.combatants.flatMap((c) => { const t = s.map.tokens[c.id]; const p = c.character ? people[c.character] : undefined; return t ? [{ id: c.id, x: t.x, y: t.y, size: sizeOf(c, t), foe: c.side === 'foe', down: fallen(c, p), ...(t.height ? { height: t.height } : {}), ...(s.ffa ? { camp: campOf(s, c) } : {}) }] : []; });

// ---------------------------------------------------------------- changing the map

export type MapOp =
  | { m: 'new'; cols: number; rows: number } | { m: 'size'; cols: number; rows: number } | { m: 'drop' } | { /** the place from another map, without anyone on it */ m: 'load'; map: BattleMap }
  | { m: 'set'; put: Partial<Pick<BattleMap, 'light' | 'moves' | 'diagonals' | 'memory' | 'order' | 'off' | 'share' | 'open' | 'roam'>> & { image?: Picture | null; ceiling?: number | null } }
  | { m: 'walls'; set: Record<string, WallKind | ''> } | { m: 'ground'; at: number[]; to: Ground } | { m: 'lamps'; lamps: Lamp[] }
  | { m: 'place'; at: Record<string, [number, number]> } | { m: 'lift'; ids: string[] } | { m: 'token'; ids: string[]; put: { size?: number | null; height?: number; lamp?: [number, number] | null } }
  | { m: 'feet'; ids: string[]; extra?: number }
  | { /** saves the starting point */ m: 'keep'; clear?: boolean } | { m: 'return'; to: 'start' | 'fight'; what: Part[] }
  | { m: 'team'; ids: string[]; to: string }
  | { m: 'brush'; who: string; at: number[] | 'all'; to: '+' | '-' | '.' } | { m: 'forget'; who: string; at: number[] | 'all' }
  | { m: 'step'; id: string; dx: number; dy: number; from: [number, number] } | { m: 'back'; id: string } | { m: 'dash'; id: string } | { m: 'stand'; id: string } | { m: 'door'; edge: string; to: 'open' | 'door' | 'locked'; id?: string }
  | { /** adds one, or changes the one with this id */ m: 'area'; put: Area } | { m: 'area-off'; id: string } | { m: 'area-move'; id: string; dx: number; dy: number } | { m: 'area-turn'; id: string; about: 'self' | 'map' }
  | { m: 'floor'; put: Partial<Pick<Floor, 'size' | 'auto' | 'random' | 'ring'>> | null } | { /** by square */ m: 'tiles'; at: number[]; to: Tile } | { m: 'fall' }
  | { m: 'thing'; put: Thing } | { m: 'thing-off'; id: string } | { m: 'give'; thing: string; to: string }
  | { m: 'take'; id: string; thing: string } | { m: 'leave'; id: string; thing: string };
/** What a player's own device may send, after the server has checked whose turn it is. */
export const PLAYER_OPS = ['step', 'back', 'dash', 'stand', 'door', 'take', 'leave'] as const;
export interface MapResult { map?: BattleMap; /** for the character's own sheet */ sheet?: { id: string; stand?: boolean; spend?: 'action' | 'bonus'; unspend?: 'action' | 'bonus' }; said?: string }
export class NoMove extends Error {}

const fresh = (t: Token): Token => { const { moved, dash, extra, diag, path, ...rest } = t; return rest; };
/** Someone's turn begins: all their feet are back. */
export const rested = (m: BattleMap, id: string): BattleMap => (m.tokens[id] ? { ...m, tokens: { ...m.tokens, [id]: fresh(m.tokens[id]) } } : m);
const calmed = (m: BattleMap) => Object.fromEntries(Object.entries(m.tokens).map(([k, t]) => [k, fresh(t)]));
/** A fight always begins by turns. What was explored before it stays known. */
export const begun = (m: BattleMap, now?: number): BattleMap => { const next: BattleMap = { ...m, moves: 'turns', tokens: calmed(m), seen: m.open ? m.seen : {}, ...(m.floor ? { floor: { ...m.floor, round: undefined } } : {}) }; return { ...next, home: keep(next, now) }; };
/** After a fight, whoever could see the map can go on exploring it. */
export const over = (m: BattleMap): BattleMap => ({ ...m, tokens: calmed(m), open: !m.off || undefined, off: undefined });
const layersOf = (m: Layers): Layers => ({ areas: m.areas, floor: m.floor && { ...m.floor, round: undefined }, things: m.things });
export const keep = (m: BattleMap, at?: number): Kept => ({ ...(at ? { at } : {}), tokens: calmed(m), walls: m.walls, ground: m.ground, lamps: m.lamps, light: m.light, teams: m.teams, brush: m.brush, seen: m.seen, layers: layersOf(m) });
const DOORS: (WallKind | undefined)[] = ['door', 'open', 'locked', 'secret'];
/** Puts the chosen parts back. Whoever wasn't on the map then stays where they are, and doors drawn since stay too. */
export function restore(m: BattleMap, k: Kept, what: readonly Part[], combatants: Pick<Combatant, 'id'>[]): BattleMap {
  const has = (p: Part) => what.includes(p);
  const here = (r: Record<string, Token>) => Object.fromEntries(Object.entries(r).filter(([id]) => combatants.some((c) => c.id === id)));
  let walls = has('build') ? k.walls : m.walls;
  if (has('doors') !== has('build')) {
    // with "build" alone, doors that are still there stay as they are now
    const from = has('doors') ? k.walls : m.walls;
    walls = Object.fromEntries(Object.entries(walls).map(([e, w]) => [e, DOORS.includes(w) && DOORS.includes(from[e]) ? from[e] : w]));
  }
  return { ...m, walls, ...(has('places') ? { tokens: { ...calmed(m), ...here(k.tokens) } } : {}), ...(has('layers') && k.layers ? { areas: k.layers.areas, floor: k.layers.floor, things: k.layers.things } : {}), ...(has('seen') ? { seen: k.seen ?? {} } : {}), ...(has('fog') && k.brush ? { brush: k.brush } : {}), ...(has('groups') && k.teams ? { teams: k.teams } : {}), ...(has('build') ? { ground: k.ground ?? m.ground, lamps: k.lamps ?? m.lamps, light: k.light ?? m.light } : {}) };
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
    places: who((c) => { const [a, b] = [m.tokens[c.id], k.tokens[c.id]]; return !!b && (!a || a.x !== b.x || a.y !== b.y || a.size !== b.size || !same(a.lamp, b.lamp)); }),
    doors: edges.filter((x) => isDoor(x) && m.walls[x] !== k.walls[x]).length,
    layers: k.layers ? (() => { const [a, b] = [layersOf(m), k.layers!]; const items = (x: { id: string }[] = [], y: { id: string }[] = []) => [...new Set([...x, ...y].map((z) => z.id))].filter((id) => !same(x.find((z) => z.id === id), y.find((z) => z.id === id))).length; const f = (x?: Floor) => (x ? { ...x, round: undefined } : undefined); return items(a.areas, b.areas) + items(a.things, b.things) + (same(f(a.floor), f(b.floor)) ? 0 : 1); })() : 0,
    seen: who((c) => { const [a, b] = [m.seen[c.id], k.seen?.[c.id]]; return a !== b && !(blank(a) && blank(b)); }),
    fog: k.brush ? [...new Set([...Object.keys(m.brush), ...Object.keys(k.brush)])].filter((x) => m.brush[x] !== k.brush![x] && !(blank(m.brush[x]) && blank(k.brush![x]))).length : 0,
    groups: k.teams ? who((c) => teamOf(m, c) !== teamOf({ ...m, teams: k.teams! }, c)) : 0,
    build: edges.filter((x) => !isDoor(x) && m.walls[x] !== k.walls[x]).length + (k.ground && k.ground !== m.ground ? 1 : 0) + (k.lamps && !same(k.lamps, m.lamps) ? 1 : 0) + (k.light && k.light !== m.light ? 1 : 0),
  };
}
/** Nobody who has left keeps a place on it. */
export function tidy(m: BattleMap, combatants: Combatant[]): BattleMap {
  const here = new Set(combatants.map((c) => c.id));
  const only = <T>(r: Record<string, T>, id = (k: string) => k) => (Object.keys(r).every((k) => here.has(id(k))) ? r : Object.fromEntries(Object.entries(r).filter(([k]) => here.has(id(k)))));
  const brush = Object.keys(m.brush).every((k) => !k.startsWith('c:') || here.has(k.slice(2))) ? m.brush : Object.fromEntries(Object.entries(m.brush).filter(([k]) => !k.startsWith('c:') || here.has(k.slice(2))));
  const [tokens, teams, seen] = [only(m.tokens), only(m.teams), only(m.seen)];
  // what someone carries goes with them, and stays where they were last once they are gone
  let things = m.things;
  if (things?.some((t) => { const by = t.by !== undefined && tokens[t.by]; return t.by !== undefined && (!by || by.x !== t.x || by.y !== t.y); })) things = things.map((t) => { if (t.by === undefined) return t; const { by: _, ...rest } = t; const by = tokens[t.by]; return by ? { ...t, x: by.x, y: by.y } : rest; });
  return tokens === m.tokens && teams === m.teams && seen === m.seen && brush === m.brush && things === m.things ? m : { ...m, tokens, teams, seen, brush, ...(things ? { things } : {}) };
}
/** Who shares an area with someone and isn't on their side. */
export function rivalsIn(s: Scene, people: People, area: Area, id: string): string[] {
  const all = bodies(s, people).filter((b) => !b.down && s.combatants.some((c) => c.id === b.id && !c.out));
  const me = all.find((b) => b.id === id);
  return me ? all.filter((b) => b.id !== id && against(b, me) && squaresOf(b, b.size).some(([x, y]) => area.at.includes(at(s.map, x, y)))).map((b) => b.id) : [];
}
export const standsIn = (m: BattleMap, area: Area, c: Combatant) => { const t = m.tokens[c.id]; return !!t && squaresOf(t, sizeOf(c, t)).some(([x, y]) => inside(m, x, y) && area.at.includes(at(m, x, y))); };
/** Everyone with no floor left under them, unless they fly. */
export const unfloored = (m: BattleMap, combatants: Combatant[]) => (m.floor ? combatants.filter((c) => { const t = m.tokens[c.id]; return !!t && !t.height && squaresOf(t, sizeOf(c, t)).every(([x, y]) => floorAt(m, x, y) === 'o'); }) : []);
/** Whether someone can pick this up from where they stand. */
export const inHand = (g: Grid, b: { x: number; y: number; size: number; height?: number }, t: { x: number; y: number }) => feetBetween(b, { ...t, size: 1 }) <= 5 && squaresOf(b, b.size).some(([x, y]) => (x === t.x && y === t.y) || canSee(g, x, y, t.x, t.y));
/** A round begins: what gave warning falls. */
export function newRound(m: BattleMap, round: number, d: (sides: number) => number): { map: BattleMap; fell: number; warned: number } | undefined {
  if (!m.floor?.auto || (m.floor.round ?? 0) >= round) return undefined;
  const r = crumble(m, m.floor, round, d, round > 1);
  return { map: { ...m, floor: r.floor }, fell: r.fell, warned: r.warned };
}
/** The nearest free places around a square, for putting down several at once. */
export function spread(s: Scene, people: People, ids: string[], x: number, y: number): Record<string, [number, number]> {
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
    const spot = places.find(([i, j]) => i + size <= m.cols && j + size <= m.rows && squaresOf({ x: i, y: j }, size).every(([a, b]) => m.ground[at(m, a, b)] !== '#' && floorAt(m, a, b) !== 'o') && !taken.some((t) => touch({ x: i, y: j, size }, t)) && (ids.length === 1 || canSee(m, x, y, i, j)))
      ?? places.find(([i, j]) => i + size <= m.cols && j + size <= m.rows);
    if (!spot) continue;
    out[id] = spot;
    taken.push({ id, x: spot[0], y: spot[1], size, foe: false });
  }
  return out;
}
const some = (n: number, l: number[] | 'all') => (l === 'all' ? Array.from({ length: n }, (_, i) => i) : l.filter((i) => i >= 0 && i < n));
function dab(s: string, squares: number[], to: string) { const l = [...s]; for (const i of squares) l[i] = to; return l.join(''); }

/** Applies one change. Throws NoMove when the rules say no. */
export function actMap(e: Encounter, op: MapOp, people: People, now?: number, d: (sides: number) => number = () => 1): MapResult {
  if (op.m === 'new') return { map: newMap(op.cols, op.rows) };
  if (op.m === 'load') { const { home, start, open, off, seen, tokens, teams, brush, ...rest } = op.map.start ? restore(op.map, op.map.start, ['doors', 'fog', 'layers'], []) : op.map; return { map: { ...rest, ...(rest.things ? { things: rest.things.map(({ by, ...t }) => t) } : {}), moves: 'turns', tokens: {}, teams: {}, seen: {}, brush: Object.fromEntries(Object.entries(brush).filter(([k]) => !k.startsWith('c:'))) } }; }
  if (!e.map) throw new NoMove('This encounter has no map yet.');
  const m = e.map;
  const n = m.cols * m.rows;
  const free = movesNow(e, m) !== 'turns';
  const s: Scene = { combatants: e.combatants, map: m, ffa: e.ffa };
  const put = (id: string, f: (t: Token) => Token) => ({ ...m, tokens: { ...m.tokens, [id]: f(m.tokens[id]) } });
  const walker = (id: string) => {
    const c = e.combatants.find((x) => x.id === id);
    const t = m.tokens[id];
    if (!c || !t) throw new NoMove('You aren’t on the map yet. The DM puts you there.');
    const p = c.character ? people[c.character] : undefined;
    if (fallen(c, p)) throw new NoMove('You’re down.');
    return { c, t, p, speed: speedOf(c, p), size: sizeOf(c, t), prone: hasTag(c, p, 'Prone') };
  };
  /** A step that showed something new can't be taken back. */
  const settle = (next: BattleMap, id: string): BattleMap => {
    const c = e.combatants.find((x) => x.id === id)!;
    const now: Scene = { ...s, map: next };
    const [a, b] = [sights(s, people), sights(now, people)];
    const was = a.of(id); const is = b.of(id);
    const news = is.level.some((v, i) => v >= 2 && was.level[i] === 0) || e.combatants.some((x) => x.id !== id && b.sees([id], x) && !a.sees([id], x));
    return news && c ? { ...next, tokens: { ...next.tokens, [id]: { ...next.tokens[id], path: undefined } } } : next;
  };
  switch (op.m) {
    case 'drop': return {};
    case 'keep': return { map: { ...m, start: op.clear ? undefined : keep(remember(s, people), now) } };
    case 'return': { const k = op.to === 'start' ? m.start : m.home; if (!k) throw new NoMove('There is nothing saved to go back to.'); return { map: tidy(restore(m, k, op.what, e.combatants), e.combatants) }; }
    case 'size': {
      const move = (str: string, blank: string) => Array.from({ length: op.cols * op.rows }, (_, i) => { const x = i % op.cols; const y = Math.floor(i / op.cols); return x < m.cols && y < m.rows ? str[at(m, x, y)] : blank; }).join('');
      const grid = { cols: op.cols, rows: op.rows };
      const repack = (v: string) => { const bits = unpack(v, n); return pack(Uint8Array.from({ length: op.cols * op.rows }, (_, i) => { const x = i % op.cols; const y = Math.floor(i / op.cols); return x < m.cols && y < m.rows ? bits[at(m, x, y)] : 0; })); };
      const within = (r: Record<string, WallKind>) => Object.fromEntries(Object.entries(r).filter(([k]) => onEdge(grid, k)));
      const fit = (r: Record<string, Token>) => Object.fromEntries(Object.entries(r).filter(([, t]) => inside(grid, t.x, t.y)));
      const all = (r: Record<string, string>, f: (v: string) => string) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)]));
      const refit = (k: Kept): Kept => ({ ...k, tokens: fit(k.tokens), walls: within(k.walls), ...(k.ground ? { ground: move(k.ground, '.') } : {}), ...(k.lamps ? { lamps: k.lamps.filter((l) => inside(grid, l.x, l.y)) } : {}), ...(k.brush ? { brush: all(k.brush, (v) => move(v, '.')) } : {}), ...(k.seen ? { seen: all(k.seen, repack) } : {}), ...(k.layers ? { layers: refitLayers(m, grid, k.layers) } : {}) });
      // the picture is cut to the old squares, so it has to be laid again
      return { map: { ...m, ...grid, ...refitLayers(m, grid, m), ...(op.cols === m.cols && op.rows === m.rows ? {} : { image: undefined }), ground: move(m.ground, '.'), walls: within(m.walls), lamps: m.lamps.filter((l) => inside(grid, l.x, l.y)), tokens: fit(m.tokens), brush: Object.fromEntries(Object.entries(m.brush).map(([k, v]) => [k, move(v, '.')])), seen: Object.fromEntries(Object.entries(m.seen).map(([k, v]) => [k, repack(v)])), ...(m.home ? { home: refit(m.home) } : {}), ...(m.start ? { start: refit(m.start) } : {}) } };
    }
    case 'set': { const { image, ceiling, ...rest } = op.put; const low = ceiling === undefined ? {} : { ceiling: ceiling ?? undefined, tokens: ceiling === null ? m.tokens : Object.fromEntries(Object.entries(m.tokens).map(([k, t]) => [k, t.height && t.height > ceiling ? { ...t, height: ceiling || undefined } : t])) }; return { map: { ...m, ...rest, ...low, ...(image !== undefined ? { image: image ?? undefined } : {}), off: ('off' in rest ? rest.off : m.off) || undefined, open: ('open' in rest ? rest.open : m.open) || undefined } }; }
    case 'walls': { const walls = { ...m.walls }; for (const [k, v] of Object.entries(op.set)) { if (!onEdge(m, k)) continue; if (v) walls[k] = v; else delete walls[k]; } return { map: { ...m, walls } }; }
    case 'ground': return { map: { ...m, ground: dab(m.ground, some(n, op.at), op.to) } };
    case 'lamps': return { map: { ...m, lamps: op.lamps.filter((l) => inside(m, l.x, l.y)) } };
    case 'place': {
      const tokens = { ...m.tokens };
      for (const [id, [x, y]] of Object.entries(op.at)) {
        const c = e.combatants.find((z) => z.id === id);
        if (!c || !inside(m, x, y)) continue;
        const was = tokens[id];
        const size = sizeOf(c, was);
        const [nx, ny] = [Math.max(0, Math.min(x, m.cols - size)), Math.max(0, Math.min(y, m.rows - size))];
        // being moved by the DM costs a character nothing; for monsters it counts the feet
        const feet = was && !c.character && e.running ? (was.moved ?? 0) + 5 * Math.max(Math.abs(nx - was.x), Math.abs(ny - was.y)) : was?.moved;
        tokens[id] = { ...was, x: nx, y: ny, ...(feet ? { moved: feet } : {}), path: undefined };
      }
      return { map: { ...m, tokens } };
    }
    case 'lift': { const tokens = { ...m.tokens }; for (const id of op.ids) delete tokens[id]; return { map: { ...m, tokens } }; }
    case 'token': { const tokens = { ...m.tokens }; for (const id of op.ids) { const t = tokens[id]; if (!t) continue; const size = op.put.size === undefined ? t.size : op.put.size ?? undefined; const wide = size ?? sizeOf(e.combatants.find((c) => c.id === id) ?? {}, undefined); tokens[id] = { ...t, size, height: op.put.height === undefined ? t.height : Math.min(m.ceiling ?? 1000, op.put.height) || undefined, lamp: op.put.lamp === undefined ? t.lamp : op.put.lamp ?? undefined, x: Math.max(0, Math.min(t.x, m.cols - wide)), y: Math.max(0, Math.min(t.y, m.rows - wide)) }; } return { map: { ...m, tokens } }; }
    case 'feet': { const tokens = { ...m.tokens }; for (const id of op.ids) if (tokens[id]) tokens[id] = op.extra ? { ...tokens[id], extra: Math.max(-1000, Math.min(1000, (tokens[id].extra ?? 0) + op.extra)) } : { ...fresh(tokens[id]) }; return { map: { ...m, tokens } }; }
    case 'team': {
      const names = op.ids.flatMap((id) => { const c = e.combatants.find((x) => x.id === id); return c ? [(c.character && people[c.character]?.name) || c.alias || c.name] : []; });
      return { map: { ...m, teams: { ...m.teams, ...Object.fromEntries(op.ids.map((id) => [id, op.to])) } }, said: names.length ? `${names.join(', ')}: ${op.to ? `sharing sight with ${teamName(op.to)}` : 'on their own'}.` : undefined };
    }
    case 'brush': {
      const next = dab(m.brush[op.who] ?? '.'.repeat(n), some(n, op.at), op.to);
      const brush = { ...m.brush, [op.who]: next };
      if (/^\.*$/.test(next)) delete brush[op.who];
      return { map: { ...m, brush } };
    }
    case 'forget': {
      const who = e.combatants.filter((c) => op.who === 'all' || op.who === `c:${c.id}` || (op.who.startsWith('t:') && op.who.slice(2) === teamOf(m, c))).map((c) => c.id);
      const squares = some(n, op.at);
      return { map: { ...m, seen: Object.fromEntries(Object.entries(m.seen).map(([k, v]) => { if (!who.includes(k)) return [k, v]; const bits = unpack(v, n); for (const i of squares) bits[i] = 0; return [k, pack(bits)]; })) } };
    }
    case 'step': {
      const { c, t, p, speed, size, prone } = walker(op.id);
      if (t.x !== op.from[0] || t.y !== op.from[1]) throw new NoMove('You were moved. Try again from here.');
      if (!DIRS.some(([dx, dy]) => dx === op.dx && dy === op.dy)) throw new NoMove('That isn’t a direction.');
      const body: Walker = { id: op.id, x: t.x, y: t.y, size, foe: c.side === 'foe', height: t.height, camp: campOf(s, c), crawling: prone, diag: t.diag };
      const r = stepTo(m, body, op.dx, op.dy, bodies(s, people), { edition: e.edition, diagonals: m.diagonals });
      if (!r.ok) {
        const see = sights(s, people);
        const met = (b: Body) => { const x = e.combatants.find((z) => z.id === b.id)!; return see.sees([op.id], x); };
        throw new NoMove(r.why === 'An enemy is in the way.' && stepTo(m, body, op.dx, op.dy, bodies(s, people).filter(met), { edition: e.edition, diagonals: m.diagonals }).ok ? 'Something you can’t see is in the way.' : r.why!);
      }
      if (!free && r.cost > feetLeft(t, speed)) throw new NoMove(speed ? `That takes ${r.cost} feet and you have ${feetLeft(t, speed)} left.` : `${p?.name ?? 'You'} can’t move right now.`);
      if (!speed) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      // feet are only counted in a fight
      const next = put(op.id, () => ({ ...t, x: t.x + op.dx, y: t.y + op.dy, ...(e.running ? { moved: Math.min(9999, (t.moved ?? 0) + r.cost), diag: Math.min(9999, (t.diag ?? 0) + (op.dx && op.dy ? 1 : 0)) } : {}), path: [...(t.path ?? []), { x: t.x, y: t.y, moved: t.moved ?? 0, diag: t.diag ?? 0 }].slice(-60) }));
      return { map: settle(next, op.id) };
    }
    case 'back': {
      const { c, t } = walker(op.id);
      const last = t.path?.at(-1);
      if (!last) throw new NoMove('That can’t be taken back: it showed you something new.');
      return { map: put(op.id, () => ({ ...t, x: last.x, y: last.y, moved: last.moved || undefined, diag: last.diag || undefined, dash: last.dash ? (t.dash ?? 1) - 1 || undefined : t.dash, path: t.path!.slice(0, -1) })), ...(last.dash && c.character ? { sheet: { id: c.character, unspend: last.dash } } : {}) };
    }
    case 'dash': {
      const { c, t, p, speed } = walker(op.id);
      if (!e.running) throw new NoMove('Dashing only matters in a fight.');
      if (!speed) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      if ((t.dash ?? 0) >= 3) throw new NoMove('That’s as far as anyone can dash.');
      const with_ = t.dash ? 'bonus' as const : 'action' as const;
      return { map: put(op.id, () => ({ ...t, dash: (t.dash ?? 0) + 1, path: [...(t.path ?? []), { x: t.x, y: t.y, moved: t.moved ?? 0, diag: t.diag ?? 0, dash: with_ }] })), ...(c.character ? { sheet: { id: c.character, spend: with_ } } : {}) };
    }
    case 'stand': {
      const { c, t, speed, prone } = walker(op.id);
      const cost = Math.floor(speed / 10) * 5;
      if (!prone) throw new NoMove('You’re already standing.');
      if (!speed || (!free && cost > feetLeft(t, speed))) throw new NoMove(`Standing up takes ${cost} feet and you have ${feetLeft(t, speed)} left.`);
      return { map: put(op.id, () => ({ ...t, ...(e.running ? { moved: (t.moved ?? 0) + cost } : {}), path: undefined })), ...(c.character ? { sheet: { id: c.character, stand: true } } : {}) };
    }
    case 'door': {
      const kind = m.walls[op.edge];
      if (!kind || !['door', 'open', 'locked', 'secret'].includes(kind)) throw new NoMove('There is no door there.');
      const next = { ...m, walls: { ...m.walls, [op.edge]: op.to } };
      if (!op.id) return { map: next };
      const { t, size } = walker(op.id);
      // a secret door out of reach gets the same answer as a plain wall, so nobody can find one from afar
      if (!beside({ x: t.x, y: t.y, size }, op.edge)) throw new NoMove(kind === 'secret' ? 'There is no door there.' : 'You can’t reach that door.');
      if (kind === 'locked') throw new NoMove('It’s locked.');
      return { map: settle(next, op.id) };
    }
    case 'area': { const area = { ...op.put, at: [...new Set(some(n, op.put.at))].sort((a, b) => a - b) }; const l = m.areas ?? []; return { map: { ...m, areas: l.some((a) => a.id === area.id) ? l.map((a) => (a.id === area.id ? area : a)) : [...l, area] } }; }
    case 'area-off': return { map: { ...m, areas: m.areas?.filter((a) => a.id !== op.id) } };
    case 'area-move': return { map: { ...m, areas: m.areas?.map((a) => (a.id === op.id ? shiftArea(m, a, op.dx, op.dy) : a)) } };
    case 'area-turn': return { map: { ...m, areas: m.areas?.map((a) => (a.id === op.id ? turnArea(m, a, op.about) : a)) } };
    case 'floor': { if (!op.put) return { map: { ...m, floor: undefined } }; const had = m.floor && (op.put.size ?? m.floor.size) === m.floor.size ? m.floor : { ...newFloor(m, op.put.size ?? 2), ...(m.floor ? { auto: m.floor.auto, random: m.floor.random, ring: m.floor.ring } : {}) }; return { map: { ...m, floor: { ...had, ...op.put } } }; }
    case 'tiles': { const f = m.floor; if (!f) throw new NoMove('This map has no falling floor.'); return { map: { ...m, floor: { ...f, state: dab(f.state, [...new Set(some(n, op.at).map((i) => tileAt(m, f.size, i % m.cols, Math.floor(i / m.cols))))], op.to) } } }; }
    case 'fall': { if (!m.floor) throw new NoMove('This map has no falling floor.'); const r = crumble(m, m.floor, Math.max(1, e.round), d); return { map: { ...m, floor: r.floor }, said: `${r.fell} tile${r.fell === 1 ? '' : 's'} fell.` }; }
    case 'thing': { if (!inside(m, op.put.x, op.put.y)) throw new NoMove('That’s off the map.'); const l = m.things ?? []; return { map: { ...m, things: l.some((t) => t.id === op.put.id) ? l.map((t) => (t.id === op.put.id ? op.put : t)) : [...l, op.put] } }; }
    case 'thing-off': return { map: { ...m, things: m.things?.filter((t) => t.id !== op.id) } };
    case 'give': { const to = op.to ? m.tokens[op.to] : undefined; if (op.to && !to) throw new NoMove('They aren’t on the map.'); return { map: { ...m, things: m.things?.map((t) => { if (t.id !== op.thing) return t; const { by, ...rest } = t; return to ? { ...rest, x: to.x, y: to.y, by: op.to } : { ...rest, ...whereIs(m, t) }; }) } }; }
    case 'take': {
      const { t, size, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing);
      if (!it || it.hidden) throw new NoMove('That isn’t there any more.');
      if (it.by) throw new NoMove(it.by === op.id ? 'You already have it.' : 'Someone else has it.');
      if (it.fixed) throw new NoMove('That can’t be picked up.');
      if (!inHand(m, { x: t.x, y: t.y, size, height: t.height }, it)) throw new NoMove('That’s out of reach.');
      return { map: { ...m, things: m.things!.map((x) => (x === it ? { ...x, by: op.id, x: t.x, y: t.y } : x)) }, said: `${p?.name ?? c.name} picked up ${it.name}.` };
    }
    case 'leave': {
      const { t, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing && x.by === op.id);
      if (!it) throw new NoMove('You don’t have that.');
      return { map: { ...m, things: m.things!.map((x) => { if (x !== it) return x; const { by, ...rest } = x; return { ...rest, x: t.x, y: t.y }; }) }, said: `${p?.name ?? c.name} put down ${it.name}.` };
    }
  }
}

// ---------------------------------------------------------------- what a player is sent

export interface SeenToken { id: string; x: number; y: number; size: number; name: string; foe: boolean; mine?: boolean; mate?: boolean; height?: number; /** only in a free-for-all: who blocks whose way */ camp?: string; active?: boolean; down?: boolean; health?: string; hp?: string; ac?: number; tags: string[]; color?: string; /** a fingerprint to ask for the picture by */ pic?: string; lamp?: boolean; /** counters everyone may see, as words */ counts?: string[] }
export interface SeenArea { id: string; name: string; color: string; at: number[]; smoke?: boolean }
export interface SeenThing { id: string; name: string; color: string; x: number; y: number; by?: string; worth?: number; fixed?: boolean }
export interface Mine { id: string; name: string; speed: number; left: number; total: number; moved: number; dash: number; diag: number; prone: boolean; back: boolean; turn: boolean; /** why they can't move now */ why?: string }
export interface MapView {
  cols: number; rows: number; edition: Edition; moves: Moves; /** no fight is on: feet and turns don't count */ exploring?: boolean; diagonals: BattleMap['diagonals'];
  /** the picture, sent square by square as squares are seen */
  image?: string;
  /** one digit per square: 0 unknown, 1 remembered, 2 dim, 3 clear */
  squares: string;
  /** a space where nothing is known */
  ground: string;
  /** "far" is a door out of sight, open or not */
  walls: [string, WallKind | 'far'][];
  lamps: [number, number][];
  tokens: SeenToken[];
  mine: Mine[];
  areas?: SeenArea[];
  /** one letter per square, a space where nothing is known */
  floor?: string;
  things?: SeenThing[];
}
/** Built from nothing, square by square: only what this sight takes in is in it. */
export function viewMap(e: Encounter & { map: BattleMap }, people: People, sight: Sight, sees: (c: Combatant) => boolean, look: (c: Combatant) => Omit<SeenToken, 'x' | 'y' | 'size'> | undefined, mine: string[]): MapView {
  const m = e.map;
  const moves = movesNow(e, m);
  const { level } = sight;
  // nobody is told who else has teamed up: others are all just rivals
  const camps = e.ffa ? new Set(e.combatants.filter((c) => mine.includes(c.id)).map((c) => campOf(e, c))) : undefined;
  const side_ = (c: Combatant) => { if (!camps) return {}; const k = campOf(e, c)!; return camps.has(k) ? { camp: k, foe: false } : { camp: `c:${c.id}`, ...(camps.size ? { foe: true } : {}) }; };
  const knows = (x: number, y: number, v: number) => inside(m, x, y) && level[at(m, x, y)] >= v;
  const walls: MapView['walls'] = [];
  for (const [k, kind] of Object.entries(m.walls)) {
    const next = besides(k);
    if (!next.some(([x, y]) => knows(x, y, 1))) continue;
    const now = next.some(([x, y]) => knows(x, y, 2));
    walls.push([k, kind === 'secret' ? 'wall' : kind === 'wall' || kind === 'window' ? kind : !now ? 'far' : kind === 'locked' ? 'door' : kind]);
  }
  const visible = new Set(e.combatants.filter((c) => m.tokens[c.id] && (mine.includes(c.id) || sees(c))).map((c) => c.id));
  const areas = (m.areas ?? []).filter((a) => !a.hidden).flatMap((a): SeenArea[] => { const l = a.at.filter((i) => level[i]); return l.length ? [{ id: a.id, name: a.name, color: a.color, at: l, ...(a.smoke ? { smoke: true } : {}) }] : []; });
  const things = (m.things ?? []).flatMap((t): SeenThing[] => (t.hidden || !(t.by ? visible.has(t.by) : knows(t.x, t.y, 2)) ? [] : [{ id: t.id, name: t.name, color: t.color, ...whereIs(m, t), ...(t.by ? { by: t.by } : {}), ...(t.worth ? { worth: t.worth } : {}), ...(t.fixed ? { fixed: true } : {}) }]));
  return {
    ...(areas.length ? { areas } : {}), ...(things.length ? { things } : {}), ...(m.floor ? { floor: Array.from(level, (v, i) => (v ? floorAt(m, i % m.cols, Math.floor(i / m.cols)) : ' ')).join('') } : {}),
    cols: m.cols, rows: m.rows, edition: e.edition, moves, ...(e.running ? {} : { exploring: true }), diagonals: m.diagonals, ...(m.image ? { image: m.image.id } : {}),
    squares: level.reduce((t, v) => t + v, ''), ground: [...m.ground].map((g, i) => (level[i] ? g : ' ')).join(''), walls,
    lamps: m.lamps.filter((l) => knows(l.x, l.y, 2)).map((l) => [l.x, l.y]),
    tokens: e.combatants.flatMap((c): SeenToken[] => {
      const t = m.tokens[c.id];
      if (!t || !(mine.includes(c.id) || sees(c))) return [];
      const l = look(c);
      return l ? [{ ...l, ...side_(c), x: t.x, y: t.y, size: sizeOf(c, t), ...(t.height ? { height: t.height } : {}), ...(t.lamp ? { lamp: true } : {}) }] : [];
    }),
    mine: mine.flatMap((id): Mine[] => {
      const c = e.combatants.find((x) => x.id === id);
      const t = m.tokens[id];
      if (!c || !t) return [];
      const p = c.character ? people[c.character] : undefined;
      const speed = speedOf(c, p);
      const turn = e.active === id;
      const why = moves === 'locked' ? 'The DM has paused movement.' : fallen(c, p) ? 'You’re down.' : moves === 'turns' && c.out ? 'You’re not in this fight.' : moves === 'turns' && !turn ? 'It isn’t your turn.' : !speed ? 'You can’t move right now.' : undefined;
      return [{ id, name: p?.name ?? c.name, speed, left: feetLeft(t, speed), total: allowance(t, speed), moved: t.moved ?? 0, dash: t.dash ?? 0, diag: t.diag ?? 0, prone: hasTag(c, p, 'Prone'), back: !!t.path?.length, turn, ...(why ? { why } : {}) }];
    }),
  };
}
