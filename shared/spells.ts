/** Which spells may be picked: finding a spell by any of its names, and reading what a feature adds to a class's list. */
import type { Caster, Choice, Content, Effect, Feature, Mechanics, Option, Spell, Spellcasting } from './types.ts';
import { slug, stepFormula, title } from './util.ts';

// ---------------------------------------------------------------- names

/** The free rules leave out wizards' names ("Bigby's Hand" is "Arcane Hand" there), and Kammerer's file has a few typos. */
const TYPOS: Record<string, string> = {
  'armor-of-frost': 'armor-of-agathys',
  'arms-of-hatred': 'arms-of-hadar',
  'hunger-of-hatred': 'hunger-of-hadar',
  'dissonent-whispers': 'dissonant-whispers',
};
const RENAMED: Record<string, string> = {
  ...TYPOS,
  'bigbys-hand': 'arcane-hand',
  'mordenkainens-sword': 'arcane-sword',
  'nystuls-magic-aura': 'arcanists-magic-aura',
};
const WIZARDS =
  'abi-dalzims|aganazzars|bigbys|drawmijs|evards|galders|jims|leomunds|maximilians|melfs|mordenkainens|nathairs|nystuls|otilukes|ottos|rarys|raulothims|snillocs|tashas|tensers|vecnas';
const lead = new RegExp(`^(?:${WIZARDS})-`);
const key = (s: string) => {
  const id = slug(s);
  return (RENAMED[id] ?? id).replace(lead, '').replace(/-/g, '');
};
export type Finder = (name: string) => string | undefined;
/** Looks a spell up by its id, its name, or the other name it goes by. */
export function spellFinder(spells: Record<string, { name: string }> | Iterable<string>): Finder {
  const all: [string, string][] =
    Symbol.iterator in Object(spells)
      ? [...(spells as Iterable<string>)].map((id) => [id, id])
      : Object.entries(spells as Record<string, { name: string }>).map(([id, s]) => [id, s.name]);
  const ids = new Set(all.map(([id]) => id));
  const by = new Map<string, string>();
  for (const [id, name] of all) for (const k of [key(id), key(name)]) if (!by.has(k)) by.set(k, id);
  return (n) => {
    const id = slug(n);
    return ids.has(id) ? id : by.get(key(n));
  };
}
/** "tashas-caustic-brew" → "Tasha's Caustic Brew" */
export const spellTitle = (id: string) =>
  title((TYPOS[id] ?? id).replace(/-/g, ' '))
    .replace(/\bOr\b/, 'or')
    .replace(new RegExp(`^(${WIZARDS.replace(/-/g, ' ')}|crusaders|hunters)\\b`, 'i'), (m) => m.replace(/s$/, "'s"));

