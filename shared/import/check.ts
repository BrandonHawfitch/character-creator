/**
 * Checks what an entry's text says against what the app will do with it, and takes a class for a test drive.
 * Used after importing, in the editor, and by `npm run check-import`.
 */
import { compute, levelUp, picksFor, prune } from '../engine.ts';
import { deriveActions, type Derived } from '../actions.ts';
import {
  newCharacter,
  type Character,
  type ClassDef,
  type Content,
  type Effect,
  type Feature,
  type Item,
  type Option,
  type OptionSet,
  type Sheet,
  type Species,
  type Subclass,
  type Subspecies,
} from '../types.ts';
import { describeEffect, describeFormula, inferEffects, sentencesOf } from './effects.ts';
import { spellTitle } from '../spells.ts';
import type { Kind } from './recognise.ts';

/** auto: everything found is applied. partial: some of it. manual: none of it. text: nothing to calculate. */
export type Status = 'auto' | 'partial' | 'manual' | 'text';
export interface FeatureCheck {
  id: string;
  name: string;
  level?: number;
  status: Status;
  does: string[];
  missing: string[];
  option?: string;
}
export interface Test {
  name: string;
  ok: 'pass' | 'warn' | 'fail';
  detail: string;
}
export interface Report {
  features: FeatureCheck[];
  tests: Test[];
  counts: Record<Status, number>;
}

