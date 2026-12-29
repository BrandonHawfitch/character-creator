/** A game file: maps, encounters, characters, content, documents and everything else a game needs, with the pictures, in one file. */
import type { Kept, PackDiff, Touch } from './connect.ts';
import type { Encounter, TableSettings } from './fight/index.ts';
import type { Kit } from './kits.ts';
import { picturesIn } from './markdown.ts';
import type { Post, Tools } from './posts.ts';
import type { Scene } from './stage.ts';
import type { Supply } from './supplies.ts';
import type { Rules, Trial } from './tourney.ts';
import { type Character, type Edition, type Pack, PACK_LISTS } from './types.ts';
import { slug } from './util.ts';

/** The parts of a game file, in the order they are listed and added: what others point to comes first. */
export const PARTS = {
  packs: 'Library content',
  characters: 'Characters',
  supplies: 'Shops and supplies',
  encounters: 'Maps and encounters',
  kits: 'Parts lists',
  docs: 'Handbook',
  tourney: 'Tournament',
  scenes: 'Scenes for the table',
  kept: 'Messages kept for later',
  settings: 'Settings',
} as const;
export type Part = keyof typeof PARTS;
export const ALL_PARTS = Object.keys(PARTS) as Part[];

/** A picture inside the file, as base64. */
type Inside = string;
export type EncounterFile = Encounter & {
  /** the map's picture: cut into squares, and whole for lining it up again */ picture?: {
    squares: Inside;
    source?: Inside;
  };
};
export interface Program {
  name: string;
  rules: Rules;
  trials: Pick<Trial, 'id' | 'name' | 'text' | 'games' | 'secret'>[];
}
export interface GameFile {
  format: 'loreforge.game';
  version: 1;
  name: string;
  made: string;
  /** one content pack by itself, known by the pack's id: nothing else of the same name goes with it */ solo?: true;
  /** names of the profiles the characters belong to, to find the same players elsewhere */
  people?: Record<string, string>;
  packs?: Pack[];
  characters?: Character[];
  encounters?: EncounterFile[];
  /** closed, and nobody has taken anything yet */ supplies?: Supply[];
  kits?: Kit[];
  docs?: { title: string; text: string; file?: string }[];
  /** the pictures in those documents, by file name */ pictures?: Record<string, Inside>;
  /** the program and its rules: not who takes part, nor any votes or results */ tourney?: Program;
  scenes?: (Scene & { picture?: Inside })[];
  /** votes, questions, handouts and so on that weren't sent yet */
  kept?: (Pick<Post, 'tool' | 'text' | 'title' | 'options'> & { id: string; picture?: Inside })[];
  settings?: { table: TableSettings; tools: Tools };
  /** things an earlier version of this game had and this one doesn't: adding this one takes them away */
  retired?: { part: Part; id: string; name: string }[];
}

export interface Row {
  part: Part;
  id: string;
  name: string;
  edition?: Edition;
  /** what is in it, in a few words */ note?: string;
}
export const keyOf = (r: Pick<Row, 'part' | 'id'>) => `${r.part}/${r.id}`;
/** Whether a row is already in the app it is added to: what it would replace, or why it can't be added now. */
export type State = { to?: string; busy?: string; adds?: boolean };

