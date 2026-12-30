/** A DM who plays a character too, what players see of each other, and what they can do for themselves on the map. */
import { beforeAll, describe, expect, it } from 'vitest';
import { standardActions } from '../shared/actions.ts';
import { resetUses } from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { testApp } from './app.ts';
import { c14, c24, make } from './helpers.ts';
import { table } from './table.ts';

const { call, join, fighter } = testApp('playing');
let dm: { cookie: string; id: string };
let ann: { cookie: string; id: string };
let [A, D, G, fight, dana] = ['', '', '', '', ''];
const act = async (op: unknown) => {
  const r = await call('POST', `fights/${fight}/do`, op, dm.cookie);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};
const map = (m: unknown) => act({ do: 'map', map: m });
beforeAll(async () => {
  dm = await join('Dee');
  ann = await join('Ann');
  const aria = await fighter(ann, 'Aria');
  dana = await fighter(dm, 'Dana');
  const goblin = (await call('GET', 'content/2014', undefined, dm.cookie)).body[0].monsters.find(
    (m: any) => m.id === 'goblin',
  );
  fight = (await call('POST', 'fights', { name: 'Bridge', edition: '2014' }, dm.cookie)).body.id;
  await act({ do: 'add-characters', ids: [aria, dana] });
  await act({ do: 'add-monsters', block: goblin, qty: 1 });
  const l = (await call('GET', `fights/${fight}`, undefined, dm.cookie)).body.e.combatants;
  A = l.find((c: any) => c.character === aria).id;
  D = l.find((c: any) => c.character === dana).id;
  G = l.find((c: any) => c.block).id;
  await map({ m: 'new', cols: 20, rows: 10 });
  await map({ m: 'place', at: { [A]: [2, 2], [D]: [4, 4], [G]: [10, 2] } });
  await act({ do: 'initiative', set: { [D]: 20, [A]: 15, [G]: 1 } });
  await call('POST', 'table/show', { id: fight }, dm.cookie);
  await act({ do: 'start' });
});

describe('a DM playing a character', () => {
  const as = (u: string) => `${u}?as=${dm.id}`;
  it('is a player in that tab, and only there', async () => {
    expect((await call('GET', as('state'), undefined, dm.cookie)).body.me).toMatchObject({ id: dm.id, role: 'player' });
    expect((await call('GET', 'state', undefined, dm.cookie)).body.me.role).toBe('dm');
    expect((await call('GET', as('fights'), undefined, dm.cookie)).status).toBe(403);
    expect((await call('GET', as(`fights/${fight}`), undefined, dm.cookie)).status).toBe(403);
    const list = (await call('GET', as('characters'), undefined, dm.cookie)).body;
    expect(list.map((c: any) => c.id)).toEqual([dana]);
  });
  it('sees what a player sees, and can move on their turn', async () => {
    const v = (await call('GET', as('table/map'), undefined, dm.cookie)).body;
    expect(v.map.mine.map((m: any) => m.id)).toEqual([D]);
    expect(v.map.tokens.find((t: any) => t.id === G)).not.toHaveProperty('hp');
    const step = { do: 'map', map: { m: 'step', id: D, dx: 1, dy: 0, from: [4, 4] } };
    expect((await call('POST', as('table'), step, dm.cookie)).status).toBe(200);
    const other = { do: 'map', map: { m: 'step', id: A, dx: 1, dy: 0, from: [2, 2] } };
    expect((await call('POST', as('table'), other, dm.cookie)).status).toBe(403);
  });
  it('doesn’t let a player into anyone else’s', async () => {
    expect((await call('GET', `state?as=${dm.id}`, undefined, ann.cookie)).status).toBe(403);
    expect((await call('GET', `fights?as=${ann.id}`, undefined, ann.cookie)).status).toBe(403);
  });
});

