/** The DM's side of the battle map: moving anyone, drawing the place, painting the fog, and who shares sight with whom. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { countsOf, isDown, isPlace, nameOf, tagsOf, type Combatant, type Encounter, type Op, type Person } from '../../shared/encounter.ts';
import { allowance, at, eyesOf, feetLeft, floorAt, GROUND, inside, MAX_SIDE, shareOf, shiftArea, whereIs, sights, sizeOf, speedOf, spread, TEAMS, teamName, teamOf, type BattleMap, type Ground, type MapOp, viewMap, type Share, type Picture, type WallKind } from '../../shared/map.ts';
import { qr } from '../../shared/qr.ts';
import { api } from '../api.ts';
import { useFresh, usePings } from '../live.ts';
import { Board, Tiles, type BoardApi, type Held, type Marks, type Piece, type Point, type Scene } from '../board.tsx';
import { Confirm, Dialog, errorText, Field, Icon, Note, NumberInput, Segmented, typing, useApp } from '../ui.tsx';
import { MapButtons, sceneOf } from './map.tsx';
import { AREA_TIP, AreaPanel, colorOf, KIT, newId, type Kit } from './areas.tsx';
import { StartPoint } from './startpoint.tsx';

type Do = (op: Op) => Promise<boolean>;
type Tab = 'move' | 'build' | 'fog' | 'areas' | 'groups' | 'setup';
type Tool = 'wall' | 'room' | 'door' | 'erase' | 'ground' | 'lamp';
const LIGHTS: [string, string, [number, number] | null][] = [['', 'None', null], ['5,10', 'Candle (5 ft, dim to 10)', [5, 10]], ['20,40', 'Torch or Light spell (20 ft, dim to 40)', [20, 40]], ['30,60', 'Lantern (30 ft, dim to 60)', [30, 60]], ['60,120', 'Daylight or beacon (60 ft, dim to 120)', [60, 120]]];

/** The grid line nearest to a point, and how far off it is. */
function nearest(m: BattleMap, p: Point): { edge: string; off: number } | undefined {
  const x = Math.floor(p.x); const y = Math.floor(p.y);
  if (!inside(m, x, y)) return undefined;
  const [fx, fy] = [p.x - x, p.y - y];
  return [{ edge: `${x},${y},v`, off: fx }, { edge: `${x + 1},${y},v`, off: 1 - fx }, { edge: `${x},${y},h`, off: fy }, { edge: `${x},${y + 1},h`, off: 1 - fy }].sort((a, b) => a.off - b.off)[0];
}
const corner = (m: BattleMap, p: Point): [number, number] => [Math.max(0, Math.min(m.cols, Math.round(p.x))), Math.max(0, Math.min(m.rows, Math.round(p.y)))];
/** Grid lines from one corner to another: along first, then up or down. */
function run([x0, y0]: [number, number], [x1, y1]: [number, number]): string[] {
  const out: string[] = [];
  for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) out.push(`${x},${y0},h`);
  for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y++) out.push(`${x1},${y},v`);
  return out;
}
const boxOf = (m: BattleMap, a: Point, b: Point) => { const out: number[] = []; const [x0, x1] = [Math.floor(Math.min(a.x, b.x)), Math.floor(Math.max(a.x, b.x))]; const [y0, y1] = [Math.floor(Math.min(a.y, b.y)), Math.floor(Math.max(a.y, b.y))]; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(m, x, y)) out.push(at(m, x, y)); return out; };
const dab = (m: BattleMap, p: Point, size: number) => { const s = (size - 1) / 2; return boxOf(m, { x: p.x - s, y: p.y - s }, { x: p.x + s, y: p.y + s }); };

interface Props { e: Encounter; people: Record<string, Person>; act: Do; picked: string[]; setPicked: (ids: string[]) => void; onAdd: () => void; detail: ComponentChildren; /** always in reach on the map */ top?: ComponentChildren }
export function DmMap(p: Props) {
  const [laying, setLaying] = useState(false);
  const { say } = useApp();
  const have = useFresh<{ id: string; name: string; map?: string }[]>(() => api('GET', 'fights'), () => false, p.e.id);
  const others = have.v?.filter((x) => x.map && x.id !== p.e.id) ?? [];
  const copy = async (id: string) => { try { const r = await api('GET', `fights/${id}/map`); await p.act({ do: 'map', map: { m: 'load', map: r.map } }); } catch (x) { say(errorText(x), true); } };
  if (!p.e.map) return <div class="panel stack tight" style={{ justifyItems: 'start' }}><h2>No map yet</h2><p>Use a picture of a map, or draw one on an empty grid. Players see it when you show it to them or a fight starts, and only the parts their characters can see.</p>{laying ? <Lay {...p} onClose={() => setLaying(false)} inline /> : <div class="row">{others.length > 0 && <select aria-label="Copy one of your maps" style={{ width: 'auto' }} value="" onChange={(x) => { const id = x.currentTarget.value; if (id) void copy(id); }}><option value="">Copy one of your maps…</option>{others.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.map})</option>)}</select>}<button class="primary" onClick={() => setLaying(true)}><Icon n="map" />Use a picture</button><button onClick={() => void p.act({ do: 'map', map: { m: 'new', cols: 24, rows: 18 } })}>Start with an empty grid</button></div>}</div>;
  return <Editor {...p} m={p.e.map} />;
}

