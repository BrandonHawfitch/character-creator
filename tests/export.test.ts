import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gather, refused } from '../scripts/export-content.ts';
import { usesOf, worked } from '../scripts/worked.ts';
import { createApp } from '../server/index.ts';
import { convertKammerer } from '../shared/import/kammerer.ts';
import { importText, knownSubclass } from '../shared/import/index.ts';
import type { Pack } from '../shared/types.ts';
import { c14 } from './helpers.ts';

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
  it('is recognised as a complete pack', () => {
    expect(importText(JSON.stringify(made.pack), c14, { edition: '2014' }).whole).toMatchObject({
      id: 'my-library-2014',
    });
    expect(importText(JSON.stringify(made.pack), c14, { edition: '2024' }).whole).toBeUndefined();
  });

  describe('uploaded', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-whole-'));
    const app = createApp({ data: dir });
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
    const post = (url: string, body: unknown, cookie = '') =>
      fetch(base + url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify(body),
      });
    it('arrives exactly, replaces itself, and can’t touch built-in content or edits', async () => {
      const who = async (name: string) => (await post('profiles', { name })).headers.get('set-cookie')!.split(';')[0];
      const dm = await who('Dee');
      const ann = await who('Ann');
      expect((await post('packs/whole', made.pack, ann)).status).toBe(403);
      expect((await post('packs/whole', made.pack, dm)).status).toBe(200);
      const { addedBy, ...got } = app.store.packs.get('my-library-2014')!;
      expect(addedBy).toBeTruthy();
      expect(got).toEqual(made.pack);
      const { subclasses: _s, ...less } = made.pack;
      expect((await post('packs/whole', less, dm)).status).toBe(200);
      expect(app.store.packs.get('my-library-2014')!.subclasses).toBeUndefined();
      expect(
        (await post('packs/whole', { ...made.pack, id: app.store.builtin.find((p) => p.edition === '2014')!.id }, dm))
          .status,
      ).toBe(400);
      expect((await post('packs/whole', { ...made.pack, edition: '2024' }, dm)).status).toBe(400);
      await post('packs', { ...made.pack, id: 'homebrew-2014' }, dm);
      expect((await post('packs/whole', { ...made.pack, id: 'homebrew-2014' }, dm)).status).toBe(400);
      expect((await post('packs/whole', { nonsense: true }, dm)).status).toBe(400);
    });
  });
});
