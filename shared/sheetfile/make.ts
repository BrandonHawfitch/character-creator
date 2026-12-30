/**
 * Turns what a sheet says into a character of this app. A sheet has results and this app keeps decisions, so it works
 * back from one to the other. What doesn't fit is never made up: it is noted, for the player to look at.
 */
import { compute, LANGUAGES, picksFor, TOOLS } from '../engine.ts';
import { barred, inSchool, isFree } from '../picked.ts';
import { spellFinder } from '../spells.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  type Ability,
  type Character,
  type Content,
  type Edition,
  type Imported,
  newCharacter,
  type Sheet,
  SKILLS,
  type Slot,
} from '../types.ts';
import { uid } from '../util.ts';
import { isShield, isTwoHanded, needsHand, placeOf, wear } from '../worn.ts';
import { differences } from './compare.ts';
import { type Found, marksFrom, modOf, numberIn } from './found.ts';
import { findBackground, findClasses, findSpecies, findSubclass, itemMatcher, norm, readThing, Says } from './names.ts';

type Notes = Imported['notes'];
const andList = (a: string[]) => (a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const STANDARD = '15,14,13,12,10,8';
const COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

/** Which rules a sheet was made for, by its own words and by who knows its names. undefined: it could be either. */
export function editionOf(f: Found, content: Record<Edition, Content>): Edition | undefined {
  if (f.edition) return f.edition;
  const words = [
    f.classes,
    f.species,
    f.background,
    ...f.features,
    ...f.proficiencies,
    ...f.rest.map((r) => r.text),
  ].join('\n');
  if (/weapon mastery|\bPHB[- ]?2024\b|\b(PHB|DMG)'?24\b|2024 (rules|player)/i.test(words)) return '2024';
  if (/half-(elf|orc)|\b(mountain|hill) dwarf\b|\b(lightfoot|stout) halfling\b|variant human/i.test(f.species ?? ''))
    return '2014';
  // both have a wizard, but only one of them a School of Evocation. Who has a species or background says nothing: one
  // library may simply have more books in it than the other
  const names = (e: Edition) => {
    const ids = findClasses(f.classes ?? '', content[e]).found.map((k) => k.id);
    const subs = Object.values(content[e].subclasses).filter((x) => ids.includes(x.classId));
    const from = [...ids.map((id) => content[e].classes[id]), ...subs];
    return {
      any: ids.length > 0,
      all: new Map(
        from
          .flatMap((x) => x.features.map((y) => y.name))
          .concat(subs.map((x) => x.name))
          .map((n) => [norm(n), n]),
      ),
    };
  };
  const [old, now] = [names('2014'), names('2024')];
  if (!old.any || !now.any) return undefined;
  const says = new Says([f.classes, f.subclass, ...f.features, ...f.rest.map((r) => r.text)]);
  const only = (x: typeof old, y: typeof old) =>
    [...x.all].reduce((n, [k, name]) => n + (y.all.has(k) || !says.alone(name) ? 0 : k.includes(' ') ? 1 : 0.5), 0);
  const [a, b] = [only(old, now), only(now, old)];
  return a >= 1 && a > b * 2 ? '2014' : b >= 1 && b > a * 2 ? '2024' : undefined;
}

export function makeCharacter(f: Found, content: Content, who: { owner: string; id: string; file: string }): Character {
  const notes: Notes = [];
  const note = (kind: Notes[number]['kind'], text: string) => notes.push({ kind, text });
  const old = content.edition === '2014';
  let c = newCharacter(content.edition, who.owner, who.id);
  const build = (b: Partial<Character['build']>) => {
    c = { ...c, build: { ...c.build, ...b } };
  };
  const missing: string[] = [];
  c.name = (f.name ?? '').slice(0, 80);
  if (!c.name) missing.push('a name');

  // ---- who they are
  const line = [f.classes, f.subclass].filter(Boolean).join(' ');
  const species = f.species ?? (f.classes && findSpecies(f.classes, content).species ? f.classes : undefined);
  if (species) {
    const got = findSpecies(species, content);
    if (got.species) {
      build({ species: got.species, subspecies: got.subspecies });
      // more was said than the library knows about, such as a subrace it lacks
      if (!got.subspecies && f.species && Object.values(content.subspecies).some((x) => x.speciesId === got.species)) {
        const own = new Set(new Says([content.species[got.species].name]).parts);
        const extra = [...new Says([f.species]).parts].filter((p) => !own.has(p));
        if (extra.length && !content.species[got.species].subspeciesOptional)
          note(
            'unknown',
            `The sheet says “${f.species}”. The library has no such kind of ${content.species[got.species].name.toLowerCase()}.`,
          );
      }
    } else note('unknown', `The ${old ? 'race' : 'species'} “${species}” isn’t in the library.`);
  } else missing.push(old ? 'a race' : 'a species');
  if (f.background) {
    const id = findBackground(f.background, content);
    if (id) build({ background: id });
    else {
      const own = content.backgrounds.custom;
      if (own) build({ background: 'custom' });
      note(
        'unknown',
        `The background “${f.background}” isn’t in the library${own ? `, so it was entered as ${own.name}` : ''}.`,
      );
    }
  } else missing.push('a background');

  const { found: classes, unknown } = findClasses(f.classes ?? '', content);
  // a line such as "Level 5 Wood Elf Fighter" has more than classes in it
  const strangers = unknown.filter((u) => !findSpecies(u, content).species);
  if (strangers.length && f.classes) note('unknown', `The class “${andList(strangers)}” isn’t in the library.`);
  if (!f.classes) missing.push('a class');
  const total = f.level ?? (classes.length < 2 ? numberIn(/(\d+)\s*d\s*\d+/i.exec(f.hitDice ?? '')?.[1]) : undefined);
  for (const k of classes)
    if (k.level === undefined) {
      const others = classes.reduce((n, x) => n + (x === k ? 0 : (x.level ?? 1)), 0);
      if (total && total > others) k.level = Math.min(20, total - others);
      else {
        k.level = 1;
        note(
          'missing',
          `The sheet doesn’t say how many levels of ${content.classes[k.id].name} there are, so it has 1.`,
        );
      }
    }
  if (classes.length > 1) {
    // the first class is the one whose saving throws they have
    const marks = marksFrom(f);
    const own = classes.findIndex((k) => content.classes[k.id].saves.every((a) => marks[`save.${a}`]));
    if (own > 0) classes.unshift(...classes.splice(own, 1));
    const names = classes.map((k) => content.classes[k.id].name);
    note(
      'guess',
      `Levels were put in this order: ${andList(names)}. ${names[0]} first ${own >= 0 ? 'fits the saving throws' : 'is how the sheet lists them'}.`,
    );
  }
  const levels = classes.flatMap((k) => Array.from({ length: k.level! }, () => k.id)).slice(0, 20);
  build({ levels: levels.map((id, i) => ({ class: id, hp: i ? 'avg' : 'max' })) });

  // ---- every choice the sheet answers
  // a score that isn't there shows in the modifier next to it, or in the skills that use it
  const inferred = ABILITIES.filter((a) => {
    if (f.scores[a] !== undefined) return false;
    const same = Object.entries(SKILLS).flatMap(([id, s]) =>
      s.ability === a && f.skills[id] !== undefined ? [f.skills[id]] : [],
    );
    const low = Math.min(...same);
    const mod = f.mods[a] ?? (same.filter((n) => n === low).length > 1 ? low : undefined);
    if (mod === undefined || mod < -5 || mod > 10) return false;
    f.scores[a] = 10 + mod * 2;
    note(
      'missing',
      `The sheet has no ${ABILITY_NAMES[a]} score. ${f.mods[a] !== undefined ? 'Its modifier' : 'Its skills'} fit${f.mods[a] !== undefined ? 's' : ''} ${10 + mod * 2} or ${11 + mod * 2}, so it is ${10 + mod * 2} here.`,
    );
    return true;
  });
  const known = ABILITIES.filter((a) => f.scores[a] !== undefined);
  // until the increases are known, what is on the sheet decides which picks are allowed
  build({
    abilities: { method: 'manual', base: Object.fromEntries(ABILITIES.map((a) => [a, clamp(f.scores[a] ?? 10)])) },
  });
  const says = new Says([line, species, ...f.features, ...f.rest.map((r) => r.text)]);
  const marks = marksFrom(f);
  // "Giant" or "Horn" among the features is about something else
  const phrases = new Says(f.proficiencies.length ? f.proficiencies : f.rest.map((r) => r.text));
  const listed = (l: string) => {
    // "Vehicles (land)", "Land vehicles"
    const [, a, b] = /^(.*) \((.*)\)$/.exec(l) ?? [];
    return phrases.has(l) || (!!a && phrases.has(`${b} ${a}`));
  };
  const knows = new Set([...LANGUAGES, ...TOOLS].filter(listed));
  const find = spellFinder(content.spells);
  const unread: string[] = [];
  const spells = new Map<string, { prepared?: boolean }>();
  const addSpell = (name: string, prepared?: boolean, sure = true) => {
    const short = name.replace(/\s*[([](?:[^)\]]*)[)\]]|\s*[*†‡]+|\s+-\s+.*$/g, '').trim();
    if (short.length < 3) return;
    const id = find(short) ?? find(name);
    if (id) spells.set(id, { prepared: spells.get(id)?.prepared || prepared });
    else if (sure && /[a-z]{3}/i.test(short)) unread.push(short);
  };
  for (const s of f.spells) addSpell(s.name, s.prepared);
  for (const w of f.weapons) if (!itemMatcherOf(content)(w.name)) addSpell(w.name, undefined, false);
  if (!f.spells.length) {
    // a page without boxes: a spell is a line that is just its name
    const lines = f.rest.flatMap((r) => r.text.split(/\n|,/)).filter((x) => x.length < 45 && find(x.trim()));
    if (lines.length > 1) for (const x of lines) addSpell(x);
  }

  const set = (s: Slot, ids: string[]) => {
    if (ids.length) build({ choices: { ...c.build.choices, [s.key]: [...s.chosen, ...ids] } });
  };
  /** what the sheet names of all that could be picked here */
  const vague: Record<string, boolean> = {};
  const named = (slot: Slot, sheet: Sheet): string[] => {
    const taken = new Set(Object.values(c.build.choices).flat());
    if (slot.choice.kind === 'subclass') {
      const subs = Object.values(content.subclasses).filter((x) => x.classId === slot.classId);
      const own = classes.find((k) => k.id === slot.classId);
      const got = findSubclass(classes.length > 1 ? `${own?.text} ${f.subclass ?? ''}` : line, says, subs);
      return got ? [got.id] : [];
    }
    const isFeat = slot.choice.kind === 'asi' || slot.choice.kind === 'feat';
    if (slot.choice.kind === 'asi' && slot.chosen.length) return [];
    const at: Slot =
      slot.choice.kind === 'asi'
        ? { ...slot, choice: { ...slot.choice, kind: 'feat', from: 'general' }, count: 1, chosen: [] }
        : slot;
    // a choice between a feature and what may replace it: the feature's own name is on the sheet either way
    const always = new Set(sheet.features.map((x) => norm(x.feature.name)));
    const label = isFeat ? 'Feat' : slot.choice.label;
    const said = picksFor(at, c, content, sheet).filter((p) => says.has(p.name, label));
    // "Great Weapon Master" doesn't also say Weapon Master
    // and "Natural Explorer or Deft Explorer" is the question, not an answer
    const inside = (name: string) =>
      !says.alone(name, label) &&
      (` ${norm(slot.choice.label)} `.includes(` ${norm(name)} `) ||
        said.some((q) => norm(q.name) !== norm(name) && ` ${norm(q.name)} `.includes(` ${norm(name)} `)));
    return said
      .filter(
        (p) =>
          !p.locked &&
          !at.chosen.includes(p.id) &&
          // the same words can't answer two questions
          !taken.has(p.id) &&
          !taken.has(`feat:${p.id}`) &&
          !inside(p.name),
      )
      .sort((a, b) => Number(always.has(norm(a.name))) - Number(always.has(norm(b.name))))
      .slice(0, at.count - at.chosen.length)
      .map((p) => {
        if (ABILITIES.some((a) => ABILITY_NAMES[a] === p.name)) vague[slot.key] = true;
        return p;
      })
      .map((p) => (slot.choice.kind === 'asi' ? `feat:${p.id}` : p.id));
  };
  const settle = () => {
    for (let round = 0; round < 8; round++) {
      const before = JSON.stringify(c.build.choices);
      // one at a time: a subclass or feat brings choices of its own
      for (const kind of ['subclass', 'feat', 'asi', 'option', 'mastery'] as const) {
        let sheet = compute(c, content);
        for (const { key } of sheet.allSlots) {
          const slot = sheet.allSlots.find((x) => x.key === key);
          if (slot?.choice.kind !== kind || slot.choice.given || slot.complete) continue;
          const ids = named(slot, sheet);
          if (!ids.length) continue;
          set(slot, ids);
          // what is taken in one place is no longer free in another
          sheet = compute(c, content);
        }
      }
      // skills, languages and tools: the sheet says which there are, not where each comes from
      const open = (sheet: Sheet, kind: Slot['choice']['kind']) =>
        sheet.allSlots.filter((s) => s.choice.kind === kind && !s.choice.given && !s.complete);
      const share = (
        kind: 'skill' | 'expertise' | 'language' | 'tool',
        want: (s: Sheet, names: string[]) => string[],
      ) => {
        const sheet = compute(c, content);
        const slots = open(sheet, kind);
        if (!slots.length) return;
        const from = slots.map((s) =>
          picksFor(s, c, content, sheet)
            .filter((p) => !p.locked && !s.chosen.includes(p.id))
            .map((p) => p.id),
        );
        const got = assign(
          slots.map((s, i) => ({ room: s.count - s.chosen.length, from: new Set(from[i]) })),
          want(sheet, [...new Set(from.flat())]),
        );
        slots.forEach((s, i) => set(s, got[i]));
      };
      const skills = Object.keys(SKILLS);
      share('skill', (sheet) => skills.filter((s) => marks[`skill.${s}`] && sheet.skills[s].prof < 1));
      share('expertise', (sheet) => skills.filter((s) => marks[`skill.${s}`] === 'expert' && sheet.skills[s].prof < 2));
      // a setting has languages of its own, so go by what can be picked
      const spoken = (_: Sheet, names: string[]) => {
        const got = names.filter(listed);
        for (const l of got) knows.add(l);
        return got;
      };
      share('language', spoken);
      share('tool', spoken);
      if (JSON.stringify(c.build.choices) === before) break;
    }
  };
  settle();

  // ---- spells
  learn(c, content, spells, (x) => (c = x), note);
  if (unread.length)
    note(
      'unknown',
      `${unread.length > 1 ? 'These spells aren’t' : 'This spell isn’t'} in the library: ${andList(unread)}.`,
    );

  // ---- what they carry
  const lost = carry(
    f,
    content,
    (x) => (c = x),
    () => c,
  );
  if (lost.length)
    note(
      'unknown',
      `The library doesn’t have ${lost.length > 1 ? 'these items' : 'this item'}, so ${lost.length > 1 ? 'they are' : 'it is'} in the inventory by name only: ${andList(lost.slice(0, 40))}${lost.length > 40 ? ' and more' : ''}.`,
    );
  if (!c.inventory.length) missing.push('equipment');

  // ---- ability scores and hit points, worked back from the totals
  if (known.length < 6) {
    const left = ABILITIES.filter((a) => f.scores[a] === undefined);
    missing.push(left.length === 6 ? 'ability scores' : `a score for ${andList(left.map((a) => ABILITY_NAMES[a]))}`);
  }
  for (const a of known)
    if (f.mods[a] !== undefined && f.mods[a] !== modOf(f.scores[a]!))
      note(
        'left',
        `The sheet has ${ABILITY_NAMES[a]} ${f.scores[a]} with a modifier of ${sign(f.mods[a]!)}. A score of ${f.scores[a]} gives ${sign(modOf(f.scores[a]!))}, which is used here.`,
      );
  c = scores(c, content, f, note);
  dress(
    f,
    content,
    (x) => (c = x),
    () => c,
  );
  const hp = f.numbers.hp;
  if (hp === undefined) missing.push('hit points');
  else if (levels.length && known.length === 6) {
    const now = compute(c, content).hp.value;
    if (now !== hp) {
      const fit = roll(c, content, hp - now);
      if (fit) {
        c = fit;
        note('guess', `Hit points per level were set so that they add up to the sheet’s ${hp}.`);
      }
    }
  }
  if (f.numbers.ac === undefined) missing.push('an Armor Class');
  if (missing.length) notes.unshift({ kind: 'missing', text: `There was no readable value for ${andList(missing)}.` });

  // ---- words
  const text = (l: Found['rest']) =>
    l.map((x) => (l.length > 1 || x.label !== 'Appearance' ? `${x.label}: ${x.text}` : x.text)).join('\n') || undefined;
  c = {
    ...c,
    details: {
      ...(f.alignment ? { alignment: f.alignment.slice(0, 200) } : {}),
      ...(f.appearance.length ? { appearance: text(f.appearance) } : {}),
      ...(f.personality.length ? { personality: text(f.personality) } : {}),
      ...(f.backstory ? { backstory: f.backstory } : {}),
    },
    coins: { ...c.coins, ...f.coins },
  };
  const end = compute(c, content);
  const { hpNow, hpTemp } = f.numbers;
  c = {
    ...c,
    play: {
      ...c.play,
      hp: hpNow !== undefined && hpNow >= 0 && hpNow < end.hp.value && hp !== undefined && hpNow < hp ? hpNow : null,
      temp: Math.max(0, hpTemp ?? 0),
      inspiration: !!f.inspiration,
    },
  };

  const put: Record<string, number> = {};
  const say = (k: string, n: number | undefined) => {
    if (n !== undefined && Number.isFinite(n)) put[k] = n;
  };
  for (const k of ['ac', 'hp', 'initiative', 'speed', 'passive', 'prof'] as const) say(k, f.numbers[k]);
  for (const a of ABILITIES) {
    if (!inferred.includes(a)) say(`score.${a}`, f.scores[a]);
    say(`save.${a}`, f.saves[a]);
  }
  for (const [s, n] of Object.entries(f.skills)) say(`skill.${s}`, n);
  const casters = end.casters;
  f.casting.forEach((one, i) => {
    const k =
      casters.find((x) => one.class && new Says([one.class]).has(x.name)) ??
      casters.find(
        (x) => one.ability && ABILITY_NAMES[x.ability].toLowerCase().startsWith(one.ability.slice(0, 3).toLowerCase()),
      ) ??
      casters[i];
    if (!k) return;
    say(`dc.${k.id}`, one.dc);
    say(`spell-attack.${k.id}`, one.attack);
  });
  // what no words say, the numbers sometimes do: the one answer that brings this character closer to the sheet
  const trial = (x: Character) => {
    const y = {
      ...x,
      imported: { from: '', at: '', says: put, marks: Object.keys(marks), knows: [], notes: [], rest: [] },
    };
    return differences(y, compute(y, content)).length;
  };
  for (let round = 0; round < 6; round++) {
    const off = trial(c);
    if (!off) break;
    const sheet = compute(c, content);
    let found = false;
    for (const open of sheet.allSlots) {
      // "Wisdom" by itself may have been about another choice, so that answer isn't final
      const loose = open.count === 1 && open.chosen.length === 1 && !!vague[open.key];
      const slot = loose ? { ...open, chosen: [] } : open;
      if (slot.choice.kind !== 'option' || slot.choice.given || slot.count - slot.chosen.length !== 1) continue;
      const picks = picksFor(slot, c, content, sheet).filter((p) => !p.locked && !slot.chosen.includes(p.id));
      if (picks.length > 20) continue;
      const tries = picks
        .map((p) => ({
          p,
          n: trial({
            ...c,
            build: { ...c.build, choices: { ...c.build.choices, [slot.key]: [...slot.chosen, p.id] } },
          }),
        }))
        .sort((a, b) => a.n - b.n);
      if (!tries.length || tries[0].n >= off || tries[1]?.n === tries[0].n) continue;
      set(slot, [tries[0].p.id]);
      note(
        'guess',
        `${slot.choice.label}: ${tries[0].p.name} was picked, because it is the only one that fits the sheet’s numbers.`,
      );
      settle();
      found = true;
      break;
    }
    if (!found) break;
  }
  const rest = [
    ...f.features.map((t) => ({ label: 'Features', text: t })),
    ...f.proficiencies.map((t) => ({ label: 'Proficiencies', text: t })),
    ...(f.xp && numberIn(f.xp) ? [{ label: 'Experience points', text: f.xp }] : []),
    ...f.rest,
  ].map((r) => ({ label: r.label.slice(0, 200), text: r.text.slice(0, 60_000) }));
  return {
    ...c,
    imported: {
      from: who.file.slice(0, 200),
      at: new Date().toISOString(),
      says: put,
      ...(Object.keys(marks).length ? { marks: Object.keys(marks) } : {}),
      knows: [...knows],
      notes: notes.map((n) => ({ ...n, text: n.text.slice(0, 2000) })).slice(0, 200),
      rest: rest.slice(0, 200),
    },
  };
}
const clamp = (n: number) => Math.min(30, Math.max(1, Math.round(n)));
const sign = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

