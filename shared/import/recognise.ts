/** Recognises classes, subclasses, species, backgrounds, feats, spells and items in blocks of text. */
import { toolsIn } from '../engine.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  type Ability,
  type Background,
  type Choice,
  type ClassDef,
  type Edition,
  type Feat,
  type Feature,
  type Item,
  type Option,
  type OptionSet,
  type Pack,
  type PackList,
  type Species,
  type Spell,
  type Spellcasting,
  type Subclass,
  type Subspecies,
} from '../types.ts';
import { castingFrom, grantedByTable, spellFinder, spellTitle, type Finder } from '../spells.ts';
import { slug, stepFormula, title as titleCase } from '../util.ts';
import type { Block } from './blocks.ts';
import { noTerms, weaponId, withInferred, type Terms } from './effects.ts';
import { parseGear } from './gear.ts';
import { looksLikeMonster, readMonsters } from './monsters.ts';
import { itemMechanics } from './items.ts';
import {
  bodyText,
  formWords,
  interpret,
  namedItems,
  setId,
  steps,
  strip,
  toOption,
  type Column,
  type Reading,
} from './mechanics.ts';

export type Kind =
  'class' | 'subclass' | 'species' | 'subspecies' | 'background' | 'feat' | 'spell' | 'item' | 'options' | 'monster';
export const KIND_LIST: Record<Kind, PackList> = {
  class: 'classes',
  subclass: 'subclasses',
  species: 'species',
  subspecies: 'subspecies',
  background: 'backgrounds',
  feat: 'feats',
  spell: 'spells',
  item: 'items',
  options: 'optionSets',
  monster: 'monsters',
};
export interface Draft {
  kind: Kind;
  entry: NonNullable<Pack[PackList]>[number] & { name?: string };
  notes: string[];
  sure: boolean;
  /** where the library already has it from */ have?: string;
}
export interface Library {
  classes: { id: string; name: string; def?: ClassDef }[];
  species: { id: string; name: string }[];
  spells: Set<string>;
  items: Item[];
  /** option lists, by singular id */ sets: Map<string, string>;
  /** options with known effects */ known: Map<string, Option>;
}
export interface Context {
  edition: Edition;
  title?: string;
  url?: string;
  hint?: Kind;
  library: Library;
  /** the text with its own line breaks, which stat blocks depend on */ lines?: string;
}

const lines = (b: Block[]) => b.flatMap((x) => (x.t === 'table' ? x.rows.map((r) => r.join(': ')) : [strip(x.text)]));
/** The value after "Label:" anywhere in the text. */
function field(b: Block[], ...labels: string[]): string | undefined {
  for (const label of labels) {
    const re = new RegExp(`^${label}\\s*(?:[:.]|\\bis\\b)\\s*(.+)$`, 'i');
    for (const x of b) {
      if (x.t === 'table') {
        for (const r of x.rows)
          if (r.length === 2 && new RegExp(`^${label}:?$`, 'i').test(strip(r[0]))) return strip(r[1]);
        continue;
      }
      const m = re.exec(strip(x.text));
      if (m) return m[1].trim();
    }
  }
  // several on one line: "Casting Time: 1 action Range: 60 feet"
  const all = b.map((x) => (x.t === 'table' ? '' : strip(x.text))).join('\n');
  for (const label of labels) {
    const m = new RegExp(`\\b${label}:\\s*(.+?)(?=\\s+[A-Z][\\w ]{2,20}:|\\n|$)`, 'i').exec(all);
    if (m) return m[1].trim();
  }
  return undefined;
}
export const skillsIn = (s = '') =>
  Object.entries(SKILLS)
    .filter(([, k]) => new RegExp(`\\b${k.name}\\b`, 'i').test(s))
    .map(([id]) => id);
const abilitiesIn = (s = ''): Ability[] =>
  ABILITIES.filter((a) => new RegExp(`\\b${ABILITY_NAMES[a]}\\b`, 'i').test(s));
const armorIn = (s = '') =>
  (/all armou?r/i.test(s)
    ? ['light', 'medium', 'heavy']
    : ((['light', 'medium', 'heavy'] as const).filter((k) => new RegExp(k, 'i').test(s)) as string[])
  ).concat(/shield/i.test(s) ? ['shield'] : []);
const weaponsIn = (s = '') =>
  s
    .replace(/\(.*?\)/g, '')
    .split(/,| and /)
    .map((w) => w.trim())
    .filter((w) => w && !/^none/i.test(w))
    .flatMap((w) =>
      /simple/i.test(w)
        ? ['simple']
        : /martial/i.test(w)
          ? /finesse|light/i.test(s)
            ? ['martial-finesse', 'martial-light']
            : ['martial']
          : /weapon/i.test(w)
            ? []
            : [weaponId(w.replace(/s$/, ''))],
    );
const toolName = (t: string) => {
  const x = t.replace(/[’‘]/g, "'").replace(/\.$/, '').trim();
  return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
};
const count = (s = '') => {
  const w = /\b(one|two|three|four|five|\d)\b/i.exec(s)?.[1].toLowerCase() ?? '2';
  return { one: 1, two: 2, three: 3, four: 4, five: 5 }[w] ?? Number(w);
};

interface Section {
  name: string;
  level: number;
  body: Block[];
}
function sections(blocks: Block[]): { intro: Block[]; parts: Section[] } {
  const intro: Block[] = [];
  const parts: Section[] = [];
  for (const b of blocks) {
    if (b.t === 'h') parts.push({ name: b.text, level: b.level, body: [] });
    else (parts.at(-1)?.body ?? intro).push(b);
  }
  return { intro, parts };
}

/** The level a feature starts at, from its heading or first words. */
function featureLevel(name: string, text: string): { level?: number; name: string } {
  let m =
    /^(?:level )?(\d+)(?:st|nd|rd|th)?(?: level)?\s*[:.–-]\s*(.+)$/i.exec(name) ??
    /^level (\d+)\s*[:.–-]?\s*(.+)$/i.exec(name);
  if (m && Number(m[1]) <= 20) return { level: Number(m[1]), name: m[2] };
  m = /^(.+?)\s*\((?:level )?(\d+)(?:st|nd|rd|th)?(?: level)?.*\)$/i.exec(name);
  if (m && Number(m[2]) <= 20) return { level: Number(m[2]), name: m[1] };
  const t = text.slice(0, 260);
  const at =
    /\b(?:at|starting at|beginning at|by|when you reach|upon reaching|from) (\d+)(?:st|nd|rd|th) level/i.exec(t) ??
    /\b(\d+)(?:st|nd|rd|th)[- ]level [\w ]*feature/i.exec(t) ??
    /\bwhen you (?:choose|take|select|join|adopt) this [\w ]+ at (\d+)(?:st|nd|rd|th)/i.exec(t) ??
    /\bat (?:\w+ )?level (\d+)\b/i.exec(t);
  return { level: at ? Number(at[1]) : undefined, name };
}

