/** A newer version of a content pack: it replaces the old one, and everything that uses it follows. */
import { beforeAll, expect, it } from 'vitest';
import { diffPack, movesOf, relinkPack } from '../shared/connect.ts';
import { compute, mergePacks } from '../shared/engine.ts';
import { gameOf } from '../shared/game.ts';
import type { Pack } from '../shared/types.ts';
import { testApp } from './app.ts';

const { app, call, bring, join, fighter } = testApp('connect');
type Any = Record<string, any>;
const opt = (id: string, name: string, more: Any = {}) => ({ id, name, text: `${name}.`, ...more });
const troll = { size: 'Large', type: 'giant', ac: 15, hp: 84, speed: '30 ft.', cr: 5 };
const scores = { str: 18, dex: 13, con: 20, int: 7, wis: 9, cha: 7 };
/** What a DM imported first. */
const v1: Any = {
  format: 'loreforge.pack',
  version: 1,
  id: 'my-lib',
  name: 'My lib',
  edition: '2014',
  subclasses: [
    {
      id: 'storm-guard',
      name: 'Storm Guard',
      classId: 'fighter',
      features: [
        {
          id: 'stance',
          name: 'Stance',
          level: 3,
          text: 'Pick a stance.',
          choices: [{ id: 'stance', label: 'Stance', kind: 'option', count: '1', from: 'stances' }],
        },
        {
          id: 'gift',
          name: 'Gift',
          level: 3,
          text: 'A gift.',
          choices: [{ id: 'gift', label: 'A gift', kind: 'feat', count: '1' }],
        },
      ],
    },
  ],
  optionSets: [{ id: 'stances', name: 'Stances', options: [opt('high', 'High'), opt('low', 'Low')] }],
  feats: [
    opt('tough-skin', 'Tough Skin', { effects: [{ type: 'bonus', target: 'ac', value: '1' }] }),
    opt('quick', 'Quick'),
    opt('nobody', 'Nobody Has This'),
  ],
  items: [{ id: 'storm-blade', name: 'Storm Blade', kind: 'gear', text: 'Hums.' }],
  spells: [
    {
      id: 'zap',
      name: 'Zap',
      level: 0,
      school: 'Evocation',
      classes: ['wizard'],
      time: '1 action',
      range: '60 feet',
      components: 'V',
      duration: 'Instantaneous',
      text: 'Zap.',
    },
  ],
  monsters: [{ id: 'bog-troll', name: 'Bog Troll', ...troll, scores }],
};
const next = (f: (p: Any) => void) => {
  const p = structuredClone(v1);
  f(p);
  return p;
};
let dm: { cookie: string; id: string };
let ann: { cookie: string; id: string };
let sol: string;
const get = () => app.store.characters.get(sol)!;
const sheet = () => compute(get(), app.store.content('2014').content);
const lib = () => app.store.packs.get('my-lib')!;
const undo = () => call('POST', 'game/undo', { id: 'pack-my-lib' }, dm.cookie);

beforeAll(async () => {
  dm = await join('Dee');
  ann = await join('Ann');
  expect((await bring(v1, dm.cookie)).status).toBe(200);
  sol = await fighter(ann, 'Sol', {
    build: {
      levels: [1, 2, 3].map(() => ({ class: 'fighter', hp: 'max' as const })),
      choices: {
        'fighter/subclass': ['storm-guard'],
        'storm-guard/stance': ['high'],
        'storm-guard/gift': ['tough-skin'],
      },
    },
  });
  await app.store.changeCharacter(sol, (c) => ({
    ...c,
    inventory: [{ id: 'a', item: 'storm-blade', qty: 1 }],
    spells: { fighter: { known: ['zap'], prepared: [] } },
  }));
});

it('a content pack goes in like a game, and says so when there is nothing new', async () => {
  expect(sheet().classes[0].subclass).toBe('Storm Guard');
  const r = await bring(v1, dm.cookie);
  expect(r.plan.rows).toMatchObject([{ part: 'packs', id: 'my-lib', is: 'same' }]);
  // the same pack inside a game that was never added is recognised by what is in it
  const other = await bring({ ...gameOf(v1 as Pack), name: 'Another game' }, dm.cookie);
  expect(other.plan.rows[0].is).toBe('same');
});

