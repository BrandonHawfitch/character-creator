/** Which spells can be picked, and what is said about picks that don't fit. */
import { describe, expect, it } from 'vitest';
import { fillAll, spellsFor } from '../shared/assist/suggest.ts';
import { movesOf, relink, touches } from '../shared/connect.ts';
import { compute, mergePacks, picksFor } from '../shared/engine.ts';
import { allow, barred, inSchool, misfits, tally } from '../shared/picked.ts';
import { checkCharacter } from '../shared/schema.ts';
import { schoolLimit, spellFinder, spellPicks } from '../shared/spells.ts';
import { PACK_LISTS, type Character, type Content, type Pack, type Subclass } from '../shared/types.ts';
import { c14, c24, make } from './helpers.ts';

const asPack = (k: Content): Pack =>
  ({
    format: 'loreforge.pack',
    version: 1,
    id: 'srd',
    name: 'S',
    edition: k.edition,
    ...Object.fromEntries(
      Object.entries(k)
        .filter(([, v]) => typeof v === 'object')
        .map(([key, v]) => [key, Object.values(v as object)]),
    ),
  }) as Pack;
const EMPTY = Object.fromEntries(PACK_LISTS.map((l) => [l, undefined]));
const third = { ability: 'int', progression: 'third', mode: 'known', list: 'wizard' } as const;
const COUNT = 'step(classLevel, 3,3, 4,4, 7,5, 8,6, 10,7, 11,8, 13,9, 14,10, 16,11, 19,12, 20,13)';
const sub = (id: string, classId: string, x: Partial<Subclass>, edition: '2014' | '2024' = '2014') =>
  mergePacks(edition, [
    asPack(edition === '2014' ? c14 : c24),
    {
      format: 'loreforge.pack',
      version: 1,
      id: 'mine',
      name: 'Mine',
      edition,
      subclasses: [{ id, name: id, classId, text: '', features: [], ...x }],
    },
  ]);
const trickster = (edition: '2014' | '2024' = '2014') =>
  sub(
    'arcane-trickster',
    'rogue',
    { spellcasting: { ...third, cantrips: 'step(classLevel, 3,3, 10,4)', count: COUNT } },
    edition,
  );
const knight = sub('eldritch-knight', 'fighter', {
  spellcasting: { ...third, cantrips: 'step(classLevel, 3,2, 10,3)', count: COUNT },
});
const rogue = (level: number, spells: string[] = [], more: Partial<Character> = {}): Character => ({
  ...make('2014', 'rogue', level, [8, 16, 14, 15, 12, 10], {
    choices: { 'rogue/subclass': ['arcane-trickster'] },
  }),
  spells: { rogue: { known: spells, prepared: [] } },
  ...more,
});
const one = (c: Character, k: Content) => {
  const s = compute(c, k);
  return { s, k: s.casters[0], n: tally(c, s.casters[0], s, k) };
};

