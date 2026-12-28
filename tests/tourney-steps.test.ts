/** The DM’s smaller tournament steps: putting things right, teams, and what the server refuses. */
import { beforeAll, expect, it } from 'vitest';
import { testApp } from './app.ts';

const { app, call, join, fighter } = testApp('steps');
let dm = '';
const pl: { cookie: string; id: string }[] = [];
const T = (b: object, c = dm) => call('POST', 'tourney', b, c);
const ok = async (b: object, c = dm) => {
  const r = await T(b, c);
  expect(r.status, JSON.stringify([b, r.body])).toBe(200);
  return r.body;
};
const no = async (b: object, status: number, c = dm) => expect((await T(b, c)).status, JSON.stringify(b)).toBe(status);
const mine = async (i: number) => (await call('GET', 'tourney', undefined, pl[i].cookie)).body.seen.mine[0];
const trial = async () => (await call('GET', 'tourney', undefined, dm)).body.all.trials.find((t: any) => t.id === 't');

beforeAll(async () => {
  dm = (await join('Dee')).cookie;
  for (const n of ['Ann', 'Ben', 'Cat', 'Dan']) {
    const p = await join(n);
    pl.push({ cookie: p.cookie, id: await fighter(p, `Hero ${n}`) });
  }
  await ok({ do: 'folk', ids: pl.map((p) => p.id) });
  await ok({ do: 'set', on: true, name: 'Cup' });
  const games = [
    { id: 'solo', name: 'Pit' },
    { id: 'team', name: 'Tug', team: true },
  ];
  await ok({ do: 'trial', trial: { id: 't', name: 'One', games } });
  await ok({ do: 'trial', trial: { id: 'u', name: 'Two', games: [{ id: 'x', name: 'Race' }] } });
});

it('closing a vote, choosing by hand, and starting a trial afresh', async () => {
  await no({ do: 'vote-open', trial: 'u' }, 400); // only one game to vote for
  await no({ do: 'draw', trial: 't' }, 400); // nobody voted
  await ok({ do: 'vote-open', trial: 't' });
  await ok({ do: 'vote', who: pl[0].id, game: 'solo' }, pl[0].cookie);
  await ok({ do: 'vote-close', trial: 't' });
  await no({ do: 'vote', who: pl[1].id, game: 'solo' }, 409, pl[1].cookie);
  await no({ do: 'choose', trial: 't', game: 'nope' }, 400);
  await ok({ do: 'choose', trial: 't', game: 'solo' });
  expect(await trial()).toMatchObject({ chosen: 'solo', vote: { open: false } });
  await ok({ do: 'bets-open', trial: 't' });
  await ok({ do: 'bet', who: pl[0].id, bet: { on: pl[1].id, kind: 'win', n: 3 } }, pl[0].cookie);
  expect((await mine(0)).chips).toBe(7);
  await no({ do: 'choose', trial: 't', game: 'team' }, 409); // there are bets on this one
  await ok({ do: 'bets-back', trial: 't' });
  expect((await mine(0)).chips).toBe(10);
  await ok({ do: 'reroll', who: pl[2].id }, pl[2].cookie);
  expect((await mine(2)).chips).toBe(7);
  await ok({ do: 'fresh', trial: 't' });
  expect(Object.keys(await trial()).sort()).toEqual(['games', 'id', 'name']);
  expect((await mine(2)).chips).toBe(10); // what was spent in it comes back
});

it('a team game: sides, bets on sides, and points for everyone on the winning one', async () => {
  await ok({ do: 'choose', trial: 't', game: 'team' });
  await no({ do: 'bets-open', trial: 't' }, 400); // no teams yet
  const sides = [
    { id: 'red', name: 'Red', who: [pl[0].id, pl[1].id] },
    { id: 'blue', name: 'Blue', who: [pl[2].id, pl[3].id, 'stranger'] },
  ];
  await ok({ do: 'sides', trial: 't', sides });
  expect((await trial()).sides[1].who).toEqual([pl[2].id, pl[3].id]);
  await ok({ do: 'bets-open', trial: 't' });
  await no({ do: 'bet', who: pl[0].id, bet: { on: pl[1].id, kind: 'win', n: 1 } }, 400, pl[0].cookie);
  await ok({ do: 'bet', who: pl[0].id, bet: { on: 'red', kind: 'win', n: 2 } }, pl[0].cookie);
  await no({ do: 'sides', trial: 't', sides: [sides[1]] }, 409); // someone bet on the other
  await no({ do: 'result', trial: 't', result: { places: [[pl[0].id]] } }, 400); // teams win, not people
  await no({ do: 'result', trial: 't', result: { places: [] } }, 400);
  await ok({ do: 'result', trial: 't', result: { places: [['red']] } });
  const [a, b, c] = [await mine(0), await mine(1), await mine(2)];
  expect(a.points).toBeGreaterThan(0);
  expect([b.points, c.points]).toEqual([a.points, 0]);
  expect(a.chips).toBeGreaterThan(8);
  await ok({ do: 'result-off', trial: 't' });
  expect([(await mine(0)).points, (await mine(0)).chips]).toEqual([0, 8]);
});

it('a wager can be turned down, but not once both agreed', async () => {
  await ok({ do: 'choose', trial: 'u', game: 'x' });
  await ok({ do: 'bets-open', trial: 'u' });
  const ask = async () =>
    (await ok({ do: 'duel', who: pl[0].id, to: pl[1].id, n: 1 }, pl[0].cookie)).seen.mine[0].duels.at(-1).id;
  const first = await ask();
  await no({ do: 'duel-no', id: first }, 403, pl[2].cookie);
  await ok({ do: 'duel-no', id: first }, pl[1].cookie);
  const second = await ask();
  await ok({ do: 'duel-yes', id: second }, pl[1].cookie);
  await no({ do: 'duel-no', id: second }, 409, pl[0].cookie);
  await no({ do: 'duel', who: pl[1].id, to: pl[0].id, n: 1 }, 409, pl[1].cookie); // the same two
});

it('points by hand can be given and taken back; removing a trial takes its points along', async () => {
  await ok({ do: 'stop' });
  await no({ do: 'give', ids: [pl[3].id] }, 400);
  const all = (await ok({ do: 'give', ids: [pl[3].id], points: 2, chips: -1, why: 'Style' })).all;
  expect(await mine(3)).toMatchObject({ points: 2, chips: 9 });
  await ok({ do: 'give-off', id: all.extra.at(-1).id });
  expect(await mine(3)).toMatchObject({ points: 0, chips: 10 });
  await ok({ do: 'go', trial: 'u' });
  await ok({ do: 'give', ids: [pl[3].id], points: 1 });
  await ok({ do: 'trial-off', trial: 'u' });
  expect(await mine(3)).toMatchObject({ points: 0 });
  await no({ do: 'go', trial: 'u' }, 404);
  await no({ do: 'dance' }, 400);
  await no({ do: 'give', ids: [pl[3].id], points: 5 }, 403, pl[3].cookie);
});

it('someone who leaves the tournament loses their vote, and an unreadable file is kept aside', async () => {
  await ok({ do: 'fresh', trial: 't' });
  await ok({ do: 'vote-open', trial: 't' });
  for (const p of pl) await ok({ do: 'vote', who: p.id, game: 'solo' }, p.cookie);
  await ok({ do: 'folk', ids: pl.slice(1).map((p) => p.id) });
  expect(Object.keys((await trial()).vote.for)).toHaveLength(3);
  await no({ do: 'vote', who: pl[0].id, game: 'solo' }, 404, pl[0].cookie);
  expect(app.store.problems).toEqual([]);
});