it('says what a newer version changes, and characters pick it up without being touched', async () => {
  const was = get();
  const ac = sheet().ac.value;
  const r = await bring(
    next((p) => {
      p.feats[0].effects[0].value = '3';
      p.feats[0].text = 'Now thicker.';
      p.feats.push(opt('extra', 'Extra'));
      p.feats.splice(2, 1);
    }),
    dm.cookie,
  );
  expect(r.plan.rows[0]).toMatchObject({
    is: 'changed',
    diff: { fresh: ['Extra'], changed: ['Tough Skin'], gone: ['Nobody Has This'] },
  });
  const [t] = r.plan.people;
  expect(t).toMatchObject({ name: 'Sol', changed: ['Tough Skin'], lost: [], open: [] });
  expect(t.numbers).toEqual([`AC ${ac} → ${ac + 2}`]);
  expect(r.done.people).toEqual(r.plan.people);
  expect(sheet().ac.value).toBe(ac + 2);
  expect(get().rev).toBe(was.rev);
  expect((await undo()).status).toBe(200);
  expect(sheet().ac.value).toBe(ac);
  expect(lib().feats).toHaveLength(3);
});

it('follows entries, options and choices that got another id, and back again when undone', async () => {
  const was = get();
  const { plan } = await bring(
    next((p) => {
      p.subclasses[0].id = 'fighter-storm-guard';
      p.subclasses[0].features[0].choices[0].id = 'pick-a-stance';
      p.optionSets[0].options[0].id = 'high-stance';
      p.feats[0].id = 'tough-skin-feat';
      p.items[0].id = 'blade-of-storms';
      p.spells[0].id = 'zap-cantrip';
    }),
    dm.cookie,
  );
  // the subclass itself reads a little differently; nothing is lost and nothing is asked again
  expect(plan.people).toMatchObject([{ changed: ['Storm Guard'], lost: [], open: [], numbers: [] }]);
  expect(plan.rows[0].kept).toBeUndefined();
  const c = get();
  expect(c.build.choices).toEqual({
    'fighter/subclass': ['fighter-storm-guard'],
    'fighter-storm-guard/pick-a-stance': ['high-stance'],
    'fighter-storm-guard/gift': ['tough-skin-feat'],
  });
  expect(c.inventory[0].item).toBe('blade-of-storms');
  expect(c.spells.fighter.known).toEqual(['zap-cantrip']);
  // played on in the meantime: undoing the update leaves that alone
  await app.store.changeCharacter(sol, (x) => ({ ...x, play: { ...x.play, temp: 7 } }));
  await undo();
  expect(get().build).toEqual(was.build);
  expect(get().inventory).toEqual(was.inventory);
  expect(get().spells).toEqual(was.spells);
  expect(get().play.temp).toBe(7);
});

it('keeps what a newer version leaves out while a character has it, and lets go afterwards', async () => {
  const less = next((p) => {
    delete p.subclasses;
    p.feats = [p.feats[1]];
    p.optionSets[0].options.shift();
    delete p.items;
  });
  const { plan, done } = await bring(less, dm.cookie);
  const names = ['Storm Guard', 'High', 'Tough Skin', 'Storm Blade'];
  expect(plan.rows[0].kept!.map((k) => k.name).sort()).toEqual([...names].sort());
  expect(plan.rows[0].kept![0].who).toEqual(['Sol']);
  expect(plan.people).toEqual([]);
  expect(done.kept).toHaveLength(4);
  expect(sheet().classes[0].subclass).toBe('Storm Guard');
  expect(sheet().slotsToFill.map((s) => s.key)).not.toContain('storm-guard/stance');
  expect(
    lib()
      .feats!.map((f) => f.id)
      .sort(),
  ).toEqual(['quick', 'tough-skin']);
  // the same file again is still nothing new
  expect((await bring(less, dm.cookie)).plan.rows[0]).toMatchObject({ is: 'same' });
  // nor is it in a file of the other kind
  expect((await bring({ ...gameOf(less as Pack), solo: undefined, name: 'Other' }, dm.cookie)).plan.rows[0].is).toBe(
    'same',
  );
  // nobody has it any more: the next version leaves it out
  const was = get();
  await app.store.changeCharacter(sol, (c) => ({ ...c, build: { ...c.build, choices: {} }, inventory: [] }));
  const { feats } = less;
  await bring({ ...less, feats: [...feats, opt('newer', 'Newer')] }, dm.cookie);
  expect(lib().feats!.map((f) => f.id)).toEqual(['quick', 'newer']);
  expect(lib().subclasses).toBeUndefined();
  await app.store.changeCharacter(sol, (c) => ({ ...c, build: was.build, inventory: was.inventory }));
  // a pick that isn't there is asked for again, not silently empty
  expect(sheet().slotsToFill.map((s) => s.key)).toContain('fighter/subclass');
  await bring(v1, dm.cookie);
  expect(sheet().classes[0].subclass).toBe('Storm Guard');
});

