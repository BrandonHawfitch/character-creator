/** Ready-made stock for a shop or supply: ordinary things in a few sets, so nobody has to add rope and torches one by one. */
import { groupOf } from './gear.ts';
import { valueOf, type Ware } from './supplies.ts';
import type { Content, Item } from './types.ts';

export interface Stock {
  id: string;
  name: string;
  about: string;
  /** part of "basic items" */ basic: boolean;
  items: Item[];
}
const GUNS = /\b(?:musket|pistol|firearm|rifle|revolver|shotgun)\b/i;
const cat = (re: RegExp) => (i: Item) => re.test(i.category ?? '');
/** In this order, and each thing in the first set it fits. */
const SETS: [id: string, name: string, about: string, basic: boolean, fits: (i: Item) => boolean][] = [
  ['guns', 'Firearms', 'Pistols, muskets and their bullets', false, (i) => GUNS.test(i.name)],
  ['weapons', 'Weapons', 'Every ordinary weapon', true, (i) => groupOf(i) === 'Weapons'],
  ['armor', 'Armor and shields', 'From padded to plate', true, (i) => groupOf(i) === 'Armor and shields'],
  ['ammunition', 'Ammunition', 'Arrows, bolts, bullets and needles', true, (i) => groupOf(i) === 'Ammunition'],
  [
    'alchemy',
    'Alchemy',
    'Acid, alchemist’s fire, antitoxin, holy water and poison',
    false,
    (i) => /^(?:acid|alchemist['’]s fire|antitoxin|holy water|poison(?:,|$| \())/i.test(i.name),
  ],
  ['mounts', 'Mounts and vehicles', 'Horses, carts, boats, saddles and barding', false, cat(/mount|vehicle|tack/i)],
  ['music', 'Instruments and games', 'Lutes, drums, dice and cards', false, cat(/musical|gaming/i)],
  [
    'tools',
    'Tools and kits',
    'Thieves’ tools, healer’s kits and artisan’s tools',
    true,
    (i) => cat(/tools|kits/i)(i) || /\bkit$|\btools$/i.test(i.name),
  ],
  ['gear', 'Adventuring gear', 'Rope, torches, rations, packs and focuses', true, (i) => groupOf(i) === 'Gear'],
];
/** What makes sense to keep beside ordinary things, though it is magic. */
const HEALING = /^potion of healing$|^spell scroll\W+(?:cantrip|level 1|1st(?: level)?)\)?$/i;

export function stocks(content: Content): Stock[] {
  const out = SETS.map(([id, name, about, basic]): Stock => ({ id, name, about, basic, items: [] }));
  const potions: Stock = {
    id: 'potions',
    name: 'Healing potions and simple scrolls',
    about: 'The plainest potion, and scrolls of cantrips and level 1 spells',
    basic: false,
    items: [],
  };
  for (const i of Object.values(content.items)) {
    if (HEALING.test(i.name)) potions.items.push(i);
    // what has no price is somebody's own story, not stock
    else if (!i.rarity && i.kind !== 'magic' && valueOf(i) !== undefined) {
      const at = SETS.findIndex(([, , , , fits]) => fits(i));
      if (at >= 0) out[at].items.push(i);
    }
  }
  for (const s of [...out, potions]) s.items.sort((a, b) => a.name.localeCompare(b.name));
  return [...out.filter((s) => s.basic), potions, ...out.filter((s) => !s.basic)].filter((s) => s.items.length);
}
/** What a choice of sets adds to a place: nothing twice, and nothing worth more than the limit (in copper). */
export function fill(sets: Stock[], have: Pick<Ware, 'item'>[], most?: number): Item[] {
  const has = new Set(have.map((w) => w.item));
  return sets
    .flatMap((s) => s.items)
    .filter((i) => !has.has(i.id) && (most === undefined || (valueOf(i) ?? 0) <= most));
}
