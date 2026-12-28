/** Rooms that move: a whole row or column slides, or one room turns, with everything and everyone in it. */
import { type BattleMap, pack, unpack, type WallKind } from './grid.ts';

export interface Rooms {
  /** squares to a side of a room */
  size: number;
  /** the doorways of each room, from the top left: any of n, e, s and w. Between two rooms, one side's is enough */
  doors: string[];
  /** rooms that never move */
  still?: number[];
  /** what stood on the lines between the rooms before there were any */
  before?: Record<string, WallKind>;
  /** where each room began, once any has moved; its number on the DM's map is this and one */
  from?: number[];
  /** quarter turns to the right each room has made, once any has turned */
  turns?: number[];
}
export const SIDES = ['n', 'e', 's', 'w'] as const;
export type Side = (typeof SIDES)[number];
export const roomGrid = (m: { cols: number; rows: number }, size: number) => ({ w: m.cols / size, h: m.rows / size });
export const fits = (m: { cols: number; rows: number }, size: number) =>
  size > 1 && m.cols % size === 0 && m.rows % size === 0 && m.cols >= 2 * size && m.rows >= 2 * size;
export const newRooms = (m: { cols: number; rows: number }, size: number): Rooms => {
  const { w, h } = roomGrid(m, size);
  return { size, doors: Array.from({ length: w * h }, () => 'nesw') };
};
/** The rooms of a row or column. */
export const lineOf = (g: { w: number; h: number }, line: 'row' | 'col', n: number) =>
  line === 'row'
    ? Array.from({ length: g.w }, (_, i) => n * g.w + i)
    : Array.from({ length: g.h }, (_, i) => i * g.w + n);
export const canSlide = (m: { cols: number; rows: number }, r: Rooms, line: 'row' | 'col', n: number) =>
  !lineOf(roomGrid(m, r.size), line, n).some((i) => r.still?.includes(i));

