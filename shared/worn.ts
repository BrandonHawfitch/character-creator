/**
 * Where gear is: in a hand, on a part of the body, or within reach.
 * A character's inventory only says what is in use, and where if someone chose. The rest is worked out here, so older
 * characters need no changes and two things never end up in one place.
 */
import { resolveItem } from './items.ts';
import type { Character, Content, InventoryEntry, Item, Place, Spot } from './types.ts';

export const BODY: Record<Place, { name: string; holds: string }> = {
  head: { name: 'Head', holds: 'a helmet, hat or circlet' },
  eyes: { name: 'Eyes', holds: 'goggles or lenses' },
  neck: { name: 'Neck', holds: 'an amulet or necklace' },
  back: { name: 'Shoulders', holds: 'a cloak or cape' },
  armor: { name: 'Armor', holds: 'one suit of armor' },
  clothes: { name: 'Clothes', holds: 'a robe or other clothes' },
  wrists: { name: 'Wrists', holds: 'bracers' },
  hands: { name: 'Gloves', holds: 'gloves or gauntlets' },
  finger: { name: 'Ring', holds: 'a ring' },
  waist: { name: 'Waist', holds: 'a belt' },
  feet: { name: 'Feet', holds: 'boots or shoes' },
};
export const HAND_SPOTS: readonly Spot[] = ['main', 'off', 'both'];
export const spotName = (s: Spot): string =>
  s === 'main'
    ? 'Main hand'
    : s === 'off'
      ? 'Off hand'
      : s === 'both'
        ? 'Both hands'
        : s === 'belt'
          ? 'Within reach'
          : s === 'extra'
            ? 'Also on you'
            : s === 'finger'
              ? 'Ring, left hand'
              : s === 'finger2'
                ? 'Ring, right hand'
                : BODY[s].name;

const WORDS: [Place, RegExp][] = [
  ['finger', /^ring\b|\b(?:ring|signet)\b(?! (?:mail|gate))/i],
  ['feet', /\b(?:boots?|slippers|shoes|sandals|greaves|anklets?|spurs)\b/i],
  ['back', /\b(?:cloak|cape|mantle|pauldrons|wings)\b/i],
  ['wrists', /\b(?:bracers?|bracelets?|vambraces?|armbands?)\b/i],
  ['hands', /\b(?:gloves?|gauntlets?|mittens)\b/i],
  ['waist', /\b(?:belt|girdle|sash|buckle)\b/i],
  ['eyes', /\b(?:goggles|lenses|spectacles|monocle|eyepiece|eyes of)\b/i],
  ['head', /\b(?:helm|helmet|hat|cap|circlet|crown|headband|mask|veil|diadem|tiara|turban|hood)\b/i],
  ['neck', /\b(?:amulet|necklace|periapt|medallion|pendant|talisman|collar|locket|torc|scarab)\b/i],
  ['clothes', /\b(?:robes?|vestments?|clothes|costume)\b/i],
];
const HELD = /\b(?:rod|staff|wand|orb)\b/i;
/** Where an item belongs: a part of the body, in a hand, or nowhere in particular. */
export function placeOf(i: Item | undefined): Place | 'hand' | undefined {
  if (!i) return undefined;
  if (i.place) return i.place === 'none' ? undefined : i.place;
  if (i.kind === 'weapon' || i.kind === 'shield' || i.weapon) return 'hand';
  if (i.kind === 'armor' || i.armor) return 'armor';
  const c = i.category ?? '';
  if (/potion|scroll|ammunition|vehicle|harness|mount|kit|pack|tools|gaming/i.test(c)) return undefined;
  if (i.kind === 'magic') {
    if (/^(?:ammunition|arrow|bolt|sling bullet)/i.test(i.name)) return undefined;
    if (/^weapon/i.test(c)) return 'hand';
    if (/^armor/i.test(c)) return /shield/i.test(i.name) ? 'hand' : 'armor';
    if (/^rings?\b/i.test(c)) return 'finger';
    if (/^(?:rod|sta(?:ff|ves)|wand)/i.test(c)) return 'hand';
  }
  const name = i.name.replace(/[’‘]/g, "'");
  // the last thing a name mentions before "of" is what it is: "Belt of Giant Strength", "Aegis Brooch of the Ring"
  const what = /^eyes of/i.test(name) ? name : name.split(/\s+of\s+/i)[0];
  if (/\b(?:horn|bag|figurine|deck|manual|tome|stone|cube|candle|charm|case|coin|brooch|clasp|lantern)\b/i.test(what))
    return undefined;
  for (const [p, re] of WORDS) if (re.test(what)) return p;
  return HELD.test(what) ? 'hand' : undefined;
}
const props = (i?: Item) => (i?.weapon?.properties ?? []).map((p) => p.toLowerCase());
export const isTwoHanded = (i?: Item) => props(i).some((p) => p.startsWith('two-handed'));
export const isLight = (i?: Item) => props(i).some((p) => p.startsWith('light'));
export const isShield = (i?: Item) => i?.kind === 'shield';
/** It does its magic only while it is in someone's hand. */
export const needsHand = (i: Item | undefined) =>
  placeOf(i) === 'hand' && /\b(?:hold|holding|holds|wield|wielding|wields)\b/i.test(i?.text ?? '');

