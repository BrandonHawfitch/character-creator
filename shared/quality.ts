/** What seems to be missing from an entry, to judge how good an imported pack is. */
import { POWER_LISTS, type Content, type PackList } from './types.ts';

type Any = Record<string, any>;
interface Part {
  name: string;
  text: string;
  o: Any;
}
function* parts(x: Any, name = ''): Generator<Part> {
  yield { name, text: String(x.text ?? '').trim(), o: x };
  for (const f of x.features ?? []) yield* parts(f, f.name);
  for (const c of x.choices ?? []) for (const o of c.options ?? []) yield* parts(o, o.name);
  for (const o of x.options ?? []) yield* parts(o, o.name);
}
/** Two words run together, or a table squeezed into a line. */
export const JAMMED =
  /[a-z][.;:][A-Z][a-z]|[a-z]\d{2}\b(?<!d\d\d)|\d[A-Z][a-z]{2}|\dthlevel|^[^|\n]{1,50} \/ [^|\n]* \/ |MOD\s+SAVE/m;
const CUT = /[,;(]$|\b(the|of|and|or|a|an|to|with)$/;
const NEEDS_TABLE =
  /\btables? (?:below|above|shows|lists)\b|\bfollowing table\b|\b(?:on|in|from|consult|using|see) (?:the|this|that|its) (?:[A-Z][\w’']*,? ?(?:of |the |and )*){1,6}tables?\b|\bTable:/;
/** A line that is shown as a row of a table. */
export const isRow = (line: string) => /^\|?.+\|.+/.test(line) && (line.startsWith('|') || line.includes(' | '));
const isTable = (t: string) => t.split('\n').some((l) => isRow(l.trim()));
/** Rows without a heading, or not all as wide as each other. */
export const brokenTable = (text: string): boolean => {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const row = lines.map(isRow);
  const wide = (s: string) => s.replace(/^\||\|$/g, '').split('|').length;
  return row.some(
    (r, i) => r && ((!row[i - 1] && !row[i + 1]) || (row[i - 1] && wide(lines[i]) !== wide(lines[i - 1]))),
  );
};
const named = (l: string[]) => {
  const all = [...new Set(l.filter(Boolean))];
  return all.length ? `: ${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}` : '';
};

/** Plain words for everything that looks unfinished, or nothing. A hint for a DM, not a verdict. */
export function faults(list: PackList, e: Any, content: Content): string[] {
  const out: string[] = [];
  const all = [...parts(e)];
  const say = (l: Part[], what: string) => {
    if (l.length) out.push(what + named(l.map((p) => p.name)));
  };
  // switches and lists of options explain themselves; a stat block is its traits and actions
  const speaks = list !== 'buffs' && list !== 'optionSets' && list !== 'monsters';
  const [top, ...rest] = all;
  if (speaks && !top.text && !(rest.length && rest.every((p) => p.text))) out.push('No description');
  say(
    rest.filter((p) => !p.text && !p.o.effects?.length && !p.o.choices?.length),
    'No text for',
  );
  say(
    rest.filter((p) => !p.text && (p.o.effects?.length || p.o.choices?.length)),
    'Works, but has no text',
  );
  // a class’s own table is worked out by the app (see progression.ts)
  const own =
    list === 'classes' || list === 'subclasses' ? /\b(?:the|your) (?:[\w’']+ ){1,2}(?:Features )?table\b/gi : null;
  const classes = Object.values(content.classes).map((k) => k.name.toLowerCase());
  const without = (t: string) =>
    own ? t.replace(own, (m) => (classes.some((k) => m.toLowerCase().includes(k)) ? '' : m)) : t;
  if (!all.some((p) => isTable(p.text)))
    say(
      all.filter((p) => NEEDS_TABLE.test(without(p.text))),
      'Mentions a table that isn’t here',
    );
  say(
    all.filter((p) => CUT.test(p.text)),
    'Seems cut off',
  );
  say(
    all.filter((p) => JAMMED.test(p.text) || /�/.test(p.text)),
    'Has words or numbers run together',
  );
  say(
    all.filter((p) => brokenTable(p.text)),
    'Has a table that isn’t complete',
  );
  const lost = new Set<string>();
  for (const p of all)
    for (const x of p.o.effects ?? [])
      for (const s of [x.type === 'spell' ? x.spell : '', ...(x.type === 'spell-list' ? (x.spells ?? []) : [])])
        if (s && !content.spells[s]) lost.add(s.replace(/-/g, ' '));
  if (lost.size) out.push(`Uses spells that aren’t in the library${named([...lost])}`);
  if (list === 'spells' && !e.classes?.length) out.push('No class has it on its spell list');
  if (list === 'subclasses' && !content.classes[e.classId]) out.push('Its class isn’t in the library');
  if (list === 'subspecies' && !content.species[e.speciesId])
    out.push(`Its ${content.edition === '2014' ? 'race' : 'species'} isn’t in the library`);
  if (list === 'monsters' && !POWER_LISTS.some((l) => e[l]?.length)) out.push('No traits or actions');
  return out;
}
