/** Making things and keeping track of them: infusions, replicated items, companions, devices and elixirs. */
import { title } from './util.ts';
import { resolveItem } from './items.ts';
import { makingAt } from './making.ts';
import {
  FITS,
  type Character,
  type Content,
  type Fit,
  type InventoryEntry,
  type Item,
  type Made,
  type Making,
  type Mark,
  type Sheet,
  type SheetMaking,
  type Spell,
} from './types.ts';
import { isShield, isTwoHanded, placeOf, spots, wear } from './worn.ts';

const has = (i: Item | undefined, p: string) => !!i?.weapon?.properties.some((x) => x.toLowerCase().startsWith(p));
const isFocus = (i?: Item) =>
  !!i && /\b(?:rod|staff|wand|orb|arcane focus)\b/i.test(`${i.name} ${i.category ?? ''}`) && !i.armor;
/** Is this the sort of thing it can be put into? */
export const suits = (i: Item | undefined, f: Fit): boolean => {
  switch (f) {
    case 'armor':
      return !!i?.armor;
    case 'shield':
      return isShield(i);
    case 'weapon':
      return !!i?.weapon;
    case 'one-handed':
      return !!i?.weapon && !has(i, 'two-handed');
    case 'ammunition':
      return has(i, 'ammunition');
    case 'thrown':
      return has(i, 'thrown');
    case 'focus':
      return isFocus(i);
    case 'boots':
      return placeOf(i) === 'feet';
    case 'helmet':
      return placeOf(i) === 'head';
    case 'robe':
      return placeOf(i) === 'clothes';
    case 'ring':
      return placeOf(i) === 'finger';
  }
};
/** "a suit of armor or a shield" */
export const fitsText = (on: Fit[]) => on.map((f) => FITS[f]).join(' or ');
export const itemName = (e: InventoryEntry, content: Content) =>
  e.name ||
  content.items[e.item ?? '']?.name ||
  resolveItem(e, content)?.name ||
  (e.item ? title(e.item.replace(/-/g, ' ')) : 'Item');

/** Something of yours without an entry in the library: "Boots" are boots all the same. */
const asItem = (e: InventoryEntry, content: Content): Item | undefined =>
  resolveItem(e, content) ?? (e.name ? { id: e.id, name: e.name, kind: 'gear' } : undefined);
const infusionIn = (e: InventoryEntry, content: Content, part?: Fit) =>
  (e.marks ?? []).some((m) => makingAt(content, m.from)?.making.infusion && m.part === part);

export interface Spare {
  entry: InventoryEntry;
  name: string;
  part?: Fit;
}
/** What in the inventory it can be put into. */
export function spare(c: Character, content: Content, m: SheetMaking): Spare[] {
  const { on = [], infusion } = m.making;
  return c.inventory.flatMap((entry): Spare[] => {
    const i = asItem(entry, content);
    const name = itemName(entry, content);
    const out: Spare[] = [];
    if (infusion)
      for (const x of entry.marks ?? []) {
        const parts = makingAt(content, x.from)?.making.parts;
        if (!parts || x.lv < parts.level) continue;
        for (const part of parts.of)
          if (on.includes(part) && !infusionIn(entry, content, part))
            out.push({ entry, name: `${name}: ${PART[part] ?? part}`, part });
        return out;
      }
    if (!on.some((f) => suits(i, f)) || (entry.marks ?? []).some((x) => x.from === m.from)) return out;
    // magic is only put into what has none
    if (infusion && (i?.kind === 'magic' || entry.bonus || infusionIn(entry, content))) return out;
    return [{ entry, name }];
  });
}
const PART: Partial<Record<Fit, string>> = {
  armor: 'chest piece',
  boots: 'boots',
  helmet: 'helmet',
  weapon: 'its weapon',
};
/** A plain one to make it from, for things nobody writes down: boots, a ring, a robe. */
export const plainOf = (m: Making): string | undefined =>
  ({ boots: 'Boots', helmet: 'Helmet', ring: 'Ring', robe: 'Robe' })[
    m.on?.find((f) => ['boots', 'helmet', 'ring', 'robe'].includes(f)) as 'boots'
  ];