const matchers = new WeakMap<Content, ReturnType<typeof itemMatcher>>();
function itemMatcherOf(content: Content) {
  let m = matchers.get(content);
  if (!m) matchers.set(content, (m = itemMatcher(content)));
  return m;
}

/** Shares things out over places that each allow only some of them, so that as many as possible find one. */
export function assign(places: { room: number; from: Set<string> }[], want: string[]): string[][] {
  const at: string[][] = places.map(() => []);
  const seat = (x: string, tried: Set<number>): boolean => {
    for (let i = 0; i < places.length; i++) {
      if (tried.has(i) || !places[i].from.has(x)) continue;
      tried.add(i);
      if (at[i].length < places[i].room) {
        at[i].push(x);
        return true;
      }
      for (const y of [...at[i]])
        if (seat(y, tried)) {
          at[i] = [...at[i].filter((z) => z !== y), x];
          return true;
        }
    }
    return false;
  };
  for (const x of want) seat(x, new Set());
  return at;
}

function learn(
  start: Character,
  content: Content,
  spells: Map<string, { prepared?: boolean }>,
  save: (c: Character) => void,
  note: (kind: Notes[number]['kind'], text: string) => void,
) {
  let c = start;
  if (!spells.size) return;
  const marked = [...spells.values()].some((s) => s.prepared);
  const by = (id: string) => content.spells[id];
  const left = new Set(
    [...spells.keys()].sort((a, b) => by(a).level - by(b).level || by(a).name.localeCompare(by(b).name)),
  );
  let sheet = compute(c, content);
  const casters = () => sheet.casters;
  for (const g of sheet.granted) left.delete(g.spell);

  /** every place a spell can go: choices such as a high elf's cantrip, and what each class learns */
  const share = (book: boolean) => {
    const slots = sheet.allSlots.filter(
      (s) => s.choice.kind === 'spell' && !s.choice.given && !s.complete && !!s.choice.book === book,
    );
    const places = slots.map((s) => ({
      room: s.count - s.chosen.length,
      from: new Set(
        picksFor(s, c, content, sheet)
          .filter((p) => !p.locked)
          .map((p) => p.id),
      ),
      put: (ids: string[]) => {
        c = { ...c, build: { ...c.build, choices: { ...c.build.choices, [s.key]: [...s.chosen, ...ids] } } };
      },
    }));
    for (const k of book ? [] : casters()) {
      const mine = () => c.spells[k.id] ?? { known: [], prepared: [] };
      const fits = (test: (id: string) => boolean) =>
        new Set([...left].filter((id) => !barred(by(id), k) && !isFree(id, k, sheet, content) && test(id)));
      const know = (ids: string[]) => {
        c = { ...c, spells: { ...c.spells, [k.id]: { ...mine(), known: [...mine().known, ...ids] } } };
      };
      places.push({ room: k.cantrips, from: fits((id) => !by(id).level), put: know });
      const leveled = (id: string) => by(id).level > 0;
      if (k.mode === 'spellbook')
        places.push({
          room: 1000,
          from: fits(leveled),
          put: (ids) => {
            know(ids);
            const on = ids.filter((id) => spells.get(id)!.prepared).slice(0, k.count);
            c = { ...c, spells: { ...c.spells, [k.id]: { ...mine(), prepared: on } } };
          },
        });
      else {
        // most from the class's own schools, and a few from any
        const free = k.limit ? Math.min(k.count, k.limit.free) : 0;
        const put = (ids: string[]) => {
          if (k.mode === 'known') know(ids);
          else c = { ...c, spells: { ...c.spells, [k.id]: { ...mine(), prepared: [...mine().prepared, ...ids] } } };
        };
        // where spells are marked, only those are ready
        const ready = (id: string) => leveled(id) && (k.mode === 'known' || !marked || !!spells.get(id)!.prepared);
        places.push({ room: k.count - free, from: fits((id) => ready(id) && inSchool(by(id), k)), put });
        if (free) places.push({ room: free, from: fits(ready), put });
      }
    }
    const got = assign(places, [...left]);
    got.forEach((ids, i) => {
      if (ids.length) places[i].put(ids);
      for (const id of ids) left.delete(id);
    });
    sheet = compute(c, content);
  };
  share(false);
  share(true);
  // someone who can prepare any spell of their class loses nothing by a list without marks
  const whole = casters().filter((k) => k.mode === 'prepared');
  const loose = [...left].filter((id) => whole.some((k) => by(id).level && !barred(by(id), k)));
  for (const id of loose) left.delete(id);
  const names = (l: string[]) => andList(l.map((x) => by(x).name));
  if (loose.length)
    note(
      'left',
      marked
        ? `Not marked as prepared on the sheet, so they aren’t here either: ${names(loose)}.`
        : `The sheet lists more spells than can be prepared and doesn’t say which are. These were left out: ${names(loose)}.`,
    );
  if (casters().some((k) => k.mode === 'spellbook') && !marked)
    note('left', 'The sheet doesn’t say which spells in the book are prepared.');
  if (left.size) {
    const none = !casters().length;
    note(
      'left',
      none
        ? `This character can’t cast spells here, so these were left out: ${names([...left])}.`
        : `These spells don’t fit this character’s classes and levels, or there are more than the rules allow. They were left out: ${names([...left])}.`,
    );
  }
  save(c);
}

