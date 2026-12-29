/** Shops and free supplies: what is in them, what it costs, who may take how much, and paying for it. */
import type { Character, Content, Edition, InventoryEntry, Item } from './types.ts';

export type Coins = Character['coins'];
/** One line of a shop or supply. */
export interface Ware {
  id: string;
  /** from the library; without one it is only a name */
  item?: string;
  name: string;
  /** how many are left; none for as many as anyone wants */
  qty?: number;
  /** in copper; none for the usual price */
  price?: number;
  /** the most each character may take */
  each?: number;
  /** what somebody's own one had: which kind it is, its bonus, their notes */
  like?: Pick<InventoryEntry, 'base' | 'bonus' | 'notes'>;
}
export interface Deal {
  id: string;
  at: number;
  /** the character, and their name then */
  who: string;
  name: string;
  what: string;
  ware: string;
  entry: string;
  n: number;
  /** copper paid; below 0 for what a shop paid out */
  paid: number;
  kind: 'took' | 'gave';
  /** the DM took it back */
  back?: boolean;
}
export interface Supply {
  id: string;
  name: string;
  about: string;
  /** a shop takes money; a supply doesn't */
  kind: 'shop' | 'supply';
  edition: Edition;
  open: boolean;
  /** characters who may use it; empty for everyone */
  who: string[];
  /** only from beside where it stands on the map */
  here: boolean;
  /** percent of the usual prices */
  rate: number;
  /** percent of the usual price a shop pays for what it is offered; 0 buys nothing. A supply takes things in at anything above 0 */
  buys: number;
  /** how many things each character may take in all; 0 for no limit */
  most: number;
  wares: Ware[];
  /** by character, then by line */
  taken: Record<string, Record<string, number>>;
  log: Deal[];
}
export const newSupply = (id: string, kind: Supply['kind'], edition: Edition, name: string): Supply => ({
  id,
  name,
  about: '',
  kind,
  edition,
  open: false,
  who: [],
  here: false,
  rate: 100,
  buys: 0,
  most: 0,
  wares: [],
  taken: {},
  log: [],
});

// ---------------------------------------------------------------- money, always in copper

export const COIN: [keyof Coins, number][] = [
  ['pp', 1000],
  ['gp', 100],
  ['ep', 50],
  ['sp', 10],
  ['cp', 1],
];
export const worth = (c: Coins) => COIN.reduce((n, [k, v]) => n + c[k] * v, 0);
/** Gold, silver and copper, the way prices are written: 12 gp 5 sp. */
export function money(cp: number): string {
  if (!cp) return 'free';
  const n = Math.abs(cp);
  const out = [
    [Math.floor(n / 100), 'gp'],
    [Math.floor((n % 100) / 10), 'sp'],
    [n % 10, 'cp'],
  ].flatMap(([x, k]) => (x ? [`${Number(x).toLocaleString('en-US')} ${k}`] : []));
  return `${cp < 0 ? '−' : ''}${out.join(' ')}`;
}
export function gain(c: Coins, cp: number): Coins {
  return {
    ...c,
    gp: c.gp + Math.floor(cp / 100),
    sp: c.sp + Math.floor((cp % 100) / 10),
    cp: c.cp + (cp % 10),
  };
}
/** Pays with the biggest coins that fit, and breaks one if it has to. None if there isn't enough. */
export function pay(c: Coins, cost: number): Coins | null {
  if (worth(c) < cost) return null;
  const left = { ...c };
  let rest = cost;
  for (const [k, v] of COIN) {
    const n = Math.min(left[k], Math.floor(rest / v));
    left[k] -= n;
    rest -= n * v;
  }
  if (!rest) return left;
  const [k, v] = [...COIN].reverse().find(([x, y]) => left[x] && y > rest)!;
  left[k]--;
  return gain(left, v - rest);
}

