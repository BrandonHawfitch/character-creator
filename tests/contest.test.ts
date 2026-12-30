import { describe, expect, it, vi } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { fallen, healthOf, playerView } from '../shared/fight/index.ts';
import { bodies, eyesOf, feetBetween, sights, stepTo } from '../shared/map/index.ts';
import { testApp } from './app.ts';
import { c14 } from './helpers.ts';
import { hero, rolls, table } from './table.ts';

describe('free-for-all', () => {
  it('puts everyone on their own, latecomers too, and makes rivals block the way', () => {
    const t = table(['Ann', 'Bo']).map({ m: 'new', cols: 10, rows: 5 });
    t.map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [3, 2] } });
    const step = () => {
      const s = { combatants: t.e.combatants, map: t.e.map!, ffa: t.e.ffa };
      const all = bodies(s, t.people());
      return stepTo(
        t.e.map!,
        all.find((b) => b.id === t.id('Ann'))!,
        1,
        0,
        all,
        { edition: '2014', diagonals: 'simple' },
      );
    };
    expect(step()).toMatchObject({ ok: true, shared: true });
    t.do({ do: 'ffa', on: true });
    expect(t.e.map!.teams).toEqual({ [t.id('Ann')]: '', [t.id('Bo')]: '' });
    expect(step()).toMatchObject({ ok: false, why: 'An enemy is in the way.' });
    // the server says no as well
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 5 }) });
    expect(() => t.map({ m: 'step', id: t.id('Ann'), dx: 1, dy: 0, from: [2, 2] })).toThrow('An enemy is in the way.');
    // allies may pass each other
    t.map({ m: 'team', ids: [t.id('Ann'), t.id('Bo')], to: 'two' });
    expect(step().ok).toBe(true);
    t.all.set('Dee', hero('Dee'));
    t.do({ do: 'add-characters', ids: ['Dee'] });
    expect(t.e.map!.teams[t.id('Dee')]).toBe('');
    t.do({ do: 'ffa', on: false });
    expect(t.e.map!.teams).toEqual({ [t.id('Ann')]: 'two', [t.id('Bo')]: 'two' });
  });
  it('shows rivals in words only, with or without a map, and on the table too', () => {
    const t = table();
    expect(t.view('ann').combatants.find((c) => c.name === 'Bo')!.hp).toBeDefined();
    t.do({ do: 'ffa', on: true });
    for (const me of ['ann', undefined])
      for (const c of t.view(me).combatants)
        expect(!!c.hp, `${c.name} for ${me}`).toBe(me === 'ann' && c.name === 'Ann');
    t.map({ m: 'new', cols: 5, rows: 5 }).map({ m: 'set', put: { open: true } });
    expect(t.view('ann').combatants.find((c) => c.name === 'Bo')).not.toHaveProperty('hp');
  });
  it('has a word for the last quarter', () => {
    expect([100, 60, 50, 26, 25, 1, 0].map((n) => healthOf(n, 100))).toEqual([
      'healthy',
      'hurt',
      'bloodied',
      'bloodied',
      'critical',
      'critical',
      'down',
    ]);
    expect(healthOf(1, 1)).toBe('healthy');
  });
});

