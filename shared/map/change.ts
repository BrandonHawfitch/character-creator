/** Every change to a map is one of these actions. */
import type { Loot } from '../supplies.ts';
import type { Combatant, Encounter, Person } from '../fight/index.ts';
import { SKILLS } from '../types.ts';
import { coverOf, type Shape } from './aim.ts';
import {
  type Area,
  crumble,
  type Floor,
  newFloor,
  refitLayers,
  shiftArea,
  type Thing,
  type Tile,
  tileAt,
  turnArea,
} from './layers.ts';
import {
  at,
  type BattleMap,
  beside,
  feetBetween,
  type Ground,
  hasTag,
  inside,
  type Kept,
  type Lamp,
  movesNow,
  newMap,
  onEdge,
  pack,
  type Part,
  type People,
  type Picture,
  type Scene,
  sizeOf,
  squaresOf,
  teamName,
  teamOf,
  type Token,
  unpack,
  type WallKind,
  whereIs,
} from './grid.ts';
import { fresh, keep, restore, tidy } from './kept.ts';
import {
  blinkTo,
  bodies,
  type Body,
  DIRS,
  fallen,
  feetLeft,
  flightOf,
  inHand,
  jumpOf,
  leapTo,
  speedOf,
  stepTo,
  type Walker,
  walkerOf,
} from './moving.ts';
import { canSlide, cutRooms, fits, roomGrid, type Rooms, roomsHome, slide, turnRoom, withoutRooms } from './rooms.ts';
import { canSee, remember, sights, sneak } from './sight.ts';

// ---------------------------------------------------------------- changing the map

export type MapOp =
  | { m: 'new'; cols: number; rows: number }
  | { m: 'size'; cols: number; rows: number }
  | { m: 'drop' }
  | { /** the place from another map, without anyone on it */ m: 'load'; map: BattleMap }
  | {
      m: 'set';
      put: Partial<
        Pick<
          BattleMap,
          'light' | 'moves' | 'diagonals' | 'memory' | 'order' | 'off' | 'share' | 'open' | 'roam' | 'strict'
        >
      > & { image?: Picture | null; ceiling?: number | null };
    }
  | { m: 'walls'; set: Record<string, WallKind | ''> }
  | { m: 'ground'; at: number[]; to: Ground }
  | { m: 'lamps'; lamps: Lamp[] }
  | { m: 'place'; at: Record<string, [number, number]> }
  | { m: 'lift'; ids: string[] }
  | {
      m: 'token';
      ids: string[];
      put: { size?: number | null; height?: number; lamp?: [number, number] | null; stealth?: number | null };
    }
  | { m: 'feet'; ids: string[]; extra?: number }
  | { /** saves the starting point */ m: 'keep'; clear?: boolean }
  | { m: 'return'; to: 'start' | 'fight'; what: Part[] }
  | { m: 'team'; ids: string[]; to: string }
  | { m: 'brush'; who: string; at: number[] | 'all'; to: '+' | '-' | '.' }
  | { m: 'forget'; who: string; at: number[] | 'all' }
  | {
      m: 'step';
      id: string;
      dx: number;
      dy: number;
      from: [number, number];
      /** walls and creatures don't stop them */ through?: boolean;
    }
  | {
      /** puts a spell's area on the map, for everyone who can see it */ m: 'lay';
      id: string;
      name: string;
      shape: Shape;
      to: [number, number];
      slow?: boolean;
      smoke?: boolean;
    }
  | { m: 'unlay'; id: string; area: string }
  | { /** flies up or down */ m: 'rise'; id: string; by: number }
  | {
      /** jumps there; far: farther than they normally can */ m: 'leap';
      id: string;
      to: [number, number];
      far?: boolean;
    }
  | { /** teleports there, at most this far */ m: 'blink'; id: string; to: [number, number]; feet?: number }
  | { m: 'back'; id: string }
  | { m: 'dash'; id: string }
  | { m: 'stand'; id: string }
  | { /** rolls Stealth, unless they say what their own d20 shows */ m: 'hide'; id: string; die?: number }
  | { m: 'reveal'; id: string }
  | { /** becomes invisible, or visible again */ m: 'vanish'; id: string; on: boolean }
  | { m: 'door'; edge: string; to: 'open' | 'door' | 'locked'; id?: string }
  | { /** adds one, or changes the one with this id */ m: 'area'; put: Area }
  | { m: 'area-off'; id: string }
  | { m: 'area-move'; id: string; dx: number; dy: number }
  | { m: 'area-turn'; id: string; about: 'self' | 'map' }
  | { m: 'floor'; put: Partial<Pick<Floor, 'size' | 'auto' | 'random' | 'ring'>> | null }
  | { /** by square */ m: 'tiles'; at: number[]; to: Tile }
  | { /** the red tiles fall and the next ones turn red, or only one of the two */ m: 'fall'; only?: 'drop' | 'warn' }
  | { m: 'rooms'; put: Rooms }
  /** `keep` leaves the rooms' walls standing, and `home` first moves every room back to where it began */
  | { m: 'rooms-off'; keep?: boolean; home?: boolean }
  | { m: 'rooms-home' }
  | { m: 'slide'; line: 'row' | 'col'; n: number; by: 1 | -1 }
  | { m: 'turn-room'; room: number }
  | { m: 'thing'; put: Thing }
  | { m: 'thing-off'; id: string }
  | { m: 'give'; thing: string; to: string }
  | { m: 'take'; id: string; thing: string }
  | { m: 'leave'; id: string; thing: string }
  | {
      /** takes some of what is in it, onto their sheet */ m: 'loot';
      id: string;
      thing: string;
      picks: { id: string; n: number }[];
    }
  | { /** uses up something that heals: one they carry, or one within reach */ m: 'consume'; id: string; thing: string }
  | {
      /** tries to take something from whoever carries it, unless they say what their own d20 shows */ m: 'snatch';
      id: string;
      thing: string;
      die?: number;
    };

