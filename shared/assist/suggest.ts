/**
 * Suggestions for someone who doesn't know the game: what to pick, and why, for every choice there is.
 * Only a hint: nothing here changes what someone chose themselves. Works for imported content too, by looking at what it does.
 */
import { compute, lacks, mod, picksFor, prune, signed, type Pick } from '../engine.ts';
import { gearComplete, gearGroups, gearTaken, takeGear, type Taken } from '../gear.ts';
import { barred, inSchool, isFree, tally } from '../picked.ts';
import { learnable } from '../spells.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  type Ability,
  type Caster,
  type Character,
  type Content,
  type Item,
  type Mechanics,
  type Sheet,
  SKILLS,
  type Slot,
  type Spell,
} from '../types.ts';
import {
  BACKGROUNDS,
  COMMON,
  EASY,
  FEATS,
  IDEAS,
  LANGUAGE_USE,
  MASTERIES,
  OPTIONS,
  ORDER,
  SKILL_USE,
  SPELLS,
  SUBCLASSES,
  TOOL_USE,
} from './favorites.ts';

export interface Suggested {
  /** everything the choice would then hold: what was picked already, and what to add */ ids: string[];
  /** why, for those worth pointing out. Anything else in ids is only there so that nothing stays open */
  why: Record<string, string>;
}
const NONE: Suggested = { ids: [], why: {} };
export const STANDARD = [15, 14, 13, 12, 10, 8];

/** The class someone has, or the one they have in mind. */
export const classInMind = (c: Character) => c.build.levels[0]?.class ?? c.build.aim;

/** Which abilities matter to this character, the most important first. */
export function abilityOrder(c: Character, content: Content, classId = classInMind(c)): Ability[] {
  const cls = content.classes[classId ?? ''];
  if (!classId || (!cls && !ORDER[classId])) return [...ABILITIES];
  const sub = content.subclasses[c.build.choices[`${classId}/subclass`]?.[0] ?? ''];
  const said = ABILITIES.filter((a) => cls?.primary?.includes(ABILITY_NAMES[a]));
  let order =
    ORDER[classId] ??
    ([
      ...new Set([
        ...said,
        ...(cls?.spellcasting ? [cls.spellcasting.ability] : []),
        ...(cls?.saves.filter((a) => a !== 'con') ?? []),
        'con',
        'dex',
        'wis',
        'cha',
        'int',
        'str',
      ]),
    ] as Ability[]);
  // someone who already leans on Dexterity instead of Strength, or the other way round
  const [a, b] = [c.build.abilities.base.str, c.build.abilities.base.dex];
  const [i, j] = [order.indexOf('str'), order.indexOf('dex')];
  if (a !== undefined && b !== undefined && Math.min(i, j) === 0 && !cls?.spellcasting && (i < j ? b > a : a > b)) {
    order = [...order];
    [order[i], order[j]] = [order[j], order[i]];
  }
  const cast = sub?.spellcasting?.ability;
  if (cast && order.indexOf(cast) > 2)
    order = [...order.slice(0, 2), cast, ...order.slice(2).filter((x) => x !== cast)];
  return order;
}
const WEIGHT = [6, 3.2, 2, 1, 0.6, 0.4];
/** Puts the best numbers on what matters most. */
export const arrange = (c: Character, content: Content, pool: number[]): Partial<Record<Ability, number>> => {
  const p = [...pool].sort((x, y) => y - x);
  // the order for a class someone hasn't touched yet: what is set now must not sway it
  const clean = { ...c, build: { ...c.build, abilities: { ...c.build.abilities, base: {} } } };
  return Object.fromEntries(abilityOrder(clean, content).map((a, i) => [a, p[i]]));
};

// ---------------------------------------------------------------- where someone comes from

