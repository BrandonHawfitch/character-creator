import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { chipsOf, landsOn, ledger, NEW, playerTourney, pool, RULES, standings, type Tourney, type Trial } from '../shared/tourney.ts';
import { newCharacter } from '../shared/types.ts';

const folk = ['ann', 'ben', 'cy', 'di'].map((id) => ({ id, name: id.toUpperCase(), owner: `p-${id}` }));
const games = [{ id: 'g1', name: 'Pit' }, { id: 'g2', name: 'Hill' }, { id: 'g3', name: 'Golems', team: true }];
const make = (t: Partial<Trial>, more: Partial<Tourney> = {}): Tourney => ({ ...structuredClone(NEW), on: true, folk, now: 't1', trials: [{ id: 't1', name: 'One', games, shown: true, ...t }], ...more });
const pointsOf = (t: Tourney) => Object.fromEntries(standings(t).map((s) => [s.id, s.points]));
const purse = (t: Tourney) => Object.fromEntries(standings(t).map((s) => [s.id, s.chips]));

describe('votes', () => {
  it('gives a ticket for each vote, and none to games nobody chose', () => {
    const p = pool(make({ vote: { open: true, for: { ann: 'g1', ben: 'g1', cy: 'g2' }, more: { cy: ['g2'] } } }).trials[0]);
    expect(p).toEqual({ list: [{ game: 'g1', n: 2 }, { game: 'g2', n: 2 }], of: 4, sure: false });
    expect([1, 2, 3, 4].map((r) => landsOn(p.list, r))).toEqual(['g1', 'g1', 'g2', 'g2']);
  });
  it('a unanimous vote can’t be broken with bought tickets, which then cost nothing', () => {
    const t = make({ vote: { open: false, for: { ann: 'g1', ben: 'g1' }, more: { ben: ['g2'] } } });
    expect(pool(t.trials[0])).toEqual({ list: [{ game: 'g1', n: 2 }], of: 2, sure: true });
    expect(chipsOf(t, 'ben')).toBe(10);
    t.trials[0].vote!.for.cy = 'g2';
    expect(chipsOf(t, 'ben')).toBe(8);
  });
});