const FLAVOUR =
  /^(class features|hit points|proficiencies|equipment|starting equipment|becoming an? |as an? (level|multiclass)|core \w+ traits|quick build|.* class features|.* features|creating an? |multiclass|spell list|.* spell list|.* spells$|\w+ subclass(es)?|subclasses|description|table of contents)/i;

export function recognise(blocks: Block[], ctx: Context): Draft[] {
  const all = lines(blocks).join('\n');
  const { intro, parts } = sections(blocks);
  const pageTitle = strip(ctx.title || (parts[0]?.name ?? '') || '');
  const hint = ctx.hint;
  if (hint === 'options') return [optionsDraft(blocks, ctx, pageTitle)];
  if (hint === 'monster' || (!hint && looksLikeMonster(ctx.lines ?? all)))
    return readMonsters(ctx.lines ?? all).map((m): Draft => ({
      kind: 'monster',
      entry: ctx.url ? { ...m.entry, url: ctx.url } : m.entry,
      notes: m.notes,
      sure: !m.notes.length,
    }));
  const spellCount = (all.match(/casting time\s*:/gi) ?? []).length;
  if (hint === 'spell' || (!hint && spellCount)) return spellDrafts(blocks, ctx, pageTitle);
  if (hint === 'class' || (!hint && isClass(blocks))) return [classDraft(blocks, ctx, pageTitle)];
  if (hint === 'background' || (!hint && /skill proficienc(y|ies)\s*:/i.test(all) && !/hit di[ce]e?/i.test(all)))
    return split(blocks, ctx, pageTitle, (b) => /skill proficienc/i.test(lines(b).join('\n')), backgroundDraft);
  if (
    hint === 'species' ||
    hint === 'subspecies' ||
    (!hint && ((/ability score increase/i.test(all) && /\bspeed\b/i.test(all)) || /creature type\s*:/i.test(all)))
  )
    return speciesDrafts(blocks, ctx, pageTitle);
  if (
    hint === 'item' ||
    (!hint &&
      /^(weapon|armor|wondrous item|ring|rod|staff|wand|potion|scroll)\b.*(common|uncommon|rare|legendary|artifact)/im.test(
        all,
      ))
  )
    return split(
      blocks,
      ctx,
      pageTitle,
      (b) => /common|uncommon|rare|legendary|artifact/i.test(lines(b).slice(0, 2).join()),
      itemDraft,
    );
  const levelled = parts.filter((p) => featureLevel(p.name, bodyText(p.body)).level).length;
  // "blood-hunter:blood-curse" is a list to pick from, not a subclass
  const named = namedItems(blocks);
  const isList =
    named.length >= 4 &&
    named.filter((x) => featureLevel(x.name, strip(bodyText(x.body))).level === undefined).length >
      named.length * 0.8 &&
    (levelled < 2 || parts.filter((p) => /prerequisite/i.test(bodyText(p.body))).length >= levelled);
  if (
    isList &&
    (!hint || hint === 'subclass') &&
    !/\bprerequisite.*\bfeat\b/i.test(all) &&
    setId(pageTitle.replace(/^.*:\s*/, '')) &&
    named.filter((x) => new RegExp(words(pageTitle), 'i').test(x.name)).length > named.length / 2
  )
    return [optionsDraft(blocks, ctx, pageTitle)];
  if (hint === 'subclass' || (!hint && levelled >= 2)) return [subclassDraft(blocks, ctx, pageTitle)];
  if (hint === 'feat' || /prerequisite|\bfeat\b/i.test(all) || intro.length || parts.length) {
    const d = split(blocks, ctx, pageTitle, () => true, featDraft);
    if (hint !== 'feat' && !/prerequisite|\bfeat\b/i.test(all))
      d.forEach((x) => {
        x.sure = false;
        x.notes.unshift(
          'This didn’t match a known layout, so it was read as a feat. Pick the right type and read it again if that’s wrong.',
        );
      });
    return d;
  }
  return [];
}

const words = (t: string) =>
  t
    .replace(/^.*:\s*/, '')
    .split(/\s+/)
    .map((w) => w.replace(/s$/, ''))
    .filter((w) => w.length > 3)
    .join('|') || t;

/** A list of things to pick from: blood curses, invocations, maneuvers. */
function optionsDraft(blocks: Block[], ctx: Context, name: string): Draft {
  const title = name.replace(/^.*:\s*/, '');
  const r = reading(ctx);
  const cls = ctx.library.classes.find((c) => c.def && ctx.url?.includes(`/${c.id}:`));
  if (cls?.def) r.terms = termsOf(cls.def);
  const options = namedItems(blocks).map((x) => toOption(x.name, x.body, r));
  const id = r.sets.get(setId(title)) ?? setId(title);
  const entry: OptionSet = { id, name: /s$/.test(title) ? title : `${title}s`, options, ...source(blocks, ctx) };
  return {
    kind: 'options',
    entry,
    notes: [
      ...r.notes,
      ...(options.length < 2
        ? ['Fewer than two options were found. Each one needs its own heading or bold name.']
        : []),
    ],
    sure: options.length > 2,
  };
}
const reading = (ctx: Context, terms: Terms = noTerms(), columns: Column[] = []): Reading => ({
  terms,
  columns,
  sets: ctx.library.sets,
  known: ctx.library.known,
  notes: [],
  ...inferOpts(ctx),
});
/** What a class already in the library calls its own dice, modifiers and states, so its subclasses can use them. */
export function termsOf(c: ClassDef): Terms {
  const t = noTerms();
  for (const f of c.features) {
    for (const v of f.values ?? []) {
      const dc = /^(.+) save DC$/i.exec(v.name);
      if (dc && v.value.startsWith('8 + prof + ')) t.mods[dc[1].toLowerCase()] = v.value.slice(11);
      if (/ die$/i.test(v.name)) t.dice[v.name.replace(/ die$/i, '').toLowerCase()] = v.value;
    }
    for (const b of f.buffs ?? []) t.forms.push({ id: b.id, re: formWords(b.name, f.text) });
  }
  return t;
}

/** One entry, or several when each heading holds one that looks complete. */
function split(
  blocks: Block[],
  ctx: Context,
  name: string,
  complete: (b: Block[]) => boolean,
  make: (name: string, b: Block[], ctx: Context) => Draft,
): Draft[] {
  const { intro, parts } = sections(blocks);
  const full = parts.filter((p) => p.body.length && complete(p.body));
  if (full.length > 1 && !intro.some((b) => b.t !== 'table' && complete([b]) && strip(b.text).length > 80))
    return full.map((p) => make(p.name, p.body, ctx));
  const own =
    parts.length && (slug(parts[0].name) === slug(name) || !name)
      ? blocks.slice(blocks.findIndex((b) => b.t === 'h') + 1)
      : blocks;
  return [make(name || 'Unnamed', own, ctx)];
}

