/** What a player’s device is sent of the map: only what they may see. */
import type { Combatant, Encounter, Health } from '../fight/index.ts';
import type { Loot } from '../supplies.ts';
import { type Area, floorAt, type Thing } from './layers.ts';
import {
  at,
  type BattleMap,
  besides,
  hasTag,
  inside,
  isAway,
  type Moves,
  movesNow,
  type People,
  shareOf,
  sizeOf,
  teamOf,
  type WallKind,
  whereIs,
} from './grid.ts';
import { allowance, campOf, fallen, feetLeft, flightOf, inHand, jumpOf, speedOf, walkerOf } from './moving.ts';
import type { Sight, Why } from './sight.ts';
import type { Edition } from '../types.ts';

// ---------------------------------------------------------------- what a player is sent

export interface SeenToken {
  id: string;
  x: number;
  y: number;
  size: number;
  name: string;
  foe: boolean;
  mine?: boolean;
  mate?: boolean;
  height?: number;
  /** only in a free-for-all: who blocks whose way */ camp?: string;
  active?: boolean;
  down?: boolean;
  health?: Health;
  hp?: string;
  ac?: number;
  tags: string[];
  color?: string;
  /** a fingerprint to ask for the picture by */ pic?: string;
  lamp?: boolean;
  /** hiding; the total is only for whoever is hiding and their allies */ hiding?: number | true;
  /** counters everyone may see, as words */ counts?: string[];
}

interface SeenArea {
  id: string;
  name: string;
  color: string;
  at: number[];
  smoke?: boolean;
  slow?: boolean;
  /** put here by one of this player's own */ mine?: string;
  text?: string;
  /** what being here is worth, in words */ gives?: string;
}

export interface SeenThing {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  by?: string;
  worth?: number;
  fixed?: boolean;
  grab?: boolean;
  heals?: string;
  text?: string;
  /** there is something in it, or to buy */ full?: boolean;
  /** only for someone beside it */ items?: Loot[];
  /** the shop or supply here, for someone beside it */ supply?: string;
}

export interface Mine {
  id: string;
  /** their sheet; a monster has none */ character?: string;
  name: string;
  speed: number;
  left: number;
  total: number;
  moved: number;
  dash: number;
  diag: number;
  prone: boolean;
  back: boolean;
  turn: boolean;
  /** their Stealth total while hiding */ hiding?: number;
  /** has rolled to hide this turn */ hid?: boolean;
  invisible?: boolean;
  /** invisible, but someone in sight noticed where they are */ noticed?: boolean;
  /** on another plane, or gone for the moment */ away?: boolean;
  /** glows, so being invisible doesn't help */ outlined?: boolean;
  /** while they hide or are invisible: what they can tell about those they see */ watched?: Watched[];
  /** has tried to snatch something this turn */ tried?: boolean;
  /** flying speed of their own */ fly?: number;
  swim?: boolean;
  /** how far they jump, with ten feet of run-up, from standing, and up */ jump: {
    run: number;
    stand: number;
    high: number;
  };
  /** why they can't move now */ why?: string;
}

/** Whether someone in view sees a player who hides. What the player can't know is "unsure", unless the table tells everything. */
export interface Watched {
  id: string;
  name: string;
  how: 'ally' | 'sees' | 'no' | 'unsure';
  why?: Why;
}

export interface MapView {
  cols: number;
  rows: number;
  edition: Edition;
  moves: Moves;
  /** no fight is on: feet and turns don't count */ exploring?: boolean;
  /** no teleporting or passing through things without the DM */ strict?: boolean;
  ceiling?: number;
  /** feet within which the invisible are heard at the end of their turn; 0 for never */ ears?: number;
  diagonals: BattleMap['diagonals'];
  /** the picture, sent square by square as squares are seen */
  image?: string;
  /** one digit per square: 0 unknown, 1 remembered, 2 dim, 3 clear */
  squares: string;
  /** a space where nothing is known */
  ground: string;
  /** "far" is a door out of sight, open or not */
  walls: [string, WallKind | 'far'][];
  lamps: [number, number][];
  tokens: SeenToken[];
  mine: Mine[];
  areas?: SeenArea[];
  /** one letter per square, a space where nothing is known */
  floor?: string;
  things?: SeenThing[];
  /** squares where something unseen was noticed. Never says who it is */ heard?: {
    x: number;
    y: number;
    size: number;
  }[];
}