function Editor({ e, m, people, act, picked, setPicked, onAdd, detail, top }: Props & { m: BattleMap }) {
  const { say } = useApp();
  const board = useRef<BoardApi>(null);
  const [tab, setTab] = useState<Tab>('move');
  const [tool, setTool] = useState<Tool>('wall');
  const [wall, setWall] = useState<'wall' | 'window' | 'secret'>('wall');
  const [door, setDoor] = useState<'door' | 'locked' | 'open'>('door');
  const [ground, setGround] = useState<Ground>('d');
  const [lamp, setLamp] = useState('20,40');
  const [size, setSize] = useState('1');
  const [kit, setKit] = useState<Kit>(KIT);
  const tune = (k: Partial<Kit>) => setKit((was) => ({ ...was, ...k }));
  const [paint, setPaint] = useState<'+' | '-' | '.'>('+');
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
  const [aim, setAim] = useState<'' | 'all' | 'picked' | '30' | '60'>('');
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
  const tiles = useMemo(() => (image ? new Tiles(image, () => fetch(`/api/maps/${image}/squares`), () => bump((n) => n + 1)) : undefined), [image]);
  useEffect(() => { void tiles?.need([0]); return () => tiles?.close(); }, [tiles]);

  // ---- what is being drawn or dragged right now
  const [draft, setDraft] = useState<{ cells?: number[]; edges?: string[]; move?: Record<string, [number, number]>; measure?: Marks['measure'] }>({});
  const drag = useRef<{ kind: string; from: Point; last: [number, number]; cells: Set<number>; edges: Set<string>; id?: string; moved?: boolean } | null>(null);
  /** arrow keys come faster than the server answers */
  const [ahead, setAhead] = useState<Record<string, [number, number]>>({});
  const line = useRef(Promise.resolve()); const waiting = useRef(0);
  const place = (to: Record<string, [number, number]>) => { setAhead((a) => ({ ...a, ...to })); waiting.current++; line.current = line.current.then(async () => { await op({ m: 'place', at: to }); if (!--waiting.current) setAhead({}); }); };
  const spot = (id: string): [number, number] | undefined => ahead[id] ?? (m.tokens[id] && [m.tokens[id].x, m.tokens[id].y]);

  // someone who has left the fight, or a group nobody is in any more
  const exists = (k: string) => k === '' || k === 'all' || (k.startsWith('t:') ? e.combatants.some((c) => teamOf(m, c) === k.slice(2)) : e.combatants.some((c) => c.id === k.slice(2)));
  const eye = exists(as) ? as : '';
  const who = exists(layer) ? layer : 'all';
  const members = (k: string) => (k.startsWith('t:') ? e.combatants.filter((c) => teamOf(m, c) === k.slice(2)) : k.startsWith('c:') ? e.combatants.filter((c) => c.id === k.slice(2)) : []);
  const see = useMemo(() => sights({ combatants: e.combatants, map: m }, people), [m, e.combatants, people]);
  const eyeIds = eye === 'all' ? 'all' as const : members(eye).map((c) => c.id);
  const sight = useMemo(() => (eye ? (eyeIds === 'all' ? see.all() : see.any(eyeIds)) : undefined), [eye, see]);
  /** The very view a player's own device would get. */
  const theirs = useMemo((): Scene | undefined => {
    if (!sight || faint) return undefined;
    const v = viewMap({ ...e, map: m }, people, sight, (c) => see.sees(eyeIds, c), (c) => ({ id: c.id, name: name(c), foe: c.side === 'foe', tags: tagsOf(c, person(c)).map((x) => x.text), hp: `${Math.max(0, (person(c) ?? c).hp)}/${(person(c) ?? c).max}`, down: isDown(c, person(c)), ...(c.id === e.active ? { active: true } : {}), ...(c.color ? { color: c.color } : {}) }), []);
    const pieces = v.tokens.map((t): Piece => { const c = e.combatants.find((x) => x.id === t.id)!; const to = draft.move?.[t.id] ?? spot(t.id); return { ...t, ...(to ? { x: to[0], y: to[1] } : {}), ...(c.image ? { image: c.image } : {}), ...(eye === `c:${t.id}` ? { mine: true } : {}) }; });
    return { ...sceneOf(v), pieces };
  }, [sight, faint, see, e, m, people, draft.move, ahead]);
  const whole: Scene = useMemo(() => ({
    cols: m.cols, rows: m.rows, ground: m.ground, walls: Object.entries(m.walls), lamps: m.lamps.map((l) => [l.x, l.y]), veil: true,
    ...(m.areas ? { areas: m.areas } : {}), ...(m.floor ? { floor: Array.from({ length: m.cols * m.rows }, (_, i) => floorAt(m, i % m.cols, Math.floor(i / m.cols))).join('') } : {}), ...(m.things ? { things: m.things.map((t) => ({ ...t, ...whereIs(m, t) })) } : {}),
    ...(sight ? { squares: sight.level.reduce((t, v) => t + v, '') } : {}),
    pieces: e.combatants.flatMap((c): Piece[] => {
      const t = m.tokens[c.id];
      const to = draft.move?.[c.id] ?? spot(c.id);
      if (!t || !to) return [];
      const v = person(c) ?? c;
      return [{ id: c.id, x: to[0], y: to[1], size: sizeOf(c, t), ...(t.height ? { height: t.height } : {}), name: name(c), foe: c.side === 'foe', tags: tagsOf(c, person(c)).map((x) => x.text), counts: countsOf(e, c).map((k) => `${k.name}: ${k.value}`), hp: `${Math.max(0, v.hp)}/${v.max}`, down: isDown(c, person(c)), ...(c.id === e.active ? { active: true } : {}), ...(c.color ? { color: c.color } : {}), ...(c.image ? { image: c.image } : {}), ghost: sight ? !see.sees(eyeIds, c) : !!c.hidden }];
    }),
  }), [m, e, people, sight, draft.move, ahead]);
  const scene = theirs ?? whole;
  const marks: Marks = {
    picked, pings, measure: draft.measure, strokes: tab === 'fog' ? m.brush[who] : undefined,
    cells: draft.cells ? [{ at: draft.cells, color: tab === 'fog' ? (paint === '+' ? '#55e08a77' : paint === '-' ? '#ff5b4477' : '#ffffff66') : tab === 'areas' && kit.part === 'areas' && kit.how === 'cut' && !kit.fresh ? '#ff5b4477' : '#ffd35c77' }] : [],
    edges: draft.edges ? [{ list: draft.edges, color: tool === 'erase' ? '#ff5b44' : '#ffb52e' }] : [],
  };
  /** A door, secret ones too, close to where the mouse is. */
  const doorAt = (q: Point, within = 0.28) => { const k = nearest(m, q); const kind = k && k.off < within ? m.walls[k.edge] : undefined; return k && (kind === 'door' || kind === 'open' || kind === 'locked' || kind === 'secret') ? { edge: k.edge, kind } : undefined; };
  const tokenAt = (q: Point) => e.combatants.filter((c) => m.tokens[c.id] && scene.pieces.some((x) => x.id === c.id)).reverse().find((c) => { const [x, y] = spot(c.id)!; const s = sizeOf(c, m.tokens[c.id]); return q.x >= x && q.y >= y && q.x < x + s && q.y < y + s; });

  const aimed = aim === 'picked' ? picked.filter((id) => e.combatants.some((c) => c.id === id && c.character)) : [];
  const point = async (x: number, y: number) => {
    if (aim === 'picked' && !aimed.length) { say('Select the characters who should see it first.', true); return; }
    try { const r = await api<{ heard: string[] | null }>('POST', 'table/ping', { fight: e.id, x, y, ...(aim === 'picked' ? { ids: aimed } : aim === 'all' ? {} : { within: Number(aim) }) }); if (r.heard) say(r.heard.length ? `${r.heard.join(', ')} noticed.` : 'Nobody is close enough to notice.'); } catch (z) { say(errorText(z), true); }
  };
  const onTap = (q: Point) => {
    const x = Math.floor(q.x); const y = Math.floor(q.y);
    if (!inside(m, x, y)) return;
    if (aim && tab === 'move') { void point(x, y); return; }
    if (tab === 'areas') {
      if (kit.part === 'areas') { const hit = m.areas?.findLast((a) => a.at.includes(at(m, x, y))); tune({ area: hit && hit.id !== kit.area ? hit.id : '', how: 'move' }); return; }
      if (kit.part !== 'things') return;
      const it = m.things?.find((t) => t.id === kit.thing);
      const here = it ? undefined : m.things?.findLast((t) => { const p = whereIs(m, t); return p.x === x && p.y === y; });
      if (here) tune({ thing: here.id }); else if (it) { const { by, ...rest } = it; void op({ m: 'thing', put: { ...rest, x, y } }); } else void op({ m: 'thing', put: { ...kit.mold, id: newId(), x, y } });
      return;
    }
    if (tab === 'move' || tab === 'groups' || tab === 'setup') {
      if (placing.length) { void op({ m: 'place', at: spread({ combatants: e.combatants, map: m }, people, placing, x, y) }); setPlacing([]); return; }
      const door_ = doorAt(q);
      if (door_) { void op({ m: 'door', edge: door_.edge, to: door_.kind === 'open' ? 'door' : 'open' }); if (door_.kind === 'secret') say('Secret door opened. Players can see it now, and it closes like any other door.'); return; }
    }
  };
  const onDrag = (what: 'start' | 'move' | 'end' | 'cancel', q: Point, held: Held): boolean | void => {
    if (what === 'start') {
      const [x, y] = [Math.floor(q.x), Math.floor(q.y)];
      const start = (kind: string, id?: string) => { drag.current = { kind, from: q, last: corner(m, q), cells: new Set(), edges: new Set(), id }; };
      if (tab === 'areas') {
        if (!inside(m, x, y) || kit.part === 'things') return false;
        const a = m.areas?.find((k) => k.id === kit.area);
        if (kit.part === 'floor' ? !m.floor : !kit.fresh && !a) return false;
        if (kit.part === 'areas' && !kit.fresh && kit.how === 'move') { if (!a!.at.includes(at(m, x, y))) return false; start('area', a!.id); return true; }
        start(size === 'box' ? 'box' : 'brush'); onDrag('move', q, held); return true;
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
      if (c) { if (held.shift || held.ctrl) setPicked(picked.includes(c.id) ? picked.filter((i) => i !== c.id) : [...picked, c.id]); else if (!picked.includes(c.id)) setPicked([c.id]); start('token', c.id); return true; }
      if (held.shift) { start('measure'); return true; }
      return false;
    }
    const d = drag.current;
    if (!d) return;
    if (what === 'cancel') { drag.current = null; setDraft({}); return; }
    if (d.kind === 'brush') { const [a, b] = [d.from, q]; const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2)); for (let i = 0; i <= n; i++) dab(m, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, Number(size)).forEach((i) => d.cells.add(i)); d.from = q; setDraft({ cells: [...d.cells] }); }
    if (d.kind === 'box') { const cells = boxOf(m, d.from, q); d.cells = new Set(cells); setDraft({ cells }); }
    if (d.kind === 'wall') { const c = corner(m, q); if (Math.hypot(c[0] - q.x, c[1] - q.y) < 0.42) { run(d.last, c).forEach((k) => d.edges.add(k)); d.last = c; } setDraft({ edges: [...d.edges] }); }
    if (d.kind === 'room') { const [a, b] = [corner(m, d.from), corner(m, q)]; d.edges = new Set([...run(a, b), ...run(b, a)]); setDraft({ edges: [...d.edges] }); }
    if (d.kind === 'erase') { const k = nearest(m, q); if (k && k.off < 0.3 && m.walls[k.edge]) d.edges.add(k.edge); setDraft({ edges: [...d.edges] }); }
    if (d.kind === 'door') { const k = nearest(m, q); setDraft({ edges: k ? [k.edge] : [] }); d.edges = new Set(k ? [k.edge] : []); }
    if (d.kind === 'area') {
      const a = m.areas?.find((k) => k.id === d.id); if (!a) return;
      const [dx, dy] = [Math.round(q.x - d.from.x), Math.round(q.y - d.from.y)];
      if (what === 'end') { drag.current = null; setDraft({}); if (dx || dy) void op({ m: 'area-move', id: a.id, dx, dy }); } else setDraft({ cells: shiftArea(m, a, dx, dy).at });
      return;
    }
    if (d.kind === 'measure') setDraft({ measure: { from: [d.from.x, d.from.y], to: [q.x, q.y], text: `${5 * Math.max(Math.abs(Math.floor(q.x) - Math.floor(d.from.x)), Math.abs(Math.floor(q.y) - Math.floor(d.from.y)))} ft` } });
    if (d.kind === 'token' && d.id) {
      const [ox, oy] = [Math.round(q.x - d.from.x), Math.round(q.y - d.from.y)];
      d.moved = d.moved || ox !== 0 || oy !== 0;
      const group = picked.includes(d.id) ? picked : [d.id];
      const move: Record<string, [number, number]> = {};
      for (const id of group) { const was = m.tokens[id]; if (!was) continue; const s = sizeOf(e.combatants.find((c) => c.id === id)!, was); move[id] = [Math.max(0, Math.min(m.cols - s, was.x + ox)), Math.max(0, Math.min(m.rows - s, was.y + oy))]; }
      const [t, to] = [m.tokens[d.id], move[d.id]];
      const s = t && sizeOf(e.combatants.find((c) => c.id === d.id)!, t) / 2;
      if (t && to) setDraft(d.moved ? { move, measure: { from: [t.x + s!, t.y + s!], to: [to[0] + s!, to[1] + s!], text: `${5 * Math.max(Math.abs(to[0] - t.x), Math.abs(to[1] - t.y))} ft` } } : {});
      if (what === 'end') { drag.current = null; setDraft({}); if (d.moved && Object.entries(move).some(([id, [x, y]]) => m.tokens[id].x !== x || m.tokens[id].y !== y)) place(move); }
      return;
    }
    if (what !== 'end') return;
    drag.current = null;
    setDraft({});
    const cells = [...d.cells]; const edges = [...d.edges];
    if (tab === 'areas') {
      if (!cells.length) return;
      if (kit.part === 'floor') { void op({ m: 'tiles', at: cells, to: kit.tile }); return; }
      const a = m.areas?.find((k) => k.id === kit.area);
      if (kit.fresh) { const id = newId(); const n = m.areas?.length ?? 0; const smoke = kit.fresh === 'smoke'; void op({ m: 'area', put: { id, name: smoke ? 'Smoke' : `Area ${n + 1}`, color: smoke ? '#7d8a90' : colorOf(n), at: cells, ...(smoke ? { smoke: true } : {}) } }); tune({ fresh: undefined, area: id, how: 'move' }); } else if (a) void op({ m: 'area', put: { ...a, at: kit.how === 'cut' ? a.at.filter((i) => !d.cells.has(i)) : [...new Set([...a.at, ...cells])] } });
      return;
    }
    if (tab === 'fog') { if (cells.length) void op({ m: 'brush', who, at: cells, to: paint }); return; }
    if (d.kind === 'brush' || d.kind === 'box') { if (cells.length) void op({ m: 'ground', at: cells, to: ground }); return; }
    if (d.kind === 'lamp') {
      const [x, y] = [Math.floor(q.x), Math.floor(q.y)];
      if (!inside(m, x, y)) return;
      const here = m.lamps.filter((l) => l.x !== x || l.y !== y);
      const [bright, dim] = lamp.split(',').map(Number);
      void op({ m: 'lamps', lamps: here.length < m.lamps.length ? here : [...here, { id: `l${Date.now().toString(36)}`, x, y, bright, dim }] });
      if (m.light === 'bright') say('Lights matter once the map’s own light is dim or dark. Change that under Setup.');
      return;
    }
    if (d.kind === 'measure' || !edges.length) return;
    // clicking a door of the same kind again turns it back into wall
    void op({ m: 'walls', set: Object.fromEntries(edges.map((k) => [k, d.kind === 'erase' ? '' : d.kind === 'door' ? (m.walls[k] === door ? 'wall' : door) : wall] as [string, WallKind | ''])) });
  };

  const keys = useRef<(ev: KeyboardEvent) => void>(() => {});
  keys.current = (ev) => {
    if (ev.key === 'Escape') { setAim(''); if (placing.length) setPlacing([]); return; }
    if (typing(ev) || ev.ctrlKey || ev.metaKey || ev.altKey || (ev.target as HTMLElement).matches?.('input')) return;
    const d = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[ev.key];
    const on = picked.filter((id) => m.tokens[id]);
    if (!d || !on.length) return;
    ev.preventDefault();
    place(Object.fromEntries(on.map((id) => { const [x, y] = spot(id)!; const s = sizeOf(e.combatants.find((c) => c.id === id)!, m.tokens[id]); return [id, [Math.max(0, Math.min(m.cols - s, x + d[0])), Math.max(0, Math.min(m.rows - s, y + d[1]))]]; })));
  };
  useEffect(() => { const g = (ev: KeyboardEvent) => keys.current(ev); addEventListener('keydown', g); return () => removeEventListener('keydown', g); }, []);
  const show = (id: string, always = false) => { const t = m.tokens[id]; const c = e.combatants.find((x) => x.id === id); if (t && c) board.current?.show(t.x + sizeOf(c, t) / 2, t.y + sizeOf(c, t) / 2, always); };
  useEffect(() => { board.current?.fit(); }, [m.cols, m.rows]);
  useEffect(() => { if (e.active) show(e.active); }, [e.active]);

  // whoever is out, and the arena itself, aren't waiting to be put down
  const off = e.combatants.filter((c) => !m.tokens[c.id] && !c.ko && !isPlace(e, c));
  const sel = e.combatants.filter((c) => picked.includes(c.id) && m.tokens[c.id]);
  const one = sel[0]; const tok = one && m.tokens[one.id];
  const people_ = e.combatants.filter((c) => c.character); const rest = e.combatants.filter((c) => !c.character);
  const teams = TEAMS.filter((t) => e.combatants.some((c) => teamOf(m, c) === t.id));
  const nameOfKey = (k: string) => (k === 'all' ? 'everyone' : k.startsWith('t:') ? teamName(k.slice(2)) : members(k)[0] ? name(members(k)[0]) : '');
  const someone = <>{teams.length > 0 && <optgroup label="Groups">{teams.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>}{people_.length > 0 && <optgroup label="Characters">{people_.map((c) => <option key={c.id} value={`c:${c.id}`}>{name(c)}</option>)}</optgroup>}{rest.length > 0 && <optgroup label="Monsters and others">{rest.map((c) => <option key={c.id} value={`c:${c.id}`}>{name(c)}</option>)}</optgroup>}</>;
  /** In a sentence, what limits this person's sight. */
  const limits = (c: Combatant) => {
    const t = m.tokens[c.id]; const x = eyesOf(c, person(c));
    if (!t) return `${name(c)} isn’t on the map yet, so there is little to see.`;
    if (x.blind && !x.sharp) return `${name(c)} can’t see right now: blinded or unconscious.`;
    const has = [x.dark && `darkvision ${x.dark} ft`, x.sharp && `blindsight or truesight ${x.sharp} ft`, t.lamp && `a light reaching ${t.lamp[1]} ft`].filter(Boolean).join(', ');
    return m.light === 'dark' ? (has ? `The map is dark. ${name(c)} has ${has}.` : `The map is dark, and ${name(c)} has no darkvision or light: only their own square and lit places show.`) : m.light === 'dim' ? `The map is dimly lit${has ? `. ${name(c)} has ${has}` : ''}.` : 'The map is brightly lit, so only walls limit sight.';
  };
  const watcher = eye.startsWith('c:') ? members(eye)[0] : undefined;
  const square = over && inside(m, Math.floor(over.x), Math.floor(over.y)) ? [Math.floor(over.x), Math.floor(over.y)] as const : undefined;
  /** What the square under the mouse is to whoever is being looked through, or who can see it. */
  const told = useMemo(() => {
    if (!square || (tab !== 'fog' && !eye)) return '';
    const [x, y] = square;
    if (watcher) return `This square: ${see.why(watcher.id, x, y, name)}`;
    const l = (eye.startsWith('t:') ? members(eye) : e.combatants.filter((c) => c.character)).filter((c) => see.of(c.id).level[at(m, x, y)] >= 2).map(name);
    return `This square is seen by ${l.length ? l.join(', ') : 'nobody'}.`;
  }, [square?.[0], square?.[1], tab, eye, see]);
  const overDoor = over && !(aim && tab === 'move') && (tab === 'move' || tab === 'groups' || tab === 'setup') && !placing.length ? doorAt(over) : undefined;
  const sizes = <Segmented label="Brush" value={size} onSet={setSize} options={[{ id: '1', name: '1', tip: 'One square at a time' }, { id: '3', name: '3', tip: 'A brush three squares wide' }, { id: '5', name: '5', tip: 'A brush five squares wide' }, { id: 'box', name: 'Box', tip: 'Drag from corner to corner to fill a rectangle' }]} />;
  const hint = aim && tab === 'move' ? (aim === 'picked' && !aimed.length ? 'Select the characters who should see it, in the list.' : `Click a square to point at it. ${aim === 'all' ? 'Every player sees it.' : aim === 'picked' ? `Only ${aimed.map((id) => name(e.combatants.find((c) => c.id === id)!)).join(', ')} will see it.` : `Only characters within ${aim} ft see it.`}`) : placing.length ? `Click the map to place ${placing.length === 1 ? name(e.combatants.find((c) => c.id === placing[0])!) : `${placing.length} combatants`}. Escape cancels.` : overDoor ? { secret: 'Secret door. Click to open it.', locked: 'Locked door. Click to open it.', door: 'Closed door. Click to open it.', open: 'Open door. Click to close it.' }[overDoor.kind] : '';

  return <div class={`dmmap${slim ? ' slim_' : ''}`} data-edit={tab === 'move' ? undefined : tab}>
    <div class="mapside">
      <nav class="maptabs" aria-label="Map tools">{([['move', 'Move', 'Place and move anyone, open doors, and control when players may move'], ['build', 'Build', 'Draw walls, doors, terrain and lights'], ['fog', 'Fog', 'Show or hide squares by hand, for everyone, a group or one person'], ['areas', 'Areas', AREA_TIP], ['groups', 'Alliances', 'Choose who shares with whom'], ['setup', 'Setup', 'Picture, size, light, what allies share, and other rules for this map']] as [Tab, string, string][]).map(([k, n, tip]) => <button key={k} data-tip={tip} aria-pressed={tab === k} onClick={() => { if (k === 'build') setAs(''); setTab(k); setPlacing([]); setAim(''); setDraft({}); drag.current = null; }}>{n}</button>)}</nav>
      <div class="mapsidein stack tight">
        {tab === 'move' && <>
          {!e.combatants.length && <p>Nobody is here yet. Showing the map to players brings their characters in.</p>}
          <div class="row"><button onClick={onAdd}><Icon n="plus" />Add</button>{off.length > 1 && <button data-tip="Then click the map. They are put down close together around that spot." aria-pressed={placing.length === off.length} onClick={() => setPlacing(placing.length ? [] : off.map((c) => c.id))}>Place all {off.length}</button>}{off.some((c) => c.character) && off.some((c) => !c.character) && <button onClick={() => setPlacing(off.filter((c) => c.character).map((c) => c.id))}>Place the characters</button>}</div>
          <ol class="slim">{e.combatants.map((c) => { const v = person(c) ?? c; const t = m.tokens[c.id]; return <li key={c.id} class={`${c.id === e.active ? 'now' : ''}${picked.includes(c.id) ? ' on' : ''}${isDown(c, person(c)) ? ' down' : ''}`}><button aria-pressed={picked.includes(c.id)} onClick={(x) => { if (x.ctrlKey || x.shiftKey || x.metaKey) setPicked(picked.includes(c.id) ? picked.filter((i) => i !== c.id) : [...picked, c.id]); else setPicked([c.id]); show(c.id); }}>{e.running && <span class="ini_" data-tip={c.ko ? 'Knocked out. “More” at the bottom brings them back.' : c.out ? 'Not in this fight. “More” at the bottom lets them join.' : undefined}>{c.out ? 'out' : c.initiative ?? '–'}</span>}<b class="grow">{name(c)}</b>{c.hidden && <Icon n="hide" />}<span>{v.hp}/{v.max}</span></button>{!t && <button class={placing.includes(c.id) ? 'primary' : ''} onClick={() => setPlacing(placing.includes(c.id) ? placing.filter((i) => i !== c.id) : [...placing, c.id])}>Place</button>}</li>; })}</ol>
          {one && tok && <details class="fold" open={fold} onToggle={(x) => setFold(x.currentTarget.open)}><summary>On the map: light, size{e.running ? ', movement' : ''}</summary><div class="stack tight"><div class="row between"><b>{sel.length > 1 ? `${sel.length} selected` : name(one)}</b><button class="quiet" data-tip="They stay in the list and can be placed again." onClick={() => void op({ m: 'lift', ids: sel.map((c) => c.id) })}>Take off the map</button></div>
            {sel.length === 1 && <p>{e.running && <>{feetLeft(tok, speedOf(one, person(one)))} of {allowance(tok, speedOf(one, person(one)))} ft left{tok.dash ? ', dashed' : ''}. </>}{teamOf(m, one) ? `In ${teamName(teamOf(m, one))}.` : 'On their own.'} {limits(one)}</p>}
            <div class="row"><button data-tip="Look at the map through their eyes. Nothing changes for the players." onClick={() => setAs(`c:${one.id}`)}><Icon n="eye" />See as {name(one)}</button></div>
            {e.running && <div class="row"><button data-tip="As if their turn had just begun. Dashes are cleared too." onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id) })}>Full movement back</button><button onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: 10 })} data-tip="More movement for this turn only">+10 ft</button><button onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: -10 })} data-tip="Less movement for this turn only">−10 ft</button></div>}
            <Field label="Height in feet" tip="How far above the ground they are. It counts for distances, and someone high enough passes over others and rough ground. Players see it on the map."><NumberInput value={tok.height ?? 0} min={0} max={m.ceiling ?? 1000} onSet={(height) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { height } })} /></Field>
            <div class="row two_"><Field label="Carried light" tip="Moves with them, and matters when the map is dim or dark. Others see by it too."><select value={tok.lamp?.join() ?? ''} onChange={(x) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { lamp: LIGHTS.find((l) => l[0] === x.currentTarget.value)?.[2] ?? null } })}>{LIGHTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
              <Field label="Size" tip="How many squares they take up. Automatic follows the creature’s size."><select value={tok.size ?? ''} onChange={(x) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { size: Number(x.currentTarget.value) || null } })}><option value="">Automatic ({sizeOf(one)}×{sizeOf(one)})</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}×{n}</option>)}</select></Field></div></div></details>}
          {detail}
          {!one && <p class="soft">Drag to move anyone. Click a door to open or close it. Shift-drag measures.</p>}
          <label class="row" data-tip="A ring appears on that square for a few seconds. Good for a sound or a noise."><span>Point at a square</span><select aria-label="Point at a square" style={{ width: 'auto' }} value={aim} onChange={(x) => { setPlacing([]); setAim(x.currentTarget.value as 'all'); }}><option value="">Off</option><option value="all">For everyone</option><option value="picked">For those selected</option><option value="30">Within 30 ft of it</option><option value="60">Within 60 ft of it</option></select></label></>}
        {tab === 'build' && <>
          <div class="toolgrid" role="group" aria-label="What to draw">{([['wall', 'Wall', 'Draw along the grid lines'], ['room', 'Room', 'Draw four walls at once'], ['door', 'Door', 'Put a door on a grid line'], ['erase', 'Erase', 'Remove walls and doors'], ['ground', 'Terrain', 'Paint difficult ground, water, hazards or solid rock'], ['lamp', 'Light', 'Put a torch or lamp on a square']] as [Tool, string, string][]).map(([k, n, tip]) => <button key={k} data-tip={tip} aria-pressed={tool === k} onClick={() => setTool(k)}>{n}</button>)}</div>
          {(tool === 'wall' || tool === 'room') && <><Segmented label="Kind of wall" value={wall} onSet={setWall} options={[{ id: 'wall', name: 'Wall' }, { id: 'window', name: 'Window' }, { id: 'secret', name: 'Secret door' }]} /><p class="soft">{{ wall: 'Stops sight and movement.', window: 'Stops movement but not sight. Good for railings and arrow slits too.', secret: 'Players see an ordinary wall. It opens when a player beside it taps it, on their turn if a fight is on, or when you click it on the Move tab. From then on it is an ordinary door.' }[wall]}</p></>}
          {tool === 'door' && <><Segmented label="Kind of door" value={door} onSet={setDoor} options={[{ id: 'door', name: 'Closed' }, { id: 'locked', name: 'Locked' }, { id: 'open', name: 'Open' }]} /><p class="soft">Players next to a closed door can open it. A locked one looks closed to them, and only you can open it.</p></>}
          {tool === 'ground' && <><div class="toolgrid" role="group" aria-label="Terrain">{(Object.entries(GROUND) as [Ground, string][]).map(([k, n]) => <button key={k} aria-pressed={ground === k} onClick={() => setGround(k)}>{n}</button>)}</div>{sizes}<p class="soft">{{ '.': 'Ordinary floor.', g: 'Looks like grass; moves like floor.', d: 'Costs twice the movement.', w: 'Costs twice the movement.', x: 'Marked as dangerous. You decide what it does.', '#': 'Rock or pillars: stops sight and movement.' }[ground]}</p></>}
          {tool === 'lamp' && <><Field label="Kind of light"><select value={lamp} onChange={(x) => setLamp(x.currentTarget.value)}>{LIGHTS.filter((l) => l[0]).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>{m.light === 'bright' && <Note>The whole map is brightly lit now, so lights change nothing. Set it to dim or dark under Setup.</Note>}</>}
          <p><b>{{ wall: 'Drag along the grid lines.', room: 'Drag from corner to corner.', door: 'Click a line. Click it again to make it wall.', erase: 'Drag over walls and doors.', ground: 'Drag over squares.', lamp: 'Click a square. Click a light to remove it.' }[tool]}</b> <span class="soft">Right-drag, or drag with two fingers, to move the map.</span></p></>}
        {tab === 'fog' && <>
          <Field label="Fog for" hint="Whose fog your brush changes. One person’s fog wins over their group’s, and that over everyone’s."><select value={who} onChange={(x) => setLayer(x.currentTarget.value)}><option value="all">Everyone</option>{someone}</select></Field>
          <Segmented label="Paint" value={paint} onSet={setPaint} options={[{ id: '+', name: 'Show', tip: 'Always seen, through walls and in the dark' }, { id: '-', name: 'Hide', tip: 'Never seen, even from right beside it' }, { id: '.', name: 'Automatic', tip: 'Rub out what you painted, so sight decides again' }]} />
          <p class="soft">{{ '+': `Always seen by ${nameOfKey(who)}, with whoever stands there.${shareOf(m) === 'sight' && who !== 'all' ? ' Allies who share sight see it too.' : ''}`, '-': `Never seen by ${nameOfKey(who)}, even right beside it.`, '.': 'Rubs out what you painted. Sight decides again.' }[paint]} On your map, green + is always shown and red − always hidden.</p>
          {sizes}
          <details class="fold"><summary>The whole map at once</summary><div class="stack tight">
          <div class="row"><button data-tip={`Every square, for ${nameOfKey(who)}`} onClick={() => void op({ m: 'brush', who, at: 'all', to: '+' })}>Show everything</button><button data-tip={`Every square, for ${nameOfKey(who)}. Nobody’s own sight counts while it is hidden.`} onClick={() => void op({ m: 'brush', who, at: 'all', to: '-' })}>Hide everything</button></div>
          <div class="row"><button data-tip="Explored squares go dark again until someone sees them. What is in sight now stays." onClick={() => void op({ m: 'forget', who, at: 'all' })}>Forget explored places</button>{who !== 'all' && eye !== who && <button data-tip="Look at the map through their eyes. Nothing changes for the players." onClick={() => setAs(who)}><Icon n="eye" />See as {nameOfKey(who)}</button>}</div></div></details>
          <section><h3>Painted now</h3>{Object.keys(m.brush).length ? <ul class="painted">{Object.entries(m.brush).map(([k, v]) => { const [a, b] = ['+', '-'].map((z) => v.split(z).length - 1); return <li key={k}><button class={`quiet grow${k === who ? ' on' : ''}`} data-tip="Work on this fog" onClick={() => setLayer(k)}><b>{k === 'all' ? 'Everyone' : nameOfKey(k)}</b><small class="block">{[a && `${a} shown`, b && `${b} hidden`].filter(Boolean).join(', ')}</small></button><button data-tip="Rub all of it out" onClick={() => void op({ m: 'brush', who: k, at: 'all', to: '.' })}>Clear</button></li>; })}</ul> : <p class="soft">Nothing. Everyone sees what their character can.</p>}</section>
          {eye && <p class="legend_"><span><i style={{ background: '#d8d0bd' }} />Seen now</span><span><i style={{ background: '#5d5b55' }} />Remembered</span><span><i style={{ background: '#141a1c' }} />Unknown</span></p>}</>}
        {tab === 'areas' && <AreaPanel {...{ e, m, people, op, act, kit, sizes }} set={tune} onSize={setSize} />}
        {tab === 'groups' && <>
          <label class="check set_"><input type="checkbox" checked={!!e.ffa} onChange={() => void act({ do: 'ffa', on: !e.ffa })} /><span><b>Free-for-all</b><small class="block">Every character for themselves: rivals block each other’s way and see each other’s health only in words. You can still put some in a group.</small></span></label>
          <div><b>Allies share</b><Segmented label="Allies share" value={shareOf(m)} onSet={(share: Share) => void op({ m: 'set', put: { share } })} options={[{ id: 'sight', name: 'Sight', tip: 'Everything any of them sees or has explored, and where they all are' }, { id: 'place', name: 'Position only', tip: 'Where they all are, but not what the others see' }, { id: 'none', name: 'Nothing', tip: 'Each sees only for themselves' }]} /></div>
          <p>{{ sight: 'People in the same group see everything each other sees, and always know where the others are.', place: 'People in the same group always know where the others are, but not what they see.', none: 'Groups share nothing right now. They only matter for painting fog.' }[shareOf(m)]} Changes reach players at once.</p>
          <div class="row"><button data-tip="Puts every character in one group" onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: 'party' })}>All in the party</button><button data-tip="Each character sees only for themselves" onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: '' })}>Everyone on their own</button></div>
          {[['Characters', people_], ['Monsters and others', rest]].map(([t, l]) => (l as Combatant[]).length > 0 && <section key={t as string}><h3>{t as string}</h3>{(l as Combatant[]).map((c) => <label class="line" key={c.id}><span class="grow"><b>{name(c)}</b></span><select value={teamOf(m, c)} onChange={(x) => void op({ m: 'team', ids: [c.id], to: x.currentTarget.value })}><option value="">On their own</option>{TEAMS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>)}</section>)}</>}
        {tab === 'setup' && <StartPoint {...{ e, op }} />}
        {tab === 'setup' && <Setup {...{ m, op }} picture={() => setAsk('picture')} drop={() => setAsk('drop')} />}
      </div>
    </div>
    <div class="mapmain"><Board ref={board} scene={scene} marks={marks} tiles={tiles} tick={tick} onTap={onTap} onDrag={onDrag} onHover={(q) => setOver((was) => (q && was && !draft.move && Math.floor(q.x * 6) === Math.floor(was.x * 6) && Math.floor(q.y * 6) === Math.floor(was.y * 6) ? was : q))} cursor={placing.length || (aim && tab === 'move') || tab === 'build' || tab === 'fog' || (tab === 'areas' && (kit.part !== 'areas' || !!kit.fresh || kit.how !== 'move')) ? 'crosshair' : overDoor ? 'pointer' : undefined} label={`Battle map with ${scene.pieces.length} combatants. The list beside it selects them, and the arrow keys move the selected ones.`}><MapButtons board={board} />
      <div class="maptop"><div class="row"><button class="iconbtn hidepanel" aria-label={slim ? 'Show the tools' : 'Hide the tools'} data-tip={slim ? 'Show the tools beside the map' : 'Hide the tools, for a larger map'} onClick={() => { setSlim(!slim); localStorage.setItem('mapSlim', slim ? 'off' : 'on'); }}><Icon n={slim ? 'right' : 'back'} /></button>
        <label class={`seeas${eye ? ' on' : ''}`} data-tip="Look at the map as a player would. This only changes your own screen, never the fog."><Icon n="eye" /><b class="onlywide">See as</b><select value={eye} onChange={(x) => { setAs(x.currentTarget.value); if (tab === 'build') setTab('move'); }} aria-label="See as"><option value="">Yourself</option><option value="all">The table</option>{someone}</select></label>{eye && <button onClick={() => setAs('')}>Back to everything</button>}</div>
        {eye && <label class="check pill_" data-tip="Off: exactly what they see. On: what they can’t see stays faintly visible to you, which helps while painting."><input type="checkbox" checked={faint} onChange={() => { setFaint(!faint); localStorage.setItem('mapFaint', faint ? 'off' : 'on'); }} />Show the rest faintly</label>}{top}</div>
      <p role="status" class={hint || told || watcher ? 'mapsay pill_' : 'mapsay'}>{hint}{(told || watcher) && <span class="block">{told || limits(watcher!)}</span>}</p></Board></div>
    {ask === 'picture' && <Dialog wide title="The map’s picture" onClose={() => setAsk(null)}><Lay {...{ e, act }} onClose={() => setAsk(null)} /></Dialog>}
    {ask === 'drop' && <Confirm title="Remove the map?" yes="Remove the map" onClose={() => setAsk(null)} onYes={() => void op({ m: 'drop' })}><p>Walls, fog and positions go with it. Everyone in the list stays. You can undo this.</p></Confirm>}
  </div>;
}

