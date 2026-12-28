/** Players doing more than playing their own character: running a monster, the audience, and objects used or snatched. */
import { describe, expect, it } from 'vitest';
import { limitOf, playerView, SETTINGS, watchers } from '../shared/fight/index.ts';
import { testApp } from './app.ts';
import { rolls, table } from './table.ts';

const { call, join, fighter } = testApp('hands-on');

const FAVORS = [
  {
    id: 'crate',
    name: 'A crate',
    text: 'A healing crate lands.',
    on: 'square',
    thing: { name: 'Crate', color: '#3c8d4f', heals: '20' },
  },
  {
    id: 'light',
    name: 'A spotlight',
    text: 'The next attack against them has advantage.',
    on: 'who',
    tag: 'In the spotlight',
  },
  { id: 'gust', name: 'A gust', text: 'The DM moves someone.', on: 'none' },
] as const;

describe('time for a turn', () => {
  it('is as usual unless this fight says otherwise, and covers a monster a player runs', () => {
    const t = table(['Ann']).do({ do: 'add-quick', name: 'Wolf', hp: 11, ac: 13, init: 2, side: 'foe' });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Wolf: 5 }) });
    const s = { ...SETTINGS, limit: 60 };
    expect(limitOf(t.e, s)).toBe(60);
    t.do({ do: 'limit', seconds: 120 }).do({ do: 'more-time', seconds: 30 });
    expect(limitOf(t.e, s)).toBe(150);
    expect(limitOf(t.do({ do: 'limit', seconds: 0 }).e, s)).toBe(0);
    expect(limitOf(t.do({ do: 'limit', seconds: null }).e, s)).toBe(90);
    t.do({ do: 'next' });
    expect(limitOf(t.e, s)).toBe(0);
    t.do({ do: 'set', ids: [t.id('Wolf')], put: { players: ['ann'] } });
    expect(limitOf(t.e, s)).toBe(60);
  });
});

describe('objects', () => {
  /** Ann beside Bo, who carries the Idol. */
  const pair = (dice: number[] = [], grab = true) => {
    const t = table(['Ann', 'Bo'], {}, dice).map({ m: 'new', cols: 10, rows: 5 });
    t.map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [3, 2] } }).do({ do: 'ffa', on: true });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 5 }) });
    t.map({
      m: 'thing',
      put: { id: 'idol', name: 'Idol', color: '#d98324', x: 3, y: 2, by: t.id('Bo'), ...(grab ? { grab } : {}) },
    });
    return t;
  };
  const snatch = (t: ReturnType<typeof pair>, die?: number) =>
    t.map({ m: 'snatch', id: t.id('Ann'), thing: 'idol', ...(die ? { die } : {}) });

  it('are snatched with a contest, and a tie leaves them where they are', () => {
    const won = snatch(pair([15, 10]));
    expect(won.e.map!.things![0]).toMatchObject({ by: won.id('Ann'), x: 2, y: 2 });
    expect(won.notes[0]).toMatch(/^You took Idol from Bo \(\d+ against \d+\)\.$/);
    expect(won.play('Ann').turn).toMatchObject({ action: true });
    const tie = snatch(pair([10, 10]));
    expect(tie.e.map!.things![0].by).toBe(tie.id('Bo'));
    expect(tie.notes[0]).toMatch(/^Bo held on to Idol/);
    expect(snatch(pair([2]), 20).e.map!.things![0].by).not.toBe(undefined);
  });
  it('only once a turn, from beside them, and only when the DM allows it', () => {
    const t = snatch(pair([2, 10]));
    expect(() => snatch(t)).toThrow('already tried');
    t.do({ do: 'next' }).do({ do: 'next' });
    expect(() => snatch(t)).not.toThrow();
    expect(() => snatch(pair([], false))).toThrow('can’t be taken from them');
    const far = pair();
    far.map({ m: 'place', at: { [far.id('Bo')]: [8, 2] } });
    expect(() => snatch(far)).toThrow('out of reach');
  });
  it('says nothing about someone who can’t be seen', () => {
    const t = pair();
    t.map({ m: 'vanish', id: t.id('Bo'), on: true });
    expect(() => snatch(t)).toThrow('That isn’t there any more.');
  });
  it('that heal are used up, by a character or a monster, carried or in reach', () => {
    const t = pair([3, 4]);
    t.do({ do: 'hp', ids: [t.id('Ann')], kind: 'damage', amount: 30 });
    t.map({ m: 'thing', put: { id: 'p', name: 'Potion', color: '#3c8d4f', x: 1, y: 2, heals: '2d4 + 2' } });
    t.map({ m: 'consume', id: t.id('Ann'), thing: 'p' });
    expect(t.play('Ann').hp).toBe(44 - 30 + 9);
    expect(t.play('Ann').turn).toMatchObject({ bonus: true });
    expect(t.e.map!.things!.map((x) => x.id)).toEqual(['idol']);
    expect(() => t.map({ m: 'consume', id: t.id('Ann'), thing: 'p' })).toThrow('isn’t there');
    expect(() => t.map({ m: 'consume', id: t.id('Bo'), thing: 'idol' })).toThrow('isn’t there');
  });
});

