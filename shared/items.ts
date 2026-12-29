/** The item behind an inventory line, with everything that was put into it. */
import { evalNumber } from './formula.ts';
import { makingAt } from './making.ts';
import type { Content, InventoryEntry, Item, Making, Mark, Mechanics } from './types.ts';

/** What an artificer put into an item goes by the artificer, not by whoever holds it. */
const byMaker = (x: Making, m: Mark, n: number): Making =>
  JSON.parse(
    JSON.stringify(x)
      .replaceAll('{pick}', m.pick ?? '')
      // two things in one item each have charges of their own
      .replaceAll('"charges"', n ? `"charges-${n + 1}"` : '"charges"')
      .replace(/\bclassLevel\b/g, String(m.lv))
      .replace(/\bmakerInt\b/g, String(m.int ?? 0))
      .replace(/\bmakerDc\b/g, String(m.dc ?? 10)),
  );
const join = (a: Item, b: Mechanics): Partial<Item> =>
  Object.fromEntries(
    (['effects', 'resources', 'buffs', 'actions', 'values'] as const).flatMap((k) =>
      b[k]?.length ? [[k, [...(a[k] ?? []), ...b[k]!]]] : [],
    ),
  );

/** A magic weapon or armor takes its damage or AC from the ordinary one it's made from. */
function plain(entry: InventoryEntry, content: Content): Item | undefined {
  const item = entry.item ? content.items[entry.item] : undefined;
  if (!item?.base?.length) return item;
  const base = content.items[entry.base ?? (item.base.length === 1 ? item.base[0] : '')];
  if (!base) return item;
  return {
    ...item,
    kind: base.kind === 'shield' ? 'shield' : item.kind,
    weapon: item.weapon ?? base.weapon,
    armor: item.armor ?? base.armor,
    weight: item.weight ?? base.weight,
  };
}
const NO_AMMO = /^(?:ammunition|loading)/i;
export function resolveItem(entry: InventoryEntry, content: Content): Item | undefined {
  let item = plain(entry, content);
  for (const [n, m] of (entry.marks ?? []).entries()) {
    const at = makingAt(content, m.from);
    // something made whole, such as a replicated ring, is already all it should be
    if (!at || at.making.items) continue;
    const making = byMaker(at.making, m, n);
    const kind = making.kinds?.find((k) => k.id === m.pick);
    const was: Item = item ?? {
      id: entry.id,
      name: entry.name ?? making.name,
      kind: 'magic',
      category: making.carried ? 'Potion' : 'Wondrous item',
    };
    const plus = making.bonus && m.part !== 'weapon' ? evalNumber(making.bonus, { vars: {} }) : 0;
    const said = making.text ?? at.text;
    item = {
      ...was,
      name: making.carried ? was.name : `${was.name} (${at.name})`,
      ...join(was, kind ? { ...making, actions: kind.actions } : making),
      ...(plus ? { bonus: (was.bonus ?? 0) + plus } : {}),
      ...(making.attunement ? { attunement: true } : {}),
      ...(was.weapon && (making.endless || making.ability)
        ? {
            weapon: {
              ...was.weapon,
              ...(making.endless ? { properties: was.weapon.properties.filter((p) => !NO_AMMO.test(p)) } : {}),
              ...(making.ability ? { ability: making.ability } : {}),
            },
          }
        : {}),
      text: [was.text, `**${at.name}${kind ? `: ${kind.name}` : ''}.** ${said}`].filter(Boolean).join('\n\n'),
    };
  }
  return item;
}
