/**
 * The rules engine: one pure function from (character, content) to the calculated sheet.
 * Nothing here is stored, so a rules fix corrects every existing character.
 */
import { evalBool, evalNumber, evaluate, type Env } from './formula.ts';
import { heldTo, learnable, renamed, spellFinder, withPicks, withSpells } from './spells.ts';
import { resolveItem } from './items.ts';
import { infusions, withMakes } from './known.ts';
import { restOf } from './rest.ts';
import { eachName, makingAt, optionAt } from './making.ts';
import { SKILL, weaponTerm } from './terms.ts';
import { BODY, HAND_SPOTS, isLight, needsHand, placeOf, spots as spotsOf } from './worn.ts';
import {
  type Subclass,
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  type Ability,
  type ActiveFeature,
  type Attack,
  type Buff,
  type Caster,
  type Character,
  type Choice,
  type Content,
  type Effect,
  type Feature,
  type InventoryEntry,
  type Item,
  type Option,
  type Part,
  type Sheet,
  type SkillStat,
  type Slot,
  type Spot,
  type Stat,
  type Spell,
  type Spellcasting,
} from './types.ts';

export { resolveItem };
export const mod = (score: number) => Math.floor((score - 10) / 2);
const profBonus = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4);
export const hpForLevel = (hp: 'max' | 'avg' | number, die: number) =>
  hp === 'max' ? die : hp === 'avg' ? die / 2 + 1 : hp;

/** Spell slots by full-caster level. */
export const SLOTS = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const pad9 = (row: number[]) => Array.from({ length: 9 }, (_, i) => row[i] ?? 0);

/** The slot-table row a single-class caster of this level reads. */
export function ownCasterLevel(p: Spellcasting['progression'], level: number): number {
  switch (p) {
    case 'full':
      return level;
    case 'half':
      return level < 2 ? 0 : Math.ceil(level / 2);
    case 'half-up':
      return Math.ceil(level / 2);
    case 'third':
      return level < 3 ? 0 : Math.ceil(level / 3);
    case 'pact':
    case 'third-pact':
      return 0;
  }
}
/** What a class adds to the shared table when multiclassed. */
function sharedCasterLevel(p: Spellcasting['progression'], level: number): number {
  switch (p) {
    case 'full':
      return level;
    case 'half':
      return Math.floor(level / 2);
    case 'half-up':
      return Math.ceil(level / 2);
    case 'third':
      return Math.floor(level / 3);
    case 'pact':
    case 'third-pact':
      return 0;
  }
}
export const pactSlots = (level: number) => ({
  count: level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1,
  level: Math.min(5, Math.ceil(level / 2)),
});

// ---------------------------------------------------------------- what the character has

interface Ctx {
  key: string;
  source: string;
  group: Slot['group'];
  classId?: string;
  classLevel?: number;
  charLevel: number;
}
interface Live {
  feature: Feature | Option;
  ctx: Ctx;
  level: number;
  /** what things made with it refer to it by: see making.ts */
  at: string;
}

interface Collected {
  live: Live[];
  slots: Slot[];
  has: Set<string>;
}

function classLevels(c: Character): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of c.build.levels) out[l.class] = (out[l.class] ?? 0) + 1;
  return out;
}

function collect(c: Character, content: Content, env: Env, has: Set<string>): Collected {
  const live: Live[] = [];
  const slots: Slot[] = [];
  const found = new Set<string>();
  const charLevel = c.build.levels.length;
  const byClass = classLevels(c);
  const envFor = (ctx: Ctx): Env => ({
    vars: { ...env.vars, classLevel: ctx.classLevel ?? charLevel },
    fns: { ...env.fns, has: (id) => has.has(String(id)) },
  });

  const exists = (choice: Choice, id: string) => {
    if (choice.kind === 'subclass') return !!content.subclasses[id];
    if (choice.kind === 'feat') return !!content.feats[id];
    if (choice.kind === 'asi') return !id.startsWith('feat:') || !!content.feats[id.slice(5)];
    if (choice.kind !== 'option') return true;
    return !!optionAt(choice.options ?? content.optionSets[String(choice.from)]?.options ?? [], id, content);
  };
  const asks = (x: Choice) => JSON.stringify([x.kind, x.from, x.options?.map((o) => o.id)]);
  const addSlot = (choice: Choice, ctx: Ctx, at: number, by?: Feature | Option): Slot | null => {
    const feature = by?.id;
    const count = Math.floor(evalNumber(choice.count, envFor(ctx)));
    if (count <= 0) return null;
    let key = `${ctx.key}/${choice.id}`;
    // imported features can use one name for different questions: each keeps its own answer
    if (feature && slots.some((s) => s.key === key && asks(s.choice) !== asks(choice)))
      key = `${ctx.key}/${feature}/${choice.id}`;
    // a pick that is no longer in the library is asked for again
    const chosen = choice.given ?? (c.build.choices[key] ?? []).filter((id) => exists(choice, id));
    const limit = choice.kind === 'asi' ? 2 : count;
    const used = chosen.slice(0, limit);
    const complete = choice.kind === 'asi' ? used[0]?.startsWith('feat:') || used.length === 2 : used.length >= count;
    const slot: Slot = {
      key,
      choice,
      count,
      chosen: used,
      source: ctx.source,
      group: ctx.group,
      classId: ctx.classId,
      classLevel: ctx.classLevel,
      charLevel: at,
      complete,
    };
    const rest = by && restOf(by, choice);
    if (rest) Object.assign(slot, { rest, feature });
    slots.push(slot);
    return slot;
  };

  const visit = (f: Feature | Option, ctx: Ctx, level: number, at: number, set = '') => {
    found.add(f.id);
    live.push({ feature: f, ctx, level, at: set ? `${set}/${f.id}` : f.id });
    for (const choice of f.choices ?? []) {
      const slot = addSlot(choice, ctx, at, f);
      if (!slot) continue;
      const sub = (id: string): Ctx => ({ ...ctx, key: `${slot.key}/${id}` });
      const feat = (id: string) => {
        const ft = content.feats[id];
        if (ft) visit(ft, { ...sub(id), source: `${ctx.source} feat` }, level, at);
      };
      if (choice.kind === 'option') {
        const list = choice.options ?? content.optionSets[String(choice.from)]?.options ?? [];
        for (const id of slot.chosen) {
          const o = optionAt(list, id, content);
          if (o) visit(o, sub(id), level, at, choice.options ? '' : String(choice.from));
        }
      } else if (choice.kind === 'feat') slot.chosen.forEach(feat);
      else if (choice.kind === 'asi' && slot.chosen[0]?.startsWith('feat:')) feat(slot.chosen[0].slice(5));
    }
  };

  const species = content.species[c.build.species ?? ''];
  const subspecies = content.subspecies[c.build.subspecies ?? ''];
  for (const s of [species, subspecies?.speciesId === species?.id ? subspecies : undefined]) {
    if (!s) continue;
    found.add(s.id);
    for (const f of s.features)
      if (f.level <= Math.max(1, charLevel) && !(s === species && subspecies?.replaces?.includes(f.id)))
        visit(f, { key: s.id, source: s.name, group: 'species', charLevel: f.level }, f.level, f.level);
  }
  const bg = content.backgrounds[c.build.background ?? ''];
  if (bg) {
    found.add(bg.id);
    for (const f of bg.features) visit(f, { key: bg.id, source: bg.name, group: 'background', charLevel: 1 }, 1, 1);
    const feat = bg.feat && content.feats[bg.feat];
    // choices the background has already made aren't offered again
    const fixed = bg.featChoices;
    const made =
      feat && fixed
        ? { ...feat, choices: feat.choices?.map((x) => (fixed[x.id] ? { ...x, given: fixed[x.id] } : x)) }
        : feat;
    if (made) visit(made, { key: `${bg.id}/${made.id}`, source: bg.name, group: 'background', charLevel: 1 }, 1, 1);
  }

  const seen: Record<string, number> = {};
  /** the character level at which each class level was gained */
  const gained: Record<string, number[]> = {};
  c.build.levels.forEach((l, i) => {
    seen[l.class] = (seen[l.class] ?? 0) + 1;
    (gained[l.class] ??= [0])[seen[l.class]] = i + 1;
  });
  Object.entries(byClass).forEach(([id, level], index) => {
    const cls = content.classes[id];
    if (!cls) return;
    found.add(id);
    const base = { group: 'class' as const, classId: id, classLevel: level, charLevel };
    const ctx: Ctx = { ...base, key: id, source: cls.name };
    const from = slots.length;
    let chosenSub = '';
    const skillCount = index === 0 ? cls.skills.count : (cls.multiclass?.skills ?? 0);
    if (skillCount)
      addSlot(
        { id: 'skills', label: 'Skill proficiencies', kind: 'skill', count: String(skillCount), from: cls.skills.from },
        ctx,
        gained[id][1],
      );
    for (const f of cls.features)
      if (f.level <= level) visit(f, { ...ctx, source: `${cls.name} ${f.level}` }, f.level, gained[id][f.level]);
    if (level >= cls.subclassLevel) {
      const slot = addSlot(
        { id: 'subclass', label: cls.subclassLabel ?? 'Subclass', kind: 'subclass', count: '1' },
        { ...ctx, source: `${cls.name} ${cls.subclassLevel}` },
        gained[id][cls.subclassLevel],
      );
      const sub = content.subclasses[slot?.chosen[0] ?? ''];
      if (sub?.classId === id) {
        found.add(sub.id);
        chosenSub = sub.id;
        for (const f of sub.features)
          if (f.level <= level)
            visit(f, { ...base, key: sub.id, source: `${sub.name} ${f.level}` }, f.level, gained[id][f.level]);
      }
    }
    // asked in the order they come up: skills, then level by level, with the subclass first at its level and what it asks next
    const turn = (s: Slot) =>
      s.key === `${id}/skills`
        ? 0
        : s.charLevel * 4 + (s.key === `${id}/subclass` ? 0 : chosenSub && s.key.startsWith(`${chosenSub}/`) ? 1 : 2);
    slots.push(...slots.splice(from).sort((a, b) => turn(a) - turn(b)));
  });
  return { live, slots, has: found };
}

