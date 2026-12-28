/** The "Areas" tools beside the DM's map: named areas and smoke, a floor that falls away, and things to pick up. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { nameOf, type Encounter, type Op, type Person } from '../../../shared/fight/index.ts';
import {
  DIRS,
  feetBetween,
  TILES,
  whereIs,
  type Area,
  type BattleMap,
  type MapOp,
  type Thing,
  type Tile,
} from '../../../shared/map/index.ts';
import { MovingRooms, type RoomKit, type SlideRooms } from './rooms.tsx';
import { Field, Icon, NumberInput, Segmented, useApp } from '../../ui.tsx';
import { uid } from '../../../shared/util.ts';

type Mold = Omit<Thing, 'id' | 'x' | 'y' | 'by'>;
/** What the tools are set to. */
export interface Kit {
  part: 'areas' | 'floor' | 'rooms' | 'things';
  area: string;
  how: 'add' | 'cut' | 'move';
  /** the next shape drawn becomes a new area */ fresh?: 'area' | 'smoke';
  tile: Tile;
  thing: string;
  mold: Mold;
  rooms: RoomKit;
}
export const KIT: Kit = {
  part: 'areas',
  area: '',
  how: 'move',
  tile: '!',
  thing: '',
  mold: { name: 'Trophy', color: '#c22a3a', lamp: [0, 10], worth: 1 },
  rooms: { mode: 'move' },
};
const COLORS = [
  ['#c0392b', 'Red'],
  ['#d98324', 'Orange'],
  ['#c9a91c', 'Yellow'],
  ['#3c8d4f', 'Green'],
  ['#2f7fb5', 'Blue'],
  ['#7d56b3', 'Purple'],
  ['#7d8a90', 'Gray'],
] as const;
const GLOWS: [string, string, [number, number] | undefined][] = [
  ['', 'None', undefined],
  ['0,10', 'Faint glow (dim to 10 ft)', [0, 10]],
  ['10,20', 'Glow (10 ft, dim to 20)', [10, 20]],
  ['20,40', 'Torch (20 ft, dim to 40)', [20, 40]],
];
export const AREA_TIP = 'Areas that move, smoke, a falling floor, sliding rooms, and things to pick up';
export const colorOf = (n: number) => COLORS[n % COLORS.length][0];

