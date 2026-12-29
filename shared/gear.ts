/** Starting equipment: taken once, remembered, and handed back exactly. Also what can be worn together. */
import { compute, resolveItem, signed } from './engine.ts';
import type { Character, Content, GearChoice, InventoryEntry, Item } from './types.ts';
import { uid } from './util.ts';

interface GearGroup {
  from: string;
  choice: GearChoice;
}
export interface Taken {
  option: number;
  picks: string[][];
}

export function gearGroups(c: Character, content: Content): GearGroup[] {
  const cls = content.classes[c.build.levels[0]?.class ?? ''];
  const bg = content.backgrounds[c.build.background ?? ''];
  return [
    ...(cls?.equipment ?? []).map((choice) => ({ from: cls!.name, choice })),
    ...(bg?.equipment ?? []).map((choice) => ({ from: bg!.name, choice })),
  ];
}
export const takenAt = (g: GearGroup, t: Taken | undefined): Taken =>
  t ?? { option: g.choice.options.length === 1 ? 0 : -1, picks: [] };
export const gearComplete = (groups: GearGroup[], taken: Record<number, Taken>) =>
  groups.every((g, i) => {
    const t = takenAt(g, taken[i]);
    const o = g.choice.options[t.option];
    return !!o && (o.picks ?? []).every((p, j) => (t.picks[j] ?? []).filter(Boolean).length >= p.count);
  });

/** Already taken, or (characters from before this was recorded) has things of its own. */
export const gearTaken = (c: Character) => !!c.build.gear || (!c.build.gearOpen && c.inventory.length > 0);

export function takeGear(c: Character, content: Content, taken: Record<number, Taken>): Character {
  if (c.build.gear) return c; // never twice
  const groups = gearGroups(c, content);
  const added: InventoryEntry[] = [];
  let gold = 0;
  const worn = (test: (i?: Item) => boolean) =>
    [...c.inventory, ...added].some((y) => y.equipped && test(content.items[y.item ?? '']));
  const put = (ref: string, qty: number) => {
    const it = content.items[ref];
    const label = ref.replace(/^text:/, '').replace(/^\w/, (ch) => ch.toUpperCase());
    const same = added.find((y) => (it ? y.item === ref : y.name === label) && !it?.weapon);
    if (same) {
      same.qty += qty;
      return;
    }
    const wear = it?.weapon
      ? true
      : it?.armor
        ? !worn((i) => !!i?.armor)
        : it?.kind === 'shield'
          ? !worn((i) => i?.kind === 'shield')
          : false;
    added.push({ id: uid(), ...(it ? { item: ref } : { name: label }), qty, ...(wear ? { equipped: true } : {}) });
  };
  groups.forEach((g, i) => {
    const t = takenAt(g, taken[i]);
    const o = g.choice.options[t.option];
    if (!o) return;
    o.items.forEach((y) => put(y.item, y.qty));
    (o.picks ?? []).forEach((_, j) => (t.picks[j] ?? []).filter(Boolean).forEach((y) => put(y, 1)));
    gold += o.gold ?? 0;
  });
  // a shield leaves one hand: a bow or a great sword waits in the pack
  if (worn((i) => i?.kind === 'shield'))
    for (const e of added)
      if (content.items[e.item ?? '']?.weapon?.properties.some((p) => /^two-handed/i.test(p))) delete e.equipped;
  const { gearOpen: _, ...build } = c.build;
  return {
    ...c,
    inventory: [...c.inventory, ...added],
    coins: { ...c.coins, gp: c.coins.gp + Math.floor(gold), sp: c.coins.sp + Math.round((gold % 1) * 10) },
    build: {
      ...build,
      gear: { ids: added.map((x) => x.id), gold, class: c.build.levels[0]?.class, background: c.build.background },
    },
  };
}

