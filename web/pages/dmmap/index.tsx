/** The DM’s side of the battle map: moving anyone, drawing the place, painting the fog, and who shares sight with whom. */
import { asThem } from '../../as.ts';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  type Combatant,
  countsOf,
  type Encounter,
  isDown,
  inReserve,
  isPlace,
  nameOf,
  type Person,
  tagsOf,
} from '../../../shared/fight/index.ts';
import {
  at,
  type BattleMap,
  canSlide,
  eyesOf,
  floorAt,
  inside,
  lineOf,
  type MapOp,
  roomGrid,
  setWay,
  shiftArea,
  sights,
  sizeOf,
  spread,
  teamName,
  teamOf,
  TEAMS,
  viewMap,
  type WallKind,
  whereIs,
} from '../../../shared/map/index.ts';
import { api } from '../../api.ts';
import {
  Board,
  type BoardApi,
  type Held,
  type Marks,
  type Piece,
  type Point,
  type Scene,
  Tiles,
} from '../../board.tsx';
import { useFresh, usePings } from '../../live.ts';
import { AREA_TIP, AreaPanel, colorOf, KIT, type Kit, unready } from './areas.tsx';
import { floorHint, floorMarks, paintTo, wholeTiles } from './floor.tsx';
import { roomAt, roomMarks, type SlideRooms, wayAt } from './rooms.tsx';
import { boxOf, corner, dab, nearest, run } from './drawing.ts';
import { Lay } from './picture.tsx';
import { Setup } from './setup.tsx';
import { type Aim, type Paint, PEN, type Pen, type Tab } from './tools.ts';
import { MapButtons, sceneOf } from '../map.tsx';
import { StartPoint } from './startpoint.tsx';
import { Confirm, Dialog, errorText, Icon, Segmented, typing, useApp } from '../../ui.tsx';
import { uid } from '../../../shared/util.ts';
import type { Do } from '../fight/parts.tsx';
import { MovePanel } from './move.tsx';
import { BuildPanel } from './build.tsx';
import { FogPanel } from './fog.tsx';
import { AlliancePanel } from './alliances.tsx';

interface Props {
  e: Encounter;
  people: Record<string, Person>;
  act: Do;
  picked: string[];
  setPicked: (ids: string[]) => void;
  onAdd: () => void;
  detail: ComponentChildren;
  /** always in reach on the map */ top?: ComponentChildren;
  /** feet within which the invisible are noticed; 0 for never */ ears: number;
}

export function DmMap(p: Props) {
  const [laying, setLaying] = useState(false);
  const { say } = useApp();
  const have = useFresh<{ id: string; name: string; map?: string }[]>(
    () => api('GET', 'fights'),
    () => false,
    p.e.id,
  );
  const others = have.v?.filter((x) => x.map && x.id !== p.e.id) ?? [];
  const copy = async (id: string) => {
    try {
      const r = await api('GET', `fights/${id}/map`);
      await p.act({ do: 'map', map: { m: 'load', map: r.map } });
    } catch (x) {
      say(errorText(x), true);
    }
  };
  if (!p.e.map)
    return (
      <div class="panel stack tight" style={{ justifyItems: 'start' }}>
        <h2>No map yet</h2>
        <p>
          Use a picture of a map, or draw one on an empty grid. Players see it when you show it to them or a fight
          starts, and only the parts their characters can see.
        </p>
        {laying ? (
          <Lay {...p} onClose={() => setLaying(false)} inline />
        ) : (
          <div class="row">
            {others.length > 0 && (
              <select
                aria-label="Copy one of your maps"
                style={{ width: 'auto' }}
                value=""
                onChange={(x) => {
                  const id = x.currentTarget.value;
                  if (id) void copy(id);
                }}
              >
                <option value="">Copy one of your maps…</option>
                {others.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({x.map})
                  </option>
                ))}
              </select>
            )}
            <button class="primary" onClick={() => setLaying(true)}>
              <Icon n="map" />
              Use a picture
            </button>
            <button onClick={() => void p.act({ do: 'map', map: { m: 'new', cols: 24, rows: 18 } })}>
              Start with an empty grid
            </button>
          </div>
        )}
      </div>
    );
  return <Editor {...p} m={p.e.map} />;
}

