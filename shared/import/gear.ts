/** Starting equipment from text: "(a) a martial weapon or (b) two simple weapons". */
import type { GearChoice, GearOption, Item } from '../types.ts';
import { slug } from '../util.ts';
import { HOW_MANY } from './effects.ts';

const plain = (s: string) =>
  slug(s.replace(/\([^)]*\)/g, ''))
    .split('-')
    .filter((w) => !['a', 'an', 'the', 'of', 'armor', 'set', 'any'].includes(w))
    .map((w) => w.replace(/(?<=[^s])s$/, ''))
    .sort()
    .join('-');
/** "scale mail armor", "hand crossbow", "bolts" → the library's item. */
function itemFinder(items: Item[]): (name: string) => string | undefined {
  const index = new Map<string, string>();
  for (const i of items)
    if (i.kind !== 'magic') {
      const k = plain(i.name);
      if (!index.has(k)) index.set(k, i.id);
    }
  for (const [k, id] of [
    ['bolt', 'crossbow-bolt'],
    ['bolt-crossbow', 'crossbow-bolt'],
    ['20-arrow-quiver', 'arrow'],
    ['pouch-spell-component', 'component-pouch'],
    ['clothe-common', 'clothes-common'],
  ] as const)
    if (!index.has(k) && items.some((i) => i.id === id)) index.set(k, id);
  return (n) => index.get(plain(n));
}
const weapons = (items: Item[], test: (w: NonNullable<Item['weapon']>) => boolean) =>
  items.filter((i) => i.kind === 'weapon' && i.weapon && test(i.weapon)).map((i) => i.id);

function option(text: string, items: Item[], find: ReturnType<typeof itemFinder>): GearOption {
  const out: GearOption = { label: text.replace(/^(?:either )?|[.;]$/g, '').trim(), items: [] };
  const picks: NonNullable<GearOption['picks']> = [];
  for (let part of text
    .replace(/[.;]\s*$/, '')
    .split(/,\s*(?:and )?| and (?!a half)/)
    .map((x) => x.trim())
    .filter(Boolean)) {
    const gold = /^(?:a (?:belt )?pouch (?:containing|with) )?(\d+) ?gp$/i.exec(part);
    if (gold) {
      out.gold = (out.gold ?? 0) + Number(gold[1]);
      if (/pouch/i.test(part) && find('pouch')) out.items.push({ item: find('pouch')!, qty: 1 });
      continue;
    }
    const n = new RegExp(`^(${Object.keys(HOW_MANY).join('|')}|ten|twenty|\\d+)\\s+`, 'i').exec(part);
    const qty = n ? (HOW_MANY[n[1].toLowerCase()] ?? { ten: 10, twenty: 20 }[n[1].toLowerCase()] ?? Number(n[1])) : 1;
    if (n) part = part.slice(n[0].length);
    const any = /^(?:any )?(simple|martial)(?: (melee|ranged))? weapons?(?: of your choice)?$/i.exec(
      part.replace(/ \(if proficient\)/i, ''),
    );
    if (any) {
      picks.push({
        label: `${qty > 1 ? `${qty} ` : ''}${part}`,
        count: qty,
        from: weapons(
          items,
          (w) => !!w.martial === /martial/i.test(any[1]) && (!any[2] || !!w.ranged === /ranged/i.test(any[2])),
        ),
      });
      continue;
    }
    const q = /^quiver (?:of|with|containing) (\d+) (.+)$/i.exec(part);
    const id = find(q ? q[2] : part) ?? (/armor/i.test(part) ? undefined : find(`${part} armor`));
    out.items.push({ item: id ?? `text:${part.slice(0, 200)}`, qty: q ? Number(q[1]) : qty });
  }
  if (picks.length) out.picks = picks;
  return out;
}

export function parseGear(lines: string[], items: Item[]): { gear: GearChoice[]; unknown: string[] } {
  const find = itemFinder(items);
  const gear: GearChoice[] = [];
  for (const raw of lines) {
    const line = raw
      .replace(/\*\*/g, '')
      .replace(/^(choose|select) [^:]*:\s*/i, '')
      .trim();
    if (!line) continue;
    const parts = line
      .split(/;?,?\s*(?:or )?\(([a-e])\)\s*/i)
      .filter((_, i) => i % 2 === 0)
      .map((x) => x.replace(/,?;? or$/i, '').trim())
      .filter(Boolean);
    gear.push({
      label: line,
      options: (parts.length > 1 || /\(a\)/i.test(line) ? parts : [line]).map((p) => option(p, items, find)),
    });
  }
  return {
    gear,
    unknown: gear.flatMap((g) =>
      g.options.flatMap((o) => o.items.filter((i) => i.item.startsWith('text:')).map((i) => i.item.slice(5))),
    ),
  };
}

