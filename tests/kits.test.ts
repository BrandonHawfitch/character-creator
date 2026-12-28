import { expect, it } from 'vitest';
import { buildKit, type Kit, kitSchema, kitText } from '../shared/kits.ts';
import { checkCharacter } from '../shared/schema.ts';
import { testApp } from './app.ts';

const kit: Kit = {
  format: 'loreforge.kit',
  version: 1,
  name: 'Robot',
  base: { hp: 50, ac: 12, speed: 30, text: 'Attacks with +6.' },
  best: 'Superb',
  plain: 'Fine',
  poor: 'Wobbly',
  poorText: 'It breaks on a 1.',
  parts: [
    {
      name: 'Legs',
      check: 'Athletics',
      options: [
        { name: 'Wheels', text: 'Rolls along.', best: 'Rolls uphill.', set: { speed: 50 } },
        { name: 'Stilts', text: 'Steps over things.', best: 'And over people.', set: { hp: 70, size: 'Large' } },
      ],
    },
    { name: 'Head', options: [{ name: 'Lamp', text: 'Shines.', best: 'Blinds.' }] },
  ],
};
const who = { name: 'Clank', owner: 'p', edition: '2014' as const, id: 'x' };
const { call, join } = testApp('kits');

it('puts a creature together from its parts, with the best text only where it was earned', () => {
  const c = buildKit(
    kit,
    [
      { option: 1, quality: 'best' },
      { option: 0, quality: 'poor' },
    ],
    { ...who, extra: 'Hums.' },
  );
  expect(checkCharacter(JSON.parse(JSON.stringify(c)))).toBeTruthy();
  expect(c.overrides).toEqual({ hp: 70, ac: 12, speed: 30, initiative: 0 });
  for (const x of [
    'Attacks with +6.',
    'Size: Large.',
    'Stilts (Superb)',
    'And over people.',
    'Lamp (Wobbly)',
    'breaks on a 1',
    'Hums.',
  ])
    expect(c.details.notes).toContain(x);
  expect(c.details.notes).not.toContain('Blinds.');
  const text = kitText(kit);
  for (const x of ['50 hit points', 'Wheels', 'Rolls uphill.', 'Athletics']) expect(text).toContain(x);
});

it('keeps parts lists for DMs only, and hands what was built to the player who runs it', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const ann = await join('Ann');
  expect((await call('GET', 'kits', undefined, ann.cookie)).status).toBe(403);
  expect((await call('POST', 'kits', kit, ann.cookie)).status).toBe(403);
  expect((await call('POST', 'kits', { ...kit, parts: [] }, dm)).status).toBe(400);
  let l = (await call('POST', 'kits', kit, dm)).body;
  expect(l).toHaveLength(1);
  // the same name again replaces it
  l = (await call('POST', 'kits', { ...kit, base: { ...kit.base, hp: 60 } }, dm)).body;
  expect(l).toHaveLength(1);
  expect(l[0].kit.base.hp).toBe(60);

  const me = (await call('GET', 'state', undefined, ann.cookie)).body.me.id;
  const sheet = buildKit(
    kitSchema.parse(l[0].kit),
    [
      { option: 0, quality: 'plain' },
      { option: 0, quality: 'best' },
    ],
    {
      ...who,
      owner: me,
    },
  );
  const made = (await call('POST', 'characters', sheet, dm)).body;
  expect(made.ownerId).toBe(me);
  expect((await call('GET', `characters/${made.id}`, undefined, ann.cookie)).body.details.notes).toContain('Blinds.');
  expect((await call('DELETE', `kits/${l[0].id}`, undefined, dm)).body).toEqual([]);
});
