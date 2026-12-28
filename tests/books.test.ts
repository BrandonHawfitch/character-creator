import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { HttpError } from '../server/http.ts';
import { compute } from '../shared/engine.ts';
import { certain, clean, convertBook, mergeSync, type O5eData } from '../shared/import/open5e.ts';
import { mergePacks } from '../shared/engine.ts';
import { c14, make } from './helpers.ts';

// made-up entries, in Open5e's layout
const doc = {
  key: 'tst',
  name: 'Test Book',
  publisher: { name: 'Nobody' },
  gamesystem: { key: '5e-2014', name: '5th Edition 2014' },
  licenses: [{ key: 'cc-by-40', name: 'Creative Commons Attribution 4.0' }],
  permalink: 'https://example.com/',
};
const feat = (name: string, desc: string, level?: number) => ({ name, desc, gained_at: level ? [{ level }] : [] });
const sub = (key: string, parent: string, features: unknown[]) => ({
  key: `tst_${key}`,
  name: key,
  desc: 'About it.',
  document: doc,
  subclass_of: { key: parent },
  features,
});
const spell = (name: string, more = {}) => ({
  key: `tst_${name.toLowerCase().replace(/ /g, '-')}`,
  name,
  document: doc,
  desc: 'A target you can see takes 2d6 cold damage.',
  level: 1,
  school: { name: 'Evocation' },
  classes: [],
  higher_level: 'The damage increases by 1d6 for each slot level above 1st.',
  casting_time: 'bonus-action',
  range_text: '60 ft',
  verbal: true,
  somatic: false,
  material: false,
  duration: '1 minute',
  concentration: true,
  ritual: false,
  saving_throw_ability: 'dexterity',
  damage_roll: '2d6',
  damage_types: ['cold'],
  ...more,
});
const table =
  '| Rogue Level | Cantrips Known | Spells Known | 1st |\n|---|---|---|---|\n' +
  Array.from({ length: 18 }, (_, i) => `| ${i + 3}th | ${i < 7 ? 2 : 3} | ${3 + Math.floor(i / 3)} | 2 |`).join('\n');