// ---------------------------------------------------------------- the sheet

const sumParts = (parts: Part[]) => parts.reduce((n, p) => n + (typeof p.value === 'number' ? p.value : 0), 0);
export const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** "1d8", 3 → "1d8 + 3" */
const dicePlus = (dice: string, bonus: number) =>
  bonus === 0 ? dice : `${dice} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}`;

const knowsWeapon = (w: NonNullable<Item['weapon']>, id: string | undefined, known: Set<string>) =>
  known.has(w.martial ? 'martial' : 'simple') ||
  (!!id && known.has(id)) ||
  (!!w.martial &&
    ['finesse', 'light'].some(
      (p) => known.has(`martial-${p}`) && w.properties.some((x) => x.toLowerCase().startsWith(p)),
    ));
/** The training an item needs that the character lacks: "heavy armor". Nothing when it can be used. */
export function lacks(entry: InventoryEntry, item: Item | undefined, s: Sheet): string | undefined {
  const armor = s.proficiencies.armor;
  if (item?.armor)
    return armor.includes(item.armor.kind) || armor.includes('all') ? undefined : `${item.armor.kind} armor`;
  if (item?.kind === 'shield') return armor.includes('shield') ? undefined : 'shields';
  if (item?.weapon)
    return knowsWeapon(
      item.weapon,
      entry.base ?? (item.base?.length === 1 ? item.base[0] : item.id),
      new Set(s.proficiencies.weapon),
    )
      ? undefined
      : item.weapon.martial
        ? 'martial weapons'
        : 'this weapon';
  return undefined;
}
const magicBonus = (entry: InventoryEntry, item?: Item) => entry.bonus ?? item?.bonus ?? 0;
/** What each condition does to your own rolls. */
const CONDITION_EFFECTS: Record<string, Effect[]> = {
  Blinded: [{ type: 'advantage', on: 'attack', dis: true }],
  Frightened: ['check', 'attack'].map((on) => ({
    type: 'advantage',
    on,
    dis: true,
    note: 'while you can see what frightens you',
  })),
  Invisible: [{ type: 'advantage', on: 'attack' }],
  Poisoned: ['check', 'attack'].map((on) => ({ type: 'advantage', on, dis: true })),
  Prone: [{ type: 'advantage', on: 'attack', dis: true }],
  Restrained: ['attack', 'save.dex'].map((on) => ({ type: 'advantage', on, dis: true })),
};
const NO_MOVE = ['Grappled', 'Paralyzed', 'Petrified', 'Restrained', 'Stunned', 'Unconscious'];
const AMMO: [RegExp, RegExp][] = [
  [/crossbow/, /\bbolt/i],
  [/bow/, /\barrow/i],
  [/sling/, /sling|bullet/i],
  [/blowgun/, /needle/i],
  [/musket|pistol/, /firearm|bullet/i],
];