/** What a player's own device may send, after the server has checked whose turn it is. */
export const PLAYER_OPS = [
  'step',
  'rise',
  'leap',
  'blink',
  'lay',
  'unlay',
  'back',
  'dash',
  'stand',
  'hide',
  'reveal',
  'vanish',
  'door',
  'take',
  'leave',
  'loot',
  'consume',
  'snatch',
] as const;

interface MapResult {
  map?: BattleMap;
  /** for the character's own sheet */ sheet?: {
    id: string;
    stand?: boolean;
    invisible?: boolean;
    spend?: 'action' | 'bonus';
    unspend?: 'action' | 'bonus';
  };
  /** things for somebody's pack */ gain?: { character: string; loot: Loot[] };
  said?: string;
  /** for whoever did it, too */ told?: string;
  /** hit points someone regains, as dice */ heals?: { id: string; dice: string };
}

export class NoMove extends Error {}

/** The best of these skills. */
const skillOf = (c: Combatant, p: Person | undefined, ...of: string[]) =>
  Math.max(
    ...of.map((k) =>
      p
        ? (p.skills[k] ?? 0)
        : (c.block?.skills?.[k] ?? Math.floor(((c.block?.scores[SKILLS[k].ability] ?? 10) - 10) / 2)),
    ),
  );

const some = (n: number, l: number[] | 'all') =>
  l === 'all' ? Array.from({ length: n }, (_, i) => i) : l.filter((i) => i >= 0 && i < n);

function dab(s: string, squares: number[], to: string) {
  const l = [...s];
  for (const i of squares) l[i] = to;
  return l.join('');
}

/** Where they were, so this can be taken back. */
const walked = (t: Token, dash?: 'action' | 'bonus'): Token['path'] =>
  [
    ...(t.path ?? []),
    {
      x: t.x,
      y: t.y,
      ...(t.height ? { height: t.height } : {}),
      moved: t.moved ?? 0,
      diag: t.diag ?? 0,
      ...(dash ? { dash } : {}),
    },
  ].slice(-60);