/** Races or species that suit a class, best first, with why. */
export function speciesFor(c: Character, content: Content): Record<string, string> {
  const cls = classInMind(c);
  const order = abilityOrder(c, content);
  const all = Object.values(content.species);
  if (!cls)
    return Object.fromEntries(
      all
        .filter((s) => ['human', 'dwarf', 'elf'].includes(s.id))
        .map((s) => [
          s.id,
          s.id === 'human'
            ? 'Good at everything'
            : s.id === 'dwarf'
              ? 'Tough and dependable'
              : 'Quick, with sharp senses',
        ]),
    );
  const name = content.classes[cls]?.name.toLowerCase() ?? cls;
  const worth = (b?: Partial<Record<Ability, number>>) =>
    ABILITIES.reduce((n, a) => n + (b?.[a] ?? 0) * WEIGHT[order.indexOf(a)], 0);
  const rated = all
    .map((s) => {
      const subs = Object.values(content.subspecies).filter((x) => x.speciesId === s.id);
      const best = Math.max(
        0,
        ...subs.map((x) => (x.replacesAbilities ? worth(x.abilities) : worth(s.abilities) + worth(x.abilities))),
      );
      const free = s.features.some((f) => f.choices?.some((x) => x.kind === 'ability' && !Array.isArray(x.from)));
      const main = Math.max(
        s.abilities?.[order[0]] ?? 0,
        ...subs.map((x) => (x.replacesAbilities ? 0 : (s.abilities?.[order[0]] ?? 0)) + (x.abilities?.[order[0]] ?? 0)),
      );
      return { s, n: Math.max(worth(s.abilities), best) + (free ? 6 : 0) + (COMMON.includes(s.id) ? 6 : 0), main };
    })
    .filter((x) => x.main > 0)
    .sort((a, b) => b.n - a.n || a.s.name.localeCompare(b.s.name))
    .slice(0, 4);
  if (rated.length)
    return Object.fromEntries(
      rated.map((x) => [x.s.id, `Suits a ${name}: up to ${ABILITY_NAMES[order[0]]} ${signed(x.main)}`]),
    );
  // 2024: abilities come from the background, so it's about the traits
  const tough = order[0] === 'str' || order[0] === 'dex';
  const good: Record<string, string> = tough
    ? { orc: 'Tough, and quick to charge', goliath: 'Big and strong', dwarf: 'More hit points, and resists poison' }
    : { human: 'An extra skill and feat', elf: 'Sharp senses, and a little magic', gnome: 'Hard to charm or fool' };
  return Object.fromEntries(Object.entries(good).filter(([id]) => content.species[id]));
}
export function subspeciesFor(c: Character, content: Content): Record<string, string> {
  const order = abilityOrder(c, content);
  const subs = Object.values(content.subspecies).filter((x) => x.speciesId === c.build.species);
  if (!subs.length) return {};
  const worth = (x: (typeof subs)[number]) =>
    ABILITIES.reduce((n, a) => n + (x.abilities?.[a] ?? 0) * WEIGHT[order.indexOf(a)], 0) +
    (COMMON.includes(x.id) || x.id.endsWith('-standard') ? 5 : 0);
  const s = [...subs].sort((a, b) => worth(b) - worth(a) || a.name.localeCompare(b.name))[0];
  const best = order.find((a) => (s.abilities?.[a] ?? 0) > 0);
  if (best && classInMind(c)) return { [s.id]: `Raises ${ABILITY_NAMES[best]}` };
  return { [s.id]: '' };
}

export function backgroundsFor(c: Character, content: Content, sheet: Sheet): Record<string, string> {
  const cls = classInMind(c);
  const order = abilityOrder(c, content);
  const name = content.classes[cls ?? '']?.name.toLowerCase();
  const liked = BACKGROUNDS[cls ?? ''] ?? [];
  const own = new Set(content.classes[cls ?? '']?.skills.from ?? []);
  const rated = Object.values(content.backgrounds)
    .filter((b) => b.id !== 'custom')
    .map((b) => {
      const at = liked.indexOf(b.id);
      const raises = (b.abilityOptions ?? []).reduce((n, a) => n + WEIGHT[order.indexOf(a)], 0);
      const skills = b.skills.reduce((n, s) => n + skillWorth(s, sheet) + (own.has(s) ? 0 : 0.5), 0);
      return { b, at, n: (at >= 0 ? 6 - at : 0) + raises * 2 + skills * 0.5 };
    })
    .sort((x, y) => y.n - x.n || x.b.name.localeCompare(y.b.name));
  return Object.fromEntries(
    rated
      .slice(0, 3)
      .map(({ b, at }) => [
        b.id,
        name && b.abilityOptions?.includes(order[0])
          ? `Suits a ${name}: raises ${ABILITY_NAMES[order[0]]}`
          : name && at >= 0
            ? `Suits a ${name}`
            : `Useful skills: ${b.skills.map((s) => SKILLS[s]?.name).join(' and ')}`,
      ]),
  );
}