describe('knocked out', () => {
  it('leaves the fight and the map with 1 hit point, and keeps the order', () => {
    const t = table(['Ann', 'Bo', 'Cy', 'Di']).map({ m: 'new', cols: 10, rows: 5 }).do({ do: 'ffa', on: true });
    t.map({
      m: 'place',
      at: Object.fromEntries(['Ann', 'Bo', 'Cy', 'Di'].map((n, i) => [t.id(n), [i * 2, 0] as [number, number]])),
    });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 15, Cy: 10, Di: 5 }) });
    // Ann's effect lasts until her turn; once she is out, it ends with whoever follows
    t.do({ do: 'tag', ids: [t.id('Cy')], text: 'Burning', of: t.id('Ann'), until: 'start', left: 1 });
    t.do({ do: 'hp', ids: [t.id('Ann')], kind: 'damage', amount: 999 }).do({ do: 'knock-out', ids: [t.id('Ann')] });
    expect(t.by('Ann')).toMatchObject({ out: true, ko: 4, initiative: null });
    expect(t.e.map!.tokens[t.id('Ann')]).toBeUndefined();
    expect(t.people().Ann).toMatchObject({ hp: 1, death: { success: 0, fail: 0 } });
    expect(t.e.active).toBe(t.id('Bo'));
    expect(t.by('Cy').tags[0].of).toBe(t.id('Bo'));
    expect(t.all.get('Ann')!.play.turn).toBeNull();
    expect(t.view('ann')).toMatchObject({ out: true, ffa: true, fallen: [{ name: 'Ann', place: 4, mine: true }] });
    expect(t.view('bo')).not.toHaveProperty('out');
    // two at once share a place, and only one is left
    t.do({ do: 'knock-out', ids: [t.id('Bo'), t.id('Cy')] });
    expect(fallen(t.e).map((c) => [c.character, c.ko])).toEqual([
      ['Bo', 2],
      ['Cy', 2],
      ['Ann', 4],
    ]);
    expect(t.notes).toContain('Di is the last one standing.');
    t.do({ do: 'knock-out', ids: [t.id('Di')] });
    expect(t.by('Di').ko).toBeUndefined();
    // the places outlive the fight, and the next one starts clean
    t.do({ do: 'end' });
    expect(fallen(t.e)).toHaveLength(3);
    t.do({ do: 'start' });
    expect(fallen(t.e)).toHaveLength(0);
  });
  it('someone hurt without reaching 0 keeps their hit points, and coming back fixes the places', () => {
    const t = table(['Ann', 'Bo', 'Cy', 'Di']).do({ do: 'start' });
    const full = t.people().Ann.hp;
    t.do({ do: 'hp', ids: [t.id('Ann')], kind: 'damage', amount: 3 })
      .do({ do: 'knock-out', ids: [t.id('Ann')] })
      .do({ do: 'knock-out', ids: [t.id('Bo')] });
    expect(t.people().Ann.hp).toBe(full - 3);
    t.do({ do: 'fight', ids: [t.id('Ann')], on: true });
    expect(t.by('Bo').ko).toBe(4);
    expect(t.order()).toContain('Ann');
    t.do({ do: 'knock-out', ids: [t.id('Cy')] });
    expect(t.by('Cy').ko).toBe(3);
  });
});

