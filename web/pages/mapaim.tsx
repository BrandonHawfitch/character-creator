/** On the player's map: other ways to move, showing how far a spell reaches, and reading what lies on a square. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { playActions } from '../../shared/actions.ts';
import { readySpells } from '../../shared/ready.ts';
import {
  type Aim,
  aimOfAttack,
  aimOfSpell,
  aimOfText,
  GROUND,
  type MapOp,
  type MapView,
  type Mine,
  SHAPES,
  type Shape,
} from '../../shared/map/index.ts';
import { useCharacter } from '../character.ts';
import { Fold } from '../fold.tsx';
import { useTable } from '../live.ts';
import { Dialog, Field, Icon, Note, NumberInput, useApp, useChar } from '../ui.tsx';

/** What the next tap on the map is for. */
export type Aiming =
  { do: 'leap'; far?: boolean } | { do: 'blink'; feet: number } | { do: 'show'; aim: Aim; to?: [number, number] };

let shown: { who: string; aim: Aim } | undefined;
/** What someone asked to see before they opened the map. */
export const takeShown = () => {
  const x = shown;
  shown = undefined;
  return x;
};

/** In a spell's or an attack's own dialog: where it reaches. */
export function OnMap({ aim }: { aim?: Aim }) {
  const { c } = useChar();
  const { me } = useApp();
  const t = useTable(me.role !== 'dm');
  if (!aim || (aim.range === undefined && !aim.shape) || !t.v?.map || c.ownerId !== me.id) return null;
  if (!t.v.combatants.some((x) => x.character === c.id)) return null;
  return (
    <a
      class="btn"
      href="#/map"
      data-tip="Opens the map with its range drawn, and what it would cover"
      onClick={() => {
        shown = { who: c.id, aim };
      }}
    >
      <Icon n="target" />
      Show on the map
    </a>
  );
}

const Way = ({ title, text, children }: { title: string; text: string; children: ComponentChildren }) => (
  <section class="stack tight way">
    <h3>{title}</h3>
    <p>{text}</p>
    <div class="row">{children}</div>
  </section>
);

/** Flying, jumping, teleporting and passing through things. */
export function Ways({
  me,
  v,
  height,
  ghost,
  setGhost,
  aim,
  send,
  note,
  onClose,
}: {
  me: Mine;
  v: MapView;
  height: number;
  ghost: boolean;
  setGhost: (on: boolean) => void;
  aim: (a: Aiming) => void;
  send: (m: MapOp) => Promise<void>;
  note: string;
  onClose: () => void;
}) {
  const [feet, setFeet] = useState(Number(localStorage.getItem('blinkFeet')) || 30);
  const { run, stand, high } = me.jump;
  const far = v.exploring || me.moved >= 10 ? run : stand;
  const go = (a: Aiming) => {
    onClose();
    aim(a);
  };
  const grounded = v.ceiling === 0;
  return (
    <Dialog title="Other ways to move" onClose={onClose}>
      <div class="stack">
        {note && <Note>{note}</Note>}
        <Way
          title="Jump"
          text={`Over a gap, rough ground or an ally, in a straight line. ${me.name} can jump ${far} feet now${far < run ? `, or ${run} after moving 10 feet first` : ''}, and ${high} feet up. It uses that much movement.`}
        >
          <button onClick={() => go({ do: 'leap' })}>Choose where to land</button>
          {!v.strict && (
            <button
              data-tip="For the Jump spell and anything else that triples how far you jump"
              onClick={() => go({ do: 'leap', far: true })}
            >
              With a magic boost ({far * 3} ft)
            </button>
          )}
        </Way>
        <Way
          title="Fly"
          text={
            grounded
              ? 'Nobody can fly on this map.'
              : height
                ? `You’re ${height} feet up. Every 5 feet up or down uses 5 feet of movement. In the air, the ground doesn’t slow you and you pass over whoever is below.`
                : me.fly
                  ? `You can fly ${me.fly} feet a turn.`
                  : v.strict
                    ? 'You have no flying speed. If a spell lets you fly, ask the DM to lift you.'
                    : 'You have no flying speed of your own. Use this if a spell or an item lets you fly.'
          }
        >
          <button
            disabled={grounded || (v.strict && !me.fly && !height)}
            onClick={() => void send({ m: 'rise', id: me.id, by: height ? 5 : 10 })}
          >
            <Icon n="up" />
            {height ? 'Up 5 ft' : 'Take off, 10 ft up'}
          </button>
          {height > 0 && (
            <>
              <button onClick={() => void send({ m: 'rise', id: me.id, by: -Math.min(5, height) })}>Down 5 ft</button>
              {height > 5 && (
                <button onClick={() => void send({ m: 'rise', id: me.id, by: -height })}>Land ({height} ft)</button>
              )}
            </>
          )}
        </Way>
        {v.strict ? (
          <p class="soft">On this map, the DM moves anyone who teleports or passes through things.</p>
        ) : (
          <>
            <Way
              title="Teleport"
              text="For Misty Step and the like. You go straight to a square you can see, past walls and enemies, and it uses no movement. Spend the spell or feature on your sheet."
            >
              <label class="row">
                Up to
                <NumberInput value={feet} min={5} max={5000} onSet={setFeet} />
                feet
              </label>
              <button
                onClick={() => {
                  localStorage.setItem('blinkFeet', String(feet));
                  go({ do: 'blink', feet: Math.max(5, Math.round(feet / 5) * 5) });
                }}
              >
                Choose where to go
              </button>
            </Way>
            <Way
              title="Pass through things"
              text={
                ghost
                  ? 'On: walls, closed doors and enemies don’t stop you. It turns off when your turn ends.'
                  : 'For being ethereal, a halfling’s nimbleness, or anything else that lets you through walls or enemies.'
              }
            >
              <button aria-pressed={ghost} onClick={() => setGhost(!ghost)}>
                {ghost ? 'Stop passing through' : 'Pass through things this turn'}
              </button>
            </Way>
          </>
        )}
      </div>
    </Dialog>
  );
}