const finders = new WeakMap<object, Finder>();
const finderOf = (ctx: Context): Finder => {
  const s = ctx.library.spells;
  if (!finders.has(s)) finders.set(s, spellFinder(s));
  return finders.get(s)!;
};
const inferOpts = (ctx: Context) => ({ spellId: finderOf(ctx) });
function feature(
  id: string,
  name: string,
  level: number,
  text: string,
  ctx: Context,
  notes: string[],
  always = false,
): Feature {
  const r = withInferred<Feature>({ id, name, level, text }, { ...inferOpts(ctx), always });
  notes.push(...r.notes.map((n) => `${name}: ${n}`));
  return r.feature;
}
const source = (b: Block[], ctx: Context) => {
  const s = field(b, 'Source');
  return {
    ...(s ? { source: s.slice(0, 190) } : ctx.url ? { source: new URL(ctx.url).hostname } : {}),
    ...(ctx.url ? { url: ctx.url } : {}),
  };
};

// ---------------------------------------------------------------- classes

interface LevelTable {
  head: string[];
  rows: { level: number; cells: string[] }[];
}
/** Every table with a Level column. Some pages keep features and spell slots in separate ones. */
function levelTables(blocks: Block[]): LevelTable[] {
  const out: LevelTable[] = [];
  for (const b of blocks) {
    if (b.t !== 'table') continue;
    const h = b.rows.findIndex((r) => r.some((c) => /^level$/i.test(strip(c))));
    if (h < 0) continue;
    const head = b.rows[h].map((c) => strip(c).toLowerCase());
    const li = head.indexOf('level');
    const rows = b.rows
      .slice(h + 1)
      .filter((r) => /^\d+/.test(strip(r[li] ?? '')))
      .map((r) => ({ level: parseInt(strip(r[li]), 10), cells: r }));
    if (rows.length >= 10) out.push({ head, rows });
  }
  return out;
}
const levelTable = (blocks: Block[]) => levelTables(blocks).find((t) => t.head.some((h) => /features/.test(h))) ?? null;
const isClass = (b: Block[]) => !!levelTable(b) && /hit (point )?di[ce]e?/i.test(lines(b).join('\n'));