describe('a class that learns from two schools', () => {
  const lib = trickster();
  it('has only so many picks from any school, level by level', () => {
    const free = Array.from({ length: 18 }, (_, i) => one(rogue(i + 3), lib).k.limit?.free);
    expect(free).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4]);
    expect(one(rogue(3), lib).k.limit?.schools).toEqual(['Enchantment', 'Illusion']);
    const ek = compute(
      make('2014', 'fighter', 14, [16, 14, 14, 14, 10, 10], { choices: { 'fighter/subclass': ['eldritch-knight'] } }),
      knight,
    ).casters[0];
    expect(ek.limit).toEqual({ schools: ['Abjuration', 'Evocation'], free: 3 });
  });
  it('mage hand comes on its own, and doesn’t use up a cantrip', () => {
    const { s, k } = one(rogue(3), lib);
    expect(s.granted.map((g) => g.spell)).toContain('mage-hand');
    expect(k.cantrips).toBe(2);
    const old = one(rogue(3, ['mage-hand', 'light', 'fire-bolt']), lib);
    expect(old.n.cantrips).toBe(2);
    expect(misfits(rogue(3, ['mage-hand', 'light', 'fire-bolt']), old.s, lib)).toEqual([]);
  });
  it('the 2024 one may learn any wizard spell', () => {
    const c = make('2024', 'rogue', 9, [8, 16, 14, 15, 12, 10], {
      choices: { 'rogue/subclass': ['arcane-trickster'] },
    });
    expect(compute(c, trickster('2024')).casters[0].limit).toBeUndefined();
  });
  it('holds for a copy the DM changed earlier, unless they want no limit', () => {
    const own = (x: object) => {
      const spellcasting = { ...third, cantrips: '3', count: COUNT, ...x };
      const mine = { id: 'arcane-trickster', name: 'Mine', classId: 'rogue', text: '', features: [], spellcasting };
      return mergePacks('2014', [
        asPack(c14),
        { ...asPack(c14), id: 'homebrew-2014', ...EMPTY, subclasses: [mine] } as Pack,
      ]);
    };
    expect(one(rogue(3), own({})).k.limit?.free).toBe(1);
    expect(one(rogue(3), own({ limit: { schools: [], free: '0' } })).k.limit).toBeUndefined();
  });
  it('says which picks are too many, and takes nothing away', () => {
    const c = rogue(3, ['charm-person', 'shield', 'magic-missile']);
    const before = structuredClone(c);
    const { s, k, n } = one(c, lib);
    expect(n.others).toEqual(['shield', 'magic-missile']);
    const found = misfits(c, s, lib);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ step: 'spells', where: 'rogue', spells: ['shield', 'magic-missile'] });
    expect(found[0].text).toMatch(/only 1 may be: Shield and Magic Missile\. Swap 1 of them/);
    expect(c).toEqual(before);
    expect(k.id).toBe('rogue');
    // the same picks are fine once 8th level allows a second
    const later = rogue(8, ['charm-person', 'shield', 'magic-missile']);
    expect(misfits(later, one(later, lib).s, lib)).toEqual([]);
  });
  it('what the DM allows isn’t brought up again, but still counts', () => {
    const c = allow(rogue(3, ['charm-person', 'shield', 'magic-missile']), 'rogue', 'shield');
    const { s, n } = one(c, lib);
    expect(misfits(c, s, lib)).toEqual([]);
    expect(n.spells).toBe(3);
    expect(checkCharacter(c).allowed).toEqual(['rogue/shield']);
    expect(allow(c, 'rogue', 'shield', false).allowed).toBeUndefined();
  });
  it('suggestions keep to it as well', () => {
    for (const level of [3, 7, 8, 14, 20]) {
      const c = rogue(level);
      const { s, k } = one(c, lib);
      const got = spellsFor(k, c, lib, s);
      const next = { ...c, spells: { rogue: { known: got.known, prepared: got.prepared } } };
      expect(misfits(next, compute(next, lib), lib), `level ${level}`).toEqual([]);
      expect(tally(next, k, s, lib).spells).toBe(k.count);
    }
  });
});

