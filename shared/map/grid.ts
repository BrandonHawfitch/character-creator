/** The battle map itself: a grid, what is on it, and small sums about squares. */
import type { Combatant, Encounter, Person } from '../fight/index.ts';
import { AWAY } from '../conditions.ts';
import type { Floor, Layers, Thing } from './layers.ts';
import { DIRS } from './moving.ts';
import type { Rooms } from './rooms.ts';

export const MAX_SIDE = 80;

/** "ajar" is a secret door that stands open: once closed, it is a secret again. */
export type WallKind = 'wall' | 'window' | 'secret' | 'ajar' | 'door' | 'open' | 'locked';

/** One letter per square. */
export const GROUND = { '.': 'Floor', g: 'Grass', d: 'Difficult', w: 'Water', x: 'Hazard', '#': 'Solid' } as const;

export type Ground = keyof typeof GROUND;

/** Squares are counted from the top left. An edge is "x,y,h" (the top of square x,y) or "x,y,v" (its left side). */
export interface Grid {
  cols: number;
  rows: number;
  ground: string;
  walls: Record<string, WallKind>;
  floor?: Floor;
  /** named parts of the map; some are hard to walk through */ areas?: { at: number[]; slow?: boolean }[];
  /** where the floor is gone, for a device that isn't told about the tiles: one letter per square */ fell?: string;
}

export interface Lamp {
  id: string;
  x: number;
  y: number;
  bright: number;
  dim: number;
}

/** Where someone was, so a slip can be taken back while it has shown them nothing new. */
interface Was {
  x: number;
  y: number;
  height?: number;
  moved: number;
  diag: number;
  dash?: 'action' | 'bonus';
}

export interface Token {
  x: number;
  y: number;
  /** squares across, when it isn't what the stat block says */
  size?: number;
  /** feet above the ground */
  height?: number;
  /** a light they carry: feet of bright, then dim */
  lamp?: [number, number];
  /** feet used this turn, what a Dash or the DM added, and diagonals counted so far */
  moved?: number;
  dash?: number;
  extra?: number;
  diag?: number;
  path?: Was[];
  /** hiding, with this Stealth total: compared with passive Perception */
  stealth?: number;
  /** has rolled to hide this turn */ hid?: boolean;
  /** has tried to snatch something this turn */ tried?: boolean;
}

/** Where an invisible creature was noticed, and by whom. It stays until that creature's next turn is over. */
export interface Heard {
  who: string;
  x: number;
  y: number;
  size: number;
  by: string[];
}

export type Moves = 'turns' | 'free' | 'locked';

/** What people in one group share: all they see, only where they are, or nothing. */
export type Share = 'sight' | 'place' | 'none';

export interface Picture {
  id: string;
  source: string;
  across: number;
  dx: number;
  dy: number;
}

export interface BattleMap extends Omit<Grid, 'areas'>, Layers {
  /** rooms that slide and turn */ rooms?: Rooms;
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
  heard?: Heard[];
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
  /** players can only walk, swim, jump and fly as their sheet says: no teleporting or passing through things by themselves */
  strict?: boolean;
  /** its starting point. Only the DM saves it */
  start?: Kept;
  /** how it stood when combat last started. Kept by itself, only used when asked for */
  home?: Kept;
}

/** A map at some moment. Those from before starting points have only the first two. */
export interface Kept extends Partial<Pick<BattleMap, 'ground' | 'lamps' | 'light' | 'teams' | 'brush' | 'seen'>> {
  at?: number;
  tokens: Record<string, Token>;
  walls: Record<string, WallKind>;
  /** areas, floor and things */ layers?: Layers;
  /** null when it had none */ rooms?: Rooms | null;
}

/** What can be put back separately. */
export const PARTS = ['places', 'doors', 'layers', 'seen', 'fog', 'groups', 'build'] as const;

export type Part = (typeof PARTS)[number];

/** Whether players can see the map now: in a fight unless hidden, otherwise only once the DM has opened it. */
export const mapShown = <E extends Pick<Encounter, 'running' | 'map'>>(e: E): e is E & { map: BattleMap } =>
  !!e.map && (e.running ? !e.map.off : !!e.map.open);

/** Who may move now. Turns only count in a fight. */
export const movesNow = (e: Pick<Encounter, 'running'>, m: BattleMap): Moves =>
  e.running ? m.moves : (m.roam ?? 'free');

export const TEAMS = [
  { id: 'party', name: 'Party' },
  { id: 'two', name: 'Group 2' },
  { id: 'three', name: 'Group 3' },
  { id: 'four', name: 'Group 4' },
];

export const teamName = (t: string) => TEAMS.find((x) => x.id === t)?.name ?? 'On their own';

export const newMap = (cols: number, rows: number): BattleMap => ({
  cols,
  rows,
  ground: '.'.repeat(cols * rows),
  walls: {},
  light: 'bright',
  lamps: [],
  tokens: {},
  teams: {},
  brush: {},
  seen: {},
  moves: 'turns',
  diagonals: 'simple',
  memory: true,
  order: true,
});

