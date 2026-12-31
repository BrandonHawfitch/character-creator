/** The map on a player’s own screen: what their character sees, and an arrow pad to move with. */
import { Chest, StallAt } from '../stalls.tsx';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  beside,
  type Body,
  DIRS,
  doorsBy,
  feetBetween,
  type Grid,
  inHand,
  type MapOp,
  type MapView,
  type Mine,
  reach,
  type SeenThing,
  type SeenToken,
  blinkTo,
  coverOf,
  leapTo,
  sharing,
  stepTo,
  type WallKind,
} from '../../shared/map/index.ts';
import type { Edition } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { asThem } from '../as.ts';
import { Board, type BoardApi, type Held, type Point, type Scene, Tiles } from '../board.tsx';
import { together, useFresh, usePings, useTable } from '../live.ts';
import { Join } from './join.tsx';
import { Checks, TimeLeft, useTell } from './table.tsx';
import { CONDITION } from '../../shared/terms.ts';
import { watchedText } from '../seen.ts';
import { buzz, Dialog, errorText, Icon, Note, Segmented, typing, useApp, useTitle } from '../ui.tsx';
import { HEALTH, type SeenAudience } from '../../shared/fight/index.ts';
import { AS } from '../as.ts';
import { AudiencePick, takeAim } from '../audience.tsx';
import { Term } from '../tips.tsx';
import { type Aiming, HereCard, hereAt, RangePick, reachWords, takeShown, Ways, worthReading } from './mapaim.tsx';

export interface MapAnswer {
  map: MapView | null;
  running: boolean;
  here: string[];
  edition?: Edition;
  fight: boolean;
  has: boolean;
  active?: { name: string; mine: boolean };
  next?: boolean;
  round?: number;
  tallies?: { name: string; value: number; max?: number }[];
  suggest: boolean;
  audience?: SeenAudience;
  favor?: { name: string; round: number; on?: string };
  /** worth telling the player */ said?: string;
  out?: boolean;
  won?: boolean;
  limit?: number;
  turnAt?: number;
  now?: number;
}

export const useMap = (from = 'table', on = true) =>
  useFresh<MapAnswer | undefined>(
    () => (on ? together<MapAnswer>(`${from}/map`) : Promise.resolve(undefined)),
    (w) => on && (w === 'map' || w === 'table' || w === 'party' || w === 'character'),
    on ? from : 'off',
  );

/** The squares of the picture this device may have, fetched as they come into view. */
export function useTiles(v: MapView | null | undefined, from: string) {
  const [tick, bump] = useState(0);
  const image = v?.image;
  const tiles = useMemo(
    () =>
      image
        ? new Tiles(
            image,
            (want) =>
              fetch(asThem(`/api/${from}/squares`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image, want }),
              }),
            () => bump((n) => n + 1),
          )
        : undefined,
    [image, from],
  );
  useEffect(() => () => tiles?.close(), [tiles]);
  useEffect(() => {
    if (v && tiles) void tiles.need([...v.squares].flatMap((l, i) => (l > '0' ? [i] : [])));
  }, [v, tiles]);
  return { tiles, tick };
}

export const sceneOf = (v: MapView): Scene => ({
  cols: v.cols,
  rows: v.rows,
  ground: v.ground,
  walls: v.walls,
  lamps: v.lamps,
  squares: v.squares,
  pieces: v.tokens,
  ...(v.areas ? { areas: v.areas } : {}),
  ...(v.floor ? { floor: v.floor } : {}),
  ...(v.things ? { things: v.things } : {}),
});

export function MapButtons({ board, me }: { board: { current: BoardApi | null }; me?: () => void }) {
  return (
    <div class="mapbtns" role="group" aria-label="View of the map">
      {me && (
        <button onClick={me} aria-label="Find me" data-tip="Go to your character">
          <Icon n="target" />
        </button>
      )}
      <button
        onClick={() => board.current?.zoom(1.35)}
        aria-label="Zoom in"
        data-tip="Zoom in. The mouse wheel and pinching work too."
      >
        <Icon n="plus" />
      </button>
      <button onClick={() => board.current?.zoom(1 / 1.35)} aria-label="Zoom out" data-tip="Zoom out">
        <Icon n="minus" />
      </button>
      <button onClick={() => board.current?.fit()} aria-label="Show the whole map" data-tip="Show the whole map">
        <Icon n="fit" />
      </button>
    </div>
  );
}

interface Plan {
  from: [number, number];
  dx: number;
  dy: number;
  x: number;
  y: number;
  moved: number;
  diag: number;
  through?: boolean;
}

export function MapPage() {
  const { me } = useApp();
  const f = useMap();
  useTitle('Map');
  const r = f.v;
  const code = sessionStorage.getItem('join');
  if (!r) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  if (me.role !== 'dm' && r.fight && !r.here.length && !r.map?.mine.length)
    return <Join code={code ?? ''} r={r} done={f.set} />;
  if (r.map) return <Play r={r} v={r.map} set={f.set} again={f.again} />;
  const [title, text] = !r.fight
    ? ['No map open right now', 'It appears here by itself when the DM opens one.']
    : !r.has
      ? ['No map for this fight', 'The DM is running this one without a map. The turn order is under Table.']
      : ['The DM is getting the map ready', 'It appears here by itself when they open it.'];
  return (
    <div class="stack">
      <h1>Map</h1>
      <div class="panel stack tight" style={{ justifyItems: 'start' }}>
        <h2>{title}</h2>
        <p>{text}</p>
        {r.fight && (
          <a class="btn" href="#/table/order">
            Open the turn order
          </a>
        )}
      </div>
    </div>
  );
}

