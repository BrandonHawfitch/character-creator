/** The DM's side of the battle map: moving anyone, drawing the place, painting the fog, and who shares sight with whom. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isDown, nameOf, tagsOf, type Combatant, type Encounter, type Op, type Person } from '../../shared/encounter.ts';
import { allowance, at, feetLeft, GROUND, inside, MAX_SIDE, sights, sizeOf, speedOf, spots, spread, TEAMS, teamName, teamOf, type BattleMap, type Ground, type MapOp, type Picture, type WallKind } from '../../shared/map.ts';
import { qr } from '../../shared/qr.ts';
import { api } from '../api.ts';
import { Board, Tiles, type BoardApi, type Held, type Marks, type Piece, type Point, type Scene } from '../board.tsx';
import { Confirm, Dialog, errorText, Field, Icon, Note, NumberInput, Segmented, typing, useApp } from '../ui.tsx';
import { MapButtons } from './map.tsx';

type Do = (op: Op) => Promise<boolean>;
type Tab = 'move' | 'build' | 'fog' | 'groups' | 'setup';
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

interface Props { e: Encounter; people: Record<string, Person>; act: Do; picked: string[]; setPicked: (ids: string[]) => void; detail: ComponentChildren }
export function DmMap(p: Props) {
  const [laying, setLaying] = useState(false);
  if (!p.e.map) return <div class="panel stack tight" style={{ justifyItems: 'start' }}><h2>No map yet</h2><p>Use a picture of a map, or draw one on an empty grid. Players see it once the fight starts, and only the parts their characters can see.</p>{laying ? <Lay {...p} onClose={() => setLaying(false)} inline /> : <div class="row"><button class="primary" onClick={() => setLaying(true)}><Icon n="map" />Use a picture</button><button onClick={() => void p.act({ do: 'map', map: { m: 'new', cols: 24, rows: 18 } })}>Start with an empty grid</button></div>}</div>;
  return <Editor {...p} m={p.e.map} />;
}

function Editor({ e, m, people, act, picked, setPicked, detail }: Props & { m: BattleMap }) {
  const { say } = useApp();
  const board = useRef<BoardApi>(null);
  const [tab, setTab] = useState<Tab>('move');
  const [tool, setTool] = useState<Tool>('wall');
  const [wall, setWall] = useState<'wall' | 'window' | 'secret'>('wall');
  const [door, setDoor] = useState<'door' | 'locked' | 'open'>('door');
  const [ground, setGround] = useState<Ground>('d');
  const [lamp, setLamp] = useState('20,40');
  const [size, setSize] = useState('1');
  const [paint, setPaint] = useState<'+' | '-' | '.'>('+');
  /** whose eyes: '' everything, 'all', 't:<group>', 'c:<combatant>' */
  const [as, setAs] = useState('');
  const [placing, setPlacing] = useState<string[]>([]);
  const [ask, setAsk] = useState<'picture' | 'drop' | null>(null);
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

  const who = tab === 'fog' && !as ? 'all' : as;
  const sight = useMemo(() => {
    if (!who) return undefined;
    const s = sights({ combatants: e.combatants, map: m }, people);
    return who === 'all' ? s.all() : who.startsWith('t:') ? s.any(e.combatants.filter((c) => teamOf(m, c) === who.slice(2)).map((c) => c.id)) : s.of(who.slice(2));
  }, [who, m, e.combatants, people]);
  const scene: Scene = useMemo(() => ({
    cols: m.cols, rows: m.rows, ground: m.ground, walls: Object.entries(m.walls), lamps: m.lamps.map((l) => [l.x, l.y]), veil: true,
    ...(sight ? { squares: sight.level.reduce((t, v) => t + v, '') } : {}),
    pieces: e.combatants.flatMap((c): Piece[] => {
      const t = m.tokens[c.id];
      const to = draft.move?.[c.id] ?? spot(c.id);
      if (!t || !to) return [];
      const v = person(c) ?? c;
      return [{ id: c.id, x: to[0], y: to[1], size: sizeOf(c, t), name: name(c), foe: c.side === 'foe', tags: tagsOf(c, person(c)).map((x) => x.text), hp: `${Math.max(0, v.hp)}/${v.max}`, down: isDown(c, person(c)), ...(c.id === e.active ? { active: true } : {}), ...(c.color ? { color: c.color } : {}), ...(c.image ? { image: c.image } : {}), ghost: !!c.hidden || (!!sight && who !== `c:${c.id}` && !spots({ combatants: e.combatants, map: m }, people, sight, c)) }];
    }),
  }), [m, e, people, sight, draft.move, ahead]);
  const marks: Marks = {
    picked, measure: draft.measure, strokes: tab === 'fog' ? m.brush[who] : undefined,
    cells: draft.cells ? [{ at: draft.cells, color: tab === 'fog' ? (paint === '+' ? '#55e08a77' : paint === '-' ? '#ff5b4477' : '#ffffff66') : '#ffd35c77' }] : [],
    edges: draft.edges ? [{ list: draft.edges, color: tool === 'erase' ? '#ff5b44' : '#ffb52e' }] : [],
  };
  const tokenAt = (q: Point) => e.combatants.filter((c) => m.tokens[c.id]).reverse().find((c) => { const [x, y] = spot(c.id)!; const s = sizeOf(c, m.tokens[c.id]); return q.x >= x && q.y >= y && q.x < x + s && q.y < y + s; });

  const onTap = (q: Point) => {
    const x = Math.floor(q.x); const y = Math.floor(q.y);
    if (!inside(m, x, y)) return;
    if (tab === 'move' || tab === 'groups' || tab === 'setup') {
      if (placing.length) { void op({ m: 'place', at: spread({ combatants: e.combatants, map: m }, people, placing, x, y) }); setPlacing([]); return; }
      const near = nearest(m, q);
      const kind = near && near.off < 0.28 ? m.walls[near.edge] : undefined;
      if (near && (kind === 'door' || kind === 'open' || kind === 'locked')) { void op({ m: 'door', edge: near.edge, to: kind === 'open' ? 'door' : 'open' }); return; }
    }
  };
  const onDrag = (what: 'start' | 'move' | 'end' | 'cancel', q: Point, held: Held): boolean | void => {
    if (what === 'start') {
      const [x, y] = [Math.floor(q.x), Math.floor(q.y)];
      const start = (kind: string, id?: string) => { drag.current = { kind, from: q, last: corner(m, q), cells: new Set(), edges: new Set(), id }; };
      if (tab === 'fog' || tab === 'build') {
        if (!inside(m, x, y)) return false;
        const kind = tab === 'fog' || tool === 'ground' ? (size === 'box' ? 'box' : 'brush') : tool;
        start(kind);
        onDrag('move', q, held);
        return true;
      }
      if (placing.length) return false;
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
    if (ev.key === 'Escape') { if (placing.length) setPlacing([]); return; }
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

  const off = e.combatants.filter((c) => !m.tokens[c.id]);
  const sel = e.combatants.filter((c) => picked.includes(c.id) && m.tokens[c.id]);
  const one = sel[0]; const tok = one && m.tokens[one.id];
  const people_ = e.combatants.filter((c) => c.character); const rest = e.combatants.filter((c) => !c.character);
  const teams = TEAMS.filter((t) => e.combatants.some((c) => teamOf(m, c) === t.id));
  const eyes = <select value={who} onChange={(x) => setAs(x.currentTarget.value)} aria-label={tab === 'fog' ? 'Fog for' : 'See as'}>{tab !== 'fog' && <option value="">Everything (you)</option>}<option value="all">{tab === 'fog' ? 'Everyone' : 'Shared screen'}</option>{teams.length > 0 && <optgroup label="Groups">{teams.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>}{people_.length > 0 && <optgroup label="Characters">{people_.map((c) => <option key={c.id} value={`c:${c.id}`}>{name(c)}</option>)}</optgroup>}{rest.length > 0 && <optgroup label="Others">{rest.map((c) => <option key={c.id} value={`c:${c.id}`}>{name(c)}</option>)}</optgroup>}</select>;
  const sizes = <Segmented label="Brush" value={size} onSet={setSize} options={[{ id: '1', name: '1' }, { id: '3', name: '3' }, { id: '5', name: '5' }, { id: 'box', name: 'Box' }]} />;
  const inName = who === 'all' ? 'everyone' : who.startsWith('t:') ? teamName(who.slice(2)) : name(e.combatants.find((c) => c.id === who.slice(2)) ?? e.combatants[0] ?? ({ name: '' } as Combatant));
  const hint = placing.length ? `Click the map to place ${placing.length === 1 ? name(e.combatants.find((c) => c.id === placing[0])!) : `${placing.length} combatants`}. Escape cancels.` : tab === 'build' ? { wall: 'Drag along the grid lines.', room: 'Drag from corner to corner.', door: 'Click a line. Click it again to make it wall.', erase: 'Drag over walls and doors.', ground: 'Drag over squares.', lamp: 'Click a square. Click a light to remove it.' }[tool] : tab === 'fog' ? `Painting for ${inName}. + is always shown, − always hidden.` : 'Drag anyone to move them. Click a door to open or close it. Shift and drag measures.';

  return <div class="dmmap">
    <div class="mapside">
      <nav class="maptabs" aria-label="Map tools">{([['move', 'Move'], ['build', 'Build'], ['fog', 'Fog'], ['groups', 'Alliances'], ['setup', 'Setup']] as [Tab, string][]).map(([k, n]) => <button key={k} aria-pressed={tab === k} onClick={() => { if (tab === 'fog' && k !== 'fog') setAs(''); setTab(k); setPlacing([]); setDraft({}); drag.current = null; }}>{n}</button>)}</nav>
      <div class="mapsidein stack tight">
        {tab === 'move' && <>
          <div><b>Players may move</b><Segmented label="Players may move" value={m.moves} onSet={(moves) => void op({ m: 'set', put: { moves } })} options={[{ id: 'turns', name: 'On their turn' }, { id: 'free', name: 'Freely' }, { id: 'locked', name: 'Not now' }]} /></div>
          {off.length > 1 && <div class="row"><button aria-pressed={placing.length === off.length} onClick={() => setPlacing(placing.length ? [] : off.map((c) => c.id))}>Place all {off.length}</button>{off.some((c) => c.character) && off.some((c) => !c.character) && <button onClick={() => setPlacing(off.filter((c) => c.character).map((c) => c.id))}>Place the characters</button>}</div>}
          <ol class="slim">{e.combatants.map((c) => { const v = person(c) ?? c; const t = m.tokens[c.id]; return <li key={c.id} class={`${c.id === e.active ? 'now' : ''}${picked.includes(c.id) ? ' on' : ''}${isDown(c, person(c)) ? ' down' : ''}`}><button aria-pressed={picked.includes(c.id)} onClick={(x) => { if (x.ctrlKey || x.shiftKey || x.metaKey) setPicked(picked.includes(c.id) ? picked.filter((i) => i !== c.id) : [...picked, c.id]); else setPicked([c.id]); show(c.id); }}><span class="ini_">{c.initiative ?? '–'}</span><b class="grow">{name(c)}</b>{c.hidden && <Icon n="hide" />}<span>{v.hp}/{v.max}</span></button>{!t && <button class={placing.includes(c.id) ? 'primary' : ''} onClick={() => setPlacing(placing.includes(c.id) ? placing.filter((i) => i !== c.id) : [...placing, c.id])}>Place</button>}</li>; })}</ol>
          {one && tok && <div class="panel stack tight tokset"><div class="row between"><b>{sel.length > 1 ? `${sel.length} selected` : name(one)}</b><button class="quiet" onClick={() => void op({ m: 'lift', ids: sel.map((c) => c.id) })}>Take off the map</button></div>
            {sel.length === 1 && <p>{feetLeft(tok, speedOf(one, person(one)))} of {allowance(tok, speedOf(one, person(one)))} ft left{tok.dash ? ', dashed' : ''}. {teamOf(m, one) ? `Shares sight with ${teamName(teamOf(m, one))}.` : 'Sees alone.'}</p>}
            <div class="row"><button onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id) })}>Full movement back</button><button onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: 10 })}>+10 ft</button><button onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: -10 })}>−10 ft</button></div>
            <div class="row two_"><Field label="Carried light"><select value={tok.lamp?.join() ?? ''} onChange={(x) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { lamp: LIGHTS.find((l) => l[0] === x.currentTarget.value)?.[2] ?? null } })}>{LIGHTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
              <Field label="Size"><select value={tok.size ?? ''} onChange={(x) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { size: Number(x.currentTarget.value) || null } })}><option value="">Automatic ({sizeOf(one)}×{sizeOf(one)})</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}×{n}</option>)}</select></Field></div></div>}
          {detail}</>}
        {tab === 'build' && <>
          <div class="toolgrid" role="group" aria-label="What to draw">{([['wall', 'Wall'], ['room', 'Room'], ['door', 'Door'], ['erase', 'Erase'], ['ground', 'Terrain'], ['lamp', 'Light']] as [Tool, string][]).map(([k, n]) => <button key={k} aria-pressed={tool === k} onClick={() => setTool(k)}>{n}</button>)}</div>
          {(tool === 'wall' || tool === 'room') && <><Segmented label="Kind of wall" value={wall} onSet={setWall} options={[{ id: 'wall', name: 'Wall' }, { id: 'window', name: 'Window' }, { id: 'secret', name: 'Secret door' }]} /><p class="soft">{{ wall: 'Stops sight and movement.', window: 'Stops movement but not sight. Good for railings and arrow slits too.', secret: 'Players see an ordinary wall until you make it a door.' }[wall]}</p></>}
          {tool === 'door' && <><Segmented label="Kind of door" value={door} onSet={setDoor} options={[{ id: 'door', name: 'Closed' }, { id: 'locked', name: 'Locked' }, { id: 'open', name: 'Open' }]} /><p class="soft">Players next to a closed door can open it. A locked one looks closed to them, and only you can open it.</p></>}
          {tool === 'ground' && <><div class="toolgrid" role="group" aria-label="Terrain">{(Object.entries(GROUND) as [Ground, string][]).map(([k, n]) => <button key={k} aria-pressed={ground === k} onClick={() => setGround(k)}>{n}</button>)}</div>{sizes}<p class="soft">{{ '.': 'Ordinary floor.', g: 'Looks like grass; moves like floor.', d: 'Costs twice the movement.', w: 'Costs twice the movement.', x: 'Marked as dangerous. You decide what it does.', '#': 'Rock or pillars: stops sight and movement.' }[ground]}</p></>}
          {tool === 'lamp' && <><Field label="Kind of light"><select value={lamp} onChange={(x) => setLamp(x.currentTarget.value)}>{LIGHTS.filter((l) => l[0]).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>{m.light === 'bright' && <Note>The whole map is brightly lit now, so lights change nothing. Set it to dim or dark under Setup.</Note>}</>}
          <p class="soft">Right-drag, or drag with two fingers, to move the map while drawing.</p></>}
        {tab === 'fog' && <>
          <Field label="Fog for" hint="You see the map as they do. Anything set for one person wins over their group, and that over everyone.">{eyes}</Field>
          <Segmented label="Paint" value={paint} onSet={setPaint} options={[{ id: '+', name: 'Show' }, { id: '-', name: 'Hide' }, { id: '.', name: 'Automatic' }]} />
          <p class="soft">{{ '+': 'They always see these squares, and whoever stands there.', '-': 'They never see these squares, even right beside them.', '.': 'Back to what their characters can really see.' }[paint]}</p>
          {sizes}
          <div class="row"><button onClick={() => void op({ m: 'brush', who, at: 'all', to: '+' })}>Show everything</button><button onClick={() => void op({ m: 'brush', who, at: 'all', to: '-' })}>Hide everything</button><button disabled={!m.brush[who]} onClick={() => void op({ m: 'brush', who, at: 'all', to: '.' })}>All automatic</button></div>
          <div class="row"><button onClick={() => void op({ m: 'forget', who, at: 'all' })}>Forget explored places</button></div>
          <p class="legend_"><span><i style={{ background: '#d8d0bd' }} />Seen now</span><span><i style={{ background: '#5d5b55' }} />Remembered</span><span><i style={{ background: '#141a1c' }} />Unknown</span></p></>}
        {tab === 'groups' && <>
          <p>People in the same group see everything each other’s characters see. On their own, they see only for themselves. Changes reach players at once.</p>
          <div class="row"><button onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: 'party' })}>All in the party</button><button onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: '' })}>Everyone on their own</button></div>
          {[['Characters', people_], ['Monsters and others', rest]].map(([t, l]) => (l as Combatant[]).length > 0 && <section key={t as string}><h3>{t as string}</h3>{(l as Combatant[]).map((c) => <label class="line" key={c.id}><span class="grow"><b>{name(c)}</b></span><select value={teamOf(m, c)} onChange={(x) => void op({ m: 'team', ids: [c.id], to: x.currentTarget.value })}><option value="">On their own</option>{TEAMS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>)}</section>)}</>}
        {tab === 'setup' && <Setup {...{ m, op }} picture={() => setAsk('picture')} drop={() => setAsk('drop')} />}
      </div>
    </div>
    <div class="mapmain"><Board ref={board} scene={scene} marks={marks} tiles={tiles} tick={tick} onTap={onTap} onDrag={onDrag} cursor={placing.length || tab === 'build' || tab === 'fog' ? 'crosshair' : undefined} label={`Battle map with ${scene.pieces.length} combatants. The list beside it selects them, and the arrow keys move the selected ones.`}><MapButtons board={board} />{m.off && <span class="mapflag">Hidden from players</span>}</Board>
      <div class="mapfoot"><p role="status">{hint}</p>{tab !== 'fog' && <label>See as {eyes}</label>}</div></div>
    {ask === 'picture' && <Dialog wide title="The map’s picture" onClose={() => setAsk(null)}><Lay {...{ e, act }} onClose={() => setAsk(null)} /></Dialog>}
    {ask === 'drop' && <Confirm title="Remove the map?" yes="Remove the map" onClose={() => setAsk(null)} onYes={() => void op({ m: 'drop' })}><p>Walls, fog and positions go with it. The fight itself stays. You can undo this.</p></Confirm>}
  </div>;
}

