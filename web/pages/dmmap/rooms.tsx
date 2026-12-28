/** Beside the DM's map: rooms that slide a row or column at a time, or turn. The map itself is where they are dragged. */
import { useState } from 'preact/hooks';
import {
  type BattleMap,
  canSlide,
  fits,
  hasMoved,
  isWay,
  type MapOp,
  newRooms,
  nextRoom,
  roomGrid,
  roomNumber,
  type Rooms,
  setWay,
  type Side,
  SIDES,
} from '../../../shared/map/index.ts';
import type { Marks, Point } from '../../board.tsx';
import { Confirm, Field, Icon, Note, Segmented } from '../../ui.tsx';

/** What the rooms tools are set to. */
export interface RoomKit {
  /** squares to a side, for rooms not made yet */
  size?: number;
  mode: 'move' | 'ways';
  /** the chosen room */
  at?: number;
}
type Line = 'row' | 'col';
export type SlideRooms = (line: Line, n: number, by: 1 | -1) => void;

const NAMES: Record<Side, string> = { n: 'Top', e: 'Right', s: 'Bottom', w: 'Left' };
const sizesFor = (m: BattleMap) => [2, 3, 4, 5, 6, 7, 8, 9, 10].filter((s) => fits(m, s));
/** The size a map would be cut to: the one chosen, or the closest to 20 feet. */
const planned = (m: BattleMap, kit: RoomKit) => {
  const can = sizesFor(m);
  return can.find((s) => s === kit.size) ?? [...can].sort((a, b) => Math.abs(a - 4) - Math.abs(b - 4))[0];
};

/** The room under a point. */
export function roomAt(m: BattleMap, r: Rooms, q: Point): number | undefined {
  const { w } = roomGrid(m, r.size);
  if (q.x < 0 || q.y < 0 || q.x >= m.cols || q.y >= m.rows) return undefined;
  return Math.floor(q.y / r.size) * w + Math.floor(q.x / r.size);
}
interface Way {
  room: number;
  side: Side;
  x: number;
  y: number;
  open: boolean;
}
/** Every place where two rooms meet. */
function waysOf(m: BattleMap, r: Rooms): Way[] {
  const { w } = roomGrid(m, r.size);
  const s = r.size;
  return r.doors.flatMap((_, i) =>
    (['e', 's'] as const)
      .filter((side) => nextRoom(m, r, i, side) !== undefined)
      .map((side) => ({
        room: i,
        side,
        x: (i % w) * s + (side === 'e' ? s : s / 2),
        y: Math.floor(i / w) * s + (side === 's' ? s : s / 2),
        open: isWay(m, r, i, side),
      })),
  );
}
export const wayAt = (m: BattleMap, r: Rooms, q: Point): Way | undefined =>
  waysOf(m, r)
    .map((v) => ({ v, off: Math.hypot(v.x - q.x, v.y - q.y) }))
    .filter((x) => x.off < r.size * 0.4)
    .sort((a, b) => a.off - b.off)[0]?.v;

/** What the map shows while these tools are open. */
export function roomMarks(m: BattleMap, kit: RoomKit, over: Point | null): Marks['rooms'] {
  const r = m.rooms;
  if (!r) {
    const size = planned(m, kit);
    return size ? { size, plan: true } : undefined;
  }
  const near = over && kit.mode === 'ways' ? wayAt(m, r, over) : undefined;
  return {
    size: r.size,
    numbers: r.doors.map((_, i) => roomNumber(r, i)),
    still: r.still,
    picked: kit.at,
    hot: over && kit.mode === 'move' ? roomAt(m, r, over) : undefined,
    ...(kit.mode === 'ways'
      ? {
          ways: waysOf(m, r).map((v) => ({
            x: v.x,
            y: v.y,
            open: v.open,
            hot: near?.room === v.room && near.side === v.side,
          })),
        }
      : {}),
  };
}