/** Spells it can keep. */
export const storable = (content: Content, m: Making): Spell[] =>
  Object.values(content.spells)
    .filter(
      (s) =>
        s.level > 0 &&
        s.level <= (m.spell?.max ?? 0) &&
        m.spell!.classes.some((k) => s.classes.includes(k)) &&
        /^(?:1 )?(?:magic )?action/i.test(s.time),
    )
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

/** Those that still exist: what was sold or used up is forgotten. */
export const active = (c: Character): Made[] =>
  (c.made ?? []).filter((m) => !m.entry || m.holder || c.inventory.some((e) => e.id === m.entry));
export const infused = (c: Character, content: Content): Made[] =>
  active(c).filter((m) => makingAt(content, m.from)?.making.infusion);

export interface Plan {
  /** the inventory line it goes into */ entry?: string;
  part?: Fit;
  /** a plain item to begin with, by name */ plain?: string;
  /** which item, when it makes one of several */ item?: string;
  kind?: string;
  pick?: string;
}
/** What would end if this were made now: the same one elsewhere, or the oldest above the limit. */
export function endsFirst(c: Character, content: Content, s: Sheet, m: SheetMaking): Made[] {
  const mine = active(c);
  const out = mine.filter((x) => x.from === m.from);
  const same = m.making.infusion ? out : out.slice(0, Math.max(0, out.length + 1 - (m.count ?? Infinity)));
  if (!m.making.infusion || !s.infusions) return same;
  const others = infused(c, content).filter((x) => !same.includes(x));
  return [...same, ...others.slice(0, Math.max(0, others.length + 1 - s.infusions))];
}
/** Takes back what was put into things: marks go, and what was made whole goes with them. */
export function unmark(inventory: InventoryEntry[], content: Content | null, by: string, gone: Made): InventoryEntry[] {
  return inventory.flatMap((e) => {
    if (e.id !== gone.entry) return [e];
    const left = (e.marks ?? []).filter((m) => !(m.by === by && m.from === gone.from && m.part === gone.part));
    if (left.length === (e.marks ?? []).length) return [e];
    if (gone.whole || (content && makingAt(content, gone.from)?.making.items)) return [];
    const { marks: _, ...rest } = e;
    // attunement ends with the magic that asked for it
    const asks = content && resolveItem({ ...rest, ...(left.length ? { marks: left } : {}) }, content)?.attunement;
    if (rest.attuned && content && !asks) delete rest.attuned;
    return [left.length ? { ...rest, marks: left } : rest];
  });
}
export function endMade(c: Character, content: Content, id: string): Character {
  const m = c.made?.find((x) => x.id === id);
  if (!m) return c;
  const made = c.made!.filter((x) => x.id !== id);
  const used = Object.fromEntries(Object.entries(c.play.resourcesUsed).filter(([k]) => !k.startsWith(`${id}/`)));
  return {
    ...c,
    made,
    // what somebody else holds is taken care of when this is saved
    inventory: m.holder ? c.inventory : unmark(c.inventory, content, c.id, m),
    play: { ...c.play, resourcesUsed: used },
  };
}