function classDraft(blocks: Block[], ctx: Context, name: string): Draft {
  const notes: string[] = [];
  const table = levelTable(blocks);
  const cname = titleCase(
    /core (\w[\w ]*?) traits/i.exec(lines(blocks).join('\n'))?.[1] ??
      name.replace(/^(class|the)\s*:?\s*/i, '').replace(/\s*(class)$/i, ''),
  );
  const id = slug(cname);
  const tables = levelTables(blocks);
  const col = (re: RegExp) => {
    for (const t of tables) {
      const i = t.head.findIndex((h) => re.test(h));
      if (i >= 0)
        return Array.from(
          { length: 20 },
          (_, l) =>
            parseInt(strip(t.rows.find((r) => r.level === l + 1)?.cells[i] ?? '').replace(/[^\d]/g, ''), 10) || 0,
        );
    }
    return null;
  };
  // "Feature" → levels, from the table's feature column
  const levelsOf = new Map<string, number[]>();
  const fi = table?.head.findIndex((h) => /features/i.test(h)) ?? -1;
  const key = (s: string) => slug(s.replace(/\(.*?\)/g, '').replace(/ feature$/i, ''));
  for (const r of table?.rows ?? [])
    for (const f of (r.cells[fi] ?? '').replace(/\([^)]*\)/g, (m) => m.replace(/,/g, ' ')).split(',')) {
      const k = key(strip(f));
      if (k) levelsOf.set(k, [...(levelsOf.get(k) ?? []), r.level]);
    }

  const die = /d(\d+)/i.exec(field(blocks, 'Hit Point Die', 'Hit Dice', 'Hit Die') ?? '')?.[1];
  if (!die) notes.push('No hit die found: d8 was assumed.');
  const skillText = field(blocks, 'Skill Proficiencies', 'Skills') ?? '';
  const any = /any/i.test(skillText);
  const saves = abilitiesIn(field(blocks, 'Saving Throw Proficiencies', 'Saving Throws'));
  if (saves.length !== 2) notes.push('Check the saving throws: two were expected.');

  // columns beside the features: dice that grow, picks known, points to spend
  const columns: Column[] = [];
  for (const t of tables)
    t.head.forEach((h, i) => {
      if (
        !h ||
        /^(level|features?|class features|proficiency.*|prof\.? bonus|cantrips?.*|spells?.*|prepared.*|spell slots?|slot level|\d(st|nd|rd|th)?|level \d)$/i.test(
          h,
        )
      )
        return;
      const values = Array.from({ length: 20 }, (_, l) =>
        strip(t.rows.find((r) => r.level === l + 1)?.cells[i] ?? '').replace(/^[—–-]$/, ''),
      );
      const kind = values.some((v) => /^\d*d\d+$/.test(v))
        ? ('dice' as const)
        : /\bknown$|^(eldritch )?invocations$/.test(h)
          ? ('known' as const)
          : values.some((v) => /^\d+$/.test(v))
            ? ('points' as const)
            : ('other' as const);
      columns.push({
        name: titleCase(h.replace(/ known$/, '')).replace(/ Die$/, ' die'),
        kind,
        values: values.map((v) => (kind === 'dice' ? v : /unlimited/i.test(v) ? '99' : v.replace(/[^\d]/g, ''))),
      });
    });
  const r = reading(
    ctx,
    noTerms(),
    columns.filter((c) => c.kind !== 'other'),
  );
  for (const c of columns)
    if (c.kind === 'dice') r.terms.dice[c.name.replace(/ die$/i, '').toLowerCase()] = steps(c.values, true);

  const features: { id: string; name: string; level: number; body: Block[] }[] = [];
  const seen = new Set<string>();
  const { parts } = sections(blocks);
  let subclassLevel = 3;
  let subclassLabel: string | undefined;
  const others: string[] = [];
  let open: (typeof features)[number] | null = null;
  let openDepth = 0;
  const laterHeads = [...levelsOf.keys()].filter((k) => /-feature$/.test(k)).map((k) => k.replace(/-feature$/, ''));
  for (const p of parts) {
    const text = bodyText(p.body);
    const lv = featureLevel(p.name, text);
    const k = key(lv.name);
    const fromTable = levelsOf.get(k);
    // the subclass choice: named so, or a feature that promises more features at later levels
    const grants =
      /\b(?:grants?|gives?) you (?:\w+ )?features? (?:at|when)|\bfeatures at \d+\w* level,? and again/i.test(text) &&
      /\b(choose|chosen|commit|select|pick|adopt|join|devote|dedicate|follow)/i.test(text);
    if (
      /subclass$|^(martial archetype|primal path|bard college|divine domain|druid circle|monastic tradition|sacred oath|ranger archetype|ranger conclave|roguish archetype|sorcerous origin|otherworldly patron|arcane tradition|artificer specialist)/i.test(
        lv.name,
      ) ||
      (grants && (fromTable || lv.level))
    ) {
      subclassLevel = fromTable?.[0] ?? lv.level ?? 3;
      subclassLabel = lv.name.replace(/\s*\(.*\)$/, '');
      laterHeads.push(k);
      open = null;
      continue;
    }
    if (/^(ability score improvement|epic boon|subclass feature)/i.test(lv.name)) {
      open = null;
      continue;
    }
    // with a level table, anything it doesn't list is a sub-heading or belongs to a subclass
    const level = fromTable?.[0] ?? (table ? undefined : lv.level);
    if (level === undefined || (FLAVOUR.test(lv.name) && !fromTable)) {
      // a sub-heading inside a feature ("Rage Damage") belongs to it
      if (open && p.level > openDepth && text) open.body.push({ t: 'h', level: p.level, text: p.name }, ...p.body);
      else {
        if (table && lv.level && !FLAVOUR.test(lv.name)) others.push(lv.name);
        if (!FLAVOUR.test(p.name)) open = null;
      }
      continue;
    }
    if (seen.has(k)) continue;
    seen.add(k);
    open = { id: k, name: lv.name.replace(/\s*\(.*\)$/, ''), level, body: [...p.body] };
    features.push(open);
    openDepth = p.level;
  }
  const done = features.map((f) => interpret(f, f.body, r));
  notes.push(...r.notes);
  // "Blood Maledict (2/rest)" in the table, when the text didn't say how uses grow
  for (const f of done) {
    const uses = (table?.rows ?? []).flatMap((row) => {
      const m = new RegExp(`${f.name.replace(/[^\w ]/g, '.')} \\((\\d+)(?:/| uses?)`, 'i').exec(
        strip(row.cells[fi] ?? ''),
      );
      return m ? [[row.level, m[1]]] : [];
    });
    const res = f.resources?.[0];
    if (uses.length && res && /^\d+$/.test(res.max))
      res.max = `step(classLevel, 1,${res.max}, ${uses
        .filter(([l]) => Number(l) > 1)
        .map((x) => x.join(','))
        .join(', ')})`;
  }
  const asiLevels = [
    ...new Set([...levelsOf].filter(([k]) => /^ability-score-improv/.test(k)).flatMap(([, l]) => l)),
  ].sort((x, y) => x - y);
  const asi = asiLevels.length ? asiLevels : [4, 8, 12, 16, ...(ctx.edition === '2014' ? [19] : [])];
  for (const l of asi)
    done.push({
      id: `asi-${l}`,
      name: 'Ability Score Improvement',
      level: l,
      text: 'Increase one ability score by 2, or two by 1. Or take a feat instead.',
      choices: [{ id: `asi-${l}`, label: 'Ability increase or feat', kind: 'asi', count: '1' }],
    });
  if (levelsOf.has('epic-boon'))
    done.push({
      id: 'epic-boon',
      name: 'Epic Boon',
      level: 19,
      text: 'You gain an Epic Boon feat.',
      choices: [{ id: 'epic-boon', label: 'Epic Boon', kind: 'feat', from: 'epic-boon', count: '1' }],
    });
  const missing = [...levelsOf]
    .filter(
      ([k]) =>
        !seen.has(k) &&
        !/^(ability-score|epic-boon|.*subclass|.*-improvement$|.*archetype|-?$)/.test(k) &&
        !laterHeads.some(
          (h) =>
            k === h ||
            h.split('-').at(-1) === k ||
            k === `${h}-feature` ||
            k.endsWith(`${h.split('-').at(-1)}-feature`),
        ) &&
        !/^(order|path|college|domain|circle|archetype|tradition|oath|conclave|origin|patron|specialist)-feature$/.test(
          k,
        ),
    )
    .map(([k]) => k.replace(/-/g, ' '));
  if (missing.length) notes.push(`In the table but not described on the page: ${missing.slice(0, 8).join(', ')}.`);

  if (others.length)
    notes.push(
      `Not in the class table, so probably from a subclass (import it separately): ${others.slice(0, 6).join(', ')}.`,
    );

  const cantrips = col(/cantrips/);
  const prepared = col(/prepared|spells known/);
  const slots1 = col(/^1(st)?$|^level 1$/);
  const pact = col(/slot level/);
  let spellcasting: Spellcasting | undefined;
  if (cantrips || prepared || slots1 || pact) {
    const abilityText = lines(blocks).find((l) => /spellcasting ability/i.test(l) && abilitiesIn(l).length) ?? '';
    const ability = abilitiesIn(abilityText)[0] ?? 'int';
    if (!abilityText) notes.push('Spellcasting ability not found: Intelligence was assumed.');
    const ninth = tables.some((t) => t.head.some((h) => /^9(th)?$/.test(h)));
    const progression = pact
      ? 'pact'
      : ninth
        ? 'full'
        : ctx.edition === '2024' || (slots1?.[0] ?? 0) > 0
          ? 'half-up'
          : 'half';
    spellcasting = {
      ability,
      progression,
      mode: id === 'wizard' ? 'spellbook' : col(/spells known/) ? 'known' : 'prepared',
      cantrips: cantrips ? stepFormula(cantrips) : '0',
      count: prepared
        ? stepFormula(prepared)
        : `max(1, ${progression === 'full' ? 'classLevel' : 'floor(classLevel / 2)'} + ${ability})`,
      list: id,
    };
    notes.push('Spell list: add this class to spells when importing them, or its spell list will be empty.');
  }
  // starting equipment: the lines under its heading, or a row of the traits table
  const gearPart = parts.find((p) => /^(starting )?equipment/i.test(p.name));
  const gearLines = gearPart
    ? gearPart.body
        .filter((b) => b.t === 'li' || (b.t === 'p' && /\(a\)/i.test(b.text)))
        .map((b) => strip((b as { text: string }).text))
    : [field(blocks, 'Starting Equipment') ?? ''].filter(Boolean);
  const { gear, unknown } = parseGear(gearLines, ctx.library.items);
  if (!gear.length) notes.push('No starting equipment found.');
  if (unknown.length)
    notes.push(
      `Equipment that isn’t in the library, so it’s added as plain text: ${[...new Set(unknown)].join(', ')}.`,
    );
  // "You must have an Intelligence score of 13 or higher and a Strength or Dexterity score of 13 or higher"
  let multi: ClassDef['multiclass'];
  const need = lines(blocks).find((l) => /\bmulticlass/i.test(l) && /\b13\b/.test(l) && abilitiesIn(l).length);
  if (need) {
    const sides = need
      .replace(/^.*?\b(?:have|need)\b/i, '')
      .split(/\band\b/)
      .map(abilitiesIn)
      .filter((x) => x.length);
    const say = (sep: string, x: string[]) => x.join(sep);
    multi = {
      prereq: sides
        .map((x) =>
          x.length > 1
            ? `(${say(
                ' or ',
                x.map((a) => `${a}Score >= 13`),
              )})`
            : `${x[0]}Score >= 13`,
        )
        .join(' and '),
      prereqText: say(
        ' and ',
        sides.map((x) =>
          say(
            ' or ',
            x.map((a) => `${ABILITY_NAMES[a]} 13`),
          ),
        ),
      ),
    };
  }
  const entry: ClassDef = {
    id,
    name: cname,
    hitDie: Number(die ?? 8),
    primary: field(blocks, 'Primary Ability'),
    saves,
    armor: armorIn(field(blocks, 'Armor Training', 'Armor Proficiencies', 'Armor')),
    weapons: weaponsIn(field(blocks, 'Weapon Proficiencies', 'Weapons')),
    tools: (field(blocks, 'Tool Proficiencies', 'Tools') ?? '')
      .split(/,| and /)
      .map(toolName)
      .filter((t) => t && !/\b(none|choose|one|two|three|any)\b/i.test(t)),
    skills: { count: count(skillText), from: any ? Object.keys(SKILLS) : skillsIn(skillText) },
    subclassLevel,
    ...(subclassLabel ? { subclassLabel } : {}),
    ...(multi ? { multiclass: multi } : {}),
    ...(gear?.length ? { equipment: gear } : {}),
    spellcasting,
    features: done.sort((a, b) => a.level - b.level),
    text: strip(
      bodyText(
        sections(blocks)
          .intro.filter((b) => b.t === 'p' && !/^(\*\*)?source/i.test(b.text) && !/multiclass/i.test(b.text))
          .slice(0, 1),
      ),
    ).slice(0, 1200),
    ...source(blocks, ctx),
  };
  if (!entry.skills.from.length) {
    entry.skills.from = Object.keys(SKILLS);
    notes.push('No skill list found: any skill can be chosen.');
  }
  if (!table) notes.push('No level table found, so feature levels come from the text alone.');
  return { kind: 'class', entry, notes, sure: !!table && !!die && features.length > 3 };
}