/** What a file would do to one thing here. */
export interface PlanRow extends Row {
  /** `same`: the file has what it had last time, so the one here stays as it is */
  is: 'new' | 'changed' | 'same' | 'blocked';
  /** the one here */ to?: string;
  /** changed here since it was added */ touched?: boolean;
  /** in use: why, or for one that is blocked, why it can't be added */ busy?: string;
  /** library content that changes: which entries */ diff?: PackDiff;
  /** left out of the file, but kept because characters have them */ kept?: Kept[];
}
/** Another pack here that has some of the same entries. */
export interface Other {
  id: string;
  name: string;
  /** the entries they share, by name, where the two differ */ names: string[];
  /** the file has everything that is in it, so it goes */ whole: boolean;
}
/** An entry that was edited by hand here, and that the file has a new version of. */
export interface Edited {
  /** edition/list/id */ key: string;
  name: string;
}
/** What replacing a whole game with the one in a file comes to. */
export interface Plan {
  /** to say yes to this very file without sending it again */ ticket: string;
  id: string;
  name: string;
  made: string;
  /** the version that is here */ had?: { made: string; added: string };
  rows: PlanRow[];
  /** here from an earlier version, and no longer in the game */
  gone: (Row & { touched?: boolean; busy?: string; kept?: Kept[] })[];
  /** what it does to the characters here */ people: Touch[];
  /** how many characters and encounters of other campaigns it changes as well */ elsewhere?: number;
  /** prepared encounters whose creatures are brought up to date */ fights: string[];
  others: Other[];
  edited: Edited[];
  /** a tournament with results, which starts over */ results?: boolean;
}
/** A game that was added from a file. */
export interface Installed {
  id: string;
  name: string;
  made: string;
  added: string;
  count: number;
  /** the last change to it can be taken back: when it was, and whether it removed the whole game or first added it */
  undo?: { at: string; removed?: boolean; first?: boolean };
}
export const gameId = (f: GameFile) =>
  f.solo && f.packs?.length === 1
    ? `pack-${slug(String(f.packs[0]?.id))}`
    : slug(String(f.name)).slice(0, 60) || 'game';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const LISTED: Partial<Record<(typeof PACK_LISTS)[number], [string, string]>> = {
  classes: ['class', 'classes'],
  subclasses: ['subclass', 'subclasses'],
  species: ['species', 'species'],
  subspecies: ['subspecies', 'subspecies'],
  backgrounds: ['background', 'backgrounds'],
  feats: ['feat', 'feats'],
  spells: ['spell', 'spells'],
  items: ['item', 'items'],
  monsters: ['monster', 'monsters'],
};
export const docId = (d: { title: string; file?: string }) => d.file ?? d.title;

/** Everything in a file, one row each. */
export function rowsOf(f: GameFile): Row[] {
  return [
    ...(f.packs ?? []).map((p): Row => {
      const all = PACK_LISTS.flatMap((l) => (p[l]?.length ? [[l, p[l]!.length] as const] : []));
      const named = all.flatMap(([l, n]) => (LISTED[l] ? [count(n, ...LISTED[l]!)] : []));
      const rest = all.reduce((n, [l, k]) => n + (LISTED[l] ? 0 : k), 0);
      return {
        part: 'packs',
        id: p.id,
        name: p.name,
        edition: p.edition,
        note: [...named, ...(rest ? [count(rest, 'other entry', 'other entries')] : [])].join(', '),
      };
    }),
    ...(f.characters ?? []).map((c): Row => {
      const owner = f.people?.[c.ownerId];
      return {
        part: 'characters',
        id: c.id,
        name: c.name || 'Unnamed',
        edition: c.edition,
        note: [c.build.levels.length ? `Level ${c.build.levels.length}` : 'No class', ...(owner ? [owner] : [])].join(
          ', ',
        ),
      };
    }),
    ...(f.supplies ?? []).map((s): Row => ({
      part: 'supplies',
      id: s.id,
      name: s.name,
      edition: s.edition,
      note: `${s.kind === 'shop' ? 'Shop' : 'Free supply'}, ${count(s.wares.length, 'item')}`,
    })),
    ...(f.encounters ?? []).map((e): Row => {
      return {
        part: 'encounters',
        id: e.id,
        name: e.name,
        edition: e.edition,
        note: [
          e.map ? `Map of ${e.map.cols} × ${e.map.rows}${e.map.image ? ' with a picture' : ''}` : 'No map',
          ...(e.combatants.length ? [count(e.combatants.length, 'creature')] : []),
        ].join(', '),
      };
    }),
    ...(f.kits ?? []).map((k): Row => ({ part: 'kits', id: k.name, name: k.name })),
    ...(f.docs ?? []).map((d): Row => {
      const n = new Set(picturesIn(d.text).filter((x) => f.pictures?.[x])).size;
      return { part: 'docs', id: docId(d), name: d.title, note: n ? count(n, 'picture') : undefined };
    }),
    ...(f.tourney
      ? [
          {
            part: 'tourney' as const,
            id: 'program',
            name: f.tourney.name,
            note: `${count(f.tourney.trials.length, 'round')} and the points`,
          },
        ]
      : []),
    ...(f.scenes ?? []).map((s): Row => ({ part: 'scenes', id: s.id, name: s.name || 'Scene' })),
    ...(f.kept ?? []).map((p): Row => ({ part: 'kept', id: p.id, name: p.title || p.text.slice(0, 80) || 'Picture' })),
    ...(f.settings
      ? [{ part: 'settings' as const, id: 'table', name: 'Table settings', note: 'And which table tools are on' }]
      : []),
  ];
}