function Setup({ m, op, picture, drop }: { m: BattleMap; op: (o: MapOp) => Promise<boolean>; picture: () => void; drop: () => void }) {
  const check = (on: boolean, text: string, hint: string, set: (v: boolean) => MapOp) => <label class="check set_"><input type="checkbox" checked={on} onChange={() => void op(set(!on))} /><span><b>{text}</b><small class="block">{hint}</small></span></label>;
  return <><div class="row"><button onClick={picture}><Icon n="map" />{m.image ? 'Change or realign the picture' : 'Add a picture'}</button>{m.image && <button onClick={() => void op({ m: 'set', put: { image: null } })}>Remove the picture</button>}</div>
    <div class="row"><Field label="Squares across"><NumberInput value={m.cols} min={3} max={MAX_SIDE} onSet={(cols) => void op({ m: 'size', cols, rows: m.rows })} /></Field><Field label="Squares down"><NumberInput value={m.rows} min={3} max={MAX_SIDE} onSet={(rows) => void op({ m: 'size', cols: m.cols, rows })} /></Field></div>{m.image && <p class="soft">Changing the size removes the picture, because it no longer fits the squares.</p>}
    <div><b>Light</b><Segmented label="Light" value={m.light} onSet={(light) => void op({ m: 'set', put: { light } })} options={[{ id: 'bright', name: 'Bright' }, { id: 'dim', name: 'Dim' }, { id: 'dark', name: 'Dark' }]} /><small>In the dark, characters see only by darkvision, carried light and lights you place.</small></div>
    <div><b>Diagonals</b><Segmented label="Diagonals" value={m.diagonals} onSet={(diagonals) => void op({ m: 'set', put: { diagonals } })} options={[{ id: 'simple', name: 'Always 5 ft' }, { id: 'alternate', name: '5, then 10 ft' }]} /></div>
    {check(m.memory, 'Explored places stay on the map', 'Dimmed, and without anyone who is there now.', (memory) => ({ m: 'set', put: { memory } }))}
    {check(m.order, 'Turn order lists only who a player can see', 'Off: everyone in the fight is listed, except those you hide.', (order) => ({ m: 'set', put: { order } }))}
    {check(!!m.off, 'Hide the map from players', 'They get the plain turn order until you bring it back.', (off) => ({ m: 'set', put: { off } }))}
    <button class="danger" onClick={drop}>Remove the map</button></>;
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

export function Invite({ fight, onClose, onShown }: { fight?: { id: string; shown: boolean }; onClose: () => void; onShown?: () => void }) {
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
    {fight && !fight.shown && <div class="note stack tight"><p>Players can join once you show them this encounter.</p><button class="primary" onClick={async () => { try { await api('POST', 'table/show', { id: fight.id }); onShown?.(); } catch (e) { setError(errorText(e)); } }}>Show it to players</button></div>}
    {code && s?.join ? <><p>Players scan this with their phone’s camera, on the same Wi-Fi.</p><svg class="qr" role="img" aria-label={`QR code for ${link}`} viewBox={`-4 -4 ${code.length + 8} ${code.length + 8}`} shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="#fff" /><path fill="#000" d={code.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')} /></svg>
      <p class="linkline"><a href={link}>{link}</a></p><p>Or they open the Map tab and type the code <b class="codeword">{s.join}</b></p></> : !error && <p>{s ? 'Joining by code is off.' : 'Loading…'}</p>}
    {local && <Note bad>Phones can’t open this address, because it means “this same device”. Type the address they use, such as your Pi’s.</Note>}
    <form class="row" onSubmit={async (e) => { e.preventDefault(); const r = await ask({ address: typed }); if (r) { setTyped(r.address || location.origin); say('Address saved.'); } }}><Field label="Address players use" hint={/\.local\b/i.test(base) ? 'Some Android phones can’t find names ending in .local. If scanning fails, type the Pi’s number address, such as http://192.168.0.10:4008.' : undefined}><input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></Field><button>Save</button></form>
    <div class="row">{s?.join ? <><button onClick={() => void ask({ renew: true })}>New code</button><button onClick={() => void ask({ off: true })}>Turn off joining</button></> : <button onClick={() => void ask({})}>Turn on joining</button>}</div>
    <p class="soft">A new code stops the old one from working. People already in the game stay in.</p></div></Dialog>;
}