export function MovingRooms({
  m,
  op,
  kit,
  set,
  slide,
}: {
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  kit: RoomKit;
  set: (k: Partial<RoomKit>) => void;
  slide: SlideRooms;
}) {
  const [ask, setAsk] = useState(false);
  const r = m.rooms;
  if (!r) {
    const size = planned(m, kit);
    if (!size)
      return (
        <Note>
          This map is {m.cols} × {m.rows} squares, which doesn’t divide into equal rooms. Change its size under Setup.
          12 × 12 or 20 × 20 work well.
        </Note>
      );
    const { w, h } = roomGrid(m, size);
    return (
      <>
        <p>
          For a maze that moves. The map is cut into square rooms, and you slide or turn them with everyone and
          everything inside.
        </p>
        <b id="roomsize">How many rooms?</b>
        <div class="toolgrid roomsizes" role="group" aria-labelledby="roomsize">
          {sizesFor(m).map((s) => (
            <button key={s} aria-pressed={s === size} onClick={() => set({ size: s })}>
              {m.cols / s} × {m.rows / s}
              <small>{s * 5} ft each</small>
            </button>
          ))}
        </div>
        <p class="soft">
          The blue lines on the map show where the new walls go. Walls already on those lines are replaced, and come
          back if you remove the rooms.
        </p>
        <button
          class="primary"
          onClick={() => {
            set({ mode: 'move', at: undefined });
            void op({ m: 'rooms', put: newRooms(m, size) });
          }}
        >
          Make {w * h} rooms
        </button>
      </>
    );
  }
  const at = kit.at !== undefined && kit.at < r.doors.length ? kit.at : undefined;
  const { w } = roomGrid(m, r.size);
  const still = at !== undefined && !!r.still?.includes(at);
  const put = (p: Partial<Pick<Rooms, 'doors' | 'still'>>) =>
    void op({ m: 'rooms', put: { size: r.size, doors: r.doors, still: r.still, ...p } });
  const push = (way: 'up' | 'down' | 'left' | 'right') => {
    const line: Line = way === 'left' || way === 'right' ? 'row' : 'col';
    const n = line === 'row' ? Math.floor(at! / w) : at! % w;
    const ok = canSlide(m, r, line, n);
    return (
      <button
        class={`iconbtn push ${way}`}
        aria-label={`Slide the ${line === 'row' ? 'row' : 'column'} ${way}`}
        data-tip={ok ? `Slide the whole ${line === 'row' ? 'row' : 'column'} ${way}` : 'A room here never moves'}
        disabled={!ok}
        onClick={() => slide(line, n, way === 'right' || way === 'down' ? 1 : -1)}
      >
        <Icon n="up" />
      </button>
    );
  };
  return (
    <>
      <Segmented
        label="On the map"
        value={kit.mode}
        onSet={(mode) => set({ mode })}
        options={[
          { id: 'move', name: 'Move rooms', tip: 'Drag a room to slide its row or column' },
          { id: 'ways', name: 'Doorways', tip: 'Open or close the way between two rooms' },
        ]}
      />
      <p>
        {kit.mode === 'move'
          ? 'Drag a room on the map. Its whole row or column slides along, and the room pushed out comes back in at the other end.'
          : 'Click a circle on the map to open or close the way between two rooms.'}
      </p>
      <Field label="Room" hint={at === undefined ? 'Or click one on the map' : undefined}>
        <select
          value={at ?? ''}
          onChange={(x) => set({ at: x.currentTarget.value === '' ? undefined : Number(x.currentTarget.value) })}
        >
          <option value="">None chosen</option>
          {r.doors
            .map((_, i) => ({ i, n: roomNumber(r, i) }))
            .sort((a, b) => a.n - b.n)
            .map(({ i, n }) => {
              // a color it was given on the map helps to tell the rooms apart
              const mid = (Math.floor(i / w) * r.size + (r.size >> 1)) * m.cols + (i % w) * r.size + (r.size >> 1);
              const area = m.areas?.find((z) => z.at.includes(mid));
              return (
                <option key={i} value={i}>
                  Room {n}
                  {area ? `: ${area.name}` : ''}
                </option>
              );
            })}
        </select>
      </Field>
      {at !== undefined && kit.mode === 'move' && (
        <section class="stack tight" aria-label={`Room ${roomNumber(r, at)}`}>
          <div class="roompad">
            {push('up')}
            {push('left')}
            <button
              disabled={still}
              data-tip="A quarter turn to the right"
              onClick={() => void op({ m: 'turn-room', room: at })}
            >
              Turn
            </button>
            {push('right')}
            {push('down')}
          </div>
          <label class="check">
            <input
              type="checkbox"
              checked={still}
              onChange={() =>
                put({
                  still: still ? r.still!.filter((x) => x !== at) : [...(r.still ?? []), at].sort((a, b) => a - b),
                })
              }
            />
            This room never moves
          </label>
        </section>
      )}
      {kit.mode === 'ways' &&
        (at !== undefined ? (
          <div class="row" role="group" aria-label={`Doorways of room ${roomNumber(r, at)}`}>
            {SIDES.map((s) => {
              const edge = nextRoom(m, r, at, s) === undefined;
              return (
                <button
                  key={s}
                  aria-pressed={isWay(m, r, at, s)}
                  data-tip={
                    edge
                      ? 'This is the edge of the map, so the doorway only shows once the room has moved'
                      : 'Open or close the way there'
                  }
                  onClick={() => put({ doors: setWay(m, r, at, s, !isWay(m, r, at, s)) })}
                >
                  {NAMES[s]}
                </button>
              );
            })}
          </div>
        ) : (
          <div class="row">
            <button onClick={() => put({ doors: r.doors.map(() => 'nesw') })}>Open all</button>
            <button onClick={() => put({ doors: r.doors.map(() => '') })}>Close all</button>
          </div>
        ))}
      {m.image && <p class="soft">The map’s picture doesn’t move with the rooms.</p>}
      <div class="row roomsoff">
        {hasMoved(r) && (
          <button
            data-tip="Slides and turns every room back to where it began, with whoever is in it now"
            onClick={() => {
              set({ at: undefined });
              void op({ m: 'rooms-home' });
            }}
          >
            Put the rooms back
          </button>
        )}
        <button onClick={() => setAsk(true)}>Remove the rooms…</button>
      </div>
      {ask && (
        <Remove
          moved={hasMoved(r)}
          onClose={() => setAsk(false)}
          onYes={(o) => {
            set({ at: undefined });
            void op({ m: 'rooms-off', ...o });
          }}
        />
      )}
    </>
  );
}

function Remove({
  moved,
  onClose,
  onYes,
}: {
  moved: boolean;
  onClose: () => void;
  onYes: (o: { keep: boolean; home: boolean }) => void;
}) {
  const [clear, setClear] = useState(true);
  const [home, setHome] = useState(true);
  return (
    <Confirm
      title="Remove the rooms?"
      yes="Remove the rooms"
      onClose={onClose}
      onYes={() => onYes({ keep: !clear, home: moved && home })}
    >
      <p>The map stops being cut into rooms. Everyone and everything on it stays, and you can undo this.</p>
      <label class="check set_">
        <input type="checkbox" checked={clear} onChange={() => setClear(!clear)} />
        <span>
          <b>Take the rooms’ walls away</b>
          <small class="block">Walls that stood there before come back. Untick to keep them as ordinary walls.</small>
        </span>
      </label>
      {moved && (
        <label class="check set_">
          <input type="checkbox" checked={home} onChange={() => setHome(!home)} />
          <span>
            <b>Move the rooms back first</b>
            <small class="block">So terrain, walls and people inside them end up where they began.</small>
          </span>
        </label>
      )}
    </Confirm>
  );
}