describe('picks that don’t fit', () => {
  const wiz = (known: string[], prepared: string[] = [], level = 3) => ({
    ...make('2014', 'wizard', level, [8, 14, 14, 16, 12, 10]),
    spells: { wizard: { known, prepared } },
  });
  const say = (c: Character, k = c14) => misfits(c, compute(c, k), k).map((m) => m.text);
  it('names the reason', () => {
    expect(say(wiz(['cure-wounds']))).toEqual(['Cure Wounds: not on the wizard spell list.']);
    expect(say(wiz(['fireball']))).toEqual(['Fireball: level 3, and you can cast up to level 2.']);
    expect(say(wiz(['no-such-spell']))).toEqual(['No Such Spell: no longer in the library.']);
    expect(say(wiz(['light', 'fire-bolt', 'mage-hand', 'message']))).toEqual([
      'You have 4 cantrips, and may have 3. Drop 1.',
    ]);
    expect(say(wiz(['shield', 'magic-missile']))).toEqual([]);
  });
  it('spells a feature gives aren’t held against anyone', () => {
    const c = make('2014', 'cleric', 5, [10, 12, 14, 8, 16, 10], {
      choices: { 'cleric/subclass': ['life-domain'] },
    });
    const s = compute(c, c14);
    const given = s.granted.filter((g) => g.classId === 'cleric' && c14.spells[g.spell].level > 0).map((g) => g.spell);
    expect(given.length).toBeGreaterThan(3);
    c.spells = { cleric: { known: [], prepared: given } };
    expect(tally(c, s.casters[0], s, c14).spells).toBe(0);
    expect(misfits(c, compute(c, c14), c14)).toEqual([]);
  });
  it('a pick in a choice is looked at too', () => {
    const c = make('2014', 'bard', 10, [8, 14, 14, 10, 12, 16], {
      choices: { 'bard/magical-secrets-10': ['fireball', 'wish'] },
    });
    const m = misfits(c, compute(c, c14), c14);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ step: 'class', spells: ['wish'] });
    expect(misfits(allow(c, 'bard/magical-secrets-10', 'wish'), compute(c, c14), c14)).toEqual([]);
  });
  it('an update says which spells to choose again', () => {
    const before = sub('arcane-trickster', 'rogue', {
      spellcasting: { ...third, cantrips: '3', count: COUNT, limit: { schools: ['Illusion'], free: '20' } },
    });
    const c = rogue(3, ['shield', 'magic-missile', 'charm-person']);
    const was = JSON.stringify(c);
    const after = trickster();
    const t = touches(c, before, after, movesOf(before, after));
    expect(t?.open).toEqual(['Shield again (Rogue)', 'Magic Missile again (Rogue)']);
    expect(JSON.stringify(c)).toBe(was);
  });
  it('a house rule follows a spell that is renamed', () => {
    const c = allow(rogue(3, ['shield']), 'rogue', 'shield');
    const lib = trickster();
    const mv = { spells: new Map([['shield', 'aegis']]) };
    expect(relink(c, lib, lib, mv).allowed).toEqual(['rogue/aegis']);
    const pinned = { ...c, quick: { pins: ['std:Dodge', 'spell:shield'], only: true as const } };
    expect(relink(pinned, lib, lib, mv).quick).toEqual({ pins: ['std:Dodge', 'spell:aegis'], only: true });
  });
});

describe('the numbers in the rules', () => {
  // levels 1 to 20, as printed
  const full = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 9, 9];
  const half = [0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5];
  const known: Record<string, { cantrips: number[]; count?: number[]; max: number[] }> = {
    bard: {
      cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      // Magical Secrets are asked for on their own: two each at 10th, 14th and 18th level
      count: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22].map(
        (n, i) => n - (i >= 17 ? 6 : i >= 13 ? 4 : i >= 9 ? 2 : 0),
      ),
      max: full,
    },
    sorcerer: {
      cantrips: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
      count: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
      max: full,
    },
    warlock: {
      cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      count: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
      max: full.map((n) => Math.min(5, n)),
    },
    ranger: {
      cantrips: Array(20).fill(0),
      count: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
      max: half,
    },
    cleric: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], max: full },
    druid: { cantrips: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4], max: full },
    wizard: { cantrips: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], max: full },
    paladin: { cantrips: Array(20).fill(0), max: half },
  };
  it.each(Object.keys(known))('%s, 1st to 20th level', (id) => {
    const at = Array.from({ length: 20 }, (_, i) =>
      compute(make('2014', id, i + 1, [14, 14, 14, 14, 14, 14]), c14).casters.find((k) => k.id === id),
    );
    expect(at.map((k) => k?.cantrips ?? 0)).toEqual(known[id].cantrips);
    expect(at.map((k) => k?.maxSpellLevel ?? 0)).toEqual(known[id].max);
    if (known[id].count) expect(at.map((k) => k?.count ?? 0)).toEqual(known[id].count);
  });
  it('a third caster, 3rd to 20th level', () => {
    const at = Array.from({ length: 18 }, (_, i) => one(rogue(i + 3), trickster()).k);
    expect(at.map((k) => k.count)).toEqual([3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13]);
    expect(at.map((k) => k.maxSpellLevel)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4]);
  });
});