/** The same file with only the chosen rows, and only the pictures those need. */
export function only(f: GameFile, pick: ReadonlySet<string>): GameFile {
  const has = (part: Part, id: string) => pick.has(keyOf({ part, id }));
  const some = <T>(l: T[] | undefined, part: Part, id: (x: T) => string) => {
    const kept = l?.filter((x) => has(part, id(x)));
    return kept?.length ? kept : undefined;
  };
  const docs = some(f.docs, 'docs', docId);
  const wanted = new Set(docs?.flatMap((d) => picturesIn(d.text)));
  const pictures = Object.entries(f.pictures ?? {}).filter(([k]) => wanted.has(k));
  const out: GameFile = {
    format: f.format,
    version: f.version,
    name: f.name,
    made: f.made,
    people: f.people,
    packs: some(f.packs, 'packs', (x) => x.id),
    characters: some(f.characters, 'characters', (x) => x.id),
    encounters: some(f.encounters, 'encounters', (x) => x.id),
    supplies: some(f.supplies, 'supplies', (x) => x.id),
    kits: some(f.kits, 'kits', (x) => x.name),
    docs,
    pictures: pictures.length ? Object.fromEntries(pictures) : undefined,
    tourney: has('tourney', 'program') ? f.tourney : undefined,
    scenes: some(f.scenes, 'scenes', (x) => x.id),
    kept: some(f.kept, 'kept', (x) => x.id),
    settings: has('settings', 'table') ? f.settings : undefined,
  };
  return JSON.parse(JSON.stringify(out));
}

/** Whether a text is a content pack or game file made by this app, without reading all of it. */
export const isOurs = (text: string) =>
  /^\s*\{/.test(text) && /"format"\s*:\s*"loreforge\.(game|pack)"/.test(text.slice(0, 2000));
/** One pack of content, to be handled like a game that has nothing else. */
export const gameOf = (p: Pack, made = p.synced ?? new Date().toISOString()): GameFile => ({
  format: 'loreforge.game',
  version: 1,
  name: String(p.name || p.id),
  made,
  solo: true,
  packs: [p],
});
/** Reads a game file, or a content pack, far enough to list it. The server checks everything in it again. */
export function readGame(text: string, name = 'That file', made?: string): GameFile {
  let f: GameFile;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error(`${name} isn’t JSON.`);
  }
  const what = (f as { format?: string } | null)?.format;
  if (what === 'loreforge.pack') f = gameOf(f as unknown as Pack, made);
  else if (what !== 'loreforge.game')
    throw new Error(
      what === 'loreforge.encounter'
        ? `${name} is a single encounter. Import it under DM screen > Encounters.`
        : what === 'loreforge.character'
          ? `${name} is a single character. Import it under Characters.`
          : `${name} isn’t a game file from this app.`,
    );
  if (f.version !== 1) throw new Error(`${name} was made by a newer version of the app. Update this one first.`);
  try {
    rowsOf(f);
  } catch {
    throw new Error(`${name} is damaged.`);
  }
  return f;
}
