/** Which spells may be picked: finding a spell by any of its names, and reading what a feature adds to a class's list. */
import type {
  Caster,
  Choice,
  Content,
  Effect,
  Feature,
  Mechanics,
  Option,
  Spell,
  Spellcasting,
  Subclass,
} from './types.ts';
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
const SCHOOLS = 'abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation';
/** "you can choose it from the cleric spell list as well": another class's whole list */
const ALSO = /choose (?:it|the new spell) from the ([^.\n]*?)spell list/i;
const CUE =
  /choose (?:it|the new spell) from the [^.\n]*?spell list|added to (?:the|your)[^.\n]*spell lists?|expanded [\w ]*spell|as (?:\w+) spells: |\bspell level \||you can (?:also )?learn \w+ spells|new (?:prepared )?spells? from the/i;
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
  const also = ALSO.exec(plain)?.[0] && /choose (?:it|the new spell) from the [^.\n]*/i.exec(plain)![0];
  if (also) for (const c of CASTERS) if (new RegExp(`\\b${c}\\b`, 'i').test(also)) lists.add(c);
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
const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();
/** Spells a feature lets you pick, in words: "You learn one druid cantrip of your choice". */
export function spellPicks(name: string, text: string, find: Finder): Choice[] {
  const plain = text.replace(/\*\*/g, '');
  // the class's own cantrips are counted by its table
  if (/^(?:spellcasting|pact magic)\b/i.test(name) || /cantrips? known column|known column of/i.test(plain)) return [];
  const out: Choice[] = [];
  const any = /from any (?:class|spell list)/i;
  const m = new RegExp(
    `\\b(?:learn|know|gain) (one|two|three|four|an?) (?:additional |extra )?(?:(${SCHOOLS}) )?(?:(${CASTERS.join('|')}) )?cantrips?((?: of your choice)?[^.\\n]*)`,
    'i',
  ).exec(plain);
  if (m) {
    const list = (
      m[3] ?? new RegExp(`(?:from|on) the (${CASTERS.join('|')})(?:['’]s)? (?:spell )?list`, 'i').exec(m[4])?.[1]
    )?.toLowerCase();
    if (list || any.test(m[4]))
      out.push({
        id: `cantrip-${list ?? 'any'}`,
        label: `${m[2] || list ? `${cap(m[2] ?? list!)} c` : 'C'}antrip${COUNT[m[1].toLowerCase()] > 1 ? 's' : ''}`,
        kind: 'spell',
        count: String(COUNT[m[1].toLowerCase()]),
        ...(list ? { from: [list] } : {}),
        ...(m[2] ? { schools: [cap(m[2])] } : {}),
        spellLevel: 0,
      });
  }
  const either = /either (?:the )?([\w '’]+?) or (?:the )?([\w '’]+?) cantrip/i.exec(plain);
  const two = either?.slice(1).map((x) => find(x));
  if (either && two!.every(Boolean))
    out.push({
      id: 'which-cantrip',
      label: 'Cantrip',
      kind: 'option',
      count: '1',
      options: two!.map((id, i): Option => ({
        id: id!,
        name: title(either[i + 1]),
        text: `You learn ${either[i + 1].toLowerCase()}.`,
        effects: [{ type: 'spell', spell: id! }],
      })),
    });
  const each = new RegExp(
    `spells from the (${CASTERS.join('|')}) spell list, one (?:each of|from each of[^:.]*:) ([^.\\n]+)`,
    'i',
  ).exec(plain);
  if (each)
    for (const [, n] of each[2].matchAll(/(\d)(?:st|nd|rd|th)/g))
      out.push({
        id: `level-${n}-spell`,
        label: `Level ${n} ${each[1].toLowerCase()} spell`,
        kind: 'spell',
        count: '1',
        from: [each[1].toLowerCase()],
        spellLevel: Number(n),
      });
  const ritual = /choose (one|two|three) 1st-level spells? that ha(?:ve|s) the ritual tag from any class/i.exec(plain);
  if (ritual)
    out.push({
      id: 'rituals',
      label: 'Rituals',
      kind: 'spell',
      count: String(COUNT[ritual[1].toLowerCase()]),
      spellLevel: 1,
      only: ['ritual'],
    });
  return out;
}
/** "must be from the enchantment and illusion schools, except one at each of 3rd, 8th, 14th and 20th level" */
export function schoolLimit(text: string): Spellcasting['limit'] {
  const plain = text.replace(/\*\*/g, '');
  const m =
    new RegExp(
      `must (?:be|choose|come)\\b[^.\\n]{0,40}?\\b(${SCHOOLS})(?: (?:and|or) (${SCHOOLS}))?\\b[^.\\n]*?\\b(?:schools?|spells?)\\b`,
      'i',
    ).exec(plain) ?? undefined;
  if (!m) return undefined;
  const at =
    /except (?:for )?one (?:spell )?at each of ([^.\n]*?)[- ]levels?|spells? you learn at ([^.\n]*?)[- ]levels?[^.\n]*? any school/i.exec(
      plain,
    );
  const levels = new Set([...(at?.[1] ?? at?.[2] ?? '').matchAll(/\d+/g)].map(Number));
  // "three spells, two of which must be": the third is free from the start
  if (/three 1st-level [\w ]*?spells of your choice, two of which/i.test(plain)) levels.add(3);
  return {
    schools: [m[1], m[2]].filter(Boolean).map(cap),
    free: stepFormula(Array.from({ length: 20 }, (_, i) => [...levels].filter((l) => l <= i + 1).length)),
  };
}
/** What short sources leave out about these two. Only in the 2014 rules: the 2024 ones dropped the schools. */
const FREE = 'step(classLevel, 3,1, 8,2, 14,3, 20,4)';
const HELD: Record<string, Pick<Spellcasting, 'limit' | 'always'>> = {
  'eldritch-knight': { limit: { schools: ['Abjuration', 'Evocation'], free: FREE } },
  'arcane-trickster': { limit: { schools: ['Enchantment', 'Illusion'], free: FREE }, always: ['mage-hand'] },
};
/** The rules a subclass's own spellcasting comes with, from its text or, for the two everyone knows, from here. */
function held(entry: { id: string; features?: Feature[] }, sc: Spellcasting, edition?: string): Spellcasting {
  const text = (entry.features ?? []).map((f) => f.text).join('\n');
  const known = edition === '2014' ? HELD[entry.id] : undefined;
  const limit = sc.limit ?? schoolLimit(text) ?? known?.limit;
  const always = sc.always ?? known?.always;
  return limit === sc.limit && always === sc.always
    ? sc
    : { ...sc, ...(limit ? { limit } : {}), ...(always ? { always } : {}) };
}