describe('every class, start to finish', () => {
  it.each([c14, c24])('can choose all its spells, and none that don’t fit ($edition)', (k) => {
    for (const cls of Object.keys(k.classes))
      for (const level of [1, 3, 5, 9, 11, 17, 20]) {
        const c = fillAll(make(k.edition, cls, level, [15, 14, 13, 14, 14, 14]), k);
        const s = compute(c, k);
        const what = `${k.edition} ${cls} ${level}`;
        expect(misfits(c, s, k), what).toEqual([]);
        for (const x of s.casters) {
          const n = tally(c, x, s, k);
          expect([n.cantrips, n.spells], what).toEqual([x.cantrips, x.count]);
          for (const id of c.spells[x.id].known) expect(barred(k.spells[id], x), `${what} ${id}`).toBe('');
        }
        // a choice never offers what the check would then object to
        for (const slot of s.allSlots.filter((y) => y.choice.kind === 'spell'))
          for (const p of picksFor(slot, c, k, s)) expect(k.spells[p.id], `${slot.key} ${p.id}`).toBeTruthy();
      }
  });
  it('a wizard’s mastered and signature spells come from the book', () => {
    const c = {
      ...make('2014', 'wizard', 20, [8, 14, 14, 20, 12, 10]),
      spells: { wizard: { known: ['light', 'shield', 'misty-step', 'fireball', 'haste'], prepared: [] } },
    };
    const s = compute(c, c14);
    const ids = (key: string) =>
      picksFor(
        s.allSlots.find((x) => x.key === key)!,
        c,
        c14,
        s,
      ).map((p) => p.id);
    expect(ids('wizard/mastery-1')).toEqual(['shield']);
    expect(ids('wizard/mastery-2')).toEqual(['misty-step']);
    expect(ids('wizard/signature').sort()).toEqual(['fireball', 'haste']);
  });
  it('Magical Secrets can be a cantrip', () => {
    const c = make('2014', 'bard', 10, [8, 14, 14, 10, 12, 16]);
    const s = compute(c, c14);
    const ids = picksFor(
      s.allSlots.find((x) => x.key === 'bard/magical-secrets-10')!,
      c,
      c14,
      s,
    ).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['fire-bolt', 'fireball']));
    expect(ids).not.toContain('disintegrate');
  });
});

describe('reading picks from text', () => {
  const find = spellFinder(c14.spells);
  const picks = (t: string, name = 'A Feature') =>
    spellPicks(name, t, find).map((c) => [c.id, c.count, String(c.from ?? ''), c.spellLevel]);
  it('knows the usual wordings', () => {
    expect(picks('You learn one druid cantrip of your choice.')).toEqual([['cantrip-druid', '1', 'druid', 0]]);
    expect(picks('You gain two wizard cantrips of your choice.')).toEqual([['cantrip-wizard', '2', 'wizard', 0]]);
    expect(picks('You learn either the druidcraft or the prestidigitation cantrip.')).toEqual([
      ['which-cantrip', '1', '', undefined],
    ]);
    expect(picks('You learn two cantrips of your choice from the sorcerer spell list.')).toEqual([
      ['cantrip-sorcerer', '2', 'sorcerer', 0],
    ]);
  });
  it('and asks for nothing where a table counts them, or nothing is learned', () => {
    expect(picks('You learn two cantrips of your choice from the wizard spell list.', 'Spellcasting')).toEqual([]);
    expect(picks('Choose a warlock cantrip with an attack roll: hits push the target.')).toEqual([]);
    expect(picks('When you cast a wizard cantrip, you can move 5 feet.')).toEqual([]);
  });
  it('reads which schools a class is held to', () => {
    const l = schoolLimit(
      'The spells you learn must be from the enchantment and illusion schools, except one at each of 3rd, 8th, 14th and 20th level, which can be from any school.',
    );
    expect(l?.schools).toEqual(['Enchantment', 'Illusion']);
    expect(l?.free).toBe('step(classLevel, 3,1, 8,2, 14,3, 20,4)');
    expect(schoolLimit('You must be in dim light. Your evocation spells hurt more.')).toBeUndefined();
    const k = { limit: { schools: l!.schools, free: 1 } };
    expect(inSchool(c14.spells.fireball, k)).toBe(false);
    expect(inSchool(c14.spells['fire-bolt'], k)).toBe(true);
  });
});
