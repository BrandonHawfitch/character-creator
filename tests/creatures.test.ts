/** Creatures that players run in a fight, without a character sheet. */
import { expect, it } from 'vitest';
import { howHard } from '../shared/fight/index.ts';
import type { Monster } from '../shared/types.ts';
import { checkEncounter } from '../shared/schema.ts';
import { testApp } from './app.ts';

const { call, join } = testApp('creatures');
let dmCookie = '';
const drake = {
  id: 'drake',
  name: 'Drake',
  size: 'Large',
  type: 'dragon',
  ac: 15,
  hp: 60,
  speed: '40 ft.',
  scores: { str: 18, dex: 10, con: 14, int: 4, wis: 10, cha: 8 },
  cr: 4,
  actions: [
    { name: 'Bite', text: '+6 to hit. Hit: 2d8 + 4 piercing damage.' },
    { name: 'Spit (Recharge 5–6)', text: 'DC 14 Dexterity saving throw, 6d6 acid damage, half damage on a success.' },
    { name: 'Roar (1/Day)', text: 'Loud.' },
  ],
} satisfies Monster;

it('lets players share a creature, read it while it waits, and use it up from their own devices', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  dmCookie = dm;
  const [ann, ben, cat] = [await join('Ann'), await join('Ben'), await join('Cat')];
  const id = (await call('POST', 'fights', { edition: '2014', name: 'Lair' }, dm)).body.id;
  const act = async (op: object) => {
    const r = await call('POST', `fights/${id}/do`, op, dm);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.e;
  };
  await act({ do: 'add-quick', name: 'Guard', hp: 10, ac: 12, init: 0, side: 'foe' });
  let e = await act({ do: 'add-monsters', block: drake, qty: 1, reserve: true, players: [ann.id, ben.id] });
  const d = e.combatants.find((c: any) => c.name === 'Drake').id;
  // what waits outside doesn't make the fight any harder
  expect(howHard(e, {}).word).toBe(howHard({ ...e, combatants: e.combatants.slice(0, 1) }, {}).word);
  await call('POST', 'table/show', { id }, dm);
  const see = async (who: { cookie: string }) =>
    (await call('GET', 'table', undefined, who.cookie)).body.combatants.find((c: any) => c.id === d);
  const say = (who: { cookie: string }, b: object) => call('POST', 'table', b, who.cookie);
  expect(await see(ann)).toMatchObject({ mine: true, waiting: true, hp: '60/60', with: ['Ben'], used: {} });
  expect(await see(cat)).toBeUndefined();

  e = await act({ do: 'start', out: [d] });
  expect(e.combatants.find((c: any) => c.id === d).initiative).toBeNull();
  expect(await see(ann)).toMatchObject({ waiting: true });
  expect(await see(cat)).toBeUndefined();
  await act({ do: 'fight', ids: [d], on: true });
  expect(await see(ben)).toMatchObject({ with: ['Ann'], block: { name: 'Drake' } });
  expect(await see(ben)).not.toHaveProperty('waiting');
  const other = await see(cat);
  for (const k of ['mine', 'block', 'used', 'with', 'hp', 'ac']) expect(other).not.toHaveProperty(k);

  const use = (who: { cookie: string }, key: string, by = 1) => say(who, { do: 'use', id: d, key, by });
  expect((await use(cat, 'Roar (1/Day)')).status).toBe(403);
  expect((await use(ann, 'Bite')).status).toBe(400);
  expect((await use(ann, 'Roar (1/Day)')).status).toBe(200);
  expect((await use(ann, 'Roar (1/Day)', 50)).status).toBe(200);
  expect((await see(ben)).used).toEqual({ 'Roar (1/Day)': 1 });
  expect((await use(ben, 'Roar (1/Day)', -1)).status).toBe(200);
  expect((await see(ann)).used).toEqual({});

  // either of them ends its turn
  await act({ do: 'turn', id: d });
  expect((await say(cat, { do: 'end-turn', id: d })).status).toBe(403);
  expect((await say(ben, { do: 'end-turn', id: d })).status).toBe(200);

  // taken from Ann alone
  await act({ do: 'set', ids: [d], put: { players: [ben.id] } });
  expect(await see(ann)).not.toHaveProperty('block');
  expect(await see(ben)).not.toHaveProperty('with');
  // over again, it waits outside once more
  await act({ do: 'end' });
  await act({ do: 'reset' });
  expect(await see(ben)).toMatchObject({ waiting: true });
});

it('gets them ready for another fight, and puts them away until then', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee two', role: 'dm' }, dmCookie)).body;
  expect(dm.role).toBe('dm');
  const id = (await call('POST', 'fights', { edition: '2014', name: 'Pens' }, dmCookie)).body.id;
  const act = async (op: object) => {
    const r = await call('POST', `fights/${id}/do`, op, dmCookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.e;
  };
  const block = { ...drake, actions: [...drake.actions, { name: 'Last Breath (1/Event)', text: 'Once a night.' }] };
  await act({ do: 'add-quick', name: 'Guard', hp: 10, ac: 12, init: 0, side: 'foe' });
  let e = await act({ do: 'add-monsters', block, qty: 1 });
  const d = e.combatants.find((c: any) => c.name === 'Drake').id;
  const get = () => e.combatants.find((c: any) => c.id === d);
  await act({ do: 'map', map: { m: 'new', cols: 8, rows: 8 } });
  await act({ do: 'map', map: { m: 'place', at: { [d]: [2, 2] } } });
  await act({ do: 'start' });
  await act({ do: 'hp', ids: [d], amount: 45, kind: 'damage' });
  for (const key of ['Roar (1/Day)', 'Last Breath (1/Event)']) e = await act({ do: 'use', id: d, key, by: 1 });
  expect(get()).toMatchObject({ hp: 15, used: { 'Roar (1/Day)': 1, 'Last Breath (1/Event)': 1 } });

  e = await act({ do: 'restore', ids: [d] });
  // what works once in the whole event stays used
  expect(get()).toMatchObject({ hp: 60, used: { 'Last Breath (1/Event)': 1 } });
  expect(get().used).not.toHaveProperty('Roar (1/Day)');

  e = await act({ do: 'fight', ids: [d], on: false, reserve: true });
  expect(get()).toMatchObject({ reserve: true, out: true });
  const onMap = async () => Object.keys((await call('GET', `fights/${id}/map`, undefined, dmCookie)).body.map.tokens);
  expect(await onMap()).not.toContain(d);
  e = await act({ do: 'fight', ids: [d], on: true });
  // in for now; it still begins outside when the fight is run again
  expect(get()).not.toHaveProperty('out');
  expect(get()).toHaveProperty('reserve', true);
});

it('still reads fights in which one player was kept under the old name', () => {
  const c = {
    id: 'a',
    name: 'Wolf',
    side: 'foe',
    initiative: null,
    hp: 1,
    max: 1,
    temp: 0,
    tags: [],
    used: {},
    rounds: 0,
    ms: 0,
  };
  const e = {
    format: 'loreforge.encounter',
    version: 1,
    id: 'x',
    rev: 0,
    edition: '2014',
    name: 'Old',
    created: '',
    updated: '',
    running: false,
    round: 0,
    active: null,
    ms: 0,
    dmMs: 0,
    log: [],
    checks: [],
    combatants: [
      { ...c, player: 'ann' },
      { ...c, id: 'b', player: '' },
    ],
  };
  const got = checkEncounter(e).combatants;
  expect(got[0].players).toEqual(['ann']);
  expect(got[0]).not.toHaveProperty('player');
  expect(got[1].players).toBeUndefined();
});