function Play({ r, v, set, again }: { r: MapAnswer; v: MapView; set: (r: MapAnswer) => void; again: () => void }) {
  const { say } = useApp();
  const t = useTable();
  const tell = useTell(() => {
    again();
    t.again();
  });
  const board = useRef<BoardApi>(null);
  const [chosen, setChosen] = useState('');
  const [look, setLook] = useState('');
  const [list, setList] = useState(false);
  const [items, setItems] = useState<'take' | 'leave' | null>(null);
  /** the chest or shop that is open */
  const [inside, setInside] = useState('');
  const [left, setLeft] = useState(localStorage.getItem('mapHand') === 'left');
  const [ending, setEnding] = useState(false);
  const [sneaking, setSneaking] = useState(false);
  const [note, setNote] = useState('');
  /** choosing a square for the audience */
  const [aim, setAim] = useState<{ favor: string; name: string } | null>(() => takeAim() ?? null);
  const [asked] = useState(takeShown);
  /** what the next tap is for: landing somewhere, or placing a spell's area */
  const [use, setUse] = useState<Aiming | null>(() => (asked ? { do: 'show', aim: asked.aim } : null));
  const [picking, setPicking] = useState(false);
  const [ways, setWays] = useState(false);
  const [ghost, setGhost] = useState(false);
  /** the square being read about */
  const [here, setHere] = useState<[number, number] | null>(null);
  /** the controls folded away, to look at the map */
  const [shut, setShut] = useState(false);
  const [plan, setPlan] = useState<Plan[]>([]);
  const queue = useRef<Plan[]>([]);
  const busy = useRef(false);
  const { tiles, tick } = useTiles(v, 'table');

  const turn = v.mine.find((m) => m.turn);
  const mine: Mine | undefined =
    v.mine.find((m) => m.id === chosen) ?? v.mine.find((m) => asked && m.character === asked.who) ?? turn ?? v.mine[0];
  // whose turn it is comes to the front by itself
  useEffect(() => {
    setEnding(false);
    setNote('');
    setGhost(false);
    setUse((u) => (u?.do === 'show' ? u : null));
    if (turn) {
      setShut(false);
      setChosen(turn.id);
      buzz([60, 60, 60]);
    }
  }, [turn?.id]);
  useEffect(() => {
    if (!ending) return;
    const x = setTimeout(() => setEnding(false), 4000);
    return () => clearTimeout(x);
  }, [ending]);
  // steps show at once; the server's answers catch up
  const ahead = plan.at(-1);
  const tokens = useMemo(
    () => v.tokens.map((k) => (ahead && k.id === mine?.id ? { ...k, x: ahead.x, y: ahead.y } : k)),
    [v, ahead, mine?.id],
  );
  const token = tokens.find((k) => k.id === mine?.id);
  const moved = ahead?.moved ?? mine?.moved ?? 0;
  const feet = mine ? Math.max(0, mine.total - moved) : 0;
  const free = v.moves === 'free';
  const exploring = !!v.exploring;
  // a fight that starts while you were walking about
  const was = useRef(exploring);
  useEffect(() => {
    if (was.current === exploring) return;
    was.current = exploring;
    queue.current = [];
    setPlan([]);
    setNote(
      exploring
        ? free
          ? 'The fight is over. You can move freely again.'
          : 'The fight is over.'
        : 'A fight has started! From now on you move on your turn.',
    );
    buzz([80, 60, 80]);
  }, [exploring]);
  const grid: Grid = useMemo(
    () => ({
      cols: v.cols,
      rows: v.rows,
      ground: v.ground,
      walls: Object.fromEntries(v.walls.map(([k, w]) => [k, w === 'far' ? 'door' : w])) as Record<string, WallKind>,
      ...(v.floor ? { fell: v.floor } : {}),
      ...(v.areas ? { areas: v.areas } : {}),
    }),
    [v],
  );
  const others: Body[] = useMemo(
    () =>
      tokens.map((k) => ({
        id: k.id,
        x: k.x,
        y: k.y,
        size: k.size,
        foe: k.foe,
        down: k.down,
        height: k.height,
        camp: k.camp,
      })),
    [tokens],
  );
  const walker = token &&
    mine && {
      id: token.id,
      x: token.x,
      y: token.y,
      size: token.size,
      foe: token.foe,
      height: token.height,
      camp: token.camp,
      crawling: mine.prone,
      diag: ahead?.diag ?? mine.diag,
      swims: mine.swim,
    };
  const rules = { edition: v.edition, diagonals: v.diagonals, through: ghost };
  const can = !!mine && !mine.why;
  const steps = walker ? DIRS.map(([dx, dy]) => stepTo(grid, walker, dx, dy, others, rules)) : [];
  const area = useMemo(
    () => (can && walker && !free && feet > 0 ? reach(grid, walker, feet, others, rules) : undefined),
    [can, feet, free, grid, others, walker?.x, walker?.y, walker?.height, mine?.prone, ghost],
  );
  const leap = mine && (exploring || moved >= 10 ? mine.jump.run : mine.jump.stand);
  /** squares they could land on */
  const landing = useMemo(() => {
    if (!walker || !use || use.do === 'show') return undefined;
    const out: number[] = [];
    const most = use.do === 'blink' ? use.feet : Math.min(leap! * (use.far ? 3 : 1), free ? Infinity : feet);
    const n = Math.min(80, Math.floor(most / 5));
    for (let y = Math.max(0, walker.y - n); y <= Math.min(v.rows - 1, walker.y + n); y++)
      for (let x = Math.max(0, walker.x - n); x <= Math.min(v.cols - 1, walker.x + n); x++) {
        if (v.squares[y * v.cols + x] === '0') continue;
        const s =
          use.do === 'blink'
            ? blinkTo(grid, walker, [x, y], others, use.feet)
            : leapTo(grid, walker, [x, y], others, { ...rules, feet: most });
        if (s.ok) out.push(y * v.cols + x);
      }
    return out;
  }, [use, grid, others, walker?.x, walker?.y, walker?.height, feet, free]);
  const spell = use?.do === 'show' ? use.aim : undefined;
  const inRange = useMemo(() => {
    if (!walker || !spell?.range) return undefined;
    const at = (most: number) =>
      Array.from({ length: v.cols * v.rows }, (_, i) => i).filter(
        (i) => feetBetween(walker, { x: i % v.cols, y: Math.floor(i / v.cols), size: 1 }) <= most,
      );
    return { near: at(spell.range), ...(spell.long ? { long: at(spell.long) } : {}) };
  }, [spell, walker?.x, walker?.y, walker?.height, v.cols, v.rows]);
  const target: [number, number] | undefined =
    use?.do === 'show' && walker
      ? (use.to ?? (use.aim.shape?.kind === 'around' ? [walker.x + 0.5, walker.y + 0.5] : undefined))
      : undefined;
  const cover = useMemo(
    () => (spell?.shape && walker && target ? coverOf(grid, spell.shape, walker, target) : undefined),
    [spell, target?.[0], target?.[1], grid, walker?.x, walker?.y],
  );
  const caught =
    cover &&
    tokens.filter((k) =>
      cover.some(
        (i) =>
          i % v.cols >= k.x &&
          i % v.cols < k.x + k.size &&
          Math.floor(i / v.cols) >= k.y &&
          Math.floor(i / v.cols) < k.y + k.size,
      ),
    );
  const scene = useMemo(() => ({ ...sceneOf(v), pieces: tokens }), [v, tokens]);
  const pings = usePings(() => {
    setNote('The DM is pointing at a square.');
    buzz([40, 60, 40]);
  });
  const marks = useMemo(
    () => ({
      reach: use ? undefined : area,
      picked: look ? [look] : [],
      pings,
      heard: v.heard,
      cells: [
        ...(landing ? [{ at: landing, color: '#3aa0ff66' }] : []),
        ...(inRange?.long ? [{ at: inRange.long, color: '#ffd35c1f' }] : []),
        ...(inRange ? [{ at: inRange.near, color: '#ffd35c33' }] : []),
        ...(cover ? [{ at: cover, color: '#ff5a3c80' }] : []),
        ...(here ? [{ at: [here[1] * v.cols + here[0]], color: '#ffe9a870' }] : []),
      ],
    }),
    [area, look, pings, v.heard, use, landing, inRange, cover, here],
  );
  const on = walker && sharing(walker, others);

  const find = (always = true) => {
    if (token) board.current?.show(token.x + token.size / 2, token.y + token.size / 2, always);
  };
  const first = useRef('');
  useEffect(() => {
    if (!token) return;
    const fresh = first.current !== token.id;
    first.current = token.id;
    find(fresh);
  }, [token?.id, token?.x, token?.y, mine?.turn]);

  const drain = async () => {
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length) {
      const q = queue.current[0];
      try {
        const got = await api<MapAnswer>('POST', 'table', {
          do: 'map',
          map: { m: 'step', id: mine!.id, dx: q.dx, dy: q.dy, from: q.from, ...(q.through ? { through: true } : {}) },
        });
        queue.current = queue.current.slice(1);
        set(got);
        setPlan(queue.current);
      } catch (e) {
        queue.current = [];
        setPlan([]);
        setNote(errorText(e));
        buzz(120);
        again();
      }
    }
    busy.current = false;
  };
  const step = (dx: number, dy: number) => {
    if (!mine || !walker) return;
    if (mine.why) {
      setNote(mine.why);
      return;
    }
    const s = stepTo(grid, walker, dx, dy, others, rules);
    const no = !s.ok
      ? s.why!
      : !free && s.cost > feet
        ? feet
          ? `That takes ${s.cost} feet and you have ${feet} left.`
          : 'You have no movement left this turn.'
        : '';
    if (no) {
      setNote(no);
      buzz(80);
      return;
    }
    buzz(12);
    const next: Plan = {
      from: [walker.x, walker.y],
      dx,
      dy,
      x: walker.x + dx,
      y: walker.y + dy,
      moved: moved + s.cost,
      diag: (walker.diag ?? 0) + (dx && dy ? 1 : 0),
      ...(ghost ? { through: true } : {}),
    };
    queue.current = [...queue.current, next];
    setPlan(queue.current);
    setNote('');
    setEnding(false);
    void drain();
  };
  const send = async (map: MapOp) => {
    if (queue.current.length) return;
    try {
      const got = await api<MapAnswer>('POST', 'table', { do: 'map', map });
      set(got);
      setNote(got.said ?? '');
    } catch (e) {
      setNote(errorText(e));
      again();
    }
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches?.('input')) return;
    const k = e.code.startsWith('Key') ? e.code.slice(3) : e.code;
    const d = (
      {
        ArrowUp: [0, -1],
        W: [0, -1],
        ArrowDown: [0, 1],
        S: [0, 1],
        ArrowLeft: [-1, 0],
        A: [-1, 0],
        ArrowRight: [1, 0],
        D: [1, 0],
        Q: [-1, -1],
        E: [1, -1],
        Z: [-1, 1],
        C: [1, 1],
        Numpad7: [-1, -1],
        Numpad8: [0, -1],
        Numpad9: [1, -1],
        Numpad4: [-1, 0],
        Numpad6: [1, 0],
        Numpad1: [-1, 1],
        Numpad2: [0, 1],
        Numpad3: [1, 1],
      } as Record<string, [number, number]>
    )[k];
    if (d) {
      e.preventDefault();
      if (!e.repeat) step(...d);
    }
  };
  useEffect(() => {
    const g = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', g);
    return () => removeEventListener('keydown', g);
  }, []);

  /** A tap on or near a door beside you uses it. Walls are tried too: only the server knows whether one is a secret door. */
  const touch = async (p: Point, h: Held, hit?: SeenToken) => {
    // a finger covers far more than a grid line, whatever the zoom, and on top of someone it may be meant for them
    const room = h.finger
      ? hit
        ? Math.max(0.3, 14 / h.px)
        : Math.max(0.4, 24 / h.px)
      : hit
        ? hit.mine
          ? 0.3
          : 0.2
        : 0.4;
    const lines = v.walls
      .flatMap(([edge, kind]) => {
        if (kind === 'window' || kind === 'far') return [];
        const [a, b, d] = edge.split(',');
        const x = Number(a);
        const y = Number(b);
        const past = (n: number) => Math.max(0, -n, n - 1);
        const off = d === 'v' ? Math.hypot(p.x - x, past(p.y - y)) : Math.hypot(p.y - y, past(p.x - x));
        return off <= room ? [{ edge, kind, off, near: !!walker && beside(walker, edge) }] : [];
      })
      .sort((a, b) => a.off - b.off);
    if (!lines.length || !mine) return false;
    const near = lines.filter((l) => l.near);
    if (!near.length) {
      if (hit || lines[0].off > Math.max(0.25, h.finger ? 12 / h.px : 0)) return false;
      // the same words for every wall, secret door or not
      setNote(
        lines[0].kind === 'wall'
          ? 'That wall is out of reach. Stand right beside it.'
          : 'That door is out of reach. Stand right beside it.',
      );
      return true;
    }
    if (mine.why) {
      setNote(mine.why);
      return true;
    }
    if (queue.current.length) return true;
    // where several lines meet under one finger, each is tried, the nearest first
    const tries = near.filter((l) => l.off <= near[0].off + (h.finger ? 8 / h.px : 0));
    for (const l of tries) {
      try {
        const now = await api<MapAnswer>('POST', 'table', {
          do: 'map',
          map: { m: 'door', edge: l.edge, to: l.kind === 'open' ? 'door' : 'open', id: mine.id },
        });
        set(now);
        const shut = l.kind === 'open' && now.map?.walls.some(([k, w]) => k === l.edge && w === 'wall');
        setNote(
          l.kind === 'wall'
            ? 'You found a secret door!'
            : shut
              ? 'It looks like plain wall again. Tap the same spot to open it.'
              : '',
        );
        buzz(l.kind === 'wall' ? [30, 40, 30] : 12);
        return true;
      } catch (e) {
        setNote(errorText(e));
        if (l.kind !== 'wall') {
          again();
          return true;
        }
        if (!(e instanceof ApiError) || e.status !== 409) return true;
      }
    }
    return true;
  };
  const tap = async (p: Point, h: Held) => {
    if (aim) {
      const at: [number, number] = [Math.floor(p.x), Math.floor(p.y)];
      if (at[0] < 0 || at[1] < 0 || at[0] >= v.cols || at[1] >= v.rows) return;
      setAim(null);
      await tell({ do: 'vote', vote: { favor: aim.favor, at } });
      return;
    }
    if (use) {
      const to: [number, number] = [Math.floor(p.x), Math.floor(p.y)];
      if (to[0] < 0 || to[1] < 0 || to[0] >= v.cols || to[1] >= v.rows) return;
      if (use.do === 'show') {
        if (use.aim.shape) setUse({ ...use, to: [p.x, p.y] });
        return;
      }
      if (!mine || queue.current.length) return;
      if (!landing?.includes(to[1] * v.cols + to[0])) {
        const s =
          walker &&
          (use.do === 'blink'
            ? blinkTo(grid, walker, to, others, use.feet)
            : leapTo(grid, walker, to, others, {
                ...rules,
                feet: Math.min(leap! * (use.far ? 3 : 1), free ? Infinity : feet),
              }));
        setNote((s && !s.ok && s.why) || 'You can’t land there.');
        return;
      }
      const u = use;
      setUse(null);
      await send(
        u.do === 'blink'
          ? { m: 'blink', id: mine.id, to, feet: u.feet }
          : { m: 'leap', id: mine.id, to, ...(u.far ? { far: true } : {}) },
      );
      return;
    }
    const hit = [...tokens].reverse().find((k) => p.x >= k.x && p.x < k.x + k.size && p.y >= k.y && p.y < k.y + k.size);
    if (await touch(p, h, hit)) {
      setLook('');
      setHere(null);
      return;
    }
    const sq: [number, number] = [Math.floor(p.x), Math.floor(p.y)];
    setHere(!hit && !(here?.[0] === sq[0] && here[1] === sq[1]) && worthReading(hereAt(v, sq[0], sq[1])) ? sq : null);
    const on_ = hit ? undefined : boxes.find((x) => x.x === Math.floor(p.x) && x.y === Math.floor(p.y));
    if (on_) setInside(on_.id);
    setLook(hit && hit.id !== look ? hit.id : '');
  };
  const seen = tokens.find((k) => k.id === look);
  const reading = here ? hereAt(v, here[0], here[1]) : undefined;
  const away = (k: SeenToken) => (token && k.id !== token.id ? `${feetBetween(token, k)} feet away` : '');
  const standing = mine ? Math.floor(mine.speed / 10) * 5 : 0;
  const met = useRef<Set<string> | null>(null);
  useEffect(() => {
    const was = met.current;
    met.current = new Set(v.tokens.map((k) => k.id));
    const news = was ? v.tokens.filter((k) => !was.has(k.id) && !k.mine).map((k) => k.name) : [];
    if (news.length) {
      setNote(`${news.length > 2 ? `${news[0]} and ${news.length - 1} others` : news.join(' and ')} came into view.`);
      buzz([30, 40, 30]);
    }
  }, [v]);
  useEffect(() => {
    if (!note) return;
    const x = setTimeout(() => setNote(''), 5000);
    return () => clearTimeout(x);
  }, [note]);
  const says = note || (on && can && !exploring ? 'You’re in someone’s space. Keep moving; you can’t stop here.' : '');
  const spoken = !mine || exploring ? '' : `${feet} feet left.`;
  const doors =
    can && walker ? doorsBy(grid, walker).filter((d) => v.walls.some(([k, w]) => k === d.edge && w !== 'far')) : [];
  const carried = (v.things ?? []).filter((x) => x.by === mine?.id);
  const loose =
    can && walker ? (v.things ?? []).filter((x) => !x.by && !x.fixed && !x.full && inHand(grid, walker, x)) : [];
  // chests, piles and shops beside them; what is in one shows only from there
  const boxes =
    mine?.character && walker
      ? (v.things ?? []).filter((x) => (x.supply || (can && x.items?.length)) && (!x.by || x.by === mine.id))
      : [];
  const box = boxes.find((x) => x.id === inside);
  // what others carry and might lose: only from right beside them
  const rivals = can && token ? tokens.filter((k) => !k.mine && !k.mate && feetBetween(token, k) <= 5) : [];
  const theirs = mine?.tried ? [] : (v.things ?? []).filter((x) => x.grab && rivals.some((k) => k.id === x.by));
  const cures = [...carried, ...loose].filter((x) => x.heals);
  // someone has taken what they had
  const had = useRef<SeenThing[]>([]);
  useEffect(() => {
    const lost = had.current.filter((x) => (v.things ?? []).some((y) => y.id === x.id && y.by && y.by !== x.by));
    had.current = (v.things ?? []).filter((x) => x.by && v.mine.some((m) => m.id === x.by));
    if (!lost.length) return;
    const by = v.things!.find((y) => y.id === lost[0].id)!.by;
    setNote(`${v.tokens.find((k) => k.id === by)?.name ?? 'Someone'} took ${lost[0].name} from you!`);
    buzz([120, 60, 120]);
  }, [v]);
  const ears = useRef('');
  useEffect(() => {
    const key = JSON.stringify(v.heard ?? []);
    if (v.heard?.length && key !== ears.current) {
      setNote('You hear someone you can’t see. The question mark shows where.');
      buzz([40, 60, 40]);
    }
    ears.current = key;
  }, [v.heard]);
  const cheer = useRef(r.favor && `${r.favor.name} ${r.favor.round}`);
  useEffect(() => {
    const key = r.favor && `${r.favor.name} ${r.favor.round}`;
    if (key && key !== cheer.current)
      setNote(`The audience chose ${r.favor!.name}${r.favor!.on ? `, for ${r.favor!.on}` : ''}.`);
    cheer.current = key;
  }, [r.favor?.name, r.favor?.round]);
  const move = (what: 'take' | 'leave', x: SeenThing) => {
    setItems(null);
    void send({ m: what, id: mine!.id, thing: x.id });
  };
  const checks = t.v?.checks ?? [];
  const doing = mine && !(mine.character && AS) && (
    <a
      class="btn"
      href={mine.character ? `#/c/${mine.character}` : `#/creature/${mine.id}`}
      data-tip={
        mine.character
          ? 'Attacks, spells, features and items. Map brings you back.'
          : 'Its attacks and powers, with their rolls. Map brings you back.'
      }
    >
      {mine.character ? 'My actions' : 'What it can do'}
    </a>
  );
  const hide = (
    <button
      class="foldmap"
      aria-expanded={true}
      aria-label="Map only: hide the controls"
      data-tip="More room to look at the map. The controls come back on your turn."
      onClick={() => setShut(true)}
    >
      <Icon n="down" />
      Map only
    </button>
  );
  const waiting = r.next
    ? `${r.active ? `${r.active.name} is acting. ` : ''}You’re next.`
    : r.active
      ? `${r.active.name} is acting.`
      : 'Something you can’t see is acting.';

  return (
    <div class={`mapview${left ? ' lefty' : ''}`}>
      <h1 class="sr">Map</h1>
      <Board
        ref={board}
        scene={scene}
        marks={marks}
        tiles={tiles}
        tick={tick}
        faces="table/pic"
        onTap={(p, h) => void tap(p, h)}
        label={`Battle map. In view: ${tokens.map((k) => k.name).join(', ') || 'nobody'}. The list button names everyone in view.`}
      >
        <MapButtons board={board} me={token && (() => find())} />
        <div class="mapleft">
          {token && (
            <button
              class="maprange"
              data-tip="How far a spell, attack or feature reaches, and what it would cover"
              onClick={() => setPicking(true)}
            >
              Ranges
            </button>
          )}
          <button
            class="maplist"
            aria-label={`${tokens.length} in view`}
            data-tip="Everyone your character can see, with distances. Also the left-hand setting."
            onClick={() => setList(true)}
          >
            <Icon n="eye" />
            {tokens.length}
            <span class="roomy">in view</span>
          </button>
        </div>
        {r.tallies && (
          <p class="mapcounts" aria-label="Counters">
            {r.tallies.map((k) => (
              <span key={k.name}>
                {k.name} <b>{k.value}</b>
                {k.max !== undefined && `/${k.max}`}
              </span>
            ))}
          </p>
        )}
        {reading && !seen && !use && (
          <HereCard
            h={reading}
            away={token ? `${feetBetween(token, { x: reading.x, y: reading.y, size: 1 })} feet away` : ''}
            remove={can ? (area, by) => void send({ m: 'unlay', id: by, area }).then(() => setHere(null)) : undefined}
            onClose={() => setHere(null)}
          />
        )}
        {seen && !use && (
          <Card
            k={seen}
            away={away(seen)}
            suggest={r.suggest && !seen.mine && (!r.out || v.mine.length > 0)}
            tell={async (n) => {
              if (await tell({ do: 'suggest', targets: [seen.id], kind: 'damage', amount: n })) {
                say('Sent to the DM.');
                setLook('');
              }
            }}
            onClose={() => setLook('')}
          />
        )}
      </Board>
      {use ? (
        <section class="mapctl aim_" role="status" aria-label="Aiming">
          {use.do === 'show' ? (
            <>
              <div class="grow">
                <b>{use.aim.name}</b> <small>{reachWords(use.aim)}</small>
                <p>
                  {!cover
                    ? use.aim.shape
                      ? use.aim.shape.self
                        ? 'Tap the map to choose a direction.'
                        : 'Tap the map to aim it.'
                      : 'The yellow squares are in range.'
                    : caught!.length
                      ? `Covers ${caught!.map((k) => (k.mine ? 'you' : k.name)).join(', ')}.`
                      : 'Covers nobody you can see.'}
                  {cover && target && spell?.range && token && use.aim.shape?.kind !== 'around'
                    ? feetBetween(token, { x: Math.floor(target[0]), y: Math.floor(target[1]), size: 1 }) > spell.range
                      ? ' That is out of range.'
                      : ''
                    : ''}
                </p>
              </div>
              {cover && target && use.aim.lasts && can && (
                <button
                  data-tip="Marks these squares for everyone who can see them, with difficult terrain or fog if the spell makes it. It goes when you stop concentrating, or when you take it off."
                  onClick={() => {
                    const a = use.aim;
                    setUse(null);
                    void send({
                      m: 'lay',
                      id: mine!.id,
                      name: a.name.slice(0, 60),
                      shape: a.shape!,
                      to: target,
                      ...(a.slow ? { slow: true } : {}),
                      ...(a.smoke ? { smoke: true } : {}),
                    });
                  }}
                >
                  Put it on the map
                </button>
              )}
              <button onClick={() => setUse(null)}>Done</button>
            </>
          ) : (
            <>
              <b>{use.do === 'blink' ? 'Teleport' : 'Jump'}: tap a blue square.</b>
              <button onClick={() => setUse(null)}>Cancel</button>
            </>
          )}
        </section>
      ) : shut ? (
        <section class="mapctl shut" aria-label="Moving">
          <button class="foldmap" aria-expanded={false} onClick={() => setShut(false)}>
            <Icon n="up" />
            Show the controls
            {mine && can && !exploring && <small>{feet} ft left</small>}
            {!can && r.next && <small>You’re next</small>}
          </button>
        </section>
      ) : (
        <section class={`mapctl${can ? ' live' : ''}`} aria-label="Moving">
          {r.audience && !can && hide}
          {checks.length > 0 && (
            <div class="mapchecks">
              <Checks list={checks} tell={tell} />
            </div>
          )}
          {v.mine.length > 1 && (
            <Segmented
              label="Your characters"
              value={mine!.id}
              onSet={(id) => {
                if (!queue.current.length) setChosen(id);
              }}
              options={v.mine.map((m) => ({ id: m.id, name: m.name }))}
            />
          )}
          {r.audience && (!mine || !can) && (
            <AudiencePick
              a={r.audience}
              creatures={tokens.filter((k) => !k.mine)}
              tell={tell}
              onSquare={(favor, name) => setAim({ favor, name })}
            />
          )}
          {!mine ? (
            <p class="mapwait">
              <b>
                {r.out
                  ? r.won
                    ? 'You finished, and are watching the rest.'
                    : 'You’re out, and watching the rest.'
                  : r.here.length
                    ? 'You aren’t on the map yet.'
                    : 'You’re watching.'}
              </b>{' '}
              {r.out
                ? r.active
                  ? `${r.active.name} is acting.`
                  : ''
                : r.here.length
                  ? 'The DM puts you there.'
                  : 'This is what the whole party can see.'}
              <TimeLeft v={r} />
            </p>
          ) : !can ? (
            <div class="mapwait">
              <b>{mine.why === 'It isn’t your turn.' ? waiting : mine.why}</b>
              <TimeLeft v={r} mine={mine.turn} />
              {exploring ? (
                <span class="soft">The arrows come back when you can move again.</span>
              ) : mine.turn ? (
                <button class="primary" onClick={() => void tell({ do: 'end-turn', id: mine.id })}>
                  End my turn
                </button>
              ) : (
                <span class="soft">The controls appear on your turn.</span>
              )}
              {!mine.character && doing}
            </div>
          ) : (
            <>
              <div class="feet">
                {exploring ? (
                  <p data-tip="No fight is on, so nobody counts feet or turns. Walls and closed doors still stop you.">
                    <b>Exploring</b> <span class="soft">move freely</span>
                  </p>
                ) : (
                  <p data-tip="What’s left of your speed this turn. Blue squares are as far as you can get. A small number on an arrow is what that step costs, when it isn’t 5 feet.">
                    <b class="feetn">{free ? moved : feet}</b> {free ? 'ft moved' : `of ${mine.total} ft left`}
                  </p>
                )}
                <TimeLeft v={r} mine={mine.turn} plain />
                {!free && (
                  <div class="feetbar" aria-hidden="true">
                    <i style={{ width: `${mine.total ? (feet / mine.total) * 100 : 0}%` }} />
                  </div>
                )}
                {hide}
              </div>
              <div class="pad" role="group" aria-label="Move one square">
                {[0, 1, 2, 3, null, 4, 5, 6, 7].map((i) => {
                  if (i === null)
                    return (
                      <button key="me" class="padme" onClick={() => find()} aria-label="Find me on the map">
                        <Icon n="target" />
                      </button>
                    );
                  const [dx, dy, name] = DIRS[i];
                  const s = steps[i];
                  const ok = s.ok && (free || s.cost <= feet);
                  return (
                    <button
                      key={name}
                      class={`d${i}`}
                      aria-disabled={!ok}
                      aria-label={`Move ${name}${ok ? `, ${s.cost} feet` : ', not possible'}`}
                      onClick={() => step(dx, dy)}
                    >
                      <Icon n="up" />
                      {ok && !exploring && s.cost !== 5 && <small>{s.cost}</small>}
                    </button>
                  );
                })}
              </div>
              <div class="mapacts">
                <button
                  disabled={!mine.back || plan.length > 0}
                  data-tip="Go back one square and get the feet back. Not possible once a step has shown you something new."
                  onClick={() => void send({ m: 'back', id: mine.id })}
                >
                  <Icon n="undo" />
                  Undo step
                </button>
                {mine.prone && (
                  <button
                    data-tip="Costs half your speed. Crawling costs 5 extra feet for every square."
                    onClick={() => void send({ m: 'stand', id: mine.id })}
                  >
                    Stand up{!free && ` (${standing} ft)`}
                  </button>
                )}
                <button
                  data-tip="Jump, fly, teleport, or pass through things"
                  aria-pressed={ghost || !!token?.height}
                  onClick={() => setWays(true)}
                >
                  {ghost ? 'Passing through' : token?.height ? `Flying, ${token.height} ft up` : 'Jump, fly…'}
                </button>
                {doors.map((d) => (
                  <button
                    key={d.edge}
                    data-tip="A door beside you. You can also tap it on the map. Some are locked."
                    onClick={() =>
                      void send({ m: 'door', edge: d.edge, to: d.kind === 'open' ? 'door' : 'open', id: mine.id })
                    }
                  >
                    {d.kind === 'open' ? 'Close' : 'Open'} door{doors.length > 1 && ` (${d.side})`}
                  </button>
                ))}
                {cures.map((x) => (
                  <button
                    key={x.id}
                    data-tip="It is used up. In a fight it takes your bonus action."
                    onClick={() => void send({ m: 'consume', id: mine.id, thing: x.id })}
                  >
                    Use {x.name} (heals {x.heals})
                  </button>
                ))}
                {theirs.map((x) => (
                  <button
                    key={x.id}
                    data-tip="Uses your action. You roll Athletics or Sleight of Hand, whichever is better, against their Athletics or Acrobatics. Once a turn."
                    onClick={() => void send({ m: 'snatch', id: mine.id, thing: x.id })}
                  >
                    Snatch {x.name} from {rivals.find((k) => k.id === x.by)?.name}
                  </button>
                ))}
                {boxes.map((x) => (
                  <button key={x.id} data-tip="It costs nothing to look." onClick={() => setInside(x.id)}>
                    Look at {x.name}
                  </button>
                ))}
                {doing}
                {loose.length > 0 && (
                  <button
                    data-tip="Something beside you. It costs nothing."
                    onClick={() => (loose.length > 1 ? setItems('take') : move('take', loose[0]))}
                  >
                    Pick up {loose.length > 1 ? `(${loose.length})` : loose[0].name}
                  </button>
                )}
                {carried.length > 0 && (
                  <button
                    data-tip="It stays on this square, and anyone can pick it up."
                    onClick={() => (carried.length > 1 ? setItems('leave') : move('leave', carried[0]))}
                  >
                    Put down {carried.length > 1 ? `(${carried.length})` : carried[0].name}
                  </button>
                )}
                {!free && mine.dash < 3 && (
                  <button
                    data-tip={
                      mine.dash
                        ? 'Only if something lets you dash again, such as a rogue’s Cunning Action.'
                        : 'Uses your action. You can move that much farther this turn.'
                    }
                    onClick={() => void send({ m: 'dash', id: mine.id })}
                  >
                    {mine.dash ? 'Dash again' : `Dash (+${mine.speed} ft)`}
                  </button>
                )}
                <button
                  aria-pressed={!!mine.hiding || !!mine.invisible}
                  data-tip="Become invisible, or roll Stealth to hide from the others."
                  onClick={() => setSneaking(true)}
                >
                  <Icon n="hide" />
                  {[mine.invisible && 'Invisible', mine.hiding && `Hiding (${mine.hiding})`]
                    .filter(Boolean)
                    .join(', ') || 'Hide'}
                </button>
                {mine.turn && (
                  <button
                    class="primary"
                    data-tip="Asks for a second tap, so you can’t end it by accident."
                    onClick={() => {
                      if (ending) {
                        setEnding(false);
                        void tell({ do: 'end-turn', id: mine.id });
                      } else setEnding(true);
                    }}
                  >
                    {ending ? 'Tap again to end' : 'End my turn'}
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}
      {mine && (
        <p class="mapsays" role="status" aria-live="polite">
          {says && <span class="says_">{says}</span>}
          <span class="sr">{can && !says && spoken}</span>
        </p>
      )}
      {items && (
        <Dialog title={items === 'take' ? 'Pick up' : 'Put down'} onClose={() => setItems(null)}>
          <ul class="inview">
            {(items === 'take' ? loose : carried).map((x) => (
              <li key={x.id}>
                <button onClick={() => move(items, x)}>
                  <i class="swatch gem" style={{ background: x.color }} />
                  <span class="grow">
                    <b>{x.name}</b>
                  </span>
                  {x.worth ? <span>worth {x.worth}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {box?.supply && <StallAt char={mine!.character!} id={box.supply} onClose={() => setInside('')} />}
      {box && !box.supply && (
        <Chest
          edition={v.edition}
          t={box}
          onClose={() => setInside('')}
          take={(picks) => send({ m: 'loot', id: mine!.id, thing: box.id, picks })}
        />
      )}
      {ways && mine && (
        <Ways
          me={{ ...mine, moved }}
          v={v}
          height={token?.height ?? 0}
          ghost={ghost}
          setGhost={(on) => {
            setGhost(on);
            setWays(false);
          }}
          aim={setUse}
          send={send}
          note={note}
          onClose={() => setWays(false)}
        />
      )}
      {picking && (
        <RangePick
          character={mine?.character}
          pick={(a) => {
            setPicking(false);
            setLook('');
            setHere(null);
            setUse({ do: 'show', aim: a });
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {aim && (
        <div class="aiming" role="status">
          <b>{aim.name}: tap a square on the map.</b>
          <button onClick={() => setAim(null)}>Cancel</button>
        </div>
      )}
      {sneaking && mine && (
        <Sneak me={mine} ears={v.ears ?? 0} send={send} note={note} onClose={() => setSneaking(false)} />
      )}
      {list && (
        <Dialog title="In view" onClose={() => setList(false)}>
          <ul class="inview">
            {tokens.map((k) => (
              <li key={k.id}>
                <button
                  onClick={() => {
                    setList(false);
                    setLook(k.id);
                    board.current?.show(k.x + k.size / 2, k.y + k.size / 2, true);
                  }}
                >
                  <span class="grow">
                    <b>{k.name}</b>
                    {k.mine ? ' (you)' : k.mate ? ' (ally)' : ''}
                    {k.active && <span class="st here">Now</span>}
                    <small class="block">
                      {[
                        k.hp ? `${k.hp} HP` : k.health && HEALTH[k.health],
                        k.height && `${k.height} ft up`,
                        k.hiding && 'hiding',
                        ...(k.counts ?? []),
                        ...k.tags,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  </span>
                  <span>{away(k)}</span>
                </button>
              </li>
            ))}
            {!tokens.length && <li>Nobody.</li>}
          </ul>
          <div class="row between">
            <span>Controls for</span>
            <Segmented
              label="Controls for"
              value={left ? 'left' : 'right'}
              onSet={(h) => {
                setLeft(h === 'left');
                localStorage.setItem('mapHand', h);
              }}
              options={[
                { id: 'left', name: 'Left hand' },
                { id: 'right', name: 'Right hand' },
              ]}
            />
          </div>
          <p class="soft">
            Drag to look around and pinch to zoom. Touching the map never moves you, but tapping a door beside you opens
            or closes it. On a keyboard, use the arrow keys, and Q, E, Z and C for diagonals.
          </p>
        </Dialog>
      )}
    </div>
  );
}

/** Going unseen: invisible, hiding, or both. */
function Sneak({
  me,
  ears,
  send,
  note,
  onClose,
}: {
  me: Mine;
  /** feet within which the invisible are heard */ ears: number;
  send: (m: MapOp) => Promise<void>;
  note: string;
  onClose: () => void;
}) {
  const [die, setDie] = useState('');
  const n = Number(die);
  return (
    <Dialog title="Staying unseen" onClose={onClose}>
      <div class="stack">
        <section class="stack tight">
          <h3>Invisible</h3>
          <p>
            {me.invisible
              ? 'You’re gone from your rivals’ maps and turn order.'
              : 'For a spell or an item that makes you invisible. You disappear from your rivals’ maps.'}
          </p>
          {me.invisible && me.outlined && (
            <Note bad>You’re Outlined, so being invisible doesn’t help until that ends.</Note>
          )}
          {me.noticed && <Note bad>Someone heard you at the end of your last turn, and knows that square.</Note>}
          <button
            class={me.invisible ? '' : 'primary'}
            onClick={() => void send({ m: 'vanish', id: me.id, on: !me.invisible })}
          >
            {me.invisible ? 'Become visible' : 'I’m invisible'}
          </button>
        </section>
        <section class="stack tight">
          <h3>Hiding</h3>
          <p>
            {me.hiding
              ? `Your Stealth is ${me.hiding}. In dim light, only those whose passive Perception is that high see you.`
              : 'Hiding usually takes your action. It works behind something, in dim light, or while you’re invisible. In plain bright view, everyone still sees you.'}
          </p>
          {me.hid ? (
            <p class="soft">You’ve rolled to hide this turn.</p>
          ) : (
            <div class="row">
              <button onClick={() => void send({ m: 'hide', id: me.id })}>
                Roll Stealth{me.hiding ? ' again' : ''}
              </button>
              <form
                class="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (n >= 1 && n <= 20) void send({ m: 'hide', id: me.id, die: n }).then(() => setDie(''));
                }}
              >
                <label class="row">
                  or your own d20
                  <input
                    class="num"
                    inputMode="numeric"
                    placeholder="d20"
                    value={die}
                    onInput={(e) => setDie(e.currentTarget.value.replace(/\D/g, '').slice(0, 2))}
                  />
                </label>
                <button disabled={!(n >= 1 && n <= 20)}>Use it</button>
              </form>
            </div>
          )}
          {me.hiding && <button onClick={() => void send({ m: 'reveal', id: me.id })}>Stop hiding</button>}
        </section>
        {note && <Note bad>{note}</Note>}
        {me.away && <Note>You’re not here at the moment, so nobody sees or hears you.</Note>}
        {me.watched && !me.away && (
          <section class="stack tight">
            <h3>Who sees you now</h3>
            <ul class="watched">
              {me.watched.map((w) => (
                <li key={w.id} class={w.how}>
                  <b>{w.name}</b>
                  <br />
                  <small>{watchedText(w, me.hiding)}</small>
                </li>
              ))}
              {!me.watched.length && <li>Nobody is in your view.</li>}
            </ul>
            <small>This lists only those you can see yourself. Someone out of your sight may still see you.</small>
          </section>
        )}
        <details>
          <summary>How it works</summary>
          <dl class="sneakrules">
            <dt>Your allies</dt>
            <dd>Whoever shares sight or position with you on this map always sees you, and so does the DM.</dd>
            <dt>Invisible</dt>
            <dd>
              Nobody else sees you, however close. The exceptions are blindsight, truesight, tremorsense and See
              Invisibility, within their range. If you’re Outlined, as by Faerie Fire, being invisible doesn’t help.
            </dd>
            <dt>Being heard</dt>
            <dd>
              {ears
                ? `Invisible isn’t silent. When your turn ends, a rival within ${ears} feet learns which square you’re in, but still can’t see you. If you hide as well, they only do with a passive Perception of at least your Stealth.`
                : 'At this table nobody hears you by themselves. The DM may still point out your square.'}
            </dd>
            <dt>Hiding, not invisible</dt>
            <dd>
              Your Stealth counts in dim light: anyone whose passive Perception is at least as high sees you. In bright
              light with nothing between you, everyone sees you, whatever you rolled. Darkvision turns darkness into dim
              light.
            </dd>
            <dt>Both</dt>
            <dd>The safest: you can’t be seen, and only the most alert hear you.</dd>
            <dt>Sharing what they see</dt>
            <dd>A rival who can’t see you may have an ally who does. If they share sight, both see you.</dd>
            <dt>Giving yourself away</dt>
            <dd>
              Attacking or casting a spell ends the Invisibility spell, but not Greater Invisibility. An attack also
              gives away where you hide. The app doesn’t end either for you: press the buttons above. The light of a
              torch you carry still shows.
            </dd>
          </dl>
        </details>
      </div>
    </Dialog>
  );
}

function Card({
  k,
  away,
  suggest,
  tell,
  onClose,
}: {
  k: SeenToken;
  away: string;
  suggest: boolean;
  tell: (n: number) => void;
  onClose: () => void;
}) {
  const [n, setN] = useState('');
  return (
    <div class="mapcard" role="group" aria-label={k.name}>
      <div class="row between">
        <b>{k.name}</b>
        <button class="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon n="close" />
        </button>
      </div>
      <p>
        {[
          k.hp ? `${k.hp} HP` : k.health && HEALTH[k.health],
          k.ac !== undefined && `AC ${k.ac}`,
          k.height && `${k.height} ft up`,
          k.hiding && 'Hiding',
          ...(k.counts ?? []),
          away,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {k.tags.length > 0 && (
        <span class="tags_">
          {k.tags.map((t) => (
            <span class="tag_" key={t}>
              <Term tip={CONDITION[t]}>{t}</Term>
            </span>
          ))}
        </span>
      )}
      {suggest && (
        <form
          class="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(n)) tell(Number(n));
          }}
        >
          <input
            class="num"
            inputMode="numeric"
            placeholder="0"
            aria-label={`Damage to ${k.name}`}
            value={n}
            onInput={(e) => setN(e.currentTarget.value.replace(/\D/g, '').slice(0, 4))}
          />
          <button disabled={!Number(n)}>Suggest damage</button>
        </form>
      )}
    </div>
  );
}
