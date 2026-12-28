/** Reading stat blocks: what an ability rolls, how often it can be used, and how hard a fight is. */
import { ABILITIES, ABILITY_NAMES, type Ability, type Edition, type Monster, type Power } from './types.ts';

export const modOf = (score: number) => Math.floor((score - 10) / 2);
export const crText = (cr: number) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));
export const crFrom = (s: string): number | undefined => {
  const m = /(\d+)\s*\/\s*(\d+)|([½¼⅛])|(\d+)/.exec(s);
  return m
    ? m[1]
      ? Number(m[1]) / Number(m[2])
      : m[3]
        ? { '½': 0.5, '¼': 0.25, '⅛': 0.125 }[m[3]]
        : Number(m[4])
    : undefined;
};
const XP = [
  10, 200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000, 11500, 13000, 15000, 18000, 20000,
  22000, 25000, 33000, 41000, 50000, 62000, 75000, 90000, 105000, 120000, 135000, 155000,
];
export const xpOf = (m: Pick<Monster, 'cr' | 'xp'>) =>
  m.xp ?? (m.cr === 0.125 ? 25 : m.cr === 0.25 ? 50 : m.cr === 0.5 ? 100 : XP[Math.min(30, Math.floor(m.cr))]);
export const profOf = (m: Pick<Monster, 'cr' | 'prof'>) =>
  m.prof ?? Math.max(2, 2 + Math.floor((Math.max(1, m.cr) - 1) / 4));
export const initOf = (m: Pick<Monster, 'initiative' | 'scores'>) => m.initiative ?? modOf(m.scores.dex);
export const saveOf = (m: Pick<Monster, 'saves' | 'scores'>, a: Ability) => m.saves?.[a] ?? modOf(m.scores[a]);
export const legendaryOf = (m: Monster) => (m.legendary?.length ? (m.legendaryCount ?? 3) : 0);

export interface Reading {
  /** the name without its "(Recharge 5–6)" */
  name: string;
  attack?: number;
  damage: { dice: string; type: string }[];
  save?: Ability;
  dc?: number;
  half?: boolean;
  /** day: uses per day. recharge: comes back on a d6 roll this high at the start of its turn. rest: after a rest */
  uses?: { max: number; per: 'day' | 'recharge' | 'rest'; on?: number };
}
const DICE = String.raw`\d+d\d+(?:\s*[+−–-]\s*\d+)?`;
/** Every roll in a piece of text, for making it clickable. */
export const ROLLS = new RegExp(String.raw`(${DICE})|([+−-]\d+)(?= to hit)|(?<=Attack Roll: )([+−-]\d+)`, 'g');
export const tidyDice = (d: string) =>
  d
    .replace(/[−–]/g, '-')
    .replace(/\s+/g, '')
    .replace(/([+-])/, ' $1 ');
const abilityIn = (s: string) => ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === s.toLowerCase());

export function readPower(p: Power): Reading {
  const t = p.text.replace(/\*+/g, '');
  const out: Reading = { name: p.name, damage: [] };
  const u =
    /\s*\((?:[^()]*?;\s*)?(?:(\d+)\/(?:day|battle|fight|rest|event)[^()]*|recharge (\d)(?:\s*[–-]\s*6)?|recharges after a[^()]*rest)\)/i.exec(
      p.name,
    );
  if (u) {
    out.name = p.name.replace(u[0], '').trim();
    out.uses = u[1]
      ? { max: Number(u[1]), per: 'day' }
      : u[2]
        ? { max: 1, per: 'recharge', on: Number(u[2]) }
        : { max: 1, per: 'rest' };
  }
  const hit = /([+−-]\d+) to hit|Attack Roll: ([+−-]\d+)/i.exec(t);
  if (hit) out.attack = Number((hit[1] ?? hit[2]).replace('−', '-'));
  // "Dexterity Saving Throw: DC 18" (2024) or "a DC 18 Dexterity saving throw" (2014)
  const s = /(\w+) Saving Throw: DC (\d+)/i.exec(t) ?? /DC (\d+) (\w+) (?:saving throw|save)/i.exec(t);
  if (s) {
    const named = abilityIn(s[1]) ?? abilityIn(s[2]);
    if (named) {
      out.save = named;
      out.dc = Number(/^\d+$/.test(s[1]) ? s[1] : s[2]);
      out.half = /half (?:as much )?damage/i.test(t);
    }
  }
  // an attack's damage is what follows "Hit:"; alternatives ("or 8 (1d10 + 3) if used with two hands") and conditional extras stay out
  let from = /Hit:\s*(.*)/is.exec(t)?.[1] ?? t;
  from =
    from.split(/, or (?=\d)|\. (?=[A-Z])/)[0].length > 12 && hit ? from.split(/, or (?=\d)|\. (?=[A-Z])/)[0] : from;
  if (hit) from = from.replace(/,? plus [^,.]*? if [^.]*/i, '');
  const all = [
    ...from.matchAll(new RegExp(String.raw`(?:\d+ \()?(${DICE})\)?\s+([A-Za-z]+(?:,? or [a-z]+)*)?\s*damage`, 'gi')),
  ];
  for (const m of hit ? all : all.slice(0, 1))
    out.damage.push({ dice: tidyDice(m[1]), type: (m[2] ?? '').toLowerCase() });
  // "Hit: 1 piercing damage, and …": what follows needs a save, so it isn't part of the hit
  const flat = hit && /^(\d+) (\w+) damage/i.exec(from);
  if (flat) out.damage = [{ dice: flat[1], type: flat[2].toLowerCase() }];
  return out;
}