describe('on a player’s own device', () => {
  const send = (m: unknown) => call('POST', 'table', { do: 'map', map: m }, ann.cookie);
  it('moves in other ways only on their turn, and only their own', async () => {
    expect((await send({ m: 'rise', id: A, by: 10 })).status).toBe(409);
    await act({ do: 'next' });
    expect((await send({ m: 'rise', id: G, by: 10 })).status).toBe(403);
    const r = await send({ m: 'rise', id: A, by: 10 });
    expect(r.body.map.tokens.find((t: any) => t.id === A)).toMatchObject({ height: 10 });
    expect(r.body.map.mine[0]).toMatchObject({ moved: 10, jump: { run: expect.any(Number) } });
    expect((await send({ m: 'back', id: A })).status).toBe(200);
  });
  it('leaves teleporting and the like to the DM on a strict map', async () => {
    await map({ m: 'set', put: { strict: true } });
    for (const m of [
      { m: 'blink', id: A, to: [5, 2], feet: 30 },
      { m: 'step', id: A, dx: 1, dy: 0, from: [2, 2], through: true },
      { m: 'leap', id: A, to: [4, 2], far: true },
      { m: 'rise', id: A, by: 10 },
    ])
      expect((await send(m)).body.error).toMatch(/ask the DM/);
    expect((await send({ m: 'leap', id: A, to: [3, 2] })).status).toBe(200);
    await map({ m: 'set', put: { strict: false } });
    expect((await send({ m: 'blink', id: A, to: [5, 2], feet: 30 })).status).toBe(200);
  });
  it('reads what may be known of an area, and never what is hidden', async () => {
    await act({ do: 'tally', put: { id: 'c1', name: 'Charge', value: 0, from: 0, each: true, show: 'all' } });
    await act({ do: 'tally', put: { id: 'c2', name: 'Doom', value: 0, from: 0, each: true, show: 'dm' } });
    const area = { name: 'Core', color: '#c0392b', at: [44, 45] };
    await map({
      m: 'area',
      put: { ...area, id: 'a1', text: 'It hums.', slow: true, gives: { counter: 'c1', alone: 2, shared: 1 } },
    });
    await map({ m: 'area', put: { ...area, id: 'a2', name: 'Trap', text: 'Boom.', hidden: true } });
    await map({ m: 'area', put: { ...area, id: 'a3', name: 'Mist', gives: { counter: 'c2', alone: 2, shared: 1 } } });
    const v = (await call('GET', 'table/map', undefined, ann.cookie)).body;
    expect(v.map.areas.map((a: any) => a.name)).toEqual(['Core', 'Mist']);
    expect(v.map.areas[0]).toMatchObject({ text: 'It hums.', slow: true, gives: expect.stringMatching(/Charge: 2/) });
    expect(JSON.stringify(v)).not.toMatch(/Doom|Boom|Trap/);
  });
  it('keeps a rival’s hit points off the party page and the shared table', async () => {
    const party = async (who?: string) =>
      (await call('GET', 'table/party', undefined, who)).body.find((c: any) => c.id === dana);
    expect(await party(ann.cookie)).toHaveProperty('hp');
    await map({ m: 'team', ids: [D], to: 'two' });
    expect(await party(ann.cookie)).not.toHaveProperty('hp');
    expect(await party(dm.cookie)).toHaveProperty('hp');
    const token = (await call('POST', 'table/link', {}, dm.cookie)).body.token;
    expect(JSON.stringify((await call('GET', `screen/${token}/table`)).body)).not.toMatch(/"hp":/);
    await map({ m: 'team', ids: [D], to: 'party' });
  });
  it('takes a spell off the map when its caster stops concentrating', async () => {
    const lay = (name: string) =>
      send({ m: 'lay', id: A, name, shape: { kind: 'cube', feet: 10 }, to: [8.5, 6.5], slow: true });
    const c = (await call('GET', 'characters', undefined, ann.cookie)).body[0];
    const full = (await call('GET', `characters/${c.id}`, undefined, ann.cookie)).body;
    const put = async (concentration: unknown) => {
      const now = (await call('GET', `characters/${c.id}`, undefined, ann.cookie)).body;
      const r = await call('PUT', `characters/${c.id}`, { ...now, play: { ...now.play, concentration } }, ann.cookie);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    };
    expect(full.id).toBe(c.id);
    await put({ spell: 'web', name: 'Web' });
    expect((await lay('Web')).status).toBe(200);
    expect((await lay('Grease')).status).toBe(200);
    const names = async () =>
      (await call('GET', 'table/map', undefined, ann.cookie)).body.map.areas.map((a: any) => a.name);
    expect(await names()).toEqual(expect.arrayContaining(['Web', 'Grease']));
    await put(null);
    await expect.poll(names).not.toContain('Web');
    expect(await names()).toContain('Grease');
  });
});

describe('how the others are doing', () => {
  it('is exact for allies and one of four words for everyone else', () => {
    const t = table(['Ann', 'Bo']);
    t.map({ m: 'new', cols: 10, rows: 10 });
    t.map({ m: 'place', at: { [t.id('Ann')]: [1, 1], [t.id('Bo')]: [3, 1] } });
    t.do({ do: 'start' });
    t.do({ do: 'hp', ids: [t.id('Bo')], kind: 'damage', amount: 38 } as never);
    const bo = (me?: string) => t.view(me).combatants.find((c) => c.character === 'Bo')!;
    expect(bo('ann')).toMatchObject({ hp: '6/44' });
    t.map({ m: 'team', ids: [t.id('Bo')], to: 'two' });
    expect(bo('ann')).not.toHaveProperty('hp');
    // nearly down is told only to allies
    expect(bo('ann').health).toBe('bloodied');
    expect(bo('bo')).toMatchObject({ hp: '6/44' });
    // the big screen belongs to nobody
    expect(bo()).not.toHaveProperty('hp');
    expect(bo().health).toBe('bloodied');
  });
});

describe('on the sheet', () => {
  it('has Shove and Grapple among the attacks, by each edition’s rules', () => {
    const of = (e: '2014' | '2024') => {
      const c = make(e, 'fighter', 5, [16, 12, 14, 8, 10, 10]);
      return standardActions(e, compute(c, e === '2014' ? c14 : c24)).filter((a) => a.attack && a.name !== 'Attack');
    };
    expect(of('2014').map((a) => a.name)).toEqual(expect.arrayContaining(['Shove', 'Grapple']));
    expect(of('2014').find((a) => a.name === 'Shove')!.check).toBe('athletics');
    expect(of('2024').find((a) => a.name === 'Shove')!.dc).toBeGreaterThan(8);
  });
  it('puts uses back by hand, one at a time or all', () => {
    const c = make('2014', 'fighter', 5, [16, 12, 14, 8, 10, 10]);
    const s = compute(c, c14);
    const ids = s.resources.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(1);
    const spent = { ...c, play: { ...c.play, resourcesUsed: Object.fromEntries(ids.map((id) => [id, 1])) } };
    expect(resetUses(spent, s, [ids[0]]).play.resourcesUsed[ids[0]] ?? 0).toBe(0);
    expect(resetUses(spent, s, [ids[0]]).play.resourcesUsed[ids[1]]).toBe(1);
    expect(Object.values(resetUses(spent, s).play.resourcesUsed).every((n) => !n)).toBe(true);
  });
});
