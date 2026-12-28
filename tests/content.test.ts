import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playActions } from '../shared/actions.ts';
import { compute, resolveItem } from '../shared/engine.ts';
import { gearComplete, gearGroups, gearTaken, returnGear, takeGear } from '../shared/gear.ts';
import { checkEntry, testDrive } from '../shared/import/check.ts';
import { importText } from '../shared/import/index.ts';
import { itemMechanics } from '../shared/import/items.ts';
import { checkPack } from '../shared/schema.ts';
import type { ClassDef, Content } from '../shared/types.ts';
import { c14, c24, gear, make } from './helpers.ts';

const html = fs.readFileSync(new URL('./fixtures/ash-warden.html', import.meta.url), 'utf8');
const got = importText(html, c14, { edition: '2014', url: 'https://example.com/ash-warden' });
const cls = got.drafts.find((d) => d.kind === 'class')!.entry as ClassDef;
const sets = Object.fromEntries(
  [...got.drafts.filter((d) => d.kind === 'options').map((d) => d.entry), ...(got.extras?.optionSets ?? [])].map(
    (s: any) => [s.id, s],
  ),
);
const lib: Content = { ...c14, classes: { ...c14.classes, [cls.id]: cls }, optionSets: { ...c14.optionSets, ...sets } };
const f = (n: string) => cls.features.find((x) => x.name === n)!;

describe('a class page becomes a playable class', () => {
  it('basics, equipment and multiclassing', () => {
    expect(cls).toMatchObject({
      name: 'Ash Warden',
      hitDie: 10,
      saves: ['str', 'wis'],
      skills: { count: 2 },
      subclassLevel: 3,
    });
    expect(cls.equipment).toHaveLength(3);
    expect(cls.equipment![0].options[0].picks?.[0].from).toContain('longsword');
    expect(cls.multiclass?.prereq).toMatch(/strScore/);
    expect(() =>
      checkPack({
        format: 'loreforge.pack',
        version: 1,
        id: 'x',
        name: 'x',
        edition: '2014',
        classes: [cls],
        optionSets: Object.values(sets),
      }),
    ).not.toThrow();
  });
  it('choices, limited uses and scaling', () => {
    expect(f('Kindle').resources?.[0]).toMatchObject({ max: '2', reset: 'short' });
    expect(f('Fighting Style').choices?.[0]).toMatchObject({ kind: 'option', count: '1' });
    expect(f('Ash Marks').choices?.[0].count).toMatch(/6,\s*2, 10,\s*3/);
    const { c, sheet, stuck } = testDrive(lib, cls.id, 10);
    expect(stuck.filter((x) => !/^Subclass/.test(x))).toEqual([]);
    expect(sheet.attacksPerAction).toBe(2);
    expect(sheet.defenses.some((d) => d.value === 'fire')).toBe(true);
    expect(playActions(c, sheet).find((a) => a.name === 'Kindle')).toMatchObject({
      time: 'bonus',
      roll: '1d6',
      damageType: 'fire',
      uses: { left: 2, max: 2 },
    });
    const mark = f('Ash Marks').choices![0];
    const names = (mark.options ?? lib.optionSets[mark.from as string].options).map((o) => o.name);
    expect(names).toHaveLength(4);
  });
  it('the report says what works and what needs a person', () => {
    const r = checkEntry('class', cls, lib);
    const s = (n: string) => r.features.find((x) => x.name === n)!;
    expect(s('Kindle').status).toBe('auto');
    expect(s('Extra Attack').status).toBe('auto');
    expect(s('Smolder').status).toBe('text');
    expect(s('Heatproof')).toMatchObject({ status: 'partial' });
    expect(s('Heatproof').missing[0]).toMatch(/moon is full/);
    expect(r.tests.find((t) => t.name === 'Plays from level 1 to 20')?.ok).toBe('pass');
    expect(r.tests.find((t) => t.name === 'Subclasses')?.ok).toBe('warn');
  });
});

describe('starting equipment', () => {
  const c = make('2014', 'fighter', 1, [16, 14, 14, 10, 10, 10]);
  const groups = gearGroups(c, c14);
  const taken = Object.fromEntries(
    groups.map((g, i) => [
      i,
      { option: 0, picks: (g.choice.options[0].picks ?? []).map((p) => Array(p.count).fill(p.from[0])) },
    ]),
  );
  it('can only be taken once, and goes back exactly', () => {
    expect(gearComplete(groups, {})).toBe(false);
    expect(gearComplete(groups, taken)).toBe(true);
    const found = { ...c, inventory: [{ id: 'rope', item: 'rope-hempen-50-feet', qty: 1 }] };
    const once = takeGear(found, c14, taken);
    expect(once.inventory.length).toBeGreaterThan(3);
    expect(takeGear(once, c14, taken)).toBe(once);
    const back = returnGear(once, c14);
    expect(back.inventory).toEqual(found.inventory);
    expect(back.coins).toEqual(c.coins);
    expect(back.build.gear).toBeUndefined();
    // things found along the way don't block choosing again
    expect(gearTaken(back)).toBe(false);
    expect(gearTaken(takeGear(back, c14, taken))).toBe(true);
  });
  it('a character from before this was recorded keeps what it found itself', () => {
    const { gear: _, ...build } = takeGear(c, c14, taken).build;
    const old = { ...takeGear(c, c14, taken), build };
    old.inventory = [
      ...old.inventory,
      { id: 'z', item: 'cloak-of-protection', qty: 1 },
      { id: 'y', name: 'Lucky coin', qty: 1 },
    ];
    expect(returnGear(old, c14).inventory.map((e) => e.id)).toEqual(['z', 'y']);
    expect(gearTaken(old)).toBe(true);
    expect(gearTaken(returnGear(old, c14))).toBe(false);
  });
});

