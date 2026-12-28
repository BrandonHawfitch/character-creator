import { describe, expect, it } from 'vitest';
import { gather, refused } from '../scripts/export-content.ts';
import { usesOf, worked } from '../scripts/worked.ts';
import { convertKammerer } from '../shared/import/kammerer.ts';
import { importText, knownSubclass } from '../shared/import/index.ts';
import { isOurs, readGame } from '../shared/game.ts';
import type { Pack } from '../shared/types.ts';
import { c14 } from './helpers.ts';
import { testApp } from './app.ts';

const { app, bring, join } = testApp('export');

const head = { format: 'loreforge.pack' as const, version: 1 as const, edition: '2014' as const };
const f = (id: string, text: string, more = {}) => ({ id, name: id, level: 3, text, ...more });
const sub = (id: string, features: unknown[]) => ({ id, name: id, classId: 'fighter', text: '', features });
const builtin = {
  ...head,
  id: 'srd',
  name: 'SRD',
  feats: Object.values(c14.feats),
  spells: Object.values(c14.spells),
} as Pack;
const packs = [
  { ...head, id: 'homebrew-2014', name: 'Homebrew', subclasses: [sub('edited', [f('e-1', 'Mine.')])] },
  {
    ...head,
    id: 'one',
    name: 'One',
    feats: [{ id: 'grappler', name: 'Grappler', text: 'x' }],
    subclasses: [
      sub('edited', [f('e-1', 'Theirs.')]),
      sub('knight', [f('k-1', 'See rules', { effects: [{ type: 'spell', spell: 'old-name' }] }), f('k-2', 'Wrong.')]),
    ],
    optionSets: [{ id: 'styles', name: 'Styles', options: [{ id: 'a', name: 'A', text: '' }] }],
  },
  {
    ...head,
    id: 'two',
    name: 'Two',
    optionSets: [{ id: 'styles', name: 'Styles', options: [{ id: 'b', name: 'B', text: '' }] }],
  },
  { ...head, id: 'open5e-x', name: 'Book', synced: '2026-01-01', feats: [{ id: 'x-feat', name: 'X', text: '' }] },
] as unknown as Pack[];
const fill = {
  edition: '2014' as const,
  remove: ['k-2'],
  spells: { 'old-name': 'new-name' },
  add: { spells: [{ ...c14.spells.fireball, id: 'new-name', name: 'New Name' }, c14.spells.fireball] },
  features: {
    'k-1': {
      name: 'Bond',
      text: 'As an action, bond.',
      effects: [{ type: 'bonus' as const, target: 'initiative', value: 'cha' }],
    },
    nope: { text: '' },
  },
};

