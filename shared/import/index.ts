/** The importer's front door: text in, drafts for review out. Never saves anything. */
import { mergePacks } from '../engine.ts';
import { missingSpells, spellFinder, spellPage } from '../spells.ts';
import { slug, title as titleCase } from '../util.ts';
import { PACK_LISTS, type Content, type Edition, type Pack } from '../types.ts';
import { detectFormat, fromHtml, fromMarkdown, fromText, parseCsv, type Block, type Format } from './blocks.ts';
import { convertKammerer, isKammerer } from './kammerer.ts';
import { setId } from './mechanics.ts';
import { fromImproved } from './monsters.ts';
import { fromRows, recognise, KIND_LIST, type Context, type Draft, type Kind, type Library } from './recognise.ts';

export type { Draft, Kind } from './recognise.ts';
export { KIND_LIST } from './recognise.ts';

export interface PageLink {
  url: string;
  label: string;
  kind?: Kind;
  /** already in the library, so reading it replaces what's there */ have?: string;
  /** something on this page can't be used without it */ needed?: boolean;
}
export interface ImportResult {
  /** pages this one relies on: its subclasses, its option lists */ links?: PageLink[];
  format: Format | 'json';
  drafts: Draft[];
  /** the file is a complete pack, which can be added without going through its entries */ whole?: Pick<
    Pack,
    'id' | 'name' | 'description' | 'license' | 'synced'
  >;
  /** things about the whole import */ notes: string[];
  extras?: Pick<Pack, 'optionSets' | 'buffs'>;
  title: string;
  /** the text as read, for the AI route */ plain?: string;
  guess?: Edition;
}
export interface ImportOptions {
  edition: Edition;
  hint?: Kind;
  url?: string;
  title?: string;
  filename?: string;
}

export const libraryOf = (c: Content): Library => ({
  items: Object.values(c.items),
  sets: new Map(Object.keys(c.optionSets).map((id) => [setId(id), id])),
  known: new Map(
    [
      ...Object.values(c.optionSets)
        .filter((x) => /fighting-style/.test(x.id))
        .flatMap((x) => x.options),
      ...Object.values(c.feats).filter((f) => f.category === 'fighting-style'),
    ]
      .filter((x) => x.effects)
      .map((x) => [x.id, x]),
  ),
  classes: Object.values(c.classes).map((def) => ({ id: def.id, name: def.name, def })),
  species: Object.values(c.species).map(({ id, name }) => ({ id, name })),
  spells: new Set(Object.keys(c.spells)),
});
/** "The Fathomless", "Fathomless" and "fathomless" are one subclass, as are "College of Valor" and "Valor". */
const core = (s: string) =>
  slug(s)
    .replace(/^(?:(?:path|college|circle|way|oath|school|order)-of-)?(?:the-)?/, '')
    .replace(/-(?:domain|magic|sorcery|patron)$/, '')
    .replace(/^banneret$/, 'purple-dragon-knight');
export function knownSubclass(c: Content, classId: string | undefined, name: string) {
  const exact = c.subclasses[slug(name)];
  // two classes have a Wild Magic
  if (exact && (!classId || exact.classId === classId)) return exact;
  return Object.values(c.subclasses).find(
    (s) => s.classId === classId && (core(s.name) === core(name) || core(s.id) === core(name)),
  );
}
const LISTS = Object.fromEntries(Object.entries(KIND_LIST).map(([k, l]) => [l, k])) as Record<string, Kind>;

/** Which edition the text seems to be from, to warn about mix-ups. */
function guessEdition(s: string, url = ''): Edition | undefined {
  if (/dnd2024|2024/i.test(url)) return '2024';
  if (/dnd5e\.wikidot/i.test(url)) return '2014';
  const new_ = (
    s.match(
      /\bLevel \d+: |\bBloodied\b|\bMagic action\b|\bWeapon Mastery\b|\bHit Point Die\b|\bOrigin Feat\b|\bEpic Boon\b|\bSpecies\b|\bCreature Type:/g,
    ) ?? []
  ).length;
  const old = (
    s.match(
      /\bat \d+(st|nd|rd|th) level\b|\b\d+(st|nd|rd|th)-level\b|\bAbility Score Increase\b|\bSubrace\b|\bHit Dice:/gi,
    ) ?? []
  ).length;
  if (new_ > old + 1) return '2024';
  if (old > new_ + 1) return '2014';
  return undefined;
}