describe('a race', () => {
  const race = () => {
    const names = ['Ann', 'Bo', 'Cy', 'Di', 'Ed'];
    const t = table(names).map({ m: 'new', cols: 10, rows: 5 }).do({ do: 'ffa', on: true });
    t.map({
      m: 'place',
      at: Object.fromEntries(names.map((n, i) => [t.id(n), [i * 2, 0] as [number, number]])),
    });
    for (const x of [0, 4]) t.map({ m: 'thing', put: { id: `key${x}`, name: 'Key', color: '#d9a400', x, y: 0 } });
    t.do({ do: 'start' });
    return t;
  };
  const places = (t: ReturnType<typeof race>) => fallen(t.e).map((c) => [c.character, c.ko, !!c.won]);
  it('whoever finishes takes the best place left, and whoever is knocked out the worst', () => {
    const t = race();
    t.do({ do: 'finish', ids: [t.id('Ann')] });
    expect(t.view('ann')).toMatchObject({ out: true, fallen: [{ name: 'Ann', place: 1, won: true, mine: true }] });
    expect(t.e.map!.tokens[t.id('Ann')]).toBeUndefined();
    t.do({ do: 'knock-out', ids: [t.id('Bo')] }).do({ do: 'finish', ids: [t.id('Cy')] });
    expect(places(t)).toEqual([
      ['Ann', 1, true],
      ['Cy', 2, true],
      ['Bo', 5, false],
    ]);
    // one left standing in a race hasn't won it
    t.do({ do: 'knock-out', ids: [t.id('Di')] });
    expect(t.by('Di').ko).toBe(4);
    expect(t.notes).toEqual([]);
  });
  it('coming back moves up only those who finished later', () => {
    const t = race();
    for (const n of ['Ann', 'Bo', 'Cy']) t.do({ do: 'finish', ids: [t.id(n)] });
    t.do({ do: 'knock-out', ids: [t.id('Di')] }).do({ do: 'fight', ids: [t.id('Bo')], on: true });
    expect(places(t)).toEqual([
      ['Ann', 1, true],
      ['Cy', 2, true],
      ['Di', 5, false],
    ]);
    expect(t.by('Bo').won).toBeUndefined();
  });
  it('takes along what they carry, while a knock-out leaves it there', () => {
    const t = race();
    const [a, c] = t.e.map!.things!.map((x) => x.id);
    t.map({ m: 'take', id: t.id('Ann'), thing: a }).map({ m: 'take', id: t.id('Cy'), thing: c });
    t.do({ do: 'finish', ids: [t.id('Ann')] });
    expect(t.e.map!.things!.map((x) => x.id)).toEqual([c]);
    t.do({ do: 'knock-out', ids: [t.id('Cy')] });
    expect(t.e.map!.things).toMatchObject([{ id: c, x: 4, y: 0 }]);
    expect(t.e.map!.things![0].by).toBeUndefined();
  });
});

describe('turns', () => {
  it('an Arena entry always acts on its number and loses ties', () => {
    const t = table(['Ann', 'Bo'], { group: 'name', reroll: true }).do({
      do: 'add-monsters',
      block: c14.monsters.goblin,
      qty: 2,
    });
    t.do({ do: 'add-quick', name: 'Arena', hp: 1, ac: 10, init: 20, side: 'foe', exact: true });
    expect(t.by('Arena')).toMatchObject({ initiative: 20, fixed: true });
    expect(t.by('Arena').group).toBeUndefined();
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 3 }) });
    expect(t.order().slice(0, 2)).toEqual(['Ann', 'Arena']);
    t.do({ do: 'roll-initiative' });
    expect(t.by('Arena').initiative).toBe(20);
    for (let i = 0; i < 5; i++) t.do({ do: 'next' });
    expect([t.e.round, t.by('Arena').initiative]).toEqual([2, 20]);
    t.do({ do: 'end' }).do({ do: 'reset' });
    expect(t.by('Arena').initiative).toBe(20);
    t.do({ do: 'start' }).do({ do: 'add-quick', name: 'Trap', hp: 1, ac: 10, init: 15, side: 'foe', exact: true });
    expect(t.by('Trap').initiative).toBe(15);
  });
  it('players see the arena’s turn though it is nowhere on the map, unless it is hidden or stands somewhere', () => {
    const t = table(['Ann', 'Bo'])
      .map({ m: 'new', cols: 5, rows: 5 })
      .do({ do: 'add-quick', name: 'Arena', hp: 1, ac: 10, init: 25, side: 'foe', exact: true })
      .do({ do: 'start' });
    const view = () => playerView(t.e, t.people(), t.settings, 'ann', [], (c) => c.character === 'Ann');
    expect(view().combatants[0]).toMatchObject({ name: 'Arena', active: true });
    expect(view().between).toBeUndefined();
    expect(view().combatants[0]).not.toHaveProperty('health');
    expect(view().combatants[0]).not.toHaveProperty('hp');
    t.do({ do: 'set', ids: [t.id('Arena')], put: { hidden: true } });
    expect(view()).toMatchObject({ between: true });
    expect(JSON.stringify(view())).not.toContain('Arena');
    t.do({ do: 'set', ids: [t.id('Arena')], put: { hidden: false } }).map({
      m: 'place',
      at: { [t.id('Arena')]: [4, 4] },
    });
    expect(view()).toMatchObject({ between: true });
  });
  it('time runs for a character’s turn, not for the DM’s', () => {
    const t = table(['Ann', 'Bo'], { limit: 30 }).do({
      do: 'add-quick',
      name: 'Arena',
      hp: 1,
      ac: 10,
      init: 20,
      side: 'foe',
      exact: true,
    });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 25, Bo: 3 }) });
    expect(t.view('bo')).toMatchObject({ limit: 30, turnAt: expect.any(Number) });
    t.do({ do: 'more-time', seconds: 30 });
    expect(t.view().limit).toBe(60);
    t.do({ do: 'next' });
    expect(t.view().limit).toBeUndefined();
    expect(t.view().turnAt).toBeUndefined();
    t.do({ do: 'next' });
    expect(t.view().limit).toBe(30);
    // whose turn it is stays a secret when nobody may know
    expect(playerView(t.e, t.people(), t.settings, 'ann', [], (c) => c.character === 'Ann')).not.toHaveProperty(
      'limit',
    );
  });
});