/** What backgrounds call things, where the item goes by another name. Checked in order. */
const CALLED: [RegExp, string][] = [
  [/^(belt )?pouche?$|^(coin )?purse$/, 'pouch'],
  [/^(set of )?(dark )?common clothes$|^set of clothes$/, 'clothes-common'],
  [/^(set of )?fine clothes$/, 'clothes-fine'],
  [/^(set of )?travell?er'?s? clothes$|^(set of )?travell?'?s clothes$/, 'clothes-travelers'],
  [/^costume$/, 'clothes-costume'],
  [/^set of manacles$/, 'manacles'],
  [/^deck of (playing )?cards$/, 'playing-card-set'],
  [/^set of (bone )?dice$/, 'dice-set'],
  [/^(set of )?(feet of )?silk rope$/, 'rope-silk-50-feet'],
  [/^flasks? of oil$/, 'oil-flask'],
  [/^holy water$/, 'holy-water-flask'],
  [/^steel mirror$/, 'mirror-steel'],
  [/^hooded lantern$/, 'lantern-hooded'],
  [/^iron pot$/, 'pot-iron'],
  [/^(quill|(ink )?pen)$/, 'ink-pen'],
  [/^(bottle of )?(black )?ink$/, 'ink-1-ounce-bottle'],
  [/^small kni(fe|ves)$/, 'small-knife'],
  [/^length of chain$/, 'chain-10-feet'],
  [/^acid$/, 'acid-vial'],
  [/^belaying pin( \(club\))?$/, 'club'],
  [/^staff$/, 'quarterstaff'],
  [/^torch(es)?$/, 'torch'],
];
/** Kinds of thing a background lets you choose from. */
const KINDS: [RegExp, RegExp, string][] = [
  [/^(set of )?artisan'?s'? tools$/, /^artisan/i, 'artisan’s tools'],
  [/^musical instrument$/, /^musical/i, 'a musical instrument'],
  [/^(type of )?gaming set$/, /^gaming/i, 'a gaming set'],
  [/^holy symbol$/, /^holy symbol/i, 'a holy symbol'],
];

/**
 * Gear written as a list of short phrases, the way backgrounds list it. What the library has becomes that item,
 * "a musical instrument of your choice" becomes a pick, "dice or cards" a choice, and the rest stays as written.
 */
export function gearFromWords(words: string[], gold: number, items: Item[]): GearChoice[] {
  const ids = new Set(items.map((i) => i.id));
  const find = itemFinder(items);
  const count = new RegExp(`^(${Object.keys(HOW_MANY).join('|')}|ten|twenty|\\d+)\\s+`, 'i');
  const main: GearOption = { label: '', items: [], ...(gold ? { gold } : {}) };
  const said: string[] = [];
  const out: GearChoice[] = [];
  const read = (raw: string) => {
    const n = /^50 feet of /i.test(raw) ? null : count.exec(raw);
    const many = n?.[1].toLowerCase() ?? '';
    const qty = n ? (HOW_MANY[many] ?? { ten: 10, twenty: 20 }[many] ?? Number(many)) : 1;
    const name = (n ? raw.slice(n[0].length) : raw)
      .toLowerCase()
      .replace(/’/g, "'")
      .replace(/^50 /, '')
      .replace(/ (?:of your choice|\(your choice\))$/, '')
      .trim();
    const kind = KINDS.find(([re]) => re.test(name));
    const from = kind ? items.filter((i) => i.kind !== 'magic' && kind[1].test(i.category ?? '')).map((i) => i.id) : [];
    const called = CALLED.find(([re]) => re.test(name))?.[1];
    const id = called && ids.has(called) ? called : find(name);
    return { qty, id, from, label: kind?.[2], raw };
  };
  const put = (o: GearOption, r: ReturnType<typeof read>) => {
    if (r.from.length) (o.picks ??= []).push({ label: r.label!, count: r.qty, from: r.from });
    else o.items.push(r.id ? { item: r.id, qty: r.qty } : { item: `text:${r.raw}`, qty: 1 });
  };
  for (const w of words.flatMap((x) => (/ or /i.test(x) ? [x] : x.split(/,\s*/))).map((x) => x.trim())) {
    if (!w) continue;
    // "OR" in capitals is always a choice; "or" only when each side is something the library knows
    const sides = w.split(w.includes(' OR ') ? / OR / : /,? or /).map((x) => read(x.trim()));
    if (sides.length > 1 && (w.includes(' OR ') || sides.every((r) => r.id || r.from.length)))
      out.push({
        label: 'Choose one',
        options: sides.map((r) => {
          const o: GearOption = { label: r.label ?? r.raw, items: [] };
          put(o, r);
          return o;
        }),
      });
    else {
      put(main, sides.length > 1 ? { ...read(w), id: undefined, from: [] } : sides[0]);
      said.push(w);
    }
  }
  main.label = [...said, ...(gold ? [`${gold} gp`] : [])].join(', ');
  return [...(main.label ? [{ label: 'You also start with', options: [main] }] : []), ...out];
}
