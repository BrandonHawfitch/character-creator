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