/** Hand it back, so it can be chosen again. Anything found or bought since stays. */
export function returnGear(c: Character, content: Content): Character {
  const g = c.build.gear;
  const { gear: _, ...rest } = c.build;
  const build = { ...rest, gearOpen: true as const };
  if (g) {
    const ids = new Set(g.ids);
    return {
      ...c,
      build,
      inventory: c.inventory.filter((e) => !ids.has(e.id)),
      coins: {
        ...c.coins,
        gp: Math.max(0, c.coins.gp - Math.floor(g.gold)),
        sp: Math.max(0, c.coins.sp - Math.round((g.gold % 1) * 10)),
      },
    };
  }
  // not recorded: everything that could have been starting equipment goes
  const all = new Set<string>();
  const text = (s: string) => s.replace(/^text:/, '').toLowerCase();
  for (const { choice } of gearGroups(c, content))
    for (const o of choice.options) {
      o.items.forEach((i) => all.add(text(i.item)));
      o.picks?.forEach((p) => p.from.forEach((i) => all.add(i)));
    }
  return { ...c, build, inventory: c.inventory.filter((e) => !all.has(e.item ?? text(e.name ?? ''))) };
}

/** The shelf an item belongs on. */
export const groupOf = (i?: Item) =>
  !i
    ? 'Your own'
    : i.weapon
      ? 'Weapons'
      : i.armor || i.kind === 'shield'
        ? 'Armor and shields'
        : /potion|scroll/i.test(i.category ?? '') || i.actions?.some((a) => a.consume)
          ? 'Potions and scrolls'
          : i.kind === 'magic'
            ? 'Magic items'
            : /ammunition/i.test(i.category ?? '')
              ? 'Ammunition'
              : 'Gear';
/** Is it something to put on, or hold ready? */
export const wearable = (i: Item) =>
  ['weapon', 'armor', 'shield'].includes(i.kind) || (i.kind === 'magic' && groupOf(i) !== 'Potions and scrolls');

/** Gives a character one item, in use at once unless it would have to take the place of armor or a shield. */
export function receive(c: Character, content: Content, item: string, id: string): Character {
  const it = content.items[item];
  if (!it || c.inventory.some((e) => e.id === id)) return c;
  const sort = (i?: Item) => (i?.armor ? 'armor' : i?.kind === 'shield' ? 'shield' : '');
  const taken = c.inventory.some((e) => e.equipped && sort(it) && sort(resolveItem(e, content)) === sort(it));
  const on = wearable(it) && !taken;
  return { ...c, inventory: [...c.inventory, { id, item, qty: 1, ...(on ? { equipped: true } : {}) }] };
}

/** Put on or take off: one suit of armor and one shield at a time. */
export function equip(c: Character, id: string, sort: (e: InventoryEntry) => 'armor' | 'shield' | 'other'): Character {
  const e = c.inventory.find((x) => x.id === id);
  if (!e) return c;
  const on = !e.equipped;
  const k = sort(e);
  return {
    ...c,
    inventory: c.inventory.map((o) =>
      o.id === id
        ? { ...o, equipped: on }
        : on && k !== 'other' && o.equipped && sort(o) === k
          ? { ...o, equipped: false }
          : o,
    ),
  };
}

/** What each weapon or armor would do for this character: "+5 to hit, 1d12 + 3" or "AC 16". */
export function tryOn(c: Character, content: Content, items: Item[]): Record<string, string> {
  const out: Record<string, string> = {};
  const hold = (l: Item[]) =>
    compute(
      { ...c, inventory: l.map((i) => ({ id: i.id, item: i.id, qty: 1, equipped: true, attuned: !!i.attunement })) },
      content,
    );
  const weapons = items.filter((i) => i.weapon);
  if (weapons.length)
    for (const a of hold(weapons).attacks)
      if (content.items[a.id])
        out[a.id] = `${signed(a.toHit.value)} to hit, ${a.damage}${a.dis?.length ? ', with disadvantage' : ''}`;
  for (const i of items) if (i.armor || i.kind === 'shield') out[i.id] = `AC ${hold([i]).ac.value}`;
  return out;
}