describe('height and senses', () => {
  it('counts for distance, passes over others and rough ground, and stops at the ceiling', () => {
    const t = table(['Ann', 'Bo']).map({ m: 'new', cols: 10, rows: 5 }).do({ do: 'ffa', on: true });
    t.map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [3, 2] } }).map({ m: 'ground', at: [23], to: 'd' });
    t.map({ m: 'token', ids: [t.id('Ann')], put: { height: 40 } });
    const all = () => bodies({ combatants: t.e.combatants, map: t.e.map!, ffa: true }, t.people());
    const me = () => all().find((b) => b.id === t.id('Ann'))!;
    expect(stepTo(t.e.map!, me(), 1, 0, all(), { edition: '2014', diagonals: 'simple' })).toEqual({
      ok: true,
      cost: 5,
    });
    expect(
      feetBetween(
        me(),
        all().find((b) => b.id === t.id('Bo'))!,
      ),
    ).toBe(40);
    t.map({ m: 'set', put: { ceiling: 10 } });
    expect(t.e.map!.tokens[t.id('Ann')].height).toBe(10);
    t.map({ m: 'token', ids: [t.id('Ann')], put: { height: 60 } });
    expect(t.e.map!.tokens[t.id('Ann')].height).toBe(10);
    t.map({ m: 'token', ids: [t.id('Ann')], put: { height: 0 } });
    expect(t.e.map!.tokens[t.id('Ann')].height).toBeUndefined();
  });
  it('Tremorsense works while blinded', () => {
    const t = table(['Ann']).do({
      do: 'add-monsters',
      block: { ...c14.monsters.goblin, senses: 'tremorsense 30 ft.' },
      qty: 1,
    });
    t.do({ do: 'add-monsters', block: { ...c14.monsters.orc, senses: '' }, qty: 1 }).map({
      m: 'new',
      cols: 20,
      rows: 5,
    });
    const [g, o] = [t.e.combatants[1], t.e.combatants[2]];
    t.map({ m: 'place', at: { [g.id]: [0, 0], [o.id]: [5, 0], [t.id('Ann')]: [9, 0] } }).do({
      do: 'tag',
      ids: [g.id],
      text: 'Blinded',
    });
    expect(eyesOf(g).sharp).toBe(30);
    const see = sights({ combatants: t.e.combatants, map: t.e.map! }, t.people());
    expect([see.sees([g.id], o), see.sees([g.id], t.by('Ann'))]).toEqual([true, false]);
  });
});

