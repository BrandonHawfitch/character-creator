/** What an invisible creature gives away at the end of its turn, and to whom. */
import { describe, expect, it } from 'vitest';
import { testApp } from './app.ts';
import { rolls, table } from './table.ts';

const { call, join, fighter } = testApp('noticed');

/** Ann, Bo and Cy as rivals in a bright room: Bo 20 feet from Ann, Cy 65. */
const room = (ears = 30) => {
  const t = table(undefined, { ears });
  t.do({ do: 'ffa', on: true })
    .map({ m: 'new', cols: 20, rows: 10 })
    .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [6, 2], [t.id('Cy')]: [15, 2] } })
    .do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 15, Cy: 5 }) })
    .map({ m: 'vanish', id: t.id('Ann'), on: true });
  return t;
};

describe('an invisible creature ends its turn', () => {
  it('whoever is near enough learns the square, until its next turn is over', () => {
    const t = room();
    expect(t.e.map!.heard).toBeUndefined();
    t.do({ do: 'next' });
    expect(t.e.map!.heard).toEqual([{ who: t.id('Ann'), x: 2, y: 2, size: 1, by: [t.id('Bo')] }]);
    expect(t.notes).toContain('Bo noticed where Ann is.');
    t.do({ do: 'next' }).do({ do: 'next' });
    expect(t.active()).toBe('Ann');
    expect(t.e.map!.heard).toHaveLength(1);
    // out of earshot when the next turn ends
    t.map({ m: 'place', at: { [t.id('Ann')]: [2, 9], [t.id('Bo')]: [19, 0] } }).do({ do: 'next' });
    expect(t.e.map!.heard).toBeUndefined();
  });
  it('hiding well enough gives nothing away, and hiding badly does', () => {
    const t = room();
    t.map({ m: 'hide', id: t.id('Ann'), die: 15 }).do({ do: 'next' });
    expect(t.e.map!.heard).toBeUndefined();
    const u = room();
    u.map({ m: 'hide', id: u.id('Ann'), die: 2 }).do({ do: 'next' });
    expect(u.e.map!.heard![0].by).toEqual([u.id('Bo')]);
  });
  it('the DM sets how far, or turns it off', () => {
    expect(room(0).do({ do: 'next' }).e.map!.heard).toBeUndefined();
    expect(room(10).do({ do: 'next' }).e.map!.heard).toBeUndefined();
    const far = room(100);
    expect(far.do({ do: 'next' }).e.map!.heard![0].by).toEqual(far.ids('Bo', 'Cy'));
  });
  it('walls keep the sound in, and the deaf hear nothing', () => {
    const t = room();
    t.map({ m: 'walls', set: Object.fromEntries(Array.from({ length: 10 }, (_, y) => [`4,${y},v`, 'wall'])) as never });
    expect(t.do({ do: 'next' }).e.map!.heard).toBeUndefined();
    const u = room();
    u.do({ do: 'tag', ids: [u.id('Bo')], text: 'Deafened' }).do({ do: 'next' });
    expect(u.e.map!.heard).toBeUndefined();
  });
  it('someone the DM hides is never given away, nor is anyone once they are visible', () => {
    const t = room();
    t.do({ do: 'set', ids: [t.id('Ann')], put: { hidden: true } }).do({ do: 'next' });
    expect(t.e.map!.heard).toBeUndefined();
    const u = room();
    u.map({ m: 'vanish', id: u.id('Ann'), on: false }).do({ do: 'next' });
    expect(u.e.map!.heard).toBeUndefined();
  });
  it('a monster can be invisible too', () => {
    const t = table(['Ann']).do({ do: 'add-quick', name: 'Stalker', hp: 20, ac: 12, init: 1, side: 'foe' });
    t.map({ m: 'new', cols: 10, rows: 5 })
      .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Stalker')]: [5, 2] } })
      .do({ do: 'start', rolls: rolls(t, { Stalker: 20, Ann: 5 }) })
      .map({ m: 'vanish', id: t.id('Stalker'), on: true });
    expect(t.by('Stalker').tags.map((x) => x.text)).toEqual(['Invisible']);
    expect(t.do({ do: 'next' }).e.map!.heard![0].by).toEqual([t.id('Ann')]);
    t.map({ m: 'vanish', id: t.id('Stalker'), on: false });
    expect(t.by('Stalker').tags).toEqual([]);
  });
});

it('on real devices: only whoever noticed is sent the square, and never who it is', async () => {
  const dm = await join('Dee');
  const [ann, ben, cat] = [await join('Ann'), await join('Ben'), await join('Cat')];
  const chars = [await fighter(ann, 'Aria'), await fighter(ben, 'Bo'), await fighter(cat, 'Cleo')];
  const id = (await call('POST', 'fights', { name: 'Arena', edition: '2014' }, dm.cookie)).body.id;
  const act = async (op: unknown) => {
    const r = await call('POST', `fights/${id}/do`, op, dm.cookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  await act({ do: 'add-characters', ids: chars });
  await act({ do: 'map', map: { m: 'new', cols: 20, rows: 6 } });
  const { e } = (await call('GET', `fights/${id}`, undefined, dm.cookie)).body;
  const [a, b, c] = chars.map((x) => e.combatants.find((y: any) => y.character === x).id);
  await act({ do: 'map', map: { m: 'place', at: { [a]: [2, 2], [b]: [6, 2], [c]: [18, 2] } } });
  await act({ do: 'ffa', on: true });
  await act({ do: 'start', rolls: { [a]: 20, [b]: 10, [c]: 5 } });
  const map = async (who: { cookie: string }) => (await call('GET', 'table/map', undefined, who.cookie)).body;
  await call('POST', 'table', { do: 'map', map: { m: 'vanish', id: a, on: true } }, ann.cookie);
  const end = await call('POST', 'table', { do: 'end-turn', id: a }, ann.cookie);
  // whoever ended the turn isn't told who noticed
  expect(end.status).toBe(200);
  expect(JSON.stringify(end.body)).not.toContain('noticed where');
  const [forBen, forCat, forAnn] = [await map(ben), await map(cat), await map(ann)];
  expect(forBen.map.heard).toEqual([{ x: 2, y: 2, size: 1 }]);
  expect(forCat.map.heard).toBeUndefined();
  for (const got of [forBen, forCat]) {
    expect(JSON.stringify(got)).not.toContain('Aria');
    expect(JSON.stringify(got)).not.toContain(a);
  }
  // Bo is in plain sight, so Aria can tell
  expect(forAnn.map.mine[0]).toMatchObject({ invisible: true, noticed: true });
  const token = (await call('POST', 'table/link', {}, dm.cookie)).body.token;
  expect((await call('GET', `screen/${token}/map`)).body.map.heard).toBeUndefined();
  expect((await call('PUT', 'table/settings', { ears: 0 }, dm.cookie)).body.settings.ears).toBe(0);
});