it('says when a character has to choose again', async () => {
  const { plan } = await bring(
    next((p) => {
      p.subclasses[0].features.push({
        id: 'vow',
        name: 'Vow',
        level: 3,
        text: 'A vow.',
        choices: [
          { id: 'vow', label: 'Your vow', kind: 'option', count: '1', options: [opt('a', 'A'), opt('b', 'B')] },
        ],
      });
    }),
    dm.cookie,
  );
  expect(plan.people[0].open).toEqual(['Your vow (Storm Guard 3)']);
  await undo();
});

it('brings creatures in prepared fights up to date, but not those changed for the fight', async () => {
  const ok = async (u: string, b: unknown) => {
    const r = await call('POST', u, b, dm.cookie);
    expect(r.status).toBe(200);
    return r.body;
  };
  const block = app.store.content('2014').content.monsters['bog-troll'];
  const ids: string[] = [];
  for (const name of ['Swamp', 'Bridge']) {
    const { id } = await ok('fights', { name, edition: '2014' });
    ids.push(id);
    await ok(`fights/${id}/do`, { do: 'add-monsters', block, qty: 2 });
  }
  const at = (i: number) => app.store.encounters.get(ids[i])!.combatants;
  await ok(`fights/${ids[0]}/do`, { do: 'block', id: at(0)[1].id, block: { ...block, ac: 20 } });
  // under way: its numbers don't change halfway
  await ok(`fights/${ids[1]}/do`, { do: 'start' });
  const { plan } = await bring(
    next((p) => {
      Object.assign(p.monsters[0], { ac: 16, hp: 90 });
    }),
    dm.cookie,
  );
  expect(plan.fights).toEqual(['Swamp']);
  expect(at(0).map((c) => [c.block!.ac, c.max, c.hp])).toEqual([
    [16, 90, 90],
    [20, 84, 84],
  ]);
  expect(at(1).map((c) => [c.block!.ac, c.max])).toEqual([
    [15, 84],
    [15, 84],
  ]);
  await undo();
  expect(at(0).map((c) => [c.block!.ac, c.max])).toEqual([
    [15, 84],
    [20, 84],
  ]);
});

it('leaves hand-made edits in front, unless the DM takes the new version', async () => {
  const mine = opt('tough-skin', 'Tough Skin', { text: 'My own words.' });
  const home = { id: 'homebrew-2014', name: 'Homebrew 2014', edition: '2014', feats: [mine, opt('own', 'Own')] };
  expect((await call('POST', 'packs', home, dm.cookie)).status).toBe(200);
  const now = () => app.store.content('2014').content.feats['tough-skin'].text;
  const v2 = next((p) => (p.feats[0].text = 'Version two.'));
  const { plan } = await bring(v2, dm.cookie);
  expect(plan.edited).toEqual([{ key: '2014/feats/tough-skin', name: 'Tough Skin' }]);
  expect(now()).toBe('My own words.');
  const v3 = next((p) => (p.feats[0].text = 'Version three.'));
  await bring(v3, dm.cookie, { edits: ['2014/feats/tough-skin'] });
  expect(now()).toBe('Version three.');
  expect(app.store.packs.get('homebrew-2014')!.feats!.map((f) => f.id)).toEqual(['own']);
  await undo();
  expect(now()).toBe('My own words.');
  await call('DELETE', 'packs/homebrew-2014', undefined, dm.cookie);
  await bring(v1, dm.cookie);
});

it('takes the place of older packs that it covers, or stays behind them when asked', async () => {
  const old = (id: string, feats: unknown[]) => ({ id, name: id, edition: '2014', feats });
  const post = (p: unknown) => call('POST', 'packs', p, dm.cookie);
  const text = () => app.store.content('2014').content.feats.quick.text;
  await post(old('page', [opt('quick', 'Quick', { text: 'From a page.' })]));
  await post(old('mixed', [opt('quick', 'Quick', { text: 'Mixed.' }), opt('only-here', 'Only Here')]));
  expect(text()).toBe('Mixed.');
  const v2 = next((p) => (p.feats[1].text = 'Two.'));
  const { plan } = await bring(v2, dm.cookie);
  expect(plan.others).toEqual([
    { id: 'page', name: 'page', names: ['Quick'], whole: true },
    { id: 'mixed', name: 'mixed', names: ['Quick'], whole: false },
  ]);
  expect(text()).toBe('Two.');
  expect([app.store.packs.has('page'), app.store.packs.has('mixed')]).toEqual([false, true]);
  await undo();
  expect(text()).toBe('Mixed.');
  expect(app.store.packs.has('page')).toBe(true);
  await bring(v2, dm.cookie, { keep: ['packs/page'] });
  expect(text()).toBe('From a page.');
  for (const id of ['page', 'mixed']) await call('DELETE', `packs/${id}`, undefined, dm.cookie);
  await bring(v1, dm.cookie);
});

