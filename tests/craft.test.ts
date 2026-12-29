/** Infusions, replicated items, companions and elixirs: made, limited, handed over and ended. */
import { beforeAll, describe, expect, it } from 'vitest';
import { playActions } from '../shared/actions.ts';
import * as K from '../shared/combat.ts';
import { active, endMade, endsFirst, infused, make as craft, type Plan, spare, storable } from '../shared/craft.ts';
import { compute, mergePacks, picksFor } from '../shared/engine.ts';
import { INFUSIONS } from '../shared/known.ts';
import { makingAt } from '../shared/making.ts';
import { checkCharacter, checkPack } from '../shared/schema.ts';
import type { Character, Content, Feature, Pack } from '../shared/types.ts';
import { testApp } from './app.ts';
import { book14, gear, make } from './helpers.ts';

const f = (level: number, name: string, more: Partial<Feature> = {}): Feature => ({
  id: `tinker-${name.toLowerCase().replace(/\W+/g, '-')}`,
  name,
  level,
  text: `${name}.`,
  ...more,
});
const option = (id: string, text = 'Something.') => ({
  id,
  name: id.replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase()),
  text,
});
/** A made-up class with the features real books give one: they are known by name. */
const pack = (): Pack => ({
  format: 'loreforge.pack',
  version: 1,
  id: 'tinkers',
  name: 'Tinkers',
  edition: '2014',
  classes: [
    {
      id: 'artificer',
      name: 'Artificer',
      hitDie: 8,
      saves: ['con', 'int'],
      armor: ['light', 'medium', 'shield'],
      weapons: ['simple'],
      skills: { count: 0, from: [] },
      subclassLevel: 3,
      spellcasting: {
        ability: 'int',
        progression: 'half-up',
        mode: 'prepared',
        cantrips: '2',
        count: '4',
        list: 'wizard',
      },
      features: [
        f(1, 'Magical Tinkering'),
        f(2, 'Infuse Item', {
          choices: [
            {
              id: 'infusions',
              label: 'Infusions known',
              kind: 'option',
              count: 'step(classLevel, 2,4, 6,6, 10,8)',
              from: 'artificer-infusions',
            },
          ],
        }),
        f(11, 'Spell-Storing Item', {
          resources: [{ id: 'ssi', name: 'Spell-Storing Item', max: '2', reset: 'long' }],
        }),
      ],
    },
  ],
  subclasses: [
    {
      id: 'artillerist',
      classId: 'artificer',
      name: 'Artillerist',
      features: [
        f(3, 'Eldritch Cannon', { resources: [{ id: 'cannon', name: 'Eldritch Cannon', max: '1', reset: 'long' }] }),
      ],
    },
    { id: 'battle-smith', classId: 'artificer', name: 'Battle Smith', features: [f(3, 'Steel Defender')] },
    { id: 'alchemist', classId: 'artificer', name: 'Alchemist', features: [f(3, 'Experimental Elixir')] },
    {
      id: 'armorer',
      classId: 'artificer',
      name: 'Armorer',
      features: [f(3, 'Arcane Armor'), f(9, 'Armor Modifications')],
    },
  ],
  optionSets: [
    {
      id: 'artificer-infusions',
      name: 'Artificer infusions',
      options: [
        ...Object.keys(INFUSIONS).map((k) => option(k)),
        option('replicate-magic-item'),
        option(
          'home-brew',
          'Item: A shield (requires attunement)\nThe shield has 3 charges. As a reaction, spend one.',
        ),
      ],
    },
  ],
});
let k: Content;
beforeAll(() => {
  k = mergePacks('2014', [book14, checkPack(pack())]);
});
let n = 0;
const uid = () => `u${n++}`;
const KNOWN = 'artificer/infusions';
const who = (level: number, known: string[], items: string[] = [], sub?: string) =>
  make(
    '2014',
    'artificer',
    level,
    [10, 14, 14, 18, 10, 8],
    { choices: { [KNOWN]: known, ...(sub ? { 'artificer/subclass': [sub] } : {}) } },
    { inventory: gear(...items) },
  );
const sheet = (c: Character) => compute(c, k);
const can = (c: Character, id: string) => {
  const m = sheet(c).makes.find((x) => x.from.includes(id));
  if (!m) throw new Error(`can't make ${id}`);
  return m;
};
const does = (c: Character, id: string, plan: Plan = {}) => craft(c, k, sheet(c), can(c, id), plan, uid);
const into = (c: Character, id: string, more: Plan = {}) =>
  does(c, id, { entry: spare(c, k, can(c, id))[0].entry.id, ...more });

