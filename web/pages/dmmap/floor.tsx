/** Beside the DM's map: a floor of tiles that turn red, then fall. The tiles themselves are clicked on the map. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { type Encounter, type Person, nameOf } from '../../../shared/fight/index.ts';
import {
  type BattleMap,
  type Floor,
  floorAt,
  floorLasts,
  type MapOp,
  sizeOf,
  squaresOf,
  type Tile,
  tileAt,
  tilesOf,
  unfloored,
} from '../../../shared/map/index.ts';
import type { Marks, Point } from '../../board.tsx';
import { Confirm, Field, NumberInput, Segmented } from '../../ui.tsx';

/** What the floor tools are set to. */
export interface FloorKit {
  /** what clicked tiles become */
  paint: Tile;
  /** for a floor not made yet */
  size: number;
  random: number;
  ring: number;
}
export const FLOOR_KIT: FloorKit = { paint: '!', size: 2, random: 1, ring: 2 };

const PAINTS: { id: Tile; name: string; tip: string }[] = [
  { id: '!', name: 'Red', tip: 'Gives warning: it is the next to fall' },
  { id: 'o', name: 'Gone', tip: 'Fallen already. Nobody can walk onto it' },
  { id: '#', name: 'Safe', tip: 'Never picked to fall. Only you see which tiles are safe' },
  { id: '.', name: 'Standing', tip: 'Ordinary floor that can be picked to fall' },
];
type Way = 'edges' | 'random' | 'both' | 'mine';
const WAYS: { id: Way; name: string; tip: string }[] = [
  { id: 'edges', name: 'Edges first', tip: 'The outer ring goes, then the next one in' },
  { id: 'random', name: 'Random tiles', tip: 'A few tiles anywhere, chosen by chance' },
  { id: 'both', name: 'Edges and random', tip: 'A random tile each round, and an outer ring every few rounds' },
  { id: 'mine', name: 'Only my picks', tip: 'Nothing is chosen for you: only tiles you make red fall' },
];
const wayOf = (f: { random: number; ring: number }): Way =>
  f.ring ? (f.random ? 'both' : 'edges') : f.random ? 'random' : 'mine';
/** What a way of falling starts out as, on a floor of so many tiles. */
const paceOf = (w: Way, tiles: number) => ({
  random: w === 'random' ? Math.max(1, Math.round(tiles / 25)) : w === 'both' ? 1 : 0,
  ring: w === 'edges' ? 1 : w === 'both' ? 2 : 0,
});
const s = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? ''));

/** What the map shows while these tools are open. */
export function floorMarks(m: BattleMap, kit: FloorKit, over: Point | null): Marks['floor'] {
  const f = m.floor;
  if (!f) return { size: Math.min(kit.size, m.cols, m.rows), plan: true };
  const on = over && over.x >= 0 && over.y >= 0 && over.x < m.cols && over.y < m.rows;
  return {
    size: f.size,
    safe: [...f.state].flatMap((c, i) => (c === '#' ? [i] : [])),
    ...(on ? { hot: tileAt(m, f.size, Math.floor(over.x), Math.floor(over.y)) } : {}),
  };
}
/** Every square of the tiles these squares belong to: a tile is always painted whole. */
export function wholeTiles(m: BattleMap, cells: number[]): number[] {
  const f = m.floor;
  if (!f) return cells;
  const hit = new Set(cells.map((i) => tileAt(m, f.size, i % m.cols, Math.floor(i / m.cols))));
  return Array.from({ length: m.cols * m.rows }, (_, i) => i).filter((i) =>
    hit.has(tileAt(m, f.size, i % m.cols, Math.floor(i / m.cols))),
  );
}
/** What painting these squares makes of them: painting what is already so stands it up again. */
export const paintTo = (m: BattleMap, cells: number[], paint: Tile): Tile =>
  cells.every((i) => floorAt(m, i % m.cols, Math.floor(i / m.cols)) === paint) ? '.' : paint;
/** What a click would do to the tile under the mouse. */
export function floorHint(m: BattleMap, kit: FloorKit, x: number, y: number): string {
  const is = floorAt(m, x, y);
  const now = {
    '.': 'This tile stands.',
    '!': 'This tile is next to fall.',
    o: 'This tile is gone.',
    '#': 'This tile is safe.',
  };
  const then = { '.': 'make it stand', '!': 'make it red', o: 'take it away', '#': 'make it safe' };
  const to = paintTo(m, [y * m.cols + x], kit.paint);
  return is === to ? now[is] : `${now[is]} Click to ${then[to]}${is === '.' ? '' : to === '.' ? ' again' : ''}.`;
}

