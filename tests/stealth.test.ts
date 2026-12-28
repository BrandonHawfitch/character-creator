/** Staying unseen: invisible, hiding, and whose passive Perception notices. */
import { describe, expect, it } from 'vitest';
import { sights } from '../shared/map/index.ts';
import { testApp } from './app.ts';
import { hero, rolls, table, tableOf } from './table.ts';

const { call, fighter } = testApp('stealth');

/** Ann, Bo and Cy as rivals, 20 feet apart in one open room. Everyone's passive Perception is 10. */
const room = (light: 'bright' | 'dim', dice: number[] = []) => {
  const t = table(undefined, {}, dice);
  t.do({ do: 'ffa', on: true } as never)
    .map({ m: 'new', cols: 20, rows: 10 })
    .map({ m: 'set', put: { light } })
    .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [6, 2], [t.id('Cy')]: [15, 2] } });
  // whoever is alone sees with their own eyes
  t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 15, Cy: 5 }) } as never);
  t.map({ m: 'team', ids: t.ids('Ann', 'Bo', 'Cy'), to: '' });
  /** someone's passive Perception, when it isn't 10 */
  const keen: Record<string, number> = {};
  const people = () =>
    Object.fromEntries(
      Object.entries(t.people()).map(([k, p]) => [k, { ...p, passive: { ...p.passive, perception: keen[k] ?? 10 } }]),
    );
  const see = () => sights({ combatants: t.e.combatants, map: t.e.map!, ffa: true }, people());
  return {
    t,
    keen,
    sees: (a: string, b: string) => see().sees([t.id(a)], t.by(b)),
    how: (who: string) =>
      Object.fromEntries(
        see()
          .noticing(t.id(who))
          .map((x) => [t.by('Ann').id === x.id ? 'Ann' : t.by('Bo').id === x.id ? 'Bo' : 'Cy', x.how]),
      ),
  };
};

describe('hiding', () => {
  it('in dim light it depends on passive Perception, in plain view everyone sees you', () => {
    const { t, sees, how } = room('dim', [15]);
    expect(sees('Bo', 'Ann')).toBe(true);
    t.map({ m: 'hide', id: t.id('Ann') });
    expect(t.e.map!.tokens[t.id('Ann')].stealth).toBe(16);
    expect([sees('Bo', 'Ann'), sees('Ann', 'Bo')]).toEqual([false, true]);
    expect(how('Ann')).toEqual({ Bo: 'no', Cy: 'no' });
    // a poor roll is matched
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 10 } });
    expect(sees('Bo', 'Ann')).toBe(true);
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 30 } }).map({ m: 'set', put: { light: 'bright' } });
    expect([sees('Bo', 'Ann'), sees('Cy', 'Ann')]).toEqual([true, true]);
  });
  it('one roll a turn, with your own die if you like, and it lasts into the next round', () => {
    const { t } = room('dim');
    const ann = t.id('Ann');
    t.map({ m: 'hide', id: ann, die: 18 });
    expect(t.e.map!.tokens[ann].stealth).toBe(19);
    expect(() => t.map({ m: 'hide', id: ann, die: 20 })).toThrow('already rolled');
    t.do({ do: 'next' }).do({ do: 'next' }).do({ do: 'next' });
    expect(t.e.map!.tokens[ann]).toMatchObject({ stealth: 19 });
    t.map({ m: 'hide', id: ann, die: 2 }).map({ m: 'reveal', id: ann });
    expect(t.e.map!.tokens[ann].stealth).toBeUndefined();
  });
  it('allies who share sight point each other out', () => {
    const { t, sees, keen } = room('dim');
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 14 } });
    keen.Cy = 14;
    expect([sees('Cy', 'Ann'), sees('Bo', 'Ann')]).toEqual([true, false]);
    t.map({ m: 'team', ids: t.ids('Bo', 'Cy'), to: 'two' });
    expect(sees('Bo', 'Ann')).toBe(true);
  });
});

