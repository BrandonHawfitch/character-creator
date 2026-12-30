/** What players get to see of a fight. */
import {
  type Check,
  checksOf,
  type Combatant,
  countsOf,
  type Encounter,
  fallen,
  inReserve,
  isPlace,
  limitOf,
  nameOf,
  notNow,
  type Person,
  runBy,
  type Stats,
  type Suggestion,
  type TableSettings,
  tagsOf,
  type Audience,
  type Vote,
  watchers,
} from './encounter.ts';
import { mapShown, teamOf } from '../map/index.ts';
import type { Monster } from '../types.ts';

// ---------------------------------------------------------------- what players get to see

export type Health = 'healthy' | 'hurt' | 'bloodied' | 'critical' | 'down';
/** The same words everywhere. */
export const HEALTH: Record<Health, string> = {
  healthy: 'Healthy',
  hurt: 'Hurt',
  bloodied: 'Bloodied',
  critical: 'Critical',
  down: 'Down',
};

export const healthOf = (hp: number, max: number): Health =>
  hp <= 0 ? 'down' : hp >= max ? 'healthy' : hp * 4 <= max ? 'critical' : hp * 2 <= max ? 'bloodied' : 'hurt';

export interface Seen {
  id: string;
  name: string;
  initiative: number | null;
  character?: string;
  mine?: boolean;
  foe: boolean;
  active: boolean;
  health?: Health;
  hp?: string;
  ac?: number;
  tags: { text: string; left?: number }[];
  reaction?: boolean;
  color?: string;
  image?: string;
  counts?: { name: string; value: number; max?: number }[];
  /** only of a creature this player runs */ block?: Monster;
  used?: Record<string, number>;
  /** who else runs it */ with?: string[];
  /** not in the fight yet */ waiting?: true;
}

/** What the audience is deciding, for one of them. */
export interface SeenAudience {
  favors: { id: string; name: string; text: string; on: 'who' | 'square' | 'none'; /** why not now */ no?: string }[];
  votes: { name: string; mine?: boolean; favor: string; on?: string }[];
  mine?: Vote;
  /** it has been done for this round, so this is for the next */ later?: boolean;
}

export interface PlayerView {
  name: string;
  running: boolean;
  round?: number;
  turnAt?: number;
  combatants: Seen[];
  suggest: boolean;
  timer: boolean;
  activeFirst: boolean;
  stats?: Stats;
  /** waiting for this player: concentration saves of their characters */
  checks: Check[];
  /** the shown turn has passed to someone the players can't see */
  between?: boolean;
  /** seconds this turn may take */
  limit?: number;
  ffa?: boolean;
  /** who is out, the best place first */
  fallen: { id: string; name: string; place: number; won?: true; mine?: boolean }[];
  /** all of this player's characters are out */
  out?: boolean;
  /** only for those who are out */
  audience?: SeenAudience;
  /** what the audience did last, for everyone */
  favor?: { name: string; round: number; on?: string };
  /** counted for everyone together */
  tallies?: { name: string; value: number; max?: number }[];
  /** my suggestions the DM hasn't answered */
  waiting: number;
}

function audienceFor(
  e: Encounter,
  a: Audience,
  people: Record<string, Person>,
  me: string,
  names: (id: string) => string,
  who: (id?: string) => string | undefined,
): SeenAudience {
  const in_ = new Set(watchers(e, people));
  const votes = Object.entries(a.votes).filter(([id]) => in_.has(id));
  const no = (id: string) => {
    // whatever is still to be chosen isn't a reason yet
    const v = { favor: id, who: '-', at: [0, 0] as [number, number] };
    return notNow(a, v);
  };
  return {
    favors: a.favors.map((f) => ({
      id: f.id,
      name: f.name,
      text: f.text,
      on: f.on,
      ...(no(f.id) ? { no: no(f.id)! } : {}),
    })),
    votes: votes.map(([id, v]) => ({
      name: names(id),
      favor: a.favors.find((f) => f.id === v.favor)?.name ?? '',
      ...(id === me ? { mine: true } : {}),
      ...(who(v.who) ? { on: who(v.who)! } : {}),
    })),
    ...(a.votes[me] ? { mine: a.votes[me] } : {}),
    ...(a.last?.round === e.round ? { later: true } : {}),
  };
}