/** Which classes suit the scores someone has set, or are easy to start with. */
export function classesFor(c: Character, content: Content): Record<string, string> {
  const aim = c.build.aim;
  if (aim && content.classes[aim]) return { [aim]: 'What you had in mind' };
  const b = c.build.abilities.base;
  if (ABILITIES.every((a) => b[a] !== undefined)) {
    const sheet = compute(c, content);
    const top = ABILITIES.reduce((x, a) => (sheet.scores[a].value > sheet.scores[x].value ? a : x));
    const fit = Object.values(content.classes).filter((k) => ORDER[k.id]?.[0] === top);
    if (fit.length) return Object.fromEntries(fit.map((k) => [k.id, `Uses your ${ABILITY_NAMES[top]}`]));
  }
  return Object.fromEntries(EASY.filter((id) => content.classes[id]).map((id) => [id, 'Easy to start with']));
}
/** One line on what a class is like. */
export function ideaOf(id: string, content: Content): string {
  for (const g of IDEAS) if (g.classes[id]) return g.classes[id];
  const k = content.classes[id];
  return k?.spellcasting
    ? 'Casts spells.'
    : k && k.hitDie >= 10
      ? 'Tough, and good with weapons.'
      : 'Something different.';
}
/** Classes by what you'd like to do; those the lists don't know go by what they are. */
export function ideas(content: Content): { name: string; classes: string[] }[] {
  const known = new Set(IDEAS.flatMap((g) => Object.keys(g.classes)));
  const rest = Object.values(content.classes).filter((k) => !known.has(k.id));
  return IDEAS.map((g, i) => ({
    name: g.name,
    classes: [
      ...Object.keys(g.classes).filter((id) => content.classes[id]),
      ...rest
        .filter((k) => (i === 0 && !k.spellcasting) || (i === 2 && !!k.spellcasting))
        .map((k) => k.id)
        .sort(),
    ],
  })).filter((g) => g.classes.length);
}

// ---------------------------------------------------------------- one choice

/** Magic items worth making again and again. */
const REPLICAS: Record<string, [number, string]> = {
  'winged-boots': [4.4, 'Lets someone fly'],
  'cloak-of-protection': [4.2, '+1 to AC and every saving throw'],
  'bag-of-holding': [3.2, 'Carries far more than anyone could lift'],
  'goggles-of-night': [2.8, 'Lets someone see in the dark'],
};

const skillWorth = (id: string, sheet: Sheet) =>
  (SKILL_USE[id]?.[0] ?? 0.5) + (SKILLS[id] ? sheet.mods[SKILLS[id].ability] * 1.1 : 0);
/** Something that simply works, with nothing to remember, is worth more to someone new. */
const simple = (o: Mechanics) =>
  o.effects?.length ? (o.resources?.length ? 3.5 : 4.5) : o.actions?.length || o.buffs?.length ? 3 : 2;

/** The best way to spend some increases: evening out odd scores, on what matters most. */
function increases(slot: Slot, allowed: Ability[], sheet: Sheet, order: Ability[]): string[] {
  const amount = slot.choice.kind === 'asi' ? 1 : (slot.choice.amount ?? 1);
  const count = slot.choice.kind === 'asi' ? 2 : slot.count;
  const each = slot.choice.kind === 'asi' || slot.choice.repeat ? 2 : 1;
  const used = (a: Ability) => slot.chosen.filter((x) => x === a).length;
  // a point on its own is worth less than one that raises the modifier
  const worth = (n: number) => mod(n) + (n % 2 ? 0.35 : 0);
  let best: string[] = [];
  let top = -1;
  const add = count - slot.chosen.length;
  const walk = (at: number, got: Ability[]) => {
    if (got.length === add) {
      const n = allowed.reduce((sum, a) => {
        const k = got.filter((x) => x === a).length;
        const was = sheet.scores[a].value;
        return sum + WEIGHT[order.indexOf(a)] * (k ? worth(was + k * amount) - worth(was) : 0);
      }, 0);
      if (n > top) {
        top = n;
        best = got;
      }
      return;
    }
    for (let i = at; i < allowed.length; i++) {
      const a = allowed[i];
      const k = got.filter((x) => x === a).length;
      if (used(a) + k < each && sheet.scores[a].value + (k + 1) * amount <= 20) walk(i, [...got, a]);
    }
  };
  if (add > 0 && add < 7) walk(0, []);
  return best;
}