function subclassDraft(blocks: Block[], ctx: Context, name: string): Draft {
  const notes: string[] = [];
  const text = lines(blocks).join('\n');
  const [before, after] = name.includes(':') ? name.split(/:\s*/) : ['', name];
  const byName = (s: string) => ctx.library.classes.find((c) => new RegExp(`\\b${c.name}\\b`, 'i').test(s));
  const LABELS: [RegExp, string][] = [
    [/primal path|^path of/i, 'barbarian'],
    [/bard college|^college of/i, 'bard'],
    [/\bdomain\b/i, 'cleric'],
    [/^circle of|druid circle/i, 'druid'],
    [/martial archetype/i, 'fighter'],
    [/monastic tradition|^way of|^warrior of/i, 'monk'],
    [/^oath of|sacred oath/i, 'paladin'],
    [/ranger archetype|ranger conclave/i, 'ranger'],
    [/roguish archetype/i, 'rogue'],
    [/sorcerous origin|sorcery$/i, 'sorcerer'],
    [/otherworldly patron|patron$/i, 'warlock'],
    [/arcane tradition|^school of/i, 'wizard'],
  ];
  const mentions = ctx.library.classes
    .map((c) => ({ c, n: (text.match(new RegExp(`\\b${c.name}\\b`, 'gi')) ?? []).length }))
    .sort((a, b) => b.n - a.n)[0];
  const cls =
    byName(before) ??
    (ctx.url ? byName(ctx.url.replace(/[-:/]/g, ' ')) : undefined) ??
    ctx.library.classes.find((c) => LABELS.some(([re, id]) => id === c.id && (re.test(after) || re.test(name)))) ??
    ctx.library.classes.find((c) => LABELS.some(([re, id]) => id === c.id && re.test(text.slice(0, 600)))) ??
    (mentions?.n ? mentions.c : undefined);
  if (!cls) notes.push('Couldn’t tell which class this belongs to. Choose it before saving.');
  const id = slug(after);
  const { intro, parts } = sections(blocks);
  const features: { id: string; name: string; level: number; body: Block[] }[] = [];
  // "Life Domain Spells" and spellcasting tables often stand above the first heading
  const start = cls?.def?.subclassLevel ?? 1;
  const spellTables = intro.filter(
    (b) =>
      b.t === 'table' &&
      b.rows.slice(0, 2).some((r) => /level/i.test(r[0]) && r.slice(1).some((c) => /spells?\b/i.test(c))),
  );
  const casts = (b: Block) => b.t === 'table' && b.rows.slice(0, 2).some((r) => r.some((c) => /spells known/i.test(c)));
  for (const t of spellTables)
    if (t.t === 'table' && !casts(t)) {
      const called = t.rows[0].length === 1 ? strip(t.rows[0][0]) : 'Bonus Spells';
      features.push({ id: slug(called), name: called, level: start, body: [t] });
    }
  let intros = bodyText(
    intro.filter((b) => !spellTables.includes(b) && !(b.t !== 'table' && /^source/i.test(strip(b.text)))),
  );
  let last: (typeof features)[number] | null = null;
  let lastLevel: number | undefined;
  let depth = 0;
  for (const p of parts) {
    const t = bodyText(p.body);
    const lv = featureLevel(p.name, t);
    if (slug(lv.name) === id && !lv.level) {
      intros = t || intros;
      continue;
    }
    if (last && lv.level === undefined && p.level > depth) {
      last.body.push({ t: 'h', level: p.level, text: p.name }, ...p.body);
      continue;
    }
    // a list of spells has no level of its own: it comes with the subclass
    const level =
      lv.level ??
      lastLevel ??
      ((/spells?\b/i.test(p.name) && p.body.some((b) => b.t === 'table')) ||
      /added to (?:the|your)[^.]*spell list/i.test(t)
        ? start
        : undefined);
    if (level === undefined) {
      if (t) intros += `\n\n${t}`;
      continue;
    }
    if (lv.level === undefined && !(lastLevel === undefined && level === start))
      notes.push(`${lv.name}: no level found, so level ${level} was assumed.`);
    lastLevel = level;
    last = { id: slug(lv.name), name: lv.name, level, body: [...p.body] };
    depth = p.level;
    features.push(last);
  }
  const r = reading(ctx, cls?.def ? termsOf(cls.def) : noTerms());
  const done = features.map((raw) => {
    const out = interpret(raw, raw.body, r);
    const f = { ...raw, text: bodyText(raw.body) };
    if (
      /spells$|spell list/i.test(f.name) ||
      /always (have|has).*prepared|spells table/i.test(f.text) ||
      out.effects?.some((e) => e.type === 'spell-list')
    ) {
      const has = new Set((out.effects ?? []).flatMap((e) => (e.type === 'spell' ? [e.spell] : [])));
      const given = grantedByTable(f.name, f.text, finderOf(ctx)).filter((e) => !has.has(e.spell));
      if (given.length) out.effects = [...(out.effects ?? []), ...given];
      const named = [out, ...(out.choices ?? []).flatMap((c) => c.options ?? [])]
        .flatMap((x) => x.effects ?? [])
        .flatMap((e) => (e.type === 'spell' ? [e.spell] : e.type === 'spell-list' ? (e.spells ?? []) : []));
      const missing = [...new Set(named)].filter((s) => !ctx.library.spells.has(s));
      if (missing.length)
        notes.push(
          `${f.name}: not in your spell library yet: ${missing.map(spellTitle).join(', ')}. Import them, and they can be picked straight away.`,
        );
    }
    return out;
  });
  notes.push(...r.notes);
  if (!done.length) notes.push('No features with levels were found.');
  // spellcasting of its own, as the Eldritch Knight and the Profane Soul have
  const spellcasting = cls?.def?.spellcasting
    ? undefined
    : castingFrom([...spellTables.map((b) => bodyText([b])), ...features.map((f) => bodyText(f.body))].join('\n\n'));
  if (spellcasting)
    for (const f of done) {
      const rest = f.choices?.filter((c) => c.kind !== 'spell');
      if (f.choices && rest!.length < f.choices.length) f.choices = rest!.length ? rest : undefined;
    }
  const entry: Subclass = {
    id,
    name: after,
    classId: cls?.id ?? '',
    text: strip(intros).slice(0, 1200),
    ...(spellcasting ? { spellcasting } : {}),
    features: done,
    ...source(blocks, ctx),
  };
  return { kind: 'subclass', entry, notes, sure: !!cls && done.length > 1 };
}