/** Spell slots and daily spells written into a Spellcasting trait: "3rd level (2 slots)", "1/day each: …". */
function castingUses(p: Power): { key: string; name: string; max: number }[] {
  if (!/spellcasting/i.test(p.name)) return [];
  const out: { key: string; name: string; max: number }[] = [];
  for (const m of p.text.matchAll(/(\d)(?:st|nd|rd|th)[- ]level \((\d+) slots?\)/gi))
    out.push({ key: `slot ${m[1]}`, name: `Level ${m[1]} slots`, max: Number(m[2]) });
  for (const m of p.text.matchAll(/(\d+)\/day( each)?[^:]*:\s*([^\n]+)/gi))
    for (const s of m[2] ? m[3].split(/,\s*(?![^()]*\))/) : [m[3]]) {
      const n = s.replace(/[*_.]/g, '').trim();
      if (n) out.push({ key: `spell ${n}`.slice(0, 200), name: n, max: Number(m[1]) });
    }
  return out;
}
export interface Use {
  key: string;
  name: string;
  max: number;
  per: 'day' | 'recharge' | 'rest' | 'round';
  on?: number;
}
/** Everything a monster can run out of. */
export function usesOf(m: Monster): Use[] {
  const out: Use[] = [];
  if (legendaryOf(m)) out.push({ key: 'legendary', name: 'Legendary actions', max: legendaryOf(m), per: 'round' });
  for (const l of ['traits', 'actions', 'bonus', 'reactions'] as const)
    for (const p of m[l] ?? []) {
      const r = readPower(p);
      if (r.uses) out.push({ key: p.name, name: r.name, ...r.uses });
      out.push(...castingUses(p).map((x) => ({ ...x, per: 'day' as const })));
    }
  return out;
}

// ---------------------------------------------------------------- how hard a fight is

/** Per character, by level. 2014: easy, medium, hard, deadly. 2024: low, moderate, high. */
const BUDGET_14 = [
  [25, 50, 75, 100],
  [50, 100, 150, 200],
  [75, 150, 225, 400],
  [125, 250, 375, 500],
  [250, 500, 750, 1100],
  [300, 600, 900, 1400],
  [350, 750, 1100, 1700],
  [450, 900, 1400, 2100],
  [550, 1100, 1600, 2400],
  [600, 1200, 1900, 2800],
  [800, 1600, 2400, 3600],
  [1000, 2000, 3000, 4500],
  [1100, 2200, 3400, 5100],
  [1250, 2500, 3800, 5700],
  [1400, 2800, 4300, 6400],
  [1600, 3200, 4800, 7200],
  [2000, 3900, 5900, 8800],
  [2100, 4200, 6300, 9500],
  [2400, 4900, 7300, 10900],
  [2800, 5700, 8500, 12700],
];
const BUDGET_24 = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000],
];
const TIMES = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
export interface Difficulty {
  word: string;
  xp: number;
  /** 2014: XP after the multiplier for numbers */ adjusted?: number;
  budget: number[];
  names: string[];
}
export function difficulty(edition: Edition, levels: number[], foes: number[]): Difficulty {
  const xp = foes.reduce((a, b) => a + b, 0);
  const table = edition === '2014' ? BUDGET_14 : BUDGET_24;
  const names = edition === '2014' ? ['Easy', 'Medium', 'Hard', 'Deadly'] : ['Low', 'Moderate', 'High'];
  const budget = names.map((_, i) => levels.reduce((n, l) => n + table[Math.min(20, Math.max(1, l)) - 1][i], 0));
  if (edition === '2014') {
    const n = foes.length;
    const at =
      (n <= 1 ? 1 : n === 2 ? 2 : n <= 6 ? 3 : n <= 10 ? 4 : n <= 14 ? 5 : 6) +
      (levels.length && levels.length < 3 ? 1 : levels.length > 5 ? -1 : 0);
    const adjusted = n ? Math.floor(xp * TIMES[at]) : 0;
    const i = budget.filter((b) => adjusted >= b).length;
    return { word: !levels.length || !n ? '' : i ? names[i - 1] : 'Trivial', xp, adjusted, budget, names };
  }
  // 2024: the budget is the most a fight of that difficulty should have
  const i = budget.findIndex((b) => xp <= b);
  return { word: !levels.length || !foes.length ? '' : i < 0 ? 'Beyond high' : names[i], xp, budget, names };
}