function Ways({ v, tiles, onSet }: { v: Way; tiles: number; onSet: (p: { random: number; ring: number }) => void }) {
  return (
    <div>
      <b id="floorway">Which tiles turn red?</b>
      <div class="toolgrid two" role="group" aria-labelledby="floorway">
        {WAYS.map((w) => (
          <button key={w.id} data-tip={w.tip} aria-pressed={v === w.id} onClick={() => onSet(paceOf(w.id, tiles))}>
            {w.name}
          </button>
        ))}
      </div>
    </div>
  );
}
function Pace({ f, onSet }: { f: { random: number; ring: number }; onSet: (p: Partial<Floor>) => void }) {
  if (!f.random && !f.ring) return null;
  return (
    <div class="row">
      {f.random > 0 && (
        <Field label="Random tiles a round">
          <NumberInput value={f.random} min={1} max={50} onSet={(random) => onSet({ random })} />
        </Field>
      )}
      {f.ring > 0 && (
        <Field label="An outer ring">
          <select value={f.ring} onChange={(x) => onSet({ ring: Number(x.currentTarget.value) })}>
            <option value={1}>every round</option>
            <option value={2}>every 2nd round</option>
            <option value={3}>every 3rd round</option>
          </select>
        </Field>
      )}
    </div>
  );
}
const lastsText = (n: number | undefined) =>
  n === undefined ? 'Tiles you don’t pick stay standing.' : `At this pace the last tile falls in round ${n}.`;

