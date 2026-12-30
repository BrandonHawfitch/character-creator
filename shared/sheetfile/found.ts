/** What a character sheet from somewhere else says, before any of it is looked up in the library. */
import { ABILITIES, type Ability, type Edition, SKILLS } from '../types.ts';

export type Mark = 'prof' | 'expert';
export interface Found {
  /** only when the sheet itself makes it clear */ edition?: Edition;
  name?: string;
  /** as written: "Fighter 5 / Rogue 2" */ classes?: string;
  subclass?: string;
  /** all levels together, or those of the only class */ level?: number;
  species?: string;
  background?: string;
  alignment?: string;
  xp?: string;
  scores: Partial<Record<Ability, number>>;
  /** the modifiers next to them */ mods: Partial<Record<Ability, number>>;
  /** bonuses by skill or ability */ saves: Partial<Record<Ability, number>>;
  skills: Record<string, number>;
  /** 'save.str', 'skill.stealth'. Left out when the sheet has no such marks at all */ marks?: Record<string, Mark>;
  /** plain numbers: ac, hp, hpNow, hpTemp, initiative, speed, passive, prof */
  numbers: Partial<Record<NumberKey, number>>;
  hitDice?: string;
  inspiration?: boolean;
  casting: { class?: string; ability?: string; dc?: number; attack?: number }[];
  /** level only where the sheet says so. prepared: undefined when it isn't marked */
  spells: { name: string; level?: number; prepared?: boolean }[];
  weapons: { name: string; attack?: string; damage?: string }[];
  items: { name: string; qty?: number; attuned?: boolean }[];
  /** equipment written as text */ gear: string[];
  /** languages, tools, weapons and armor */ proficiencies: string[];
  /** features, traits and feats */ features: string[];
  coins: Partial<Record<Coin, number>>;
  personality: Labeled[];
  appearance: Labeled[];
  backstory?: string;
  /** everything there was no other place for */ rest: Labeled[];
}
export interface Labeled {
  label: string;
  text: string;
}
export const NUMBERS = ['ac', 'hp', 'hpNow', 'hpTemp', 'initiative', 'speed', 'passive', 'prof'] as const;
export type NumberKey = (typeof NUMBERS)[number];
export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
export type Coin = (typeof COINS)[number];

export const nothing = (): Found => ({
  scores: {},
  mods: {},
  saves: {},
  skills: {},
  numbers: {},
  casting: [],
  spells: [],
  weapons: [],
  items: [],
  gear: [],
  proficiencies: [],
  features: [],
  coins: {},
  personality: [],
  appearance: [],
  rest: [],
});

export const modOf = (score: number) => Math.floor((score - 10) / 2);
/** "+3", "−1", "30 ft.", "1,250" → the number in it */
export function numberIn(s: string | undefined): number | undefined {
  const m = /([+-]\s*)?\d+/.exec((s ?? '').replace(/[−–‒]/g, '-').replace(/(\d),(?=\d{3}\b)/g, '$1'));
  return m ? Number(m[0].replace(/\s/g, '')) : undefined;
}
const signed = (s: string) => /^\s*[+−–-]\s*\d/.test(s);

/** Two numbers for one ability. Some sheets have the score in the big box and others the modifier, so go by what fits. */
export function scoreFrom(values: string[]): { score?: number; mod?: number } {
  const all = values.filter((v) => numberIn(v) !== undefined).map((v) => ({ n: numberIn(v)!, sign: signed(v) }));
  for (const a of all)
    for (const b of all)
      if (a !== b && !a.sign && a.n >= 1 && a.n <= 30 && modOf(a.n) === b.n) return { score: a.n, mod: b.n };
  const plain = all.filter((a) => !a.sign && a.n >= 1 && a.n <= 30).sort((a, b) => b.n - a.n)[0];
  const other = all.find((a) => a !== plain);
  // a lone 3 is far more likely a modifier written without its sign
  if (plain && (plain.n > 5 || other?.sign)) return { score: plain.n, mod: other?.n };
  return { mod: (other ?? plain)?.n };
}

/** How much of what matters was found. A real sheet has most of it; some other document has next to nothing. */
export const weight = (f: Found) =>
  (f.name ? 1 : 0) +
  (f.classes ? 3 : 0) +
  (f.species ? 2 : 0) +
  (f.background ? 1 : 0) +
  Object.keys(f.scores).length +
  Object.keys(f.numbers).length / 2 +
  Object.keys(f.skills).length / 6;

/** Some other document has a few of the words, but not the numbers. */
export const enough = (f: Found) => {
  const abilities = Object.keys({ ...f.scores, ...f.mods }).length;
  return abilities >= 3 || (!!f.classes && !!f.species && Object.keys(f.numbers).length >= 2);
};

/** Fills what one reading left open with what another one found. */
export function fill(a: Found, b: Found): Found {
  const out = {
    ...b,
    ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== '')),
  } as Found;
  for (const k of ['scores', 'mods', 'saves', 'skills', 'numbers', 'coins'] as const)
    (out as unknown as Record<string, object>)[k] = { ...b[k], ...a[k] };
  for (const k of [
    'casting',
    'spells',
    'weapons',
    'items',
    'gear',
    'proficiencies',
    'features',
    'personality',
    'appearance',
    'rest',
  ] as const)
    if (!a[k].length) (out as unknown as Record<string, unknown[]>)[k] = b[k];
  return out;
}

/** The bonuses say who is proficient, on sheets that don't mark it. */
export function marksFrom(f: Found): Record<string, Mark> {
  if (f.marks && Object.keys(f.marks).length) {
    // no sheet has room to mark expertise, but the number gives it away
    const p = f.numbers.prof;
    const out = { ...f.marks };
    if (p)
      for (const [id, n] of Object.entries(f.skills)) {
        const mod = modAt(f, SKILLS[id].ability);
        if (out[`skill.${id}`] && mod !== undefined && n - mod >= p * 2) out[`skill.${id}`] = 'expert';
      }
    return out;
  }
  const out: Record<string, Mark> = {};
  const p = f.numbers.prof;
  if (!p) return out;
  const put = (key: string, n: number | undefined, a: Ability) => {
    const mod = modAt(f, a);
    if (n === undefined || mod === undefined) return;
    if (n - mod >= p * 2) out[key] = 'expert';
    else if (n - mod >= p) out[key] = 'prof';
  };
  for (const a of ABILITIES) put(`save.${a}`, f.saves[a], a);
  // every save raised by the same item isn't proficiency
  if (ABILITIES.every((a) => out[`save.${a}`])) for (const a of ABILITIES) delete out[`save.${a}`];
  for (const [id, n] of Object.entries(f.skills)) put(`skill.${id}`, n, SKILLS[id].ability);
  return out;
}
export const modAt = (f: Found, a: Ability) =>
  f.scores[a] !== undefined ? modOf(f.scores[a]!) : (f.mods[a] as number | undefined);