describe('infusions', () => {
  it('go only into plain things of the right kind, and change them', () => {
    const c = who(
      2,
      ['enhanced-weapon', 'enhanced-defense'],
      ['mace', 'leather-armor', 'shield', 'ring-of-protection'],
    );
    expect(spare(c, k, can(c, 'enhanced-weapon')).map((x) => x.name)).toEqual(['Mace']);
    expect(spare(c, k, can(c, 'enhanced-defense')).map((x) => x.name)).toEqual(['Leather Armor', 'Shield']);
    const before = sheet(c);
    const on = into(into(c, 'enhanced-weapon').c, 'enhanced-defense').c;
    const after = sheet(on);
    expect(after.attacks[0].toHit.value).toBe(before.attacks[0].toHit.value + 1);
    expect(after.ac.value).toBe(before.ac.value + 1);
    expect(checkCharacter(on)).toBeTruthy();
    expect(endMade(endMade(on, k, on.made![0].id), k, on.made![1].id).inventory.map((e) => e.marks)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
  it('get better with the maker', () => {
    const c = into(who(10, ['enhanced-weapon'], ['mace']), 'enhanced-weapon').c;
    expect(sheet(c).attacks[0].name).toBe('Mace (Enhanced Weapon)');
    expect(sheet(c).attacks[0].toHit.value).toBe(4 + 2);
  });
  it('the oldest ends when there are too many, and one infusion is only in one thing', () => {
    let c = who(
      2,
      ['enhanced-weapon', 'enhanced-defense', 'mind-sharpener'],
      ['mace', 'dagger', 'leather-armor', 'shield'],
    );
    expect(sheet(c).infusions).toBe(2);
    c = into(c, 'enhanced-weapon').c;
    c = does(c, 'enhanced-weapon', { entry: c.inventory[1].id }).c;
    expect(c.inventory[0].marks).toBeUndefined();
    expect(infused(c, k)).toHaveLength(1);
    c = does(c, 'enhanced-defense', { entry: c.inventory[3].id }).c;
    expect(endsFirst(c, k, sheet(c), can(c, 'mind-sharpener')).map((m) => m.name)).toEqual(['Enhanced Weapon']);
    c = into(c, 'mind-sharpener').c;
    expect(infused(c, k).map((m) => m.name)).toEqual(['Enhanced Defense', 'Mind Sharpener']);
  });
  it('every known one works out on a real item', () => {
    for (const id of Object.keys(INFUSIONS)) {
      const c = who(14, [id], ['light-crossbow', 'dagger', 'leather-armor', 'shield', 'wand']);
      const m = can(c, id);
      const plan: Plan = m.making.on
        ? spare(c, k, m)[0]
          ? { entry: spare(c, k, m)[0].entry.id }
          : { plain: 'Boots' }
        : {};
      const r = does(c, id, { ...plan, ...(m.making.pick ? { pick: 'fire' } : {}) });
      const tuned = { ...r.c, inventory: r.c.inventory.map((e) => ({ ...e, equipped: true, attuned: true })) };
      const s = sheet(checkCharacter(tuned));
      for (const a of playActions(tuned, s)) expect(`${a.roll}${a.dc}${a.attack}`, id).not.toMatch(/NaN|\{/);
      expect(active(r.c), id).toHaveLength(1);
      if (id === 'resistant-armor') expect(s.defenses).toContainEqual(expect.objectContaining({ value: 'fire' }));
    }
  });
  it('reads one it has never heard of', () => {
    const { making } = makingAt(k, 'artificer-infusions/home-brew/item')!;
    expect(making).toMatchObject({
      on: ['shield'],
      attunement: true,
      resources: [{ max: '3' }],
      actions: [{ time: 'reaction' }],
    });
  });
});

describe('replicating magic items', () => {
  const slot = (c: Character) => sheet(c).allSlots.find((s) => s.key === KNOWN)!;
  it('is taken once for every item, by name, at the right level', () => {
    const c = who(2, [
      'replicate-magic-item:bag-of-holding',
      'replicate-magic-item:goggles-of-night',
      'enhanced-weapon',
    ]);
    expect(slot(c).chosen).toHaveLength(3);
    const p = picksFor(slot(c), c, k, sheet(c)).find((x) => x.each)!;
    const item = (name: string) => p.each!.items.find((x) => x.name === name)!;
    expect(item('Rope of Climbing').locked).toBeUndefined();
    expect(item('Boots of Speed').locked).toMatch(/14/);
    expect(item('Alchemy Jug').id).toBe('replicate-magic-item:~Alchemy Jug');
    expect(p.each!.items.some((x) => /potion|scroll/i.test(x.name))).toBe(false);
    expect(picksFor(slot(c), c, k, sheet(c)).map((x) => x.name)).toContain('Replicate Magic Item: Bag of Holding');
  });
  it('without an item it is asked for again, and nothing else is lost', () => {
    const c = who(2, ['replicate-magic-item', 'enhanced-weapon']);
    expect(slot(c).chosen).toEqual(['enhanced-weapon']);
    expect(slot(c).complete).toBe(false);
  });
  it('makes the item, and takes it back', () => {
    const c = who(2, ['replicate-magic-item:goggles-of-night', 'replicate-magic-item:~Alchemy Jug']);
    const g = does(c, 'goggles-of-night');
    expect(g.c.inventory).toHaveLength(1);
    expect(g.c.inventory[0]).toMatchObject({ item: 'goggles-of-night', equipped: true, at: 'eyes' });
    const j = does(g.c, 'Alchemy Jug');
    expect(j.c.inventory[1].name).toBe('Alchemy Jug');
    expect(infused(j.c, k)).toHaveLength(2);
    expect(endMade(j.c, k, j.c.made![0].id).inventory.map((e) => e.name)).toEqual(['Alchemy Jug']);
  });
});

describe('other things they make', () => {
  it('a cannon has hit points and does what its kind does; a long rest ends it', () => {
    const c = does(who(9, [], [], 'artillerist'), 'cannon', { kind: 'ballista' }).c;
    expect(can(c, 'cannon')).toMatchObject({ ac: 18, hp: 45, count: 1 });
    expect(playActions(c, sheet(c)).find((a) => /ballista/.test(a.name))).toMatchObject({ roll: '3d8', attack: 8 });
    expect(active(does(c, 'cannon', { kind: 'protector' }).c)).toHaveLength(1);
    expect(active(K.longRest(c, sheet(c)))).toHaveLength(0);
  });
  it('a steel defender repairs three times a day', () => {
    const c = does(who(5, [], [], 'battle-smith'), 'defender').c;
    expect(can(c, 'defender')).toMatchObject({ ac: 15, hp: 31 });
    expect(playActions(c, sheet(c)).find((a) => /repair/.test(a.name))?.uses).toMatchObject({ max: 3, left: 3 });
  });
  it('elixirs are drunk from the inventory, and gone in the morning', () => {
    const c = does(who(3, [], ['mace'], 'alchemist'), 'elixir', { kind: 'healing' }).c;
    const a = playActions(c, sheet(c)).find((x) => x.consume)!;
    expect(a).toMatchObject({ roll: '2d4 + 4', effect: 'heal' });
    expect(K.doAction(c, sheet(c), k, a, 5).c.inventory).toHaveLength(1);
    expect(K.longRest(c, sheet(c)).inventory.map((e) => e.item)).toEqual(['mace']);
  });
  it('a stored spell has its own uses, in a thing that may be infused as well', () => {
    let c = who(11, ['radiant-weapon'], ['mace']);
    c = into(c, 'radiant-weapon').c;
    c = into(c, 'spell-storing-item', {
      pick: storable(k, { ...can(c, 'spell-storing-item').making, spell: { classes: ['wizard'], max: 2 } })[0].id,
    }).c;
    c = { ...c, inventory: c.inventory.map((e) => ({ ...e, attuned: true })) };
    const s = sheet(c);
    expect(s.resources.filter((r) => r.id.includes('/')).map((r) => r.max)).toEqual([4, 8]);
    expect(new Set(s.resources.map((r) => r.id)).size).toBe(s.resources.length);
    expect(playActions(c, s).find((a) => a.name === 'Cast the stored spell')?.spell).toBeTruthy();
  });
  it('from level 9 every part of an armorer’s armor takes its own infusion', () => {
    let c = who(9, ['enhanced-defense', 'enhanced-weapon', 'boots-of-the-winding-path'], ['chain-mail'], 'armorer');
    c = into(c, 'arcane-armor').c;
    expect(sheet(c).infusions).toBe(3 + 2);
    c = into(c, 'enhanced-defense').c;
    const parts = spare(c, k, can(c, 'enhanced-weapon'));
    expect(parts.map((p) => p.part)).toEqual(['weapon']);
    const ac = sheet(c).ac.value;
    c = into(c, 'enhanced-weapon', { part: 'weapon' }).c;
    expect(sheet(c)).toMatchObject({ armorWeapon: 1 });
    expect(sheet(c).ac.value).toBe(ac);
    expect(sheet(c).warnings.join()).not.toMatch(/Strength 13/);
  });
  it('an armorer’s gauntlets and launcher are weapons: what adds to a weapon adds to them', () => {
    const p = pack();
    p.subclasses!.find((x) => x.id === 'armorer')!.features.push(
      f(3, 'Armor Model', {
        choices: [
          {
            id: 'model',
            label: 'Model',
            kind: 'option',
            count: '1',
            options: [option('guardian'), option('infiltrator')],
          },
        ],
      }),
    );
    const lib = mergePacks('2014', [book14, p]);
    for (const [model, name] of [
      ['guardian', 'Thunder Gauntlets'],
      ['infiltrator', 'Lightning Launcher'],
    ]) {
      const c = who(9, [], ['chain-mail'], 'armorer');
      const slot = compute(c, lib).allSlots.find((x) => x.choice.id === 'model')!;
      c.build.choices[slot.key] = [model];
      const own = (x: Character) => compute(x, lib).attacks.find((a) => a.name === name)?.damage;
      const plain = own(c);
      expect(plain, name).toMatch(/^1d[68] \+ 4$/);
      expect(own({ ...c, play: { ...c.play, buffs: ['enlarge-reduce'] } })).toBe(`${plain} + 1d4`);
    }
  });
});

describe('between characters', () => {
  const { call } = testApp('give');
  it('what somebody else holds stays the maker’s: it improves, and ends, with them', async () => {
    const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    await call('POST', 'packs', pack(), dm);
    const put = async (c: Character) =>
      (await call('POST', 'characters', { ...c, build: { ...c.build, done: true } }, dm)).body as Character;
    const get = async (id: string) => (await call('GET', `characters/${id}`, undefined, dm)).body as Character;
    let a = await put({ ...who(2, ['enhanced-weapon'], ['mace']), name: 'Ada' });
    const b = await put({ ...who(2, []), name: 'Bo' });
    const r = into(a, 'enhanced-weapon');
    a = (await call('PUT', `characters/${a.id}`, r.c, dm)).body;
    const entry = a.inventory[0].id;
    expect((await call('POST', `characters/${a.id}/give`, { to: b.id, entry }, dm)).status).toBe(200);
    a = await get(a.id);
    expect(a.inventory).toEqual([]);
    expect(a.made![0].holder).toEqual({ id: b.id, name: 'Bo' });
    expect((await get(b.id)).inventory[0].marks).toHaveLength(1);
    // ten levels later
    a = (
      await call(
        'PUT',
        `characters/${a.id}`,
        { ...a, build: { ...a.build, levels: Array(10).fill(a.build.levels[0]) } },
        dm,
      )
    ).body;
    expect((await get(b.id)).inventory[0].marks![0].lv).toBe(10);
    // ended from afar: the mace stays, plain
    await call('PUT', `characters/${a.id}`, endMade(a, k, a.made![0].id), dm);
    expect((await get(b.id)).inventory).toEqual([expect.objectContaining({ item: 'mace', qty: 1 })]);
    expect((await get(b.id)).inventory[0].marks).toBeUndefined();
  });
  it('a lost item is forgotten by its maker, and only part of a stack can go', async () => {
    const dm = (await call('POST', 'login', { id: (await call('GET', 'state')).body.profiles[0].id })).cookie;
    const put = async (c: Character) => (await call('POST', 'characters', c, dm)).body as Character;
    const get = async (id: string) => (await call('GET', `characters/${id}`, undefined, dm)).body as Character;
    const made = into({ ...who(2, ['enhanced-weapon'], ['mace']), name: 'Cy' }, 'enhanced-weapon').c;
    let a = await put({ ...made, inventory: [...made.inventory, { id: 'tor', item: 'torch', qty: 5 }] });
    // the server gives a new id, so its maker's mark has to follow
    a = (
      await call(
        'PUT',
        `characters/${a.id}`,
        {
          ...a,
          inventory: a.inventory.map((e) => (e.marks ? { ...e, marks: e.marks.map((m) => ({ ...m, by: a.id })) } : e)),
        },
        dm,
      )
    ).body;
    const b = await put({ ...who(1, []), name: 'Di' });
    await call('POST', `characters/${a.id}/give`, { to: b.id, entry: 'tor', qty: 2 }, dm);
    await call('POST', `characters/${a.id}/give`, { to: b.id, entry: a.inventory[0].id }, dm);
    expect((await get(a.id)).inventory).toEqual([{ id: 'tor', item: 'torch', qty: 3 }]);
    const has = await get(b.id);
    expect(has.inventory.map((e) => e.qty)).toEqual([2, 1]);
    await call('PUT', `characters/${b.id}`, { ...has, inventory: [] }, dm);
    expect((await get(a.id)).made).toEqual([]);
    expect((await call('POST', `characters/${a.id}/give`, { to: a.id, entry: 'tor' }, dm)).status).toBe(404);
    expect((await call('POST', `characters/${a.id}/give`, { to: b.id, entry: 'nope' }, dm)).status).toBe(404);
  });
});
