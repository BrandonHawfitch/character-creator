/** Set phrases of the source ("1/day", "At 3rd level, darkness (1/day)", "you resist cold") as rules the sheet can work out. */
import type { Ability, Effect, Feature, Resource } from '../shared/types.ts';
import { slug } from '../shared/util.ts';

const ABILITY = { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 };
const DAMAGE = 'acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder';
const amount = (s: string) => {
  const t = s.toLowerCase();
  if (/^\d+$/.test(t)) return t;
  if (t.startsWith('prof')) return 'prof';
  return t.slice(0, 3) in ABILITY ? `max(1, ${t.slice(0, 3)})` : '1';
};
const USES = /\b(\d+|prof(?:iciency)?|(?:str|dex|con|int|wis|cha) mod)(?: times)?(?: ?\/ ?| per )(day|rest)\b/i;
const ONCE = /\bonce (?:per|between|before|a|each) (day|rest(?:s|ing)?\b|(?:short or )?long rest|short rest)/i;
/** "1/day" and its many spellings. "/rest" comes back on a short rest. */
export function usesOf(text: string): { max: string; reset: Resource['reset'] } | undefined {
  const m = USES.exec(text);
  if (m) return { max: amount(m[1]), reset: /rest/i.test(m[2]) ? 'short' : 'long' };
  const o = ONCE.exec(text);
  if (o) return { max: '1', reset: /^(?:day|long)/i.test(o[1]) ? 'long' : 'short' };
  return /one attack roll, saving throw or ability check per day/i.test(text) ? { max: '1', reset: 'long' } : undefined;
}
/** Spells named in "Can cast the light cantrip. At 3rd level, sleep (1/day) (use Wis for DCs)". */
export function innate(f: Feature, has: (id: string) => boolean): Pick<Feature, 'effects' | 'resources'> | undefined {
  if (!/^(?:1\/day )?(?:you )?can cast\b/i.test(f.text) || /\bki\b|discipline/i.test(f.text)) return undefined;
  const ability = /\(use (\w{3})\w* for DCs?\)/i.exec(f.text)?.[1].toLowerCase() as Ability | undefined;
  const effects: Effect[] = [];
  const resources: Resource[] = [];
  let level = f.level;
  for (const part of f.text.split(/(?=\bAt \d+(?:st|nd|rd|th) level\b)/i)) {
    level = Number(/^At (\d+)/i.exec(part)?.[1] ?? level);
    // each run of names up to its "(1/day)"
    for (const run of part
      .replace(/\(use [^)]*\)|\[[^\]]*\]|\(an invisible\)/gi, '')
      .split(/(?<=\((?:\d|prof)\/(?:day|rest)\))|\bat will\b|\bcantrip\b|\. /i)) {
      const names = run
        .replace(/^At \d+\w+ level,?|\b(?:you )?can cast\b|\bthe\b|\b\d\/(?:day|rest)\b|\([^)]*\)|\bwhen\b.*/gi, ' ')
        .replace(/(poison|food) and (disease|drink)/gi, '$1-and-$2')
        .split(/,| and | or (?!destroy)/)
        .map((s) => slug(s.trim()))
        .filter(Boolean);
      const known = names
        .map(
          (n) =>
            ({
              'magic-hand': 'mage-hand',
              'armor-of-arcane': 'armor-of-agathys',
              enlarge: 'enlarge-reduce',
              'gust-illusion': 'gust',
              'invisibility-on-self': 'invisibility',
              'enlarge-on-self': 'enlarge-reduce',
            })[n] ?? n,
        )
        .filter(has);
      const uses = usesOf(run);
      for (const spell of known) {
        if (effects.some((e) => e.type === 'spell' && e.spell === spell)) continue;
        effects.push({
          type: 'spell',
          spell,
          ...(ability ? { ability } : {}),
          ...(level > f.level ? { when: `level >= ${level}` } : {}),
        });
        const name = spell
          .split('-')
          .map((w) => (/^(and|or|of|with|without)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))
          .join(' ');
        if (uses)
          resources.push({
            id: `${f.id}-${spell}`,
            name,
            max: level > f.level ? `step(level, 1,0, ${level},${uses.max})` : uses.max,
            reset: uses.reset,
          });
      }
    }
  }
  return effects.length ? { effects, ...(resources.length ? { resources } : {}) } : undefined;
}
/** Resistances and swimming speeds that always apply. */
function always(text: string): Effect[] {
  if (
    /\b(?:while|when|until|if|choose|chose|based on|reaction|ignore|\/day|\/rest|day|allies|breath weapon|for a round)\b/i.test(
      text,
    ) ||
    /drake|^(?:Sea|Desert|Tundra) - /i.test(text)
  )
    return [];
  const out: Effect[] = [];
  const list =
    new RegExp(
      `\\b(?:you )?(?:resist|(?:gain )?resistance (?:vs|to))\\s+((?:${DAMAGE})(?:(?:, (?:and )?| and )(?:${DAMAGE}))*)`,
      'i',
    ).exec(text)?.[1] ??
    new RegExp(`\\b((?:(?:${DAMAGE}) and )?(?:${DAMAGE})) (?:damage )?resistance`, 'i').exec(text)?.[1];
  for (const value of list?.toLowerCase().match(new RegExp(DAMAGE, 'g')) ?? [])
    out.push({ type: 'defense', kind: 'resistance', value });
  if (/resist nonmagical bludgeoning, piercing, and slashing/i.test(text))
    for (const k of ['bludgeoning', 'piercing', 'slashing'])
      out.push({ type: 'defense', kind: 'resistance', value: `${k} (nonmagical)` });
  const swim = /\bswim at (?:a )?speed (?:of )?(\d+)|(\d+) foot swim speed/i.exec(text);
  if (swim) out.push({ type: 'set', target: 'speed.swim', value: swim[1] ?? swim[2] });
  else if (/swim as fast as you (?:can )?walk/i.test(text))
    out.push({ type: 'set', target: 'speed.swim', value: 'speed' });
  return out;
}
export function worked(f: Feature, has: (id: string) => boolean): Feature {
  const next: Feature = { ...f };
  const spells = innate(f, has);
  const old = f.effects ?? [];
  const fresh = [...(spells?.effects ?? []), ...always(f.text)].filter(
    (n) =>
      !old.some((o) =>
        o.type === 'spell' && n.type === 'spell'
          ? o.spell === n.spell
          : o.type === 'defense' && n.type === 'defense'
            ? o.value === n.value
            : o.type === 'set' && n.type === 'set'
              ? o.target === n.target
              : false,
      ),
  );
  if (fresh.length) next.effects = [...old, ...fresh];
  // an empty list in the fills means: nothing to count here
  if (!f.resources) {
    const u = usesOf(f.text);
    if (spells?.resources) next.resources = spells.resources;
    else if (u) {
      const from = Number(/^At (\d+)/i.exec(f.text)?.[1] ?? 0);
      next.resources = [
        { id: f.id, name: f.name, ...u, ...(from > f.level ? { max: `step(level, 1,0, ${from},${u.max})` } : {}) },
      ];
    }
  }
  return next;
}