describe('being invisible', () => {
  it('nobody sees you, even badly hidden; the DM is told who would hear', () => {
    const { t, sees, how } = room('bright');
    t.map({ m: 'vanish', id: t.id('Ann'), on: true });
    expect(t.play('Ann').conditions).toEqual(['Invisible']);
    expect([sees('Bo', 'Ann'), sees('Cy', 'Ann')]).toEqual([false, false]);
    // without hiding, anyone within 30 feet notices; hiding, the total has to beat their passive 10
    expect(how('Ann')).toEqual({ Bo: 'hears', Cy: 'no' });
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 11 } });
    expect(how('Ann')).toEqual({ Bo: 'no', Cy: 'no' });
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 5 } });
    expect([sees('Bo', 'Ann'), how('Ann')]).toEqual([false, { Bo: 'hears', Cy: 'no' }]);
    t.map({ m: 'vanish', id: t.id('Ann'), on: false }).map({ m: 'vanish', id: t.id('Ann'), on: false });
    expect(t.play('Ann').conditions).toEqual([]);
    expect(sees('Bo', 'Ann')).toBe(true);
  });
  it('blindsight finds the invisible and the hidden', () => {
    const t = tableOf([hero('Ann')]).do({ do: 'add-characters', ids: ['Ann'] });
    t.do({
      do: 'add-monsters',
      qty: 1,
      block: {
        id: 'bat',
        name: 'Bat',
        size: 'Tiny',
        type: 'beast',
        ac: 12,
        hp: 5,
        speed: '30 ft.',
        cr: 0,
        senses: 'blindsight 60 ft., passive perception 11',
        scores: { str: 2, dex: 15, con: 8, int: 2, wis: 12, cha: 4 },
      },
    } as never);
    t.map({ m: 'new', cols: 20, rows: 5 })
      .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bat')]: [8, 2] } })
      .map({ m: 'vanish', id: t.id('Ann'), on: true })
      .map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 30 } });
    const l = sights({ combatants: t.e.combatants, map: t.e.map! }, t.people()).noticing(t.id('Ann'));
    expect(l).toMatchObject([{ passive: 11, needs: 30, feet: 30, how: 'sees' }]);
  });
});

it('on real devices: an invisible player walks about, and nothing about them reaches a rival or the table', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const join = async (name: string, hero_: string) => {
    const p = await call('POST', 'profiles', { name });
    return { cookie: p.cookie, char: await fighter({ cookie: p.cookie, id: p.body.id }, hero_) };
  };
  const ann = await join('Ann', 'Aria');
  const ben = await join('Ben', 'Bo');
  const id = (await call('POST', 'fights', { name: 'Arena', edition: '2014' }, dm)).body.id;
  const act = async (op: unknown) => {
    const r = await call('POST', `fights/${id}/do`, op, dm);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  await act({ do: 'add-characters', ids: [ann.char, ben.char] });
  await act({ do: 'map', map: { m: 'new', cols: 12, rows: 6 } });
  const { e } = (await call('GET', `fights/${id}`, undefined, dm)).body;
  const [a, b] = [ann.char, ben.char].map((c) => e.combatants.find((x: any) => x.character === c).id);
  await act({ do: 'map', map: { m: 'place', at: { [a]: [2, 2], [b]: [6, 2] } } });
  await act({ do: 'ffa', on: true });
  await act({ do: 'start', rolls: { [a]: 20, [b]: 10 } });
  await call('POST', 'table/show', { id }, dm);
  const token = (await call('POST', 'table/link', {}, dm)).body.token;
  const map = async (cookie: string) => (await call('GET', 'table/map', undefined, cookie)).body;
  const send = (m: unknown, cookie = ann.cookie) => call('POST', 'table', { do: 'map', map: m }, cookie);
  expect(JSON.stringify(await map(ben.cookie))).toContain('Aria');

  // not someone else's, and not out of turn
  expect((await send({ m: 'vanish', id: a, on: true }, ben.cookie)).status).toBe(403);
  expect((await send({ m: 'vanish', id: b, on: true }, ben.cookie)).status).toBe(409);
  const mine = (await send({ m: 'vanish', id: a, on: true })).body;
  expect(mine.map.mine[0]).toMatchObject({ invisible: true });
  expect((await send({ m: 'hide', id: a, die: 3 })).body.map.mine[0].hiding).toBeGreaterThan(0);
  expect((await send({ m: 'step', id: a, dx: 1, dy: 0, from: [2, 2] })).status).toBe(200);
  expect((await map(ann.cookie)).map.tokens.find((t: any) => t.id === a)).toMatchObject({ x: 3, y: 2 });

  for (const got of [
    await map(ben.cookie),
    (await call('GET', 'table', undefined, ben.cookie)).body,
    (await call('GET', `screen/${token}/map`)).body,
    (await call('GET', `screen/${token}`)).body,
  ]) {
    const text = JSON.stringify(got);
    expect(text.length).toBeGreaterThan(20);
    expect(text).not.toContain('Aria');
    expect(text).not.toContain(a);
  }
  // the DM still sees it all, and what was rolled
  const full = (await call('GET', `fights/${id}`, undefined, dm)).body.e;
  expect(full.map.tokens[a]).toMatchObject({ x: 3, hid: true });
  expect(full.log.some((l: any) => /hides: Stealth/.test(l.text))).toBe(true);
  // visible again, and back on the rival's map
  await send({ m: 'reveal', id: a });
  await send({ m: 'vanish', id: a, on: false });
  expect(JSON.stringify(await map(ben.cookie))).toContain('Aria');
});