describe('the audience', () => {
  const show = () => {
    const t = table(['Ann', 'Bo', 'Cy']).map({ m: 'new', cols: 10, rows: 5 });
    t.map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [3, 2], [t.id('Cy')]: [5, 2] } });
    t.do({ do: 'audience', put: { favors: FAVORS as never, fresh: true } });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 10, Cy: 5 }) });
    return t.do({ do: 'knock-out', ids: [t.id('Cy')] });
  };
  it('is whoever is out, and nobody else sees the choices or the votes', () => {
    const t = show();
    expect(watchers(t.e, t.people())).toEqual(['cy']);
    t.do({ do: 'vote', by: 'cy', vote: { favor: 'light', who: t.id('Bo') } });
    expect(t.view('ann').audience).toBeUndefined();
    const v = playerView(t.e, t.people(), t.settings, 'cy', [], undefined, () => 'Cyrus').audience!;
    expect(v.favors.map((f) => f.name)).toEqual(['A crate', 'A spotlight', 'A gust']);
    expect(v.votes).toEqual([{ name: 'Cyrus', favor: 'A spotlight', mine: true, on: 'Bo' }]);
  });
  it('gets its favor when the DM carries it out, and has to pick another next time', () => {
    const t = show();
    t.do({ do: 'favor', vote: { favor: 'crate', at: [4, 4] } });
    expect(t.e.map!.things).toMatchObject([{ name: 'Crate', x: 4, y: 4, heals: '20' }]);
    expect(t.view('ann').favor).toEqual({ name: 'A crate', round: 1 });
    expect(t.view('cy').audience).toMatchObject({ later: true, votes: [] });
    expect(t.view('cy').audience!.favors.map((f) => !!f.no)).toEqual([true, false, false]);
    t.do({ do: 'next' }).do({ do: 'next' });
    expect(t.view('cy').audience!.later).toBeUndefined();
    t.do({ do: 'favor', vote: { favor: 'light', who: t.id('Bo') } });
    expect(t.by('Bo').tags.map((x) => x.text)).toEqual(['In the spotlight']);
    // it lasts to the end of Bo's next turn
    t.do({ do: 'next' });
    expect(t.view('ann').combatants.find((c) => c.name === 'Bo')!.tags).toHaveLength(1);
    t.do({ do: 'next' });
    expect(t.view('ann').combatants.find((c) => c.name === 'Bo')!.tags).toEqual([]);
  });
  it('starts afresh with a new fight', () => {
    const t = show().do({ do: 'favor', vote: { favor: 'gust' } });
    t.do({ do: 'reset' });
    expect(t.e.audience).toMatchObject({ votes: {}, last: undefined });
    expect(t.do({ do: 'audience', put: null }).e.audience).toBeUndefined();
  });
});