const data: O5eData = {
  spells: [spell('Ice Needle'), spell('Fireball')],
  spellClasses: { 'ice-needle': ['wizard', 'witch'] },
  classes: [
    sub('Frost Domain', 'srd_cleric', [
      feat(
        'Frost Domain Spells',
        'Cleric Level | Spells |\r\n|---|---|\r\n| 1st | *ice needle*, *fireball* |\r\n| 3rd | *shield*, *lost spell* |',
        1,
      ),
      feat('Cold Blood', 'At 1st level, you have resistance to cold damage.', 1),
      feat(
        'Channel Divinity',
        'You gain the following two Channel Divinity options.\n\n***Freeze.*** As an action, you freeze a puddle.\n\n***Thaw.*** As an action, you thaw a puddle.',
        2,
      ),
      feat(
        'Winter Form',
        'As an action, you become ice. For 1 minute, you gain the following benefits:\n* You have a flying speed of 60 feet.\n* You are immune to fire damage.',
        17,
      ),
    ]),
    sub('Hedge Thief', 'srd_rogue', [
      feat(
        'Spellcasting',
        `You know cantrips from the wizard spell list. Intelligence is your spellcasting ability.\n\n${table}`,
        3,
      ),
    ]),
    sub('Elsewhere', 'bfrd_witch', [feat('Odd', 'Odd.', 3)]),
  ],
  species: [
    {
      key: 'tst_owlkin',
      name: 'Owlkin',
      desc: 'Owls.',
      document: doc,
      subspecies_of: null,
      traits: [
        { name: 'Ability Score Increase', desc: 'Your Wisdom score increases by 2.' },
        { name: 'Speed', desc: 'Your base walking speed is 25 feet.' },
        { name: 'Size', desc: 'Your size is Small.' },
        { name: 'Languages', desc: 'You can speak, read, and write Common and Elvish.' },
        {
          name: 'Darkvision',
          desc: 'You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light.',
        },
      ],
    },
    {
      key: 'tst_barn',
      name: 'Barn Owlkin',
      desc: 'Barns.',
      document: doc,
      subspecies_of: 'tst_owlkin',
      traits: [{ name: 'Ability Score Increase', desc: 'Your Dexterity score increases by 1.' }],
    },
  ],
  backgrounds: [
    {
      key: 'tst_miller',
      name: 'Miller',
      desc: 'Flour.',
      document: doc,
      benefits: [
        {
          type: 'skill_proficiency',
          name: 'Skill Proficiencies',
          desc: 'Nature, plus your choice of one between Arcana or Survival.',
        },
        { type: 'tool_proficiency', name: 'Tools', desc: 'No additional tool proficiencies' },
        { type: 'language', name: 'Languages', desc: 'Two of your choice' },
        { type: 'equipment', name: 'Equipment', desc: 'A dagger, a set of common clothes' },
        { type: 'feature', name: 'Bread', desc: 'You always have bread.' },
      ],
    },
  ],
  feats: [
    {
      key: 'tst_sturdy',
      name: 'Sturdy',
      desc: 'You are sturdy.',
      document: doc,
      prerequisite: '*Constitution 13 or higher*',
      benefits: [
        { desc: 'Increase your Constitution score by 1, to a maximum of 20.' },
        { desc: 'You have advantage on death saving throws.' },
      ],
    },
  ],
  magicitems: [
    {
      key: 'tst_cold-dagger',
      name: 'Cold Dagger',
      document: doc,
      desc: 'You gain a +1 bonus to attack and damage rolls made with this magic weapon. While the dagger is lit, it deals an extra 1d6 cold damage to any target it hits.',
      category: { key: 'weapon' },
      rarity: { name: 'Rare' },
      weapon: { key: 'srd_dagger' },
      requires_attunement: true,
      weight: '1.000',
    },
    {
      key: 'tst_quick-half-plate',
      name: 'Quick Half Plate',
      document: doc,
      desc: 'While wearing this armor, you gain a +1 bonus to AC.',
      category: { key: 'armor' },
      rarity: { name: 'Rare' },
      armor: null,
      requires_attunement: false,
      weight: '0.000',
    },
  ],
  creatures: [
    {
      key: 'tst_goblin',
      name: 'Goblin',
      document: doc,
      type: { name: 'Humanoid' },
      size: { name: 'Small' },
      challenge_rating: 0.25,
      experience_points: 50,
      alignment: 'any',
      armor_class: 13,
      armor_detail: 'hide',
      hit_points: 9,
      hit_dice: '2d6+2',
      ability_scores: { strength: 8, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 8, charisma: 8 },
      saving_throws: { dexterity: 4, strength: -1 },
      skill_bonuses: { stealth: 6 },
      passive_perception: 9,
      darkvision_range: 60,
      speed: { walk: 30, fly: 20, hover: true, unit: 'feet' },
      languages: { as_string: 'Goblin,Common' },
      resistances_and_immunities: { damage_resistances_display: 'cold,fire' },
      traits: [{ name: 'Sly', desc: 'It is sly.' }],
      actions: [
        {
          name: 'Spit',
          desc: '_Ranged Weapon Attack:_ +4 to hit, one target. _Hit:_ 5 (1d6+2) acid damage.',
          action_type: 'ACTION',
          order_in_statblock: 1,
          usage_limits: { type: 'RECHARGE_ON_ROLL', param: 5 },
        },
        { name: 'Multiattack', desc: 'Two.', action_type: 'ACTION', order_in_statblock: 0 },
        {
          name: 'Leap',
          desc: 'It leaps.',
          action_type: 'LEGENDARY_ACTION',
          legendary_action_cost: 2,
          order_in_statblock: 0,
        },
        { name: 'Leap (Costs 2 Actions)', desc: 'It leaps.', action_type: 'ACTION', order_in_statblock: null },
      ],
    },
  ],
};

