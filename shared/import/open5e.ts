/**
 * Turns one book from Open5e (api.open5e.com, openly licensed content) into a content pack.
 * What Open5e states as data is used as is; what a feature does is read from its text, by the importer's own readers.
 */
import { mergePacks, toolName, toolsIn } from '../engine.ts';
import { modOf } from '../monsters.ts';
import { checkPack } from '../schema.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  PACK_LISTS,
  SKILLS,
  type Ability,
  type Background,
  type Choice,
  type Content,
  type Effect,
  type Feat,
  type Feature,
  type Item,
  type Monster,
  type Pack,
  type PackList,
  type Power,
  type Species,
  type Spell,
  type Spellcasting,
  type Subclass,
  type Subspecies,
} from '../types.ts';
import { slug, stepFormula } from '../util.ts';
import { fromMarkdown, type Block } from './blocks.ts';
import { dropLead, inferEffects, sentencesOf, type Terms } from './effects.ts';
import { parseGear } from './gear.ts';
import { libraryOf } from './index.ts';
import { bodyText, interpret, strip } from './mechanics.ts';
import { type Context, featDraft, itemDraft, skillsIn, speciesDraft, spellDraft, termsOf } from './recognise.ts';

type Any = Record<string, any>;
/** What is fetched for a book, and the list it fills. */
export const O5E_KINDS = {
  classes: 'subclasses',
  species: 'species',
  backgrounds: 'backgrounds',
  feats: 'feats',
  spells: 'spells',
  magicitems: 'items',
  creatures: 'monsters',
} as const satisfies Record<string, PackList>;
export type O5eKind = keyof typeof O5E_KINDS;
export type O5eData = Partial<Record<O5eKind, Any[]>> & {
  /** class lists by spell name, from the older API: the newer one has lost most of them */ spellClasses?: Record<
    string,
    string[]
  >;
  /** what monsters can do, by name, from the older API: one book has lost it in the newer one */ oldMonsters?: Record<
    string,
    Any
  >;
};
export interface O5eDocument {
  key: string;
  name: string;
  publisher?: { name: string };
  gamesystem?: { key: string; name: string };
  licenses?: { key: string; name: string }[];
  author?: string;
  permalink?: string;
  desc?: string;
  publication_date?: string;
}

export const packIdOf = (key: string) => `open5e-${slug(key)}`;
/** Only subclasses of the core classes fit: Black Flag and Level Up have classes of their own, built differently. */
export const coreParent = (parent: unknown) => /^srd_([a-z]+)$/.exec(String(parent ?? ''))?.[1];
/** Open5e's key names the book as well, so an entry keeps its id for good and never replaces one from elsewhere. */
const idOf = (key: string) => {
  const core = /^srd_(.+)$/.exec(key);
  return core ? core[1] : slug(key.replace(/_/g, '-'));
};

/** Emphasis goes, bold and tables stay. */
export const clean = (s: unknown): string =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\*\*_(.+?)_\*\*/g, '**$1**')
    .replace(/\*\*\*/g, '**')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(?<![\w*])\*(?![\s*])([^*\n]+?)\*(?![\w*])/g, '$1')
    .replace(/(?<!\w)_(?!\s)([^_\n]+?)_(?!\w)/g, '$1')
    // some tables lost the first bar of their heading row
    .replace(/^([^|\n]+\|.*)\n(?=\s*\|[\s:|-]+\|)/gm, '| $1\n')
    .trim();
const blocksOf = (s: unknown): Block[] => fromMarkdown(clean(s));
const prose = (s: unknown) => bodyText(blocksOf(s)).trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const short = (s: string, n = 200) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const tidy = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const spellOut = (v: Any | undefined) =>
  Object.entries(v ?? {}).flatMap(([k, n]): [Ability, number][] => {
    const a = ABILITIES.find((x) => ABILITY_NAMES[x].toLowerCase() === k);
    return a && typeof n === 'number' ? [[a, n]] : [];
  });

/** Words that make a benefit temporary or conditional. */
const SOMETIMES =
  /\b(?:while|when(?:ever)?|until|(?<!as )if|unless|during|except|instead|temporar\w+|for (?:up to )?(?:\d+|an?|one|ten) (?:minutes?|hours?|rounds?)|as an? (?:bonus )?action|as a reaction|(?:use|using|take) (?:an?|your) (?:bonus )?(?:action|reaction)|choose|chosen|expend|spend|once per|for each|on your (?:first|next)|the (?:target|wielder)|that creature)\b/i;
const LASTS =
  /\b(?:for|lasts?(?: for)?) (?:up to )?(?:\d+|one|an?|ten) (?:minutes?|hours?|rounds?)\b|\bbenefits? lasts?\b/i;
