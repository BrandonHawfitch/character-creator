/** A sheet with no class and its numbers set by hand can stand for any creature, so that a player can run one. */
import { describe, expect, it } from 'vitest';
import { newCharacter } from '../shared/types.ts';
import { testApp } from './app.ts';

const t = testApp('stand-in');
const { call, join } = t;

describe('a sheet that stands for a creature', () => {
  it('is imported by a DM, handed to a player, and moved by that player in a fight', async () => {
    const dm = await join('Dee');
    const ann = await join('Ann');
    const bo = await join('Bo');
    const sheet = {
      ...newCharacter('2014', dm.id, 'x'),
      name: 'Rust Golem',
      overrides: { hp: 100, ac: 15, speed: 25, initiative: 2 },
    };
    const made = await call('POST', 'characters', sheet, dm.cookie);
    expect(made.status).toBe(200);
    const id = made.body.id;
    expect((await call('GET', `characters/${id}`, undefined, ann.cookie)).status).toBe(404);
    const given = await call('PUT', `characters/${id}`, { ...made.body, ownerId: ann.id }, dm.cookie);
    expect(given.status).toBe(200);
    expect((await call('GET', `characters/${id}`, undefined, ann.cookie)).status).toBe(200);

    const fight = (await call('POST', 'fights', { name: 'Pit', edition: '2014' }, dm.cookie)).body.id;
    const op = async (body: object) => {
      const r = await call('POST', `fights/${fight}/do`, body, dm.cookie);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };
    await op({ do: 'add-characters', ids: [id] });
    const G = (await call('GET', `fights/${fight}`, undefined, dm.cookie)).body.e.combatants[0].id;
    await op({ do: 'map', map: { m: 'new', cols: 12, rows: 12 } });
    await op({ do: 'map', map: { m: 'place', at: { [G]: [5, 5] } } });
    await op({ do: 'map', map: { m: 'token', ids: [G], put: { size: 2 } } });
    await call('POST', 'table/show', { id: fight }, dm.cookie);
    await op({ do: 'start', rolls: { [G]: 12 } });

    const go = (who: { cookie: string }, map: object) =>
      call('POST', 'table', { do: 'map', id: fight, map }, who.cookie);
    // its speed is the one set by hand: five steps, and not a sixth
    for (let i = 0; i < 5; i++)
      expect((await go(ann, { m: 'step', id: G, dx: -1, dy: 0, from: [5 - i, 5] })).status).toBe(200);
    expect((await go(ann, { m: 'step', id: G, dx: 0, dy: 1, from: [0, 5] })).status).toBe(409);
    expect((await go(bo, { m: 'step', id: G, dx: 0, dy: 1, from: [0, 5] })).status).toBe(403);

    // damage lands on the sheet, from the hit points set by hand
    await op({ do: 'hp', ids: [G], kind: 'damage', amount: 30 });
    const now = (await call('GET', `characters/${id}`, undefined, ann.cookie)).body;
    expect(now.play.hp).toBe(70);
    // and once handed back, it is out of the player’s hands
    await call('PUT', `characters/${id}`, { ...now, ownerId: dm.id }, dm.cookie);
    expect((await call('GET', `characters/${id}`, undefined, ann.cookie)).status).toBe(404);
    expect((await go(ann, { m: 'step', id: G, dx: 0, dy: 1, from: [0, 5] })).status).toBe(403);
  });
});