/** What to pick for a choice. Already full, or nothing to say: what is there stays. */
export function suggest(slot: Slot, c: Character, content: Content, sheet: Sheet): Suggested {
  const { choice } = slot;
  const has = slot.chosen;
  if (choice.given) return { ids: has, why: {} };
  const order = abilityOrder(c, content);
  const picks = choice.kind === 'asi' ? [] : picksFor(slot, c, content, sheet);
  // one that is taken for an item stands for each of those items
  const open = picks
    .flatMap((p) => (p.each && !p.locked ? p.each.items.filter((i) => !i.id.includes(':~')) : [p]))
    .filter((p) => !p.locked && !has.includes(p.id));
  const need = Math.max(0, slot.count - has.length);
  /** the best few, by worth; a reason only where there is one */
  const best = (rate: (p: Pick) => [number, string?], n = need): Suggested => {
    const l = open
      .map((p) => ({ p, r: rate(p) }))
      .sort((a, b) => b.r[0] - a.r[0] || a.p.name.localeCompare(b.p.name))
      .slice(0, n);
    return {
      ids: [...has, ...l.map((x) => x.p.id)],
      why: Object.fromEntries(l.flatMap((x) => (x.r[1] ? [[x.p.id, x.r[1]]] : []))),
    };
  };
  switch (choice.kind) {
    case 'skill':
    case 'expertise':
      return best((p) => {
        const m = SKILLS[p.id] ? sheet.mods[SKILLS[p.id].ability] : 0;
        const use = SKILL_USE[p.id];
        return [
          skillWorth(p.id, sheet),
          use && use[0] >= 1.5 && m >= 0
            ? use[1]
            : m > 0
              ? `Uses your ${ABILITY_NAMES[SKILLS[p.id].ability]}, ${signed(m)}`
              : (use?.[1] ?? ''),
        ];
      });
    case 'ability': {
      const ids = increases(
        slot,
        picks.map((p) => p.id as Ability),
        sheet,
        order,
      );
      return { ids: [...has, ...ids], why: Object.fromEntries(ids.map((a) => [a, whyRaise(a as Ability, order)])) };
    }
    case 'asi': {
      if (slot.complete) return { ids: has, why: {} };
      const top = sheet.scores[order[0]].value;
      const second = sheet.scores[order[1]].value;
      if (!has.length && top >= 20 && second >= 16) {
        const as: Slot = { ...slot, choice: { ...choice, kind: 'feat', from: 'general' }, chosen: [] };
        const feat = picksFor(as, c, content, sheet)
          .filter((f) => !f.locked && FEATS[f.id])
          .sort((a, b) => feats(b.id, sheet)[0] - feats(a.id, sheet)[0])[0];
        if (feat) return { ids: [`feat:${feat.id}`], why: { [`feat:${feat.id}`]: FEATS[feat.id][1] } };
      }
      const ids = increases(slot, [...ABILITIES], sheet, order);
      return { ids: [...has, ...ids], why: Object.fromEntries(ids.map((a) => [a, whyRaise(a as Ability, order)])) };
    }
    case 'subclass': {
      const liked = Object.keys(SUBCLASSES);
      return best((p) => {
        const at = liked.indexOf(p.id);
        if (at >= 0) return [1000 - at, SUBCLASSES[p.id]];
        const s = content.subclasses[p.id];
        // fewer things to choose and to keep count of
        const busy = s.features.reduce((n, f) => n + (f.choices?.length ?? 0) + (f.resources?.length ?? 0), 0);
        return [100 - busy - (s.spellcasting ? 3 : 0)];
      });
    }
    case 'feat':
      return best((p) => {
        const [n, why] = FEATS[p.id] ? feats(p.id, sheet) : (option(p.id, c, sheet) ?? [simple(content.feats[p.id])]);
        return [n, why];
      });
    case 'option': {
      const list = choice.options ?? content.optionSets[String(choice.from)]?.options ?? [];
      return best((p) => {
        const item = REPLICAS[p.id.split(':')[1] ?? ''];
        if (p.id.includes(':')) return item ?? [1];
        const known = option(p.id, c, sheet);
        if (known) return known;
        const o = list.find((x) => x.id === p.id);
        const n = o ? simple(o) : 1;
        return n >= 4.5 ? [n, 'Always on, nothing to remember'] : [n];
      });
    }
    case 'mastery': {
      const l = MASTERIES[order.indexOf('dex') < order.indexOf('str') ? 'dex' : 'str'];
      const held = new Set(c.inventory.filter((e) => e.equipped).map((e) => e.base ?? e.item));
      return best((p) => {
        const at = l.indexOf(p.id);
        if (held.has(p.id)) return [200, 'You have one'];
        return at >= 0 ? [100 - at, 'A good weapon for you'] : [0];
      });
    }
    case 'language':
      return best((p) => {
        const at = LANGUAGE_USE.indexOf(p.id);
        return at >= 0 ? [50 - at, at < 4 ? 'Often useful' : ''] : [0];
      });
    case 'tool':
      return best((p) => {
        const at = TOOL_USE.indexOf(p.id);
        return at >= 0 ? [50 - at, at < 3 ? 'Often useful' : ''] : [0];
      });
    case 'spell': {
      const mine = new Set([
        ...sheet.granted.map((g) => g.spell),
        ...Object.values(c.spells).flatMap((s) => [...s.known, ...s.prepared]),
        ...sheet.allSlots.filter((s) => s.key !== slot.key && s.choice.kind === 'spell').flatMap((s) => s.chosen),
      ]);
      return best((p) => {
        const s = content.spells[p.id];
        const [n, why] = spellWorth(s);
        // cantrips the class still picks for itself are left to it
        const later =
          !s.level &&
          sheet.casters.some((k) => learnable(s, k) !== undefined && tally(c, k, sheet, content).cantrips < k.cantrips);
        const ritual = /ritual/i.test(`${choice.id} ${choice.label}`) && s.ritual ? 15 : 0;
        return [n + s.level * 0.5 + ritual - (mine.has(p.id) ? 20 : 0) - (later ? 4 : 0), why];
      });
    }
  }
  return NONE;
}
const whyRaise = (a: Ability, order: Ability[]) =>
  a === order[0] ? 'What you do best' : a === 'con' ? 'More hit points' : 'Matters to your class';