/** Built from nothing, square by square: only what this sight takes in is in it. */
export function viewMap(
  e: Encounter & { map: BattleMap },
  people: People,
  sight: Sight,
  sees: (c: Combatant) => boolean,
  look: (c: Combatant) => Omit<SeenToken, 'x' | 'y' | 'size'> | undefined,
  mine: string[],
  /** for those who hide: how one of the others sees them */ eyes?: {
    look: (v: Combatant, c: Combatant) => { sees: boolean; why: Why };
    /** players are told all of it */ tell: boolean;
    ears: number;
  },
): MapView {
  const m = e.map;
  const moves = movesNow(e, m);
  const { level } = sight;
  // nobody is told who else has teamed up: others are all just rivals
  const camps = e.ffa ? new Set(e.combatants.filter((c) => mine.includes(c.id)).map((c) => campOf(e, c))) : undefined;
  const side_ = (c: Combatant) => {
    if (!camps) return {};
    const k = campOf(e, c)!;
    return camps.has(k) ? { camp: k, foe: false } : { camp: `c:${c.id}`, ...(camps.size ? { foe: true } : {}) };
  };
  const knows = (x: number, y: number, v: number) => inside(m, x, y) && level[at(m, x, y)] >= v;
  const walls: MapView['walls'] = [];
  for (const [k, kind] of Object.entries(m.walls)) {
    const next = besides(k);
    if (!next.some(([x, y]) => knows(x, y, 1))) continue;
    const now = next.some(([x, y]) => knows(x, y, 2));
    walls.push([
      k,
      // an open secret door is an open door to whoever sees it, and never gives away that it was one
      kind === 'secret' || (kind === 'ajar' && !now)
        ? 'wall'
        : kind === 'ajar'
          ? 'open'
          : kind === 'wall' || kind === 'window'
            ? kind
            : !now
              ? 'far'
              : kind === 'locked'
                ? 'door'
                : kind,
    ]);
  }
  const visible = new Set(
    e.combatants.filter((c) => m.tokens[c.id] && (mine.includes(c.id) || sees(c))).map((c) => c.id),
  );
  // only for counters everyone can see
  const worth = (a: Area) => {
    const t = a.gives && e.tallies?.find((x) => x.id === a.gives!.counter && x.show === 'all');
    if (!t) return {};
    const { alone, shared, start } = a.gives!;
    const when = start ? 'start' : 'end';
    return {
      gives: `${t.name}: ${alone} if you ${when} your turn here alone, ${shared || 'nothing'} with a rival here too.`,
    };
  };
  const areas = (m.areas ?? [])
    .filter((a) => !a.hidden)
    .flatMap((a): SeenArea[] => {
      const l = a.at.filter((i) => level[i]);
      return l.length
        ? [
            {
              id: a.id,
              name: a.name,
              color: a.color,
              at: l,
              ...(a.smoke ? { smoke: true } : {}),
              ...(a.slow ? { slow: true } : {}),
              ...(a.text ? { text: a.text } : {}),
              ...(a.by && mine.includes(a.by) ? { mine: a.by } : {}),
              ...worth(a),
            },
          ]
        : [];
    });
  // what is inside shows only from beside it
  const within = (t: Thing) =>
    mine.some((id) => {
      const k = m.tokens[id];
      const c = e.combatants.find((x) => x.id === id);
      return t.by ? t.by === id : !!k && !!c && inHand(m, { ...k, size: sizeOf(c, k) }, t);
    });
  const things = (m.things ?? []).flatMap((t): SeenThing[] =>
    t.hidden || !(t.by ? visible.has(t.by) : knows(t.x, t.y, 2))
      ? []
      : [
          {
            id: t.id,
            name: t.name,
            color: t.color,
            ...whereIs(m, t),
            ...(t.by ? { by: t.by } : {}),
            ...(t.worth ? { worth: t.worth } : {}),
            ...(t.fixed ? { fixed: true } : {}),
            ...(t.grab ? { grab: true } : {}),
            ...(t.heals ? { heals: t.heals } : {}),
            ...(t.text ? { text: t.text } : {}),
            ...(t.items?.length || t.supply ? { full: true } : {}),
            ...(within(t) ? { ...(t.items ? { items: t.items } : {}), ...(t.supply ? { supply: t.supply } : {}) } : {}),
          },
        ],
  );
  const watchers_ = (c: Combatant) =>
    e.combatants.flatMap((v): Watched[] => {
      const name = visible.has(v.id) && !mine.includes(v.id) && !v.out && look(v)?.name;
      if (!name || !eyes || fallen(v, v.character ? people[v.character] : undefined)) return [];
      const team = teamOf(m, c);
      if (team && teamOf(m, v) === team) return shareOf(m) === 'none' ? [] : [{ id: v.id, name, how: 'ally' }];
      const { sees: seen, why } = eyes.look(v, c);
      // plain view and a wall between are there for all to see; the rest is a matter of senses and dice
      const plain = why === 'open' || why === 'dim' || why === 'wall';
      return [{ id: v.id, name, ...(eyes.tell || plain ? { how: seen ? 'sees' : 'no', why } : { how: 'unsure' }) }];
    });
  const heard = (m.heard ?? []).flatMap(({ who, by, ...at }) =>
    by.some((id) => mine.includes(id)) && !visible.has(who) ? [at] : [],
  );
  return {
    ...(heard.length ? { heard } : {}),
    ...(areas.length ? { areas } : {}),
    ...(things.length ? { things } : {}),
    ...(m.floor
      ? { floor: Array.from(level, (v, i) => (v ? floorAt(m, i % m.cols, Math.floor(i / m.cols)) : ' ')).join('') }
      : {}),
    cols: m.cols,
    rows: m.rows,
    edition: e.edition,
    moves,
    ...(e.running ? {} : { exploring: true }),
    ...(m.strict ? { strict: true } : {}),
    ...(m.ceiling !== undefined ? { ceiling: m.ceiling } : {}),
    diagonals: m.diagonals,
    ...(eyes ? { ears: eyes.ears } : {}),
    ...(m.image ? { image: m.image.id } : {}),
    squares: level.reduce((t, v) => t + v, ''),
    ground: [...m.ground].map((g, i) => (level[i] ? g : ' ')).join(''),
    walls,
    lamps: m.lamps.filter((l) => knows(l.x, l.y, 2)).map((l) => [l.x, l.y]),
    tokens: e.combatants.flatMap((c): SeenToken[] => {
      const t = m.tokens[c.id];
      if (!t || !(mine.includes(c.id) || sees(c))) return [];
      const l = look(c);
      return l
        ? [
            {
              ...l,
              ...side_(c),
              x: t.x,
              y: t.y,
              size: sizeOf(c, t),
              ...(t.height ? { height: t.height } : {}),
              ...(t.lamp ? { lamp: true } : {}),
              ...(t.stealth ? { hiding: l.mine || l.mate ? t.stealth : true } : {}),
            },
          ]
        : [];
    }),
    mine: mine.flatMap((id): Mine[] => {
      const c = e.combatants.find((x) => x.id === id);
      const t = m.tokens[id];
      if (!c || !t) return [];
      const p = c.character ? people[c.character] : undefined;
      const speed = speedOf(c, p, t);
      const turn = e.active === id;
      const why =
        moves === 'locked'
          ? 'The DM has paused movement.'
          : fallen(c, p)
            ? 'You’re down.'
            : moves === 'turns' && c.out
              ? 'You’re not in this fight.'
              : moves === 'turns' && !turn
                ? 'It isn’t your turn.'
                : !speed
                  ? 'You can’t move right now.'
                  : undefined;
      return [
        {
          id,
          ...(c.character ? { character: c.character } : {}),
          name: p?.name ?? (c.alias || `${c.name}${c.number ? ` ${c.number}` : ''}`),
          speed,
          left: feetLeft(t, speed),
          total: allowance(t, speed),
          moved: t.moved ?? 0,
          dash: t.dash ?? 0,
          diag: t.diag ?? 0,
          prone: hasTag(c, p, 'Prone'),
          jump: jumpOf(c, p),
          ...(flightOf(c, p) ? { fly: flightOf(c, p) } : {}),
          ...(walkerOf(e, c, t, p).swims ? { swim: true } : {}),
          back: !!t.path?.length,
          turn,
          ...(t.stealth ? { hiding: t.stealth } : {}),
          ...(t.hid ? { hid: true } : {}),
          ...(hasTag(c, p, 'Invisible') ? { invisible: true } : {}),
          ...(isAway(c, p) ? { away: true } : {}),
          ...(hasTag(c, p, 'Outlined') ? { outlined: true } : {}),
          ...(eyes && (t.stealth || hasTag(c, p, 'Invisible')) ? { watched: watchers_(c) } : {}),
          ...(m.heard?.some((h) => h.who === id && h.by.some((x) => visible.has(x))) ? { noticed: true } : {}),
          ...(t.tried ? { tried: true } : {}),
          ...(why ? { why } : {}),
        },
      ];
    }),
  };
}