const PICK =
  /\b(?:choose|select|pick|gain|adopt|manifest)\b[^.]*\b(?:one|two|either)\b[^.]*\b(?:following|below)\b|\b(?:choose|select|pick) (?:one|two|which)\b/i;
const WORN =
  /^(?:while|when) (?:you(?:'re|’re| are)? )?(?:wear|wearing|hold|holding|carrying|attuned to|bearing|wielding)[^,]*,\s*/i;
/**
 * An import is reviewed by a person; a synced book isn't. So a bonus is only applied all the time when a sentence says so
 * without conditions. The rest stays in the text, where the player and the DM can read it.
 */
export function certain(
  name: string,
  text: string,
  effects: Effect[] | undefined,
  o: { terms?: Terms; item?: boolean } = {},
): Effect[] | undefined {
  if (!effects?.length) return undefined;
  const all = sentencesOf(text);
  // what follows "for 1 minute, you gain the following" belongs to that minute
  const end = all.findIndex((s) => LASTS.test(s) || PICK.test(s));
  const plain = all
    .slice(0, end < 0 ? undefined : end)
    .map((s) => dropLead(o.item ? s.replace(WORN, '') : s))
    .filter(
      (s) =>
        !SOMETIMES.test(s) &&
        !(/\b(?:friendly|other|each) creatures?\b|\ballies\b/i.test(s) && !/\byou and\b/i.test(s)),
    );
  const sure = new Set(
    inferEffects(name, plain.join('\n'), { always: true, terms: o.terms }).effects.map((e) =>
      JSON.stringify({ ...e, note: undefined }),
    ),
  );
  const out = effects.flatMap((e): Effect[] => {
    if ('when' in e && e.when) return [e];
    if (['spell', 'attacks', 'ability', 'unarmed'].includes(e.type) || (e.type === 'proficiency' && !o.item))
      return [e];
    if (e.type === 'bonus' && e.target.endsWith('.this'))
      return all.some((s) => s.includes(e.value.replace(/^'(\d+d\d+).*$/, '$1')) && /\b(?:while|if|until)\b/i.test(s))
        ? []
        : [e];
    // "+1 to attack rolls made with this wand" isn't a bonus to every attack
    if (
      o.item &&
      e.type === 'bonus' &&
      /^(?:attack|damage)/.test(e.target) &&
      /(?:made with|with (?:this|the|it)\b)/i.test(plain.join(' '))
    )
      return [];
    if (e.type === 'advantage') {
      // with a limit it's shown as a reminder, as long as it's the character's own
      if (e.note)
        return all.some(
          (s) =>
            s.includes(e.note!.slice(0, 24)) &&
            /\byou(?:rself)?\b[^.;]*\b(?:have|has|gain|make|with)\b[^.;]*advantage/i.test(s) &&
            !/\b(?:creatures?|targets?|they|it|enem(?:y|ies)|foes?|attackers?|others?) (?:has|have|makes?|gains?)\b[^.;]*advantage/i.test(
              s,
            ),
        )
          ? [e]
          : [];
      // "advantage on saving throws triggered by …": say what it's limited to
      const s = plain.find((x) =>
        inferEffects(name, x, { always: true }).effects.some((y) => y.type === 'advantage' && y.on === e.on && !y.note),
      );
      if (!s || !sure.has(JSON.stringify(e))) return [];
      if (/death saving throws/i.test(s) && e.on === 'save') return [{ ...e, on: 'death' }];
      const rest =
        /advantage on (?:(?!advantage).)*?(?:saving throws|checks|attack rolls|initiative(?: rolls)?)\s+(?!and\b)([a-z][^.]*)/i.exec(
          s,
        )?.[1];
      return [rest && !/^rolls\b/i.test(rest) ? { ...e, note: rest.trim() } : e];
    }
    return sure.has(JSON.stringify(e)) ? [e] : [];
  });
  return out.length ? out : undefined;
}
const sureOf = <T extends { name: string; text: string; effects?: Effect[] }>(
  x: T,
  o?: { terms?: Terms; item?: boolean },
): T => {
  const { effects, ...rest } = x;
  const e = certain(x.name, x.text, effects, o);
  return (e ? { ...rest, effects: e } : rest) as T;
};

export interface Converted {
  pack: Pack;
  /** entries that couldn't be used, and why */ skipped: string[];
  /** things a DM may want to know */ notes: string[];
}

/** library: everything else in the edition, without this book's own pack. */
export function convertBook(doc: O5eDocument, data: O5eData, library: Content): Converted {
  const source = doc.name;
  const notes: string[] = [];
  const out: Pack = {
    format: 'loreforge.pack',
    version: 1,
    id: packIdOf(doc.key),
    name: doc.name,
    edition: '2014',
    description: short(clean(doc.desc), 5000) || undefined,
    license:
      `${[doc.name, doc.author && `by ${doc.author}`].filter(Boolean).join(' ')}. ${doc.publisher?.name ?? 'Open5e'}. ${(doc.licenses ?? []).map((l) => l.name).join('; ') || 'Open license'}. ${doc.permalink ?? ''} Structured data from Open5e (open5e.com); mechanics were added.`.slice(
        0,
        5000,
      ),
  };
  const wrap = <T>(list: Any[] | undefined, one: (x: Any) => T | null): T[] =>
    (list ?? []).flatMap((x) => {
      const e = one(x);
      return e ? [e] : [];
    });

  // spells first: subclasses, species and items point at them
  out.spells = wrap(data.spells, (x) => spell(x, source, data.spellClasses ?? {}, library));
  const listless = out.spells.filter((s) => !s.classes.length).length;
  if (listless)
    notes.push(
      `${listless} ${listless === 1 ? 'spell has' : 'spells have'} no class list at the source, so no class can pick ${listless === 1 ? 'it' : 'them'} until you add one.`,
    );
  const withSpells = mergePacks('2014', [{ ...out, spells: out.spells }]);
  const byName = new Map<string, string>();
  for (const s of [...Object.values(library.spells), ...Object.values(withSpells.spells)])
    byName.set(slug(s.name), s.id);
  const spellId = (n: string) => {
    const k = slug(n);
    return library.spells[k] ? k : byName.get(k);
  };

  // the readers look names up by their plain id, so they are given those and corrected afterwards
  const lib = { ...libraryOf(library), spells: new Set([...Object.keys(library.spells), ...byName.keys()]) };
  const ctx: Context = { edition: '2014', library: lib };
  const fix = <T>(x: T): T => {
    if (Array.isArray(x)) return x.map(fix) as T;
    if (!x || typeof x !== 'object') return x;
    const o = Object.fromEntries(
      Object.entries(x).map(([k, v]) => [k, k === 'spell' && typeof v === 'string' ? (spellId(v) ?? v) : fix(v)]),
    ) as Any;
    // nobody reviews these one by one: a choice from a list that isn't in the library could never be made
    if (Array.isArray(o.choices)) {
      o.choices = o.choices.filter(
        (c: Choice) => !(c.kind === 'option' && typeof c.from === 'string' && !library.optionSets[c.from]),
      );
      if (!o.choices.length) delete o.choices;
    }
    return o as T;
  };

  out.subclasses = fix(wrap(data.classes, (x) => subclass(x, source, library, lib, spellId)));
  const outside = (data.classes ?? []).filter((x) => !coreParent(x.subclass_of?.key)).length;
  if (outside)
    notes.push(
      `${outside === 1 ? '1 class or subclass was' : `${outside} classes and subclasses were`} left out: they’re written for a different version of the classes.`,
    );
  const kin = wrap<Species | Subspecies>(data.species, (x) => {
    const parent =
      typeof x.subspecies_of === 'string'
        ? idOf(x.subspecies_of)
        : x.subspecies_of?.key
          ? idOf(x.subspecies_of.key)
          : undefined;
    const blocks: Block[] = (x.traits as Any[]).map((t) => ({
      t: 'p',
      text: `**${t.name}.** ${prose(t.desc).replace(new RegExp(`^\\*\\*${t.name.replace(/[^\w ]/g, '.')}[.:]?\\*\\*[.:]?\\s*`, 'i'), '')}`,
    }));
    const e = speciesDraft(x.name, blocks, ctx, parent).entry as Species | Subspecies;
    const wait = e.features.find((f) => f.id === `${slug(x.name)}-choices`);
    if (wait) wait.id = `${idOf(x.key)}-choices`;
    return { ...e, features: e.features.map((f) => sureOf(f)), id: idOf(x.key), text: prose(x.desc), source };
  });
  out.species = fix(kin.filter((x): x is Species => !('speciesId' in x)));
  out.subspecies = fix(kin.filter((x): x is Subspecies => 'speciesId' in x));
  out.backgrounds = wrap(data.backgrounds, (x) => background(x, source, doc.gamesystem?.key === 'a5e', library));
  out.feats = fix(
    wrap(data.feats, (x) => {
      const b: Block[] = [
        ...(x.prerequisite
          ? [{ t: 'p' as const, text: `Prerequisite: ${clean(x.prerequisite).replace(/^prerequisites?:?\s*/i, '')}` }]
          : []),
        ...blocksOf(x.desc),
        ...(x.benefits as Any[]).filter((y) => y.desc?.trim()).map((y): Block => ({ t: 'li', text: prose(y.desc) })),
      ];
      const e = featDraft(x.name, b, ctx).entry as Feat;
      return { ...sureOf(e), id: idOf(x.key), ...(e.prereqText ? { prereqText: short(e.prereqText) } : {}), source };
    }),
  );
  out.items = fix(wrap(data.magicitems, (x) => item(x, source, ctx, library)));
  out.monsters = wrap(data.creatures, (x) => monster(x, source, data.oldMonsters?.[slug(x.name)]));

  // one entry the format can't hold shouldn't cost the whole book
  const skipped: string[] = [];
  for (const l of PACK_LISTS) {
    const list = out[l] as { id: string; name: string }[] | undefined;
    if (!list) continue;
    const seen = new Set<string>();
    const good = list.filter((e) => {
      if (seen.has(e.id)) return false;
      seen.add(e.id);
      try {
        checkPack({ format: 'loreforge.pack', version: 1, id: 'one', name: 'One', edition: '2014', [l]: [e] });
        return true;
      } catch (err) {
        skipped.push(`${e.name}: ${(err as Error).message.replace(/^That content isn’t valid\. /, '')}`);
        return false;
      }
    });
    if (good.length) (out as Any)[l] = good;
    else delete out[l];
  }
  return { pack: checkPack(out), skipped, notes };
}

// ---------------------------------------------------------------- spells

const TIMES: Record<string, string> = {
  action: '1 action',
  'bonus-action': '1 bonus action',
  reaction: '1 reaction',
  turn: '1 turn',
  round: '1 round',
};
function spell(x: Any, source: string, lists: Record<string, string[]>, library: Content): Spell {
  const text = prose(x.desc);
  const higher = prose(x.higher_level) || undefined;
  const level = Number(x.level) || 0;
  // dice, healing and how they grow are read from the text; everything else is given
  const read = spellDraft(
    x.name,
    [
      {
        t: 'p',
        text: level ? `Level ${level} ${x.school?.name ?? 'Evocation'}` : `${x.school?.name ?? 'Evocation'} cantrip`,
      },
      { t: 'p', text },
      ...(higher ? [{ t: 'p' as const, text: `**At Higher Levels.** ${higher}` }] : []),
    ],
    {
      edition: '2014',
      library: { classes: [], species: [], spells: new Set(), items: [], sets: new Map(), known: new Map() },
    },
  ).entry as Spell;
  const known = (x.classes as Any[]).map((c) => slug(String(c.key).replace(/^srd(-\d+)?_/, '')));
  const classes = [...new Set(known.length ? known : (lists[slug(x.name)] ?? []))].filter(
    (c) => library.classes[c] || c === 'artificer',
  );
  const long = cap(String(x.duration ?? 'instantaneous'));
  const roll = /^\d+d\d+(?:\s*\+\s*\d+)?$/.test(x.damage_roll ?? '') ? String(x.damage_roll) : undefined;
  const save = ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === x.saving_throw_ability);
  const time = TIMES[x.casting_time] ?? String(x.casting_time ?? 'action').replace(/^(\d+)\s*([a-z]+)$/i, '$1 $2');
  return tidy({
    id: idOf(x.key),
    name: x.name,
    source,
    level,
    school: x.school?.name ?? 'Evocation',
    classes,
    time: x.reaction_condition ? `${time}, ${clean(x.reaction_condition)}`.slice(0, 1000) : time,
    range: short(String(x.range_text || 'Self').replace(/\bft\b\.?/g, 'feet')),
    components: [x.verbal && 'V', x.somatic && 'S', x.material && 'M'].filter(Boolean).join(', '),
    material: x.material && x.material_specified ? short(cap(clean(x.material_specified)), 2000) : undefined,
    duration: short(
      x.concentration && !/^concentration/i.test(long)
        ? `Concentration, up to ${long.toLowerCase().replace(/^up to /, '')}`
        : long,
    ),
    concentration: x.concentration || undefined,
    ritual: x.ritual || undefined,
    text,
    higher,
    attack: read.attack,
    save: save ?? read.save,
    damageType:
      read.damageType ?? (roll && x.damage_types?.length ? String(x.damage_types[0]).toLowerCase() : undefined),
    dice: read.dice ?? (roll ? { [level || 1]: roll } : undefined),
    heals: read.heals,
  });
}

// ---------------------------------------------------------------- subclasses

function subclass(
  x: Any,
  source: string,
  library: Content,
  lib: ReturnType<typeof libraryOf>,
  spellId: (n: string) => string | undefined,
): Subclass | null {
  const classId = coreParent(x.subclass_of?.key);
  const cls = classId ? library.classes[classId] : undefined;
  if (!cls || !x.features?.length) return null;
  const terms = termsOf(cls);
  const spellcasting = thirdCaster(x.features);
  const r = {
    terms,
    spellId: (n: string) => (spellId(n) ? slug(n) : undefined),
    columns: [],
    sets: lib.sets,
    known: lib.known,
    notes: [],
  };
  const raw = (x.features as Any[])
    .map((f) => {
      const said = /\b(?:at|starting at|beginning at|by|reach) (\d+)(?:st|nd|rd|th) level/i.exec(
        clean(f.desc).slice(0, 200),
      )?.[1];
      const level = Math.min(...(f.gained_at as Any[]).map((g) => Number(g.level)).filter((n) => n >= 1 && n <= 20));
      const name = String(f.name).replace(/[.:]\s*$/, '');
      return {
        f,
        name,
        level:
          spellcasting && /^(?:cantrips|spell)/i.test(name)
            ? cls.subclassLevel
            : Number.isFinite(level)
              ? level
              : Math.max(cls.subclassLevel, Number(said) || 0),
      };
    })
    .sort((a, b) => a.level - b.level);
  const features = raw.map(({ f, name, level }): Feature => {
    const blocks = blocksOf(f.desc);
    const got = interpret({ id: slug(name), name, level }, blocks, r);
    // "you gain the following two Channel Divinity options", "after each rest, choose one": nothing to decide for good
    const lead = strip(bodyText(blocks.slice(0, 2)));
    const passing =
      /^channel divinity/i.test(name) ||
      /\b(?:until|at any time|at the end of|each (?:time|rest)|when(?:ever)? you (?:finish|enter|summon|use|activate|rage))\b/i.test(
        lead,
      );
    const choices = got.choices?.filter(
      (c) => !(c.kind === 'option' && c.options && passing) && !(spellcasting && c.kind === 'spell'),
    );
    const dropped = got.choices?.some((c) => c.kind === 'option' && c.options && passing);
    const { choices: _c, ...rest } = got;
    const f1 = sureOf({ ...rest, text: dropped ? bodyText(blocks) : got.text }, { terms });
    const effects = [...(f1.effects ?? []), ...(spellcasting ? [] : levelSpells(blocks, name, spellId))];
    return { ...f1, ...(effects.length ? { effects } : {}), ...(choices?.length ? { choices } : {}) };
  });
  return tidy({ id: idOf(x.key), name: x.name, classId: cls.id, source, text: prose(x.desc), spellcasting, features });
}
/** Subclasses that bring spellcasting of their own, as the Eldritch Knight does, have a table of spells known. */
function thirdCaster(features: Any[]): Spellcasting | undefined {
  const all = features.map((f) => clean(f.desc)).join('\n\n');
  const table = features
    .flatMap((f) => blocksOf(f.desc))
    .find(
      (b) =>
        b.t === 'table' &&
        b.rows.some((r) => r.some((c) => /spells known/i.test(c)) && r.some((c) => /cantrips known/i.test(c))),
    );
  if (table?.t !== 'table') return undefined;
  const at = table.rows.findIndex((r) => r.some((c) => /spells known/i.test(c)));
  const column = (re: RegExp) => {
    const i = table.rows[at].findIndex((c) => re.test(c));
    const by = new Map(table.rows.slice(at + 1).map((r) => [parseInt(r[0], 10), parseInt(r[i], 10) || 0]));
    return stepFormula(Array.from({ length: 20 }, (_, l) => by.get(l + 1) ?? 0));
  };
  const list = /\b(wizard|cleric|druid|bard|sorcerer|warlock) (?:spell list|cantrips?|spells?)\b/i
    .exec(all)?.[1]
    .toLowerCase();
  const said =
    /(strength|dexterity|constitution|intelligence|wisdom|charisma) is your spellcasting ability|spellcasting ability (?:for [\w ]+? )?is (?:your )?(intelligence|wisdom|charisma)/i.exec(
      all,
    );
  const ability =
    ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === (said?.[1] ?? said?.[2])?.toLowerCase()) ??
    (list === 'wizard' ? 'int' : list === 'cleric' || list === 'druid' ? 'wis' : 'cha');
  return list
    ? {
        ability,
        progression: 'third',
        mode: 'known',
        cantrips: column(/cantrips known/i),
        count: column(/spells known/i),
        list,
      }
    : undefined;
}
/** "Cleric Level | Spells": always ready from that level. A "Spell Level" table only widens what can be picked, so it stays text. */
function levelSpells(blocks: Block[], name: string, spellId: (n: string) => string | undefined): Effect[] {
  if (/expanded/i.test(name)) return [];
  const out = new Map<string, Effect>();
  for (const b of blocks) {
    if (
      b.t !== 'table' ||
      !/spell/i.test(`${name} ${b.rows[0]?.join(' ')}`) ||
      !/level/i.test(b.rows[0]?.[0] ?? '') ||
      /spell level/i.test(b.rows[0][0]) ||
      b.rows[0].some((c) => /known|slots?\b|distance|^\d/i.test(c))
    )
      continue;
    for (const [at, ...rest] of b.rows.slice(1)) {
      const level = parseInt(at, 10);
      if (!(level >= 1 && level <= 20)) continue;
      for (const s of rest.join(',').split(/[,;]/)) {
        const n = s.replace(/\(.*?\)|\*/g, '').trim();
        const id = n && slug(n);
        if (id && /^[a-z]/.test(id) && !out.has(id))
          out.set(id, { type: 'spell', spell: spellId(n) ?? id, when: `classLevel >= ${level}` });
      }
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- backgrounds

const PICKED = /\b(?:either|your choice|any (?:one|two)|(?:one|two)(?: \w+)? of your choice|one of your)\b/i;
const none = (s: string) => !s || /^(?:no\b|none)/i.test(s);
function background(x: Any, source: string, a5e: boolean, library: Content): Background {
  const benefits = x.benefits as Any[];
  const of = (type: string) =>
    benefits
      .filter((b) => b.type === type)
      .map((b) => prose(b.desc))
      .join('\n\n')
      .trim();
  const id = idOf(x.key);
  const choices: Choice[] = [];

  const say = of('skill_proficiency');
  const at = PICKED.exec(say)?.index ?? say.length;
  const skills = skillsIn(say.slice(0, at));
  if (at < say.length) {
    const from = skillsIn(say.slice(at));
    choices.push({
      id: 'skills',
      label: 'Background skill',
      kind: 'skill',
      count: /\btwo\b/i.test(say.slice(at)) ? '2' : '1',
      ...(from.length ? { from } : {}),
    });
  }

  const tools: string[] = [];
  const kit = of('tool_proficiency')
    .replace(/\.$/, '')
    .replace(/[’‘]/g, "'")
    .replace(/herbalist kit/i, 'Herbalism kit');
  const pickTool = (t: string) =>
    choices.push({
      id: `tool-${choices.length}`,
      label: short(cap(t.trim())),
      kind: 'tool',
      count: /\btwo\b/i.test(t) ? '2' : '1',
      ...(toolsIn(t) ? { from: toolsIn(t) } : {}),
    });
  if (!none(kit)) {
    if (/\bor\b|choice of one/i.test(kit)) pickTool(kit);
    else
      for (const t of kit
        .split(/,| and /)
        .map((s) => s.trim())
        .filter(Boolean)) {
        if (/\b(?:one|two|any|choice|choose)\b|^gaming set$/i.test(t)) pickTool(t);
        else tools.push(toolName(cap(t)));
      }
  }

  const talk = of('language').replace(/\.$/, '');
  let languages: string[] | undefined;
  if (!none(talk)) {
    if (/\b(?:choice|any|one|two)\b/i.test(talk))
      choices.push({
        id: 'languages',
        label: 'Languages',
        kind: 'language',
        count: { two: '2', three: '3', six: '6' }[/\b(two|three|six)\b/i.exec(talk)?.[1].toLowerCase() ?? ''] ?? '1',
        text: talk,
      });
    else
      languages = talk
        .replace(/[’‘]/g, "'")
        .split(/,| and /)
        .map((s) => s.trim())
        .filter(Boolean);
  }

  const { gear } = parseGear(of('equipment') ? [of('equipment')] : [], Object.values(library.items));
  const features: Feature[] = benefits
    .filter(
      (b) =>
        ['feature', 'feat', 'connection_and_memento', 'adventures_and_advancement'].includes(b.type) && b.desc?.trim(),
    )
    .map((b) => ({ id: slug(b.name), name: b.name, level: 1, text: prose(b.desc) }));
  // 2014 species already raise abilities, so applying these as well would count twice
  if (a5e && of('ability_score'))
    features.push({
      id: 'ability-score-increases',
      name: 'Ability score increases (Level Up rules)',
      level: 1,
      text: `${of('ability_score')}\n\nNot applied: under the 2014 rules, ability increases come from the species.`,
    });
  if (choices.length) features.push({ id: `${id}-choices`, name: 'Background choices', level: 1, text: '', choices });
  return tidy({
    id,
    name: x.name,
    source,
    skills,
    tools,
    languages,
    features,
    equipment: gear.length ? gear : undefined,
    text: [
      prose(x.desc),
      of('suggested_characteristics') && `**Suggested characteristics**\n\n${of('suggested_characteristics')}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  });
}

// ---------------------------------------------------------------- magic items

function item(x: Any, source: string, ctx: Context, library: Content): Item {
  const cat = String(x.category?.key ?? 'wondrous-item');
  const plain = Object.values(library.items).filter((i) => i.kind !== 'magic');
  // some armor doesn't say what it is except in its name: "Agile Half Plate"
  const says = String(x.armor?.name ?? x.name)
    .toLowerCase()
    .replace(/-/g, ' ');
  const wears =
    cat === 'armor'
      ? plain
          .filter((i) => i.armor && new RegExp(`\\b${i.name.toLowerCase().replace(/ armor$/, '')}\\b`).test(says))
          .sort((a, b) => b.name.length - a.name.length)[0]
      : undefined;
  const base =
    cat === 'shield'
      ? plain.find((i) => i.kind === 'shield')
      : x.weapon?.key
        ? library.items[idOf(x.weapon.key)]
        : wears;
  const kind =
    cat === 'shield'
      ? 'Armor (shield)'
      : cat === 'ammunition'
        ? 'Weapon (ammunition)'
        : `${cat === 'wondrous-item' ? 'Wondrous item' : cap(cat)}${base ? ` (${base.name.toLowerCase()})` : ''}`;
  const attune = x.requires_attunement
    ? ` (requires attunement${x.attunement_detail ? ` ${clean(x.attunement_detail).replace(/^requires attunement\s*/i, '')}` : ''})`
    : '';
  const line = `${kind}, ${String(x.rarity?.name ?? 'Rare').toLowerCase()}${attune}`;
  const read = itemDraft(x.name, [{ t: 'p', text: line }, ...blocksOf(x.desc)], ctx).entry as Item;
  const e = sureOf({ ...read, text: prose(x.desc) }, { item: true });
  // extra damage that isn't always on becomes a switch
  const lit = (read.effects ?? []).filter(
    (y) =>
      y.type === 'bonus' &&
      y.target.endsWith('.this') &&
      !e.effects?.some((z) => JSON.stringify(z) === JSON.stringify(y)),
  );
  if (lit.length && !e.buffs) e.buffs = [{ id: `${idOf(x.key)}-on`, name: `${x.name}: extra damage`, effects: lit }];
  // "of Warding (+2)" only helps against one kind of creature
  const plus = /bonus to AC against/i.test(x.desc) ? null : /\(\+(\d)\)$/.exec(x.name);
  const holds = cat === 'weapon' || cat === 'armor' || cat === 'shield';
  const weight = Number(x.weight);
  return tidy({
    ...e,
    id: idOf(x.key),
    source,
    category: kind.replace(/ \(.*/, ''),
    rarity: x.rarity?.name,
    attunement: !!x.requires_attunement,
    text: `${line}\n\n${prose(x.desc)}`,
    ...(holds && base ? { base: [base.id] } : {}),
    ...(holds && plus ? { bonus: Number(plus[1]) } : {}),
    ...(weight > 0 ? { weight } : {}),
  });
}

// ---------------------------------------------------------------- monsters

const power = (p: Any, cost = 0): Power => {
  const u = p.usage_limits;
  const n = Number(u?.param);
  const name = String(p.name).trim().replace(/[.:]$/, '');
  const use =
    !u || /\(/.test(name)
      ? ''
      : u.type === 'PER_DAY' && n > 0 && n <= 20
        ? ` (${n}/Day)`
        : u.type === 'RECHARGE_ON_ROLL' && n >= 2
          ? ` (Recharge ${n >= 6 ? 6 : `${n}–6`})`
          : '';
  const text = clean(p.desc);
  // a sentence that ended up in the name's place
  if (name.length > 150 || !text)
    return { name: short(name.split(/[:,]/)[0], 80), text: text ? `${name}\n\n${text}` : name };
  return {
    name: `${name}${use}${cost > 1 && !/costs/i.test(name) ? ` (Costs ${cost} Actions)` : ''}`,
    text: p.limited_to_form ? `${text}\n\n${cap(clean(p.limited_to_form))}.` : text,
  };
};
const OLD: Record<string, string> = {
  ACTION: 'actions',
  BONUS_ACTION: 'bonus_actions',
  REACTION: 'reactions',
  LEGENDARY_ACTION: 'legendary_actions',
};
function monster(x: Any, source: string, old?: Any): Monster {
  const scores = Object.fromEntries(ABILITIES.map((a) => [a, 10])) as Record<Ability, number>;
  for (const [a, n] of spellOut(x.ability_scores)) scores[a] = n;
  const saves = Object.fromEntries(spellOut(x.saving_throws).filter(([a, n]) => n !== modOf(scores[a])));
  const skills = Object.fromEntries(
    Object.entries(x.skill_bonuses ?? {}).flatMap(([k, n]) => {
      const id = k.replace(/_/g, '-');
      return SKILLS[id] && typeof n === 'number' ? [[id, n]] : [];
    }),
  );
  const actions = ((x.actions ?? []) as Any[])
    .slice()
    .sort((a, b) => (a.order_in_statblock ?? 99) - (b.order_in_statblock ?? 99));
  const legends = actions.filter((a) => a.action_type === 'LEGENDARY_ACTION');
  const list = (type: string) => {
    const l = actions.filter(
      (a) =>
        a.action_type === type &&
        !(type === 'ACTION' && legends.some((z) => z.desc && z.desc === a.desc && /costs/i.test(a.name))),
    );
    if (l.length) return l.map((a) => power(a, type === 'LEGENDARY_ACTION' ? a.legendary_action_cost : 0));
    const was = old?.[OLD[type]];
    return Array.isArray(was) && was.length ? (was as Any[]).map((a) => power(a)) : undefined;
  };
  const s = x.speed ?? {};
  const speed = [
    `${s.walk ?? 0} ft.`,
    ...(['burrow', 'climb', 'fly', 'swim'] as const)
      .filter((k) => s[k])
      .map((k) => `${k} ${s[k]} ft.${k === 'fly' && s.hover ? ' (hover)' : ''}`),
  ].join(', ');
  const senses = [
    ...(['blindsight', 'darkvision', 'tremorsense', 'truesight'] as const)
      .filter((k) => x[`${k}_range`])
      .map((k) => `${k} ${x[`${k}_range`]} ft.`),
    ...(x.passive_perception ? [`passive Perception ${x.passive_perception}`] : []),
  ].join(', ');
  const r = x.resistances_and_immunities ?? {};
  const said = (v: unknown) => short(clean(v).replace(/,(?=\S)/g, ', '), 1000) || undefined;
  return tidy({
    id: idOf(x.key),
    name: x.name,
    source,
    size: x.size?.name ?? 'Medium',
    type: String(x.type?.name ?? 'monster').toLowerCase(),
    alignment: x.alignment ? short(x.alignment) : undefined,
    ac: Number(x.armor_class) || 10,
    acNote: x.armor_detail ? short(x.armor_detail) : undefined,
    hp: Math.max(1, Number(x.hit_points) || 1),
    hpDice: x.hit_dice ? String(x.hit_dice).replace(/\s*([+-])\s*/, ' $1 ') : undefined,
    speed: short(speed),
    scores,
    saves: Object.keys(saves).length ? saves : undefined,
    skills: Object.keys(skills).length ? skills : undefined,
    initiative:
      typeof x.initiative_bonus === 'number' && x.initiative_bonus !== modOf(scores.dex)
        ? x.initiative_bonus
        : undefined,
    vulnerable: said(r.damage_vulnerabilities_display),
    resist: said(r.damage_resistances_display),
    immune: said(r.damage_immunities_display),
    conditionImmune: said(r.condition_immunities_display),
    senses: senses || undefined,
    languages: said(x.languages?.as_string),
    cr: Number(x.challenge_rating) || 0,
    xp: x.experience_points ?? undefined,
    prof: x.proficiency_bonus ?? undefined,
    traits: x.traits?.length ? (x.traits as Any[]).map((t) => power(t)) : undefined,
    actions: list('ACTION'),
    bonus: list('BONUS_ACTION'),
    reactions: list('REACTION'),
    legendary: list('LEGENDARY_ACTION'),
  });
}

/** What a sync would change, for the report. Entries Open5e no longer has are kept: characters may use them. */
export function mergeSync(
  old: Pack | undefined,
  next: Pack,
): { pack: Pack; added: number; changed: number; kept: number } {
  let added = 0,
    changed = 0,
    kept = 0;
  const pack: Pack = { ...next };
  for (const l of PACK_LISTS) {
    const was = new Map(((old?.[l] ?? []) as { id: string }[]).map((e) => [e.id, e]));
    const now = (next[l] ?? []) as { id: string }[];
    for (const e of now) {
      const o = was.get(e.id);
      if (!o) added++;
      else if (JSON.stringify(o) !== JSON.stringify(e)) changed++;
      was.delete(e.id);
    }
    if (was.size) {
      kept += was.size;
      (pack as Any)[l] = [...now, ...was.values()];
    }
  }
  return { pack, added, changed, kept };
}