const feats = (id: string, sheet: Sheet): [number, string] => {
  const [n, why] = FEATS[id];
  const casts = sheet.casters.length > 0;
  return [n + (id === 'war-caster' ? (casts ? 3 : -8) : id === 'savage-attacker' && casts ? -4 : 0), why];
};
/** Known options, weighed by what this character does. */
function option(id: string, c: Character, sheet: Sheet): [number, string] | undefined {
  const o = OPTIONS[id];
  if (!o) return undefined;
  const dex = sheet.mods.dex > sheet.mods.str;
  const held = sheet.attacks.filter((a) => c.inventory.some((e) => e.id === a.id));
  const two = held.some((a) => a.properties.some((p) => /two-handed/i.test(p)));
  let n = o[0];
  if (id === 'archery') n += dex ? 4 : -2;
  if (id === 'dueling' && (dex || two)) n -= 3;
  if (id === 'great-weapon-fighting' && two) n += 2;
  if (id === 'armor-of-shadows' && sheet.proficiencies.armor.includes('medium')) n -= 5;
  if (/^(?:thirsting-blade|lifedrinker)$/.test(id) || id === 'pact-of-the-blade')
    n += sheet.mods.str > 2 || dex ? 0 : -2;
  if ((id === 'agonizing-blast' || id === 'repelling-blast') && !wants(c, 'eldritch-blast')) n -= 6;
  return [n, o[1]];
}
/** Knows it, or hasn't chosen any spells yet and will be told to take it. */
const wants = (c: Character, id: string) => {
  const l = Object.values(c.spells).flatMap((s) => [...s.known, ...s.prepared]);
  return !l.length || l.includes(id);
};

// ---------------------------------------------------------------- spells

export function spellWorth(s: Spell): [number, string] {
  // the 2024 version is another spell altogether
  if (s.id === 'true-strike' && /weapon/i.test(s.text)) return [6, 'A weapon attack that uses your magic'];
  const k = SPELLS[s.id];
  if (k) return k;
  // not on the list: something that plainly hurts or heals is easy to use
  const [hurts, minutes] = [!!s.dice && !s.heals, /minute|hour/i.test(s.time)];
  return [(s.heals ? 5.5 : hurts ? 5 : s.buff ? 4.5 : 3) - (minutes ? 1.5 : 0), ''];
}
const hits = (s: Spell) => !!s.dice || !!s.attack || s.id === 'eldritch-blast';