/** Fills the inventory. Gives back what the library doesn't have. */
function carry(f: Found, content: Content, save: (c: Character) => void, now: () => Character): string[] {
  const find = itemMatcherOf(content);
  const lost: string[] = [];
  const inventory: Character['inventory'] = [];
  const coins = { ...now().coins };
  /** so far only named in the list of attuned items */
  const bound = new Set<string>();
  const add = (raw: string, more: { qty?: number; attuned?: boolean } = {}) => {
    const money = /^\W*(\d[\d,]*)\s*(cp|sp|ep|gp|pp)\W*$/i.exec(raw);
    if (money) {
      coins[money[2].toLowerCase() as keyof typeof coins] += Number(money[1].replace(/,/g, ''));
      return;
    }
    const t = readThing(raw);
    if (!t) return;
    const got = find(t.name);
    const qty = Math.min(100_000, Math.max(1, more.qty ?? t.qty));
    const attuned = more.attuned || t.attuned;
    const same = inventory.find((e) =>
      got
        ? e.item === got.item.id && (e.bonus ?? 0) === (t.bonus ?? 0)
        : e.name?.toLowerCase() === t.name.toLowerCase(),
    );
    if (same) {
      // listed twice, such as under the attuned items as well
      if (more.attuned) same.attuned = true;
      else if (!bound.delete(same.id)) same.qty += qty;
      else same.qty = qty;
      return;
    }
    if (!got) lost.push(t.name);
    const id = uid();
    if (more.attuned) bound.add(id);
    inventory.push({
      id,
      ...(got ? { item: got.item.id } : { name: `${t.bonus ? `+${t.bonus} ` : ''}${t.name}`.slice(0, 500) }),
      qty,
      ...(got?.base ? { base: got.base.id } : {}),
      ...(t.bonus && got && got.item.kind !== 'magic' ? { bonus: t.bonus } : {}),
      ...(attuned && (!got || got.item.attunement) ? { attuned: true } : {}),
    });
  };
  const prose: string[] = [];
  for (const i of f.items) add(i.name, { qty: i.qty, attuned: i.attuned });
  for (const text of f.gear)
    for (const line of text.split('\n')) {
      const parts = line
        .split(/[,;•](?![^(]*\))|(?<=[a-z)])\.\s+(?=[A-Z0-9])/)
        .map((x) => x.trim())
        .filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        let p = parts[i];
        // "Clothes, common" is one thing
        const both = parts[i + 1] ? `${p}, ${parts[i + 1]}` : '';
        if (both && find(readThing(both)?.name ?? '', true)) {
          p = both;
          i++;
        }
        // "quiver with 20 arrows", "a dagger and a shield"
        const quiver = /^(.*?\bquiver)\s+(?:with|of|containing)\s+(.+)$/i.exec(p);
        const and = p.split(/\s+and\s+/i);
        if (quiver) [quiver[1], quiver[2]].forEach((x) => add(x));
        else if (and.length > 1 && !find(readThing(p)?.name ?? '') && and.some((x) => find(readThing(x)?.name ?? '')))
          and.forEach((x) => add(x));
        else if (p.length < 80) add(p);
        else prose.push(p);
      }
    }
  if (!f.items.length && !f.gear.length)
    // a page without boxes: what is only the name of a thing
    // "Armor: light, shield" is what they can use, not what they have
    for (const p of f.rest
      .flatMap((r) => r.text.split('\n'))
      .filter((l) => !/^\W*(armou?r|weapons?|tools?|languages?|(other )?proficienc\w*)[^:,]*:/i.test(l))
      .flatMap((l) => l.split(','))) {
      const t = p.length < 60 ? readThing(p) : undefined;
      // a Shield is only a spell for those who cast it
      const spell =
        spellFinder(content.spells)(p) && !(norm(p) === 'shield' && !/wizard|sorcerer/i.test(f.classes ?? ''));
      if (t && find(t.name) && !spell) add(p);
    }
  // attacks are often the only place a weapon is written
  for (const w of f.weapons) {
    const t = readThing(w.name);
    const got = t && find(t.name);
    if (!t || !got || !(got.item.weapon || got.base) || inventory.some((e) => e.item === got.item.id)) continue;
    inventory.push({
      id: uid(),
      item: got.item.id,
      qty: 1,
      ...(got.base ? { base: got.base.id } : {}),
      ...(t.bonus && got.item.kind !== 'magic' ? { bonus: t.bonus } : {}),
    });
  }
  if (prose.length) f.rest.push({ label: 'Equipment', text: prose.join('\n') });
  save({ ...now(), inventory, coins });
  return [...new Set(lost)];
}