export function compute(c: Character, content: Content): Sheet {
  const level = c.build.levels.length;
  const prof = profBonus(level);
  const byClass = classLevels(c);
  const warnings: string[] = [];

  // equipment in use
  const spots = spotsOf(c, content);
  const worn = c.inventory
    .filter((e) => e.equipped)
    .map((e) => ({ entry: e, item: resolveItem(e, content), at: spots.get(e.id)! }));
  const held = (w: { at: Spot }) => HAND_SPOTS.includes(w.at);
  const armorWorn = worn.find((w) => w.item?.armor && w.at === 'armor');
  const shieldWorn = worn.find((w) => w.item?.kind === 'shield' && held(w));

  const fns: Env['fns'] = {
    level: (id) => byClass[String(id)] ?? 0,
    active: (id) => c.play.buffs.includes(String(id)),
    has: () => false,
  };
  const envWith = (scores: Record<Ability, number>): Env => ({
    vars: {
      ...Object.fromEntries(ABILITIES.map((a) => [a, mod(scores[a])])),
      ...Object.fromEntries(ABILITIES.map((a) => [`${a}Score`, scores[a]])),
      prof,
      level,
      classLevel: level,
      armor: armorWorn?.item?.armor?.kind ?? 'none',
      shield: !!shieldWorn,
      // melee weapons in hand, and magic items attuned to
      weapons: worn.filter((w) => held(w) && w.item?.weapon && !w.item.weapon.ranged).length,
      attuned: c.inventory.filter((e) => e.attuned).length,
      // armor that is a weapon too, and was enhanced as one
      armorWeapon: (armorWorn?.entry.marks ?? [])
        .filter((m) => m.part === 'weapon')
        .reduce((n, m) => {
          const plus = makingAt(content, m.from)?.making.bonus;
          return n + (plus ? evalNumber(plus, { vars: { classLevel: m.lv } }) : 0);
        }, 0),
      speed: 30,
      spellAttack: prof + Math.max(...(['int', 'wis', 'cha'] as const).map((a) => mod(scores[a]))),
      class: '',
    },
    fns,
  });

  const base = Object.fromEntries(ABILITIES.map((a) => [a, c.build.abilities.base[a] ?? 10])) as Record<
    Ability,
    number
  >;
  // prerequisites and conditions may refer to anything the character has: look twice
  const first = collect(c, content, envWith(base), new Set());
  const got = collect(c, content, envWith(base), first.has);
  const casts = Object.entries(byClass).some(
    ([id, lv]) =>
      content.classes[id]?.spellcasting ||
      (lv >= (content.classes[id]?.subclassLevel ?? 99) &&
        content.subclasses[c.build.choices[`${id}/subclass`]?.[0] ?? '']?.spellcasting),
  );
  fns.has = (id) => got.has.has(String(id)) || (id === 'spellcaster' && casts);

  // ---- ability scores
  const species = content.species[c.build.species ?? ''];
  const subspecies = content.subspecies[c.build.subspecies ?? ''];
  const scoreParts = Object.fromEntries(
    ABILITIES.map((a) => [a, [{ label: 'Base', value: base[a] }] as Part[]]),
  ) as Record<Ability, Part[]>;
  const addScores = (from: { name: string; abilities?: Partial<Record<Ability, number>> } | undefined) => {
    for (const [a, v] of Object.entries(from?.abilities ?? {}))
      scoreParts[a as Ability].push({ label: from!.name, value: v });
  };
  if (!subspecies?.replacesAbilities) addScores(species);
  addScores(subspecies);
  const raise = (a: Ability, by: number, label: string, max = 20) => {
    const now = sumParts(scoreParts[a]);
    const gain = Math.max(0, Math.min(by, max - now));
    if (gain) scoreParts[a].push({ label, value: gain });
  };
  for (const s of got.slots) {
    if (s.choice.kind === 'ability') for (const a of s.chosen) raise(a as Ability, s.choice.amount ?? 1, s.source);
    if (s.choice.kind === 'asi' && !s.chosen[0]?.startsWith('feat:'))
      for (const a of s.chosen) raise(a as Ability, 1, s.source);
  }
  for (const l of got.live)
    for (const e of l.feature.effects ?? [])
      if (e.type === 'ability') raise(e.ability, e.value, l.feature.name, e.max ?? 20);
  /** its magic does something: attuned to, if it needs that, and in hand, if it has to be held */
  const works = (w: { entry: InventoryEntry; item?: Item; at: Spot }) =>
    (!w.item?.attunement || !!w.entry.attuned) && (held(w) || !needsHand(w.item));
  for (const { entry, item, at } of worn)
    if (works({ entry, item, at }))
      for (const e of item?.effects ?? []) if (e.type === 'ability') raise(e.ability, e.value, item!.name, e.max ?? 20);

  // ---- everything that has an effect right now
  interface Src {
    e: Effect;
    label: string;
    env: Env;
    classId?: string;
  }
  const scoresNow = () =>
    Object.fromEntries(ABILITIES.map((a) => [a, c.overrides[`score.${a}`] ?? sumParts(scoreParts[a])])) as Record<
      Ability,
      number
    >;
  let env = envWith(scoresNow());
  const localEnv = (classLevel?: number): Env => ({ vars: { ...env.vars, classLevel: classLevel ?? level }, fns });

  const buffs: Sheet['buffs'] = [];
  for (const l of got.live)
    for (const b of l.feature.buffs ?? [])
      if (!buffs.some((x) => x.id === b.id)) buffs.push({ ...b, source: l.feature.name });
  const tuned = (w: { entry: InventoryEntry; item?: Item }) => !w.item?.attunement || !!w.entry.attuned;
  const buffFrom = new Map<string, string>();
  for (const w of worn)
    if (tuned(w))
      for (const b of w.item?.buffs ?? [])
        if (!buffs.some((x) => x.id === b.id)) {
          buffs.push({ ...b, source: w.item!.name, ...(b.uses ? { uses: `${w.entry.id}/${b.uses}` } : {}) });
          buffFrom.set(b.id, w.entry.id);
        }
  // a potion's effect can be running after the bottle is gone
  for (const id of c.play.buffs)
    if (!buffs.some((x) => x.id === id) && !content.buffs[id])
      for (const i of Object.values(content.items)) {
        const b = i.buffs?.find((x) => x.id === id);
        if (b) {
          buffs.push({ ...b, uses: undefined, source: i.name });
          break;
        }
      }
  /** "damage with this weapon" means the one it is written on */
  const mine = (e: Effect, entry?: string): Effect =>
    entry && e.type === 'bonus' && e.target.endsWith('.this')
      ? { ...e, target: e.target.replace('this', `entry:${entry}`) }
      : e;
  const buffLevel = (id: string) => got.live.find((l) => l.feature.buffs?.some((b) => b.id === id))?.ctx.classLevel;

  const gather = (): Src[] => {
    const out: Src[] = [];
    for (const l of got.live)
      for (const e of l.feature.effects ?? [])
        out.push({ e, label: l.feature.name, env: localEnv(l.ctx.classLevel), classId: l.ctx.classId });
    for (const { entry, item, at } of worn) {
      if (!tuned({ entry, item })) continue;
      const on = works({ entry, item, at });
      // a sheathed weapon still does what it does once it is drawn
      for (const e of item?.effects ?? [])
        if (on || (e.type === 'bonus' && e.target.endsWith('.this')))
          out.push({ e: mine(e, entry.id), label: item!.name, env: localEnv() });
      if (entry.bonus && !item?.weapon && !item?.armor && item?.kind !== 'shield')
        out.push({
          e: { type: 'bonus', target: 'ac', value: String(entry.bonus) },
          label: entry.name ?? item?.name ?? 'Item',
          env: localEnv(),
        });
    }
    for (const id of c.play.buffs) {
      const b: Buff | undefined = buffs.find((x) => x.id === id) ?? content.buffs[id];
      for (const e of b?.effects ?? [])
        out.push({ e: mine(e, buffFrom.get(id)), label: b!.name, env: localEnv(buffLevel(id)) });
    }
    for (const x of c.play.conditions)
      for (const e of CONDITION_EFFECTS[x] ?? []) out.push({ e, label: x, env: localEnv() });
    const ex = c.play.exhaustion;
    if (ex > 0) {
      const add = (e: Effect) => out.push({ e, label: `Exhaustion ${ex}`, env: localEnv() });
      if (c.edition === '2024')
        for (const target of ['attack', 'save', 'check', 'initiative', 'spell-attack'])
          add({ type: 'bonus', target, value: String(-2 * ex) });
      else {
        add({ type: 'advantage', on: 'check', dis: true });
        if (ex >= 3) {
          add({ type: 'advantage', on: 'attack', dis: true });
          add({ type: 'advantage', on: 'save', dis: true });
        }
      }
    }
    return out;
  };
  // items and buffs can set scores (Gauntlets of Ogre Power), so scores settle before the rest
  for (const { e, label, env: v } of gather()) {
    if (e.type === 'set' && e.target.startsWith('score.') && evalBool(e.when, v)) {
      const a = e.target.slice(6) as Ability;
      const want = evalNumber(e.value, v);
      const now = sumParts(scoreParts[a]);
      if (want > now) scoreParts[a].push({ label, value: want - now });
    }
  }
  env = envWith(scoresNow());
  env.vars.speed = subspecies?.speed ?? species?.speed ?? 30;
  const sources = gather();
  const active = sources.filter((s) => !('when' in s.e) || evalBool(s.e.when, s.env));

  const finish = (key: string, parts: Part[], transform?: (n: number) => number): Stat => {
    const dice = parts.filter((p) => typeof p.value === 'string').map((p) => String(p.value));
    let value = sumParts(parts);
    if (transform) value = transform(value);
    const stat: Stat = { value, parts, ...(dice.length ? { dice } : {}) };
    if (c.overrides[key] !== undefined) {
      stat.calculated = value;
      stat.value = c.overrides[key];
    }
    return stat;
  };
  const bonuses = (...targets: string[]): Part[] => {
    const out: Part[] = [];
    for (const { e, label, env: v } of active) {
      if (e.type !== 'bonus' || !targets.includes(e.target)) continue;
      const value = evaluate(e.value, v);
      if (typeof value === 'string') out.push({ label, value });
      else if (Number(value)) out.push({ label, value: Math.floor(Number(value)) });
    }
    return out;
  };

  const scores = Object.fromEntries(ABILITIES.map((a) => [a, finish(`score.${a}`, scoreParts[a])])) as Record<
    Ability,
    Stat
  >;
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, mod(scores[a].value)])) as Record<Ability, number>;

  // ---- proficiencies
  const profs = {
    armor: new Set<string>(),
    weapon: new Set<string>(),
    tool: new Set<string>(),
    language: new Set<string>(),
  };
  const saveProf = new Set<string>();
  const skillProf: Record<string, 0 | 0.5 | 1 | 2> = {};
  const skillUp = (id: string, v: 0.5 | 1 | 2) => {
    if ((skillProf[id] ?? 0) < v) skillProf[id] = v;
  };
  Object.entries(byClass).forEach(([id], i) => {
    const cls = content.classes[id];
    if (!cls) return;
    const from = i === 0 ? cls : (cls.multiclass ?? {});
    from.armor?.forEach((x) => profs.armor.add(x));
    from.weapons?.forEach((x) => profs.weapon.add(x));
    from.tools?.forEach((x) => profs.tool.add(toolName(x)));
    if (i === 0) cls.saves.forEach((s) => saveProf.add(s));
  });
  (subspecies?.languages ?? species?.languages ?? []).forEach((l) => profs.language.add(l));
  const bg = content.backgrounds[c.build.background ?? ''];
  bg?.skills.forEach((s) => skillUp(s, 1));
  bg?.tools?.forEach((s) => profs.tool.add(toolName(s)));
  bg?.languages?.forEach((s) => profs.language.add(s));
  for (const { e } of active) {
    if (e.type !== 'proficiency') continue;
    if (e.kind === 'save') saveProf.add(e.value);
    else if (e.kind === 'skill') {
      const v = e.level === 'half' ? 0.5 : e.level === 'expertise' ? 2 : 1;
      if (e.value === '*') Object.keys(SKILLS).forEach((s) => skillUp(s, v));
      else skillUp(e.value, v);
    } else profs[e.kind].add(e.kind === 'tool' ? toolName(e.value) : e.value);
  }
  for (const s of got.slots) {
    if (s.choice.kind === 'skill') s.chosen.forEach((x) => skillUp(x, s.choice.grant === 'expertise' ? 2 : 1));
    if (s.choice.kind === 'tool') s.chosen.forEach((x) => profs.tool.add(x));
    if (s.choice.kind === 'language') s.chosen.forEach((x) => profs.language.add(x));
  }
  for (const s of got.slots)
    if (s.choice.kind === 'expertise')
      s.chosen.forEach((x) => (SKILLS[x] ? skillUp(x, 2) : profs.tool.add(`${x} (expertise)`)));

  // ---- armor and shields you can't use properly get in the way of everything
  const unready: string[] = [];
  if (armorWorn && !profs.armor.has(armorWorn.item!.armor!.kind) && !profs.armor.has('all'))
    unready.push(`${armorWorn.item!.armor!.kind} armor`);
  if (shieldWorn && !profs.armor.has('shield')) unready.push('shields');
  if (unready.length) {
    warnings.push(
      `Not proficient with ${unready.join(' or ')}: disadvantage on Strength and Dexterity rolls, and no spellcasting.`,
    );
    for (const on of ['check.str', 'check.dex', 'save.str', 'save.dex', 'attack.str', 'attack.dex', 'initiative'])
      active.push({
        e: { type: 'advantage', on, dis: true },
        label: `Not proficient with ${unready.join(' or ')}`,
        env: localEnv(),
      });
  }
  const adv = active.flatMap(({ e, label }) =>
    e.type === 'advantage'
      ? [{ on: e.on, dis: !!e.dis, note: e.note ? `${label}: ${e.note}` : label, limited: !!e.note }]
      : [],
  );
  const advOn = (...on: string[]) => {
    const hits = adv.filter((a) => on.includes(a.on));
    const up = hits.filter((a) => !a.dis).map((a) => a.note);
    const down = hits.filter((a) => a.dis).map((a) => a.note);
    return { ...(up.length ? { adv: up } : {}), ...(down.length ? { dis: down } : {}) };
  };
  const profPart = (p: number): Part[] =>
    p
      ? [{ label: p === 2 ? 'Expertise' : p === 0.5 ? 'Half proficiency' : 'Proficiency', value: Math.floor(prof * p) }]
      : [];

  const saves = Object.fromEntries(
    ABILITIES.map((a) => {
      const p = saveProf.has(a) ? 1 : 0;
      return [
        a,
        {
          ...finish(`save.${a}`, [
            { label: ABILITY_NAMES[a], value: mods[a] },
            ...profPart(p),
            ...bonuses('save', `save.${a}`),
          ]),
          ability: a,
          prof: p,
          ...advOn('save', `save.${a}`),
        } as SkillStat,
      ];
    }),
  ) as Record<Ability, SkillStat>;

  // Medium Armor Master: medium armor no longer gets in the way of hiding
  const stealthDis =
    armorWorn?.item?.armor?.stealthDis && !(armorWorn.item.armor.kind === 'medium' && bonuses('medium-dex-max').length);
  const skills = Object.fromEntries(
    Object.entries(SKILLS).map(([id, s]) => {
      const p = skillProf[id] ?? 0;
      const flags = advOn('check', `check.${s.ability}`, `skill.${id}`);
      if (id === 'stealth' && stealthDis) flags.dis = [...(flags.dis ?? []), armorWorn!.item!.name];
      return [
        id,
        {
          ...finish(`skill.${id}`, [
            { label: ABILITY_NAMES[s.ability], value: mods[s.ability] },
            ...profPart(p),
            ...bonuses('check', `check.${s.ability}`, 'skill', `skill.${id}`),
          ]),
          ability: s.ability,
          prof: p,
          ...flags,
        } as SkillStat,
      ];
    }),
  );

  // ---- armour class
  const options: Part[][] = [
    [
      { label: 'Unarmored', value: 10 },
      { label: 'Dexterity', value: mods.dex },
    ],
  ];
  if (armorWorn) {
    const a = armorWorn.item!.armor!;
    const maxRaise = bonuses('medium-dex-max').length ? 1 : 0;
    const cap =
      a.kind === 'heavy' ? 0 : a.dexMax === undefined ? Infinity : a.dexMax + (a.kind === 'medium' ? maxRaise : 0);
    options.length = 0;
    options.push([
      { label: armorWorn.item!.name, value: a.base },
      ...(cap ? [{ label: 'Dexterity', value: Math.min(mods.dex, cap) }] : []),
      ...(magicBonus(armorWorn.entry, armorWorn.item)
        ? [{ label: 'Magic armor', value: magicBonus(armorWorn.entry, armorWorn.item) }]
        : []),
    ]);
    if (a.strength && scores.str.value < a.strength && !bonuses('ignore-strength').length)
      warnings.push(`${armorWorn.item!.name} needs Strength ${a.strength}: speed is reduced by 10 feet.`);
  }
  for (const { e, label, env: v } of active) {
    if (e.type !== 'ac' || (e.shield === false && shieldWorn)) continue;
    if (!e.when && armorWorn) continue;
    options.push([{ label, value: Math.floor(evalNumber(e.formula, v)) }]);
  }
  const best = options.reduce((a, b) => (sumParts(b) > sumParts(a) ? b : a));
  const ac = finish('ac', [
    ...best,
    ...(shieldWorn ? [{ label: shieldWorn.item!.name, value: 2 + magicBonus(shieldWorn.entry, shieldWorn.item) }] : []),
    ...bonuses('ac'),
  ]);

  // ---- hit points
  const hpParts: Part[] = [];
  Object.keys(byClass).forEach((id) => {
    const die = content.classes[id]?.hitDie ?? 8;
    hpParts.push({
      label: `${content.classes[id]?.name ?? id} levels`,
      value: c.build.levels.filter((l) => l.class === id).reduce((n, l) => n + hpForLevel(l.hp, die), 0),
    });
  });
  if (level) hpParts.push({ label: `Constitution × ${level}`, value: mods.con * level });
  hpParts.push(...bonuses('hp'));
  const hp = finish('hp', hpParts, (n) => {
    const total = Math.max(level, n);
    return c.edition === '2014' && c.play.exhaustion >= 4 ? Math.floor(total / 2) : total;
  });

  // ---- speed and initiative
  const speedParts: Part[] = [
    {
      label: subspecies?.speed ? subspecies.name : (species?.name ?? 'Base'),
      value: subspecies?.speed ?? species?.speed ?? 30,
    },
  ];
  for (const { e, label, env: v } of active) {
    if (e.type === 'set' && e.target === 'speed') {
      const want = evalNumber(e.value, v);
      if (want > sumParts(speedParts)) speedParts.push({ label, value: want - sumParts(speedParts) });
    }
  }
  speedParts.push(...bonuses('speed'));
  if (
    armorWorn?.item?.armor?.strength &&
    scores.str.value < armorWorn.item.armor.strength &&
    !got.has.has('dwarf') &&
    !bonuses('ignore-strength').length
  )
    speedParts.push({ label: 'Heavy armor', value: -10 });
  const ex = c.play.exhaustion;
  if (ex && c.edition === '2024') speedParts.push({ label: 'Exhaustion', value: -5 * ex });
  const speed = finish('speed', speedParts, (n) =>
    NO_MOVE.some((x) => c.play.conditions.includes(x))
      ? 0
      : c.edition === '2014' && ex >= 5
        ? 0
        : c.edition === '2014' && ex >= 2
          ? Math.floor(n / 2)
          : Math.max(0, n),
  );
  env.vars.speed = speed.value;
  const speeds: Record<string, number> = {};
  for (const { e, env: v } of active) {
    if (e.type === 'set' && e.target.startsWith('speed.')) {
      const kind = e.target.slice(6);
      speeds[kind] = Math.max(
        speeds[kind] ?? 0,
        evalNumber(e.value, { ...v, vars: { ...v.vars, speed: speed.value } }),
      );
    }
  }
  const initiative = finish('initiative', [{ label: 'Dexterity', value: mods.dex }, ...bonuses('initiative')]);
  const passive = finish('passive', [
    { label: 'Base', value: 10 },
    { label: 'Perception', value: skills.perception.value },
    ...(skills.perception.adv?.some((x) => !x.includes(': ')) && !skills.perception.dis
      ? [{ label: 'Advantage', value: 5 }]
      : []),
    ...bonuses('passive-perception'),
  ]);

  // ---- attacks
  const crit = Math.min(20, ...active.flatMap(({ e }) => (e.type === 'crit' ? [e.range] : [])));
  const unarmed = active
    .flatMap(({ e, env: v }) =>
      e.type === 'unarmed' ? [{ die: evalNumber(e.die, v), dex: !!e.dex, only: !!e.unarmedOnly }] : [],
    )
    .sort((a, b) => b.die - a.die);
  const monkDie = unarmed.find((u) => u.dex && !u.only);
  const dexFists = unarmed.some((u) => u.dex);
  const small = species?.size === 'Small';
  const masteries = new Set(got.slots.filter((s) => s.choice.kind === 'mastery').flatMap((s) => s.chosen));
  const makeAttack = (
    id: string,
    name: string,
    w: NonNullable<Item['weapon']>,
    itemId: string | undefined,
    magic: number,
    isUnarmed = false,
    entry?: InventoryEntry,
    at?: Spot,
    own?: Extract<Effect, { type: 'weapon' }>,
  ): Attack => {
    const props = w.properties.map((p) => p.toLowerCase());
    const has = (p: string) => props.some((x) => x.startsWith(p));
    const isMonk =
      !!monkDie &&
      (isUnarmed ||
        (!w.ranged &&
          !has('heavy') &&
          !has('two-handed') &&
          (!w.martial || (c.edition === '2024' ? has('light') : itemId === 'shortsword'))));
    const usual: Ability =
      has('finesse') || isMonk || (isUnarmed && dexFists)
        ? mods.dex > mods.str
          ? 'dex'
          : 'str'
        : w.ranged
          ? 'dex'
          : 'str';
    const ability = own?.ability?.length
      ? own.ability.reduce((a, b) => (mods[b] > mods[a] ? b : a))
      : w.ability && mods[w.ability] > mods[usual]
        ? w.ability
        : usual;
    const tags = [
      w.ranged ? 'ranged' : 'melee',
      ability,
      ...(own
        ? own.spell
          ? []
          : ['weapon']
        : isUnarmed
          ? ['unarmed']
          : [
              ...(w.ranged ? [] : [has('two-handed') || (at === 'both' && w.versatile) ? 'twohanded' : 'onehanded']),
              'weapon',
            ]),
      ...(itemId ? [itemId] : []),
      ...(entry ? [`entry:${entry.id}`] : []),
    ];
    // held in both hands it hits harder; with something in the other hand it can't be
    const both = at === 'both' && !!w.versatile;
    const full = (at === 'main' && !!inSpot('off')) || (at === 'off' && !!inSpot('main'));
    const p = isUnarmed || !!own || knowsWeapon(w, itemId, profs.weapon);
    const toHit = finish(`attack.${id}`, [
      { label: ABILITY_NAMES[ability], value: mods[ability] },
      ...(p ? profPart(1) : []),
      ...(magic ? [{ label: 'Magic weapon', value: magic }] : []),
      ...bonuses('attack', ...tags.map((t) => `attack.${t}`)),
    ]);
    const damageParts: Part[] = [
      { label: ABILITY_NAMES[ability], value: mods[ability] },
      ...(magic ? [{ label: 'Magic weapon', value: magic }] : []),
      ...bonuses('damage', ...tags.map((t) => `damage.${t}`)),
    ];
    const extra = damageParts
      .filter((x) => typeof x.value === 'string')
      .map((x) => (String(x.value).startsWith('-') ? ` − ${String(x.value).slice(1)}` : ` + ${x.value}`))
      .join('');
    const size = (d: string) => (/^(\d+)d(\d+)$/.exec(d) ? Number(RegExp.$1) * Number(RegExp.$2) : Number(d) || 0);
    const usualDice = both ? w.versatile! : w.dice;
    const dice = isMonk && monkDie!.die > size(usualDice) ? `1d${monkDie!.die}` : usualDice;
    const flat = sumParts(damageParts);
    const fmt = (d: string, n = flat) => (/d/.test(d) ? dicePlus(d, n) : String(Math.max(0, Number(d) + n))) + extra;
    const beside = at === 'off' && !!inSpot('main')?.item?.weapon;
    const flags = advOn('attack', ...tags.map((t) => `attack.${t}`));
    if (has('heavy') && (c.edition === '2014' ? small : scores[w.ranged ? 'dex' : 'str'].value < 13))
      (flags.dis ??= []).push(
        c.edition === '2014'
          ? 'Heavy weapon for a Small creature'
          : `Heavy weapon needs ${w.ranged ? 'Dexterity' : 'Strength'} 13`,
      );
    let ammo: Attack['ammo'];
    if (has('ammunition')) {
      const want = AMMO.find(([re]) => re.test(itemId ?? name.toLowerCase()))?.[1];
      const stock =
        want &&
        c.inventory
          .filter(
            (e) =>
              !(e.item && content.items[e.item]?.weapon) &&
              want.test(content.items[e.item ?? '']?.name ?? e.name ?? '') &&
              !/case|quiver/i.test(content.items[e.item ?? '']?.name ?? e.name ?? ''),
          )
          .sort((a, b) => b.qty - a.qty)[0];
      ammo = stock ? { entry: stock.id, name: stock.name ?? content.items[stock.item!].name, qty: stock.qty } : null;
    }
    return {
      ...flags,
      ...(ammo !== undefined ? { ammo } : {}),
      id,
      name,
      toHit,
      damage: fmt(dice),
      damageParts,
      damageType: w.type,
      versatile: w.versatile && !both && !full ? fmt(w.versatile) : undefined,
      ...(at ? { at } : {}),
      ...(beside ? { second: fmt(dice, twoWeapons ? flat : flat - Math.max(0, mods[ability])) } : {}),
      range: w.range,
      properties: w.properties,
      mastery: itemId && masteries.has(itemId) ? w.mastery : undefined,
      proficient: p,
      crit,
      ...(own?.text ? { text: own.text } : {}),
    };
  };
  const inSpot = (s: Spot) => worn.find((w) => w.at === s);
  const twoWeapons = [...got.has].some((x) => /two-weapon-fighting$/.test(x));
  const attacks: Attack[] = worn
    .filter((w) => w.item?.weapon)
    .map(({ entry, item, at }) =>
      makeAttack(
        entry.id,
        entry.name || item!.name,
        item!.weapon!,
        entry.base ?? (item!.base?.length === 1 ? item!.base[0] : item!.id),
        magicBonus(entry, item) * (item?.attunement && !entry.attuned ? 0 : 1),
        false,
        entry,
        at,
      ),
    );
  // weapons that are part of them, for as long as they have them
  for (const { e, env: v } of active)
    if (e.type === 'weapon' && !attacks.some((a) => a.id === e.id))
      attacks.push(
        makeAttack(
          e.id,
          e.name,
          {
            dice: `1d${evalNumber(e.die, v)}`,
            type: e.damage,
            properties: e.properties ?? [],
            ...(e.ranged ? { ranged: true } : {}),
            ...(e.range ? { range: e.range } : {}),
          },
          undefined,
          e.magic ? evalNumber(e.magic, v) : 0,
          false,
          undefined,
          undefined,
          e,
        ),
      );
  attacks.push(
    makeAttack(
      'unarmed',
      'Unarmed strike',
      { dice: unarmed[0]?.die ? `1d${unarmed[0].die}` : '1', type: 'bludgeoning', properties: [] },
      undefined,
      0,
      true,
    ),
  );
  for (const a of attacks)
    if (!a.proficient) warnings.push(`Not proficient with ${a.name}: no proficiency bonus on attacks.`);
  const main = inSpot('main')?.item;
  const off = inSpot('off')?.item;
  if (
    main?.weapon &&
    off?.weapon &&
    !(isLight(main) && isLight(off)) &&
    ![...got.has].some((x) => /dual-wielder$/.test(x))
  )
    warnings.push('To attack with your off hand as a bonus action, both weapons have to be light.');
  for (const w of worn) {
    const place = placeOf(w.item);
    if (w.at !== 'extra' || !place || place === 'hand') continue;
    warnings.push(
      place === 'armor'
        ? `${w.item!.name} doesn’t count: you can wear one suit of armor.`
        : `${w.item!.name}: that place (${BODY[place].name.toLowerCase()}) is taken, so usually only one of them works.`,
    );
  }
  const attuned = c.inventory.filter((e) => e.attuned);
  const attunement = 3 + sumParts(bonuses('attunement'));
  if (attuned.length > attunement)
    warnings.push(`Attuned to ${attuned.length} magic items: the limit is ${attunement}.`);
  for (const w of worn)
    if (w.item?.base?.length && !w.item.weapon && !w.item.armor && w.item.kind !== 'shield')
      warnings.push(
        `${w.item.name}: choose which ${/armor/i.test(w.item.category ?? '') ? 'armor' : 'weapon'} it is on the Inventory page.`,
      );
  for (const e of attuned) {
    const i = content.items[e.item ?? ''];
    if (i?.attuneIf && !evalBool(i.attuneIf, localEnv()))
      warnings.push(`${i.name} can only be attuned by ${i.attuneText}.`);
  }
  const attacksPerAction = Math.max(
    1,
    ...active.flatMap(({ e, env: v }) => (e.type === 'attacks' ? [evalNumber(e.count, v)] : [])),
  );

  // ---- spellcasting
  const casters: Caster[] = [];
  const progressions: { p: Spellcasting['progression']; level: number }[] = [];
  let pact: Sheet['pact'] = null;
  let pactLevel = 0;
  const fixed: { spell: string; source: string; classId: string }[] = [];
  for (const [id, lv] of Object.entries(byClass)) {
    const cls = content.classes[id];
    const sub = content.subclasses[c.build.choices[`${id}/subclass`]?.[0] ?? ''];
    const sc = cls?.spellcasting ?? (cls && lv >= cls.subclassLevel ? sub?.spellcasting : undefined);
    if (!sc) continue;
    const own = ownCasterLevel(sc.progression, lv);
    const v = localEnv(lv);
    const isPact = sc.progression === 'pact' || sc.progression === 'third-pact';
    // slots from two kinds of pact magic add up as if the levels were one class's
    if (isPact) {
      pactLevel += sc.progression === 'pact' ? lv : Math.ceil(lv / 3);
      pact = pactSlots(pactLevel);
    } else progressions.push({ p: sc.progression, level: lv });
    const always = (sc.always ?? []).filter((x) => content.spells[x]);
    const cantrips = Math.max(0, Math.floor(evalNumber(sc.cantrips, v)) - always.length);
    if (!isPact && !own && !cantrips) continue;
    for (const spell of always)
      fixed.push({ spell, source: sc === sub?.spellcasting ? sub.name : cls!.name, classId: id });
    const ability = sc.or && evalBool(sc.or.when, v) ? sc.or.ability : sc.ability;
    const parts = (b: Part[]): Part[] => [
      { label: ABILITY_NAMES[ability], value: mods[ability] },
      { label: 'Proficiency', value: prof },
      ...b,
    ];
    casters.push({
      id,
      classId: id,
      name: cls!.name,
      ability,
      mode: sc.mode,
      list: sc.list,
      classLevel: lv,
      pact: isPact,
      dc: finish(`dc.${id}`, [{ label: 'Base', value: 8 }, ...parts(bonuses('spell-dc'))]),
      attack: finish(`spell-attack.${id}`, parts(bonuses('spell-attack', 'attack.spell'))),
      cantrips,
      count: Math.max(own || isPact ? 1 : 0, Math.floor(evalNumber(sc.count, v))),
      maxSpellLevel: isPact ? pactSlots(sc.progression === 'pact' ? lv : Math.ceil(lv / 3)).level : SLOTS[own].length,
      extra: {},
      lists: [],
      missing: [],
      ...(sc.limit?.schools.length
        ? { limit: { schools: sc.limit.schools, free: Math.floor(evalNumber(sc.limit.free, v)) } }
        : {}),
    });
  }
  // spells that patrons, dragonmarks and the like add to the list to pick from
  for (const { e, label: from, classId } of active)
    if (e.type === 'spell-list')
      for (const k of casters) {
        // “added by The Fathomless” says more than the name of the feature that holds the list
        const sub = content.subclasses[c.build.choices[`${classId}/subclass`]?.[0] ?? ''];
        const label = sub?.features.some((f) => f.name === from) ? sub.name : from;
        if (classId && k.classId !== classId && casters.some((x) => x.classId === classId)) continue;
        for (const s of e.spells ?? [])
          if (!content.spells[s]) {
            if (!k.missing.some((m) => m.id === s)) k.missing.push({ id: s, source: label });
          } else if (!content.spells[s].classes.includes(k.list)) k.extra[s] ??= label;
        for (const l of e.lists ?? [])
          if (l !== k.list && !k.lists.some((x) => x.id === l)) k.lists.push({ id: l, source: label });
      }
  const casterLevel =
    progressions.length === 1
      ? ownCasterLevel(progressions[0].p, progressions[0].level)
      : progressions.reduce((n, x) => n + sharedCasterLevel(x.p, x.level), 0);
  const slots = pad9(SLOTS[Math.min(20, casterLevel)]);

  const mental = (['int', 'wis', 'cha'] as Ability[]).reduce((a, b) => (mods[b] > mods[a] ? b : a));
  const granted: Sheet['granted'] = [];
  const grant = (spell: string, source: string, classId?: string, ability?: Ability, note?: string) => {
    if (!granted.some((g) => g.spell === spell))
      granted.push({
        spell,
        source,
        ability: ability ?? casters.find((x) => x.classId === classId)?.ability ?? mental,
        ...(classId ? { classId } : {}),
        note,
      });
  };
  for (const x of fixed) grant(x.spell, x.source, x.classId);
  for (const { e, label, classId } of active) if (e.type === 'spell') grant(e.spell, label, classId, e.ability, e.note);
  for (const s of got.slots)
    if (s.choice.kind === 'spell' && s.choice.book !== 'marked') s.chosen.forEach((x) => grant(x, s.source, s.classId));

  // ---- resources
  const resources: Sheet['resources'] = [];
  const more: Sheet['resources'] = [];
  for (const l of got.live) {
    for (const r of l.feature.resources ?? []) {
      const v = localEnv(l.ctx.classLevel);
      const max = Math.floor(evalNumber(r.max, v));
      if (max <= 0) continue;
      const res = {
        ...r,
        max,
        die: r.die ? evalNumber(r.die, v) : undefined,
        shortRegain: r.shortRegain ? evalNumber(r.shortRegain, v) : undefined,
        source: l.feature.name,
      };
      const i = resources.findIndex((x) => x.id === r.id);
      if (r.adds) more.push(res);
      else if (i < 0) resources.push(res);
      else if (max >= resources[i].max) resources[i] = res;
    }
  }
  // "you gain one more superiority die", or the first one
  for (const r of more) {
    const have = resources.find((x) => x.id === r.id);
    if (have) have.max += r.max;
    else resources.push(r);
  }

  const inUse: Sheet['items'] = [];
  for (const e of c.inventory) {
    const item = resolveItem(e, content);
    if (!item || (!item.actions?.length && !item.buffs?.length && !item.resources?.length)) continue;
    const single = !!item.actions?.length && item.actions.every((a) => a.consume);
    if (single ? e.qty < 1 : !e.equipped || !tuned({ entry: e, item })) continue;
    inUse.push({ entry: e.id, item, charges: !!item.resources?.length });
    if (!single)
      for (const r of item.resources ?? [])
        resources.push({
          ...r,
          id: `${e.id}/${r.id}`,
          name: r.name,
          max: Math.floor(evalNumber(r.max, localEnv())),
          die: undefined,
          shortRegain: undefined,
          source: item.name,
        });
  }
  // ---- what they can make, and what the things they made can do
  const makes: Sheet['makes'] = [];
  for (const l of got.live)
    for (const making of l.feature.makes ?? []) {
      const v = localEnv(l.ctx.classLevel);
      const num = (f?: string) => (f ? Math.floor(evalNumber(f, v)) : undefined);
      makes.push({
        from: `${l.at}/${making.id}`,
        making,
        source: l.ctx.source,
        classLevel: l.ctx.classLevel ?? level,
        count: num(making.count),
        ac: num(making.body?.ac),
        hp: num(making.body?.hp),
        dc: (casters.find((k) => k.classId === l.ctx.classId) ?? casters[0])?.dc.value,
      });
    }
  for (const m of c.made ?? []) {
    const x = makes.find((k) => k.from === m.from);
    if (x?.making.body)
      for (const r of x.making.resources ?? [])
        resources.push({
          ...r,
          id: `${m.id}/${r.id}`,
          max: Math.floor(evalNumber(r.max, localEnv(x.classLevel))),
          die: undefined,
          shortRegain: undefined,
          source: m.name,
        });
  }
  const values: Sheet['values'] = [];
  for (const l of got.live)
    for (const v of l.feature.values ?? []) {
      const value = evaluate(v.value, localEnv(l.ctx.classLevel));
      if (typeof value !== 'boolean' && !values.some((x) => x.name === v.name))
        values.push({ name: v.name, value, source: l.ctx.source });
    }

  const senses: Sheet['senses'] = [];
  for (const { e } of active) {
    if (e.type !== 'sense') continue;
    const s = senses.find((x) => x.name === e.name);
    if (s) s.range = Math.max(s.range, e.range);
    else senses.push({ name: e.name, range: e.range });
  }
  const defenses = active
    .flatMap(({ e, label }) => (e.type === 'defense' ? [{ kind: e.kind, value: e.value, source: label }] : []))
    .filter((d, i, all) => all.findIndex((x) => x.kind === d.kind && x.value === d.value) === i);

  Object.keys(byClass).forEach((id, _, all) => {
    const m = content.classes[id]?.multiclass;
    if (all.length > 1 && m?.prereq && !evalBool(m.prereq, env))
      warnings.push(`Multiclassing with ${content.classes[id].name} needs ${m.prereqText ?? m.prereq}.`);
  });
  // a skill gained twice is wasted: the rules let you take another instead
  const gained = new Map<string, string>((bg?.skills ?? []).map((x) => [x, bg!.name]));
  for (const s of got.slots) {
    if (s.choice.kind !== 'skill' || s.choice.grant === 'expertise') continue;
    for (const x of s.chosen) {
      const from = gained.get(x);
      if (from && SKILLS[x])
        warnings.push(`${SKILLS[x].name} comes from both ${from} and ${s.source}. Change one to gain another skill.`);
      else gained.set(x, s.source);
    }
  }

  /** formulas in braces inside text */
  const fill = (t: string, classLevel?: number) =>
    t.replace(/\{([^{}]+)\}/g, (whole, f) => {
      try {
        return String(evaluate(f, localEnv(classLevel)));
      } catch {
        return whole;
      }
    });
  const uniq = (s: Set<string>) => [...s];
  const weight =
    Math.round(c.inventory.reduce((n, e) => n + (resolveItem(e, content)?.weight ?? 0) * e.qty, 0) * 10) / 10;
  return {
    items: inUse,
    values,
    spots,
    makes,
    infusions: sumParts(bonuses('infusions')),
    armorWeapon: Number(env.vars.armorWeapon) || 0,
    attuned: attuned.length,
    attunement,
    weight,
    ...(unready.length
      ? { noCasting: `You can’t cast spells while using ${unready.join(' or ')} without proficiency.` }
      : {}),
    level,
    prof,
    scores,
    mods,
    saves,
    skills,
    ac,
    hp,
    initiative,
    speed,
    passive,
    speeds,
    attacksPerAction,
    attacks,
    casters,
    slots,
    pact,
    granted,
    resources,
    buffs,
    senses,
    defenses,
    classes: Object.entries(byClass).map(([id, lv]) => ({
      id,
      name: content.classes[id]?.name ?? id,
      level: lv,
      hitDie: content.classes[id]?.hitDie ?? 8,
      subclass: content.subclasses[c.build.choices[`${id}/subclass`]?.[0] ?? '']?.name,
    })),
    advantages: adv.map(({ on, dis, note }) => ({ on, dis, note })),
    proficiencies: {
      armor: uniq(profs.armor),
      weapon: uniq(profs.weapon),
      tool: uniq(profs.tool),
      language: uniq(profs.language),
    },
    features: got.live.map((l): ActiveFeature => ({
      feature: l.feature.text.includes('{')
        ? { ...l.feature, text: fill(l.feature.text, l.ctx.classLevel) }
        : l.feature,
      source: l.ctx.source,
      key: `${l.ctx.key}/${l.feature.id}`,
      level: l.level,
      group: l.ctx.group,
      note: 'note' in l.feature && l.feature.note ? fill(l.feature.note, l.ctx.classLevel) : undefined,
    })),
    allSlots: got.slots,
    slotsToFill: got.slots.filter((s) => !s.complete),
    warnings: [...new Set(warnings)],
  };
}

