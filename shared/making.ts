/** Finding what a character's marks and made things refer to: "feature/making", or "list/option/making". */
import type { Content, Making, Option } from './types.ts';

export interface At {
  making: Making;
  /** the infusion or feature */ name: string;
  text: string;
}
const known = new WeakMap<Content, Map<string, At>>();
function all(k: Content): Map<string, At> {
  let out = known.get(k);
  if (out) return out;
  out = new Map();
  known.set(k, out);
  const add = (at: string, f: { name: string; text: string; makes?: Making[] }) => {
    for (const m of f.makes ?? [])
      out!.set(`${at}/${m.id}`, { making: m, name: m.infusion ? f.name : m.name, text: f.text });
  };
  for (const l of [k.classes, k.subclasses, k.species, k.subspecies, k.backgrounds])
    for (const e of Object.values(l))
      for (const f of e.features) {
        add(f.id, f);
        for (const c of f.choices ?? []) for (const o of c.options ?? []) add(o.id, o);
      }
  for (const f of Object.values(k.feats)) add(f.id, f);
  for (const s of Object.values(k.optionSets)) for (const o of s.options) add(`${s.id}/${o.id}`, o);
  return out;
}
/** What an item of an `each` option is called: one that isn't in the library is kept by its name, after a ~. */
export const eachName = (item: string, k: Content) =>
  item.startsWith('~') ? item.slice(1) : (k.items[item]?.name ?? item);
/** An option as it was chosen. "replicate-magic-item:bag-of-holding" is that option, for that item. */
export function optionAt(list: Option[], id: string, k: Content): Option | undefined {
  const same = list.find((o) => o.id === id);
  // one that has to name an item isn't chosen until it does
  if (same) return same.each ? undefined : same;
  const cut = id.indexOf(':');
  const o = cut > 0 ? list.find((x) => x.id === id.slice(0, cut)) : undefined;
  const item = id.slice(cut + 1);
  if (!o?.each || !item || !(item.startsWith('~') || k.items[item])) return undefined;
  const name = eachName(item, k);
  const { each: _, ...rest } = o;
  return {
    ...rest,
    id,
    name: `${o.name}: ${name}`,
    text: k.items[item]?.text ?? `You can make this item. It isn’t in the library, so look up what it does.`,
    makes: [{ id: 'item', name, infusion: true, items: [item] }],
  };
}
export function makingAt(k: Content, from: string): At | undefined {
  const have = all(k).get(from);
  if (have) return have;
  const [set, id] = from.split('/');
  if (!id?.includes(':')) return undefined;
  const o = optionAt(k.optionSets[set]?.options ?? [], id, k);
  return o?.makes && { making: o.makes[0], name: o.name, text: o.text };
}
