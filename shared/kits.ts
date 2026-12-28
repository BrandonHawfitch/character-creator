/** Parts lists: a creature put together from a choice of parts, each good or better, that a player can then run. */
import { z } from 'zod';
import { type Character, type Edition, newCharacter } from './types.ts';

const text = (max: number) => z.string().trim().max(max);
const stats = {
  hp: z.number().int().min(1).max(9999),
  ac: z.number().int().min(0).max(60),
  speed: z.number().int().min(0).max(500),
};
const set = z.object({ ...stats, size: z.enum(['Medium', 'Large', 'Huge']) }).partial();

export const kitSchema = z.object({
  format: z.literal('loreforge.kit'),
  version: z.literal(1),
  name: text(80).min(1),
  /** what it is before any part goes in */ base: z.object({ ...stats, text: text(1000).optional() }),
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
            z.object({ name: text(60).min(1), text: text(1000).min(1), best: text(1000).min(1), set: set.optional() }),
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

/** The sheet of what was built, for the player who runs it. */
export function buildKit(
  k: Kit,
  picks: Pick[],
  who: { name: string; extra?: string; owner: string; edition: Edition; id: string },
): Character {
  const chosen = k.parts.map((p, i) => ({ part: p, o: p.options[picks[i].option], q: picks[i].quality }));
  const made = Object.assign(
    { hp: k.base.hp, ac: k.base.ac, speed: k.base.speed },
    ...chosen.map((c) => c.o.set ?? {}),
  );
  const words = { best: k.best, plain: k.plain, poor: k.poor ?? k.plain };
  const notes = [
    ...(k.base.text ? [k.base.text] : []),
    ...(made.size && made.size !== 'Medium' ? [`Size: ${made.size}.`] : []),
    ...chosen.map(
      ({ part, o, q }) =>
        `${part.name}: ${o.name} (${words[q]}). ${o.text}${q === 'best' ? ` ${o.best}` : q === 'poor' && k.poorText ? ` ${k.poorText}` : ''}`,
    ),
    ...(who.extra?.trim() ? [who.extra.trim()] : []),
  ].join('\n\n');
  return {
    ...newCharacter(who.edition, who.owner, who.id),
    name: who.name.trim() || k.name,
    details: { notes },
    overrides: { hp: made.hp, ac: made.ac, speed: made.speed, initiative: 0 },
  };
}