// ---------------------------------------------------------------- choices

export interface Pick {
  /** has to name one of these, and can be picked once for each */
  each?: { label: string; items: Pick[] };
  note?: string;
  id: string;
  name: string;
  text?: string;
  locked?: string;
  source?: string;
}

/** What can be picked for a choice, with a reason where something can't be. */
export function picksFor(slot: Slot, c: Character, content: Content, sheet: Sheet): Pick[] {
  const { choice } = slot;
  const env: Env = {
    vars: {
      ...Object.fromEntries(
        ABILITIES.flatMap((a) => [
          [a, sheet.mods[a]],
          [`${a}Score`, sheet.scores[a].value],
        ]),
      ),
      prof: sheet.prof,
      level: sheet.level,
      classLevel: slot.classLevel ?? sheet.level,
      armor: 'none',
      shield: false,
      speed: sheet.speed.value,
      class: slot.classId ?? '',
    },
    fns: {
      level: (id) => sheet.classes.find((x) => x.id === id)?.level ?? 0,
      active: () => false,
      has: (id) =>
        sheet.features.some((f) => f.feature.id === id) ||
        sheet.classes.some((x) => x.id === id || c.build.choices[`${x.id}/subclass`]?.[0] === id) ||
        c.build.species === id ||
        c.build.subspecies === id ||
        sheet.casters.some(() => id === 'spellcasting'),
    },
  };
  const mine = new Set(slot.chosen);
  const elsewhere = (kind: Choice['kind'][], id: string) =>
    sheet.allSlots.some(
      (s) => s.key !== slot.key && kind.includes(s.choice.kind) && s.chosen.some((x) => x === id || x === `feat:${id}`),
    );
  const locked = (o: Option): string | undefined => {
    try {
      return o.prereq && !evalBool(o.prereq, env) ? `Requires ${o.prereqText ?? o.prereq}` : undefined;
    } catch {
      return undefined; // an imported prerequisite we can't check shouldn't block anyone
    }
  };
  const byName = (a: Pick, b: Pick) => a.name.localeCompare(b.name);
  switch (choice.kind) {
    case 'skill':
    case 'expertise': {
      const from = Array.isArray(choice.from) ? choice.from : Object.keys(SKILLS);
      return from
        .filter((id) => SKILLS[id])
        .map((id) => {
          const p = sheet.skills[id].prof;
          const lockedBy = mine.has(id)
            ? undefined
            : choice.kind === 'expertise'
              ? p === 2
                ? 'Already has expertise'
                : p < 1
                  ? 'Needs proficiency first'
                  : undefined
              : p >= 1 && choice.grant !== 'expertise'
                ? 'Already proficient'
                : undefined;
          return {
            id,
            name: SKILLS[id].name,
            text: `${SKILL[id]} Uses ${ABILITY_NAMES[SKILLS[id].ability]}.`,
            locked: lockedBy,
          };
        });
    }
    case 'ability':
    case 'asi':
      return (Array.isArray(choice.from) ? choice.from : [...ABILITIES]).map((a) => ({
        id: a,
        name: ABILITY_NAMES[a as Ability],
      }));
    case 'subclass':
      return Object.values(content.subclasses)
        .filter((s) => s.classId === slot.classId)
        .map((s) => ({ id: s.id, name: s.name, text: s.text, source: s.source }))
        .sort(byName);
    case 'feat':
      return featPicks(
        content,
        typeof choice.from === 'string' ? choice.from : undefined,
        sheet.level,
        (f) =>
          locked(f) ??
          (!f.repeatable && !mine.has(f.id) && elsewhere(['feat', 'asi'], f.id) ? 'Already taken' : undefined),
      );
    case 'option': {
      const list = choice.options ?? content.optionSets[String(choice.from)]?.options ?? [];
      const set = typeof choice.from === 'string' ? choice.from : null;
      const taken = (id: string) =>
        set &&
        !mine.has(id) &&
        sheet.allSlots.some((s) => s.key !== slot.key && s.choice.from === set && s.chosen.includes(id))
          ? 'Already taken'
          : undefined;
      return list.flatMap((o): Pick[] => {
        const one: Pick = { id: o.id, name: o.name, text: o.text, locked: locked(o) ?? taken(o.id) };
        if (!o.each) return [one];
        // taken once for every item: those chosen are picks of their own
        const lv = slot.classLevel ?? sheet.level;
        const listed = o.each.groups.flatMap((g) => g.items.map((i) => ({ i, level: g.level })));
        const more = o.each.rarity
          ? Object.values(content.items).filter(
              (i) =>
                i.kind === 'magic' &&
                i.rarity?.toLowerCase() === o.each!.rarity &&
                !/potion|scroll/i.test(`${i.category} ${i.name}`) &&
                !listed.some((x) => x.i === i.id),
            )
          : [];
        const items: Pick[] = [...listed, ...more.map((i) => ({ i: i.id, level: 0 }))].map(({ i, level }) => {
          const id = `${o.id}:${i}`;
          const item = content.items[i];
          return {
            id,
            name: eachName(i, content),
            text: item?.text ?? 'Not in the library, so look up what it does.',
            ...(item?.attunement ? { note: 'Attunement' } : {}),
            locked: level > lv ? `Requires level ${level}` : taken(id),
          };
        });
        const chosen = slot.chosen
          .filter((id) => id.startsWith(`${o.id}:`))
          .map((id): Pick => ({
            id,
            name: `${o.name}: ${eachName(id.slice(o.id.length + 1), content)}`,
            text: optionAt(list, id, content)?.text,
          }));
        return [...chosen, { ...one, locked: locked(o), each: { label: o.each.label, items } }];
      });
    }
    case 'mastery':
      return Object.values(content.items)
        .filter((i) => i.weapon?.mastery && i.kind === 'weapon')
        .map((i) => ({
          id: i.id,
          name: i.name,
          text: `**${i.weapon!.mastery}** · ${i.weapon!.dice} ${i.weapon!.type}. ${weaponTerm(i.weapon!.mastery!, content.edition) ?? ''}`,
          locked: sheet.proficiencies.weapon.some(
            (p) =>
              p === i.id ||
              p === (i.weapon!.martial ? 'martial' : 'simple') ||
              (i.weapon!.martial &&
                ((p === 'martial-finesse' && i.weapon!.properties.includes('Finesse')) ||
                  (p === 'martial-light' && i.weapon!.properties.includes('Light')))),
          )
            ? undefined
            : 'Needs proficiency',
        }))
        .sort(byName);
    case 'language':
      return (Array.isArray(choice.from) ? choice.from : LANGUAGES).map((l) => ({
        id: l,
        name: l,
        locked: !mine.has(l) && sheet.proficiencies.language.includes(l) ? 'Already known' : undefined,
      }));
    case 'tool':
      return (Array.isArray(choice.from) ? choice.from : TOOLS).map((l) => ({
        id: l,
        name: l,
        locked: !mine.has(l) && sheet.proficiencies.tool.includes(l) ? 'Already proficient' : undefined,
      }));
    case 'spell': {
      const lists = Array.isArray(choice.from) ? choice.from : choice.from ? [choice.from] : null;
      const max = choice.maxSpellLevel ? evalNumber(choice.maxSpellLevel, env) : 9;
      // "from the warlock spell list" includes what the patron added to it
      const own = sheet.casters.filter((k) => lists?.includes(k.list));
      const book = choice.book && new Set(c.spells[slot.classId ?? '']?.known);
      // learned with a class already: picking it again would be a waste
      const learned = new Set(choice.book ? [] : Object.values(c.spells).flatMap((s) => [...s.known, ...s.prepared]));
      const is = {
        ritual: (s: Spell) => !!s.ritual,
        attack: (s: Spell) => !!s.attack,
        action: (s: Spell) => /^(?:1 )?(?:magic )?action/i.test(s.time),
      };
      return Object.values(content.spells)
        .filter(
          (s) =>
            (!lists || lists.some((l) => s.classes.includes(l)) || own.some((k) => learnable(s, k))) &&
            (!choice.schools?.length || choice.schools.some((x) => x.toLowerCase() === s.school.toLowerCase())) &&
            (!book || book.has(s.id)) &&
            (choice.only ?? []).every((x) => is[x](s)) &&
            (choice.spellLevel === undefined
              ? (s.level > 0 || !!choice.orCantrip) && s.level <= max
              : s.level === choice.spellLevel),
        )
        .map((s) => ({
          id: s.id,
          name: s.name,
          text: `${s.level ? `Level ${s.level}` : 'Cantrip'} ${s.school.toLowerCase()}. ${s.text}`,
          locked:
            !mine.has(s.id) && !choice.book && (learned.has(s.id) || sheet.granted.some((g) => g.spell === s.id))
              ? 'Already known'
              : undefined,
        }))
        .sort(byName);
    }
  }
}

