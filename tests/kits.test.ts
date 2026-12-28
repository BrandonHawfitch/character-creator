import { expect, it } from 'vitest';
import { buildKit, type Kit, kitSchema, kitText } from '../shared/kits.ts';
import { usesOf } from '../shared/monsters.ts';
import { checkOp } from '../shared/schema.ts';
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
const { call, join } = testApp('kits');

it('puts a creature together from its parts, with the best text only where it was earned', () => {
  const m = buildKit(
    kit,
    [
      { option: 1, quality: 'best' },
      { option: 0, quality: 'poor' },
    ],
    { name: 'Clank', extra: 'Hums.\nZap (1/Event): 5d8 lightning damage.' },
  );
  expect(checkOp({ do: 'add-monsters', block: JSON.parse(JSON.stringify(m)), qty: 1 })).toBeTruthy();
  expect(m).toMatchObject({ name: 'Clank', hp: 70, ac: 12, speed: '30 ft.', size: 'Large', initiative: 0 });
  const all = JSON.stringify(m.traits);
  for (const x of [
    'Attacks with +6.',
    'Stilts (Superb)',
    'And over people.',
    'Lamp (Wobbly)',
    'breaks on a 1',
    'Hums.',
  ])
    expect(all).toContain(x);
  expect(all).not.toContain('Blinds.');
  expect(usesOf(m)).toMatchObject([{ name: 'Zap', max: 1 }]);
  const text = kitText(kit);
  for (const x of ['50 hit points', 'Wheels', 'Rolls uphill.', 'Athletics']) expect(text).toContain(x);
});

it('uses the lines of a stat block where a part has them, so that players can roll them', () => {
  const claw = (n: number) => ({ actions: [{ name: 'Claw', text: `+6 to hit. Hit: ${n}d6 slashing damage.` }] });
  const k = kitSchema.parse({
    ...kit,
    parts: [
      {
        name: 'Arm',
        options: [{ name: 'Claw', text: 'Cuts.', best: 'Cuts more.', powers: claw(1), bestPowers: claw(2) }],
      },
    ],
  });
  const made = (quality: 'plain' | 'best') => buildKit(k, [{ option: 0, quality }], { name: '' });
  expect(made('plain').actions).toEqual(claw(1).actions);
  expect(made('best').actions).toEqual(claw(2).actions);
  expect(made('best').name).toBe('Robot');
  expect(JSON.stringify(made('best').traits)).not.toContain('Cuts');
});

it('adds what other parts bring to the damage', () => {
  const k = kitSchema.parse({
    ...kit,
    parts: [
      {
        name: 'Arm',
        options: [
          {
            name: 'Fist',
            text: 'Hits.',
            best: 'Hits.',
            powers: {
              actions: [{ name: 'Punch', text: '+6 to hit. Hit: 1d8{+3} bludgeoning, or 1d4{+0} cold damage.' }],
            },
          },
        ],
      },
      { name: 'Core', options: [{ name: 'Fire', text: 'Hot.', best: 'Hot.', set: { damage: 2 } }] },
    ],
  });
  const one = { option: 0, quality: 'plain' } as const;
  expect(buildKit(k, [one, one], { name: '' }).actions![0].text).toBe(
    '+6 to hit. Hit: 1d8 + 5 bludgeoning, or 1d4 + 2 cold damage.',
  );
  delete k.parts[1].options[0].set;
  expect(buildKit(k, [one, one], { name: '' }).actions![0].text).toBe(
    '+6 to hit. Hit: 1d8 + 3 bludgeoning, or 1d4 cold damage.',
  );
});

it('keeps parts lists for DMs only', async () => {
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

  expect((await call('DELETE', `kits/${l[0].id}`, undefined, dm)).body).toEqual([]);
});