describe('a book from Open5e', () => {
  const { pack, skipped, notes } = convertBook(doc, data, c14);
  const merged = mergePacks('2014', [
    {
      format: 'loreforge.pack',
      version: 1,
      id: 'srd',
      name: 'SRD',
      edition: '2014',
      ...Object.fromEntries(
        Object.entries(c14)
          .filter(([k]) => k !== 'edition')
          .map(([k, v]) => [k, Object.values(v)]),
      ),
    } as never,
    pack,
  ]);
  it('keeps clear of what is there already', () => {
    expect(skipped).toEqual([]);
    expect(merged.spells.fireball).toEqual(c14.spells.fireball);
    expect(merged.monsters.goblin).toEqual(c14.monsters.goblin);
    expect(merged.monsters['tst-goblin'].hp).toBe(9);
    expect(notes.join(' ')).toMatch(/1 class or subclass was left out/);
    expect(notes.join(' ')).toMatch(/1 spell has no class list/);
  });
  it('spells: given numbers, dice that grow, class lists from the older API', () => {
    expect(pack.spells![0]).toMatchObject({
      id: 'tst-ice-needle',
      classes: ['wizard'],
      time: '1 bonus action',
      range: '60 feet',
      components: 'V',
      duration: 'Concentration, up to 1 minute',
      concentration: true,
      save: 'dex',
      damageType: 'cold',
      dice: { 1: '2d6', 2: '3d6', 9: '10d6' },
    });
  });
  it('subclasses: levels, spells always ready, nothing temporary made permanent, no false choices', () => {
    const [frost, thief] = pack.subclasses!;
    const f = (n: string) => frost.features.find((x) => x.name === n)!;
    expect(frost).toMatchObject({ id: 'tst-frost-domain', classId: 'cleric', source: 'Test Book' });
    expect(f('Frost Domain Spells').effects).toEqual([
      { type: 'spell', spell: 'tst-ice-needle', when: 'classLevel >= 1' },
      { type: 'spell', spell: 'fireball', when: 'classLevel >= 1' },
      { type: 'spell', spell: 'shield', when: 'classLevel >= 3' },
      { type: 'spell', spell: 'lost-spell', when: 'classLevel >= 3' },
    ]);
    expect(f('Cold Blood').effects).toEqual([{ type: 'defense', kind: 'resistance', value: 'cold' }]);
    expect(f('Channel Divinity').choices).toBeUndefined();
    expect(f('Channel Divinity').text).toMatch(/Freeze[^]*Thaw/);
    expect(f('Winter Form').effects).toBeUndefined();
    expect(thief.spellcasting).toMatchObject({ ability: 'int', progression: 'third', mode: 'known', list: 'wizard' });
  });
  it('a character can use it', () => {
    const s = compute(
      make('2014', 'rogue', 10, [10, 16, 12, 16, 10, 10], {
        species: 'tst-owlkin',
        subspecies: 'tst-barn',
        background: 'tst-miller',
        choices: { 'rogue/subclass': ['tst-hedge-thief'] },
      }),
      merged,
    );
    expect(s.scores.dex.value).toBe(17);
    expect(s.scores.wis.value).toBe(12);
    expect(s.speed.value).toBe(25);
    expect(s.senses).toEqual([{ name: 'Darkvision', range: 60 }]);
    expect(s.skills.nature.prof).toBe(1);
    expect(s.casters[0]).toMatchObject({ list: 'wizard', cantrips: 3 });
    expect(s.allSlots.find((x) => x.choice.label === 'Background skill')?.choice.from).toEqual(['arcana', 'survival']);
  });
  it('feats, items and monsters', () => {
    expect(pack.feats![0]).toMatchObject({
      id: 'tst-sturdy',
      prereq: 'conScore >= 13',
      effects: [
        { type: 'ability', ability: 'con', value: 1 },
        { type: 'advantage', on: 'death' },
      ],
    });
    expect(pack.items![0]).toMatchObject({ base: ['dagger'], bonus: 1, attunement: true, weight: 1, rarity: 'Rare' });
    expect(pack.items![0].effects).toBeUndefined();
    expect(pack.items![0].buffs?.[0].effects).toEqual([{ type: 'bonus', target: 'damage.this', value: "'1d6 cold'" }]);
    expect(pack.items![1]).toMatchObject({ base: ['half-plate-armor'], bonus: 1 });
    const m = pack.monsters![0];
    expect(m).toMatchObject({
      speed: '30 ft., fly 20 ft. (hover)',
      saves: { dex: 4 },
      skills: { stealth: 6 },
      resist: 'cold, fire',
      senses: 'darkvision 60 ft., passive Perception 9',
      cr: 0.25,
      hpDice: '2d6 + 2',
    });
    expect(m.actions!.map((a) => a.name)).toEqual(['Multiattack', 'Spit (Recharge 5–6)']);
    expect(m.actions![1].text).toBe('Ranged Weapon Attack: +4 to hit, one target. Hit: 5 (1d6+2) acid damage.');
    expect(m.legendary!.map((a) => a.name)).toEqual(['Leap (Costs 2 Actions)']);
  });
  it('one entry that can’t be held doesn’t cost the book', () => {
    const r = convertBook(
      doc,
      { feats: [...data.feats!, { ...data.feats![0], key: 'tst_bad', name: 'x'.repeat(300) }] },
      c14,
    );
    expect(r.pack.feats!.length).toBe(1);
    expect(r.skipped.length).toBe(1);
  });
  it('syncing again reports what changed and keeps what was withdrawn', () => {
    const later = structuredClone(pack);
    later.feats![0].text = 'New.';
    later.spells = later.spells!.slice(1);
    const m = mergeSync(pack, later);
    expect(m).toMatchObject({ added: 0, changed: 1, kept: 1 });
    expect(m.pack.spells!.length).toBe(2);
    expect(mergeSync(pack, pack)).toMatchObject({ added: 0, changed: 0, kept: 0 });
  });
  it('text and conditions', () => {
    expect(clean('**_Bold._** a *slanted* and _another_ word, snake_case_name, 2 * 3')).toBe(
      '**Bold.** a slanted and another word, snake_case_name, 2 * 3',
    );
    const speed = [{ type: 'bonus' as const, target: 'speed', value: '10' }];
    expect(certain('x', 'Your speed increases by 10 feet.', speed)).toEqual(speed);
    expect(certain('x', 'While you are raging, your speed increases by 10 feet.', speed)).toBeUndefined();
  });
});