/** Words that mean the app should be calculating or offering something. */
const CUES =
  /\+\d|\bbonus (?:to|equal)|advantage on|resistance to|immun(?:e|ity)|speed (?:increases|becomes|of)|\b(?:swimming|flying|climbing) speed|extra damage|\d+d\d+|\bbonus action\b|\breaction\b|\bas an action\b|\buse (?:an|your) action\b|\bof your choice\b|\bchoose (?:one|two|three|a|an)\b|\bproficien\w+ (?:with|in)\b|hit point maximum|temporary hit points|\bfinish an? [\w ]*rest\b|\bnumber of times\b|\b(?:doubled?|double your)\b|\breroll\b|\badd your \w+(?: ability)? modifier|\byour ability modifier to\b|\bcan(?:'|’)t be (?:charmed|frightened|surprised)/i;
const OTHERS =
  /^(?:the|that|each|any|an?|this|its|it|on a (?:failed|failure|success)|if (?:the|that|a|it))\b|\b(?:the (?:target|creature)|that creature|branded creature|cursed creature|creature has|creature takes|creature can)\b/i;

const TIME = {
  action: 'Action',
  bonus: 'Bonus action',
  reaction: 'Reaction',
  free: 'No action needed',
  special: 'On the Play page',
};
type Any = Feature | Option;
const partsOf = (f: Partial<Any>) => {
  const buffs = f.buffs ?? [];
  return [
    ...(f.effects ?? []).map(describeEffect),
    ...buffs.map((b) => `Switch “${b.name}”: ${b.effects.map(describeEffect).join('; ') || 'reminder only'}`),
    ...(f.resources ?? []).map(
      (r) => `Uses: ${describeFormula(r.max)}${r.reset === 'none' ? '' : `, back after a ${r.reset} rest`}`,
    ),
    ...(f.choices ?? []).map((c) => `Choice: ${c.label} (${describeFormula(c.count)})`),
    ...(f.values ?? []).map((v) => `Shows ${v.name}`),
  ];
};

function checkFeature(f: Any, level?: number, parent?: Any): FeatureCheck {
  const actions = deriveActions(f as Feature) as Derived[];
  const does = [
    ...partsOf(f),
    ...actions.map(
      (a) => `${TIME[a.time]}${a.roll ? `, rolls ${a.roll.replace(/[{}]/g, '')}` : ''}${a.save ? ', with a save' : ''}`,
    ),
  ];
  const effects: Effect[] = [...(f.effects ?? []), ...(f.buffs ?? []).flatMap((b) => b.effects)];
  const has = (t: Effect['type']) => effects.some((e) => e.type === t);
  const missing: string[] = [];
  let cues = 0;
  const all = sentencesOf(f.text);
  for (const s of all) {
    if (!CUES.test(s)) continue;
    cues++;
    const found = inferEffects(f.name, s, { always: true }).effects;
    if (found.length && found.every((e) => has(e.type))) continue;
    if (
      /\b(?:advantage|resistance|immun|\+\d|bonus to|speed)/i.test(s) &&
      effects.length &&
      /\b(?:increases? to|applies)\b/i.test(s)
    )
      continue;
    if (/\bbonus to\b|\bextra damage\b/i.test(s) && has('bonus')) continue;
    if (
      /\bfinish an? [\w ]*rest|number of times|\b(?:twice|three times)\b/i.test(s) &&
      (f.resources?.length || parent?.resources?.length)
    )
      continue;
    if (
      /\b(?:choose|choice|learn|know)\b/i.test(s) &&
      (f.choices?.length || (actions.length && /\bcan choose\b|when you|each time|creature|target/i.test(s)))
    )
      continue;
    if (/\b(?:action|reaction)\b/i.test(s) && actions.length) continue;
    // what it does to someone else is read off the action, not calculated
    if (actions.length && (OTHERS.test(s) || /\d+d\d+|damage|hit points|until|creature|you (?:make|roll)/i.test(s)))
      continue;
    if (has('proficiency') && /proficien/i.test(s)) continue;
    if (has('ability') && /score/i.test(s)) continue;
    if (/^this (?:bonus|damage|die) increases/i.test(s) && JSON.stringify(f).includes('step(')) continue;
    missing.push(s);
  }
  const status: Status = !cues && !does.length ? 'text' : !missing.length ? 'auto' : does.length ? 'partial' : 'manual';
  return { id: f.id, name: f.name, level, status, does: [...new Set(does)], missing };
}

// ---------------------------------------------------------------- the test drive

/** A made-up character of this class with the first allowed pick everywhere. */
export function testDrive(
  content: Content,
  classId: string,
  level: number,
  subclass?: string,
): { c: Character; sheet: Sheet; stuck: string[] } {
  const cls = content.classes[classId];
  let c = newCharacter(content.edition, 'test', 'test');
  const order = [
    ...new Set([...(cls?.saves ?? []), 'con', 'dex', 'str', 'wis', 'cha', 'int']),
  ] as (keyof typeof c.build.abilities.base)[];
  c = {
    ...c,
    build: {
      ...c.build,
      abilities: { method: 'array', base: Object.fromEntries(order.map((a, i) => [a, [15, 14, 13, 12, 10, 8][i]])) },
    },
  };
  for (let i = 0; i < level; i++) c = levelUp(c, classId, i ? 'avg' : 'max');
  if (subclass) c.build.choices[`${classId}/subclass`] = [subclass];
  const stuck = new Set<string>();
  for (let round = 0; round < 6; round++) {
    const s = compute(c, content);
    if (!s.slotsToFill.length) break;
    let changed = false;
    for (const slot of s.slotsToFill) {
      if (stuck.has(slot.key)) continue;
      const picks = picksFor(slot, c, content, s)
        .filter((p) => !p.locked && !slot.chosen.includes(p.id))
        .map((p) => p.id);
      const need = slot.choice.kind === 'asi' ? 2 : slot.count;
      const got = [...slot.chosen, ...picks].slice(0, need);
      if (got.length < need && slot.choice.kind !== 'asi') stuck.add(slot.key);
      if (got.length > slot.chosen.length) {
        c = { ...c, build: { ...c.build, choices: { ...c.build.choices, [slot.key]: got } } };
        changed = true;
      }
    }
    c = prune(c, content);
    if (!changed) break;
  }
  const sheet = compute(c, content);
  return {
    c,
    sheet,
    stuck: sheet.slotsToFill.map((x) => `${x.choice.label}: ${x.chosen.length} of ${x.count} could be picked`),
  };
}

const withEntry = (content: Content, kind: Kind, entry: { id: string }): Content => {
  const list = (
    {
      class: 'classes',
      subclass: 'subclasses',
      species: 'species',
      subspecies: 'subspecies',
      background: 'backgrounds',
      feat: 'feats',
      spell: 'spells',
      item: 'items',
      options: 'optionSets',
      monster: 'monsters',
    } as const
  )[kind];
  return { ...content, [list]: { ...content[list], [entry.id]: entry } };
};

export function checkEntry(kind: Kind, entry: { id: string; name?: string }, library: Content): Report {
  const content = withEntry(library, kind, entry);
  const features: FeatureCheck[] = [];
  const add = (f: Any, level?: number, option?: string, parent?: Any) => {
    features.push({ ...checkFeature(f, level, parent), ...(option ? { option } : {}) });
    for (const ch of f.choices ?? []) for (const o of ch.options ?? []) add(o, undefined, ch.label, f);
  };
  const e = entry as Partial<ClassDef & Subclass & Species & Subspecies & OptionSet & Option & Item>;
  if (e.features) for (const f of e.features) if (!/^asi-\d/.test(f.id)) add(f, f.level);
  if (kind === 'options') for (const o of e.options ?? []) add(o);
  if (kind === 'feat' || kind === 'item') add({ ...(entry as Option), text: e.text ?? '' });
  const tests: Test[] = [];
  const t = (name: string, ok: boolean, detail: string, soft = false) =>
    tests.push({ name, ok: ok ? 'pass' : soft ? 'warn' : 'fail', detail });

  if (kind === 'class' || kind === 'subclass') {
    const cls = kind === 'class' ? (entry as ClassDef) : content.classes[(entry as Subclass).classId];
    if (!cls)
      t('Belongs to a class', false, 'Choose the class it belongs to, and make sure that class is in your library.');
    else {
      if (kind === 'class') {
        t(
          'Hit die and saves',
          cls.hitDie >= 6 && cls.saves.length === 2,
          `d${cls.hitDie}, ${cls.saves.length} saving throws`,
        );
        t(
          'Skills',
          cls.skills.count > 0 && cls.skills.from.length > cls.skills.count,
          `${cls.skills.count} from ${cls.skills.from.length}`,
        );
        t(
          'Weapons and armor',
          cls.weapons.length > 0,
          `${cls.weapons.length} weapon and ${cls.armor.length} armor proficiencies`,
          true,
        );
        t(
          'Starting equipment',
          !!cls.equipment?.length,
          cls.equipment?.length ? `${cls.equipment.length} choices` : 'None, so a new character starts with nothing.',
          true,
        );
        const asi = cls.features.filter((f) => f.choices?.some((x) => x.kind === 'asi')).length;
        t('Ability score improvements', asi >= 4, `${asi} found`, true);
        const levels = new Set(cls.features.map((f) => f.level)).size;
        t(
          'Features across the levels',
          levels >= 8,
          `Something new at ${levels} of 20 levels, before the subclass`,
          true,
        );
        const subs = Object.values(content.subclasses).filter((s) => s.classId === cls.id).length;
        t(
          'Subclasses',
          subs > 0,
          subs
            ? `${subs} in the library, chosen at level ${cls.subclassLevel}`
            : `None yet. Import or create at least one: it’s chosen at level ${cls.subclassLevel}.`,
          true,
        );
      } else t('Belongs to a class', true, cls.name);
      const sub =
        kind === 'subclass' ? entry.id : Object.values(content.subclasses).find((s) => s.classId === cls.id)?.id;
      const broken: string[] = [];
      const stuck = new Map<string, number>();
      for (let lv = 1; lv <= 20; lv++) {
        try {
          const r = testDrive(content, cls.id, lv, lv >= cls.subclassLevel ? sub : undefined);
          for (const x of r.stuck)
            if (!/^Subclass|^.*Order: 0/.test(x) || sub) {
              const k = x.replace(/: \d.*$/, '');
              if (!stuck.has(k)) stuck.set(k, lv);
            }
          if (!(r.sheet.hp.value > 0 && r.sheet.ac.value > 0)) broken.push(`level ${lv}`);
        } catch (err) {
          broken.push(`level ${lv}: ${(err as Error).message}`);
        }
      }
      t(
        'Plays from level 1 to 20',
        !broken.length,
        broken.length ? broken.slice(0, 3).join('; ') : 'A test character was built at every level.',
      );
      t(
        'Every choice has something to pick',
        !stuck.size,
        stuck.size ? [...stuck].map(([k, lv]) => `${k} (from level ${lv})`).join(', ') : 'Yes, at every level.',
      );
    }
  }
  if (e.features) {
    const empty = e.features.filter((f) => !f.text.trim() && !f.choices?.length).map((f) => f.name);
    t('Every feature has a description', !empty.length, empty.join(', ') || 'Yes', true);
  }
  const spells = features.length
    ? [...((e.features ?? []) as Any[]), ...(kind === 'feat' ? [entry as Option] : [])].flatMap((f) =>
        (f.effects ?? []).flatMap((x) =>
          (x.type === 'spell' ? [x.spell] : x.type === 'spell-list' ? (x.spells ?? []) : []).filter(
            (s) => !content.spells[s],
          ),
        ),
      )
    : [];
  if (spells.length)
    t('Its spells', false, `Not in the library: ${[...new Set(spells)].map(spellTitle).join(', ')}`, true);
  if (kind === 'options') t('Options', (e.options?.length ?? 0) > 1, `${e.options?.length ?? 0} to pick from`);
  const counts: Report['counts'] = { auto: 0, partial: 0, manual: 0, text: 0 };
  for (const f of features) counts[f.status]++;
  return { features, tests, counts };
}
