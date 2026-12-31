/** The DM's table: fights, the party, what players see, and telling every open screen when something changed. */
import { handed } from '../shared/supplies.ts';
import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import * as K from '../shared/combat.ts';
import { isCondition } from '../shared/conditions.ts';
import {
  act,
  type CharChange,
  checksOf,
  type Combatant,
  type Encounter,
  howHard,
  nameOf,
  newEncounter,
  notNow,
  type Op,
  type Person,
  personOf,
  playerView,
  type PlayerView,
  runBy,
  type SeenAudience,
  SETTINGS,
  stuck,
  type Suggestion,
  type TableSettings,
  upNext,
  watchers,
  type World,
} from '../shared/fight/index.ts';
import { inHand, NoMove } from '../shared/map/index.ts';
import { compute } from '../shared/engine.ts';
import {
  feetBetween,
  flightOf,
  mapShown,
  movesNow,
  PLAYER_OPS,
  sights,
  sizeOf,
  spots,
  viewMap,
  watching,
  type BattleMap,
  type MapOp,
  type MapView,
  type Sight,
} from '../shared/map/index.ts';
import { usesOf } from '../shared/monsters.ts';
import { mergeCharacters } from '../shared/merge.ts';
import { checkEncounter, checkOp, settingsSchema } from '../shared/schema.ts';
import { EDITIONS, type Character, type Profile, type Content, type Summoned } from '../shared/types.ts';
import { HttpError } from './http.ts';
import type { Pictures } from './pictures.ts';
import { newId, writeJson } from './shelf.ts';
import type { Store } from './store.ts';
import { bodyFor, callsOf, choices, entering, lapsed, readable, strays, waiting } from './summons.ts';

interface Saved {
  settings: TableSettings;
  /** the fight players see */ shown: string | null;
  token: string;
  /** characters who aren't at the table */ away: string[];
  /** the code in the QR for joining, and the address players use */ join: string;
  address: string;
}
interface Step {
  was: Encounter;
  chars: { before: Character; after: Character }[];
  what: string;
  /** steps on the map by the same person in the same turn are taken back together */ walk?: string;
}
interface Listener {
  res: ServerResponse;
  me: Profile | null;
  ghost?: boolean;
}

const d = (sides: number) => randomInt(1, sides + 1);
const NAMES: Partial<Record<Op['do'], string>> = {
  hp: 'hit points',
  next: 'next turn',
  previous: 'previous turn',
  tag: 'condition',
  untag: 'condition',
  uncondition: 'condition',
  remove: 'removal',
  clean: 'clearing the fallen',
  clear: 'clearing',
  'knock-out': 'the knockout',
  finish: 'the finish',
  ffa: 'the free-for-all',
  'more-time': 'the extra time',
  start: 'starting the fight',
  fight: 'who is in the fight',
  end: 'ending the fight',
  reset: 'the reset',
  initiative: 'initiative',
  'roll-initiative': 'initiative',
  tally: 'the counter',
  'tally-off': 'the counter',
  count: 'the count',
  limit: 'the time for a turn',
  'add-monsters': 'adding creatures',
  pass: 'leaving it out',
  audience: 'the audience',
  favor: 'what the audience did',
};
const MAP_NAMES: Record<string, string> = {
  new: 'new map',
  size: 'map size',
  drop: 'removing the map',
  keep: 'the starting point',
  return: 'putting the map back',
  load: 'the map',
  set: 'map settings',
  walls: 'walls',
  ground: 'ground',
  lamps: 'lights',
  place: 'moving on the map',
  lift: 'taking off the map',
  team: 'alliances',
  brush: 'fog',
  forget: 'fog',
  step: 'movement',
  lay: 'the area',
  unlay: 'the area',
  rise: 'movement',
  leap: 'the jump',
  blink: 'the teleport',
  back: 'movement',
  dash: 'dash',
  door: 'door',
  area: 'the area',
  'area-off': 'the area',
  'area-move': 'moving an area',
  'area-turn': 'turning an area',
  floor: 'the falling floor',
  tiles: 'the falling floor',
  fall: 'the falling floor',
  rooms: 'the rooms',
  'rooms-off': 'removing the rooms',
  'rooms-home': 'putting the rooms back',
  slide: 'sliding rooms',
  'turn-room': 'turning a room',
  thing: 'the object',
  'thing-off': 'the object',
  give: 'the object',
  take: 'picking up',
  hide: 'hiding',
  reveal: 'hiding',
  vanish: 'invisibility',
  leave: 'putting down',
  loot: 'taking items',
  consume: 'using the object',
  snatch: 'taking the object',
};
/** Short enough to type, without letters that look alike. */
const newCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
const picOf = (image: string) => createHash('sha256').update(image).digest('base64url').slice(0, 24);

/** What lies on the map, with every item as the library has it now. */
const unpacked = (e: Encounter, content: Content): Encounter =>
  e.map?.things?.some((t) => t.items)
    ? {
        ...e,
        map: {
          ...e.map,
          things: e.map.things.map((t) => (t.items ? { ...t, items: t.items.map((l) => handed(l, content)) } : t)),
        },
      }
    : e;

/** What a player did while exploring, carried into an earlier state so that undoing something else leaves it alone. */
function follow(was: BattleMap | undefined, now: BattleMap | undefined, op: MapOp): BattleMap | undefined {
  if (!was || !now || was.cols !== now.cols || was.rows !== now.rows) return was;
  const id = 'id' in op ? op.id : undefined;
  return {
    ...was,
    seen: { ...was.seen, ...now.seen },
    ...(id && was.tokens[id] && now.tokens[id] ? { tokens: { ...was.tokens, [id]: now.tokens[id] } } : {}),
    ...(op.m === 'door' && was.walls[op.edge] ? { walls: { ...was.walls, [op.edge]: now.walls[op.edge] } } : {}),
    ...((op.m === 'take' || op.m === 'leave') && was.things
      ? { things: was.things.map((t) => (t.id === op.thing ? (now.things?.find((x) => x.id === t.id) ?? t) : t)) }
      : {}),
    // what was taken is on their sheet, so it can't be back on the map as well
    ...(op.m === 'loot' && was.things
      ? { things: was.things.flatMap((t) => (t.id === op.thing ? (now.things?.find((x) => x.id === t.id) ?? []) : t)) }
      : {}),
  };
}

export class Table {
  private saved: Saved;
  private suggestions = new Map<string, Suggestion[]>();
  private past = new Map<string, Step[]>();
  private listeners = new Set<Listener>();
  private people = new Map<string, { rev: number; tag: string; p: Person }>();
  private store: Store;
  private file: string;
  private pictures: Pictures;
  /** portraits by fingerprint, so a map can name one without carrying it along every time */
  private pics = new Map<string, string>();