describe('points and Chips', () => {
  const places = [['ann'], ['ben'], ['cy'], ['di']];
  it('pays places, and doubles only the place for an Ace', () => {
    const t = make({ chosen: 'g1', result: { places, crowd: ['ben'], mvp: [] } }, { aces: { ben: 't1', cy: 'other' } });
    expect(pointsOf(t)).toEqual({ ann: 5, ben: 7, cy: 1, di: 0 });
  });
  it('shares a tied place and leaves the next one empty', () => { expect(pointsOf(make({ chosen: 'g1', result: { places: [['ann', 'ben'], ['cy'], ['di']] } }))).toEqual({ ann: 5, ben: 5, cy: 1, di: 0 }); });
  it('settles bets as the rules say', () => {
    const bets = { open: false, list: { ann: { on: 'ann', kind: 'win' as const, n: 2 }, ben: { on: 'ann', kind: 'win' as const, n: 2 }, cy: { on: 'ben', kind: 'top' as const, n: 3 }, di: { on: 'di', kind: 'top' as const, n: 5 } } };
    expect(purse(make({ chosen: 'g1', bets }))).toEqual({ ann: 8, ben: 8, cy: 7, di: 5 }); // held until it is settled
    expect(purse(make({ chosen: 'g1', bets, result: { places } }))).toEqual({ ann: 12, ben: 14, cy: 13, di: 5 });
  });
  it('halves the profit of a late bet, rounded down', () => { expect(chipsOf(make({ chosen: 'g1', bets: { open: false, list: { cy: { on: 'ben', kind: 'top', n: 3, half: true } } }, result: { places } }), 'cy')).toBe(11); });
  it('settles wagers by who placed higher, and gives them back on a tie', () => {
    const duels = [{ id: 'd', from: 'di', to: 'ben', n: 4, yes: true }, { id: 'e', from: 'ann', to: 'cy', n: 2 }];
    expect(purse(make({ chosen: 'g1', duels, result: { places } }))).toEqual({ ann: 10, ben: 14, cy: 10, di: 6 });
    expect(chipsOf(make({ chosen: 'g1', duels, result: { places: [['ben', 'di']] } }), 'di')).toBe(10);
  });
  it('team games: points for each member, bets on teams, points of their own', () => {
    const sides = [{ id: 's1', name: 'Red', who: ['ann', 'ben'] }, { id: 's2', name: 'Blue', who: ['cy', 'di'] }];
    const bets = { open: false, list: { di: { on: 's1', kind: 'win' as const, n: 5 } } };
    const t = make({ chosen: 'g3', sides, bets, result: { places: [['s1'], ['s2']], mvp: ['cy'] } });
    expect(pointsOf(t)).toEqual({ ann: 4, ben: 4, cy: 1, di: 0 }); expect(chipsOf(t, 'di')).toBe(15);
    expect(pointsOf(make({ chosen: 'g3', sides, result: { places: [['s1'], ['s2']], points: [5, 3] } }))).toEqual({ ann: 5, ben: 5, cy: 3, di: 3 });
  });
  it('correcting a result corrects everything after it', () => {
    const t = make({ chosen: 'g1', result: { places }, bets: { open: false, list: { di: { on: 'ann', kind: 'win', n: 1 } } } });
    t.trials[0].result = { places: [['di'], ['ann']] };
    expect(pointsOf(t)).toEqual({ ann: 3, ben: 0, cy: 0, di: 5 }); expect(chipsOf(t, 'di')).toBe(9);
  });
  it('ends with Chips turned into points, and Chips breaking ties', () => {
    const extra = [{ id: 'x', at: 1, who: 'ann', points: 0, chips: 30, why: 'x' }, { id: 'y', at: 1, who: 'ben', points: 0, chips: 2, why: 'x' }];
    const t = make({}, { extra, finished: true });
    expect(standings(t).map((s) => [s.id, s.rank, s.points, s.chips])).toEqual([['ann', 1, 3, 40], ['ben', 2, 2, 12], ['cy', 3, 2, 10], ['di', 3, 2, 10]]);
    expect(standings({ ...t, rules: { ...RULES, swapAbove: 10 } }).map((s) => s.points)).toEqual([3, 0, 0, 0]);
  });
  it('tells a player nothing about other people’s votes, bets, Chips or Aces, nor about a secret trial', () => {
    const t = make({ chosen: 'g1', vote: { open: true, for: { ann: 'g1', ben: 'g2' }, more: {} }, bets: { open: true, list: { ben: { on: 'cy', kind: 'win', n: 4 } } }, duels: [{ id: 'dd', from: 'ben', to: 'cy', n: 1 }] }, { aces: { ben: 't1' }, extra: [{ id: 'q', at: 1, who: 'ben', points: 0, chips: 3, why: 'bribe' }] });
    t.trials.push({ id: 't2', name: 'The Beast', secret: true, games: [{ id: 'z', name: 'Beast' }] }, { id: 't3', name: 'Two', games: [{ id: 'y', name: 'Later game' }] });
    const s = JSON.stringify(playerTourney(t, 'p-ann', 5));
    for (const x of ['Beast', 't2', 'Later game', 'bribe', '"dd"', '"kind"', '"ace"', '"for"']) expect(s, x).not.toContain(x);
    expect(JSON.stringify(ledger(t))).toContain('bribe');
  });
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-tourney-'));
const app = createApp({ data: dir });
let base = '';
beforeAll(async () => { await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`; });
afterAll(async () => { await app.store.flush(); app.server.closeAllConnections(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const call = async (method: string, url: string, body?: unknown, cookie = '') => { const r = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: (await r.json()) as any }; };

it('a whole evening with ten players, all voting and betting at once', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const T = (b: object, c = dm) => call('POST', 'tourney', b, c);
  const ok = async (b: object, c = dm) => { const r = await T(b, c); expect(r.status, JSON.stringify([b, r.body])).toBe(200); return r.body; };
  const pl: { c: string; id: string }[] = [];
  for (let i = 0; i < 10; i++) {
    const p = await call('POST', 'profiles', { name: `P${i}` });
    const c = newCharacter('2014', p.body.id, 'x');
    const r = await call('POST', 'characters', { ...c, name: `Hero ${i}`, build: { ...c.build, done: true, species: 'human', abilities: { method: 'manual', base: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, levels: [{ class: 'fighter', hp: 10 }] } }, p.cookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200); pl.push({ c: p.cookie, id: r.body.id });
  }
  await ok({ do: 'folk', ids: pl.map((p) => p.id) });
  await ok({ do: 'trial', trial: { id: 't1', name: 'Arena', games: [{ id: 'a', name: 'Pit' }, { id: 'b', name: 'Hill' }] } });
  await ok({ do: 'trial', trial: { id: 'zz', name: 'The Beast', secret: true, games: [{ id: 'q', name: 'Beast' }] } });
  expect((await call('GET', 'tourney', undefined, pl[0].c)).body.seen).toBeUndefined(); // switched off
  expect((await T({ do: 'ace', who: pl[0].id, trial: 't1' }, pl[0].c)).status).toBe(409);
  await ok({ do: 'set', on: true });
  expect((await T({ do: 'ace', who: pl[0].id, trial: 'zz' }, pl[0].c)).body.error).not.toContain('Beast');
  await ok({ do: 'ace', who: pl[0].id, trial: 't1' }, pl[0].c);
  expect((await T({ do: 'ace', who: pl[1].id, trial: 't1' }, pl[0].c)).status).toBe(403);
  expect((await T({ do: 'vote-open', trial: 't1' }, pl[0].c)).status).toBe(403);
  expect((await T({ do: 'vote', who: pl[0].id, game: 'a' }, pl[0].c)).status).toBe(404);

  await ok({ do: 'vote-open', trial: 't1', seconds: 60 });
  await Promise.all(pl.map((p, i) => ok({ do: 'vote', who: p.id, game: i < 6 ? 'a' : 'b' }, p.c)));
  await ok({ do: 'ticket', who: pl[9].id, game: 'b' }, pl[9].c);
  expect((await T({ do: 'ticket', who: pl[9].id, game: 'b' }, pl[9].c)).status).toBe(400);
  const token = (await call('POST', 'table/link', {}, dm)).body.token;
  let pub = (await call('GET', `screen/${token}/tourney`)).body.board;
  expect(pub.trials[0].vote).toMatchObject({ open: true, cast: 10 }); expect(pub.trials[0].vote.pool).toBeUndefined();
  const all = (await ok({ do: 'draw', trial: 't1' })).all.trials[0];
  expect(all.drawn.of).toBe(11); expect(all.chosen).toBe(all.drawn.roll <= 6 ? 'a' : 'b');
  expect((await T({ do: 'draw', trial: 't1' })).status).toBe(409);
  expect((await T({ do: 'vote', who: pl[0].id, game: 'b' }, pl[0].c)).status).toBe(409);

  await ok({ do: 'bets-open', trial: 't1', seconds: 120 });
  await Promise.all(pl.map((p, i) => ok({ do: 'bet', who: p.id, bet: { on: pl[(i + 1) % 10].id, kind: 'win', n: 2 } }, p.c)));
  expect((await T({ do: 'bet', who: pl[0].id, bet: { on: pl[0].id, kind: 'win', n: 6 } }, pl[0].c)).status).toBe(400);
  const asked = await ok({ do: 'duel', who: pl[3].id, to: pl[4].id, n: 5 }, pl[3].c);
  const d = asked.seen.mine[0].duels[0].id;
  expect((await T({ do: 'duel-yes', id: d }, pl[3].c)).status).toBe(403);
  await ok({ do: 'duel-yes', id: d }, pl[4].c);
  expect((await T({ do: 'reroll', who: pl[4].id }, pl[4].c)).status).toBe(200); // 10 - 2 - 5 - 3
  expect((await T({ do: 'reroll', who: pl[4].id }, pl[4].c)).status).toBe(409);
  await ok({ do: 'bets-close', trial: 't1' });
  expect((await T({ do: 'bet', who: pl[0].id, bet: null }, pl[0].c)).status).toBe(409);
  await ok({ do: 'bets-open', trial: 't1', half: true });
  expect((await T({ do: 'bet', who: pl[0].id, bet: { on: pl[2].id, kind: 'win', n: 5 } }, pl[0].c)).status).toBe(409); // no changing it late
  await ok({ do: 'result', trial: 't1', result: { places: [[pl[0].id], [pl[4].id], [pl[3].id]], crowd: [pl[9].id] } });
  const mine = async (i: number) => (await call('GET', 'tourney', undefined, pl[i].c)).body.seen.mine[0];
  expect(await mine(0)).toMatchObject({ points: 10, chips: 8, rank: 1 });
  expect(await mine(4)).toMatchObject({ points: 3, chips: 10 }); // −2 bet, +5 wager, −3 reroll
  expect(await mine(9)).toMatchObject({ points: 1, chips: 12 }); // −2 ticket, +4 bet
  pub = (await call('GET', `screen/${token}/tourney`)).body.board;
  expect(pub.standings[0]).toEqual({ id: pl[0].id, name: 'Hero 0', rank: 1, points: 10 });
  expect(JSON.stringify([pub, (await call('GET', 'tourney', undefined, pl[1].c)).body])).not.toMatch(/Beast|zz/);

  // kept on disk
  expect(createApp({ data: dir }).store.problems).toEqual([]);
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'tournament.json'), 'utf8')).trials).toHaveLength(2);
  await ok({ do: 'over' });
  expect((await mine(0))).toMatchObject({ points: 0, chips: 10 });
});