export function toBlocks(text: string, format: Format): { title: string; blocks: Block[] } {
  if (format === 'html') return fromHtml(text);
  return { title: '', blocks: format === 'markdown' ? fromMarkdown(text) : fromText(text) };
}
export const plainText = (blocks: Block[]) =>
  blocks
    .map((b) =>
      b.t === 'h'
        ? `${'#'.repeat(b.level)} ${b.text}`
        : b.t === 'table'
          ? b.rows.map((r) => r.join(' | ')).join('\n')
          : `${b.t === 'li' ? '- ' : ''}${b.text}`,
    )
    .join('\n\n');

/** Wikidot addresses say what a page is: "fighter:champion", "spell:fireball", "background:sage". */
function fromAddress(url: string | undefined, library: Library): { title?: string; hint?: Kind } {
  let m: RegExpExecArray | null = null;
  try {
    const u = new URL(url ?? '');
    if (/(^|\.)wikidot\.com$/.test(u.hostname)) m = /^\/([\w-]+):([\w-]+)\/?$/.exec(u.pathname);
  } catch {
    /* not an address */
  }
  if (!m) {
    // "/blood-hunter": the page itself is named after its site, so the address is the better name
    try {
      const u = new URL(url ?? '');
      const only = /^\/([a-z][\w-]+)\/?$/.exec(u.pathname)?.[1];
      if (/(^|\.)wikidot\.com$/.test(u.hostname) && only) return { title: titleCase(only.replace(/-/g, ' ')) };
    } catch {
      /* not an address */
    }
    return {};
  }
  const name = titleCase(m[2].replace(/-/g, ' '));
  const cls = library.classes.find((c) => c.id === m![1]);
  if (cls) return { title: `${cls.name}: ${name}`, hint: 'subclass' };
  const kind = (
    {
      spell: 'spell',
      feat: 'feat',
      background: 'background',
      lineage: 'species',
      species: 'species',
      race: 'species',
    } as Record<string, Kind>
  )[m[1]];
  return { title: name, hint: kind };
}

/** Reads any supported input. Drafts the library already has are marked, so a bulk import doesn't replace them unasked. */
export function importText(text: string, content: Content, o: ImportOptions): ImportResult {
  const r = readText(text, content, o);
  // spells these entries name that nobody has yet: their pages are offered next
  const own = new Set(r.drafts.filter((d) => d.kind === 'spell').map((d) => d.entry.id));
  const lacking = missingSpells({
    ...content,
    classes: {},
    subclasses: {},
    species: {},
    subspecies: {},
    backgrounds: {},
    feats: {},
    optionSets: {},
    ...Object.fromEntries(
      (['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'feats', 'optionSets'] as const).map((l) => [
        l,
        Object.fromEntries(r.drafts.filter((d) => KIND_LIST[d.kind] === l).map((d) => [d.entry.id, d.entry])),
      ]),
    ),
  }).filter((s) => !own.has(s.id));
  if (lacking.length)
    r.links = [
      ...(r.links ?? []),
      ...lacking.map((s): PageLink => ({ url: spellPage(s.id, o.edition), label: s.name, kind: 'spell' })),
    ];
  const names = new Map<string, Map<string, string>>();
  const find = spellFinder(content.spells);
  for (const d of r.drafts) {
    const list = KIND_LIST[d.kind];
    // take the place of the version that's here, instead of standing next to it
    if (d.kind === 'subclass') {
      const e = d.entry as { id: string; name?: string; classId?: string };
      const was = e.name ? knownSubclass(content, e.classId, e.name) : undefined;
      if (was && was.id !== e.id && was.classId === e.classId) {
        e.id = was.id;
        e.name = was.name;
      }
    }
    // "Bigby's Hand" is the Arcane Hand of the free rules: one spell, not two
    if (d.kind === 'spell') {
      const was = find(d.entry.name ?? '');
      if (was) d.entry.id = was;
    }
    if (!names.has(list))
      names.set(
        list,
        new Map(
          Object.values(content[list as 'classes']).flatMap((e) => [
            [e.id, e.source ?? 'library'],
            [slug(e.name), e.source ?? 'library'],
          ]),
        ),
      );
    const have = names.get(list)!.get(d.entry.id) ?? names.get(list)!.get(slug(d.entry.name ?? ''));
    if (have) d.have = have;
  }
  return r;
}