  /** Which version of the pages is being served, so that one left open from before an update can tell. */
  build: () => string = () => '';
  /** the address to suggest for the QR code */
  usualAddress: () => string = () => '';
  /** where other devices on the network find this computer */
  addresses: () => string[] = () => [];
  /** a player's name, by profile */
  names: (id: string) => string = () => '';
  /** whether this profile runs the game */
  runs: (id: string) => boolean = () => false;
  partyChanged: () => void = () => {};
  /** what each character is known to have called, so that only something new is news */
  private calls = new Map<string, Set<string>>();
  /** The characters at the table, as this player, or everyone at the shared screen, may see them. */
  partyView(me?: Profile) {
    const all = this.playing().sort((a, b) => a.name.localeCompare(b.name));
    const e = newEncounter('party', '', '2014');
    const at = this.shown();
    // rivals in the open encounter are as discreet here as they are there
    const there = at && me?.role !== 'dm' ? playerView(at, this.cast(at), this.saved.settings, me?.id).combatants : [];
    const list = playerView(
      {
        ...e,
        ...(this.shown()?.ffa ? { ffa: true } : {}),
        combatants: all.map((p): Combatant => ({
          id: p.id,
          name: p.name,
          character: p.id,
          side: 'ally',
          initiative: null,
          hp: 0,
          max: 0,
          temp: 0,
          tags: [],
          used: {},
          rounds: 0,
          ms: 0,
        })),
      },
      Object.fromEntries(all.map((p) => [p.id, p])),
      this.saved.settings,
    ).combatants;
    return list.map((c) => {
      const x = there.find((y) => y.character === c.id);
      if (!x) return c;
      const { hp: _, health: __, ...rest } = c;
      return { ...rest, ...(x.hp ? { hp: x.hp } : {}), ...(x.health ? { health: x.health } : {}) };
    });
  }
  constructor(store: Store, dir: string, pictures: Pictures) {
    this.pictures = pictures;
    this.store = store;
    this.file = path.join(dir, 'table.json');
    let have: Partial<Saved> = {};
    try {
      have = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        store.problems.push('table.json couldn’t be read, so the table’s settings are back to normal.');
    }
    const s = settingsSchema.safeParse({ ...SETTINGS, ...have.settings });
    this.saved = {
      settings: s.success ? s.data : SETTINGS,
      shown: typeof have.shown === 'string' ? have.shown : null,
      token: typeof have.token === 'string' ? have.token : '',
      away: Array.isArray(have.away) ? have.away.filter((x) => typeof x === 'string') : [],
      join: typeof have.join === 'string' ? have.join : '',
      address: typeof have.address === 'string' ? have.address : '',
    };
    for (const c of store.characters.values())
      this.calls.set(c.id, new Set(callsOf(c).map((x) => (x.loose ? `${x.id}!` : x.id))));
    store.onPacks = () => {
      this.tell('content');
      // numbers on every screen are worked out from the library
      this.tell('table');
      this.tell('fight', {}, (l) => l.me?.role === 'dm');
      this.partyChanged();
    };
    store.onCharacter = (c, gone) => {
      if (!gone) this.tell('character', { id: c.id, rev: c.rev }, (l) => l.me?.role === 'dm' || l.me?.id === c.ownerId);
      if (this.shown()?.combatants.some((x) => x.character === c.id)) this.tell('table');
      this.partyChanged();
      this.heardCalls(c, gone);
    };
  }
  /** Tells the DM when a spell brings something, and takes away what a spell no longer holds. */
  private heardCalls(c: Character, gone = false) {
    const had = this.calls.get(c.id);
    const now = gone ? [] : callsOf(c);
    // turning on its caster is news of its own
    const key = (x: Summoned) => (x.loose ? `${x.id}!` : x.id);
    this.calls.set(c.id, new Set([...(had ?? []), ...now.map(key)]));
    if (had)
      for (const x of now.filter((y) => !had.has(key(y)))) {
        const at = [...this.store.encounters.values()]
          .filter((e) => e.combatants.some((k) => k.character === c.id))
          .sort((a, b) => Number(b.running) - Number(a.running) || Number(this.busy(b.id)) - Number(this.busy(a.id)))
          .find((e) => this.busy(e.id));
        this.tell(
          'summon',
          {
            id: at?.id,
            name: c.name || 'Unnamed',
            spell: this.store.content(c.edition).content.spells[x.spell]?.name ?? '',
            what: x.name,
            n: x.n,
            ...(x.loose ? { loose: true } : {}),
          },
          (l) => l.me?.role === 'dm' && !l.ghost,
        );
      }
    for (const e of this.store.encounters.values())
      if (
        (e.combatants.some((k) => k.summon?.by === c.id) && strays(e, this.sheet)) ||
        (e.combatants.some((k) => k.character === c.id) && lapsed(e, this.sheet).length)
      )
        void this.store
          .lock(`f/${e.id}`, async () => {
            const was = this.store.encounters.get(e.id);
            const next = was && (await this.settled(was));
            if (next && next !== was) this.changed(next);
          })
          .catch((x) => console.error(x));
  }
  private sheet = (id: string) => this.store.characters.get(id);
  /** The encounter without whatever its characters no longer have called. Only while holding its lock. */
  private async settled(e: Encounter, notes: string[] = []): Promise<Encounter> {
    const ops: Op[] = [strays(e, this.sheet) ?? [], lapsed(e, this.sheet)].flat();
    if (!ops.length) return e;
    const w = this.world(e.combatants.flatMap((c) => c.character ?? []));
    let now = e;
    const chars: ReturnType<typeof act>['chars'] = [];
    for (const op of ops) {
      const out = act({ ...now, checks: checksOf(now, w.people) }, op, w);
      notes.push(...out.notes);
      chars.push(...out.chars);
      now = out.e;
    }
    const next = await this.store.putEncounter(now);
    // when that ends the fight, the sheets stop counting turns too
    for (const x of chars) await this.changePerson(x.id, x.f);
    return next;
  }
  /** What this character has called: its stat block, and where it is in the encounter players see. */
  called(c: Character, me: Profile) {
    const { content } = this.store.content(c.edition);
    const e = this.shown();
    const inIt = !!e?.combatants.some((k) => k.character === c.id);
    return callsOf(c).map((x) => {
      const at = e?.combatants.filter((k) => k.summon?.id === x.id) ?? [];
      const mine = at.filter((k) => k.players?.includes(me.id));
      const dm = me.role === 'dm';
      return {
        id: x.id,
        block: (dm ? bodyFor(x, content) : readable(x, content, this.store.builtin)) ?? mine[0]?.block ?? null,
        here: mine.map((k) => ({ id: k.id, name: nameOf(k), hp: k.hp, max: k.max })),
        placed: at.length > 0,
        asked: inIt && !at.length && !x.loose && !e!.passed?.includes(x.id),
      };
    });
  }
  choices(c: Character, spell: string, slot: number, me: Profile) {
    const { content } = this.store.content(c.edition);
    const s = compute(c, content);
    const mod = Math.max(0, ...s.casters.map((k) => s.mods[k.ability]));
    return choices(content, this.store.builtin, spell, slot, mod, me.role === 'dm');
  }
  /** The DM answers: put it in, with whichever creature it is, or leave it out. */
  private async answerCall(id: string, b: any): Promise<string[]> {
    const c = this.store.characters.get(String(b.character ?? ''));
    let x = callsOf(c).find((y) => y.id === b.call);
    if (!c || !x) throw new HttpError(409, 'That spell is already over.');
    if (b.no !== undefined) return this.run(id, { do: 'pass', id: x.id, on: !!b.no });
    const { content } = this.store.content(c.edition);
    if (b.monster) {
      const mon = content.monsters[String(b.monster)];
      if (!mon) throw new HttpError(400, 'That creature isn’t in the library.');
      const n = b.n === undefined ? x.n : Math.max(1, Math.min(50, Math.trunc(Number(b.n)) || 1));
      const from = Math.max(0, Math.min(30, Math.trunc(Number(b.from)) || 0));
      const put = { ...x, monster: mon.id, name: mon.name, from, n };
      await this.store.changeCharacter(c.id, (y) => ({
        ...y,
        play: { ...y.play, summons: callsOf(y).map((z) => (z.id === put.id ? { ...z, ...put } : z)) },
      }));
      x = put;
    }
    const body = bodyFor(x, content);
    if (!body) throw new HttpError(400, 'Choose which creature it is first.');
    const others = [...this.store.encounters.values()].filter((o) => o.id !== id);
    const player = this.runs(c.ownerId) ? undefined : c.ownerId;
    return this.run(id, entering(this.fight(id), others, c, x, body, player));
  }
  /** On a strict map, what only a spell or a feature allows is up to the DM. */
  private plainOnly(op: MapOp, m: BattleMap, c: Combatant) {
    const flies = flightOf(c, c.character ? this.person(c.character) : undefined);
    const no =
      op.m === 'blink'
        ? 'teleport'
        : op.m === 'step' && op.through
          ? 'pass through things'
          : op.m === 'leap' && op.far
            ? 'jump farther than usual'
            : op.m === 'rise' && op.by > 0 && !m.tokens[c.id]?.height && !flies
              ? 'fly'
              : '';
    if (no) throw new HttpError(409, `On this map, ask the DM to ${no === 'fly' ? 'let you fly' : `have you ${no}`}.`);
  }
  private save() {
    return this.store.lock('table', () => writeJson(this.file, this.saved));
  }
  private shown() {
    return this.saved.shown ? this.store.encounters.get(this.saved.shown) : undefined;
  }

