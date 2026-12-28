/** Where entries come from: the books their source names, whichever way it is written, and the packs that hold them. */
import { PACK_LISTS, type Content, type Pack, type PackList } from './types.ts';

/** Short names of books, and what they stand for. */
const BOOKS: Record<string, string> = {
  DDB: 'D&D Beyond',
  PHB: 'Player’s Handbook',
  DMG: 'Dungeon Master’s Guide',
  MM: 'Monster Manual',
  BR: 'Basic Rules',
  EEPC: 'Elemental Evil Player’s Companion',
  SCAG: 'Sword Coast Adventurer’s Guide',
  VGtM: 'Volo’s Guide to Monsters',
  XGtE: 'Xanathar’s Guide to Everything',
  MToF: 'Mordenkainen’s Tome of Foes',
  TTP: 'The Tortle Package',
  GGtR: 'Guildmasters’ Guide to Ravnica',
  GoSM: 'Ghosts of Saltmarsh',
  AI: 'Acquisitions Incorporated',
  ERftLW: 'Eberron: Rising from the Last War',
  EGtW: 'Explorer’s Guide to Wildemount',
  MOoT: 'Mythic Odysseys of Theros',
  IDRotF: 'Icewind Dale: Rime of the Frostmaiden',
  TCoE: 'Tasha’s Cauldron of Everything',
  VRGtR: 'Van Richten’s Guide to Ravenloft',
  WBtW: 'The Wild Beyond the Witchlight',
  FToD: 'Fizban’s Treasury of Dragons',
  SaCoC: 'Strixhaven: A Curriculum of Chaos',
  MotM: 'Mordenkainen Presents: Monsters of the Multiverse',
  SCC: 'Strixhaven: A Curriculum of Chaos',
  AAG: 'Astral Adventurer’s Guide',
  DSotDQ: 'Dragonlance: Shadow of the Dragon Queen',
  BGG: 'Bigby Presents: Glory of the Giants',
  BMT: 'The Book of Many Things',
};
const ALSO: Record<string, string> = {
  'DND Beyond': 'DDB',
  'dndbeyond.com': 'DDB',
  CRB: 'PHB',
  EEPG: 'EEPC',
  EE: 'EEPC',
  GGR: 'GGtR',
  MTF: 'MToF',
  MPMM: 'MotM',
  TCE: 'TCoE',
  XGE: 'XGtE',
};
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/^the /, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const KNOWN = new Map<string, string>([
  ...Object.entries(BOOKS).flatMap(([k, n]): [string, string][] => [
    [plain(k), n],
    [plain(n), n],
  ]),
  ...Object.entries(ALSO).map(([k, b]): [string, string] => [plain(k), BOOKS[b]]),
]);
/** The books a source names. “PHB + TCoE, p. 24” is two of them; a name nobody knows is kept as it is. */
export function booksOf(source?: string): string[] {
  const s = (source ?? '').replace(/,?\s*\(?\b(?:pages?|pgs?\.?|pp?\.)\s*[\d–\-, ]+\)?/gi, '').trim();
  if (!s) return [];
  const whole = KNOWN.get(plain(s));
  if (whole) return [whole];
  const parts = s.split(/\s*[+/;,&]\s*/).filter(Boolean);
  // “Bonds & Blades” is one book: only split where every part is one of its own
  return parts.length > 1 && parts.every((p) => KNOWN.has(plain(p)))
    ? [...new Set(parts.map((p) => KNOWN.get(plain(p))!))]
    : [s];
}

type Named = { id: string; name: string; source?: string };
export interface Origin {
  /** the pack its version in the library comes from; a list of options can be filled by several */
  packs: string[];
  books: string[];
}
/** For every entry in the library: the packs and books it is from. */
export function origins(content: Content, packs: Pack[]): (l: PackList, id: string) => Origin {
  const from = new Map<string, string[]>();
  for (const p of packs)
    if (p.edition === content.edition)
      for (const l of PACK_LISTS)
        for (const e of (p[l] ?? []) as Named[]) {
          const k = `${l}/${e.id}`;
          // an option list grows with every pack; the DM’s own version takes its place, like everywhere else
          const adds = l === 'optionSets' && from.has(k) && !p.id.startsWith('homebrew-');
          from.set(k, adds ? [...from.get(k)!, p.id] : [p.id]);
        }
  const name = new Map(packs.map((p) => [p.id, p.name]));
  return (l, id) => {
    const e = (content[l] as Record<string, Named>)[id];
    const mine = from.get(`${l}/${id}`) ?? [];
    const books = booksOf(e?.source);
    return { packs: mine, books: books.length ? books : mine.map((p) => name.get(p)!) };
  };
}
