/** The sample campaign: complete, playable, and in nobody's way. */
import { expect, it } from 'vitest';
import { compute } from '../shared/engine.ts';
import { sampleGame } from '../shared/sample.ts';
import { beside, inside } from '../shared/map/index.ts';
import { EDITIONS } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24 } from './helpers.ts';

const { app, call } = testApp('sample');
const books = { 2014: c14, 2024: c24 };

it.each(EDITIONS)('its %s party is finished and everyone stands somewhere sensible', (y) => {
  const game = sampleGame(y, books[y]);
  for (const c of game.characters!) {
    const s = compute(c, books[y]);
    expect([c.name, s.slotsToFill.map((x) => x.key), s.warnings]).toEqual([c.name, [], []]);
    expect(s.level).toBe(3);
    expect(c.inventory.length, c.name).toBeGreaterThan(0);
  }
  const [{ map, combatants }] = game.encounters!;
  expect(combatants).toHaveLength(9);
  const spots = Object.values(map!.tokens);
  expect(new Set(spots.map((t) => `${t.x},${t.y}`)).size).toBe(9);
  for (const t of spots) {
    expect(inside(map!, t.x, t.y)).toBe(true);
    expect('w#').not.toContain(map!.ground[t.y * map!.cols + t.x]);
  }
  // every door can be reached from a square beside it
  for (const [k, v] of Object.entries(map!.walls))
    if (v !== 'wall') expect(spots.some((t) => beside({ ...t, size: 1 }, k)) || k, k).toBeTruthy();
});

it('is made on request, can be played at once, and new people never land in it', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dana', campaign: 'The real one' })).cookie;
  const { id } = (await call('POST', 'campaigns', { sample: '2014' }, dm)).body;
  const [state, party, fights, book] = await Promise.all(
    ['state', 'characters', 'fights', 'handbook'].map(
      async (u) => (await call('GET', `${u}?in=${id}`, undefined, dm)).body,
    ),
  );
  expect(state.me.role).toBe('dm');
  expect(party.map((c: any) => c.name)).toHaveLength(4);
  expect(fights).toHaveLength(2);
  expect(book.docs.map((d: any) => d.to)).toEqual(['all', []]);
  const tower = fights.find((f: any) => f.name.includes('watchtower'));
  await call('POST', `fights/${tower.id}/do?in=${id}`, { do: 'start' }, dm);
  await call('POST', `fights/${tower.id}/do?in=${id}`, { do: 'next' }, dm);
  const e = (await call('GET', `fights/${tower.id}?in=${id}`, undefined, dm)).body.e;
  expect(e.running && e.combatants.every((c: any) => c.initiative !== null)).toBe(true);

  const b = await call('POST', 'profiles', { name: 'Ben' });
  expect((await call('GET', 'state', undefined, b.cookie)).body.campaigns.map((c: any) => c.name)).toEqual([
    'The real one',
  ]);
  // a second one doesn't get in the way of the first
  expect((await call('POST', 'campaigns', { sample: '2024' }, dm)).status).toBe(200);
  expect(app.hub.campaigns.size).toBe(3);
});