  // ---- open screens
  /** ghost: a DM looking through this player's eyes, which doesn't mean the player is there */
  listen(res: ServerResponse, me: Profile | null, ghost = false) {
    const l = { res, me, ghost };
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 2000\nevent: hello\ndata: ${JSON.stringify({ build: this.build() })}\n\n`);
    const beat = setInterval(() => res.write(': still here\n\n'), 20_000);
    this.listeners.add(l);
    res.on('close', () => {
      clearInterval(beat);
      this.listeners.delete(l);
    });
  }
  online(id: string) {
    for (const l of this.listeners) if (l.me?.id === id && !l.ghost) return true;
    return false;
  }
  /** Whether a character can reach a shop or supply on the map everyone has open. */
  beside(character: string, supply: string) {
    const e = this.shown();
    if (!e || !mapShown(e)) return false;
    const c = e.combatants.find((x) => x.character === character);
    const k = c && e.map.tokens[c.id];
    return (
      !!k &&
      (e.map.things ?? []).some(
        (t) =>
          t.supply === supply && !t.hidden && (t.by ? t.by === c.id : inHand(e.map!, { ...k, size: sizeOf(c, k) }, t)),
      )
    );
  }
  /** The finished characters who are at the table. */
  playing(): Person[] {
    return [...this.store.characters.values()]
      .filter((c) => c.build.done && !c.archived && !this.saved.away.includes(c.id))
      .flatMap((c) => this.person(c.id) ?? []);
  }
  tell(event: string, data: unknown = {}, who: (l: Listener) => boolean = () => true) {
    for (const l of this.listeners) if (who(l)) l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  private changed(e: Encounter) {
    this.tell('fight', { id: e.id }, (l) => l.me?.role === 'dm');
    if (this.saved.shown === e.id) this.tell('table');
  }

  /** Whether this is the link to the shared table. */
  opens = (t: string | undefined) => !!t && t === this.saved.token;
  /** the code players join with, if there is one */
  get code() {
    return this.saved.join;
  }
  get address() {
    return this.saved.address;
  }
  close() {
    for (const l of this.listeners) l.res.end();
  }

  // ---- people
  person(id: string): Person | undefined {
    const c = this.store.characters.get(id);
    if (!c) return undefined;
    const k = this.store.content(c.edition);
    const hit = this.people.get(id);
    if (hit && hit.rev === c.rev && hit.tag === k.tag) return hit.p;
    let p: Person;
    try {
      p = personOf(c, compute(c, k.content));
    } catch {
      return undefined;
    }
    this.people.set(id, { rev: c.rev, tag: k.tag, p });
    return p;
  }
  private world(ids: string[]): World {
    const people: Record<string, Person> = {};
    for (const id of ids) {
      const p = this.person(id);
      if (p) people[id] = p;
    }
    return { people, settings: this.saved.settings, id: newId, d, now: Date.now };
  }
  private cast(e: Encounter) {
    return this.world(e.combatants.flatMap((c) => c.character ?? [])).people;
  }
  private changePerson(id: string, f: CharChange) {
    return this.store.changeCharacter(id, (c) => f(c, compute(c, this.store.content(c.edition).content)));
  }

  view(me?: Profile) {
    const e = this.shown();
    if (!e) return null;
    const people = this.cast(e);
    return {
      ...playerView(
        e,
        people,
        this.saved.settings,
        me?.id,
        this.suggestions.get(e.id),
        this.sees(e, people, me)?.sees,
        this.names,
      ),
      map: mapShown(e),
      exploring: mapShown(e) && !e.running,
      next: this.next(e, people, me),
      now: Date.now(),
    };
  }
  /** Told only to the one who is next, so a hidden enemy in between gives itself away to nobody else. */
  private next(e: Encounter, people: Record<string, Person>, me?: Profile) {
    const c = upNext(e, people, this.saved.settings);
    const now = e.combatants.find((x) => x.id === e.active);
    return !!me && !!c && runBy(c, people, me.id) && !(now && runBy(now, people, me.id));
  }

  // ---- the map
  private mine(e: Encounter, people: Record<string, Person>, me?: Profile) {
    return me ? e.combatants.filter((c) => runBy(c, people, me.id)) : [];
  }
  /** What this person can make out on the map, and who. Without characters here, that is what the whole party knows. */
  private sees(
    e: Encounter,
    people: Record<string, Person>,
    me?: Profile,
  ): { sight: Sight; spot: (c: Combatant) => boolean; sees?: (c: Combatant) => boolean } | undefined {
    if (!mapShown(e)) return undefined;
    const s = { combatants: e.combatants, map: e.map };
    // whoever is out of a contest watches the rest of it, unless they have a monster to play
    // a creature that waits to come in doesn't look around yet
    const all = this.mine(e, people, me).filter((c) => !(e.running && c.out && !c.character));
    const up = all.filter((c) => (c.character ? !c.ko : c.hp > 0 && !c.out));
    const done = all.length > 0 && !up.length;
    const mine = (done ? all : up).map((c) => c.id);
    const on = sights(s, people);
    const whole = done && this.saved.settings.watch === 'all' ? watching(e.map) : undefined;
    const sight = whole ?? (mine.length && !done ? on.any(mine) : on.all());
    const spot = (c: Combatant) =>
      whole ? spots(s, people, whole, c) : on.sees(mine.length && !done ? mine : 'all', c);
    return {
      sight,
      spot,
      ...(e.map.order || !e.running
        ? { sees: (c) => mine.includes(c.id) || (!!c.character && !e.map!.tokens[c.id]) || spot(c) }
        : {}),
    };
  }
  /** Draws eyes to a square for a moment. It is gone after that: nothing is kept, and only those it is for ever hear of it. */
  private ping(b: any) {
    const e = this.fight(String(b.fight));
    const m = e.map;
    const [x, y] = [Math.trunc(Number(b.x)), Math.trunc(Number(b.y))];
    if (!m || !(x >= 0 && y >= 0 && x < m.cols && y < m.rows)) throw new HttpError(400, 'Choose a square on the map.');
    if (this.saved.shown !== e.id || !mapShown(e)) throw new HttpError(409, 'Players can’t see this map right now.');
    const people = this.cast(e);
    const within = Number(b.within) > 0 ? Number(b.within) : 0;
    const chosen = Array.isArray(b.ids) ? new Set(b.ids.map(String)) : undefined;
    const hears = e.combatants.filter((c) => {
      const t = m.tokens[c.id];
      return (
        !!c.character &&
        (chosen
          ? chosen.has(c.id)
          : !within || (!!t && feetBetween({ ...t, height: 0, size: sizeOf(c, t) }, { x, y, size: 1 }) <= within))
      );
    });
    const owners = new Set(hears.map((c) => people[c.character!]?.owner));
    const all = !chosen && !within;
    this.tell('ping', { x, y, id: newId() }, (l) => l.me?.role === 'dm' || (l.me ? all || owners.has(l.me.id) : all));
    return { heard: all ? null : hears.map((c) => people[c.character!]?.name ?? c.name) };
  }
  /** The map as this person may see it; null while there is none to show. */
  map(me?: Profile): {
    map: MapView | null;
    running: boolean;
    here: string[];
    edition?: string;
    fight: boolean;
    has: boolean;
    active?: { name: string; mine: boolean };
    next?: boolean;
    round?: number;
    tallies?: { name: string; value: number; max?: number }[];
    suggest: boolean;
    audience?: SeenAudience;
    favor?: PlayerView['favor'];
    out?: boolean;
    won?: boolean;
    limit?: number;
    turnAt?: number;
    now?: number;
  } {
    const e = this.shown();
    if (!e) return { map: null, running: false, here: [], fight: false, has: false, suggest: false };
    const people = this.cast(e);
    const mine = this.mine(e, people, me);
    const base = {
      running: e.running,
      fight: true,
      has: !!e.map && !(e.running && e.map.off),
      edition: e.edition,
      here: mine.flatMap((c) => c.character ?? []),
    };
    const s = this.sees(e, people, me);
    if (!s || !e.map) return { ...base, map: null, suggest: false };
    const v = playerView(e, people, this.saved.settings, me?.id, [], s.sees, this.names);
    const seen = new Map(v.combatants.map((c) => [c.id, c]));
    const now = v.between ? undefined : v.combatants.find((c) => c.active);
    const team = mine.length ? new Set(mine.map((c) => e.map!.teams[c.id] ?? 'party').filter(Boolean)) : undefined;
    const view = viewMap(
      { ...e, map: e.map },
      people,
      s.sight,
      s.spot,
      (c) => {
        const x =
          seen.get(c.id) ?? playerView({ ...e, combatants: [c] }, people, this.saved.settings, me?.id).combatants[0];
        if (!x) return undefined;
        const pic = x.image && picOf(x.image);
        if (pic) this.pics.set(pic, x.image!);
        return {
          id: x.id,
          name: x.name,
          foe: x.foe,
          tags: x.tags.map((t) => t.text),
          ...(x.mine ? { mine: true } : {}),
          ...(!x.mine && team?.has(e.map!.teams[c.id] ?? (c.character ? 'party' : '')) ? { mate: true } : {}),
          ...(!v.between && e.active === c.id ? { active: true } : {}),
          ...(x.health ? { health: x.health } : {}),
          ...(x.health === 'down' ? { down: true } : {}),
          ...(x.hp ? { hp: x.hp } : {}),
          ...(x.ac !== undefined ? { ac: x.ac } : {}),
          ...(x.color ? { color: x.color } : {}),
          ...(x.counts ? { counts: x.counts.map((k) => `${k.name}: ${k.value}`) } : {}),
          ...(pic ? { pic } : {}),
        };
      },
      mine.map((c) => c.id),
      {
        look: sights({ combatants: e.combatants, map: e.map, ffa: e.ffa }, people).look,
        tell: this.saved.settings.tellSeen,
        ears: this.saved.settings.ears,
      },
    );
    return {
      ...base,
      map: view,
      suggest: v.suggest,
      ...(v.out ? { out: true } : {}),
      ...(v.fallen.some((f) => f.mine && f.won) ? { won: true } : {}),
      ...(v.audience ? { audience: v.audience } : {}),
      ...(v.favor ? { favor: v.favor } : {}),
      ...(v.limit ? { limit: v.limit, turnAt: v.turnAt, now: Date.now() } : {}),
      ...(v.round !== undefined ? { round: v.round } : {}),
      ...(v.tallies ? { tallies: v.tallies } : {}),
      ...(now ? { active: { name: now.name, mine: !!now.mine } } : {}),
      next: this.next(e, people, me),
    };
  }
  picture(id: string): string {
    const p = this.pics.get(id);
    if (!p) throw new HttpError(404, 'That picture is no longer here.');
    return p;
  }
  /** A copy, or one from a file, starts at its beginning. */
  private fresh(e: Encounter, from: Encounter, outside: boolean): Encounter {
    // a copy starts fresh. Resetting must not touch the characters, who may be in the middle of the original
    const m = from.map;
    const to = m?.start ? ('start' as const) : from.running && m?.home ? ('fight' as const) : undefined;
    e = act(
      {
        ...e,
        running: false,
        active: null,
        turnAt: undefined,
        checks: [],
        combatants: outside
          ? e.combatants
              .filter((c) => !c.summon)
              .filter((c) => !c.character || this.store.characters.get(c.character)?.edition === e.edition)
              .map(({ players: _, ...c }) => c)
          : e.combatants.filter((c) => !c.summon),
        passed: undefined,
      },
      {
        do: 'reset',
        close: true,
        ...(to ? { map: { to, what: ['places', 'doors', 'seen', 'fog', 'groups'] } } : {}),
      },
      this.world([]),
    ).e;
    if (e.map) e = { ...e, map: { ...e.map, home: undefined, ...(to ? {} : { seen: {} }) } };
    if (e.map?.image && !this.pictures.has(e.map.image.id, 'squares'))
      e = { ...e, map: { ...e.map, image: undefined } };
    return e;
  }
  // ---- for game files
  get settings() {
    return this.saved.settings;
  }
  get usual() {
    const s = this.saved.settings;
    return (Object.keys(SETTINGS) as (keyof TableSettings)[]).every((k) => s[k] === SETTINGS[k]);
  }
  checkSettings(raw: unknown): TableSettings {
    const r = settingsSchema.safeParse({ ...SETTINGS, ...(raw as object) });
    if (!r.success) throw new HttpError(400, 'Unknown setting.');
    return r.data;
  }
  async putSettings(s: TableSettings) {
    this.saved.settings = s;
    await this.save();
    this.tell('table');
  }
  /** Under way, or players are looking at it. */
  busy = (id: string) => this.saved.shown === id || !!this.store.encounters.get(id)?.running;
  /** Adds an encounter from a file, in the place of another if there is one. */
  async bring(from: Encounter, over?: string) {
    const { store } = this;
    const at = over && store.encounters.has(over) ? over : undefined;
    const id = at ?? (/^[A-Za-z0-9]{6,40}$/.test(from.id) && !store.encounters.has(from.id) ? from.id : newId());
    const e = this.fresh({ ...from, id, rev: 0, created: new Date().toISOString() }, from, true);
    await store.lock(`f/${id}`, async () => {
      if (at) {
        if (this.busy(at)) throw new HttpError(409, `${from.name} is in use here right now.`);
        await store.dropEncounter(at);
        this.past.delete(at);
        this.suggestions.delete(at);
      }
      await store.putEncounter(e);
    });
    this.tell('fight', { id }, (l) => l.me?.role === 'dm');
    return id;
  }
  /** Ends an encounter that is under way and stops showing it. */
  async release(id: string) {
    if (this.store.encounters.get(id)?.running) await this.run(id, { do: 'end' });
    if (this.saved.shown !== id) return;
    this.saved.shown = null;
    await this.save();
    this.tell('table');
  }
  /** Changes the creatures of an encounter that isn't being fought. Gives back how it was, if anything changed. */
  refresh(id: string, f: (c: Combatant) => Combatant) {
    return this.store.lock(`f/${id}`, async () => {
      const e = this.store.encounters.get(id);
      if (!e || e.running) return null;
      const combatants = e.combatants.map(f);
      if (combatants.every((c, i) => c === e.combatants[i])) return null;
      this.changed(await this.store.putEncounter({ ...e, combatants }));
      return e;
    });
  }
  async drop(id: string) {
    await this.release(id);
    await this.store.lock(`f/${id}`, () => this.store.dropEncounter(id));
    this.past.delete(id);
    this.suggestions.delete(id);
    this.tell('fight', { id }, (l) => l.me?.role === 'dm');
  }
  /** Squares of the map's picture, but only those this person has seen. */
  async squares(b: any, me?: Profile): Promise<Buffer> {
    const v = this.map(me).map;
    if (!v?.image || b.image !== v.image || !Array.isArray(b.want))
      throw new HttpError(404, 'There is no picture to show.');
    return this.pictures.squares(
      v.image,
      b.want.filter((i: unknown) => typeof i === 'number' && v.squares[i] > '0').slice(0, 6400),
    );
  }
  /** Who can be seen by whom, to notice when a step changes someone's turn order. */
  private inView(e: Encounter) {
    if (!mapShown(e)) return '';
    const people = this.cast(e);
    const s = { combatants: e.combatants, map: e.map };
    const on = sights(s, people);
    return e.combatants
      .filter((c) => c.character)
      .map((c) =>
        e.combatants
          .filter((o) => on.sees([c.id], o))
          .map((o) => o.id)
          .join(),
      )
      .join('|');
  }
  /** What characters in a fight used or cast on their own sheets, the newest first. */
  private deeds(e: Encounter) {
    // since the fight began, whatever its clock has already counted
    const now = Date.now();
    const from = new Date(now - e.ms - (e.turnAt ? now - e.turnAt : 0) - 5_000).toISOString();
    return e.combatants
      .flatMap((c) => {
        const ch = c.character ? this.store.characters.get(c.character) : undefined;
        if (!ch) return [];
        return ch.play.log
          .filter((l) => l.at > from && /^(Used|Cast) |(started|ended)\.$/.test(l.text) && !/^Combat /.test(l.text))
          .map((l) => ({ at: l.at, text: `${ch.name}: ${l.text}` }));
      })
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 100);
  }
  private full(id: string, notes: string[] = []) {
    const e = this.fight(id);
    const people = this.cast(e);
    return {
      e: { ...e, checks: checksOf(e, people) },
      people,
      hard: howHard(e, people),
      deeds: e.running ? this.deeds(e) : [],
      suggestions: this.suggestions.get(id) ?? [],
      calls: waiting(e, this.sheet, this.store.content(e.edition).content),
      undo: this.past.get(id)?.at(-1)?.what ?? null,
      shown: this.saved.shown === id,
      settings: this.saved.settings,
      notes,
      now: Date.now(),
    };
  }
  private fight(id: string): Encounter {
    const e = this.store.encounters.get(id);
    if (!e) throw new HttpError(404, 'That encounter doesn’t exist.');
    return e;
  }

  /** Applies one change to a fight and to the characters in it. */
  run(id: string, op: Op, guard?: (e: Encounter) => void, byPlayer = false): Promise<string[]> {
    return this.store.lock(`f/${id}`, async () => {
      const was = this.fight(id);
      guard?.(was);
      const w = this.world([
        ...was.combatants.flatMap((c) => c.character ?? []),
        ...(op.do === 'add-characters' ? op.ids : []),
        ...(op.do === 'add-from' ? op.combatants.flatMap((c) => c.character ?? []) : []),
      ]);
      let out: ReturnType<typeof act>;
      try {
        const at =
          op.do === 'map' && op.map.m === 'loot' ? unpacked(was, this.store.content(was.edition).content) : was;
        out = act({ ...at, checks: checksOf(was, w.people) }, op, w);
      } catch (x) {
        if (x instanceof NoMove) throw new HttpError(409, x.message);
        throw x;
      }
      if (out.e.combatants.length > 300) throw new HttpError(400, 'An encounter can hold 300 combatants.');
      const onMap = op.do === 'map';
      let next = await this.store.putEncounter(out.e, onMap && (op.map.m === 'step' || op.map.m === 'back'));
      const chars: Step['chars'] = [];
      for (const x of out.chars) {
        const r = await this.changePerson(x.id, x.f);
        if (r) chars.push(r);
      }
      next = await this.settled(next, out.notes);
      const walk =
        onMap && (op.map.m === 'step' || op.map.m === 'back') ? `${op.map.id} ${was.round} ${was.active}` : undefined;
      const past = this.past.get(id) ?? [];
      // exploring goes on all the time: it neither fills up the DM's undo nor is taken back by it
      if (byPlayer && onMap && !was.running)
        this.past.set(
          id,
          past.map((s) => ({ ...s, was: { ...s.was, map: follow(s.was.map, next.map, op.map) } })),
        );
      else if (!['about', 'say', 'vote'].includes(op.do) && !(walk && past.at(-1)?.walk === walk))
        this.past.set(
          id,
          [
            ...past,
            {
              was,
              chars,
              what: (onMap ? MAP_NAMES[op.map.m] : NAMES[op.do]) ?? 'last change',
              ...(walk ? { walk } : {}),
            },
          ].slice(-40),
        );
      if (op.do === 'start' && next.running && this.saved.shown !== id) {
        this.saved.shown = id;
        await this.save();
        this.handedOut(undefined, next);
      } else this.handedOut(was, next);
      if (!next.running) this.suggestions.delete(id);
      if (op.do === 'ffa') this.partyChanged();
      if (onMap) {
        this.tell('map', { id }, (l) => l.me?.role === 'dm' || this.saved.shown === id);
        if (this.saved.shown === id && this.inView(was) !== this.inView(next)) this.tell('table');
        if (out.e.log !== was.log) this.tell('fight', { id }, (l) => l.me?.role === 'dm');
      } else this.changed(next);
      return out.notes;
    });
  }
  /** Tells players which creatures they have just been given. */
  private handedOut(was: Encounter | undefined, now: Encounter) {
    if (this.saved.shown !== now.id) return;
    const got = new Map<string, Combatant[]>();
    for (const c of now.combatants) {
      const had = was?.combatants.find((x) => x.id === c.id)?.players;
      for (const p of c.players ?? []) if (!had?.includes(p)) got.set(p, [...(got.get(p) ?? []), c]);
    }
    // a whole pack at once is one message
    for (const [p, l] of got)
      this.tell(
        'creature',
        { id: l[0].id, name: nameOf(l[0]), ...(l.length > 1 ? { n: l.length - 1 } : {}) },
        (x) => x.me?.id === p && !x.ghost,
      );
  }
  private undo(id: string) {
    return this.store.lock(`f/${id}`, async () => {
      const now = this.fight(id);
      const step = this.past.get(id)?.pop();
      if (!step) throw new HttpError(400, 'There is nothing to undo.');
      let next = await this.store.putEncounter({
        ...step.was,
        rev: now.rev,
        name: now.name,
        folder: now.folder,
        notes: now.notes,
        turnAt: step.was.running ? Date.now() : undefined,
      });
      const stuck: string[] = [];
      // take back only what this step did, whatever the player has changed since
      for (const x of [...step.chars].reverse())
        await this.changePerson(x.after.id, (c, s) => {
          const back = mergeCharacters(x.after, x.before, c, s.hp.value);
          if (!back) stuck.push(c.name);
          return back ?? c;
        });
      next = await this.settled(next);
      this.changed(next);
      if (!!now.ffa !== !!next.ffa) this.partyChanged();
      return stuck.map((n) => `${n} has changed since, so check their sheet.`);
    });
  }

  async handle(me: Profile, m: string, parts: string[], b: any): Promise<unknown> {
    const [a, id, sub, subId] = parts;
    const dm = me.role === 'dm';
    if (a === 'table' && !id && m === 'GET') return this.view(me);
    if (a === 'table' && !id && m === 'POST') return this.player(me, b);
    if (a === 'table' && id === 'map' && m === 'GET') return this.map(me);
    if (a === 'table' && id === 'pic' && m === 'GET') return { image: this.picture(sub ?? '') };
    if (!dm) throw new HttpError(403, 'Only a DM can do that.');

    if (a === 'table' && id === 'settings') {
      if (m === 'GET')
        return {
          settings: this.saved.settings,
          token: this.saved.token,
          shown: this.saved.shown,
          join: this.saved.join,
          address: this.saved.address,
          suggested: process.env.PUBLIC_URL || this.usualAddress(),
          found: this.addresses(),
        };
      if (m === 'PUT') {
        const r = settingsSchema.safeParse({ ...this.saved.settings, ...b });
        if (!r.success) throw new HttpError(400, 'Unknown setting.');
        this.saved.settings = r.data;
        await this.save();
        this.tell('table');
        return { settings: r.data };
      }
    }
    if (a === 'table' && id === 'link' && m === 'POST') {
      if (b.off || b.renew || !this.saved.token) this.saved.token = b.off ? '' : newId() + newId();
      await this.save();
      if (b.off || b.renew) for (const l of this.listeners) if (!l.me) l.res.end();
      return { token: this.saved.token };
    }
    if (a === 'table' && id === 'invite' && m === 'POST') {
      if (b.address !== undefined) {
        const t = String(b.address).trim();
        let u: URL | undefined;
        try {
          u = t ? new URL(/^https?:\/\//i.test(t) ? t : `http://${t}`) : undefined;
        } catch {
          throw new HttpError(400, 'Write an address like http://192.168.0.10:8080.');
        }
        this.saved.address = u?.origin ?? '';
      }
      if (b.off) this.saved.join = '';
      else if (b.renew || !this.saved.join) this.saved.join = newCode();
      await this.save();
      return { join: this.saved.join, address: this.saved.address };
    }
    if (a === 'table' && id === 'ping' && m === 'POST') return this.ping(b);
    if (a === 'table' && id === 'show' && m === 'POST') {
      const to = b.id ? String(b.id) : null;
      if (to) {
        const e = this.fight(to);
        if (!e.running) {
          if (b.open && !e.map) throw new HttpError(409, 'There is no map to show yet.');
          // everyone at the table is there, ready to be placed
          const here = new Set(e.combatants.flatMap((c) => c.character ?? []));
          const more =
            b.open && e.place
              ? this.playing()
                  .filter((p) => p.edition === e.edition && !here.has(p.id))
                  .map((p) => p.id)
              : [];
          if (more.length) await this.run(to, { do: 'add-characters', ids: more });
          if (e.map && !!e.map.open !== !!b.open)
            await this.run(to, { do: 'map', map: { m: 'set', put: { open: !!b.open } } });
        }
      }
      const before = this.saved.shown;
      this.saved.shown = to;
      await this.save();
      if (to && before !== to) this.handedOut(undefined, this.fight(to));
      this.partyChanged();
      this.tell('table');
      this.tell('map', to ? { id: to } : {});
      this.tell('fight', {}, (l) => l.me?.role === 'dm');
      return { shown: this.saved.shown };
    }

    if (a === 'party') {
      if (m === 'GET')
        return {
          people: [...this.store.characters.values()]
            .filter((c) => c.build.done && !c.archived)
            .flatMap((c) => this.person(c.id) ?? []),
          away: this.saved.away,
        };
      if (id === 'away' && m === 'PUT') {
        this.saved.away = (Array.isArray(b.away) ? b.away : []).filter(
          (x: unknown) => typeof x === 'string' && this.store.characters.has(x),
        );
        await this.save();
        this.tell('party', {}, (l) => l.me?.role === 'dm');
        this.partyChanged();
        return { away: this.saved.away };
      }
      if (id === 'do' && m === 'POST') return this.party(b);
    }
    if (a === 'fights') {
      if (!id && m === 'GET')
        return [...this.store.encounters.values()].map((e) => {
          const people = this.cast(e);
          return {
            id: e.id,
            name: e.name,
            folder: e.folder,
            edition: e.edition,
            updated: e.updated,
            running: e.running,
            round: e.round,
            shown: this.saved.shown === e.id,
            ...(e.place ? { place: true } : {}),
            ...(e.map ? { map: `${e.map.cols} × ${e.map.rows}`, open: this.saved.shown === e.id && mapShown(e) } : {}),
            hard: howHard(e, people).word,
            who: [
              ...e.combatants.reduce((n, c) => {
                const k = c.character ? (people[c.character]?.name ?? c.name) : c.name;
                return n.set(k, (n.get(k) ?? 0) + 1);
              }, new Map<string, number>()),
            ].map(([k, n]) => (n > 1 ? `${n} × ${k}` : k)),
          };
        });
      if (!id && m === 'POST') {
        if (!EDITIONS.includes(b.edition) && !b.encounter && !b.copy)
          throw new HttpError(400, 'Choose an edition: 2014 or 2024.');
        const nid = newId();
        const from = b.copy ? this.fight(String(b.copy)) : b.encounter ? checkEncounter(b.encounter) : undefined;
        const at = new Date().toISOString();
        let e = from
          ? { ...from, id: nid, rev: 0, created: at, name: (b.copy ? `${from.name} (copy)` : from.name).slice(0, 200) }
          : {
              ...newEncounter(
                nid,
                String(b.name ?? '')
                  .trim()
                  .slice(0, 200) || (b.place ? 'New map' : 'New encounter'),
                b.edition,
              ),
              ...(b.place ? { place: true } : {}),
            };
        if (from) e = this.fresh(e, from, !!b.encounter);
        if (b.folder) e = { ...e, folder: String(b.folder).slice(0, 200) };
        await this.store.lock(`f/${nid}`, () => this.store.putEncounter(e));
        this.tell('fight', { id: nid }, (l) => l.me?.role === 'dm');
        return { id: nid };
      }
      this.fight(id);
      if (!sub && m === 'GET') return this.full(id);
      if (sub === 'map' && m === 'GET') {
        const e = this.fight(id);
        return { map: e.map ?? null, undo: this.past.get(id)?.at(-1)?.what ?? null };
      }
      if (!sub && m === 'DELETE') {
        await this.drop(id);
        return { ok: true };
      }
      if (sub === 'do' && m === 'POST') {
        const op = checkOp(b);
        const notes = await this.run(id, op);
        return op.do === 'map'
          ? { map: this.fight(id).map ?? null, undo: this.past.get(id)?.at(-1)?.what ?? null, notes }
          : this.full(id, notes);
      }
      if (sub === 'call' && m === 'POST') return this.full(id, await this.answerCall(id, b));
      if (sub === 'undo' && m === 'POST') return this.full(id, await this.undo(id));
      if (sub === 'suggestions' && m === 'POST') {
        const s = this.suggestions.get(id)?.find((x) => x.id === subId);
        if (!s) throw new HttpError(404, 'That suggestion was already answered.');
        this.suggestions.set(
          id,
          this.suggestions.get(id)!.filter((x) => x !== s),
        );
        const amount = b.answer === 'half' ? Math.floor((s.amount ?? 0) / 2) : (s.amount ?? 0);
        let notes: string[] = [];
        if (b.answer === 'full' || b.answer === 'half')
          notes = await this.run(
            id,
            s.kind === 'tag'
              ? { do: 'tag', ids: s.targets, text: s.text ?? '' }
              : { do: 'hp', ids: s.targets, kind: s.kind, amount, from: s.from },
          );
        this.changed(this.fight(id));
        return this.full(id, notes);
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  /** What a player may do from their own device. */
  private async player(me: Profile, b: any): Promise<unknown> {
    const e = this.shown();
    if (b.do === 'join') {
      if (!this.saved.join || String(b.code ?? '').toUpperCase() !== this.saved.join)
        throw new HttpError(403, 'This invitation no longer works. Scan the DM’s current QR code.');
      if (!e) throw new HttpError(409, 'The DM hasn’t opened a game yet. This page will show it when they do.');
      const c = this.store.characters.get(String(b.character));
      if (!c || c.ownerId !== me.id) throw new HttpError(403, 'That isn’t your character.');
      if (!c.build.done) throw new HttpError(400, `Finish making ${c.name || 'that character'} first.`);
      if (c.edition !== e.edition)
        throw new HttpError(400, `This game uses the ${e.edition} rules, and ${c.name} is a ${c.edition} character.`);
      if (!e.combatants.some((x) => x.character === c.id)) await this.run(e.id, { do: 'add-characters', ids: [c.id] });
      return this.map(me);
    }
    if (!e) throw new HttpError(400, 'There is no fight at the table right now.');
    if (b.do === 'map') {
      const op = checkOp({ do: 'map', map: b.map });
      if (op.do !== 'map' || !(PLAYER_OPS as readonly string[]).includes(op.map.m) || !('id' in op.map) || !op.map.id)
        throw new HttpError(403, 'Only the DM can do that.');
      const id = op.map.id;
      if (op.map.m === 'door' && op.map.to === 'locked') throw new HttpError(403, 'Only the DM can lock a door.');
      const c = e.combatants.find((x) => x.id === id);
      if (!c || !runBy(c, this.cast(e), me.id)) throw new HttpError(403, 'That isn’t your character.');
      const told = await this.run(
        e.id,
        op,
        (now) => {
          if (!mapShown(now)) throw new HttpError(409, 'The map isn’t open right now.');
          const moves = movesNow(now, now.map);
          if (moves === 'locked') throw new HttpError(409, 'The DM has paused movement.');
          if (moves === 'turns' && now.active !== id) throw new HttpError(409, 'It isn’t your turn.');
          if (now.map.strict) this.plainOnly(op.map, now.map, c);
        },
        true,
      );
      return { ...this.map(me), ...(told.length ? { said: told.join(' ') } : {}) };
    }
    if (b.do === 'vote') {
      const a = e.audience;
      if (!a || !e.running) throw new HttpError(409, 'There is nothing to choose right now.');
      if (!watchers(e, this.cast(e)).includes(me.id)) throw new HttpError(403, 'This is for those who are out.');
      const op = checkOp({ do: 'vote', by: me.id, vote: b.vote ?? null });
      if (op.do === 'vote' && op.vote) {
        const no = notNow(a, op.vote);
        if (no) throw new HttpError(409, no);
        if (op.vote.who && !this.view(me)?.combatants.some((c) => c.id === op.vote!.who))
          throw new HttpError(409, 'They aren’t in sight.');
      }
      await this.run(e.id, op);
      return { view: this.view(me) };
    }
    const target = e.combatants.find((c) => c.id === b.id);
    const own = (x = target) => {
      if (!x || !runBy(x, this.cast(e), me.id)) throw new HttpError(403, 'That isn’t your character.');
      return x;
    };
    if (b.do === 'initiative') {
      const c = own();
      const n = Math.trunc(Number(b.value));
      if (b.roll) await this.run(e.id, { do: 'roll-initiative', ids: [c.id] });
      else {
        if (!Number.isFinite(n) || Math.abs(n) > 99) throw new HttpError(400, 'Enter a number.');
        await this.run(e.id, { do: 'initiative', set: { [c.id]: n } });
      }
    } else if (b.do === 'end-turn') {
      const c = own();
      await this.run(e.id, { do: 'next' }, (now) => {
        if (!now.running || now.active !== c.id) throw new HttpError(409, 'It’s no longer your turn.');
        const no = stuck(now, this.cast(now));
        if (no) throw new HttpError(409, no);
      });
    } else if (b.do === 'use') {
      const c = own();
      const by = Number(b.by) > 0 ? 1 : -1;
      if (!c.block || !usesOf(c.block).some((u) => u.key === b.key)) throw new HttpError(400, 'That can’t be used up.');
      await this.run(e.id, { do: 'use', id: c.id, key: String(b.key), by });
    } else if (b.do === 'check') {
      const k = e.checks.find((x) => x.id === b.check);
      if (!k) throw new HttpError(409, 'That was already answered.');
      const c = own(e.combatants.find((x) => x.id === k.who));
      let kept = !!b.kept;
      let said = '';
      if (b.roll) {
        const bonus = this.person(c.character!)?.saves.con ?? 0;
        const r = d(20);
        kept = r + bonus >= k.dc;
        said = `Rolled ${r} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)} = ${r + bonus} against DC ${k.dc}: ${kept ? 'you keep' : 'you lose'} ${k.spell}.`;
      }
      await this.run(e.id, { do: 'check', id: k.id, kept });
      return { view: this.view(me), said };
    } else if (b.do === 'suggest') {
      const v = this.view(me);
      if (v?.out && !v.combatants.some((c) => c.block && c.mine))
        throw new HttpError(403, 'You’re out, so you can only watch.');
      if (!v?.suggest) throw new HttpError(403, 'The DM isn’t taking suggestions right now.');
      const targets = (Array.isArray(b.targets) ? b.targets : []).filter((t: unknown) =>
        v.combatants.some((c) => c.id === t),
      );
      const amount = Math.trunc(Number(b.amount));
      const kind = b.kind === 'tag' ? 'tag' : b.kind === 'heal' ? 'heal' : 'damage';
      const text = String(b.text ?? '')
        .trim()
        .slice(0, 200);
      if (!targets.length || (kind === 'tag' ? !text : !(amount > 0 && amount < 10_000)))
        throw new HttpError(400, 'Choose a target, and an amount or a condition.');
      const have = this.suggestions.get(e.id) ?? [];
      if (have.filter((x) => x.by === me.id).length >= 10)
        throw new HttpError(429, 'The DM still has ten of your suggestions to answer.');
      this.suggestions.set(e.id, [
        ...have,
        { id: newId(), from: me.name, by: me.id, targets, kind, ...(kind === 'tag' ? { text } : { amount }) },
      ]);
      this.changed(e);
    } else throw new HttpError(400, 'Unknown request.');
    return { view: this.view(me) };
  }

  /** The same change to one or more characters, in or out of a fight. */
  private async party(b: any) {
    const n = Math.max(0, Math.min(10_000, Math.trunc(Number(b.amount) || 0)));
    const cond = isCondition(String(b.condition ?? ''));
    const notes: string[] = [];
    const f: CharChange | undefined =
      b.do === 'damage'
        ? (c, s) => {
            const r = K.damage(c, s, n);
            if (r.concentration)
              notes.push(`${c.name}: Constitution save DC ${r.concentration} to keep ${c.play.concentration?.name}.`);
            else if (r.note) notes.push(`${c.name}: ${r.note}`);
            return r.c;
          }
        : b.do === 'heal'
          ? (c, s) => K.heal(c, s, n)
          : b.do === 'temp'
            ? (c) => K.gainTemp(c, n)
            : b.do === 'short'
              ? (c, s) => K.shortRest(c, s)
              : b.do === 'long'
                ? K.longRest
                : b.do === 'event'
                  ? (c, s) => K.newEvent(c, s, { heal: !!b.heal, clear: !!b.clear })
                  : b.do === 'inspiration'
                    ? (c) => ({ ...c, play: { ...c.play, inspiration: !!b.on } })
                    : b.do === 'condition' && cond
                      ? (c) => (c.play.conditions.includes(cond) === !!b.on ? c : K.toggleCondition(c, cond))
                      : b.do === 'exhaustion'
                        ? (c) => ({
                            ...c,
                            play: {
                              ...c.play,
                              exhaustion: Math.max(0, Math.min(6, c.play.exhaustion + (b.by > 0 ? 1 : -1))),
                            },
                          })
                        : undefined;
    if (!f || !Array.isArray(b.ids)) throw new HttpError(400, 'Unknown request.');
    for (const id of b.ids.slice(0, 200)) {
      await this.changePerson(String(id), f);
      const c = b.do === 'short' || b.do === 'long' ? this.store.characters.get(String(id)) : undefined;
      if (c)
        this.tell(
          'rest',
          { id: c.id, name: c.name || 'Your character', long: b.do === 'long' },
          (l) => l.me?.id === c.ownerId && l.me.role !== 'dm' && !l.ghost,
        );
    }
    return { notes };
  }
}