/** Splits "detect evil and good, aid and silence" into spells: names that hold an "and" of their own stay whole. */
function namesIn(s: string, find: Finder): string[] {
  const out: string[] = [];
  for (const chunk of s.replace(/\([^)]*\)|\*/g, ' ').split(/[,;|]/)) {
    const words = chunk
      .trim()
      .replace(/^and /i, '')
      .replace(/[.:]+$/, '')
      .split(/\s+and\s+/i);
    for (let i = 0; i < words.length;) {
      let n = words.length - i;
      while (n > 1 && !find(words.slice(i, i + n).join(' and '))) n--;
      const name = words
        .slice(i, i + n)
        .join(' and ')
        .trim();
      i += n;
      if (
        !name ||
        name.length > 45 ||
        /\b(?:another|based on|following|your choice|table|these|those|spells?|list)\b/i.test(name) ||
        !/^[a-z]/i.test(name)
      )
        continue;
      out.push(find(name) ?? slug(name));
    }
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------- what a feature's text adds

const CASTERS = ['artificer', 'bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'];
const CUE =
  /added to (?:the|your)[^.\n]*spell lists?|expanded [\w ]*spell|as (?:\w+) spells: |\bspell level \||you can (?:also )?learn \w+ spells|new (?:prepared )?spells? from the/i;
interface Row {
  level: number;
  cells: string[];
}
interface Table {
  title: string;
  head: string[];
  rows: Row[];
}
/** Tables of levels, as they look once a page has been turned into text: "1st | Bless, Cure Wounds". */
function levelTables(text: string): Table[] {
  const out: Table[] = [];
  let above: string[] = [];
  let now: Table | null = null;
  for (const raw of text.split('\n')) {
    const l = raw.replace(/\*\*/g, '').trim();
    const m = /^(\d{1,2})(?:st|nd|rd|th)?(?:[- ]level)?\s*[|:]\s*(.+)$/i.exec(l);
    if (m) {
      if (!now) {
        const head = above.at(-1)?.includes('|') ? above.at(-1)! : '';
        now = {
          title: (head ? above.at(-2) : above.at(-1)) ?? '',
          head: head.split('|').map((x) => x.trim()),
          rows: [],
        };
        out.push(now);
      }
      now.rows.push({ level: Number(m[1]), cells: m[2].split('|').map((x) => x.trim()) });
    } else {
      now = null;
      if (l) above = [...above.slice(-2), l];
    }
  }
  return out;
}
const isCasting = (t: Table) => t.head.some((h) => /known|slots?\b/i.test(h));

interface Widening {
  effect?: Extract<Effect, { type: 'spell-list' }>;
  /** "Dao Spells | Djinni Spells": only one column is yours */ choice?: Choice;
}
/** Spells a feature adds to the list you pick from, as a warlock's patron does. They aren't given: they still have to be learned. */
export function widening(name: string, text: string, find: Finder): Widening | undefined {
  if (!CUE.test(`${name}\n${text}`)) return undefined;
  const plain = text.replace(/\*\*/g, '');
  const spells = new Set<string>();
  const lists = new Set<string>();
  const add = (l: string[]) => l.forEach((x) => spells.add(x));
  for (const m of plain.matchAll(/(?:^|[.\n:]\s*)([^.\n:]+?) (?:is|are) added to (?:the|your)[^.\n]*?spell list/gi))
    add(namesIn(m[1].replace(/^(?:the )?spells? /i, ''), find));
  for (const m of plain.matchAll(/as \w+ spells: ([^.\n]+)/gi)) add(namesIn(m[1], find));
  for (const m of plain.matchAll(
    /you can (?:also )?learn (\w+) spells|new (?:prepared )?spells? from the ([^.\n]+) spell lists?/gi,
  ))
    for (const c of CASTERS) if (new RegExp(`\\b${c}\\b`, 'i').test(m[1] ?? m[2])) lists.add(c);
  let choice: Choice | undefined;
  if (/added to|expanded|spell level \|/i.test(`${name}\n${plain}`))
    for (const t of levelTables(plain)) {
      if (
        isCasting(t) ||
        !/spell/i.test(`${name} ${t.title} ${t.head.join(' ')}`) ||
        (/level/i.test(t.head[0]) &&
          !/spell level/i.test(t.head[0]) &&
          !/expanded/i.test(`${name} ${t.title}`) &&
          !/added to/i.test(plain))
      )
        continue;
      const kinds =
        t.head.length > 3 && t.rows.every((r) => r.cells.length === t.head.length - 1)
          ? t.head.slice(2).map((h) => h.replace(/ spells?$/i, ''))
          : [];
      for (const r of t.rows) add(namesIn((kinds.length ? r.cells.slice(0, 1) : r.cells).join(', '), find));
      if (kinds.length)
        choice = {
          id: 'spell-kind',
          label: 'Which spells are added',
          kind: 'option',
          count: '1',
          options: kinds.map((k, i): Option => {
            const own = [...new Set(t.rows.flatMap((r) => namesIn(r.cells[i + 1], find)))];
            return {
              id: slug(k),
              name: k,
              text: `Adds ${own.map(spellTitle).join(', ')}.`,
              effects: [{ type: 'spell-list', spells: own }],
            };
          }),
        };
    }
  if (!spells.size && !lists.size && !choice) return undefined;
  return {
    ...(spells.size || lists.size
      ? {
          effect: {
            type: 'spell-list',
            ...(spells.size ? { spells: [...spells] } : {}),
            ...(lists.size ? { lists: [...lists] } : {}),
          },
        }
      : {}),
    choice,
  };
}
/** "Cleric Level | Spells": always ready from that level on. */
export function grantedByTable(name: string, text: string, find: Finder): Extract<Effect, { type: 'spell' }>[] {
  if (widening(name, text, find)) return [];
  const out = new Map<string, Extract<Effect, { type: 'spell' }>>();
  for (const t of levelTables(text)) {
    if (
      isCasting(t) ||
      !/spell/i.test(`${name} ${t.title} ${t.head.slice(1).join(' ')}`) ||
      t.head.slice(1).some((h) => /distance|^\d/i.test(h))
    )
      continue;
    for (const r of t.rows)
      for (const spell of namesIn(r.cells.join(', '), find))
        if (!out.has(spell)) out.set(spell, { type: 'spell', spell, when: `classLevel >= ${r.level}` });
  }
  return [...out.values()];
}
/** A subclass that brings spellcasting of its own has a table of the spells known at each level. */
export function castingFrom(text: string): Spellcasting | undefined {
  const t = levelTables(text).find((x) => x.head.some((h) => /spells known/i.test(h)));
  if (!t) return undefined;
  const column = (re: RegExp) => {
    const i = t.head.findIndex((h) => re.test(h)) - 1;
    const by = new Map(t.rows.map((r) => [r.level, parseInt(r.cells[i], 10) || 0]));
    let last = 0;
    return stepFormula(Array.from({ length: 20 }, (_, l) => (last = by.get(l + 1) ?? last)));
  };
  const plain = text.replace(/\*\*/g, '');
  const list = CASTERS.find((c) => new RegExp(`\\b${c} (?:spell list|cantrips?|spells?)\\b`, 'i').test(plain));
  if (!list) return undefined;
  const pact = t.head.some((h) => /slot level/i.test(h));
  const said =
    /(intelligence|wisdom|charisma) is your spellcasting ability|spellcasting ability (?:for [\w ]+? )?is (?:your )?(intelligence|wisdom|charisma)/i.exec(
      plain,
    );
  const word = (said?.[1] ?? said?.[2])?.toLowerCase().slice(0, 3) as 'int' | 'wis' | 'cha' | undefined;
  // "your chosen Hemocraft ability (Intelligence or Wisdom)": decided by an earlier choice
  const either =
    /\(?(intelligence|wisdom|charisma) or (intelligence|wisdom|charisma)\)? is your spellcasting ability/i.exec(plain);
  const own = /your (?:chosen )?(\w+) ability \(/i.exec(plain)?.[1];
  const ab = (s: string) => s.toLowerCase().slice(0, 3) as 'int' | 'wis' | 'cha';
  return {
    ability: either
      ? ab(either[1])
      : (word ??
        (list === 'wizard' || list === 'artificer'
          ? 'int'
          : ['cleric', 'druid', 'ranger'].includes(list)
            ? 'wis'
            : 'cha')),
    progression: pact ? 'third-pact' : 'third',
    mode: 'known',
    cantrips: t.head.some((h) => /cantrips known/i.test(h)) ? column(/cantrips known/i) : '0',
    count: column(/spells known/i),
    list,
    ...(either && own ? { or: { ability: ab(either[2]), when: `has('${slug(own)}-${ab(either[2])}')` } } : {}),
  };
}

// ---------------------------------------------------------------- applying it

type Any = Record<string, any>;
/** One feature with what its text adds to the spell list. Returns the same object when there is nothing to add. */
export function withWidening<T extends Mechanics & { name: string; text: string; choices?: Choice[] }>(
  f: T,
  find: Finder,
): T {
  if (f.effects?.some((e) => e.type === 'spell-list') || f.choices?.some((c) => c.id === 'spell-kind')) return f;
  const w = widening(f.name, f.text ?? '', find);
  if (!w) return f;
  // an earlier version gave these away for free
  const listed = new Set([
    ...(w.effect?.spells ?? []),
    ...(w.choice?.options ?? []).flatMap((o) =>
      o.effects!.flatMap((e) => (e.type === 'spell-list' ? (e.spells ?? []) : [])),
    ),
  ]);
  const rest = (f.effects ?? []).filter((e) => !(e.type === 'spell' && e.when && listed.has(find(e.spell) ?? e.spell)));
  const effects = [...rest, ...(w.effect ? [w.effect] : [])];
  return {
    ...f,
    effects: effects.length ? effects : undefined,
    ...(w.choice ? { choices: [...(f.choices ?? []), w.choice] } : {}),
  };
}
/** The same for a whole entry, and spellcasting for a subclass that has a table of its own. */
export function withSpells<T extends Any>(entry: T, list: string, find: Finder, classCasts = false): T {
  let out: Any = entry;
  if (list === 'feats') return withWidening(entry as unknown as Feature, find) as unknown as T;
  const features = entry.features as Feature[] | undefined;
  if (features) {
    const next = features.map((f) => withWidening(f, find));
    if (next.some((f, i) => f !== features[i])) out = { ...out, features: next };
  }
  if (
    list === 'subclasses' &&
    !entry.spellcasting &&
    !classCasts &&
    features?.some((f) => /spells known/i.test(f.text))
  ) {
    const spellcasting = castingFrom(features.map((f) => f.text).join('\n\n'));
    if (spellcasting) out = { ...out, spellcasting };
  }
  return out as T;
}
/** Replaces spell ids the library knows under another name. Copies only what changes. */
export function renamed<T>(x: T, spells: Record<string, unknown>, find: Finder): T {
  const id = (s: unknown) => (typeof s === 'string' && !spells[s] ? (find(s) ?? TYPOS[s] ?? s) : s);
  const walk = (v: any): any => {
    if (Array.isArray(v)) {
      let same = true;
      const n = v.map((y) => {
        const z = walk(y);
        if (z !== y) same = false;
        return z;
      });
      return same ? v : n;
    }
    if (!v || typeof v !== 'object') return v;
    let out = v;
    for (const k in v) {
      const was = v[k];
      const now =
        k === 'spell'
          ? id(was)
          : k === 'spells' && v.type === 'spell-list'
            ? (was as string[]).some((s) => id(s) !== s)
              ? was.map(id)
              : was
            : typeof was === 'object'
              ? walk(was)
              : was;
      if (now !== was) {
        if (out === v) out = { ...v };
        out[k] = now;
      }
    }
    return out;
  };
  return walk(x);
}

/** Why this spell may be picked: '' when it's on the class's own list, else the feature that adds it; undefined when it may not. */
export function learnable(s: Spell, k: Pick<Caster, 'list' | 'extra' | 'lists'>): string | undefined {
  if (s.classes.includes(k.list)) return '';
  return k.extra[s.id] ?? k.lists.find((l) => s.classes.includes(l.id))?.source;
}

/** Spells that features name but the library doesn't have, with what names them. */
export function missingSpells(content: Content): { id: string; name: string; by: string[] }[] {
  const out = new Map<string, Set<string>>();
  const walk = (v: any, who: string): void => {
    if (Array.isArray(v)) {
      v.forEach((x) => walk(x, who));
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (v.type === 'spell' || v.type === 'spell-list')
      for (const id of (v.type === 'spell' ? [v.spell] : (v.spells ?? [])) as string[])
        if (id && !content.spells[id]) {
          if (!out.has(id)) out.set(id, new Set());
          out.get(id)!.add(who);
        }
    for (const k in v) if (typeof v[k] === 'object') walk(v[k], who);
  };
  for (const l of ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'feats', 'optionSets'] as const)
    for (const e of Object.values(content[l])) walk(e, e.name);
  return [...out]
    .map(([id, by]) => ({ id, name: spellTitle(id), by: [...by] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** Where a spell's page is on the wiki for each edition. */
export const spellPage = (id: string, edition: Content['edition']) =>
  edition === '2014' ? `https://dnd5e.wikidot.com/spell:${id}` : `http://dnd2024.wikidot.com/spell:${id}`;