export function FallingFloor({
  e,
  m,
  people,
  op,
  kit,
  set,
}: {
  e: Encounter;
  m: BattleMap;
  people: Record<string, Person>;
  op: (o: MapOp) => Promise<boolean>;
  kit: FloorKit;
  set: (k: Partial<FloorKit>) => void;
}) {
  const [ask, setAsk] = useState<'' | 'whole' | 'off'>('');
  const f = m.floor;
  if (!f) {
    const sizes = [1, 2, 3, 4].filter((n) => n <= Math.min(m.cols, m.rows));
    const { w, h } = tilesOf(m, kit.size);
    const plan = { size: kit.size, state: '.'.repeat(w * h), random: kit.random, ring: kit.ring };
    return (
      <>
        <p>
          The ground breaks away during the fight. A tile <b class="redtile">turns red</b> as a warning, and falls when
          the next round begins.
        </p>
        <div>
          <b id="tilesize">How big is a tile?</b>
          <div class="toolgrid two roomsizes" role="group" aria-labelledby="tilesize">
            {sizes.map((n) => {
              const t = tilesOf(m, n);
              return (
                <button key={n} aria-pressed={n === kit.size} onClick={() => set({ size: n })}>
                  {n * 5} ft
                  <small>
                    {t.w} × {t.h} tiles
                  </small>
                </button>
              );
            })}
          </div>
        </div>
        <Ways v={wayOf(kit)} tiles={w * h} onSet={set} />
        <Pace f={kit} onSet={set} />
        <p class="soft">{lastsText(floorLasts(m, plan, 1))} You can change all of this later.</p>
        <button
          class="primary"
          onClick={() => {
            set({ paint: '!' });
            void op({ m: 'floor', put: { size: kit.size, auto: true, random: kit.random, ring: kit.ring } });
          }}
        >
          Make the floor fall
        </button>
      </>
    );
  }
  const count = (c: Tile) => f.state.split(c).length - 1;
  const red = count('!');
  const put = (p: Partial<Pick<Floor, 'auto' | 'random' | 'ring'>>) => void op({ m: 'floor', put: p });
  const name = (id: string) =>
    nameOf(
      e.combatants.find((c) => c.id === id)!,
      people,
    );
  const gone = unfloored(m, e.combatants).filter((c) => !c.out);
  const onRed = e.combatants.filter((c) => {
    const t = m.tokens[c.id];
    return !!t && !t.height && !c.out && squaresOf(t, sizeOf(c, t)).some(([x, y]) => floorAt(m, x, y) === '!');
  });
  const lasts = floorLasts(m, f, e.running ? e.round + 1 : 1);
  const next: ComponentChildren = !f.auto ? (
    'Nothing falls by itself. Use the two buttons below.'
  ) : !e.running ? (
    'Starts with the fight: round 1 turns the first tiles red, and they fall when round 2 begins.'
  ) : (
    <>
      When round {e.round + 1} begins,{' '}
      {red ? `the ${s(red, 'red tile')} ${red === 1 ? 'falls' : 'fall'}` : 'nothing falls'}
      {f.random || f.ring ? ' and the next ones turn red.' : '. Click tiles to make them red.'}
    </>
  );
  return (
    <>
      <section class="floornow" aria-label="The floor now">
        <p>{next}</p>
        <ul class="tilecount">
          {(['.', '!', 'o', '#'] as Tile[])
            .filter((c) => c !== '#' || count(c))
            .map((c) => (
              <li key={c}>
                <i class={`tile t${'.!o#'.indexOf(c)}`} aria-hidden />
                <b>{count(c)}</b> {{ '.': 'standing', '!': 'red', o: 'gone', '#': 'safe' }[c]}
              </li>
            ))}
        </ul>
        {onRed.length > 0 && (
          <p>
            Standing on red: <b>{list(onRed.map((c) => name(c.id)))}</b>
          </p>
        )}
        {gone.length > 0 && (
          <p>
            Nothing under them: <b>{list(gone.map((c) => name(c.id)))}</b>. You decide what happens.
          </p>
        )}
      </section>
      <div>
        <b id="tilepaint">Click tiles on the map to make them</b>
        <div class="toolgrid two" role="group" aria-labelledby="tilepaint">
          {PAINTS.map((p) => (
            <button key={p.id} data-tip={p.tip} aria-pressed={kit.paint === p.id} onClick={() => set({ paint: p.id })}>
              <i class={`tile t${'.!o#'.indexOf(p.id)}`} aria-hidden />
              {p.name}
            </button>
          ))}
        </div>
        <small class="block">
          {PAINTS.find((p) => p.id === kit.paint)!.tip}. Drag to do several
          {kit.paint === '.' ? '.' : ', and click one again to undo it.'}
        </small>
      </div>
      <div class="stack tight">
        <b>When do red tiles fall?</b>
        <Segmented
          label="When do red tiles fall?"
          value={f.auto ? 'auto' : 'hand'}
          onSet={(v) => put({ auto: v === 'auto' })}
          options={[
            { id: 'auto', name: 'Each round', tip: 'By itself, as each round of the fight begins' },
            { id: 'hand', name: 'When I say', tip: 'Only with the buttons below' },
          ]}
        />
      </div>
      <div class="toolgrid two">
        <button
          class={!f.auto && red ? 'primary' : undefined}
          disabled={!red}
          data-tip="The red tiles fall right now, without waiting for the next round"
          onClick={() => void op({ m: 'fall', only: 'drop' })}
        >
          {red ? `Drop ${s(red, 'red tile')}` : 'Drop red tiles'}
        </button>
        <button
          disabled={!count('.') || (!f.random && !f.ring)}
          data-tip={
            f.random || f.ring
              ? 'Chooses the next tiles now, the way it is set below'
              : 'With “Only my picks”, you choose them on the map'
          }
          onClick={() => void op({ m: 'fall', only: 'warn' })}
        >
          Turn more red
        </button>
      </div>
      <Ways v={wayOf(f)} tiles={f.state.length} onSet={put} />
      <Pace f={f} onSet={put} />
      <p class="soft">
        {f.auto ? lastsText(lasts) : 'Used by “Turn more red”.'} Anyone with a height can fly over a gap.
      </p>
      <div class="row roomsoff">
        <button disabled={!red && !count('o')} onClick={() => setAsk('whole')}>
          Mend the floor…
        </button>
        <button onClick={() => setAsk('off')}>Remove it…</button>
      </div>
      {ask === 'whole' && (
        <Confirm
          title="Mend the floor?"
          yes="Mend it"
          onYes={() => {
            void op({
              m: 'tiles',
              at: Array.from({ length: m.cols * m.rows }, (_, i) => i).filter(
                (i) => floorAt(m, i % m.cols, Math.floor(i / m.cols)) !== '#',
              ),
              to: '.',
            });
          }}
          onClose={() => setAsk('')}
        >
          <p>Every red and fallen tile stands again. Safe tiles stay safe, and the pace stays as it is.</p>
        </Confirm>
      )}
      {ask === 'off' && (
        <Confirm
          title="Remove the falling floor?"
          yes="Remove it"
          onYes={() => void op({ m: 'floor', put: null })}
          onClose={() => setAsk('')}
        >
          <p>The map becomes ordinary ground again, with no gaps. The map’s Undo button brings it back.</p>
        </Confirm>
      )}
    </>
  );
}