it('follows when single entries are imported again under another id', async () => {
  const r = await call(
    'POST',
    'packs',
    { id: 'my-lib', name: 'My lib', edition: '2014', items: [{ ...v1.items[0], text: 'Hums louder.' }] },
    dm.cookie,
  );
  expect(r.body.people.map((p: Any) => [p.name, p.changed])).toEqual([['Sol', ['Storm Blade']]]);
});

it('is recognised when it comes from a web address or as text, whatever rules were chosen', async () => {
  const text = JSON.stringify(v1);
  const read = (more: Any) => call('POST', 'import', { edition: '2024', text, ...more }, dm.cookie);
  expect((await read({})).body).toEqual({ file: text });
  expect((await read({ edition: '2014', pieces: true })).body.drafts.length).toBeGreaterThan(5);
});

it('works out moves only when there is no doubt', () => {
  const lib = (feats: unknown[], more: Any = {}) => mergePacks('2014', [{ ...(v1 as Pack), feats, ...more } as Pack]);
  const f = (id: string, name: string) => opt(id, name);
  expect(movesOf(lib([f('a', 'Same')]), lib([f('b', 'Same')])).feats).toEqual(new Map([['a', 'b']]));
  expect(movesOf(lib([f('a', 'Same')]), lib([f('b', 'Same'), f('c', 'Same')])).feats).toBeUndefined();
  expect(movesOf(lib([f('a', 'One')]), lib([f('b', 'Two')])).feats).toBeUndefined();
  // a subclass of another class with the same name is something else
  const sub = (id: string, classId: string) => ({ subclasses: [{ id, name: 'Guard', classId, features: [] }] });
  expect(movesOf(lib([], sub('x', 'fighter')), lib([], sub('y', 'wizard'))).subclasses).toBeUndefined();
});

it('brings references in other packs up to date', () => {
  const mv = { classes: new Map([['old', 'new']]), items: new Map([['dagger', 'knife']]) };
  const p = {
    ...v1,
    subclasses: [{ ...v1.subclasses[0], classId: 'old' }],
    items: [{ id: 'fang', name: 'Fang', kind: 'magic', base: ['dagger', 'sickle'], text: 'dagger' }],
  } as unknown as Pack;
  const r = relinkPack(p, mv);
  expect(r.subclasses![0].classId).toBe('new');
  expect(r.items![0]).toMatchObject({ base: ['knife', 'sickle'], text: 'dagger' });
  expect(relinkPack(v1 as Pack, mv)).toBe(v1);
  expect(diffPack(v1 as Pack, structuredClone(v1) as Pack)).toEqual({ fresh: [], changed: [], gone: [] });
});

it('is not misled by an older pack that has the same things', async () => {
  // what was imported long ago, before the library: older versions of nearly everything
  const old = next((p) => {
    Object.assign(p, { id: 'long-ago', name: 'Long ago' });
    p.feats[0].text = 'As it once was.';
    p.subclasses[0].features[0].text = 'As it once was.';
    p.feats.push(opt('only-old', 'Only Old'));
  });
  expect((await call('POST', 'packs', old, dm.cookie)).status).toBe(200);
  await bring(
    next((p) => (p.feats[1].text = 'Back in front.')),
    dm.cookie,
  );
  const text = () => app.store.content('2014').content.feats['tough-skin'].text;
  expect(text()).toBe('Tough Skin.');
  const was = get();
  const { plan, done } = await bring(
    next((p) => {
      p.subclasses[0].id = 'guard-of-storms';
      p.feats.shift();
    }),
    dm.cookie,
  );
  // the renamed one is followed, and the one left out doesn't fall back to the old text
  expect(plan.rows[0].diff).toMatchObject({ fresh: [], gone: [] });
  expect(plan.rows[0].kept).toEqual([{ name: 'Tough Skin', who: ['Sol'] }]);
  expect(done.people.every((x) => !x.lost.length && !x.open.length)).toBe(true);
  expect(get().build.choices['fighter/subclass']).toEqual(['guard-of-storms']);
  expect(text()).toBe('Tough Skin.');
  await undo();
  expect(get().build.choices).toEqual(was.build.choices);
});