/** A good set of spells for one class: an attack first, some healing where there is any, and a mix of levels. */
export function spellsFor(
  k: Caster,
  c: Character,
  content: Content,
  sheet: Sheet,
): { known: string[]; prepared: string[] } & Suggested {
  const mine = c.spells[k.id] ?? { known: [], prepared: [] };
  const given = new Set(sheet.granted.map((g) => g.spell));
  const lv = (id: string) => content.spells[id]?.level ?? 1;
  const all = Object.values(content.spells).filter((s) => !barred(s, k) && !given.has(s.id));
  const armored = k.classLevel && sheet.proficiencies.armor.some((a) => a !== 'shield');
  const take = (from: Spell[], have: string[], n: number): string[] => {
    const got: Spell[] = have.map((id) => content.spells[id]).filter(Boolean);
    const out: string[] = [];
    // a few may be from any school, the rest have to be from the class's own
    let any = k.limit ? k.limit.free - got.filter((s) => !inSchool(s, k)).length : 0;
    while (out.length < n) {
      const rate = (s: Spell) => {
        const same = got.filter((x) => x.level === s.level).length;
        const conc = got.filter((x) => x.concentration).length;
        const heals = got.some((x) => x.heals);
        return (
          spellWorth(s)[0] +
          s.level * 0.45 -
          // the highest levels have a single slot each, so one spell is plenty
          same * (s.level > 5 ? 4 : 0.7) -
          (s.level === 0 && hits(s) ? got.filter((x) => !x.level && hits(x)).length * 3.5 : 0) +
          (s.level === 0 && hits(s) && !got.some((x) => !x.level && hits(x)) ? 4 : 0) -
          (s.concentration ? Math.max(0, conc - 1) * 0.5 : 0) +
          (s.heals && s.level && !heals ? 2 : 0) -
          (s.id === 'mage-armor' && armored ? 8 : 0)
        );
      };
      const next = from
        .filter((s) => !got.includes(s) && (any > 0 || inSchool(s, k)))
        .sort((a, b) => rate(b) - rate(a) || a.name.localeCompare(b.name))[0];
      if (!next) break;
      if (!inSchool(next, k)) any--;
      got.push(next);
      out.push(next.id);
    }
    return out;
  };
  const free = (x: string) => isFree(x, k, sheet, content);
  const zero = mine.known.filter((x) => lv(x) === 0 && !free(x));
  const cantrips = take(
    all.filter((s) => !s.level),
    zero,
    Math.max(0, k.cantrips - zero.length),
  );
  const level = all.filter((s) => s.level > 0);
  let known = [...mine.known, ...cantrips];
  let prepared = [...mine.prepared];
  let added: string[] = [];
  if (k.mode === 'known') {
    const have = mine.known.filter((x) => lv(x) > 0 && !free(x));
    added = take(level, have, Math.max(0, k.count - have.length));
    known = [...known, ...added];
  } else {
    if (k.mode === 'spellbook') {
      const have = mine.known.filter((x) => lv(x) > 0);
      const book = take(level, have, Math.max(0, 4 + 2 * k.classLevel - have.length));
      known = [...known, ...book];
      added = book;
    }
    const ready = mine.prepared.filter((x) => lv(x) > 0 && !free(x));
    const from = k.mode === 'spellbook' ? level.filter((s) => known.includes(s.id)) : level;
    const now = take(from, ready, Math.max(0, k.count - ready.length));
    prepared = [...prepared, ...now];
    added = [...new Set([...added, ...now])];
  }
  const ids = [...cantrips, ...added];
  return {
    known,
    prepared,
    ids,
    why: Object.fromEntries(ids.map((id) => [id, spellWorth(content.spells[id])[1] || 'Easy to use'])),
  };
}

// ---------------------------------------------------------------- equipment