describe('one file with everything', () => {
  const made = gather('2014', structuredClone(packs), builtin, [fill]);
  it('joins packs, lets edits win, fills gaps, and leaves synced books and built-in entries out', () => {
    const p = made.pack;
    expect(p.subclasses!.find((s) => s.id === 'edited')!.features[0].text).toBe('Mine.');
    expect(p.subclasses!.find((s) => s.id === 'knight')!.features).toEqual([
      f('k-1', 'As an action, bond.', {
        name: 'Bond',
        effects: [
          { type: 'spell', spell: 'new-name' },
          { type: 'bonus', target: 'initiative', value: 'cha' },
        ],
      }),
    ]);
    expect(p.optionSets![0].options.map((o) => o.id)).toEqual(['a', 'b']);
    expect(p.spells!.map((s) => s.id)).toEqual(['new-name']);
    expect(p.feats).toBeUndefined();
    expect(made).toMatchObject({ dropped: ['Grappler'], filled: 1, unused: ['nope'] });
  });
  it('reports what the Import screen would refuse', () => {
    expect(refused(made.pack, { ...builtin, classes: Object.values(c14.classes) })).toEqual([]);
    expect(
      refused(
        { ...made.pack, subclasses: [sub('nameless', [f('n-1', 'x', { name: ' ' })])] as never },
        { ...builtin, classes: Object.values(c14.classes) },
      ),
    ).toEqual(['subclasses/nameless: name every feature']);
  });
  it('a line starting with a level gets a name and starts at that level', () => {
    const { pack } = convertKammerer(
      {
        races: [
          {
            name: 'Moth',
            features: [
              { featuretextwithbullet: '(5th level) 1/day you can fly for 1 minute' },
              { featuretextwithbullet: 'You like lamps' },
            ],
          },
        ],
      },
      { id: 'x', name: 'X', edition: '2014', known: c14 },
    );
    const all = pack.species![0].features;
    expect(all.every((x) => x.name.trim())).toBe(true);
    expect(all.find((x) => /fly/.test(x.text))).toMatchObject({ level: 5, text: '1/day you can fly for 1 minute' });
  });
  it('turns set phrases into rules', () => {
    const has = (id: string) => !!c14.spells[id];
    const read = (text: string, level = 1) => worked({ id: 'x', name: 'X', level, text }, has);
    expect(read('Proficiency/day you can summon a tentacle').resources).toEqual([
      { id: 'x', name: 'X', max: 'prof', reset: 'long' },
    ]);
    expect(read('Fly for a turn (1/rest)').resources).toMatchObject([{ max: '1', reset: 'short' }]);
    expect(usesOf('Once per turn you can hit harder')).toBeUndefined();
    const elf = read('Can cast the light cantrip. At 3rd level, sleep (1/day) (use Wis for DCs)');
    expect(elf.effects).toEqual([
      { type: 'spell', spell: 'light', ability: 'wis' },
      { type: 'spell', spell: 'sleep', ability: 'wis', when: 'level >= 3' },
    ]);
    expect(elf.resources).toMatchObject([{ name: 'Sleep', max: 'step(level, 1,0, 3,1)', reset: 'long' }]);
    expect(read('You can communicate under water and you resist cold').effects).toEqual([
      { type: 'defense', kind: 'resistance', value: 'cold' },
    ]);
    expect(read('While raging you resist cold').effects).toBeUndefined();
  });
  it('a subclass page takes the place of the version here', () => {
    const lib = {
      ...c14,
      subclasses: {
        ...c14.subclasses,
        'the-deep': { id: 'the-deep', name: 'The Deep', classId: 'warlock', text: '', features: [] },
      },
    };
    expect(knownSubclass(lib, 'warlock', 'deep')?.id).toBe('the-deep');
    expect(knownSubclass(lib, 'fighter', 'deep')).toBeUndefined();
    expect(knownSubclass(lib, 'fighter', 'the-deep')).toBeUndefined();
  });
  it('is recognised as this app’s own, and can still be read entry by entry', () => {
    const text = JSON.stringify(made.pack, null, 2);
    expect(isOurs(text)).toBe(true);
    expect(isOurs('{"format":"loreforge.character"}')).toBe(false);
    expect(readGame(text)).toMatchObject({ solo: true, packs: [{ id: 'my-library-2014' }] });
    expect(importText(text, c14, { edition: '2014' }).drafts.length).toBeGreaterThan(2);
    expect(importText(text, c14, { edition: '2024' }).drafts).toEqual([]);
  });

  it('arrives exactly, replaces itself, and can’t touch built-in content', async () => {
    const dm = await join('Dee');
    const ann = await join('Ann');
    expect((await bring(made.pack, ann.cookie)).status).toBe(403);
    expect((await bring(made.pack, dm.cookie)).status).toBe(200);
    const { addedBy, ...got } = app.store.packs.get('my-library-2014')!;
    expect(addedBy).toBeTruthy();
    expect(got).toEqual(made.pack);
    const { subclasses: _s, ...less } = made.pack;
    expect((await bring(less, dm.cookie)).status).toBe(200);
    expect(app.store.packs.get('my-library-2014')!.subclasses).toBeUndefined();
    // neither the built-in rules nor a pack for the other rules can be replaced
    const own = app.store.builtin.find((p) => p.edition === '2014')!;
    expect((await bring({ ...made.pack, id: own.id }, dm.cookie)).plan.rows[0].is).toBe('blocked');
    expect((await bring({ ...made.pack, edition: '2024' }, dm.cookie)).plan.rows[0].is).toBe('blocked');
    expect(app.store.packs.get('my-library-2014')!.edition).toBe('2014');
    expect((await bring({ ...made.pack, feats: 7 }, dm.cookie)).status).toBe(400);
  });
});