it('on real devices: a player who is out votes, then runs a monster, and can do nothing else', async () => {
  const dm = await join('Dee');
  const [ann, ben] = [await join('Ann'), await join('Ben')];
  const chars = [await fighter(ann, 'Aria'), await fighter(ben, 'Bo')];
  const id = (await call('POST', 'fights', { name: 'Arena', edition: '2014' }, dm.cookie)).body.id;
  const act = async (op: unknown) => {
    const r = await call('POST', `fights/${id}/do`, op, dm.cookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  await act({ do: 'add-characters', ids: chars });
  await act({ do: 'add-quick', name: 'Wolf', hp: 11, ac: 13, init: 2, side: 'foe' });
  await act({ do: 'map', map: { m: 'new', cols: 12, rows: 6 } });
  const find = async (f: (c: any) => boolean) =>
    (await call('GET', `fights/${id}`, undefined, dm.cookie)).body.e.combatants.find(f);
  const [a, b, w] = [
    (await find((c) => c.character === chars[0])).id,
    (await find((c) => c.character === chars[1])).id,
    (await find((c) => c.name === 'Wolf')).id,
  ];
  await act({ do: 'map', map: { m: 'place', at: { [a]: [2, 2], [b]: [6, 2], [w]: [9, 2] } } });
  await act({ do: 'audience', put: { favors: FAVORS, fresh: true } });
  await act({ do: 'start', rolls: { [a]: 20, [w]: 15, [b]: 10 } });
  const vote = (who: { cookie: string }, v: unknown) => call('POST', 'table', { do: 'vote', vote: v }, who.cookie);
  expect((await vote(ann, { favor: 'gust' })).status).toBe(403);
  await act({ do: 'knock-out', ids: [a] });
  expect((await vote(ann, { favor: 'light' })).status).toBe(409);
  expect((await vote(ann, { favor: 'light', who: 'nobody' })).status).toBe(409);
  expect((await vote(ann, { favor: 'light', who: b })).status).toBe(200);
  expect((await call('GET', 'table/map', undefined, ann.cookie)).body.audience.votes).toMatchObject([
    { name: 'Ann', favor: 'A spotlight', on: 'Bo' },
  ]);
  expect((await call('GET', 'table/map', undefined, ben.cookie)).body.audience).toBeUndefined();

  // the wolf's turn is on
  const step = (who: { cookie: string }) =>
    call('POST', 'table', { do: 'map', map: { m: 'step', id: w, dx: 0, dy: 1, from: [9, 2] } }, who.cookie);
  expect((await step(ann)).status).toBe(403);
  await act({ do: 'set', ids: [w], put: { players: [ann.id] } });
  expect((await step(ben)).status).toBe(403);
  const went = await step(ann);
  expect(went.status, JSON.stringify(went.body)).toBe(200);
  const mine = went.body;
  expect(mine.map.mine).toMatchObject([{ id: w, name: 'Wolf', turn: true }]);
  const seen = (await call('GET', 'table', undefined, ann.cookie)).body.combatants.find((c: any) => c.id === w);
  expect(seen).toMatchObject({ mine: true, hp: '11/11', ac: 13 });
  expect(seen.block.name).toBe('Wolf');
  // a rival is told neither its numbers nor who runs it
  const other = (await call('GET', 'table', undefined, ben.cookie)).body.combatants.find((c: any) => c.id === w);
  expect(other).toMatchObject({ health: 'healthy' });
  for (const k of ['mine', 'hp', 'ac', 'block', 'players', 'used', 'with']) expect(other).not.toHaveProperty(k);
  expect(
    (await call('POST', 'table', { do: 'suggest', targets: [b], kind: 'damage', amount: 4 }, ann.cookie)).status,
  ).toBe(200);
  expect((await call('POST', 'table', { do: 'end-turn', id: w }, ann.cookie)).status).toBe(200);
  // without the wolf, back to watching
  await act({ do: 'set', ids: [w], put: { players: [] } });
  expect((await call('GET', 'table/map', undefined, ann.cookie)).body.map.mine).toEqual([]);
});