it('once per event: only a new event brings it back', () => {
  let c = hero('Ann');
  const s0 = compute(c, c14);
  const s = {
    ...s0,
    resources: [...s0.resources, { ...s0.resources[0], id: 'relic', name: 'Relic', max: 1, reset: 'event' as const }],
  };
  c = K.useResource(c, s, 'relic', 1);
  expect([K.shortRest(c, s), K.longRest(c, s)].map((x) => x.play.resourcesUsed.relic)).toEqual([1, 1]);
  c = K.toggleCondition(K.damage(c, s, 5).c, 'Prone');
  const plain = K.newEvent(c, s);
  expect([plain.play.resourcesUsed.relic, plain.play.hp, plain.play.conditions]).toEqual([
    undefined,
    c.play.hp,
    ['Prone'],
  ]);
  expect(K.newEvent(c, s, { heal: true, clear: true }).play).toMatchObject({ hp: null, conditions: [] });
});

// ---------------------------------------------------------------- the server, with a full table

const { url, call, join, fighter } = testApp('contest');
/** Listens like an open page, and keeps every "ping" it hears. */
async function ear(u: string, cookie = '') {
  const stop = new AbortController();
  const pings: any[] = [];
  const r = await fetch(url(u), { headers: { cookie }, signal: stop.signal });
  void (async () => {
    let buf = '';
    try {
      for await (const x of r.body as any) {
        buf += Buffer.from(x).toString();
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const m = /^event: ping\ndata: (.*)$/m.exec(buf.slice(0, i));
          if (m) pings.push(JSON.parse(m[1]));
          buf = buf.slice(i + 2);
        }
      }
    } catch {
      /* closed */
    }
  })();
  return { pings, stop: () => stop.abort() };
}