function readText(text: string, content: Content, o: ImportOptions): ImportResult {
  const format = detectFormat(text, o.filename);
  const library = libraryOf(content);
  const ctx: Context = { edition: o.edition, hint: o.hint, url: o.url, title: o.title, library };
  if (format === 'json') {
    const data = JSON.parse(text);
    let pack: Pack;
    let notes: string[] = [];
    let whole: ImportResult['whole'];
    if (data?.format === 'loreforge.pack') {
      pack = data;
      if (pack.edition !== o.edition)
        return {
          format,
          drafts: [],
          notes: [
            `This pack is for the ${pack.edition} rules, but ${o.edition} was chosen. Switch the edition and import it again.`,
          ],
          title: pack.name,
          guess: pack.edition,
        };
      whole = {
        id: pack.id,
        name: pack.name,
        description: pack.description,
        license: pack.license,
        synced: pack.synced,
      };
    } else if (isKammerer(data)) {
      ({ pack, notes } = convertKammerer(data, { id: 'import', name: 'Import', edition: o.edition, known: content }));
      // built-in options are tested; keep them, and leave out his plain human, which repeats the species
      pack.optionSets = pack.optionSets
        ?.map((x) => ({
          ...x,
          options: x.options.filter((y) => !content.optionSets[x.id]?.options.some((z) => z.id === y.id)),
        }))
        .filter((x) => x.options.length);
      pack.subspecies = pack.subspecies?.filter((x) => x.id !== 'human-standard');
      if (o.edition === '2024')
        notes.unshift('Kammerer files are usually written for the 2014 rules. Check the edition.');
    } else if (data?.format === 'loreforge.game')
      return {
        format,
        drafts: [],
        notes: ['That is a game file. Add it under Game files, in the DM workshop.'],
        title: '',
      };
    else if (data?.format === 'loreforge.character')
      return {
        format,
        drafts: [],
        notes: ['That is a character, not content. Import it from the characters page.'],
        title: '',
      };
    else {
      const monsters = fromImproved(data);
      if (!monsters.length)
        return {
          format,
          drafts: [],
          notes: [
            'This JSON isn’t in a layout that’s recognised. Kammerer custom data, Improved Initiative creatures and Loreforge packs are supported.',
          ],
          title: '',
        };
      pack = {
        format: 'loreforge.pack',
        version: 1,
        id: 'import',
        name: 'Improved Initiative',
        edition: o.edition,
        monsters,
      };
      notes = [
        'These are the creatures from Improved Initiative. Player characters in the file are left out: make those here.',
      ];
    }
    const drafts: Draft[] = PACK_LISTS.flatMap((l) =>
      LISTS[l] && l !== 'optionSets'
        ? ((pack[l] ?? []) as { id: string; name: string }[]).map(
            (entry) => ({ kind: LISTS[l], entry, notes: [], sure: true }) as unknown as Draft,
          )
        : [],
    );
    return {
      format,
      drafts,
      whole,
      notes,
      extras: { optionSets: pack.optionSets, buffs: pack.buffs },
      title: pack.name,
      guess: undefined,
    };
  }
  const guess = guessEdition(text, o.url);
  const notes =
    guess && guess !== o.edition
      ? [`This looks like ${guess} material, but it’s being added to the ${o.edition} rules. Check before saving.`]
      : [];
  if (format === 'csv') {
    const drafts = fromRows(parseCsv(text), ctx);
    return {
      format,
      drafts,
      notes: drafts.length ? notes : [...notes, 'No rows with a name column were found.'],
      title: o.filename ?? 'Table',
      guess,
    };
  }
  const { title: found, blocks } = toBlocks(text, format);
  if (format !== 'html') ctx.lines = text.replace(/\r/g, '');
  const title = /^(d(ungeons )?(&|and|n) ?d(ragons)?)\s*(5e|5th edition)?\s*(\(?2024\)?)?$/i.test(found) ? '' : found;
  const where = fromAddress(o.url, library);
  // the page's own spelling when it has one, the address when the page only names its site
  const own = title.replace(/^.*:\s*/, '');
  ctx.title =
    o.title ||
    (where.title && slug(own) !== slug(where.title.replace(/^.*:\s*/, ''))
      ? where.title
      : where.title?.includes(': ')
        ? `${where.title.split(': ')[0]}: ${own}`
        : title);
  ctx.hint ??= where.hint;
  const list = format === 'html' && o.url ? spellLinks(text, o.url, content) : null;
  if (list)
    return {
      format,
      drafts: [],
      notes: [
        ...notes,
        list.length
          ? `This page lists spells. ${list.length} of them ${list.length === 1 ? 'isn’t' : 'aren’t'} in your library yet: tick the ones you want below.`
          : 'This page lists spells, and your library has all of them.',
      ],
      title: `${where.title ?? 'Wiki'} spells`.replace(/spells spells/i, 'spells'),
      guess,
      links: list,
    };
  const drafts = recognise(blocks, ctx);
  // the same id twice in one import: keep the fuller one
  const best = new Map<string, Draft>();
  for (const d of drafts) {
    const k = `${d.kind}/${d.entry.id}`;
    const have = best.get(k);
    if (!have || JSON.stringify(d.entry).length > JSON.stringify(have.entry).length) best.set(k, d);
  }
  for (const d of best.values())
    if (!d.entry.id) {
      d.notes.unshift('It needs a name.');
      d.sure = false;
    }
  return {
    format,
    drafts: [...best.values()],
    notes: best.size
      ? notes
      : [...notes, 'Nothing recognisable was found. Try choosing what it is, or paste just the part you need.'],
    title:
      (best.size === 1 && best.values().next().value!.entry.name) ||
      ctx.title ||
      (best.values().next().value?.entry.name ?? 'Import'),
    plain: plainText(blocks),
    guess,
    links:
      format === 'html' && o.url
        ? linksOf(
            text,
            o.url,
            content,
            new Set([...JSON.stringify([...best.values()]).matchAll(/\"from\":\"([\w-]+)\"/g)].map((m) => m[1])),
          )
        : undefined,
  };
}

/** A wiki's list of spells ("/spells:warlock"): the ones the library doesn't have. */
function spellLinks(html: string, from: string, content: Content): PageLink[] | null {
  const here = new URL(from);
  if (!/(^|\.)wikidot\.com$/.test(here.hostname) || !/^\/spells(:[\w-]+)?\/?$/.test(here.pathname)) return null;
  const find = spellFinder(content.spells);
  const out = new Map<string, PageLink>();
  for (const m of html.matchAll(/<a\s[^>]*href="([^"#]*\/spell:([\w-]+))"[^>]*>([^<]{2,80})</gi))
    if (!find(m[2]) && !find(m[3]) && !/\bUA\b|\(HB\)/.test(m[3]))
      out.set(m[2], { url: `${here.protocol}//${here.hostname}/spell:${m[2]}`, label: m[3].trim(), kind: 'spell' });
  return out.size || /\/spell:/.test(html) ? [...out.values()] : null;
}
/** Links from a class page to its own sub-pages: "/blood-hunter:lycan". */
function linksOf(html: string, from: string, content: Content, wanted: Set<string>): PageLink[] {
  const here = new URL(from);
  const page = /^\/([\w-]+)\/?$/.exec(here.pathname)?.[1];
  if (!page) return [];
  const out = new Map<string, PageLink>();
  for (const m of html.matchAll(/<a\s[^>]*href="([^"#]+)"[^>]*>([^<]{2,80})</gi)) {
    let u: URL;
    try {
      u = new URL(m[1], here);
    } catch {
      continue;
    }
    const id = new RegExp(`^/${page}:([\\w-]+)$`).exec(u.pathname)?.[1];
    if (u.hostname !== here.hostname || !id || out.has(u.pathname)) continue;
    const label = m[2].trim();
    const list = setId(label);
    const have =
      knownSubclass(content, content.classes[page] ? page : undefined, id)?.id ??
      (content.optionSets[list] ? list : undefined);
    out.set(u.pathname, {
      url: `https://${u.hostname}${u.pathname}`,
      label,
      ...(wanted.has(list) || content.optionSets[list] ? { kind: 'options' as Kind } : {}),
      ...(have ? { have } : {}),
      ...(wanted.has(list) && !content.optionSets[list] ? { needed: true } : {}),
    });
  }
  // the ones that are here already first, so a long page doesn't push them off the end
  return [...out.values()].sort((a, b) => Number(!!b.have) - Number(!!a.have)).slice(0, 40);
}
export { mergePacks };
