/** Parts lists: a creature put together from a choice of parts, each good or better, that a player can then run. */
import { z } from 'zod';
import type { Monster, Power } from './types.ts';

const text = (max: number) => z.string().trim().max(max);
const stats = {
  hp: z.number().int().min(1).max(9999),
  ac: z.number().int().min(0).max(60),
  speed: z.number().int().min(0).max(500),
};
const set = z
  .object({
    ...stats,
    size: z.enum(['Medium', 'Large', 'Huge']),
    /** more on every hit */ damage: z.number().int().min(0).max(99),
  })
  .partial();

const power = z.object({ name: text(120).min(1), text: text(2000) });
const LISTS = ['traits', 'actions', 'bonus', 'reactions'] as const;
/** What a part lets the creature do, as its stat block says it, so that players can roll it. */
const powers = z
  .object({
    traits: z.array(power).max(6),
    actions: z.array(power).max(6),
    bonus: z.array(power).max(6),
    reactions: z.array(power).max(6),
  })
  .partial();

export const kitSchema = z.object({
  format: z.literal('loreforge.kit'),
  version: z.literal(1),
  name: text(80).min(1),
  /** what it is before any part goes in */ base: z.object({
    ...stats,
    text: text(1000).optional(),
    type: text(60).optional(),
  }),
  /** what the qualities are called, the best first, and what each one means */
  best: text(40).min(1),
  plain: text(40).min(1),
  poor: text(40).min(1).optional(),
  about: text(3000).optional(),
  parts: z
    .array(
      z.object({
        name: text(60).min(1),
        /** what to roll for it */ check: text(200).optional(),
        options: z
          .array(
            z.object({
              name: text(60).min(1),
              text: text(1000).min(1),
              best: text(1000).min(1),
              set: set.optional(),
              /** without these, the text above becomes a trait */ powers: powers.optional(),
              /** instead of those, for the best quality */ bestPowers: powers.optional(),
            }),
          )
          .min(1)
          .max(12),
      }),
    )
    .min(1)
    .max(8),
  /** the text for the poorest quality */ poorText: text(500).optional(),
});
export type Kit = z.infer<typeof kitSchema>;
export type Quality = 'best' | 'plain' | 'poor';
export interface Pick {
  option: number;
  quality: Quality;
}

/** What to send to the players' phones, so that they can choose. */
export const kitText = (k: Kit) =>
  [
    `Every ${k.name.toLowerCase()} starts with ${k.base.hp} hit points, AC ${k.base.ac} and speed ${k.base.speed} feet. ${k.base.text ?? ''}`.trim(),
    ...(k.about ? [k.about] : []),
    ...k.parts.map((p, i) =>
      [
        `## ${i + 1}. ${p.name}${p.check ? ` (${p.check})` : ''}`,
        ...p.options.map((o) => `- **${o.name}:** ${o.text} *${k.best} adds:* ${o.best}`),
      ].join('\n'),
    ),
  ].join('\n\n');

/** The stat block of what was built, for whoever runs it. */
export function buildKit(k: Kit, picks: Pick[], who: { name: string; extra?: string }): Monster {
  const chosen = k.parts.map((p, i) => ({ part: p, o: p.options[picks[i].option], q: picks[i].quality }));
  const made = Object.assign(
    { hp: k.base.hp, ac: k.base.ac, speed: k.base.speed },
    ...chosen.map((c) => c.o.set ?? {}),
  ) as { hp: number; ac: number; speed: number; size?: string };
  // “2d6{+1}” in a part's lines takes in what the other parts add to damage
  const more = chosen.reduce((n, c) => n + (c.o.set?.damage ?? 0), 0);
  const sum = (t: string) => t.replace(/\{\+(\d+)\}/g, (_, n) => (Number(n) + more ? ` + ${Number(n) + more}` : ''));
  const words = { best: k.best, plain: k.plain, poor: k.poor ?? k.plain };
  const lists: Record<(typeof LISTS)[number], Power[]> = { traits: [], actions: [], bonus: [], reactions: [] };
  if (k.base.text) lists.traits.push({ name: k.name, text: k.base.text });
  for (const { part, o, q } of chosen) {
    const own = (q === 'best' && o.bestPowers) || o.powers;
    if (!own)
      lists.traits.push({
        name: `${part.name}: ${o.name} (${words[q]})`,
        text: q === 'best' ? `${o.text} ${o.best}` : o.text,
      });
    else for (const l of LISTS) lists[l].push(...(own[l] ?? []).map((p) => ({ name: p.name, text: sum(p.text) })));
    if (q === 'poor' && k.poorText)
      lists.traits.push({ name: `${words.poor} ${part.name.toLowerCase()} (${o.name})`, text: k.poorText });
  }
  // "Fireball (1/Event): …" becomes a power of its own, with a box to tick off
  for (const l of (who.extra ?? '')
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean)) {
    const m = /^([^:.]{2,80}):\s+(.+)$/.exec(l);
    lists.traits.push(m ? { name: m[1], text: m[2] } : { name: 'Their own touch', text: l });
  }
  const name = who.name.trim() || k.name;
  return {
    id: 'built',
    name,
    size: made.size ?? 'Medium',
    type: k.base.type ?? k.name,
    ac: made.ac,
    hp: made.hp,
    speed: `${made.speed} ft.`,
    scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    initiative: 0,
    cr: 0,
    xp: 0,
    text: chosen.map(({ part, o, q }) => `${part.name}: ${o.name} (${words[q]}).`).join(' '),
    ...Object.fromEntries(LISTS.flatMap((l) => (lists[l].length ? [[l, lists[l]]] : []))),
  };
}