// ---------------------------------------------------------------- squares

export const at = (g: { cols: number }, x: number, y: number) => y * g.cols + x;

export const inside = (g: { cols: number; rows: number }, x: number, y: number) =>
  x >= 0 && y >= 0 && x < g.cols && y < g.rows;

const HEX = '0123456789abcdef';

export function pack(bits: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bits.length; i += 4)
    s += HEX[(bits[i] ? 1 : 0) | (bits[i + 1] ? 2 : 0) | (bits[i + 2] ? 4 : 0) | (bits[i + 3] ? 8 : 0)];
  return s;
}

export function unpack(s: string | undefined, n: number): Uint8Array {
  const out = new Uint8Array(n);
  if (s) for (let i = 0; i < n; i++) out[i] = (parseInt(s[i >> 2] ?? '0', 16) >> (i & 3)) & 1;
  return out;
}

export const SIZES: Record<string, number> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };

/** Squares across. */
export const sizeOf = (c: Pick<Combatant, 'block'>, t?: Token) =>
  t?.size ?? SIZES[(c.block?.size ?? '').toLowerCase().split(/\s/)[0]] ?? 1;

export function squaresOf(t: { x: number; y: number }, size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) out.push([t.x + i, t.y + j]);
  return out;
}

/** Feet between two tokens, counting diagonals like any other square. */
export function feetBetween(
  a: { x: number; y: number; size: number; height?: number },
  b: { x: number; y: number; size: number; height?: number },
) {
  const gap = (p: number, s: number, q: number, r: number) => Math.max(0, q - (p + s - 1), p - (q + r - 1));
  return Math.max(
    5 * gap(a.x, a.size, b.x, b.size),
    5 * gap(a.y, a.size, b.y, b.size),
    Math.abs((a.height ?? 0) - (b.height ?? 0)),
  );
}

// ---------------------------------------------------------------- who sees what

export const shareOf = (m: BattleMap): Share => m.share ?? 'sight';

export type People = Record<string, Person>;

export type Scene = Pick<Encounter, 'combatants' | 'ffa'> & { map: BattleMap };

export const hasTag = (c: Combatant, p: Person | undefined, t: string) =>
  !!p?.conditions.includes(t) ||
  c.tags.some((x) => x.over === undefined && x.text === t && !(p && !p.conditions.includes(t)));

/** What is on someone now, by name. */
export const tagsOn = (c: Combatant, p: Person | undefined) => [
  ...new Set([...(p?.conditions ?? []), ...c.tags.flatMap((x) => (hasTag(c, p, x.text) ? [x.text] : []))]),
];
/** Invisible, and nothing gives them away. */
export const unseen = (c: Combatant, p: Person | undefined) => hasTag(c, p, 'Invisible') && !hasTag(c, p, 'Outlined');
/** On another plane, or gone for the moment. */
export const isAway = (c: Combatant, p: Person | undefined) => AWAY.some((x) => hasTag(c, p, x));

export const teamOf = (m: BattleMap, c: Combatant) =>
  m.teams[c.id] ?? (c.character || (c.summon && !c.summon.loose) ? 'party' : '');

/** Where a thing is: on its square, or with whoever carries it. */
export const whereIs = (m: Pick<BattleMap, 'tokens'>, t: Thing) => {
  const by = t.by ? m.tokens[t.by] : undefined;
  return { x: by?.x ?? t.x, y: by?.y ?? t.y };
};

export const edge = (x: number, y: number, dx: number, dy: number) =>
  dx ? `${x + (dx > 0 ? 1 : 0)},${y},v` : `${x},${y + (dy > 0 ? 1 : 0)},h`;

/** The squares an edge lies between. */
export function besides(k: string): [number, number][] {
  const [a, b, d] = k.split(',');
  const x = Number(a);
  const y = Number(b);
  return d === 'v'
    ? [
        [x - 1, y],
        [x, y],
      ]
    : [
        [x, y - 1],
        [x, y],
      ];
}

export const onEdge = (g: { cols: number; rows: number }, k: string) => {
  const m = /^(\d{1,2}),(\d{1,2}),([hv])$/.exec(k);
  return (
    !!m &&
    (m[3] === 'v' ? Number(m[1]) <= g.cols && Number(m[2]) < g.rows : Number(m[1]) < g.cols && Number(m[2]) <= g.rows)
  );
};

/** Whether a grid line is on the edge of someone's space, so that they can touch it. */
export const beside = (w: { x: number; y: number; size: number }, k: string) =>
  squaresOf(w, w.size).some(([x, y]) => DIRS.some(([dx, dy]) => (!dx || !dy) && edge(x, y, dx, dy) === k)) &&
  !besides(k).every(([x, y]) => x >= w.x && x < w.x + w.size && y >= w.y && y < w.y + w.size);