describe('syncing from the workshop', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-books-'));
  let short = false,
    down = false;
  const asked: string[] = [];
  const app = createApp({
    data: dir,
    fetcher: async (address) => {
      asked.push(address);
      if (down) throw new HttpError(502, 'The page couldn’t be fetched: offline.');
      const u = new URL(address);
      const kind = u.pathname.split('/')[2] as keyof typeof data;
      if ((kind as string) === 'documents')
        return {
          text: JSON.stringify({
            results: [doc, { ...doc, key: 'srd-2014', name: 'SRD' }, { ...doc, key: 'empty', name: 'Empty' }],
          }),
        };
      let l = (data[kind] ?? []) as unknown[];
      if (short && kind === 'spells' && u.searchParams.has('document__key')) l = l.slice(1);
      return { text: JSON.stringify({ count: l.length, next: null, results: l }) };
    },
  });
  let base = '';
  beforeAll(async () => {
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
  });
  afterAll(() => {
    app.server.closeAllConnections();
    app.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method: string, url: string, body?: unknown, cookie = '') => {
    const r = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: r.status,
      cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '',
      body: (await r.json()) as any,
    };
  };
  const finish = async (cookie: string) => {
    for (;;) {
      const { job } = (await call('GET', 'books/job', undefined, cookie)).body;
      if (!job.running) return job;
      await new Promise((r) => setTimeout(r, 10));
    }
  };

  it('lists books, syncs in the background, keeps homebrew, and never half-saves', async () => {
    const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    const ann = (await call('POST', 'profiles', { name: 'Ann' })).cookie;
    for (const [m, u, b] of [
      ['GET', 'books'],
      ['GET', 'books/job'],
      ['POST', 'books/sync', { books: ['tst'] }],
    ] as const)
      expect((await call(m, u, b, ann)).status).toBe(403);
    expect(asked).toEqual([]);

    const { books } = (await call('GET', 'books', undefined, dm)).body;
    expect(books.map((b: any) => b.key)).toEqual(['tst']);
    expect(books[0]).toMatchObject({ license: 'CC BY 4.0', counts: { classes: 2, spells: 2, creatures: 1 } });
    expect((await call('POST', 'books/sync', { books: ['nope'] }, dm)).status).toBe(400);

    expect((await call('POST', 'books/sync', { books: ['tst'] }, dm)).body.job.running).toBe(true);
    expect((await call('POST', 'books/sync', { books: ['tst'] }, dm)).status).toBe(409);
    expect((await finish(dm)).results[0]).toMatchObject({ ok: true, text: '11 added' });
    expect((await call('GET', 'books', undefined, dm)).body.books[0].synced.entries).toBe(11);
    expect((await call('GET', 'packs/open5e-tst', undefined, ann)).body.monsters).toBeUndefined();

    // an edit goes in the homebrew pack and outlives the next sync; the book itself can't be added to
    expect(
      (
        await call(
          'POST',
          'packs',
          { id: 'open5e-tst', edition: '2014', feats: [{ id: 'z', name: 'Z', text: '' }] },
          dm,
        )
      ).status,
    ).toBe(400);
    await call(
      'POST',
      'packs',
      {
        id: 'homebrew-2014',
        name: 'Homebrew',
        edition: '2014',
        feats: [{ id: 'tst-sturdy', name: 'Sturdier', text: 'Mine.' }],
      },
      dm,
    );
    await call('POST', 'books/sync', { books: ['tst'] }, dm);
    expect((await finish(dm)).results[0]).toMatchObject({ ok: true, text: 'Already up to date' });
    expect(app.store.content('2014').content.feats['tst-sturdy'].name).toBe('Sturdier');

    short = true;
    await call('POST', 'books/sync', { books: ['tst'] }, dm);
    expect((await finish(dm)).results[0]).toMatchObject({
      ok: false,
      text: expect.stringMatching(/only 1 of 2 spells/),
    });
    expect(app.store.packs.get('open5e-tst')!.spells!.length).toBe(2);

    // the list is remembered, so a broken connection only fails the book
    down = true;
    await call('POST', 'books/sync', { books: ['tst'] }, dm);
    expect((await finish(dm)).results[0].text).toMatch(/Open5e couldn’t be read/);
    // after a restart the pack is still there
    expect(createApp({ data: dir }).store.packs.get('open5e-tst')!.synced).toBeTruthy();
  }, 15_000);
});