export function featPicks(
  content: Content,
  category: string | undefined,
  level: number,
  locked: (f: Content['feats'][string]) => string | undefined,
): Pick[] {
  return Object.values(content.feats)
    .filter((f) =>
      category
        ? f.category === category || (category === 'epic-boon' && f.category === 'general')
        : !f.category || f.category === 'general' || f.category === 'origin',
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      text: f.text,
      source: f.source,
      locked: f.level && level < f.level ? `Requires level ${f.level}` : locked(f),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const LANGUAGES = [
  'Common',
  'Common Sign Language',
  'Dwarvish',
  'Elvish',
  'Giant',
  'Gnomish',
  'Goblin',
  'Halfling',
  'Orc',
  'Abyssal',
  'Celestial',
  'Deep Speech',
  'Draconic',
  'Infernal',
  'Primordial',
  'Sylvan',
  'Undercommon',
  "Thieves' Cant",
  'Druidic',
];
export const INSTRUMENTS = [
  'Bagpipes',
  'Drum',
  'Dulcimer',
  'Flute',
  'Horn',
  'Lute',
  'Lyre',
  'Pan flute',
  'Shawm',
  'Viol',
];
export const ARTISAN_TOOLS = [
  "Alchemist's supplies",
  "Brewer's supplies",
  "Calligrapher's supplies",
  "Carpenter's tools",
  "Cartographer's tools",
  "Cobbler's tools",
  "Cook's utensils",
  "Glassblower's tools",
  "Jeweler's tools",
  "Leatherworker's tools",
  "Mason's tools",
  "Painter's supplies",
  "Potter's tools",
  "Smith's tools",
  "Tinker's tools",
  "Weaver's tools",
  "Woodcarver's tools",
];
const GAMING_SETS = ['Dice set', 'Playing card set', 'Dragonchess set', 'Three-Dragon Ante set'];
export const TOOLS = [
  ...ARTISAN_TOOLS,
  'Disguise kit',
  'Forgery kit',
  'Herbalism kit',
  "Navigator's tools",
  "Poisoner's kit",
  "Thieves' tools",
  ...GAMING_SETS,
  ...INSTRUMENTS,
  'Vehicles (land)',
  'Vehicles (water)',
];

// ---------------------------------------------------------------- building

/** Forget choices that no longer exist (after losing a level or changing class). */
export function prune(c: Character, content: Content): Character {
  let out = c;
  for (let i = 0; i < 4; i++) {
    const slots = new Map(compute(out, content).allSlots.map((s) => [s.key, s]));
    const choices: Character['build']['choices'] = {};
    for (const [k, v] of Object.entries(out.build.choices)) {
      const s = slots.get(k);
      if (s && v.length) choices[k] = v.slice(0, s.choice.kind === 'asi' ? 2 : s.count);
    }
    const same = JSON.stringify(choices) === JSON.stringify(out.build.choices);
    out = { ...out, build: { ...out.build, choices } };
    if (same) break;
  }
  const have = new Set(out.build.levels.map((l) => l.class));
  return { ...out, spells: Object.fromEntries(Object.entries(out.spells).filter(([k]) => have.has(k))) };
}

export function levelUp(c: Character, classId: string, hp: 'max' | 'avg' | number): Character {
  return { ...c, build: { ...c.build, levels: [...c.build.levels, { class: classId, hp }] } };
}
export const levelDown = (c: Character, content: Content): Character =>
  prune({ ...c, build: { ...c.build, levels: c.build.levels.slice(0, -1) } }, content);

const ENTRY_LISTS = ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'feats'] as const;
/** Merge packs into one lookup. Later packs win where ids repeat; option lists are combined. */
export function mergePacks(edition: Content['edition'], packs: import('./types.ts').Pack[]): Content {
  const out: Content = {
    edition,
    classes: {},
    subclasses: {},
    species: {},
    subspecies: {},
    backgrounds: {},
    feats: {},
    spells: {},
    items: {},
    optionSets: {},
    buffs: {},
    monsters: {},
  };
  for (const p of packs) {
    if (p.edition !== edition) continue;
    for (const list of [
      'classes',
      'subclasses',
      'species',
      'subspecies',
      'backgrounds',
      'feats',
      'spells',
      'items',
      'buffs',
      'monsters',
    ] as const) {
      for (const e of p[list] ?? [])
        (out[list] as Record<string, unknown>)[e.id] = 'source' in e || list === 'buffs' ? e : { ...e, source: p.name };
    }
    for (const s of p.optionSets ?? []) {
      const have = out.optionSets[s.id];
      // the DM's own version of a list replaces it; other packs add to it
      out.optionSets[s.id] =
        have && !p.id.startsWith('homebrew-')
          ? { ...have, options: [...have.options.filter((o) => !s.options.some((n) => n.id === o.id)), ...s.options] }
          : s;
    }
  }
  // a species that came without subspecies was complete: those another book adds are extras, not a choice left open
  for (const s of Object.values(out.subspecies)) {
    const of = out.species[s.speciesId];
    if (!of || of.subspeciesOptional !== undefined) continue;
    const asks = packs.some(
      (p) =>
        p.edition === edition &&
        p.species?.some((x) => x.id === of.id) &&
        p.subspecies?.some((x) => x.speciesId === of.id),
    );
    if (!asks) out.species[of.id] = { ...of, subspeciesOptional: true };
  }
  // spells go by several names, and books say in words which ones a feature adds to a class's list
  const find = spellFinder(out.spells);
  const edited = new Set(
    packs
      .filter((p) => p.id.startsWith('homebrew-') && p.id !== 'homebrew-now')
      .flatMap((p) => ENTRY_LISTS.flatMap((l) => (p[l] ?? []).map((e) => `${l}/${e.id}`))),
  );
  for (const l of ENTRY_LISTS)
    for (const [id, e] of Object.entries(out[l])) {
      // what the DM changed by hand is left as they made it
      const read = edited.has(`${l}/${id}`)
        ? l === 'subclasses'
          ? heldTo(e as Subclass, edition)
          : e
        : withSpells(e, l, find, l === 'subclasses' && !!out.classes[(e as Subclass).classId]?.spellcasting, edition);
      (out[l] as Record<string, unknown>)[id] = renamed(read, out.spells, find);
    }
  const mine = new Set(
    packs
      .filter((p) => p.id.startsWith('homebrew-') && p.id !== 'homebrew-now')
      .flatMap((p) => (p.optionSets ?? []).map((s) => s.id)),
  );
  for (const [id, s] of Object.entries(out.optionSets))
    out.optionSets[id] = infusions(
      mine.has(id) ? s : { ...s, options: s.options.map((o) => withPicks(o, find)) },
      Object.values(out.items),
    );
  // what well-known features make is in no imported text
  for (const l of ['classes', 'subclasses', 'species', 'subspecies'] as const)
    for (const [id, e] of Object.entries(out[l]))
      if (e.features.some((f: Feature) => withMakes(f) !== f))
        (out[l] as Record<string, unknown>)[id] = { ...e, features: e.features.map(withMakes) };
  for (const l of ['optionSets', 'items'] as const)
    for (const [id, e] of Object.entries(out[l]))
      (out[l] as Record<string, unknown>)[id] = renamed(e, out.spells, find);
  return out;
}

const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.toLowerCase(), t]));
/** Sources spell tools differently ("Thieves' Tools"): one spelling, so duplicates are noticed. */
export const toolName = (t: string) => TOOL_BY_NAME.get(t.trim().replace(/[’‘]/g, "'").toLowerCase()) ?? t;
/** The tools meant by "one type of gaming set or musical instrument"; undefined: any. */
export function toolsIn(text: string): string[] | undefined {
  const out = [
    ...(/artisan/i.test(text) ? ARTISAN_TOOLS : []),
    ...(/musical|instrument/i.test(text) ? INSTRUMENTS : []),
    ...(/gaming/i.test(text) ? GAMING_SETS : []),
    ...TOOLS.filter((t) => text.toLowerCase().replace(/’/g, "'").includes(t.toLowerCase())),
  ];
  return out.length ? [...new Set(out)] : undefined;
}