/** The spots an item can go to, the usual one first. Anything can be held, or simply carried ready. */
export function spotsFor(i: Item | undefined): Spot[] {
  const p = placeOf(i);
  if (p === 'hand')
    return isShield(i)
      ? ['off', 'main', 'belt']
      : isTwoHanded(i)
        ? ['both', 'belt']
        : i?.weapon?.versatile
          ? ['main', 'off', 'both', 'belt']
          : ['main', 'off', 'belt'];
  if (p === 'finger') return ['finger', 'finger2', 'extra'];
  if (p) return [p, 'extra'];
  return ['extra', 'main', 'off'];
}
const clashes = (s: Spot, by: Map<Spot, string>) =>
  s === 'belt' || s === 'extra'
    ? false
    : s === 'both'
      ? HAND_SPOTS.some((h) => by.has(h))
      : HAND_SPOTS.includes(s)
        ? by.has(s) || by.has('both')
        : by.has(s);

/** Where everything in use is, by entry. */
export function spots(c: Pick<Character, 'inventory'>, content: Content): Map<string, Spot> {
  const out = new Map<string, Spot>();
  const by = new Map<Spot, string>();
  const put = (e: InventoryEntry, s: Spot) => {
    out.set(e.id, s);
    if (s !== 'belt' && s !== 'extra') by.set(s, e.id);
  };
  const used = c.inventory.filter((e) => e.equipped).map((e) => ({ e, i: resolveItem(e, content) }));
  // what somebody chose comes first
  for (const { e, i } of used) if (e.at && spotsFor(i).includes(e.at) && !clashes(e.at, by)) put(e, e.at);
  const rest = used.filter(({ e }) => !out.has(e.id));
  // a shield before weapons, so that a second weapon doesn't take its hand
  for (const { e, i } of [...rest.filter((x) => isShield(x.i)), ...rest.filter((x) => !isShield(x.i))]) {
    const all = spotsFor(i);
    const free = all.find((s) => {
      if (s === 'extra' || s === 'belt') return true;
      if (clashes(s, by)) return false;
      if (s === 'both') return isTwoHanded(i); // a versatile weapon only by choice
      if (s !== 'off' || !i?.weapon) return true;
      // a second weapon is only held along with the first when both are light
      const first = used.find((x) => x.e.id === by.get('main'));
      return isLight(i) && isLight(first?.i);
    });
    put(e, free ?? 'extra');
  }
  return out;
}
/** Writes down where everything is now, so that changing one thing moves nothing else. */
const settled = (c: Character, content: Content): InventoryEntry[] => {
  const now = spots(c, content);
  return c.inventory.map((e) => {
    const at = now.get(e.id);
    if (at) return e.at === at ? e : { ...e, at };
    if (!e.at) return e;
    const { at: _, ...rest } = e;
    return rest;
  });
};
/** The spot an item goes to when nobody says which: an empty one if there is one. */
export function usualSpot(c: Character, content: Content, id: string): Spot {
  const e = c.inventory.find((x) => x.id === id);
  const i = e && resolveItem(e, content);
  const all = spotsFor(i);
  const others = { inventory: c.inventory.filter((x) => x.id !== id) };
  const now = spots(others, content);
  const by = new Map([...now].map(([k, s]) => [s, k] as const));
  if (isTwoHanded(i) || isShield(i)) return all[0];
  const main = resolveItem(others.inventory.find((x) => x.id === by.get('main')) ?? { id: '', qty: 0 }, content);
  const free = all.find(
    (s) =>
      s !== 'belt' &&
      s !== 'extra' &&
      s !== 'both' &&
      !clashes(s, by) &&
      (s !== 'off' || !i?.weapon || (isLight(i) && isLight(main))),
  );
  return free ?? all[0];
}
export interface Moved {
  c: Character;
  /** what had to make room: put away, or moved within reach */ aside: { entry: InventoryEntry; belt: boolean }[];
}
/** Puts something on, or takes it in hand. Whatever was there makes room: things from the hands stay within reach. */
export function wear(c: Character, content: Content, id: string, spot?: Spot): Moved {
  const e = c.inventory.find((x) => x.id === id);
  if (!e) return { c, aside: [] };
  const to = spot ?? usualSpot(c, content, id);
  const aside: Moved['aside'] = [];
  const hands = HAND_SPOTS.includes(to);
  const inventory = settled(c, content).map((x): InventoryEntry => {
    if (x.id === id) return { ...x, equipped: true, at: to };
    if (!x.equipped || to === 'belt' || to === 'extra') return x;
    const inWay = hands ? x.at === to || x.at === 'both' || (to === 'both' && HAND_SPOTS.includes(x.at!)) : x.at === to;
    if (!inWay) return x;
    const belt = hands && placeOf(resolveItem(x, content)) === 'hand';
    aside.push({ entry: x, belt });
    if (belt) return { ...x, at: 'belt' };
    const { at: _, equipped: __, ...rest } = x;
    return rest;
  });
  return { c: { ...c, inventory }, aside };
}
export function putAway(c: Character, content: Content, id: string): Character {
  return {
    ...c,
    inventory: settled(c, content).map((x) => {
      if (x.id !== id) return x;
      const { at: _, equipped: __, ...rest } = x;
      return rest;
    }),
  };
}