describe('items change the numbers', () => {
  const wizard = make('2014', 'wizard', 5, [10, 14, 14, 16, 12, 10]);
  it('armor and weapons need proficiency', () => {
    const s = compute({ ...wizard, inventory: gear('chain-mail', 'longsword') }, c14);
    expect(s.noCasting).toMatch(/heavy armor/);
    expect(s.saves.str.dis?.length).toBeTruthy();
    expect(s.skills.stealth.dis?.length).toBeTruthy();
    expect(s.attacks.find((a) => a.name === 'Longsword')).toMatchObject({ proficient: false, toHit: { value: 0 } });
    expect(compute({ ...wizard, inventory: gear('dagger') }, c14).noCasting).toBeUndefined();
  });
  it('attunement switches an item on', () => {
    const inv = gear('cloak-of-protection');
    const base = compute(wizard, c14);
    expect(compute({ ...wizard, inventory: inv }, c14).ac.value).toBe(base.ac.value);
    const on = compute({ ...wizard, inventory: inv.map((e) => ({ ...e, attuned: true })) }, c14);
    expect(on.ac.value).toBe(base.ac.value + 1);
    expect(on.saves.wis.value).toBe(base.saves.wis.value + 1);
  });
  it('a belt sets Strength, a +1 weapon takes its damage from the chosen weapon', () => {
    const belt = compute(
      { ...wizard, inventory: gear('belt-of-giant-strength-hill').map((e) => ({ ...e, attuned: true })) },
      c14,
    );
    expect(belt.scores.str.value).toBe(21);
    const blade = Object.values(c14.items).find(
      (i) => i.bonus === 1 && (i.base?.length ?? 0) > 20 && /^weapon/i.test(i.name),
    )!;
    const fighter = make('2014', 'fighter', 1, [16, 14, 14, 10, 10, 10]);
    expect(compute({ ...fighter, inventory: gear(blade.id) }, c14).warnings.join()).toMatch(/choose which/);
    const e = { ...gear(blade.id)[0], base: 'longsword' };
    expect(resolveItem(e, c14)?.weapon?.dice).toBe('1d8');
    expect(compute({ ...fighter, inventory: [e] }, c14).attacks[0]).toMatchObject({
      toHit: { value: 6 },
      damage: '1d8 + 4',
    });
  });
  it('one-handed weapon bonuses leave fists alone', () => {
    const c = { ...wizard, inventory: gear('mace') };
    const buffed = {
      ...c14,
      buffs: {
        ...c14.buffs,
        duel: {
          id: 'duel',
          name: 'Duel',
          text: '',
          effects: [{ type: 'bonus' as const, target: 'damage.onehanded', value: '2' }],
        },
      },
    };
    const damage = (on: string[]) =>
      compute({ ...c, play: { ...c.play, buffs: on } }, buffed).attacks.map((a) => a.damage);
    const [before, after] = [damage([]), damage(['duel'])];
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });
  it('charges, potions and spells from items are actions', () => {
    const wand = compute({ ...wizard, inventory: gear('wand-of-magic-missiles') }, c14);
    const a = playActions({ ...wizard, inventory: gear('wand-of-magic-missiles') }, wand);
    expect(a.find((x) => x.spell === 'magic-missile')?.uses).toMatchObject({ max: 7 });
    const inv = { ...wizard, inventory: gear('potion-of-healing').map((e) => ({ ...e, equipped: false })) };
    expect(
      playActions(
        make('2024', 'wizard', 1, [8, 14, 14, 16, 12, 10], {}, { inventory: inv.inventory }),
        compute(make('2024', 'wizard', 1, [8, 14, 14, 16, 12, 10], {}, { inventory: inv.inventory }), c24),
      ).find((x) => x.consume),
    ).toMatchObject({ roll: '2d4 + 2', effect: 'heal', time: 'bonus' });
  });
  it('conditional wording is not applied all the time', () => {
    const items = Object.values(c14.items);
    const m = (t: string, n = 'Test item') => itemMechanics('t', n, t, items).mechanics;
    expect(
      m('Armor (shield), rare. You gain a +2 bonus to AC against ranged attacks while you wield this shield.').bonus,
    ).toBeUndefined();
    expect(
      m('Wondrous item. While you wear this cloak, creatures have disadvantage on attack rolls against you.').effects,
    ).toBeUndefined();
    expect(m('Wondrous item. While wearing this ring, you have resistance to cold damage.').effects).toEqual([
      { type: 'defense', kind: 'resistance', value: 'cold' },
    ]);
  });
});