/** Makes it. Whatever has to end for that ends first. */
export function make(
  c: Character,
  content: Content,
  s: Sheet,
  m: SheetMaking,
  plan: Plan,
  uid: () => string,
): { c: Character; ended: Made[]; made: string } {
  const { making } = m;
  const ended = endsFirst(c, content, s, m);
  let out = ended.reduce((x, e) => endMade(x, content, e.id), c);
  const kind = making.kinds?.find((k) => k.id === plan.kind);
  const pick = making.carried ? plan.kind : plan.pick;
  const mark: Mark = {
    from: m.from,
    by: c.id,
    byName: c.name,
    lv: m.classLevel,
    int: s.mods.int,
    ...(m.dc ? { dc: m.dc } : {}),
    ...(pick ? { pick } : {}),
    ...(plan.part ? { part: plan.part } : {}),
    ...(making.until ? { ends: making.until } : {}),
  };
  const id = uid();
  const base: Made = {
    id: uid(),
    from: m.from,
    name: making.name,
    at: new Date().toISOString(),
    ...(kind && !making.carried ? { kind: kind.id } : {}),
    ...(plan.pick ? { pick: plan.pick } : {}),
    ...(plan.part ? { part: plan.part } : {}),
    ...(making.until ? { ends: making.until } : {}),
  };
  if (making.carried) {
    const name = `${making.name}: ${kind?.name ?? ''}`.replace(/: $/, '');
    return { c: { ...out, inventory: [...out.inventory, { id, name, qty: 1, marks: [mark] }] }, ended, made: name };
  }
  if (making.items) {
    const item = plan.item ?? making.items[0];
    const own = item.startsWith('~') || !content.items[item];
    const name = own ? item.replace(/^~/, '') : content.items[item].name;
    out = {
      ...out,
      inventory: [
        ...out.inventory,
        { id, ...(own ? { name: name.replace(/^\w/, (x) => x.toUpperCase()) } : { item }), qty: 1, marks: [mark] },
      ],
      made: [...active(out), { ...base, name, entry: id, whole: true }],
    };
    return { c: readied(out, content, id), ended, made: name };
  }
  if (making.on) {
    let entry = plan.entry;
    if (!entry && plan.plain) {
      entry = id;
      out = { ...out, inventory: [...out.inventory, { id, name: plan.plain, qty: 1 }] };
    }
    const at = out.inventory.find((e) => e.id === entry);
    if (!at) return { c, ended: [], made: '' };
    // one of a stack: the rest stay as they are
    const one = { ...at, qty: 1, marks: [...(at.marks ?? []), mark] };
    out = {
      ...out,
      inventory: out.inventory.flatMap((e) =>
        e.id !== entry
          ? [e]
          : e.qty > 1
            ? [one, { ...e, id: uid(), qty: e.qty - 1, equipped: undefined, at: undefined }]
            : [one],
      ),
      made: [...active(out), { ...base, entry }],
    };
    return { c: readied(out, content, entry!), ended, made: `${making.name}, in ${itemName(at, content)}` };
  }
  return {
    c: { ...out, made: [...active(out), base] },
    ended,
    made: kind ? `${making.name}: ${kind.name}` : making.name,
  };
}

/** Puts something on if its place is empty, so that nothing in use has to make room. */
export function readied(c: Character, content: Content, id: string): Character {
  const e = c.inventory.find((x) => x.id === id);
  const i = e && asItem(e, content);
  if (!e || e.equipped) return c;
  const place = placeOf(i);
  const now = new Set(spots(c, content).values());
  if (!place)
    return i?.kind === 'magic' && !/potion|scroll/i.test(i.category ?? '') ? wear(c, content, id, 'extra').c : c;
  if (place === 'hand') {
    const busy = (x: 'main' | 'off') => now.has(x) || now.has('both');
    if (isShield(i)) return busy('off') ? c : wear(c, content, id, 'off').c;
    if (isTwoHanded(i)) return wear(c, content, id, busy('main') || now.has('off') ? 'belt' : 'both').c;
    return wear(c, content, id, busy('main') ? 'belt' : 'main').c;
  }
  if (place === 'finger')
    return !now.has('finger')
      ? wear(c, content, id, 'finger').c
      : now.has('finger2')
        ? c
        : wear(c, content, id, 'finger2').c;
  return now.has(place) ? c : wear(c, content, id, place).c;
}

/** Marks say how good the maker was when they made it: brought up to date after gaining a level, wherever the item is. */
export function freshMarks(c: Character, by: string, s: Sheet): Character {
  const now = new Map(s.makes.map((m) => [m.from, m]));
  let hit = false;
  const inventory = c.inventory.map((e) => {
    if (!e.marks?.some((m) => m.by === by)) return e;
    const marks = e.marks.map((m) => {
      const k = m.by === by ? now.get(m.from) : undefined;
      if (!k || (m.lv === k.classLevel && m.int === s.mods.int && m.dc === k.dc)) return m;
      hit = true;
      const { dc: _, ...rest } = m;
      return { ...rest, lv: k.classLevel, int: s.mods.int, ...(k.dc ? { dc: k.dc } : {}) };
    });
    return { ...e, marks };
  });
  return hit ? { ...c, inventory } : c;
}