it('ten players in a free-for-all: turns, knockouts, watching and pointing', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const players: { cookie: string; char: string; name: string }[] = [];
  for (let i = 0; i < 10; i++) {
    const p = await join(`P${i}`);
    const char = await fighter(p, `Hero ${i}`);
    players.push({ cookie: p.cookie, char, name: `Hero ${i}` });
  }
  const id = (await call('POST', 'fights', { name: 'Pit', edition: '2014' }, dm)).body.id;
  const run = async (op: unknown) => {
    const r = await call('POST', `fights/${id}/do`, op, dm);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  await call('PUT', 'table/settings', { limit: 30 }, dm);
  await run({ do: 'add-characters', ids: players.map((p) => p.char) });
  await run({ do: 'map', map: { m: 'new', cols: 40, rows: 24 } });
  const { e } = await run({ do: 'ffa', on: true });
  const cid = (p: { char: string }) => e.combatants.find((c: any) => c.character === p.char).id as string;
  // a wall down the middle: 0 to 4 on the left, the others on the right
  await run({
    do: 'map',
    map: { m: 'walls', set: Object.fromEntries(Array.from({ length: 24 }, (_, y) => [`20,${y},v`, 'wall'])) },
  });
  await run({
    do: 'map',
    map: {
      m: 'place',
      at: Object.fromEntries(players.map((p, i) => [cid(p), [i < 5 ? 2 + i * 3 : 22 + (i - 5) * 3, 4]])),
    },
  });
  await run({ do: 'start', rolls: Object.fromEntries(players.map((p, i) => [cid(p), 30 - i])) });

  const token = (await call('POST', 'table/link', {}, dm)).body.token;
  const ears = await Promise.all([...players.map((p) => ear('live', p.cookie)), ear(`screen/${token}/live`)]);
  const map = async (i: number) => (await call('GET', 'table/map', undefined, players[i].cookie)).body;
  expect(await map(0)).toMatchObject({ limit: 30, map: { mine: [{ turn: true }] } });
  expect((await map(0)).map.tokens.map((t: any) => t.name).sort()).toEqual(players.slice(0, 5).map((p) => p.name));
  // rivals are marked as such, without saying who has teamed up with whom
  await run({ do: 'map', map: { m: 'team', ids: [cid(players[1]), cid(players[2])], to: 'two' } });
  const seen = (await map(0)).map.tokens;
  expect(new Set(seen.map((t: any) => t.camp)).size).toBe(5);
  expect(seen.filter((t: any) => t.foe)).toHaveLength(4);
  expect((await map(1)).map.tokens.filter((t: any) => t.mate).map((t: any) => t.name)).toEqual(['Hero 2']);
  // neither page for the whole party gives exact health away
  for (const c of (await call('GET', 'table/party', undefined, players[3].cookie)).body)
    expect(c.hp !== undefined, c.name).toBe(c.id === players[3].char);

  // everyone takes a turn while all ten pages keep up
  const times: number[] = [];
  for (let i = 0; i < 10; i++) {
    const p = players[i];
    for (let k = 0; k < 3; k++) {
      const [x, y] = [i < 5 ? 2 + i * 3 : 22 + (i - 5) * 3, 4 + k];
      const t = performance.now();
      const r = await call(
        'POST',
        'table',
        { do: 'map', map: { m: 'step', id: cid(p), dx: 0, dy: 1, from: [x, y] } },
        p.cookie,
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const all = await Promise.all(players.map((_, j) => map(j)));
      times.push(performance.now() - t);
      for (const [j, m] of all.entries())
        expect(
          m.map.tokens.some((o: any) => o.name === p.name),
          `${p.name} for ${j}`,
        ).toBe(i < 5 === j < 5);
    }
    expect((await call('POST', 'table', { do: 'end-turn', id: cid(p) }, p.cookie)).status).toBe(200);
  }
  console.log(
    `a step, with all ten maps fetched again: ${Math.round(times.sort((a, b) => a - b)[15])} ms usually, ${Math.round(times.at(-1)!)} ms at worst`,
  );

  // out: they watch it all, and can't act
  await run({ do: 'knock-out', ids: [cid(players[9])] });
  const ghost = await map(9);
  expect(ghost).toMatchObject({ out: true, map: { mine: [] } });
  expect(ghost.map.tokens).toHaveLength(9);
  expect(ghost.map.tokens.every((t: any) => t.hp === undefined)).toBe(true);
  expect(
    (
      await call(
        'POST',
        'table',
        { do: 'suggest', targets: [cid(players[0])], kind: 'damage', amount: 5 },
        players[9].cookie,
      )
    ).status,
  ).toBe(403);
  await run({ do: 'set', ids: [cid(players[4])], put: { hidden: true } });
  expect((await map(9)).map.tokens).toHaveLength(8);
  await call('PUT', 'table/settings', { watch: 'table' }, dm);
  expect((await map(9)).map.tokens).toHaveLength(0); // nobody is in everyone's view
  await run({ do: 'set', ids: [cid(players[4])], put: { hidden: false } });

  // pointing at a square: a sound beside Hero 0, someone chosen, then everyone
  const ping = (b: object, cookie = dm) => call('POST', 'table/ping', { fight: id, x: 2, y: 8, ...b }, cookie);
  expect((await ping({}, players[0].cookie)).status).toBe(403);
  expect((await ping({ within: 15 })).body.heard).toEqual(['Hero 0', 'Hero 1']);
  expect((await ping({ ids: [cid(players[7])] })).body.heard).toEqual(['Hero 7']);
  await vi.waitFor(() => expect(ears.map((x) => x.pings.length)).toEqual([1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0]));
  expect((await ping({})).body.heard).toBeNull();
  await vi.waitFor(() => expect(ears.map((x) => x.pings.length)).toEqual([2, 2, 1, 1, 1, 1, 1, 2, 1, 1, 1]));
  expect((await ping({ x: 99 })).status).toBe(400);
  // taking the knockout back puts them on the map again
  for (let i = 0; i < 6; i++) {
    const r = await call('POST', `fights/${id}/undo`, {}, dm);
    if (r.body.e.combatants.every((c: any) => !c.ko)) break;
  }
  expect((await map(9)).map.mine).toHaveLength(1);
  ears.forEach((x) => x.stop());
}, 60_000);