function Editor({ e, m, people, act, picked, setPicked, onAdd, detail, top, ears }: Props & { m: BattleMap }) {
  const { say } = useApp();
  const board = useRef<BoardApi>(null);
  const page = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>('move');
  const [pen, setPen_] = useState(PEN);
  const setPen = (p: Partial<Pen>) => setPen_((was) => ({ ...was, ...p }));
  const { tool, wall, door, ground, lamp } = pen;
  const [size, setSize] = useState('1');
  const [kit, setKit] = useState<Kit>(KIT);
  const tune = (k: Partial<Kit>) => setKit((was) => ({ ...was, ...k }));
  const [paint, setPaint] = useState<Paint>('+');
  /** whose eyes the DM looks through: '' everything, 'all' the table, 't:<group>', 'c:<combatant>'. It changes nothing for anyone. */
  const [as, setAs] = useState('');
  /** whose fog the brush changes */
  const [layer, setLayer] = useState('all');
  /** while looking through someone's eyes, the rest can stay faintly visible */
  const [faint, setFaint] = useState(localStorage.getItem('mapFaint') === 'on');
  const [over, setOver] = useState<Point | null>(null);
  const [placing, setPlacing] = useState<string[]>([]);
  const [ask, setAsk] = useState<'picture' | 'drop' | null>(null);
  /** the next click points at a square: for everyone, whoever is selected, or whoever is close enough */
  const [aim, setAim] = useState<Aim>('');
  const pings = usePings();
  /** without the tools beside it */
  const [slim, setSlim] = useState(localStorage.getItem('mapSlim') === 'on');
  const [fold, setFold] = useState(false);
  const op = (map: MapOp) => act({ do: 'map', map });
  const name = (c: Combatant) => nameOf(c, people);
  const person = (c: Combatant) => (c.character ? people[c.character] : undefined);

  // ---- the picture, all of it: this is the DM
  const [tick, bump] = useState(0);
  const image = m.image?.id;
  const tiles = useMemo(
    () =>
      image
        ? new Tiles(
            image,
            () => fetch(asThem(`/api/maps/${image}/squares`)),
            () => bump((n) => n + 1),
          )
        : undefined,
    [image],
  );
  useEffect(() => {
    void tiles?.need([0]);
    return () => tiles?.close();
  }, [tiles]);

  // ---- what is being drawn or dragged right now
  const [draft, setDraft] = useState<{
    cells?: number[];
    edges?: string[];
    move?: Record<string, [number, number]>;
    measure?: Marks['measure'];
    slide?: Marks['slide'];
  }>({});
  const drag = useRef<{
    kind: string;
    from: Point;
    last: [number, number];
    cells: Set<number>;
    edges: Set<string>;
    id?: string;
    moved?: boolean;
  } | null>(null);
  /** arrow keys come faster than the server answers */
  const [ahead, setAhead] = useState<Record<string, [number, number]>>({});
  const line = useRef(Promise.resolve());
  const waiting = useRef(0);
  const place = (to: Record<string, [number, number]>) => {
    setAhead((a) => ({ ...a, ...to }));
    waiting.current++;
    line.current = line.current.then(async () => {
      await op({ m: 'place', at: to });
      if (!--waiting.current) setAhead({});
    });
  };
  const spot = (id: string): [number, number] | undefined =>
    ahead[id] ?? (m.tokens[id] && [m.tokens[id].x, m.tokens[id].y]);

  // someone who has left the fight, or a group nobody is in any more
  const exists = (k: string) =>
    k === '' ||
    k === 'all' ||
    (k.startsWith('t:')
      ? e.combatants.some((c) => teamOf(m, c) === k.slice(2))
      : e.combatants.some((c) => c.id === k.slice(2)));
  const eye = exists(as) ? as : '';
  const who = exists(layer) ? layer : 'all';
  const members = (k: string) =>
    k.startsWith('t:')
      ? e.combatants.filter((c) => teamOf(m, c) === k.slice(2))
      : k.startsWith('c:')
        ? e.combatants.filter((c) => c.id === k.slice(2))
        : [];
  const see = useMemo(() => sights({ combatants: e.combatants, map: m }, people), [m, e.combatants, people]);
  const eyeIds = eye === 'all' ? ('all' as const) : members(eye).map((c) => c.id);
  const sight = useMemo(() => (eye ? (eyeIds === 'all' ? see.all() : see.any(eyeIds)) : undefined), [eye, see]);
  /** The very view a player's own device would get. */
  const theirs = useMemo((): (Scene & Pick<Marks, 'heard'>) | undefined => {
    if (!sight || faint) return undefined;
    const v = viewMap(
      { ...e, map: m },
      people,
      sight,
      (c) => see.sees(eyeIds, c),
      (c) => ({
        id: c.id,
        name: name(c),
        foe: c.side === 'foe',
        tags: tagsOf(c, person(c)).map((x) => x.text),
        hp: `${Math.max(0, (person(c) ?? c).hp)}/${(person(c) ?? c).max}`,
        down: isDown(c, person(c)),
        ...(c.id === e.active ? { active: true } : {}),
        ...(c.color ? { color: c.color } : {}),
      }),
      [],
    );
    const pieces = v.tokens.map((t): Piece => {
      const c = e.combatants.find((x) => x.id === t.id)!;
      const to = draft.move?.[t.id] ?? spot(t.id);
      return {
        ...t,
        ...(to ? { x: to[0], y: to[1] } : {}),
        ...(c.image ? { image: c.image } : {}),
        ...(eye === `c:${t.id}` ? { mine: true } : {}),
      };
    });
    return { ...sceneOf(v), pieces };
  }, [sight, faint, see, e, m, people, draft.move, ahead]);
  const whole: Scene = useMemo(
    () => ({
      cols: m.cols,
      rows: m.rows,
      ground: m.ground,
      walls: Object.entries(m.walls),
      lamps: m.lamps.map((l) => [l.x, l.y]),
      veil: true,
      ...(m.areas ? { areas: m.areas } : {}),
      ...(m.floor
        ? {
            floor: Array.from({ length: m.cols * m.rows }, (_, i) =>
              floorAt(m, i % m.cols, Math.floor(i / m.cols)),
            ).join(''),
          }
        : {}),
      ...(m.things ? { things: m.things.map((t) => ({ ...t, ...whereIs(m, t) })) } : {}),
      ...(sight ? { squares: sight.level.reduce((t, v) => t + v, '') } : {}),
      pieces: e.combatants.flatMap((c): Piece[] => {
        const t = m.tokens[c.id];
        const to = draft.move?.[c.id] ?? spot(c.id);
        if (!t || !to) return [];
        const v = person(c) ?? c;
        return [
          {
            id: c.id,
            x: to[0],
            y: to[1],
            size: sizeOf(c, t),
            ...(t.height ? { height: t.height } : {}),
            ...(t.stealth ? { hiding: t.stealth } : {}),
            name: name(c),
            foe: c.side === 'foe',
            tags: tagsOf(c, person(c)).map((x) => x.text),
            counts: countsOf(e, c).map((k) => `${k.name}: ${k.value}`),
            hp: `${Math.max(0, v.hp)}/${v.max}`,
            down: isDown(c, person(c)),
            ...(c.id === e.active ? { active: true } : {}),
            ...(c.color ? { color: c.color } : {}),
            ...(c.image ? { image: c.image } : {}),
            ghost: sight ? !see.sees(eyeIds, c) : !!c.hidden,
          },
        ];
      }),
    }),
    [m, e, people, sight, draft.move, ahead],
  );
  const scene = theirs ?? whole;
  const marks: Marks = {
    picked,
    pings,
    heard: theirs ? theirs.heard : m.heard,
    measure: draft.measure,
    slide: draft.slide,
    rooms: tab === 'areas' && kit.part === 'rooms' ? roomMarks(m, kit.rooms, over) : undefined,
    floor: tab === 'areas' && kit.part === 'floor' ? floorMarks(m, kit.floor, over) : undefined,
    strokes: tab === 'fog' ? m.brush[who] : undefined,
    cells: draft.cells
      ? [
          {
            at: draft.cells,
            color:
              tab === 'fog'
                ? paint === '+'
                  ? '#55e08a77'
                  : paint === '-'
                    ? '#ff5b4477'
                    : '#ffffff66'
                : tab === 'areas' && kit.part === 'areas' && kit.how === 'cut' && !kit.fresh
                  ? '#ff5b4477'
                  : '#ffd35c77',
          },
        ]
      : [],
    edges: draft.edges ? [{ list: draft.edges, color: tool === 'erase' ? '#ff5b44' : '#ffb52e' }] : [],
  };
  /** A door, secret ones too, close to where the mouse is. */
  const doorAt = (q: Point, within = 0.28) => {
    const k = nearest(m, q);
    const kind = k && k.off < within ? m.walls[k.edge] : undefined;
    return k && kind && kind !== 'wall' && kind !== 'window' ? { edge: k.edge, kind } : undefined;
  };
  const tokenAt = (q: Point) =>
    e.combatants
      .filter((c) => m.tokens[c.id] && scene.pieces.some((x) => x.id === c.id))
      .reverse()
      .find((c) => {
        const [x, y] = spot(c.id)!;
        const s = sizeOf(c, m.tokens[c.id]);
        return q.x >= x && q.y >= y && q.x < x + s && q.y < y + s;
      });

  const aimed = aim === 'picked' ? picked.filter((id) => e.combatants.some((c) => c.id === id && c.character)) : [];
  const point = async (x: number, y: number) => {
    if (aim === 'picked' && !aimed.length) {
      say('Select the characters who should see it first.', true);
      return;
    }
    try {
      const r = await api<{ heard: string[] | null }>('POST', 'table/ping', {
        fight: e.id,
        x,
        y,
        ...(aim === 'picked' ? { ids: aimed } : aim === 'all' ? {} : { within: Number(aim) }),
      });
      if (r.heard) say(r.heard.length ? `${r.heard.join(', ')} noticed.` : 'Nobody is close enough to notice.');
    } catch (z) {
      say(errorText(z), true);
    }
  };
  /** Shows one creature's square to one player, for a moment. */
  const pointOut = async (to: Combatant, c: Combatant) => {
    const t = m.tokens[c.id];
    try {
      await api('POST', 'table/ping', { fight: e.id, x: t.x, y: t.y, ids: [to.id] });
      say(`${name(to)}’s player sees a ring on that square.`);
    } catch (z) {
      say(errorText(z), true);
    }
  };
  /** Slides a row or column of rooms. The chosen room stays chosen where it ends up. */
  const slideRooms: SlideRooms = async (line, n, by) => {
    const r = m.rooms;
    if (!r) return;
    if (!canSlide(m, r, line, n)) {
      say(`A room in that ${line === 'row' ? 'row' : 'column'} never moves.`, true);
      return;
    }
    if (!(await op({ m: 'slide', line, n, by }))) return;
    const l = lineOf(roomGrid(m, r.size), line, n);
    setKit((was) => {
      const i = l.indexOf(was.rooms.at ?? -1);
      return i < 0 ? was : { ...was, rooms: { ...was.rooms, at: l[(i + by + l.length) % l.length] } };
    });
  };
  const pickRoom = (q: Point) => {
    const i = m.rooms && roomAt(m, m.rooms, q);
    tune({ rooms: { ...kit.rooms, at: i === kit.rooms.at ? undefined : i } });
  };
  const onTap = (q: Point) => {
    const x = Math.floor(q.x);
    const y = Math.floor(q.y);
    if (!inside(m, x, y)) return;
    if (aim && tab === 'move') {
      void point(x, y);
      return;
    }
    if (tab === 'areas') {
      if (kit.part === 'areas') {
        const hit = m.areas?.findLast((a) => a.at.includes(at(m, x, y)));
        tune({ area: hit && hit.id !== kit.area ? hit.id : '', how: 'move' });
        return;
      }
      if (kit.part === 'rooms' && m.rooms) {
        const v = kit.rooms.mode === 'ways' ? wayAt(m, m.rooms, q) : undefined;
        if (v) {
          const { size, still } = m.rooms;
          void op({ m: 'rooms', put: { size, still, doors: setWay(m, m.rooms, v.room, v.side, !v.open) } });
        } else pickRoom(q);
        return;
      }
      if (kit.part !== 'things') return;
      const it = m.things?.find((t) => t.id === kit.thing);
      const here = it
        ? undefined
        : m.things?.findLast((t) => {
            const p = whereIs(m, t);
            return p.x === x && p.y === y;
          });
      if (here) tune({ thing: here.id });
      else if (it) {
        const { by, ...rest } = it;
        void op({ m: 'thing', put: { ...rest, x, y } });
      } else if (unready(kit.mold)) say(unready(kit.mold), true);
      else void op({ m: 'thing', put: { ...kit.mold, id: uid(), x, y } });
      return;
    }
    if (tab === 'move' || tab === 'groups' || tab === 'setup') {
      if (placing.length) {
        void op({ m: 'place', at: spread({ combatants: e.combatants, map: m }, people, placing, x, y) });
        setPlacing([]);
        return;
      }
      const door_ = doorAt(q);
      if (door_) {
        void op({ m: 'door', edge: door_.edge, to: door_.kind === 'open' || door_.kind === 'ajar' ? 'door' : 'open' });
        if (door_.kind === 'secret')
          say(
            'Secret door opened. Players can see it now. Click it again to close it, and it looks like a wall once more.',
          );
        if (door_.kind === 'ajar') say('Closed. Players see a plain wall there again.');
        return;
      }
    }
  };
  const onDrag = (what: 'start' | 'move' | 'end' | 'cancel', q: Point, held: Held): boolean | void => {
    if (what === 'start') {
      const [x, y] = [Math.floor(q.x), Math.floor(q.y)];
      const start = (kind: string, id?: string) => {
        drag.current = { kind, from: q, last: corner(m, q), cells: new Set(), edges: new Set(), id };
      };
      if (tab === 'areas') {
        if (!inside(m, x, y) || kit.part === 'things') return false;
        if (kit.part === 'rooms') {
          if (!m.rooms || kit.rooms.mode !== 'move') return false;
          start('rooms');
          return true;
        }
        const a = m.areas?.find((k) => k.id === kit.area);
        if (kit.part === 'floor' ? !m.floor : !kit.fresh && !a) return false;
        if (kit.part === 'areas' && !kit.fresh && kit.how === 'move') {
          if (!a!.at.includes(at(m, x, y))) return false;
          start('area', a!.id);
          return true;
        }
        start(kit.part !== 'floor' && size === 'box' ? 'box' : 'brush');
        onDrag('move', q, held);
        return true;
      }
      if (tab === 'fog' || tab === 'build') {
        if (!inside(m, x, y)) return false;
        const kind = tab === 'fog' || tool === 'ground' ? (size === 'box' ? 'box' : 'brush') : tool;
        start(kind);
        onDrag('move', q, held);
        return true;
      }
      // right on a door, even with someone standing beside it, the click is for the door
      if (aim && tab === 'move') return false;
      if (placing.length || doorAt(q, 0.13)) return false;
      const c = tokenAt(q);
      if (c) {
        if (held.shift || held.ctrl)
          setPicked(picked.includes(c.id) ? picked.filter((i) => i !== c.id) : [...picked, c.id]);
        else if (!picked.includes(c.id)) setPicked([c.id]);
        start('token', c.id);
        return true;
      }
      if (held.shift) {
        start('measure');
        return true;
      }
      return false;
    }
    const d = drag.current;
    if (!d) return;
    if (what === 'cancel') {
      drag.current = null;
      setDraft({});
      return;
    }
    if (d.kind === 'rooms') {
      const r = m.rooms;
      if (!r) return;
      const [dx, dy] = [q.x - d.from.x, q.y - d.from.y];
      // which way it goes is settled once, so the row doesn't jump to a column half way
      if (!d.id && Math.max(Math.abs(dx), Math.abs(dy)) * held.px > (held.finger ? 14 : 5))
        d.id = Math.abs(dx) >= Math.abs(dy) ? 'row' : 'col';
      const row = d.id === 'row';
      const n = Math.floor((row ? d.from.y : d.from.x) / r.size);
      const free = d.id ? canSlide(m, r, row ? 'row' : 'col', n) : false;
      const off = free ? Math.max(-r.size, Math.min(r.size, row ? dx : dy)) : 0;
      if (what === 'end') {
        drag.current = null;
        setDraft({});
        if (!d.id) pickRoom(d.from);
        else if (!free || Math.abs(off) >= r.size * 0.35) void slideRooms(row ? 'row' : 'col', n, off < 0 ? -1 : 1);
      } else if (d.id) setDraft({ slide: { row, n, off, size: r.size, stuck: !free } });
      return;
    }
    if (d.kind === 'brush') {
      // tiles are painted whole, however wide the brush is set elsewhere
      const tiles = tab === 'areas' && kit.part === 'floor';
      const [a, b] = [d.from, q];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
      for (let i = 0; i <= n; i++)
        dab(m, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, tiles ? 1 : Number(size)).forEach(
          (i) => d.cells.add(i),
        );
      d.from = q;
      setDraft({ cells: tiles ? wholeTiles(m, [...d.cells]) : [...d.cells] });
    }
    if (d.kind === 'box') {
      const cells = boxOf(m, d.from, q);
      d.cells = new Set(cells);
      setDraft({ cells });
    }
    if (d.kind === 'wall') {
      const c = corner(m, q);
      if (Math.hypot(c[0] - q.x, c[1] - q.y) < 0.42) {
        run(d.last, c).forEach((k) => d.edges.add(k));
        d.last = c;
      }
      setDraft({ edges: [...d.edges] });
    }
    if (d.kind === 'room') {
      const [a, b] = [corner(m, d.from), corner(m, q)];
      d.edges = new Set([...run(a, b), ...run(b, a)]);
      setDraft({ edges: [...d.edges] });
    }
    if (d.kind === 'erase') {
      const k = nearest(m, q);
      if (k && k.off < 0.3 && m.walls[k.edge]) d.edges.add(k.edge);
      setDraft({ edges: [...d.edges] });
    }
    if (d.kind === 'door') {
      const k = nearest(m, q);
      setDraft({ edges: k ? [k.edge] : [] });
      d.edges = new Set(k ? [k.edge] : []);
    }
    if (d.kind === 'area') {
      const a = m.areas?.find((k) => k.id === d.id);
      if (!a) return;
      const [dx, dy] = [Math.round(q.x - d.from.x), Math.round(q.y - d.from.y)];
      if (what === 'end') {
        drag.current = null;
        setDraft({});
        if (dx || dy) void op({ m: 'area-move', id: a.id, dx, dy });
      } else setDraft({ cells: shiftArea(m, a, dx, dy).at });
      return;
    }
    if (d.kind === 'measure')
      setDraft({
        measure: {
          from: [d.from.x, d.from.y],
          to: [q.x, q.y],
          text: `${5 * Math.max(Math.abs(Math.floor(q.x) - Math.floor(d.from.x)), Math.abs(Math.floor(q.y) - Math.floor(d.from.y)))} ft`,
        },
      });
    if (d.kind === 'token' && d.id) {
      const [ox, oy] = [Math.round(q.x - d.from.x), Math.round(q.y - d.from.y)];
      d.moved = d.moved || ox !== 0 || oy !== 0;
      const group = picked.includes(d.id) ? picked : [d.id];
      const move: Record<string, [number, number]> = {};
      for (const id of group) {
        const was = m.tokens[id];
        if (!was) continue;
        const s = sizeOf(
          e.combatants.find((c) => c.id === id)!,
          was,
        );
        move[id] = [Math.max(0, Math.min(m.cols - s, was.x + ox)), Math.max(0, Math.min(m.rows - s, was.y + oy))];
      }
      const [t, to] = [m.tokens[d.id], move[d.id]];
      const s =
        t &&
        sizeOf(
          e.combatants.find((c) => c.id === d.id)!,
          t,
        ) / 2;
      if (t && to)
        setDraft(
          d.moved
            ? {
                move,
                measure: {
                  from: [t.x + s!, t.y + s!],
                  to: [to[0] + s!, to[1] + s!],
                  text: `${5 * Math.max(Math.abs(to[0] - t.x), Math.abs(to[1] - t.y))} ft`,
                },
              }
            : {},
        );
      if (what === 'end') {
        drag.current = null;
        setDraft({});
        if (d.moved && Object.entries(move).some(([id, [x, y]]) => m.tokens[id].x !== x || m.tokens[id].y !== y))
          place(move);
      }
      return;
    }
    if (what !== 'end') return;
    drag.current = null;
    setDraft({});
    const cells = [...d.cells];
    const edges = [...d.edges];
    if (tab === 'areas') {
      if (!cells.length) return;
      if (kit.part === 'floor') {
        void op({ m: 'tiles', at: cells, to: paintTo(m, cells, kit.floor.paint) });
        return;
      }
      const a = m.areas?.find((k) => k.id === kit.area);
      if (kit.fresh) {
        const id = uid();
        const n = m.areas?.length ?? 0;
        const smoke = kit.fresh === 'smoke';
        void op({
          m: 'area',
          put: {
            id,
            name: smoke ? 'Smoke' : `Area ${n + 1}`,
            color: smoke ? '#7d8a90' : colorOf(n),
            at: cells,
            ...(smoke ? { smoke: true } : {}),
          },
        });
        tune({ fresh: undefined, area: id, how: 'move' });
      } else if (a)
        void op({
          m: 'area',
          put: {
            ...a,
            at: kit.how === 'cut' ? a.at.filter((i) => !d.cells.has(i)) : [...new Set([...a.at, ...cells])],
          },
        });
      return;
    }
    if (tab === 'fog') {
      if (cells.length) void op({ m: 'brush', who, at: cells, to: paint });
      return;
    }
    if (d.kind === 'brush' || d.kind === 'box') {
      if (cells.length) void op({ m: 'ground', at: cells, to: ground });
      return;
    }
    if (d.kind === 'lamp') {
      const [x, y] = [Math.floor(q.x), Math.floor(q.y)];
      if (!inside(m, x, y)) return;
      const here = m.lamps.filter((l) => l.x !== x || l.y !== y);
      const [bright, dim] = lamp.split(',').map(Number);
      void op({
        m: 'lamps',
        lamps:
          here.length < m.lamps.length ? here : [...here, { id: `l${Date.now().toString(36)}`, x, y, bright, dim }],
      });
      if (m.light === 'bright') say('Lights matter once the map’s own light is dim or dark. Change that under Setup.');
      return;
    }
    if (d.kind === 'measure' || !edges.length) return;
    // clicking a door of the same kind again turns it back into wall
    void op({
      m: 'walls',
      set: Object.fromEntries(
        edges.map(
          (k) =>
            [k, d.kind === 'erase' ? '' : d.kind === 'door' ? (m.walls[k] === door ? 'wall' : door) : wall] as [
              string,
              WallKind | '',
            ],
        ),
      ),
    });
  };

  const keys = useRef<(ev: KeyboardEvent) => void>(() => {});
  keys.current = (ev) => {
    if (ev.key === 'Escape') {
      setAim('');
      if (placing.length) setPlacing([]);
      return;
    }
    if (typing(ev) || ev.ctrlKey || ev.metaKey || ev.altKey || (ev.target as HTMLElement).matches?.('input')) return;
    const d = (
      { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<
        string,
        [number, number]
      >
    )[ev.key];
    if (d && tab === 'areas' && kit.part === 'rooms' && m.rooms && kit.rooms.at !== undefined) {
      if ((ev.target as HTMLElement).matches?.('select')) return;
      ev.preventDefault();
      const { w } = roomGrid(m, m.rooms.size);
      const at_ = kit.rooms.at;
      void slideRooms(d[0] ? 'row' : 'col', d[0] ? Math.floor(at_ / w) : at_ % w, (d[0] || d[1]) as 1 | -1);
      return;
    }
    const on = picked.filter((id) => m.tokens[id]);
    if (!d || !on.length) return;
    ev.preventDefault();
    place(
      Object.fromEntries(
        on.map((id) => {
          const [x, y] = spot(id)!;
          const s = sizeOf(
            e.combatants.find((c) => c.id === id)!,
            m.tokens[id],
          );
          return [id, [Math.max(0, Math.min(m.cols - s, x + d[0])), Math.max(0, Math.min(m.rows - s, y + d[1]))]];
        }),
      ),
    );
  };
  useEffect(() => {
    const g = (ev: KeyboardEvent) => keys.current(ev);
    addEventListener('keydown', g);
    return () => removeEventListener('keydown', g);
  }, []);
  const show = (id: string, always = false) => {
    const t = m.tokens[id];
    const c = e.combatants.find((x) => x.id === id);
    if (t && c) board.current?.show(t.x + sizeOf(c, t) / 2, t.y + sizeOf(c, t) / 2, always);
  };
  useEffect(() => {
    board.current?.fit();
  }, [m.cols, m.rows]);
  useEffect(() => {
    if (e.active) show(e.active);
  }, [e.active]);

  // whoever is out, and the place itself, aren't waiting to be put down
  const off = e.combatants.filter((c) => !m.tokens[c.id] && !c.ko && !isPlace(e, c) && !inReserve(e, c));
  const sel = e.combatants.filter((c) => picked.includes(c.id) && m.tokens[c.id]);
  const people_ = e.combatants.filter((c) => c.character);
  const rest = e.combatants.filter((c) => !c.character);
  const teams = TEAMS.filter((t) => e.combatants.some((c) => teamOf(m, c) === t.id));
  const nameOfKey = (k: string) =>
    k === 'all' ? 'everyone' : k.startsWith('t:') ? teamName(k.slice(2)) : members(k)[0] ? name(members(k)[0]) : '';
  const someone = (
    <>
      {teams.length > 0 && (
        <optgroup label="Groups">
          {teams.map((t) => (
            <option key={t.id} value={`t:${t.id}`}>
              {t.name}
            </option>
          ))}
        </optgroup>
      )}
      {people_.length > 0 && (
        <optgroup label="Characters">
          {people_.map((c) => (
            <option key={c.id} value={`c:${c.id}`}>
              {name(c)}
            </option>
          ))}
        </optgroup>
      )}
      {rest.length > 0 && (
        <optgroup label="Monsters and others">
          {rest.map((c) => (
            <option key={c.id} value={`c:${c.id}`}>
              {name(c)}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
  /** In a sentence, what limits this person's sight. */
  const limits = (c: Combatant) => {
    const t = m.tokens[c.id];
    const x = eyesOf(c, person(c));
    if (!t) return `${name(c)} isn’t on the map yet, so there is little to see.`;
    if (x.blind && !x.sharp) return `${name(c)} can’t see right now: blinded or unconscious.`;
    const has = [
      x.dark && `darkvision ${x.dark} ft`,
      x.sharp && `blindsight or truesight ${x.sharp} ft`,
      t.lamp && `a light reaching ${t.lamp[1]} ft`,
    ]
      .filter(Boolean)
      .join(', ');
    return m.light === 'dark'
      ? has
        ? `The map is dark. ${name(c)} has ${has}.`
        : `The map is dark, and ${name(c)} has no darkvision or light: only their own square and lit places show.`
      : m.light === 'dim'
        ? `The map is dimly lit${has ? `. ${name(c)} has ${has}` : ''}.`
        : 'The map is brightly lit, so only walls limit sight.';
  };
  const watcher = eye.startsWith('c:') ? members(eye)[0] : undefined;
  const square =
    over && inside(m, Math.floor(over.x), Math.floor(over.y))
      ? ([Math.floor(over.x), Math.floor(over.y)] as const)
      : undefined;
  /** What the square under the mouse is to whoever is being looked through, or who can see it. */
  const told = useMemo(() => {
    if (!square || (tab !== 'fog' && !eye)) return '';
    const [x, y] = square;
    if (watcher) return `This square: ${see.why(watcher.id, x, y, name)}`;
    const l = (eye.startsWith('t:') ? members(eye) : e.combatants.filter((c) => c.character))
      .filter((c) => see.of(c.id).level[at(m, x, y)] >= 2)
      .map(name);
    return `This square is seen by ${l.length ? l.join(', ') : 'nobody'}.`;
  }, [square?.[0], square?.[1], tab, eye, see]);
  const overDoor =
    over && !(aim && tab === 'move') && (tab === 'move' || tab === 'groups' || tab === 'setup') && !placing.length
      ? doorAt(over)
      : undefined;
  const sizes = (
    <Segmented
      label="Brush"
      value={size}
      onSet={setSize}
      options={[
        { id: '1', name: '1', tip: 'One square at a time' },
        { id: '3', name: '3', tip: 'A brush three squares wide' },
        { id: '5', name: '5', tip: 'A brush five squares wide' },
        { id: 'box', name: 'Box', tip: 'Drag from corner to corner to fill a rectangle' },
      ]}
    />
  );
  const hint =
    aim && tab === 'move'
      ? aim === 'picked' && !aimed.length
        ? 'Select the characters who should see it, in the list.'
        : `Click a square to point at it. ${aim === 'all' ? 'Every player sees it.' : aim === 'picked' ? `Only ${aimed.map((id) => name(e.combatants.find((c) => c.id === id)!)).join(', ')} will see it.` : `Only characters within ${aim} ft see it.`}`
      : placing.length
        ? `Click the map to place ${placing.length === 1 ? name(e.combatants.find((c) => c.id === placing[0])!) : `${placing.length} combatants`}. Escape cancels.`
        : overDoor
          ? {
              secret: 'Secret door. Click to open it.',
              locked: 'Locked door. Click to open it.',
              door: 'Closed door. Click to open it.',
              open: 'Open door. Click to close it.',
              ajar: 'Open secret door. Click to close it: players see a plain wall again.',
            }[overDoor.kind]
          : tab === 'areas' && kit.part === 'floor' && m.floor && square
            ? floorHint(m, kit.floor, ...square)
            : '';

  return (
    <div ref={page} class={`dmmap${slim ? ' slim_' : ''}`} data-edit={tab === 'move' ? undefined : tab}>
      <div class="mapside">
        <nav class="maptabs" aria-label="Map tools">
          {(
            [
              ['move', 'Move', 'Place and move anyone, open doors, and control when players may move'],
              ['build', 'Build', 'Draw walls, doors, terrain and lights'],
              ['fog', 'Fog', 'Show or hide squares by hand, for everyone, a group or one person'],
              ['areas', 'Areas', AREA_TIP],
              ['groups', 'Alliances', 'Choose who shares with whom'],
              ['setup', 'Setup', 'Picture, size, light, what allies share, and other rules for this map'],
            ] as [Tab, string, string][]
          ).map(([k, n, tip]) => (
            <button
              key={k}
              data-tip={tip}
              aria-pressed={tab === k}
              onClick={() => {
                if (k === 'build') setAs('');
                setTab(k);
                setPlacing([]);
                setAim('');
                setDraft({});
                drag.current = null;
                // on a phone the tools lie under the map, so bring both into view together
                if (k !== 'move' && matchMedia('(max-width: 999px)').matches)
                  requestAnimationFrame(() => page.current?.scrollIntoView({ block: 'start' }));
              }}
            >
              {n}
            </button>
          ))}
        </nav>
        <div class="mapsidein stack tight">
          {tab === 'move' && (
            <MovePanel
              {...{
                act,
                e,
                m,
                op,
                name,
                person,
                detail,
                onAdd,
                picked,
                setPicked,
                off,
                sel,
                placing,
                setPlacing,
                aim,
                setAim,
                fold,
                setFold,
                limits,
                setAs,
                show,
                see,
                ears,
                pointOut,
              }}
            />
          )}
          {tab === 'build' && <BuildPanel {...{ m, pen, setPen, sizes }} />}
          {tab === 'fog' && (
            <FogPanel {...{ m, op, who, setLayer, paint, setPaint, eye, setAs, nameOfKey, someone, sizes }} />
          )}
          {tab === 'areas' && (
            <AreaPanel {...{ e, m, people, op, act, kit, sizes }} set={tune} onSize={setSize} slide={slideRooms} />
          )}
          {tab === 'groups' && <AlliancePanel {...{ e, m, op, act, name, people_, rest }} />}
          {tab === 'setup' && <StartPoint {...{ e, op }} />}
          {tab === 'setup' && <Setup {...{ m, op }} picture={() => setAsk('picture')} drop={() => setAsk('drop')} />}
        </div>
      </div>
      <div class="mapmain">
        <Board
          ref={board}
          top={60}
          scene={scene}
          marks={marks}
          tiles={tiles}
          tick={tick}
          onTap={onTap}
          onDrag={onDrag}
          onHover={(q) =>
            setOver((was) =>
              q &&
              was &&
              !draft.move &&
              Math.floor(q.x * 6) === Math.floor(was.x * 6) &&
              Math.floor(q.y * 6) === Math.floor(was.y * 6)
                ? was
                : q,
            )
          }
          cursor={
            tab === 'areas' && kit.part === 'rooms'
              ? !m.rooms
                ? undefined
                : kit.rooms.mode === 'ways'
                  ? 'pointer'
                  : draft.slide
                    ? 'grabbing'
                    : 'grab'
              : placing.length ||
                  (aim && tab === 'move') ||
                  tab === 'build' ||
                  tab === 'fog' ||
                  (tab === 'areas' &&
                    (kit.part !== 'floor' || !!m.floor) &&
                    (kit.part !== 'areas' || !!kit.fresh || kit.how !== 'move'))
                ? 'crosshair'
                : overDoor
                  ? 'pointer'
                  : undefined
          }
          label={`Battle map with ${scene.pieces.length} combatants. The list beside it selects them, and the arrow keys move the selected ones.`}
        >
          <MapButtons board={board} />
          <div class="maptop">
            <div class="row">
              <button
                class="iconbtn hidepanel"
                aria-label={slim ? 'Show the tools' : 'Hide the tools'}
                data-tip={slim ? 'Show the tools beside the map' : 'Hide the tools, for a larger map'}
                onClick={() => {
                  setSlim(!slim);
                  localStorage.setItem('mapSlim', slim ? 'off' : 'on');
                }}
              >
                <Icon n={slim ? 'right' : 'back'} />
              </button>
              <label
                class={`seeas${eye ? ' on' : ''}`}
                data-tip="Look at the map as a player would. This only changes your own screen, never the fog."
              >
                <Icon n="eye" />
                <b class="onlywide">See as</b>
                <select
                  value={eye}
                  onChange={(x) => {
                    setAs(x.currentTarget.value);
                    if (tab === 'build') setTab('move');
                  }}
                  aria-label="See as"
                >
                  <option value="">Yourself</option>
                  <option value="all">The table</option>
                  {someone}
                </select>
              </label>
              {eye && <button onClick={() => setAs('')}>Back to everything</button>}
            </div>
            {eye && (
              <label
                class="check pill_"
                data-tip="Off: exactly what they see. On: what they can’t see stays faintly visible to you, which helps while painting."
              >
                <input
                  type="checkbox"
                  checked={faint}
                  onChange={() => {
                    setFaint(!faint);
                    localStorage.setItem('mapFaint', faint ? 'off' : 'on');
                  }}
                />
                Show the rest faintly
              </label>
            )}
            {top}
          </div>
          <p role="status" class={hint || told || watcher ? 'mapsay pill_' : 'mapsay'}>
            {hint}
            {(told || watcher) && <span class="block">{told || limits(watcher!)}</span>}
          </p>
        </Board>
      </div>
      {ask === 'picture' && (
        <Dialog wide title="The map’s picture" onClose={() => setAsk(null)}>
          <Lay {...{ e, act }} onClose={() => setAsk(null)} />
        </Dialog>
      )}
      {ask === 'drop' && (
        <Confirm
          title="Remove the map?"
          yes="Remove the map"
          onClose={() => setAsk(null)}
          onYes={() => void op({ m: 'drop' })}
        >
          <p>Walls, fog and positions go with it. Everyone in the list stays. You can undo this.</p>
        </Confirm>
      )}
    </div>
  );
}