function Setup({ m, op, picture, drop }: { m: BattleMap; op: (o: MapOp) => Promise<boolean>; picture: () => void; drop: () => void }) {
  const check = (on: boolean, text: string, hint: string, set: (v: boolean) => MapOp) => <label class="check set_"><input type="checkbox" checked={on} onChange={() => void op(set(!on))} /><span><b>{text}</b><small class="block">{hint}</small></span></label>;
  return <><div><b>Light</b><Segmented label="Light" value={m.light} onSet={(light) => void op({ m: 'set', put: { light } })} options={[{ id: 'bright', name: 'Bright', tip: 'Daylight. Lamps and darkvision change nothing.' }, { id: 'dim', name: 'Dim', tip: 'Twilight or moonlight. Everything in line of sight shows, a little darker.' }, { id: 'dark', name: 'Dark', tip: 'Only darkvision and lights show anything' }]} /><small>In the dark, characters see only by darkvision, carried light and lights you place.</small></div>
    <details class="fold"><summary>Picture and size</summary><div class="stack tight"><div class="row"><button data-tip="Choose a picture and line it up with the grid" onClick={picture}><Icon n="map" />{m.image ? 'Change or realign the picture' : 'Add a picture'}</button>{m.image && <button onClick={() => void op({ m: 'set', put: { image: null } })}>Remove the picture</button>}</div>
    <div class="row"><Field label="Squares across"><NumberInput value={m.cols} min={3} max={MAX_SIDE} onSet={(cols) => void op({ m: 'size', cols, rows: m.rows })} /></Field><Field label="Squares down"><NumberInput value={m.rows} min={3} max={MAX_SIDE} onSet={(rows) => void op({ m: 'size', cols: m.cols, rows })} /></Field></div>{m.image && <p class="soft">Changing the size removes the picture, because it no longer fits the squares.</p>}
    <div><button class="danger" data-tip="Asks first. You can undo it." onClick={drop}>Remove the map</button></div></div></details>
    <details class="fold"><summary>Rules on this map</summary><div class="stack tight"><div><b>Diagonals</b><Segmented label="Diagonals" value={m.diagonals} onSet={(diagonals) => void op({ m: 'set', put: { diagonals } })} options={[{ id: 'simple', name: 'Always 5 ft', tip: 'The usual rule: a diagonal step costs the same as any other' }, { id: 'alternate', name: '5, then 10 ft', tip: 'The optional rule: every second diagonal step costs double' }]} /></div>
    <Field label="Highest anyone can fly, in feet" hint={m.ceiling ? 'Heights above this are lowered to it.' : '0 means no limit.'}><NumberInput value={m.ceiling ?? 0} min={0} max={1000} onSet={(n) => void op({ m: 'set', put: { ceiling: n || null } })} /></Field>
    {check(m.memory, 'Explored places stay on the map', 'Dimmed, and without anyone who is there now.', (memory) => ({ m: 'set', put: { memory } }))}
    {check(m.order, 'Turn order lists only who a player can see', 'Off: everyone in the fight is listed, except those you hide.', (order) => ({ m: 'set', put: { order } }))}</div></details></>;
}