/** Puts on what makes the sheet's Armor Class come out right, and takes the weapons in hand that it has attacks for. */
function dress(f: Found, content: Content, save: (c: Character) => void, now: () => Character) {
  const c = now();
  const item = (e: Character['inventory'][number]) => content.items[e.item ?? ''];
  const worn = (e: Character['inventory'][number]) => {
    const i = item(e);
    return i?.kind === 'magic' && !!placeOf(i) && !needsHand(i) && !i.armor;
  };
  const isArmor = (e: Character['inventory'][number]) =>
    placeOf(item(e)) === 'armor' ||
    (!!e.base && !!content.items[e.base]?.armor && content.items[e.base]?.kind === 'armor');
  const magic = c.inventory.filter(worn);
  const armors = c.inventory.filter(isArmor);
  const shields = c.inventory.filter((e) => isShield(item(e)) || content.items[e.base ?? '']?.kind === 'shield');
  const find = itemMatcherOf(content);
  const arms = f.weapons.flatMap((w) => {
    const got = find(readThing(w.name)?.name ?? '');
    return c.inventory.filter((e) => got && e.item === got.item.id);
  });
  const weapons = [
    ...new Set([...arms, ...(arms.length ? [] : c.inventory.filter((e) => item(e)?.kind === 'weapon').slice(0, 1))]),
  ];
  const two = !!weapons.length && isTwoHanded(item(weapons[0]));
  let best: { c: Character; off: number } | undefined;
  const target = f.numbers.ac;
  const limit = compute(c, content).attunement;
  for (const wearing of magic.length ? [true, false] : [false])
    for (const armor of [...armors, undefined])
      for (const shield of [...shields, undefined]) {
        if (best && best.off === 0) break;
        let x = c;
        const on = (e: Character['inventory'][number], spot?: Parameters<typeof wear>[3]) =>
          (x = wear(x, content, e.id, spot).c);
        if (wearing) {
          let bound = x.inventory.filter((e) => e.attuned).length;
          for (const e of magic) {
            const need = item(e)?.attunement;
            if (need && !e.attuned && bound >= limit) continue;
            on(e);
            if (need && !e.attuned) {
              bound++;
              x = { ...x, inventory: x.inventory.map((y) => (y.id === e.id ? { ...y, attuned: true } : y)) };
            }
          }
        }
        if (armor) on(armor);
        if (shield) on(shield);
        weapons.forEach((w, i) => on(w, i || (shield && two) ? 'belt' : undefined));
        const ac = compute(x, content).ac.value;
        // no number to go by: as well protected as they can be
        const off = target === undefined ? 100 - ac : Math.abs(ac - target);
        if (!best || off < best.off) best = { c: x, off };
      }
  if (best) save(best.c);
}