/** Usual prices of magic items, in gold, for those without one of their own. */
const RARE: [RegExp, number][] = [
  [/^common/i, 100],
  [/^uncommon/i, 400],
  [/^rare/i, 4000],
  [/^very rare/i, 40000],
  [/^legendary/i, 200000],
];
/** What one usually costs, in copper. */
export function valueOf(i: Item | undefined): number | undefined {
  const m = /([\d,.]+)\s*(cp|sp|ep|gp|pp)(?:\s+(?:for|per)\s+(\d+))?/i.exec(i?.cost ?? '');
  if (m) {
    const each = Number(m[1].replace(/,/g, '')) * COIN.find(([k]) => k === m[2].toLowerCase())![1];
    return each ? Math.max(1, Math.ceil(each / Number(m[3] ?? 1))) : 0;
  }
  if (!i?.rarity) return undefined;
  const gp = RARE.find(([r]) => r.test(i.rarity!))?.[1];
  // used up once, so half as much
  return gp && gp * 100 * (/potion|scroll|ammunition|elixir|oil/i.test(`${i.category} ${i.name}`) ? 0.5 : 1);
}
/** What a line costs here. None if nobody has said and the library doesn't know. */
export function priceOf(s: Pick<Supply, 'kind' | 'rate'>, w: Ware, content: Content): number | undefined {
  if (s.kind === 'supply') return 0;
  if (w.price !== undefined) return w.price;
  const v = valueOf(content.items[w.item ?? '']);
  return v === undefined ? undefined : v && Math.max(1, Math.round((v * s.rate) / 100));
}
/** What a shop pays for one of somebody's things; 0 for a supply that takes it in, none if it isn't wanted. */
export function offerFor(s: Pick<Supply, 'kind' | 'buys'>, e: InventoryEntry, content: Content): number | undefined {
  // somebody's magic goes back to whoever made it, not over a counter
  if (!s.buys || e.marks?.length) return undefined;
  if (s.kind === 'supply') return 0;
  const v = valueOf(content.items[e.item ?? '']);
  return (v && Math.floor((v * s.buys) / 100)) || undefined;
}

// ---------------------------------------------------------------- taking

export const takenBy = (s: Pick<Supply, 'taken'>, who: string) =>
  Object.values(s.taken[who] ?? {}).reduce((a, b) => a + b, 0);
/** How many of a line this character may still take. */
export function leftFor(s: Pick<Supply, 'taken' | 'most'>, w: Ware, who: string): number {
  return Math.max(
    0,
    Math.min(
      w.qty ?? 999,
      w.each === undefined ? 999 : w.each - (s.taken[who]?.[w.id] ?? 0),
      s.most ? s.most - takenBy(s, who) : 999,
    ),
  );
}

/** Things lying on the map. */
export interface Loot {
  id: string;
  item?: string;
  name: string;
  qty: number;
  /** copper in it: a purse isn't kept, its coins are */
  cp?: number;
}
const plain = (e: InventoryEntry) => !e.marks && !e.notes && !e.bonus && !e.base && !e.equipped && !e.attuned;
const named = new WeakMap<Content, Map<string, string>>();
/** The same thing in today's library, where an update may have given it another id. */
export function current<T extends { item?: string; name: string }>(w: T, content: Content): T {
  if (!w.item || content.items[w.item]) return w;
  let by = named.get(content);
  if (!by) named.set(content, (by = new Map(Object.values(content.items).map((i) => [i.name.toLowerCase(), i.id]))));
  const item = by.get(w.name.toLowerCase());
  return item ? { ...w, item } : w;
}
/** As it goes into someone's hands: what the library no longer has is only its name. */
export function handed<T extends { item?: string; name: string }>(w: T, content: Content): T {
  const x = current(w, content);
  return x.item && !content.items[x.item] ? { ...x, item: undefined } : x;
}
/** Puts something into somebody's pack, beside more of the same. */
export function stow(
  c: Character,
  w: Pick<Ware, 'item' | 'name' | 'like'> & { cp?: number },
  n: number,
  id: string,
): Character {
  if (w.cp) return { ...c, coins: gain(c.coins, w.cp * n) };
  const same =
    !w.like &&
    c.inventory.find((e) => plain(e) && (w.item ? e.item === w.item && !e.name : !e.item && e.name === w.name));
  return {
    ...c,
    inventory: same
      ? c.inventory.map((e) => (e === same ? { ...e, qty: e.qty + n } : e))
      : [...c.inventory, { id, qty: n, ...(w.item ? { item: w.item } : { name: w.name }), ...w.like }],
  };
}
/** Takes some of it out again: from the entry it went into, or from more of the same. None if they don't have that many. */
export function unstow(c: Character, w: Pick<Ware, 'item' | 'name'>, n: number, id: string): Character | null {
  const same = (e: InventoryEntry) => (w.item ? e.item === w.item : !e.item && e.name === w.name);
  const e = c.inventory.find((x) => x.id === id && x.qty >= n) ?? c.inventory.find((x) => same(x) && x.qty >= n);
  if (!e) return null;
  return {
    ...c,
    inventory: c.inventory.flatMap((x) => (x !== e ? [x] : x.qty > n ? [{ ...x, qty: x.qty - n }] : [])),
  };
}

/** A shop or supply as one character finds it. */
export interface Stall {
  id: string;
  name: string;
  about: string;
  kind: Supply['kind'];
  /** it stands on the map, and they aren't beside it */
  far?: boolean;
  /** how many more things they may take, if there is a limit */
  left?: number;
  wares: { id: string; item?: string; name: string; qty?: number; price?: number; most: number }[];
  /** what of theirs it would take, and for how much */
  wants: { id: string; name: string; qty: number; price: number }[];
}
export interface Stalls {
  id: string;
  name: string;
  edition: Edition;
  coins: Coins;
  stalls: Stall[];
}