export const reachWords = (a: Aim) =>
  [
    a.range === 0
      ? 'starts at you'
      : a.range === 5
        ? 'reach 5 ft'
        : a.range !== undefined && `range ${a.range} ft${a.long ? `, or ${a.long} with disadvantage` : ''}`,
    a.shape && shapeWords(a.shape),
  ]
    .filter(Boolean)
    .join(', ');
const shapeWords = (s: Shape) =>
  s.kind === 'ball'
    ? `${s.feet}-ft radius`
    : s.kind === 'around'
      ? `${s.feet} ft around you`
      : s.kind === 'cube'
        ? `${s.feet} ft square`
        : `${s.feet}-ft ${s.kind}${s.kind === 'line' && s.wide ? `, ${s.wide} ft wide` : ''}`;

/** Which spell, attack or feature to draw. */
export function RangePick({
  character,
  pick,
  onClose,
}: {
  character?: string;
  pick: (a: Aim) => void;
  onClose: () => void;
}) {
  const { c, sheet, content, error } = useCharacter(character);
  const [q, setQ] = useState('');
  const [own, setOwn] = useState<Shape>({ kind: 'ball', feet: 20 });
  const [range, setRange] = useState(60);
  const match = (n: string) => n.toLowerCase().includes(q.trim().toLowerCase());
  const row = (a: Aim, key: string) => (
    <li key={key}>
      <button onClick={() => pick(a)}>
        <span class="grow">
          <b>{a.name}</b>
          <small class="block">{reachWords(a)}</small>
        </span>
      </button>
    </li>
  );
  const attacks = sheet?.attacks.flatMap((a) => aimOfAttack(a) ?? []).filter((a) => match(a.name)) ?? [];
  const spells =
    c && sheet && content
      ? readySpells(c, sheet, content)
          .map((x) => x.spell)
          .filter((x, i, l) => l.indexOf(x) === i && match(x.name))
          .sort((x, y) => x.level - y.level || x.name.localeCompare(y.name))
      : [];
  const acts =
    c && sheet && content
      ? playActions(c, sheet)
          .filter((a) => !a.spell && match(a.name))
          .flatMap((a) => {
            const x = aimOfText(a.name, a.full);
            return x ? [{ x, k: a.key }] : [];
          })
      : [];
  return (
    <Dialog title="Show a range" onClose={onClose}>
      <div class="stack">
        {error && <Note bad>{error}</Note>}
        {character && !sheet && !error && <p>Loading…</p>}
        {sheet && (
          <>
            {spells.length + attacks.length > 8 || q ? (
              <input
                type="search"
                placeholder="Search"
                aria-label="Search"
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
              />
            ) : null}
            {attacks.length > 0 && (
              <>
                <h3>Attacks</h3>
                <ul class="inview">{attacks.map((a, i) => row(a, `a${i}`))}</ul>
              </>
            )}
            {spells.length > 0 && (
              <>
                <h3>Spells</h3>
                <ul class="inview">
                  {spells.flatMap((s) => {
                    const a = aimOfSpell(s);
                    return a.shape || a.range ? [row(a, s.id)] : [];
                  })}
                </ul>
              </>
            )}
            {acts.length > 0 && (
              <>
                <h3>Features and items</h3>
                <ul class="inview">{acts.map(({ x, k }) => row(x, k))}</ul>
              </>
            )}
          </>
        )}
        <Fold id="ownrange" title="Any other size" open={!character}>
          <div class="row">
            <Field label="Shape">
              <select
                value={own.kind}
                onChange={(e) => {
                  const kind = e.currentTarget.value as Shape['kind'];
                  setOwn({
                    kind,
                    feet: own.feet,
                    ...(kind === 'line' ? { wide: 5 } : {}),
                    ...(kind === 'line' || kind === 'cone' ? { self: true } : {}),
                  });
                }}
              >
                {Object.entries(SHAPES).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={own.kind === 'ball' ? 'Radius in feet' : 'Size in feet'}>
              <NumberInput value={own.feet} min={5} max={400} onSet={(feet) => setOwn({ ...own, feet })} />
            </Field>
            {(own.kind === 'ball' || own.kind === 'cube') && (
              <Field label="Range in feet">
                <NumberInput value={range} min={5} max={1000} onSet={setRange} />
              </Field>
            )}
          </div>
          <button
            onClick={() =>
              pick({
                name: 'Effect',
                range: own.kind === 'ball' || own.kind === 'cube' ? range : 0,
                shape: own,
                lasts: true,
              })
            }
          >
            Show it
          </button>
        </Fold>
      </div>
    </Dialog>
  );
}

/** What lies on a square, for whoever taps it. */
export function hereAt(v: MapView, x: number, y: number) {
  const i = y * v.cols + x;
  if (!Number(v.squares[i] ?? 0)) return undefined;
  const g = v.ground[i] as keyof typeof GROUND;
  return {
    x,
    y,
    things: (v.things ?? []).filter((t) => !t.by && t.x === x && t.y === y),
    areas: (v.areas ?? []).filter((a) => a.at.includes(i)),
    lamp: v.lamps.some(([a, b]) => a === x && b === y),
    ground: {
      '.': '',
      ' ': '',
      g: '',
      d: 'Difficult terrain: every 5 feet costs 10.',
      w: 'Water: every 5 feet costs 10, unless you have a swimming speed.',
      x: 'A hazard. The DM tells you what it does.',
      '#': 'Solid. Nobody can stand here.',
    }[g as string] as string,
    floor: { '!': 'This floor is about to fall.', o: 'The floor is gone here.' }[v.floor?.[i] ?? ''] ?? '',
  };
}
export type Here = NonNullable<ReturnType<typeof hereAt>>;
export const worthReading = (h?: Here) =>
  !!h && (h.things.length > 0 || h.areas.length > 0 || h.lamp || !!h.ground || !!h.floor);

export function HereCard({
  h,
  away,
  remove,
  onClose,
}: {
  h: Here;
  away: string;
  remove?: (area: string, by: string) => void;
  onClose: () => void;
}) {
  const names = [...h.things.map((t) => t.name), ...h.areas.map((a) => a.name)];
  return (
    <div class="mapcard" role="group" aria-label="What is here">
      <div class="row between">
        <b>{names[0] ?? (h.lamp ? 'A light' : 'This square')}</b>
        <button class="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon n="close" />
        </button>
      </div>
      {away && <p class="soft">{away}</p>}
      {h.things.map((t, i) => (
        <div key={t.id}>
          {i > 0 && <b>{t.name}</b>}
          <p>
            {[
              t.text,
              t.worth && `Worth ${t.worth}.`,
              t.heals && `Heals ${t.heals} when used.`,
              t.grab && 'Can be snatched from whoever carries it.',
              t.full && !t.items && !t.supply && 'Stand beside it to look inside.',
              t.fixed ? 'It can’t be picked up.' : !t.full && 'Stand beside it to pick it up.',
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        </div>
      ))}
      {h.areas.map((a, i) => {
        const text = [
          a.text,
          a.gives,
          a.slow && 'Difficult terrain: every 5 feet costs 10.',
          a.smoke && 'Nobody sees into it, out of it or through it.',
        ].filter(Boolean);
        return (
          <div key={a.id}>
            {(h.things.length > 0 || i > 0) && <b>{a.name}</b>}
            <p>{text.join(' ') || 'A marked area. The DM knows what it does.'}</p>
            {a.mine && remove && <button onClick={() => remove(a.id, a.mine!)}>Take {a.name} off the map</button>}
          </div>
        );
      })}
      {h.lamp && names.length > 0 && <p>There is a light here.</p>}
      {h.ground && <p>{h.ground}</p>}
      {h.floor && <p>{h.floor}</p>}
    </div>
  );
}