/** "2d6 + 3" → 10 */
export const average = (dice: string): number =>
  [...dice.replace(/−/g, '-').matchAll(/([+-]?)\s*(\d+)(?:d(\d+))?/g)].reduce(
    (n, [, sign, a, d]) => n + (sign === '-' ? -1 : 1) * (d ? (Number(a) * (Number(d) + 1)) / 2 : Number(a)),
    0,
  );
/** For each row of starting equipment, the option that serves this character best, with why. */
export function gearFor(c: Character, content: Content): { taken: Record<number, Taken>; why: Record<number, string> } {
  const groups = gearGroups(c, content);
  const hold = (l: Item[]) =>
    compute({ ...c, inventory: l.map((i) => ({ id: i.id, item: i.id, qty: 1, equipped: true })) }, content);
  const bare = hold([]);
  const items = new Map<string, Item>();
  for (const { choice } of groups)
    for (const o of choice.options)
      for (const id of [...o.items.map((x) => x.item), ...(o.picks ?? []).flatMap((p) => p.from)])
        if (content.items[id]) items.set(id, content.items[id]);
  const worth = new Map<string, number>();
  const weapons = [...items.values()].filter((i) => i.weapon);
  for (const a of hold(weapons).attacks) {
    const i = items.get(a.id);
    if (i) worth.set(i.id, (average(a.damage) * Math.min(0.95, (a.toHit.value + 9) / 20)) / (a.dis?.length ? 2 : 1));
  }
  for (const i of items.values())
    if (i.armor || i.kind === 'shield')
      worth.set(i.id, lacks({ id: '', qty: 1 }, i, bare) ? -6 : (hold([i]).ac.value - bare.ac.value) * 2.5);
    else if (!i.weapon) worth.set(i.id, /explorer/.test(i.id) ? 1 : /pack$|focus|pouch/.test(i.id) ? 0.7 : 0.3);
  const w = (id: string) => worth.get(id) ?? 0.2;
  const about = (id: string, x: RegExp) => !!content.items[id]?.weapon?.properties.some((p) => x.test(p));
  const far = (id: string) => about(id, /^ammunition/i);
  // what comes for certain counts first, since it changes what else is worth having
  const have = groups.flatMap((g) =>
    g.choice.options.length === 1 ? g.choice.options[0].items.map((x) => x.item) : [],
  );
  const isShield = (id: string) => content.items[id]?.kind === 'shield';
  /** a weapon's worth next to those already picked: another kind is more use than more of the same */
  const beside = (id: string, l: string[]) => {
    if (!content.items[id]?.weapon) return w(id);
    const held = l.filter((x) => content.items[x]?.weapon);
    const two = about(id, /^two-handed/i) && !far(id);
    return (
      w(id) *
      (about(id, /^special/i) ? 0.4 : 1) *
      (two && l.some(isShield) ? 0.05 : 1) *
      // the bolts aren't in the bundle
      (far(id) ? 0.4 : 1) *
      (held.some((x) => far(x) === far(id))
        ? about(id, /^thrown/i) && !held.some((x) => about(x, /^thrown/i))
          ? 0.6
          : 0.3
        : 1)
    );
  };
  const taken: Record<number, Taken> = {};
  const why: Record<number, string> = {};
  groups.forEach(({ choice }, n) => {
    const rated = choice.options.map((o, option) => {
      const with_ = [...have];
      let n = (o.gold ?? 0) / 50;
      const add = (id: string) => {
        n += choice.options.length > 1 ? beside(id, with_) : 0;
        with_.push(id);
      };
      o.items.forEach((x) => add(x.item));
      const picks = (o.picks ?? []).map((p) =>
        Array.from({ length: p.count }, () => {
          const id = [...p.from].sort((a, b) => beside(b, with_) - beside(a, with_))[0];
          if (id) add(id);
          return id;
        }).filter(Boolean),
      );
      return { option, picks, n, got: with_.slice(have.length) };
    });
    // only gold is less help than things to use
    const best = [...rated].sort(
      (a, b) =>
        Number(!choice.options[a.option].items.length && !a.picks.length) -
          Number(!choice.options[b.option].items.length && !b.picks.length) || b.n - a.n,
    )[0];
    if (!best) return;
    taken[n] = { option: best.option, picks: best.picks };
    if (choice.options.length > 1) have.push(...best.got);
    if (choice.options.length > 1) {
      const got = [...choice.options[best.option].items.map((x) => x.item), ...best.picks.flat()]
        .map((id) => content.items[id])
        .filter(Boolean);
      why[n] = got.some((i) => (i.armor || i.kind === 'shield') && w(i.id) > 0)
        ? 'Best protection for you'
        : got.some((i) => i.weapon)
          ? 'Hits hardest for you'
          : 'Handy to have';
    }
  });
  return { taken, why };
}