/** Applies one change. Throws NoMove when the rules say no. */
export function actMap(
  e: Encounter,
  op: MapOp,
  people: People,
  now?: number,
  d: (sides: number) => number = () => 1,
): MapResult {
  if (op.m === 'new') return { map: newMap(op.cols, op.rows) };
  if (op.m === 'load') {
    const { home, start, open, off, seen, tokens, teams, brush, heard, ...rest } = op.map.start
      ? restore(op.map, op.map.start, ['doors', 'fog', 'layers'], [])
      : op.map;
    return {
      map: {
        ...rest,
        ...(rest.areas ? { areas: rest.areas.filter((a) => !a.by) } : {}),
        ...(rest.things ? { things: rest.things.map(({ by, ...t }) => t) } : {}),
        moves: 'turns',
        tokens: {},
        teams: {},
        seen: {},
        brush: Object.fromEntries(Object.entries(brush).filter(([k]) => !k.startsWith('c:'))),
      },
    };
  }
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
    return { c, t, p, speed: speedOf(c, p, t), size: sizeOf(c, t), prone: hasTag(c, p, 'Prone') };
  };
  /** A step that showed something new can't be taken back. */
  const settle = (next: BattleMap, id: string): BattleMap => {
    const c = e.combatants.find((x) => x.id === id)!;
    const now: Scene = { ...s, map: next };
    const [a, b] = [sights(s, people), sights(now, people)];
    const was = a.of(id);
    const is = b.of(id);
    const news =
      is.level.some((v, i) => v >= 2 && was.level[i] === 0) ||
      e.combatants.some((x) => x.id !== id && b.sees([id], x) && !a.sees([id], x));
    return news && c ? { ...next, tokens: { ...next.tokens, [id]: { ...next.tokens[id], path: undefined } } } : next;
  };
  switch (op.m) {
    case 'drop':
      return {};
    case 'keep':
      return { map: { ...m, start: op.clear ? undefined : keep(remember(s, people), now) } };
    case 'return': {
      const k = op.to === 'start' ? m.start : m.home;
      if (!k) throw new NoMove('There is nothing saved to go back to.');
      return { map: tidy(restore(m, k, op.what, e.combatants), e.combatants) };
    }
    case 'size': {
      const move = (str: string, blank: string) =>
        Array.from({ length: op.cols * op.rows }, (_, i) => {
          const x = i % op.cols;
          const y = Math.floor(i / op.cols);
          return x < m.cols && y < m.rows ? str[at(m, x, y)] : blank;
        }).join('');
      const grid = { cols: op.cols, rows: op.rows };
      const repack = (v: string) => {
        const bits = unpack(v, n);
        return pack(
          Uint8Array.from({ length: op.cols * op.rows }, (_, i) => {
            const x = i % op.cols;
            const y = Math.floor(i / op.cols);
            return x < m.cols && y < m.rows ? bits[at(m, x, y)] : 0;
          }),
        );
      };
      const within = (r: Record<string, WallKind>) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => onEdge(grid, k)));
      const fit = (r: Record<string, Token>) =>
        Object.fromEntries(Object.entries(r).filter(([, t]) => inside(grid, t.x, t.y)));
      const all = (r: Record<string, string>, f: (v: string) => string) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)]));
      const refit = (k: Kept): Kept => ({
        ...k,
        tokens: fit(k.tokens),
        walls: within(k.walls),
        ...(k.ground ? { ground: move(k.ground, '.') } : {}),
        ...(k.lamps ? { lamps: k.lamps.filter((l) => inside(grid, l.x, l.y)) } : {}),
        ...(k.brush ? { brush: all(k.brush, (v) => move(v, '.')) } : {}),
        ...(k.seen ? { seen: all(k.seen, repack) } : {}),
        ...(k.layers ? { layers: refitLayers(m, grid, k.layers) } : {}),
        rooms: null,
      });
      // the picture is cut to the old squares, so it has to be laid again
      return {
        map: {
          ...m,
          ...grid,
          ...refitLayers(m, grid, m),
          ...(op.cols === m.cols && op.rows === m.rows ? {} : { image: undefined, rooms: undefined }),
          ground: move(m.ground, '.'),
          walls: within(m.walls),
          lamps: m.lamps.filter((l) => inside(grid, l.x, l.y)),
          tokens: fit(m.tokens),
          heard: undefined,
          brush: Object.fromEntries(Object.entries(m.brush).map(([k, v]) => [k, move(v, '.')])),
          seen: Object.fromEntries(Object.entries(m.seen).map(([k, v]) => [k, repack(v)])),
          ...(m.home ? { home: refit(m.home) } : {}),
          ...(m.start ? { start: refit(m.start) } : {}),
        },
      };
    }
    case 'set': {
      const { image, ceiling, ...rest } = op.put;
      const low =
        ceiling === undefined
          ? {}
          : {
              ceiling: ceiling ?? undefined,
              tokens:
                ceiling === null
                  ? m.tokens
                  : Object.fromEntries(
                      Object.entries(m.tokens).map(([k, t]) => [
                        k,
                        t.height && t.height > ceiling ? { ...t, height: ceiling || undefined } : t,
                      ]),
                    ),
            };
      return {
        map: {
          ...m,
          ...rest,
          ...low,
          ...(image !== undefined ? { image: image ?? undefined } : {}),
          off: ('off' in rest ? rest.off : m.off) || undefined,
          open: ('open' in rest ? rest.open : m.open) || undefined,
          strict: ('strict' in rest ? rest.strict : m.strict) || undefined,
        },
      };
    }
    case 'walls': {
      const walls = { ...m.walls };
      for (const [k, v] of Object.entries(op.set)) {
        if (!onEdge(m, k)) continue;
        if (v) walls[k] = v;
        else delete walls[k];
      }
      return { map: { ...m, walls } };
    }
    case 'ground':
      return { map: { ...m, ground: dab(m.ground, some(n, op.at), op.to) } };
    case 'lamps':
      return { map: { ...m, lamps: op.lamps.filter((l) => inside(m, l.x, l.y)) } };
    case 'place': {
      const tokens = { ...m.tokens };
      for (const [id, [x, y]] of Object.entries(op.at)) {
        const c = e.combatants.find((z) => z.id === id);
        if (!c || !inside(m, x, y)) continue;
        const was = tokens[id];
        const size = sizeOf(c, was);
        const [nx, ny] = [Math.max(0, Math.min(x, m.cols - size)), Math.max(0, Math.min(y, m.rows - size))];
        // being moved by the DM costs a character nothing; for monsters it counts the feet
        const feet =
          was && !c.character && e.running
            ? (was.moved ?? 0) + 5 * Math.max(Math.abs(nx - was.x), Math.abs(ny - was.y))
            : was?.moved;
        tokens[id] = { ...was, x: nx, y: ny, ...(feet ? { moved: feet } : {}), path: undefined };
      }
      return { map: { ...m, tokens } };
    }
    case 'lift': {
      const tokens = { ...m.tokens };
      for (const id of op.ids) delete tokens[id];
      return { map: { ...m, tokens } };
    }
    case 'token': {
      const tokens = { ...m.tokens };
      for (const id of op.ids) {
        const t = tokens[id];
        if (!t) continue;
        const size = op.put.size === undefined ? t.size : (op.put.size ?? undefined);
        const wide = size ?? sizeOf(e.combatants.find((c) => c.id === id) ?? {}, undefined);
        tokens[id] = {
          ...t,
          size,
          height: op.put.height === undefined ? t.height : Math.min(m.ceiling ?? 1000, op.put.height) || undefined,
          lamp: op.put.lamp === undefined ? t.lamp : (op.put.lamp ?? undefined),
          stealth: op.put.stealth === undefined ? t.stealth : (op.put.stealth ?? undefined),
          x: Math.max(0, Math.min(t.x, m.cols - wide)),
          y: Math.max(0, Math.min(t.y, m.rows - wide)),
        };
      }
      return { map: { ...m, tokens } };
    }
    case 'feet': {
      const tokens = { ...m.tokens };
      for (const id of op.ids)
        if (tokens[id])
          tokens[id] = op.extra
            ? { ...tokens[id], extra: Math.max(-1000, Math.min(1000, (tokens[id].extra ?? 0) + op.extra)) }
            : { ...fresh(tokens[id]) };
      return { map: { ...m, tokens } };
    }
    case 'team': {
      const names = op.ids.flatMap((id) => {
        const c = e.combatants.find((x) => x.id === id);
        return c ? [(c.character && people[c.character]?.name) || c.alias || c.name] : [];
      });
      return {
        map: { ...m, teams: { ...m.teams, ...Object.fromEntries(op.ids.map((id) => [id, op.to])) } },
        said: names.length
          ? `${names.join(', ')}: ${op.to ? `sharing sight with ${teamName(op.to)}` : 'on their own'}.`
          : undefined,
      };
    }
    case 'brush': {
      const next = dab(m.brush[op.who] ?? '.'.repeat(n), some(n, op.at), op.to);
      const brush = { ...m.brush, [op.who]: next };
      if (/^\.*$/.test(next)) delete brush[op.who];
      return { map: { ...m, brush } };
    }
    case 'forget': {
      const who = e.combatants
        .filter(
          (c) =>
            op.who === 'all' || op.who === `c:${c.id}` || (op.who.startsWith('t:') && op.who.slice(2) === teamOf(m, c)),
        )
        .map((c) => c.id);
      const squares = some(n, op.at);
      return {
        map: {
          ...m,
          seen: Object.fromEntries(
            Object.entries(m.seen).map(([k, v]) => {
              if (!who.includes(k)) return [k, v];
              const bits = unpack(v, n);
              for (const i of squares) bits[i] = 0;
              return [k, pack(bits)];
            }),
          ),
        },
      };
    }
    case 'step': {
      const { c, t, p, speed, prone } = walker(op.id);
      if (t.x !== op.from[0] || t.y !== op.from[1]) throw new NoMove('You were moved. Try again from here.');
      if (!DIRS.some(([dx, dy]) => dx === op.dx && dy === op.dy)) throw new NoMove('That isn’t a direction.');
      const body: Walker = { ...walkerOf(s, c, t, p), crawling: prone };
      const rules = { edition: e.edition, diagonals: m.diagonals };
      const r = stepTo(m, body, op.dx, op.dy, bodies(s, people), { ...rules, through: op.through });
      if (!r.ok) {
        const see = sights(s, people);
        const met = (b: Body) => {
          const x = e.combatants.find((z) => z.id === b.id)!;
          return see.sees([op.id], x);
        };
        throw new NoMove(
          r.why === 'An enemy is in the way.' && stepTo(m, body, op.dx, op.dy, bodies(s, people).filter(met), rules).ok
            ? 'Something you can’t see is in the way.'
            : r.why!,
        );
      }
      if (!free && r.cost > feetLeft(t, speed))
        throw new NoMove(
          speed
            ? `That takes ${r.cost} feet and you have ${feetLeft(t, speed)} left.`
            : `${p?.name ?? 'You'} can’t move right now.`,
        );
      if (!speed) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      // feet are only counted in a fight
      const next = put(op.id, () => ({
        ...t,
        x: t.x + op.dx,
        y: t.y + op.dy,
        ...(e.running
          ? {
              moved: Math.min(9999, (t.moved ?? 0) + r.cost),
              diag: Math.min(9999, (t.diag ?? 0) + (op.dx && op.dy ? 1 : 0)),
            }
          : {}),
        path: walked(t),
      }));
      const barred = op.through ? stepTo(m, body, op.dx, op.dy, bodies(s, people), rules) : r;
      return {
        map: settle(next, op.id),
        ...(barred.ok
          ? {}
          : {
              said: `${p?.name ?? c.name} passed through ${/enemy/.test(barred.why!) ? 'a creature' : 'something solid'}.`,
            }),
      };
    }
    case 'rise': {
      const { c, t, p, speed } = walker(op.id);
      const high = (t.height ?? 0) + op.by;
      if (!op.by || high < 0) throw new NoMove('You’re on the ground.');
      if (m.ceiling !== undefined && high > m.ceiling)
        throw new NoMove(m.ceiling ? `Nobody can fly higher than ${m.ceiling} feet here.` : 'Nobody can fly here.');
      const pace = Math.max(speed, p ? (p.speed ? flightOf(c, p) : 0) : 0);
      if (!pace) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      const cost = Math.abs(op.by);
      if (!free && cost > feetLeft(t, pace))
        throw new NoMove(`That takes ${cost} feet and you have ${feetLeft(t, pace)} left.`);
      const next = put(op.id, () => ({
        ...t,
        height: high || undefined,
        ...(e.running ? { moved: (t.moved ?? 0) + cost } : {}),
        path: walked(t),
      }));
      const off = !t.height
        ? ` takes off${flightOf(c, p) ? '' : ', without a flying speed of their own'}.`
        : high
          ? ''
          : ' lands.';
      return { map: settle(next, op.id), ...(off ? { said: `${p?.name ?? c.name}${off}` } : {}) };
    }
    case 'leap': {
      const { c, t, p, speed, prone } = walker(op.id);
      const far = jumpOf(c, p);
      // on your own feet for ten feet first, or it's a standing jump
      const most = (!e.running || (t.moved ?? 0) >= 10 ? far.run : far.stand) * (op.far ? 3 : 1);
      const body: Walker = { ...walkerOf(s, c, t, p), crawling: prone };
      const r = leapTo(m, body, op.to, bodies(s, people), {
        edition: e.edition,
        diagonals: m.diagonals,
        feet: most,
      });
      if (!r.ok) throw new NoMove(r.why!);
      if (!speed) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      if (!free && r.cost > feetLeft(t, speed))
        throw new NoMove(`That takes ${r.cost} feet and you have ${feetLeft(t, speed)} left.`);
      const next = put(op.id, () => ({
        ...t,
        x: op.to[0],
        y: op.to[1],
        ...(e.running ? { moved: (t.moved ?? 0) + r.cost } : {}),
        path: walked(t),
      }));
      return {
        map: settle(next, op.id),
        said: `${p?.name ?? c.name} jumped ${r.cost} feet${op.far ? ', with help from a spell or an item' : ''}.`,
      };
    }
    case 'blink': {
      const { c, t, p } = walker(op.id);
      const r = blinkTo(m, walkerOf(s, c, t, p), op.to, bodies(s, people), op.feet);
      if (!r.ok) throw new NoMove(r.why!);
      if (!sights(s, people).of(op.id).level[at(m, ...op.to)]) throw new NoMove('You don’t know what’s there.');
      const next = put(op.id, () => ({ ...t, x: op.to[0], y: op.to[1], path: walked(t) }));
      const far = 5 * Math.max(Math.abs(op.to[0] - t.x), Math.abs(op.to[1] - t.y));
      return { map: settle(next, op.id), said: `${p?.name ?? c.name} teleported ${far} feet.` };
    }
    case 'back': {
      const { c, t } = walker(op.id);
      const last = t.path?.at(-1);
      if (!last) throw new NoMove('That can’t be taken back: it showed you something new.');
      return {
        map: put(op.id, () => ({
          ...t,
          x: last.x,
          y: last.y,
          height: last.height,
          moved: last.moved || undefined,
          diag: last.diag || undefined,
          dash: last.dash ? (t.dash ?? 1) - 1 || undefined : t.dash,
          path: t.path!.slice(0, -1),
        })),
        ...(last.dash && c.character ? { sheet: { id: c.character, unspend: last.dash } } : {}),
      };
    }
    case 'dash': {
      const { c, t, p, speed } = walker(op.id);
      if (!e.running) throw new NoMove('Dashing only matters in a fight.');
      if (!speed) throw new NoMove(`${p?.name ?? 'You'} can’t move right now.`);
      if ((t.dash ?? 0) >= 3) throw new NoMove('That’s as far as anyone can dash.');
      const with_ = t.dash ? ('bonus' as const) : ('action' as const);
      return {
        map: put(op.id, () => ({
          ...t,
          dash: (t.dash ?? 0) + 1,
          path: walked(t, with_),
        })),
        ...(c.character ? { sheet: { id: c.character, spend: with_ } } : {}),
      };
    }
    case 'stand': {
      const { c, t, speed, prone } = walker(op.id);
      const cost = Math.floor(speed / 10) * 5;
      if (!prone) throw new NoMove('You’re already standing.');
      if (!speed || (!free && cost > feetLeft(t, speed)))
        throw new NoMove(`Standing up takes ${cost} feet and you have ${feetLeft(t, speed)} left.`);
      return {
        map: put(op.id, () => ({ ...t, ...(e.running ? { moved: (t.moved ?? 0) + cost } : {}), path: undefined })),
        ...(c.character ? { sheet: { id: c.character, stand: true } } : {}),
      };
    }
    case 'hide': {
      const { c, t, p } = walker(op.id);
      if (e.running && t.hid) throw new NoMove('You’ve already rolled to hide this turn.');
      const { bonus, lean } = sneak(c, p);
      const dice = op.die ? [op.die] : lean ? [d(20), d(20)] : [d(20)];
      const total = Math.max(1, (lean === 'dis' ? Math.min(...dice) : Math.max(...dice)) + bonus);
      return {
        map: put(op.id, () => ({ ...t, stealth: total, ...(e.running ? { hid: true } : {}) })),
        said: `${p?.name ?? c.name} hides: Stealth ${total}.`,
      };
    }
    case 'reveal': {
      const { c, p } = walker(op.id);
      return {
        map: put(op.id, ({ stealth: _, ...t }) => t),
        said: `${p?.name ?? c.name} stops hiding.`,
      };
    }
    case 'vanish': {
      const { c, p } = walker(op.id);
      return {
        map: m,
        said: `${p?.name ?? c.name} is ${op.on ? 'invisible' : 'visible again'}.`,
        sheet: { id: c.character ?? '', invisible: op.on },
      };
    }
    case 'door': {
      const kind = m.walls[op.edge];
      if (!kind || kind === 'wall' || kind === 'window') throw new NoMove('There is no door there.');
      // a secret door stays one: open it shows, closed it is a wall again to everyone but the DM
      const hidden = kind === 'secret' || kind === 'ajar';
      const to = hidden && op.to !== 'locked' ? (op.to === 'open' ? 'ajar' : 'secret') : op.to;
      const next: BattleMap = { ...m, walls: { ...m.walls, [op.edge]: to } };
      if (!op.id) return { map: next };
      const { t, size } = walker(op.id);
      // a secret door out of reach gets the same answer as a plain wall, so nobody can find one from afar
      if (!beside({ x: t.x, y: t.y, size }, op.edge))
        throw new NoMove(kind === 'secret' ? 'There is no door there.' : 'You can’t reach that door.');
      if (kind === 'locked') throw new NoMove('It’s locked.');
      return { map: settle(next, op.id) };
    }
    case 'lay': {
      const { c, t, p, size } = walker(op.id);
      const squares = coverOf(m, op.shape, { x: t.x, y: t.y, size }, op.to);
      if (!squares.length) throw new NoMove('That doesn’t cover any squares.');
      const others = (m.areas ?? []).filter((a) => !(a.by === op.id && a.name === op.name));
      if (others.length >= 60) throw new NoMove('There are too many areas on this map already.');
      let n = 1;
      while (others.some((a) => a.id === `x${n}`)) n++;
      const area: Area = {
        id: `x${n}`,
        name: op.name,
        color: '#8a5cc2',
        at: squares,
        by: op.id,
        ...(op.slow ? { slow: true } : {}),
        ...(op.smoke ? { smoke: true } : {}),
        ...((p ? p.concentration : c.concentration) === op.name ? { held: true } : {}),
      };
      return { map: { ...m, areas: [...others, area] }, said: `${p?.name ?? c.name} put ${op.name} on the map.` };
    }
    case 'unlay': {
      const a = m.areas?.find((x) => x.id === op.area && x.by === op.id);
      if (!a) throw new NoMove('That is already gone.');
      return { map: { ...m, areas: m.areas!.filter((x) => x !== a) }, said: `${a.name} is gone from the map.` };
    }
    case 'area': {
      const area = { ...op.put, at: [...new Set(some(n, op.put.at))].sort((a, b) => a - b) };
      const l = m.areas ?? [];
      return {
        map: {
          ...m,
          areas: l.some((a) => a.id === area.id) ? l.map((a) => (a.id === area.id ? area : a)) : [...l, area],
        },
      };
    }
    case 'area-off':
      return { map: { ...m, areas: m.areas?.filter((a) => a.id !== op.id) } };
    case 'area-move':
      return { map: { ...m, areas: m.areas?.map((a) => (a.id === op.id ? shiftArea(m, a, op.dx, op.dy) : a)) } };
    case 'area-turn':
      return { map: { ...m, areas: m.areas?.map((a) => (a.id === op.id ? turnArea(m, a, op.about) : a)) } };
    case 'floor': {
      if (!op.put) return { map: { ...m, floor: undefined } };
      const had =
        m.floor && (op.put.size ?? m.floor.size) === m.floor.size
          ? m.floor
          : {
              ...newFloor(m, op.put.size ?? 2),
              ...(m.floor ? { auto: m.floor.auto, random: m.floor.random, ring: m.floor.ring } : {}),
            };
      return { map: { ...m, floor: { ...had, ...op.put } } };
    }
    case 'tiles': {
      const f = m.floor;
      if (!f) throw new NoMove('This map has no falling floor.');
      return {
        map: {
          ...m,
          floor: {
            ...f,
            state: dab(
              f.state,
              [...new Set(some(n, op.at).map((i) => tileAt(m, f.size, i % m.cols, Math.floor(i / m.cols))))],
              op.to,
            ),
          },
        },
      };
    }
    case 'fall': {
      if (!m.floor) throw new NoMove('This map has no falling floor.');
      // by hand, a ring is always due: nobody presses the button to see nothing happen
      const f = m.floor;
      const r = crumble(
        m,
        f,
        op.only === 'warn' && f.ring ? f.ring : Math.max(1, e.round),
        d,
        op.only !== 'warn',
        op.only !== 'drop',
      );
      const n = op.only === 'warn' ? r.warned : r.fell;
      return {
        map: { ...m, floor: { ...r.floor, round: f.round } },
        said: `${n} tile${n === 1 ? '' : 's'} ${op.only === 'warn' ? 'turned red' : 'fell'}.`,
      };
    }
    case 'rooms': {
      const { w, h } = roomGrid(m, op.put.size);
      if (!fits(m, op.put.size)) throw new NoMove('Rooms of that size don’t fit the map.');
      if (op.put.doors.length !== w * h) throw new NoMove('That isn’t one entry for each room.');
      return { map: cutRooms(m, op.put) };
    }
    case 'rooms-off':
      if (!m.rooms) throw new NoMove('There are no rooms on this map.');
      return { map: withoutRooms(op.home ? roomsHome(m) : m, !!op.keep) };
    case 'rooms-home':
      return { map: roomsHome(m) };
    case 'slide': {
      const g = m.rooms && roomGrid(m, m.rooms.size);
      if (!m.rooms || !g || op.n >= (op.line === 'row' ? g.h : g.w)) throw new NoMove('There are no such rooms.');
      if (!canSlide(m, m.rooms, op.line, op.n)) throw new NoMove('A room there never moves.');
      return { map: slide(m, m.rooms, op.line, op.n, op.by) };
    }
    case 'turn-room':
      if (!m.rooms?.doors[op.room]) throw new NoMove('There is no such room.');
      if (m.rooms.still?.includes(op.room)) throw new NoMove('That room never moves.');
      return { map: turnRoom(m, m.rooms, op.room) };
    case 'thing': {
      if (!inside(m, op.put.x, op.put.y)) throw new NoMove('That’s off the map.');
      const l = m.things ?? [];
      return {
        map: {
          ...m,
          things: l.some((t) => t.id === op.put.id) ? l.map((t) => (t.id === op.put.id ? op.put : t)) : [...l, op.put],
        },
      };
    }
    case 'thing-off':
      return { map: { ...m, things: m.things?.filter((t) => t.id !== op.id) } };
    case 'give': {
      const to = op.to ? m.tokens[op.to] : undefined;
      if (op.to && !to) throw new NoMove('They aren’t on the map.');
      return {
        map: {
          ...m,
          things: m.things?.map((t) => {
            if (t.id !== op.thing) return t;
            const { by, ...rest } = t;
            return to ? { ...rest, x: to.x, y: to.y, by: op.to } : { ...rest, ...whereIs(m, t) };
          }),
        },
      };
    }
    case 'take': {
      const { t, size, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing);
      if (!it || it.hidden) throw new NoMove('That isn’t there any more.');
      if (it.by) throw new NoMove(it.by === op.id ? 'You already have it.' : 'Someone else has it.');
      if (it.fixed) throw new NoMove('That can’t be picked up.');
      if (it.items?.length) throw new NoMove('Take what is in it first.');
      if (!inHand(m, { x: t.x, y: t.y, size, height: t.height }, it)) throw new NoMove('That’s out of reach.');
      return {
        map: { ...m, things: m.things!.map((x) => (x === it ? { ...x, by: op.id, x: t.x, y: t.y } : x)) },
        said: `${p?.name ?? c.name} picked up ${it.name}.`,
      };
    }
    case 'leave': {
      const { t, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing && x.by === op.id);
      if (!it) throw new NoMove('You don’t have that.');
      return {
        map: {
          ...m,
          things: m.things!.map((x) => {
            if (x !== it) return x;
            const { by, ...rest } = x;
            return { ...rest, x: t.x, y: t.y };
          }),
        },
        said: `${p?.name ?? c.name} put down ${it.name}.`,
      };
    }
    case 'loot': {
      const { t, size, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing);
      if (!it?.items || it.hidden || (it.by && it.by !== op.id)) throw new NoMove('That isn’t there any more.');
      if (!it.by && !inHand(m, { x: t.x, y: t.y, size, height: t.height }, it))
        throw new NoMove('That’s out of reach.');
      if (!c.character) throw new NoMove('Only characters can take things with them.');
      const got: Loot[] = [];
      const items = it.items.flatMap((l) => {
        // somebody else may have been quicker
        const n = Math.min(
          l.qty,
          op.picks.filter((x) => x.id === l.id).reduce((a, x) => a + x.n, 0),
        );
        if (n) got.push({ ...l, qty: n });
        return n < l.qty ? [{ ...l, qty: l.qty - n }] : [];
      });
      if (!got.length) throw new NoMove('Somebody else took that already.');
      const done = !items.length && !it.fixed && !it.supply && !it.worth && !it.heals && !it.lamp;
      return {
        map: { ...m, things: m.things!.flatMap((x) => (x !== it ? [x] : done ? [] : [{ ...x, items }])) },
        gain: { character: c.character, loot: got },
        said: `${p?.name ?? c.name} took ${got.map((l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name)).join(', ')} from ${it.name}.`,
      };
    }
    case 'consume': {
      const { t, size, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing);
      if (!it?.heals || it.hidden || (it.by && it.by !== op.id)) throw new NoMove('That isn’t there any more.');
      if (!it.by && !inHand(m, { x: t.x, y: t.y, size, height: t.height }, it))
        throw new NoMove('That’s out of reach.');
      return {
        map: { ...m, things: m.things!.filter((x) => x !== it) },
        said: `${p?.name ?? c.name} used ${it.name}.`,
        heals: { id: op.id, dice: it.heals },
        ...(c.character && e.running ? { sheet: { id: c.character, spend: 'bonus' as const } } : {}),
      };
    }
    case 'snatch': {
      const { t, size, p, c } = walker(op.id);
      const it = m.things?.find((x) => x.id === op.thing);
      const h = it?.by ? e.combatants.find((x) => x.id === it.by) : undefined;
      const u = h && m.tokens[h.id];
      if (!it || it.hidden || !h || !u || !sights(s, people).sees([op.id], h))
        throw new NoMove('That isn’t there any more.');
      if (h.id === op.id) throw new NoMove('You already have it.');
      if (!it.grab) throw new NoMove('That can’t be taken from them.');
      if (e.running && t.tried) throw new NoMove('You’ve already tried that this turn.');
      const theirs = sizeOf(h, u);
      const near =
        feetBetween({ ...t, size }, { ...u, size: theirs }) <= 5 &&
        squaresOf(t, size).some(([x, y]) => squaresOf(u, theirs).some(([a, b]) => canSee(m, x, y, a, b)));
      if (!near) throw new NoMove('They’re out of reach.');
      const q = h.character ? people[h.character] : undefined;
      const [mine, others] = [skillOf(c, p, 'athletics', 'sleight-of-hand'), skillOf(h, q, 'athletics', 'acrobatics')];
      // someone who is down can't hold on to anything
      const down = fallen(h, q);
      const [a, b] = [(op.die ?? d(20)) + mine, down ? 0 : d(20) + others];
      const won = down || a > b;
      const [me, them] = [p?.name ?? c.name, q?.name ?? (h.alias || h.name)];
      const how = down ? '' : ` (${a} against ${b})`;
      return {
        map: {
          ...m,
          tokens: { ...m.tokens, [op.id]: { ...t, ...(e.running ? { tried: true } : {}) } },
          things: won ? m.things!.map((x) => (x === it ? { ...x, by: op.id, x: t.x, y: t.y } : x)) : m.things,
        },
        said: won ? `${me} took ${it.name} from ${them}${how}.` : `${me} tried to take ${it.name} from ${them}${how}.`,
        told: won ? `You took ${it.name} from ${them}${how}.` : `${them} held on to ${it.name}${how}.`,
        ...(c.character && e.running ? { sheet: { id: c.character, spend: 'action' as const } } : {}),
      };
    }
  }
}