/** One thing out of somebody's pack, as it is handed over: not worn, not attuned to. */
export function handOver(
  e: InventoryEntry,
  qty: number,
  uid: () => string,
): { left?: InventoryEntry; gone: InventoryEntry } {
  const { equipped: _, at: __, attuned: ___, ...rest } = e;
  return qty >= e.qty ? { gone: rest } : { left: { ...e, qty: e.qty - qty }, gone: { ...rest, id: uid(), qty } };
}
/** A copy of somebody made magic of their own: it no longer answers to the first one, and what others hold isn't theirs. */
export function asCopy(c: Character, id: string): Character {
  const mine = (e: InventoryEntry) =>
    e.marks?.some((m) => m.by === c.id)
      ? { ...e, marks: e.marks.map((m) => (m.by === c.id ? { ...m, by: id } : m)) }
      : e;
  return {
    ...c,
    id,
    inventory: c.inventory.map(mine),
    ...(c.made ? { made: c.made.filter((m) => !m.holder || m.holder.id === c.id) } : {}),
  };
}
/** Into somebody's pack: beside the same thing, if there is nothing special about it. */
export function takeIn(c: Character, e: InventoryEntry): Character {
  const plain = (x: InventoryEntry) => !x.marks && !x.notes && !x.bonus && !x.base && !x.equipped && !x.attuned;
  const same = plain(e) && c.inventory.find((x) => plain(x) && x.item === e.item && x.name === e.name);
  return {
    ...c,
    inventory: same ? c.inventory.map((x) => (x === same ? { ...x, qty: x.qty + e.qty } : x)) : [...c.inventory, e],
  };
}

/** What a long rest ends. */
export function rested(c: Character): Character {
  const gone = (c.made ?? []).filter((m) => m.ends === 'long');
  const inventory = c.inventory.flatMap((e) => {
    if (!e.marks?.some((m) => m.ends === 'long')) return [e];
    const marks = e.marks.filter((m) => m.ends !== 'long');
    // an elixir is nothing but what was put into it
    if (!e.item && !marks.length) return [];
    const { marks: _, ...rest } = e;
    return [marks.length ? { ...rest, marks } : rest];
  });
  if (!gone.length && inventory.length === c.inventory.length && inventory.every((e, i) => e === c.inventory[i]))
    return c;
  return { ...c, inventory, ...(c.made ? { made: c.made.filter((m) => m.ends !== 'long') } : {}) };
}

/**
 * What a change to one character means for others: magic they hold that its maker ended, and makers whose work was lost.
 * Gives the changes by character id.
 */
export function echoes(before: Character, after: Character): { id: string; change: (c: Character) => Character }[] {
  const out: { id: string; change: (c: Character) => Character }[] = [];
  const left = new Set((after.made ?? []).map((m) => m.id));
  for (const m of before.made ?? [])
    if (m.holder && m.holder.id !== before.id && !left.has(m.id))
      out.push({ id: m.holder.id, change: (c) => ({ ...c, inventory: unmark(c.inventory, null, before.id, m) }) });
  const now = new Map(after.inventory.map((e) => [e.id, e]));
  for (const e of before.inventory)
    for (const x of e.marks ?? []) {
      if (x.by === before.id || now.get(e.id)?.marks?.some((y) => y.from === x.from && y.by === x.by)) continue;
      out.push({
        id: x.by,
        change: (c) =>
          c.made?.some((m) => m.entry === e.id && m.from === x.from)
            ? { ...c, made: c.made.filter((m) => !(m.entry === e.id && m.from === x.from)) }
            : c,
      });
    }
  return out;
}