/** Built from scratch, field by field: nothing the DM keeps secret can slip through. */
export function playerView(
  e: Encounter,
  people: Record<string, Person>,
  s: TableSettings,
  me?: string,
  suggestions: Suggestion[] = [],
  sees?: (c: Combatant) => boolean,
  /** players' names, by profile */ names: (id: string) => string = () => '',
): PlayerView {
  const own = (c: Combatant) => runBy(c, people, me);
  const show = (c: Combatant) =>
    own(c) ||
    (!c.hidden && (e.running || s.early || !!c.character || mapShown(e)) && (!sees || sees(c) || isPlace(e, c)));
  // someone who has left the group no longer tells you exactly how they are
  const team = (c: Combatant) => (e.map ? teamOf(e.map, c) : '');
  // the shared screen is for everyone, so it is exact only while they are all on one side
  const teams = new Set(e.combatants.flatMap((c) => (c.character ? [team(c)] : [])));
  const together = teams.size === 1 && !teams.has('');
  const allied = (c: Combatant) =>
    own(c) ||
    (!e.ffa && (me ? !mapShown(e) : !e.map || (together && !!c.character))) ||
    e.combatants.some((x) => own(x) && !!team(x) && team(x) === team(c));
  // whoever will run a creature may read it before it comes in
  const outside = (c: Combatant) => (e.running && !!c.out) || inReserve(e, c);
  const seen = e.combatants.filter((c) => show(c) && !(outside(c) && !(own(c) && c.block)));
  let active = e.active;
  let between = false;
  if (active && !seen.some((c) => c.id === active)) {
    between = true;
    const at = e.combatants.findIndex((c) => c.id === active);
    active = null;
    for (let i = 1; i <= e.combatants.length; i++) {
      const c = e.combatants[(at - i + e.combatants.length * 2) % e.combatants.length];
      if (seen.includes(c) && !c.out) {
        active = c.id;
        break;
      }
    }
  }
  const limit = between ? 0 : limitOf(e, s);
  const ours = e.combatants.filter((c) => c.character && own(c));
  const out = ours.length > 0 && ours.every((c) => c.ko);
  const seenName = (id?: string) => {
    const c = seen.find((x) => x.id === id);
    return c && nameOf(c, people);
  };
  const a = e.running ? e.audience : undefined;
  const all = (e.tallies ?? [])
    .filter((t) => !t.each && t.show === 'all')
    .map((t) => ({ name: t.name, value: t.value, ...(t.max !== undefined ? { max: t.max } : {}) }));
  return {
    ...(all.length ? { tallies: all } : {}),
    fallen: fallen(e).map((c) => ({
      id: c.id,
      name: nameOf(c, people),
      place: c.ko!,
      ...(c.won ? { won: true } : {}),
      ...(own(c) ? { mine: true } : {}),
    })),
    ...(out ? { out: true } : {}),
    ...(a && out && me ? { audience: audienceFor(e, a, people, me, names, seenName) } : {}),
    ...(a?.last
      ? {
          favor: {
            name: a.last.name,
            round: a.last.round,
            ...(seenName(a.last.who) ? { on: seenName(a.last.who)! } : {}),
          },
        }
      : {}),
    ...(e.ffa ? { ffa: true } : {}),
    ...(limit ? { limit } : {}),
    name: e.running ? '' : mapShown(e) ? 'Exploring' : e.stats ? 'The fight is over' : 'Getting ready',
    running: e.running,
    ...(s.round && e.running ? { round: e.round } : {}),
    ...((s.timer || limit) && e.running ? { turnAt: e.turnAt } : {}),
    suggest: s.suggest && e.running,
    timer: s.timer,
    activeFirst: s.activeFirst,
    ...(between ? { between } : {}),
    ...(e.stats && s.stats === 'all' ? { stats: e.stats } : {}),
    waiting: suggestions.filter((x) => x.by === me).length,
    checks: me
      ? checksOf(e, people).filter((k) => {
          const c = e.combatants.find((x) => x.id === k.who);
          return c?.character && people[c.character]?.owner === me;
        })
      : [],
    combatants: seen.map((c): Seen => {
      const p = c.character ? people[c.character] : undefined;
      const [hp, max, temp] = p ? [p.hp, p.max, p.temp] : [c.hp, c.max, c.temp];
      const mine = own(c);
      const counts = countsOf(e, c)
        .filter((t) => t.show === 'all' || (t.show === 'own' && mine))
        .map(({ show: _, id: __, ...t }) => t);
      const how = isPlace(e, c)
        ? 'none'
        : mine
          ? 'exact'
          : p
            ? s.playerHp === 'exact' && !allied(c)
              ? 'words'
              : s.playerHp
            : s.monsterHp;
      return {
        id: c.id,
        name: nameOf(c, people),
        initiative: c.initiative,
        foe: c.side === 'foe',
        active: c.id === active,
        ...(c.character ? { character: c.character } : {}),
        ...(mine ? { mine } : {}),
        ...(counts.length ? { counts } : {}),
        ...(how === 'exact'
          ? { hp: `${hp}${temp ? `+${temp}` : ''}/${max}`, health: healthOf(hp, max) }
          : how === 'taken'
            ? { hp: hp >= max ? '0' : `−${max - hp}` }
            : how === 'words'
              ? { health: allied(c) || healthOf(hp, max) !== 'critical' ? healthOf(hp, max) : 'bloodied' }
              : {}),
        ...(p && (mine || c.showAc) ? { ac: p.ac } : (mine || c.showAc) && c.block ? { ac: c.block.ac } : {}),
        ...(mine && c.block
          ? {
              block: c.block,
              used: c.used,
              ...(c.players!.length > 1 ? { with: c.players!.filter((x) => x !== me).map(names) } : {}),
            }
          : {}),
        ...(outside(c) ? { waiting: true as const } : {}),
        tags: tagsOf(c, p)
          .filter((t) => !t.hidden)
          .map((t) => ({ text: t.text, ...(t.left !== undefined ? { left: t.left } : {}) })),
        ...(s.reactions && c.reaction ? { reaction: true } : {}),
        ...(s.colors && c.color ? { color: c.color } : {}),
        ...(s.pictures && c.image ? { image: c.image } : {}),
      };
    }),
  };
}