/** The walls between rooms, from their doorways. A doorway is one square wide, or two where that puts it in the middle. */
export function roomWalls(m: { cols: number; rows: number }, r: Rooms): Record<string, WallKind> {
  const { w, h } = roomGrid(m, r.size);
  const s = r.size;
  const open = (x: number, y: number, side: Side) => r.doors[y * w + x].includes(side);
  const gap = (i: number) => (s % 2 ? i === (s - 1) / 2 : i === s / 2 || i === s / 2 - 1);
  const out: Record<string, WallKind> = {};
  for (let y = 0; y <= h; y++)
    for (let x = 0; x <= w; x++)
      for (let i = 0; i < s; i++) {
        if (x < w && !(y > 0 && y < h && gap(i) && (open(x, y, 'n') || open(x, y - 1, 's'))))
          out[`${x * s + i},${y * s},h`] = 'wall';
        if (y < h && !(x > 0 && x < w && gap(i) && (open(x, y, 'w') || open(x - 1, y, 'e'))))
          out[`${x * s},${y * s + i},v`] = 'wall';
      }
  return out;
}
const between = (r: Rooms, k: string) => {
  const [x, y, d] = k.split(',');
  return (d === 'h' ? Number(y) : Number(x)) % r.size === 0;
};
const STEP: Record<Side, [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const across = (s: Side) => SIDES[(SIDES.indexOf(s) + 2) % 4];
/** The room on that side, unless it's the edge of the map. */
export function nextRoom(m: { cols: number; rows: number }, r: Rooms, room: number, side: Side): number | undefined {
  const { w, h } = roomGrid(m, r.size);
  const [x, y] = [(room % w) + STEP[side][0], Math.floor(room / w) + STEP[side][1]];
  return x < 0 || y < 0 || x >= w || y >= h ? undefined : y * w + x;
}
/** Whether one can walk through there, whichever of the two rooms the doorway belongs to. */
export function isWay(m: { cols: number; rows: number }, r: Rooms, room: number, side: Side): boolean {
  const next = nextRoom(m, r, room, side);
  return r.doors[room].includes(side) || (next !== undefined && r.doors[next].includes(across(side)));
}
/** The doorways once that one is opened or closed, on both sides of the wall. */
export function setWay(m: { cols: number; rows: number }, r: Rooms, room: number, side: Side, open: boolean): string[] {
  const next = nextRoom(m, r, room, side);
  const put = (d: string, s: Side) => SIDES.filter((x) => (x === s ? open : d.includes(x))).join('');
  return r.doors.map((d, i) => (i === room ? put(d, side) : i === next ? put(d, across(side)) : d));
}
export const roomNumber = (r: Rooms, room: number) => (r.from?.[room] ?? room) + 1;
export const hasMoved = (r: Rooms) => !!r.from || !!r.turns;

/** Cuts the map into rooms, or changes them. What the rooms' walls replace is kept, for when they go. */
export function cutRooms(m: BattleMap, put: Rooms): BattleMap {
  const { size, doors, still } = put;
  const old = m.rooms;
  if (old?.size === size) return withRooms(m, { ...old, doors, still });
  const bare = old ? withoutRooms(m, false) : m;
  const before = Object.fromEntries(Object.entries(bare.walls).filter(([k]) => between(put, k)));
  return withRooms(bare, { size, doors, still, before });
}
/** The rooms go. Their walls stay as ordinary ones, or what stood there before comes back. */
export function withoutRooms(m: BattleMap, keepWalls: boolean): BattleMap {
  const r = m.rooms;
  if (!r) return m;
  const walls = keepWalls
    ? m.walls
    : { ...Object.fromEntries(Object.entries(m.walls).filter(([k]) => !between(r, k))), ...r.before };
  return { ...m, walls, rooms: undefined };
}

/** The map with its rooms' outer walls made anew. */
export const withRooms = (m: BattleMap, r: Rooms): BattleMap => ({
  ...m,
  rooms: r,
  walls: {
    ...Object.fromEntries(Object.entries(m.walls).filter(([k]) => !between(r, k))),
    ...roomWalls(m, r),
  },
});

/** Moves rooms about: `to` says where each goes, and `turned` is turned a quarter to the right. */
function shift(m: BattleMap, r: Rooms, to: (room: number) => number, turned?: number): BattleMap {
  const s = r.size;
  const { w } = roomGrid(m, s);
  const spot = (x: number, y: number, size = 1): [number, number] => {
    const [rx, ry] = [Math.floor(x / s), Math.floor(y / s)];
    const from = ry * w + rx;
    const t = to(from);
    const [ix, iy] = [x - rx * s, y - ry * s];
    const [ax, ay] = from === turned ? [Math.max(0, s - size - iy), ix] : [ix, iy];
    return [(t % w) * s + ax, Math.floor(t / w) * s + ay];
  };
  const n = m.cols * m.rows;
  const go = Array.from({ length: n }, (_, i) => {
    const [x, y] = spot(i % m.cols, Math.floor(i / m.cols));
    return y * m.cols + x;
  });
  const letters = (v: string) => {
    const out = Array<string>(n);
    go.forEach((t, i) => (out[t] = v[i]));
    return out.join('');
  };
  const all = (rec: Record<string, string>, f: (v: string) => string) =>
    Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, f(v)]));
  const walls: Record<string, WallKind> = {};
  for (const [k, v] of Object.entries(m.walls)) {
    if (between(r, k)) continue;
    const [xs, ys, d] = k.split(',');
    const [x, y] = [Number(xs), Number(ys)];
    const [nx, ny] = spot(x, y);
    const isTurned = Math.floor(y / s) * w + Math.floor(x / s) === turned;
    // a quarter to the right, the top of a square is its right side, and its left side is its top
    if (!isTurned) walls[`${nx},${ny},${d}`] = v;
    else if (d === 'h') walls[`${nx + 1},${ny},v`] = v;
    else walls[`${nx},${ny},h`] = v;
  }
  const put = <T extends { x: number; y: number }>(t: T, size = 1): T => {
    const [x, y] = spot(t.x, t.y, size);
    return { ...t, x, y };
  };
  const doors = Array<string>(r.doors.length);
  r.doors.forEach((d, i) => {
    const now = i === turned ? [...d].map((c) => SIDES[(SIDES.indexOf(c as Side) + 1) % 4]).join('') : d;
    doors[to(i)] = SIDES.filter((c) => now.includes(c)).join('');
  });
  const from = Array<number>(doors.length);
  const turns = Array<number>(doors.length);
  for (let i = 0; i < doors.length; i++) {
    from[to(i)] = r.from?.[i] ?? i;
    turns[to(i)] = ((r.turns?.[i] ?? 0) + (i === turned ? 1 : 0)) % 4;
  }
  return withRooms(
    {
      ...m,
      walls,
      ground: letters(m.ground),
      brush: all(m.brush, letters),
      seen: all(m.seen, (v) => {
        const [had, now] = [unpack(v, n), new Uint8Array(n)];
        go.forEach((t, i) => (now[t] = had[i]));
        return pack(now);
      }),
      lamps: m.lamps.map((l) => put(l)),
      tokens: Object.fromEntries(
        Object.entries(m.tokens).map(([k, t]) => {
          const { path: _, ...rest } = t;
          return [k, put(rest, t.size)];
        }),
      ),
      ...(m.things ? { things: m.things.map((t) => put(t)) } : {}),
      ...(m.areas ? { areas: m.areas.map((a) => ({ ...a, at: a.at.map((i) => go[i]).sort((p, q) => p - q) })) } : {}),
    },
    {
      ...r,
      doors,
      from: from.some((f, i) => f !== i) ? from : undefined,
      turns: turns.some(Boolean) ? turns : undefined,
    },
  );
}
export function slide(m: BattleMap, r: Rooms, line: 'row' | 'col', n: number, by: 1 | -1): BattleMap {
  const l = lineOf(roomGrid(m, r.size), line, n);
  return shift(m, r, (i) => {
    const at = l.indexOf(i);
    return at < 0 ? i : l[(at + by + l.length) % l.length];
  });
}
export const turnRoom = (m: BattleMap, r: Rooms, room: number) => shift(m, r, (i) => i, room);
/** Every room back where it began, and turned as it was, with whoever is in it now. */
export function roomsHome(m: BattleMap): BattleMap {
  let now = m;
  for (const [i, n] of (m.rooms?.turns ?? []).entries())
    if (n) for (let k = n; k < 4; k++) now = turnRoom(now, now.rooms!, i);
  const from = now.rooms?.from;
  return from ? shift(now, now.rooms!, (i) => from[i]) : now;
}