function Colors({ v, onSet }: { v: string; onSet: (c: string) => void }) {
  return (
    <div>
      <b>Color</b>
      <div class="swatches" role="group" aria-label="Color">
        {COLORS.map(([c, n]) => (
          <button
            key={c}
            aria-label={n}
            data-tip={n}
            aria-pressed={v === c}
            style={{ background: c }}
            onClick={() => onSet(c)}
          />
        ))}
      </div>
    </div>
  );
}
function Name({ v, onSet, label = 'Name' }: { v: string; onSet: (n: string) => void; label?: string }) {
  const [t, setT] = useState(v);
  const save = () => {
    const n = t.trim().slice(0, 60);
    if (n && n !== v) onSet(n);
    else setT(v);
  };
  return (
    <Field label={label}>
      <input
        maxLength={60}
        value={t}
        onInput={(e) => setT(e.currentTarget.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </Field>
  );
}
const Tick = ({
  on,
  set,
  children,
  hint,
}: {
  on?: boolean;
  set: (v: boolean) => void;
  children: ComponentChildren;
  hint: string;
}) => (
  <label class="check set_">
    <input type="checkbox" checked={!!on} onChange={() => set(!on)} />
    <span>
      <b>{children}</b>
      <small class="block">{hint}</small>
    </span>
  </label>
);

export function AreaPanel({
  e,
  m,
  people,
  op,
  act,
  kit,
  set,
  sizes,
  onSize,
  slide,
}: {
  e: Encounter;
  m: BattleMap;
  people: Record<string, Person>;
  op: (o: MapOp) => Promise<boolean>;
  act: (o: Op) => Promise<boolean>;
  kit: Kit;
  set: (k: Partial<Kit>) => void;
  sizes: ComponentChildren;
  onSize: (s: string) => void;
  slide: SlideRooms;
}) {
  return (
    <>
      <Segmented
        label="What"
        value={kit.part}
        onSet={(part) => set({ part, fresh: undefined })}
        options={[
          { id: 'areas', name: 'Areas', tip: 'Named, colored parts of the map, and smoke' },
          { id: 'floor', name: 'Falling floor', tip: 'Tiles that give warning, then fall' },
          { id: 'rooms', name: 'Rooms', tip: 'Rooms that slide and turn, with everyone in them' },
          { id: 'things', name: 'Objects', tip: 'Trophies, keys and anything else to pick up' },
        ]}
      />
      {kit.part === 'areas' ? (
        <Areas {...{ e, m, op, act, kit, set, sizes, onSize }} />
      ) : kit.part === 'floor' ? (
        <Falling {...{ e, m, op, kit, set, sizes }} />
      ) : kit.part === 'rooms' ? (
        <MovingRooms {...{ m, op, slide }} kit={kit.rooms} set={(k) => set({ rooms: { ...kit.rooms, ...k } })} />
      ) : (
        <Things {...{ e, m, people, op, kit, set }} />
      )}
    </>
  );
}

function Areas({
  e,
  m,
  op,
  act,
  kit,
  set,
  sizes,
  onSize,
}: {
  e: Encounter;
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  act: (o: Op) => Promise<boolean>;
  kit: Kit;
  set: (k: Partial<Kit>) => void;
  sizes: ComponentChildren;
  onSize: (s: string) => void;
}) {
  const { say } = useApp();
  const [feet, setFeet] = useState('5');
  const list = m.areas ?? [];
  const a = list.find((x) => x.id === kit.area);
  const put = (p: Partial<Area>) => a && void op({ m: 'area', put: { ...a, ...p } });
  const n = Number(feet) / 5;
  const go = (dx: number, dy: number) => a && op({ m: 'area-move', id: a.id, dx: dx * n, dy: dy * n });
  const each = e.tallies?.filter((t) => t.each) ?? [];
  const counts = async (id: string) => {
    if (!a) return;
    if (!id) {
      put({ gives: undefined });
      return;
    }
    let to = id;
    if (id === 'new') {
      to = uid();
      if (
        !(await act({
          do: 'tally',
          put: { id: to, name: `${a.name} points`.slice(0, 60), each: true, from: 0, show: 'all' },
        }))
      )
        return;
    }
    put({ gives: { alone: 2, shared: 1, ...a.gives, counter: to } });
  };
  return (
    <>
      <div class="row">
        <button
          aria-pressed={kit.fresh === 'area'}
          data-tip="Then draw it on the map"
          onClick={() => {
            onSize('box');
            set({ fresh: kit.fresh === 'area' ? undefined : 'area', area: '' });
          }}
        >
          <Icon n="plus" />
          New area
        </button>
        <button
          aria-pressed={kit.fresh === 'smoke'}
          data-tip="Nobody sees into it, out of it or through it, except from right beside. Anyone can walk through."
          onClick={() => {
            onSize('box');
            set({ fresh: kit.fresh === 'smoke' ? undefined : 'smoke', area: '' });
          }}
        >
          <Icon n="plus" />
          Smoke
        </button>
      </div>
      {kit.fresh && (
        <>
          <p>
            <b>Drag on the map to draw it.</b>
          </p>
          {sizes}
        </>
      )}
      {!list.length && !kit.fresh && (
        <p class="soft">
          An area has a name and a color, and can be moved or turned during play. Players see it where they know the
          map.
        </p>
      )}
      {list.length > 0 && (
        <ul class="painted">
          {list.map((x) => (
            <li key={x.id}>
              <button
                class={x.id === kit.area ? 'on' : ''}
                aria-pressed={x.id === kit.area}
                onClick={() => set({ area: x.id === kit.area ? '' : x.id, how: 'move', fresh: undefined })}
              >
                <i class="swatch" style={{ background: x.color }} />
                <b>{x.name}</b>
                <small>
                  {' '}
                  {[x.smoke && 'smoke', x.hidden && 'only you see it', !x.at.length && 'empty']
                    .filter(Boolean)
                    .join(', ')}
                </small>
              </button>
              <button
                class="iconbtn"
                aria-label={`Delete ${x.name}`}
                data-tip="Delete. You can undo it."
                onClick={() => void op({ m: 'area-off', id: x.id })}
              >
                <Icon n="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {a && (
        <section class="stack tight" key={a.id} aria-label={a.name}>
          <Segmented
            label="Dragging on the map"
            value={kit.how}
            onSet={(how) => set({ how })}
            options={[
              { id: 'move', name: 'Move it', tip: 'Drag it anywhere on the map' },
              { id: 'add', name: 'Add squares' },
              { id: 'cut', name: 'Take away' },
            ]}
          />
          {kit.how !== 'move' && sizes}
          <div class="row areamove">
            <div class="nudge_" role="group" aria-label={`Move ${a.name}`}>
              {[0, 1, 2, 3, null, 4, 5, 6, 7].map((i) =>
                i === null ? (
                  <span key="x" />
                ) : (
                  <button
                    key={i}
                    aria-label={`Move it ${feet} feet ${DIRS[i][2]}`}
                    onClick={() => void go(DIRS[i][0], DIRS[i][1])}
                  >
                    <Icon n="up" />
                  </button>
                ),
              )}
            </div>
            <div class="stack tight grow">
              <Field label="Each press">
                <select value={feet} onChange={(x) => setFeet(x.currentTarget.value)}>
                  {[5, 10, 15, 20, 30].map((f) => (
                    <option key={f} value={f}>
                      {f} feet
                    </option>
                  ))}
                </select>
              </Field>
              <button
                data-tip={`Rolls a d8 for the direction and moves it ${feet} feet, as far as the map goes`}
                onClick={async () => {
                  const [dx, dy, t] = DIRS[Math.floor(Math.random() * 8)];
                  if (await go(dx, dy)) say(`${a.name} moves ${feet} feet ${t}.`);
                }}
              >
                <Icon n="d20" />
                Random way
              </button>
            </div>
          </div>
          <div class="row">
            <button
              data-tip="A quarter turn on the spot"
              onClick={() => void op({ m: 'area-turn', id: a.id, about: 'self' })}
            >
              Turn it
            </button>
            <button
              data-tip="A quarter turn around the middle of the map: a corner of the map becomes the next corner"
              onClick={() => void op({ m: 'area-turn', id: a.id, about: 'map' })}
            >
              Turn around the map
            </button>
          </div>
          <Name v={a.name} onSet={(name) => put({ name })} />
          <Colors v={a.color} onSet={(color) => put({ color })} />
          <Field
            label="Standing here"
            hint={a.gives ? 'Added by itself, once a round. A rival here too means the second number.' : undefined}
          >
            <select
              value={a.gives && each.some((t) => t.id === a.gives!.counter) ? a.gives.counter : ''}
              onChange={(x) => void counts(x.currentTarget.value)}
            >
              <option value="">Counts for nothing</option>
              {each.map((t) => (
                <option key={t.id} value={t.id}>
                  Adds to {t.name}
                </option>
              ))}
              <option value="new">Adds to a new counter</option>
            </select>
          </Field>
          {a.gives && (
            <>
              <Field
                label="Counted"
                tip="As a turn starts, only those who held the place for a whole round score, so pushing them out matters"
              >
                <select
                  value={a.gives.start ? 'start' : 'end'}
                  onChange={(x) =>
                    put({ gives: { ...a.gives!, start: x.currentTarget.value === 'start' || undefined } })
                  }
                >
                  <option value="end">When a turn ends here</option>
                  <option value="start">When a turn starts here</option>
                </select>
              </Field>
              <div class="row">
                <Field label="Alone">
                  <NumberInput
                    value={a.gives.alone}
                    min={-99}
                    max={99}
                    onSet={(alone) => put({ gives: { ...a.gives!, alone } })}
                  />
                </Field>
                <Field label="With a rival">
                  <NumberInput
                    value={a.gives.shared}
                    min={-99}
                    max={99}
                    onSet={(shared) => put({ gives: { ...a.gives!, shared } })}
                  />
                </Field>
              </div>
            </>
          )}
          <Tick on={a.smoke} set={(v) => put({ smoke: v || undefined })} hint="Blocks sight, but nobody’s way">
            Smoke
          </Tick>
          <Tick
            on={a.hidden}
            set={(v) => put({ hidden: v || undefined })}
            hint="Players can’t see its name or color. Smoke still blocks their sight."
          >
            Only you see it
          </Tick>
        </section>
      )}
    </>
  );
}

function Falling({
  e,
  m,
  op,
  kit,
  set,
  sizes,
}: {
  e: Encounter;
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  kit: Kit;
  set: (k: Partial<Kit>) => void;
  sizes: ComponentChildren;
}) {
  const f = m.floor;
  const [size, setSize] = useState('2');
  if (!f)
    return (
      <>
        <p>
          The floor is made of tiles. Each gives warning, then falls. Nobody can walk onto a gap, but anyone with a{' '}
          <b>height</b> can fly over it.
        </p>
        <Segmented
          label="Size of a tile"
          value={size}
          onSet={setSize}
          options={[
            { id: '1', name: '5 ft' },
            { id: '2', name: '10 ft' },
            { id: '3', name: '15 ft' },
          ]}
        />
        <button
          class="primary"
          onClick={() => void op({ m: 'floor', put: { size: Number(size), auto: true, random: 1, ring: 2 } })}
        >
          Add a falling floor
        </button>
      </>
    );
  const count = (c: string) => f.state.split(c).length - 1;
  return (
    <>
      <p>
        <b>{count('.')}</b> standing, <b>{count('!')}</b> about to fall, <b>{count('o')}</b> gone.
      </p>
      <div>
        <b>Click tiles to make them</b>
        <Segmented
          label="Click tiles to make them"
          value={kit.tile}
          onSet={(tile) => set({ tile })}
          options={(['!', 'o', '.', '#'] as Tile[]).map((id) => ({
            id,
            name: TILES[id],
            tip: {
              '!': 'Red and striped: falls next',
              o: 'Gone. Walkers can’t enter it.',
              '.': 'Whole again',
              '#': 'Never chosen by itself. You can still make it fall.',
            }[id],
          }))}
        />
      </div>
      {sizes}
      <Tick
        on={f.auto}
        set={(auto) => void op({ m: 'floor', put: { auto } })}
        hint="Warned tiles fall and the next ones give warning. Round 1 only gives warning."
      >
        Goes on when a round begins
      </Tick>
      <div class="row">
        <Field label="Random tiles a round">
          <NumberInput value={f.random} min={0} max={50} onSet={(random) => void op({ m: 'floor', put: { random } })} />
        </Field>
        <Field label="Outer ring">
          <select
            value={f.ring}
            onChange={(x) => void op({ m: 'floor', put: { ring: Number(x.currentTarget.value) } })}
          >
            <option value={0}>Never</option>
            <option value={1}>Every round</option>
            <option value={2}>Every 2nd round</option>
            <option value={3}>Every 3rd round</option>
          </select>
        </Field>
      </div>
      <div class="row">
        <button
          data-tip={`What is about to fall falls, and the next tiles give warning. ${f.auto && e.running ? 'This is on top of what happens each round.' : ''}`}
          onClick={() => void op({ m: 'fall' })}
        >
          Do one step now
        </button>
        <button
          data-tip="Everything stands again, apart from tiles that never fall"
          onClick={() =>
            void op({
              m: 'tiles',
              at: Array.from({ length: m.cols * m.rows }, (_, i) => i).filter(
                (i) =>
                  f.state[
                    Math.floor(Math.floor(i / m.cols) / f.size) * Math.ceil(m.cols / f.size) +
                      Math.floor((i % m.cols) / f.size)
                  ] !== '#',
              ),
              to: '.',
            })
          }
        >
          All whole again
        </button>
        <button
          data-tip="The map is ordinary ground again. You can undo it."
          onClick={() => void op({ m: 'floor', put: null })}
        >
          Remove
        </button>
      </div>
      <p class="soft">
        Whoever has no floor left under them is listed at the top of the page. You decide what happens to them.
      </p>
    </>
  );
}

function Things({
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
  kit: Kit;
  set: (k: Partial<Kit>) => void;
}) {
  const list = m.things ?? [];
  const t = list.find((x) => x.id === kit.thing);
  const v: Mold = t ?? kit.mold;
  const put = (p: Partial<Mold>) => {
    if (t) void op({ m: 'thing', put: { ...t, ...p } });
    else set({ mold: { ...kit.mold, ...p } });
  };
  const on = e.combatants.filter((c) => m.tokens[c.id]);
  const at = t && whereIs(m, t);
  // whoever is nearest comes first: that is usually who gets it
  const near = at
    ? [...on].sort((a, b) => {
        const d = (c: typeof a) => {
          const k = m.tokens[c.id];
          return feetBetween({ x: k.x, y: k.y, size: 1 }, { ...at, size: 1 });
        };
        return d(a) - d(b);
      })
    : on;
  const who = (id: string) => {
    const c = e.combatants.find((x) => x.id === id);
    return c ? nameOf(c, people) : 'nobody';
  };
  return (
    <>
      <p>
        <b>{t ? `Click the map to move ${t.name}.` : 'Click the map to put one down, as often as you like.'}</b>
      </p>
      <section class="stack tight" key={kit.thing} aria-label={t ? t.name : 'New object'}>
        {t && (
          <div class="row between">
            <b>{t.by ? `With ${who(t.by)}` : 'On the map'}</b>
            <button
              onClick={() =>
                set({
                  thing: '',
                  mold: {
                    name: t.name,
                    color: t.color,
                    lamp: t.lamp,
                    worth: t.worth,
                    hidden: t.hidden,
                    fixed: t.fixed,
                    grab: t.grab,
                    heals: t.heals,
                  },
                })
              }
            >
              <Icon n="plus" />
              Another like this
            </button>
          </div>
        )}
        <Name v={v.name} onSet={(name) => put({ name })} />
        <Colors v={v.color} onSet={(color) => put({ color })} />
        <div class="row two_">
          <Field label="Light" tip="Whoever carries it is lit up too, so it gives them away in the dark">
            <select
              value={v.lamp?.join() ?? ''}
              onChange={(x) => put({ lamp: GLOWS.find((g) => g[0] === x.currentTarget.value)?.[2] })}
            >
              {GLOWS.map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Worth"
            tip="Added up for whoever carries it, and shown to everyone who sees them. 0 shows nothing."
          >
            <NumberInput value={v.worth ?? 0} max={999} onSet={(worth) => put({ worth: worth || undefined })} />
          </Field>
        </div>
        <Field
          label="Heals"
          tip="Hit points for whoever uses it, as a number or dice: 20, or 2d4 + 2. It is used up. Empty for nothing."
        >
          <input
            maxLength={40}
            placeholder="2d4 + 2"
            defaultValue={v.heals ?? ''}
            onBlur={(x) => {
              const heals = x.currentTarget.value.trim() || undefined;
              if (heals !== v.heals) put({ heals });
            }}
          />
        </Field>
        {t && (
          <Field label="Give it to">
            <select value={t.by ?? ''} onChange={(x) => void op({ m: 'give', thing: t.id, to: x.currentTarget.value })}>
              <option value="">Nobody: it lies on the map</option>
              {near.map((c) => (
                <option key={c.id} value={c.id}>
                  {nameOf(c, people)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Tick on={v.hidden} set={(h) => put({ hidden: h || undefined })} hint="No light either, until you show it">
          Only you see it
        </Tick>
        <Tick on={v.fixed} set={(h) => put({ fixed: h || undefined })} hint="Players see it, but only you can move it">
          Can’t be picked up
        </Tick>
        <Tick
          on={v.grab}
          set={(g) => put({ grab: g || undefined })}
          hint="From beside them, once a turn, as an action: Athletics or Sleight of Hand against their Athletics or Acrobatics"
        >
          Rivals can snatch it from whoever has it
        </Tick>
      </section>
      {list.length > 0 && (
        <ul class="painted">
          {list.map((x) => (
            <li key={x.id}>
              <button
                class={x.id === kit.thing ? 'on' : ''}
                aria-pressed={x.id === kit.thing}
                onClick={() => set({ thing: x.id === kit.thing ? '' : x.id })}
              >
                <i class="swatch gem" style={{ background: x.color }} />
                <b>{x.name}</b>
                <small>
                  {' '}
                  {[x.by && `with ${who(x.by)}`, x.hidden && 'only you see it', x.worth && `worth ${x.worth}`]
                    .filter(Boolean)
                    .join(', ')}
                </small>
              </button>
              <button
                class="iconbtn"
                aria-label={`Delete ${x.name}`}
                data-tip="Delete. You can undo it."
                onClick={() => void op({ m: 'thing-off', id: x.id })}
              >
                <Icon n="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p class="soft">
        Players pick things up beside them and put them down with buttons on their map, for free. Whoever is knocked out
        or removed drops everything where they stood.
      </p>
    </>
  );
}