// ---------------------------------------------------------------- filling in what is still open

export type Part = 'species' | 'abilities' | 'background' | 'class' | 'spells' | 'equipment';
const build = (c: Character, b: Partial<Character['build']>): Character => ({ ...c, build: { ...c.build, ...b } });

/** Fills every open choice that passes the test, one after another, since one can open the next. */
export function fillChoices(c: Character, content: Content, test: (s: Slot) => boolean): Character {
  let out = c;
  const stuck = new Set<string>();
  for (let i = 0; i < 150; i++) {
    const sheet = compute(out, content);
    const slot = sheet.slotsToFill.find((s) => test(s) && !stuck.has(s.key));
    if (!slot) break;
    const { ids } = suggest(slot, out, content, sheet);
    if (ids.length <= slot.chosen.length) {
      stuck.add(slot.key);
      continue;
    }
    const next = prune(build(out, { choices: { ...out.build.choices, [slot.key]: ids } }), content);
    if ((next.build.choices[slot.key]?.length ?? 0) <= slot.chosen.length) stuck.add(slot.key);
    else out = next;
  }
  return out;
}
export function fillSpells(c: Character, content: Content, only?: string): Character {
  let out = c;
  const sheet = compute(c, content);
  for (const k of sheet.casters) {
    if (only && k.id !== only) continue;
    const { known, prepared } = spellsFor(k, out, content, sheet);
    out = { ...out, spells: { ...out.spells, [k.id]: { known, prepared } } };
  }
  return out;
}
/** Whether scores still have to be handed out. */
export const scoresOpen = (c: Character) => ABILITIES.some((a) => c.build.abilities.base[a] === undefined);

/** Fills in what a step still leaves open. Whatever was chosen stays. */
export function fill(c: Character, content: Content, part: Part): Character {
  const first = (o: Record<string, string>) => Object.keys(o)[0];
  let out = c;
  switch (part) {
    case 'species':
      if (!content.species[out.build.species ?? '']) out = build(out, { species: first(speciesFor(out, content)) });
      if (!out.build.subspecies && !content.species[out.build.species ?? '']?.subspeciesOptional) {
        const sub = first(subspeciesFor(out, content));
        if (sub) out = build(out, { subspecies: sub });
      }
      return fillChoices(out, content, (s) => s.group === 'species');
    case 'abilities': {
      const { method, rolls } = out.build.abilities;
      if (!scoresOpen(out)) return out;
      const pool = method === 'roll' && rolls?.length === 6 ? rolls : STANDARD;
      return build(out, {
        abilities: {
          ...out.build.abilities,
          ...(pool === STANDARD && method === 'roll' ? { method: 'array' } : {}),
          base: arrange(out, content, pool),
        },
      });
    }
    case 'background':
      if (!content.backgrounds[out.build.background ?? ''])
        out = build(out, { background: first(backgroundsFor(out, content, compute(out, content))) });
      return fillChoices(out, content, (s) => s.group === 'background');
    case 'class':
      if (!out.build.levels.length) {
        const id = first(classesFor(out, content));
        if (id) out = build(out, { levels: [{ class: id, hp: 'max' }] });
      }
      return fillChoices(out, content, (s) => s.group === 'class');
    case 'spells':
      // and then what is chosen out of the spellbook, as a wizard does from 18th level
      out = fillChoices(fillSpells(out, content), content, (s) => !!s.choice.book);
      // some of those are always ready, which leaves room to prepare others
      return fillSpells(out, content);
    case 'equipment': {
      if (gearTaken(out)) return out;
      const { taken } = gearFor(out, content);
      const groups = gearGroups(out, content);
      return groups.length && gearComplete(groups, taken) ? takeGear(out, content, taken) : out;
    }
  }
}
/** Everything that is still open, in one go. */
export function fillAll(c: Character, content: Content): Character {
  const parts: Part[] = ['species', 'abilities', 'background', 'class', 'spells', 'equipment'];
  return parts.reduce((x, p) => fill(x, content, p), c);
}