// ---------------------------------------------------------------- laying a picture under the grid

const toBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser couldn’t save the picture.'))), type, 0.85));
const upload = async (url: string, body: Blob) => { const r = await fetch(`/api/${url}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body }); const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error ?? 'The picture couldn’t be saved.'); return d.id as string; };
function sheet(w: number, h: number) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

function Lay({ e, act, onClose, inline }: { e: Encounter; act: Do; onClose: () => void; inline?: boolean }) {
  const had = e.map?.image;
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [across, setAcross] = useState(had?.across ?? 24);
  const [[dx, dy], setOff] = useState<[number, number]>([had?.dx ?? 0, had?.dy ?? 0]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const source = useRef(had?.source ?? '');
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  useEffect(() => { if (had) fetch(`/api/maps/${had.source}/source`).then(async (r) => { if (r.ok) setImg(await createImageBitmap(await r.blob())); }).catch(() => undefined); }, []);
  const px = img ? img.width / across : 1;
  const cols = img ? Math.min(MAX_SIDE, Math.floor(across - dx + 0.02)) : 0; const rows = img ? Math.min(MAX_SIDE, Math.floor(img.height / px - dy + 0.02)) : 0;
  const pickFile = async (file: File) => {
    setError('');
    try {
      const b = await createImageBitmap(file);
      source.current = '';
      setImg(b); setOff([0, 0]);
      // many maps say their size in the name, such as "Cave 30x20.png"
      const said = /(\d{1,3})\s*[x×]\s*(\d{1,3})/i.exec(file.name);
      const [w, h] = said ? [Number(said[1]), Number(said[2])] : [0, 0];
      if (w >= 3 && w <= 200 && h >= 3 && Math.abs(w / h - b.width / b.height) < 0.06 * (w / h)) setAcross(w);
      else { const step = [70, 100, 140, 50, 64, 72, 128, 150, 200].find((n) => b.width % n === 0 && b.height % n === 0 && b.width / n >= 8 && b.width / n <= MAX_SIDE); setAcross(step ? b.width / step : e.map?.cols ?? 24); }
    } catch { setError('This browser can’t open that file as a picture. PNG, JPEG and WebP work.'); }
  };
  useEffect(() => {
    const el = view.current; if (!el || !img) return;
    const w = el.parentElement!.clientWidth; const s = Math.min(w / img.width, (innerHeight * 0.45) / img.height); const r = Math.min(2, devicePixelRatio || 1);
    el.width = Math.round(img.width * s * r); el.height = Math.round(img.height * s * r); el.style.width = `${img.width * s}px`; el.style.height = `${img.height * s}px`;
    const g = el.getContext('2d')!; const k = el.width / img.width; const z = px * k;
    g.drawImage(img, 0, 0, el.width, el.height);
    g.fillStyle = '#0009'; const [x0, y0, x1, y1] = [dx * z, dy * z, (dx + cols) * z, (dy + rows) * z];
    g.fillRect(0, 0, x0, el.height); g.fillRect(x1, 0, el.width, el.height); g.fillRect(x0, 0, x1 - x0, y0); g.fillRect(x0, y1, x1 - x0, el.height);
    for (const [c, lw] of [['#000a', 3], ['#ffe05c', 1]] as const) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); for (let i = 0; i <= cols; i++) { g.moveTo((dx + i) * z, y0); g.lineTo((dx + i) * z, y1); } for (let j = 0; j <= rows; j++) { g.moveTo(x0, (dy + j) * z); g.lineTo(x1, (dy + j) * z); } g.stroke(); }
  }, [img, across, dx, dy, cols, rows]);
  const wrap = (n: number) => Math.round((((n % 1) + 1) % 1) * 1000) / 1000;
  const save = async () => {
    if (!img) return;
    setError(''); setBusy('Saving the picture…');
    try {
      const type = (await toBlob(sheet(1, 1), 'image/webp')).type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (!source.current) { const s = Math.min(1, 4096 / Math.max(img.width, img.height)); const c = sheet(img.width * s, img.height * s); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); source.current = await upload('maps', await toBlob(c, type)); }
      // each square is its own small picture, so a player can be sent only those they've seen
      const size = Math.max(16, Math.min(80, Math.ceil(px), Math.floor(Math.sqrt(24e6 / (cols * rows)))));
      const parts: Blob[] = []; const list: [number, number][] = [];
      const n = cols * rows;
      for (let i = 0; i < n; i += 32) {
        const some = await Promise.all(Array.from({ length: Math.min(32, n - i) }, async (_, k) => { const c = sheet(size, size); const g = c.getContext('2d')!; g.fillStyle = '#d8d0bd'; g.fillRect(0, 0, size, size); g.drawImage(img, ((i + k) % cols + dx) * px, (Math.floor((i + k) / cols) + dy) * px, px, px, 0, 0, size, size); return toBlob(c, type); }));
        some.forEach((b, k) => { parts.push(b); list.push([i + k, b.size]); });
        setBusy(`Cutting it into squares: ${Math.round(((i + some.length) / n) * 100)}%`);
      }
      const head = new TextEncoder().encode(JSON.stringify({ cols, rows, px: size, type, list }));
      const len = new DataView(new ArrayBuffer(4)); len.setUint32(0, head.length, true);
      const id = await upload('maps/squares', new Blob([len.buffer as ArrayBuffer, head, ...parts]));
      const image: Picture = { id, source: source.current, across, dx, dy };
      if (!e.map) { if (!await act({ do: 'map', map: { m: 'new', cols, rows } })) throw new Error('The map couldn’t be made.'); } else if ((e.map.cols !== cols || e.map.rows !== rows) && !await act({ do: 'map', map: { m: 'size', cols, rows } })) throw new Error('The map couldn’t be resized.');
      if (await act({ do: 'map', map: { m: 'set', put: { image } } })) onClose();
    } catch (x) { setError(errorText(x)); }
    setBusy('');
  };
  return <div class="stack tight" style={{ width: '100%' }}>
    <Field label="Picture of the map" hint="PNG, JPEG or WebP, seen straight from above. Something like “Cave 30x20.jpg” is measured by its name."><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(x) => { const f = x.currentTarget.files?.[0]; if (f) void pickFile(f); }} /></Field>
    {error && <Note bad>{error}</Note>}
    {img && <><p>Set how many squares fit across, then drag the picture until the yellow grid lies on its squares.</p>
      <canvas ref={view} class="layview" aria-label="The picture with the grid on it" onPointerDown={(x) => { x.currentTarget.setPointerCapture(x.pointerId); drag.current = { x: x.clientX, y: x.clientY, dx, dy }; }} onPointerMove={(x) => { const d = drag.current; if (!d || !view.current) return; const z = view.current.width / Math.min(2, devicePixelRatio || 1) / across; setOff([wrap(d.dx + (x.clientX - d.x) / z), wrap(d.dy + (x.clientY - d.y) / z)]); }} onPointerUp={() => { drag.current = null; }} />
      <div class="row"><Field label="Squares across"><input class="num" inputMode="decimal" value={String(across)} onInput={(x) => { const n = Number(x.currentTarget.value); if (n >= 3 && n <= 200) setAcross(n); }} /></Field><div class="stepper"><button aria-label="A little fewer squares" onClick={() => setAcross(Math.max(3, Math.round((across - 0.1) * 10) / 10))}>−</button><span>fine</span><button aria-label="A little more squares" onClick={() => setAcross(Math.min(200, Math.round((across + 0.1) * 10) / 10))}>+</button></div>
        <div class="row nudge" role="group" aria-label="Move the grid">{([['left', -0.02, 0], ['right', 0.02, 0], ['up', 0, -0.02], ['down', 0, 0.02]] as const).map(([t, a, b]) => <button key={t} class="iconbtn" aria-label={`Grid a little ${t}`} onClick={() => setOff([wrap(dx + a), wrap(dy + b)])}><span style={{ rotate: { left: '-90deg', right: '90deg', up: '0deg', down: '180deg' }[t], display: 'inline-flex' }}><Icon n="up" /></span></button>)}</div></div>
      <p>The map will be <b>{cols} × {rows}</b> squares, or {cols * 5} × {rows * 5} feet.{across - dx > MAX_SIDE + 1 && ` Only ${MAX_SIDE} squares fit each way.`}{e.map && (e.map.cols !== cols || e.map.rows !== rows) && ` It is ${e.map.cols} × ${e.map.rows} now; walls keep their squares, and anything outside is removed.`}</p></>}
    <div class="row end">{busy && <span role="status">{busy}</span>}<button onClick={onClose} disabled={!!busy}>Cancel</button><button class="primary" disabled={!img || !!busy || cols < 3 || rows < 3} onClick={() => void save()}>{inline ? 'Make the map' : 'Use this picture'}</button></div></div>;
}

// ---------------------------------------------------------------- inviting players

export function Invite({ fight, onClose, onShown }: { fight?: { id: string; shown: boolean; map: boolean }; onClose: () => void; onShown?: () => void }) {
  const { say } = useApp();
  const [s, setS] = useState<{ join: string; address: string } | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const ask = async (b: object) => { setError(''); try { const r = await api('POST', 'table/invite', b); setS(r); return r; } catch (e) { setError(errorText(e)); return null; } };
  useEffect(() => { void (async () => { try { const r = await api('GET', 'table/settings'); setTyped(r.address || r.suggested || location.origin); await ask({}); } catch (e) { setError(errorText(e)); } })(); }, []);
  const base = (/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `http://${typed.trim()}`).replace(/\/+$/, '');
  const link = s?.join ? `${base}/#/join/${s.join}` : '';
  const code = useMemo(() => { try { return link ? qr(link) : null; } catch { return null; } }, [link]);
  const local = /\/\/(localhost|127\.|\[::1)/i.test(base);
  return <Dialog title="Invite players" onClose={onClose}><div class="stack tight invite">
    {error && <Note bad>{error}</Note>}
    {fight && !fight.shown && <div class="note stack tight"><p>Players can join once you show them this.</p><button class="primary" onClick={async () => { try { await api('POST', 'table/show', { id: fight.id, open: fight.map }); onShown?.(); } catch (e) { setError(errorText(e)); } }}>Show it to players</button></div>}
    {code && s?.join ? <><p>Players scan this with their phone’s camera, on the same Wi-Fi.</p><svg class="qr" role="img" aria-label={`QR code for ${link}`} viewBox={`-4 -4 ${code.length + 8} ${code.length + 8}`} shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="#fff" /><path fill="#000" d={code.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')} /></svg>
      <p class="linkline"><a href={link}>{link}</a></p><p>Or they open the Map tab and type the code <b class="codeword">{s.join}</b></p></> : !error && <p>{s ? 'Joining by code is off.' : 'Loading…'}</p>}
    {local && <Note bad>Phones can’t open this address, because it means “this same device”. Type the address they use, such as your Pi’s.</Note>}
    <form class="row" onSubmit={async (e) => { e.preventDefault(); const r = await ask({ address: typed }); if (r) { setTyped(r.address || location.origin); say('Address saved.'); } }}><Field label="Address players use" hint={/\.local\b/i.test(base) ? 'Some Android phones can’t find names ending in .local. If scanning fails, type the Pi’s number address, such as http://192.168.0.10:4008.' : undefined}><input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></Field><button>Save</button></form>
    <div class="row">{s?.join ? <><button onClick={() => void ask({ renew: true })}>New code</button><button onClick={() => void ask({ off: true })}>Turn off joining</button></> : <button onClick={() => void ask({})}>Turn on joining</button>}</div>
    <p class="soft">A new code stops the old one from working. People already in the game stay in.</p></div></Dialog>;
}
