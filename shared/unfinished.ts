/** What an entry in the editor still needs before it can be saved. */
import { checkFormula } from './formula.ts';
import { POWER_LISTS, type Content, type Feature, type Option, type PackList, type Power } from './types.ts';

type Any = Record<string, any>;
/** What still has to be filled in before an entry can be saved. */
export function unfinished(
  list: PackList,
  e: Any,
  content?: Content,
  also: (l: PackList, id: string) => boolean = () => false,
): string {
  if (!e.name?.trim() || !e.id) return 'give it a name';
  const has = (l: 'classes' | 'species', id: string) => !content || !!content[l][id] || also(l, id);
  if (list === 'subclasses' && !(e.classId && has('classes', e.classId))) return 'choose its class';
  if (list === 'subspecies' && !(e.speciesId && has('species', e.speciesId))) return 'choose its species';
  if (list === 'classes' && e.saves?.length !== 2) return 'choose two saving throws';
  const unnamed = POWER_LISTS.some(
    (l) => Array.isArray(e[l]) && list === 'monsters' && e[l].some((p: Power) => !p.name?.trim()),
  );
  if (unnamed) return 'name every trait and action';
  const noName = e.features?.find((f: Feature) => !f.name?.trim()) ?? e.options?.find((o: Option) => !o.name?.trim());
  if (noName) return `name every ${e.features ? 'feature' : 'option'}`;
  const bad = findBad(e);
  return bad === null ? '' : bad ? `fix “${bad}”` : 'fill in the empty number or formula';
}
const FORMULAS = new Set([
  'value',
  'formula',
  'when',
  'max',
  'die',
  'count',
  'prereq',
  'cantrips',
  'cost',
  'dc',
  'shortRegain',
  'maxSpellLevel',
  'free',
  'attuneIf',
]);
/** The first formula that can't be worked out. */
function findBad(x: unknown): string | null {
  if (!x || typeof x !== 'object') return null;
  if (!Array.isArray(x))
    for (const [k, v] of Object.entries(x as Any))
      if (
        typeof v === 'string' &&
        FORMULAS.has(k) &&
        !(k === 'value' && ['proficiency', 'defense'].includes((x as Any).type)) &&
        !(k === 'cost' && !(x as Any).time) &&
        checkFormula(v)
      )
        return v;
  for (const v of Object.values(x as Any)) {
    const b = findBad(v);
    if (b !== null) return b;
  }
  return null;
}