// ---------------------------------------------------------------- species, backgrounds, feats, items

function speciesDrafts(blocks: Block[], ctx: Context, name: string): Draft[] {
  const { parts } = sections(blocks);
  const isFull = (p: Section) => /ability score increase|creature type/i.test(bodyText(p.body)) && p.body.length > 1;
  const full = parts.filter(isFull);
  if (full.length <= 1) return [speciesDraft(name, blocks, ctx)];
  const known = ctx.library.species.find((s) => slug(name).startsWith(s.id));
  // a page with a "Features" part followed by subraces
  const base =
    full.find((p) => /features|traits/i.test(p.name)) ??
    (/\bspeed\b/i.test(bodyText(full[0].body)) &&
    !full.slice(1).some((p) => /\bspeed\s*(?::|\.|is)/i.test(bodyText(p.body)))
      ? full[0]
      : undefined);
  if (!base && !known) return full.map((p) => speciesDraft(p.name, p.body, ctx));
  const main = base ? speciesDraft(name, base.body, ctx) : undefined;
  return [
    ...(main ? [main] : []),
    ...full
      .filter((p) => p !== base)
      .map((p) => speciesDraft(p.name, p.body, ctx, main ? (main.entry as Species).id : known!.id)),
  ];
}

export function speciesDraft(name: string, b: Block[], ctx: Context, parent?: string): Draft {
  const notes: string[] = [];
  const id = slug(name.replace(/^(species|race|lineage)\s*:\s*/i, ''));
  const abilities: Partial<Record<Ability, number>> = {};
  const choices: Choice[] = [];
  const traits: Feature[] = [];
  let size = 'Medium';
  let speed: number | undefined;
  let languages: string[] | undefined;
  let current: { name: string; text: string } | null = null;
  const raw: { name: string; text: string }[] = [];
  for (const x of b) {
    if (x.t === 'h') {
      current = { name: x.text, text: '' };
      raw.push(current);
      continue;
    }
    if (x.t === 'table') {
      if (current) current.text += `\n${bodyText([x])}`;
      continue;
    }
    const m = /^\*\*(.+?)[.:]?\*\*[.:]?\s*(.*)$/s.exec(x.text) ?? /^([A-Z][\w'’ -]{2,34})[.:]\s+(.+)$/s.exec(x.text);
    if (m) {
      current = { name: strip(m[1]).replace(/[.:]$/, ''), text: strip(m[2]) };
      raw.push(current);
    } else if (current) current.text += `${current.text ? '\n' : ''}${strip(x.text)}`;
  }
  for (const t of raw) {
    if (!t.text) continue;
    if (/^ability score/i.test(t.name)) {
      for (const m of t.text.matchAll(/your (\w+) score increases by (\d)/gi)) {
        const a = abilitiesIn(m[1])[0];
        if (a) abilities[a] = Number(m[2]);
      }
      if (/ability scores each increase by 1/i.test(t.text)) ABILITIES.forEach((a) => (abilities[a] = 1));
      const pick =
        /(one|two|three|a)?\s*(?:other |different )?(?:other )?ability scores?(?: scores)? of your choice increases? by (\d)|increase (one|two|three) (?:other |different )?(?:ability )?scores? (?:of your choice )?by (\d)/gi;
      for (const m of t.text.matchAll(pick))
        choices.push({
          id: `abilities-${choices.length}`,
          label: `Ability increase (+${m[2] ?? m[4]})`,
          kind: 'ability',
          count: String({ two: 2, three: 3 }[(m[1] ?? m[3] ?? '').toLowerCase()] ?? 1),
          amount: Number(m[2] ?? m[4]),
        });
      if (!Object.keys(abilities).length && !choices.length)
        notes.push(`Couldn’t read the ability increase: "${t.text.slice(0, 120)}"`);
    } else if (/^size/i.test(t.name))
      size =
        /small/i.test(t.text) && !/medium/i.test(t.text)
          ? 'Small'
          : /medium or small|small or medium/i.test(t.text)
            ? 'Medium or Small'
            : 'Medium';
    else if (/^speed/i.test(t.name)) {
      speed = Number(/(\d+)/.exec(t.text)?.[1] ?? 30);
      const f = feature('speed', 'Speed', 1, t.text, ctx, notes, true);
      if (f.effects?.some((e) => e.type === 'set'))
        traits.push({ ...f, effects: f.effects.filter((e) => e.type === 'set') });
    } else if (/^languages?$/i.test(t.name)) {
      languages = [
        ...new Set(
          [
            ...t.text.matchAll(
              /\b(Common|Dwarvish|Elvish|Giant|Gnomish|Goblin|Halfling|Orc|Abyssal|Celestial|Deep Speech|Draconic|Infernal|Primordial|Sylvan|Undercommon|Aquan|Auran)\b/g,
            ),
          ].map((m) => m[1]),
        ),
      ];
      const extra = /(one|two) (?:extra|other|additional) languages?|other language/i.exec(t.text);
      if (extra)
        choices.push({
          id: 'language',
          label: 'Extra language',
          kind: 'language',
          count: /two/i.test(extra[0]) ? '2' : '1',
        });
    } else if (!/^(creature type|age|alignment|source|.* traits)$/i.test(t.name))
      traits.push(feature(slug(t.name), t.name, featureLevel('', t.text).level ?? 1, t.text, ctx, notes, true));
  }
  if (choices.length)
    traits.unshift({ id: `${id}-choices`, name: 'Ability and language choices', level: 1, text: '', choices });
  if (!parent && speed === undefined) notes.push('No speed found: 30 feet was assumed.');
  const intro = bodyText(
    b
      .slice(
        0,
        Math.max(
          0,
          b.findIndex((x) => x.t !== 'table' && /^\*\*|^[A-Z][\w ]+[.:] /.test(x.text)),
        ),
      )
      .filter((x) => x.t === 'p' && !/^source/i.test(strip(x.text))),
  );
  if (parent)
    return {
      kind: 'subspecies',
      entry: {
        id,
        speciesId: parent,
        name,
        abilities,
        speed,
        languages,
        features: traits,
        text: intro,
        ...source(b, ctx),
      } as Subspecies,
      notes,
      sure: traits.length > 0,
    };
  return {
    kind: 'species',
    entry: {
      id,
      name: name.replace(/^(species|race|lineage)\s*:\s*/i, ''),
      size,
      speed: speed ?? 30,
      abilities,
      languages: languages?.length ? languages : ['Common'],
      features: traits,
      text: intro,
      ...source(b, ctx),
    } as Species,
    notes,
    sure: traits.length > 0 && speed !== undefined,
  };
}

function backgroundDraft(name: string, b: Block[], ctx: Context): Draft {
  const notes: string[] = [];
  name = name.replace(/^background\s*:\s*/i, '');
  const skills = skillsIn(field(b, 'Skill Proficiencies', 'Skill Proficiency'));
  if (skills.length !== 2) notes.push('Check the skills: two were expected.');
  const tools = field(b, 'Tool Proficiencies', 'Tool Proficiency');
  const langs = field(b, 'Languages', 'Language');
  const abil = abilitiesIn(field(b, 'Ability Scores?'));
  const equip = field(b, 'Equipment');
  const featName = field(b, 'Feat');
  const choices: Choice[] = [];
  const toolList: string[] = [];
  for (const t of (tools ?? '')
    .split(/,| and /)
    .map((x) => x.trim())
    .filter((x) => x && !/^none/i.test(x))) {
    if (/one|any|choose|choice/i.test(t))
      choices.push({
        id: `tool-${choices.length}`,
        label: t,
        kind: 'tool',
        count: '1',
        ...(toolsIn(t) ? { from: toolsIn(t) } : {}),
      });
    else toolList.push(toolName(t));
  }
  if (langs && !/none/i.test(langs))
    choices.push({ id: 'languages', label: 'Languages', kind: 'language', count: String(count(langs)) });
  if (abil.length === 3)
    choices.push({
      id: 'abilities',
      label: 'Background ability increases',
      kind: 'ability',
      count: '3',
      from: abil,
      repeat: true,
      text: 'Place three points. No ability can take more than two.',
    });
  else if (ctx.edition === '2024') notes.push('2024 backgrounds give three ability options, but they weren’t found.');
  const { parts } = sections(b);
  const inline = b.flatMap((x) => {
    const m = x.t === 'p' ? /^\*\*Feature:?\s*(.+?)[.:]?\*\*[.:]?\s*(.*)$/i.exec(x.text) : null;
    return m ? [{ name: m[1], text: m[2] }] : [];
  });
  const feats = [
    ...parts
      .filter((p) => /^features?\b/i.test(p.name))
      .map((p) => ({ name: p.name.replace(/^features?\s*:?\s*/i, '') || 'Feature', text: bodyText(p.body) })),
    ...inline,
  ];
  const features: Feature[] = feats.map((f) => ({ id: slug(f.name), name: f.name, level: 1, text: f.text }));
  if (choices.length)
    features.push({ id: `${slug(name)}-choices`, name: 'Background choices', level: 1, text: '', choices });
  const { gear, unknown } = parseGear(equip ? [equip] : [], ctx.library.items);
  const entry: Background = {
    id: slug(name),
    name,
    skills,
    tools: toolList,
    abilityOptions: abil.length === 3 ? abil : undefined,
    feat: featName ? slug(featName.replace(/\(.*\)/, '')) : undefined,
    features,
    text: bodyText(b.filter((x) => x.t === 'p' && !/^\*\*|:/.test(x.text)).slice(0, 2)),
    equipment: gear.length ? gear : undefined,
    ...source(b, ctx),
  };
  if (unknown.length)
    notes.push(`Equipment that isn’t in the library, so it’s added as plain text: ${unknown.join(', ')}.`);
  return { kind: 'background', entry, notes, sure: skills.length === 2 };
}

export function featDraft(name: string, b: Block[], ctx: Context): Draft {
  const notes: string[] = [];
  name = name.replace(/^feat\s*:\s*/i, '');
  const pre = field(b, 'Prerequisites?') ?? /\(prerequisite:?\s*([^)]+)\)/i.exec(lines(b).join('\n'))?.[1];
  const body = b.filter((x) => !(x.t !== 'table' && /^(source|prerequisites?)\s*:/i.test(strip(x.text))));
  const text = bodyText(body);
  const f = feature(slug(name), name, 1, text, ctx, notes, true);
  const lv = /level (\d+)|(\d+)(?:st|nd|rd|th) level/i.exec(pre ?? '');
  const score = /(strength|dexterity|constitution|intelligence|wisdom|charisma)(?: score)?(?: of)? (\d+)/i.exec(
    pre ?? '',
  );
  const category = /origin feat/i.test(text)
    ? 'origin'
    : /epic boon/i.test(text)
      ? 'epic-boon'
      : /fighting style feat/i.test(text)
        ? 'fighting-style'
        : 'general';
  const choices: Choice[] = [];
  // "Increase your Strength or Dexterity score by 1": a choice, not a fixed bonus
  const inc =
    /increase your ((?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?:,? (?:or |and )?(?:strength|dexterity|constitution|intelligence|wisdom|charisma))+) (?:score )?by 1/i.exec(
      text,
    ) ?? /increase (one ability score of your choice|an ability score of your choice) by 1/i.exec(text);
  if (inc) {
    const from = abilitiesIn(inc[1]);
    choices.push({
      id: 'ability',
      label: `${name}: ability increase`,
      kind: 'ability',
      count: '1',
      ...(from.length ? { from } : {}),
    });
    f.effects = f.effects?.filter((e) => e.type !== 'ability');
  }
  if (pre && !lv && !score) notes.push(`Prerequisite shown but not checked: ${pre}`);
  const entry: Feat = {
    id: f.id,
    name,
    text,
    category,
    ...(f.effects?.length ? { effects: f.effects } : {}),
    ...(f.resources ? { resources: f.resources } : {}),
    ...(choices.length ? { choices } : {}),
    ...(lv ? { level: Number(lv[1] ?? lv[2]) } : {}),
    ...(pre
      ? { prereqText: pre, ...(score ? { prereq: `${abilitiesIn(score[1])[0]}Score >= ${score[2]}` } : {}) }
      : {}),
    ...source(b, ctx),
  };
  return { kind: 'feat', entry, notes, sure: text.length > 40 };
}

export function itemDraft(name: string, b: Block[], ctx: Context): Draft {
  const notes: string[] = [];
  const [first, ...rest] = lines(b).filter((l) => !/^source/i.test(l));
  const text = rest.join('\n\n') || first || '';
  const rarity = /very rare|uncommon|common|rare|legendary|artifact/i.exec(first ?? '')?.[0];
  const m = itemMechanics(slug(name), name, `${first ?? ''}\n\n${text}`, ctx.library.items, inferOpts(ctx).spellId);
  notes.push(...m.notes);
  const entry: Item = {
    id: slug(name),
    name,
    kind: 'magic',
    category: first?.split(/[,(]/)[0].trim(),
    rarity: rarity ? titleCase(rarity) : undefined,
    attunement: /requires attunement/i.test(first ?? text) || undefined,
    text,
    ...m.mechanics,
    ...source(b, ctx),
  };
  return { kind: 'item', entry, notes, sure: !!rarity };
}

// ---------------------------------------------------------------- spells

const SCHOOLS = 'abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation';
function spellDrafts(blocks: Block[], ctx: Context, name: string): Draft[] {
  const { parts } = sections(blocks);
  const each = parts.filter((p) => /casting time/i.test(bodyText(p.body)));
  if (each.length > 1) return each.map((p) => spellDraft(p.name, p.body, ctx));
  const own = each[0] && slug(each[0].name) !== slug(name) && !ctx.title ? each[0].name : name || each[0]?.name;
  return [
    spellDraft(
      own ?? 'Unnamed',
      blocks.filter((b) => !(b.t === 'h' && slug(b.text) === slug(own ?? ''))),
      ctx,
    ),
  ];
}
export function spellDraft(name: string, b: Block[], ctx: Context): Draft {
  const notes: string[] = [];
  const ls = lines(b);
  const typeLine = ls.find((l) => new RegExp(`\\b(${SCHOOLS})\\b`, 'i').test(l) && l.length < 140) ?? '';
  const lv = /cantrip/i.test(typeLine)
    ? 0
    : Number(/(\d)(?:st|nd|rd|th)?[- ]level|level (\d)/i.exec(typeLine)?.slice(1).find(Boolean) ?? NaN);
  if (Number.isNaN(lv)) notes.push('Spell level not found: level 1 was assumed.');
  const school = new RegExp(SCHOOLS, 'i').exec(typeLine)?.[0];
  const time = field(b, 'Casting Time') ?? '1 action';
  const comp = field(b, 'Components?') ?? '';
  const duration = field(b, 'Duration') ?? 'Instantaneous';
  const listText =
    field(b, 'Spell Lists?', 'Classes', 'Class') ??
    /\(([^)]*(?:bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)[^)]*)\)/i.exec(typeLine)?.[1] ??
    '';
  const classes = [
    ...new Set(
      [...ctx.library.classes.map((c) => c.name), 'Artificer']
        .filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(listText))
        .map(slug),
    ),
  ];
  if (!classes.length) notes.push('No class list found, so no class will see this spell until you add one.');
  const meta = /^(source|casting time|range|components?|duration|spell lists?|classes|class|level|school)\s*[:.]/i;
  const textBlocks = b
    .filter(
      (x) => x.t === 'table' || !(meta.test(strip(x.text)) || strip(x.text) === typeLine || strip(x.text) === name),
    )
    .map((x) => (x.t !== 'table' && /\bduration:/i.test(x.text) ? { ...x, text: '' } : x));
  const full = bodyText(textBlocks.filter((x) => x.t === 'table' || x.text));
  const hm =
    /(?:\*\*)?(at higher levels|using a higher[- ]level spell slot|cantrip upgrade)[.:]?(?:\*\*)?[.:]?\s*/i.exec(full);
  const text = (hm ? full.slice(0, hm.index) : full).trim();
  const higher = hm ? full.slice(hm.index + hm[0].length).trim() : undefined;
  const dice =
    /(\d+)d(\d+)(?: \+ \d+)? (acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder|bludgeoning|piercing|slashing) damage/i.exec(
      text,
    );
  const heal = !dice ? /regains?[^.]*?(\d+)d(\d+)/i.exec(text) : null;
  const d = dice ?? heal;
  const up = /increases? by (\d+)d(\d+) for (?:each|every) (?:spell )?slot level above/i.exec(higher ?? '');
  const level = Number.isNaN(lv) ? 1 : lv;
  const plus = heal && /spellcasting ability modifier/i.test(text) ? ' + MOD' : '';
  const table = d
    ? level === 0
      ? Object.fromEntries(
          [
            [1, 1],
            [5, 2],
            [11, 3],
            [17, 4],
          ].map(([l, n]) => [l, `${n * Number(d[1])}d${d[2]}`]),
        )
      : Object.fromEntries(
          Array.from({ length: up ? 10 - level : 1 }, (_, i) => [
            level + i,
            `${Number(d[1]) + i * Number(up?.[1] ?? 0)}d${d[2]}${plus}`,
          ]),
        )
    : undefined;
  const entry: Spell = {
    id: slug(name),
    name,
    level,
    school: titleCase(school ?? 'Evocation'),
    classes,
    time: time.replace(/\s*\(?or ritual\)?|\s*\(ritual\)/i, ''),
    range: field(b, 'Range') ?? 'Self',
    components: comp.replace(/\(.*\)/, '').trim(),
    material: /\((.*)\)/.exec(comp)?.[1],
    duration,
    concentration: /concentration/i.test(duration) || undefined,
    ritual: /ritual/i.test(`${typeLine} ${time}`) || undefined,
    text,
    higher,
    attack: /ranged spell attack/i.test(text) ? 'ranged' : /melee spell attack/i.test(text) ? 'melee' : undefined,
    save: abilitiesIn(/(\w+) saving throw/i.exec(text)?.[1])[0],
    damageType: dice?.[3].toLowerCase(),
    dice: table,
    heals: heal ? true : undefined,
    ...source(b, ctx),
  };
  return { kind: 'spell', entry, notes, sure: !!school && !Number.isNaN(lv) && !!comp };
}