/** Hit points rolled at each level, so that the total goes up or down by this much. undefined if no rolls could. */
function roll(c: Character, content: Content, by: number): Character | undefined {
  const levels = c.build.levels.map((l, i) => {
    const die = content.classes[l.class].hitDie;
    return { ...l, die, n: i ? Math.floor(die / 2) + 1 : die, first: !i };
  });
  let left = by;
  while (left) {
    let moved = false;
    for (const l of levels) {
      if (!left || l.first || (left > 0 ? l.n >= l.die : l.n <= 1)) continue;
      l.n += Math.sign(left);
      left -= Math.sign(left);
      moved = true;
    }
    if (!moved) return undefined;
  }
  return {
    ...c,
    build: {
      ...c.build,
      levels: levels.map((l) => ({
        class: l.class,
        hp: l.first ? 'max' : l.n === Math.floor(l.die / 2) + 1 ? 'avg' : l.n,
      })),
    },
  };
}

type Six = number[];
/**
 * Finds the scores before increases. The sheet only has the totals, and there are many ways to get there: the one that
 * starts from the usual numbers is almost always right.
 */
function scores(
  c: Character,
  content: Content,
  f: Found,
  note: (k: Notes[number]['kind'], t: string) => void,
): Character {
  const with_ = (base: Partial<Record<Ability, number>>, choices = c.build.choices): Character => ({
    ...c,
    build: { ...c.build, choices, abilities: { method: 'manual', base } },
  });
  const flat = (n: number) => compute(with_(Object.fromEntries(ABILITIES.map((a) => [a, n]))), content);
  const [ten, twelve] = [flat(10), flat(12)];
  const plus = ABILITIES.map((a) => ten.scores[a].value - 10);
  // an item that sets a score hides what is under it
  const hidden = ABILITIES.map((a) => ten.scores[a].value === twelve.scores[a].value);
  const goal = ABILITIES.map((a, i) =>
    f.scores[a] === undefined ? undefined : hidden[i] ? 10 : f.scores[a]! - plus[i],
  );
  if (goal.some((g) => g === undefined))
    return with_(
      Object.fromEntries(ABILITIES.flatMap((a, i) => (goal[i] === undefined ? [] : [[a, clamp(goal[i]!)]]))),
    );
  const target = goal as Six;
  const asi = ten.allSlots.filter((s) => s.choice.kind === 'asi' && !s.complete && !s.chosen.length);
  const free = ten.allSlots.filter((s) => s.choice.kind === 'ability' && !s.choice.given && !s.complete);
  type Way = { inc: Six; picks: string[][] };
  let ways: Way[] = [{ inc: [0, 0, 0, 0, 0, 0], picks: [] }];
  for (const s of free) {
    const from = picksFor(s, c, content, ten)
      .filter((p) => !p.locked)
      .map((p) => ABILITIES.indexOf(p.id as Ability));
    const amount = s.choice.amount ?? 1;
    const sets: number[][] = [];
    const walk = (at: number, got: number[]) => {
      if (got.length === s.count - s.chosen.length) return void sets.push(got);
      for (let i = at; i < from.length; i++) {
        if (s.choice.repeat && got.filter((x) => x === from[i]).length >= 2) continue;
        walk(s.choice.repeat ? i : i + 1, [...got, from[i]]);
      }
    };
    walk(0, []);
    if (!sets.length || ways.length * sets.length > 5000) continue;
    ways = ways.flatMap((w) =>
      sets.map((g) => {
        const inc = [...w.inc];
        for (const x of g) inc[x] += amount;
        return { inc, picks: [...w.picks, [s.key, ...g.map((x) => ABILITIES[x])]] };
      }),
    );
  }
  const rate = (inc: Six): number => {
    let n = 0;
    let cost = 0;
    let bought = true;
    const base = target.map((t, i) => t - inc[i]);
    for (let i = 0; i < 6; i++) {
      const b = base[i];
      if (hidden[i]) {
        if (inc[i]) n -= 50;
        continue;
      }
      if (b < 3) n -= (3 - b) * 60;
      if (b > 18) n -= (b - 18) * 40;
      if (b < 8 || b > 15) bought = false;
      cost += COST[b] ?? 99;
      if (b > 15) n -= (b - 15) * 3;
      if (b < 8) n -= (8 - b) * 3;
      // increases mostly go where the score ends up high
      n += inc[i] * target[i] * 0.05;
    }
    if ([...base].sort((x, y) => y - x).join() === STANDARD) n += 100;
    else if (bought && cost === 27) n += 80;
    else if (bought && cost < 27) n += 30;
    return n;
  };
  let best = { n: -Infinity, way: ways[0], asi: [0, 0, 0, 0, 0, 0] as Six };
  const points = asi.length * 2;
  const spread: Six = [0, 0, 0, 0, 0, 0];
  const walk = (at: number, left: number) => {
    if (at === 5) {
      spread[5] = left;
      for (const way of ways) {
        const n = rate(way.inc.map((x, i) => x + spread[i]));
        if (n > best.n) best = { n, way, asi: [...spread] };
      }
      return;
    }
    // no score starts below 3
    const most = Math.min(left, Math.max(0, target[at] - 3));
    for (let x = 0; x <= most; x++) {
      spread[at] = x;
      walk(at + 1, left - x);
    }
    spread[at] = 0;
  };
  walk(0, points);
  const choices = { ...c.build.choices };
  for (const [key, ...ids] of best.way.picks) if (ids.length) choices[key] = [...(choices[key] ?? []), ...ids];
  const each = best.asi.flatMap((n, i) => Array.from({ length: n }, () => ABILITIES[i]));
  asi.forEach((s, i) => (choices[s.key] = each.slice(i * 2, i * 2 + 2)));
  const base = Object.fromEntries(
    ABILITIES.map((a, i) => [a, clamp(target[i] - best.way.inc[i] - best.asi[i])]),
  ) as Record<Ability, number>;
  const list = Object.values(base).sort((x, y) => y - x);
  const cost = list.reduce((n, b) => n + (COST[b] ?? 99), 0);
  if (asi.length || best.way.picks.length)
    note(
      'guess',
      `The sheet has the final ability scores, not where increases went. This starts from ${ABILITIES.map((a) => `${ABILITY_NAMES[a].slice(0, 3)} ${base[a]}`).join(', ')}${asi.length ? `, and counts ${asi.length > 1 ? `all ${asi.length} Ability Score Improvements` : 'the Ability Score Improvement'} as raised scores. Change that if one was a feat` : ''}.`,
    );
  const done = with_(base, choices);
  done.build.abilities.method = list.join() === STANDARD ? 'array' : cost <= 27 ? 'points' : 'manual';
  return done;
}