/** The subclass with those rules in place. A limit with no schools in it says the DM wants none. */
export function heldTo(s: Subclass, edition?: string): Subclass {
  const spellcasting = s.spellcasting && held(s, s.spellcasting, edition);
  return spellcasting === s.spellcasting ? s : { ...s, spellcasting };
}

/** Pact magic at a third of the pace, for pages that mention the table but lost it: [level, cantrips, spells, slot level] */
const THIRD_PACT: Table = {
  title: '',
  head: ['Level', 'Cantrips Known', 'Spells Known', 'Slot Level'],
  rows: [
    [3, 2, 2, 1],
    [5, 2, 3, 1],
    [7, 2, 4, 2],
    [9, 2, 5, 2],
    [10, 3, 5, 2],
    [11, 3, 6, 2],
    [13, 3, 7, 3],
    [15, 3, 8, 3],
    [17, 3, 9, 3],
    [19, 3, 10, 4],
    [20, 3, 11, 4],
  ].map(([level, ...cells]) => ({ level, cells: cells.map(String) })),
};
/** A subclass that brings spellcasting of its own has a table of the spells known at each level. */
export function castingFrom(text: string): Spellcasting | undefined {
  const t =
    levelTables(text).find((x) => x.head.some((h) => /spells known/i.test(h))) ??
    (/spells known column/i.test(text) && /slots are the same level/i.test(text) && /at 3rd level/i.test(text)
      ? THIRD_PACT
      : undefined);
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
const asksSpell = (x: unknown) => /"kind":"(?:spell|feat)"/.test(JSON.stringify(x ?? null));
/** Asks for the spells a feature's text lets you pick, where nothing asks yet. */
export function withPicks<T extends Mechanics & { name: string; text: string; choices?: Choice[] }>(
  f: T,
  find: Finder,
): T {
  if (!f.text || asksSpell(f.choices)) return f;
  const picks = spellPicks(f.name, f.text, find).filter((p) => !f.choices?.some((c) => c.id === p.id));
  return picks.length ? { ...f, choices: [...(f.choices ?? []), ...picks] } : f;
}
/** The same for a whole entry, and spellcasting for a subclass that has a table of its own. */
export function withSpells<T extends Any>(
  entry: T,
  list: string,
  find: Finder,
  classCasts = false,
  edition?: string,
): T {
  let out: Any = entry;
  const read = (f: Feature) => withPicks(withWidening(f, find), find);
  if (list === 'feats') return read(entry as unknown as Feature) as unknown as T;
  const features = entry.features as Feature[] | undefined;
  if (features) {
    const next = features.map(read);
    if (next.some((f, i) => f !== features[i])) out = { ...out, features: next };
  }
  if (
    list === 'subclasses' &&
    !entry.spellcasting &&
    !classCasts &&
    features?.some((f) => /spells known/i.test(f.text))
  ) {
    const spellcasting = castingFrom(features.map((f) => f.text).join('\n\n'));
    // its cantrips are counted there, so they aren't asked for a second time
    if (spellcasting)
      out = {
        ...out,
        spellcasting,
        features: (out.features as Feature[]).map((f) =>
          /^(?:spellcasting|pact magic)\b/i.test(f.name) && asksSpell(f.choices)
            ? { ...f, choices: f.choices!.filter((c) => c.kind !== 'spell') }
            : f,
        ),
      };
  }
  return (list === 'subclasses' ? heldTo(out as Subclass, edition) : out) as T;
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