/** Spells or items from a table with headings. */
export function fromRows(rows: Record<string, string>[], ctx: Context): Draft[] {
  const get = (r: Record<string, string>, ...k: string[]) =>
    k.map((x) => Object.entries(r).find(([n]) => n === x || n.startsWith(x))?.[1]).find(Boolean) ?? '';
  return rows
    .filter((r) => get(r, 'name', 'spell'))
    .map((r): Draft => {
      const name = get(r, 'name', 'spell');
      const text = get(r, 'description', 'text', 'desc', 'effect');
      if ('school' in r || Object.keys(r).some((k) => /casting/.test(k))) {
        const lvl = get(r, 'level');
        const blocks: Block[] = [
          {
            t: 'p',
            text: /cantrip|^0/i.test(lvl)
              ? `${get(r, 'school')} cantrip`
              : `Level ${parseInt(lvl, 10) || 1} ${get(r, 'school')}${/^(y|t|1|x)/i.test(get(r, 'ritual')) ? ' (ritual)' : ''}`,
          },
          ...(
            [
              ['Casting Time', 'casting', 'time'],
              ['Range', 'range'],
              ['Components', 'components'],
              ['Duration', 'duration'],
              ['Classes', 'class', 'spell list'],
            ] as string[][]
          ).map(([l, ...k]): Block => ({ t: 'p', text: `${l}: ${get(r, ...k)}` })),
          { t: 'p', text },
        ];
        const d = spellDraft(name, blocks, ctx);
        if (/^(y|t|1|x)/i.test(get(r, 'concentration'))) (d.entry as Spell).concentration = true;
        return d;
      }
      return featDraft(
        name,
        [
          { t: 'p', text },
          ...(get(r, 'prereq') ? [{ t: 'p' as const, text: `Prerequisite: ${get(r, 'prereq')}` }] : []),
        ],
        ctx,
      );
    });
}
