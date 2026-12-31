/** New players and the characters they bring: nobody who joins a campaign stays out of its DM's sight. */
import { expect, it } from 'vitest';
import type { Roster } from '../shared/types.ts';
import { testApp } from './app.ts';

const { app, call, join, fighter, url } = testApp('joining');
type Who = { cookie: string; id: string };
let dee: Who, ann: Who, cy: Who;
let one = '';
let two = '';
let sol = '';
const roster = async (who: Who) => (await call('GET', 'roster', undefined, who.cookie)).body as Roster;
const act = (who: Who, b: object) => call('POST', 'roster/do', b, who.cookie);
const at = (id: string) => app.shelf.characters.get(id)!.campaign;

it('someone new who is in no campaign yet is shown to the DM', async () => {
  dee = await join('Dee');
  one = [...app.hub.campaigns.keys()][0];
  // with two to choose from, a new profile starts in neither
  two = (await call('POST', 'campaigns', { name: 'Second' }, dee.cookie)).body.id;
  ann = await join('Ann');
  sol = await fighter(ann, 'Sol');
  expect(at(sol)).toBeUndefined();
  const r = await roster(dee);
  expect(r.nowhere).toEqual([ann.id]);
  expect(r.names[ann.id]).toBe('Ann');
  // until they are in a campaign, their characters are their own business
  expect(r.rows).toEqual([]);
  expect((await roster(ann)).nowhere).toEqual([]);
});
it('the characters made before joining come along', async () => {
  await call('POST', `campaigns/${one}/join`, {}, ann.cookie);
  expect(at(sol)).toBe(one);
  const r = await roster(dee);
  expect(r.rows.map((c) => [c.name, c.campaign, c.outside])).toEqual([['Sol', one, undefined]]);
  expect(r.nowhere).toEqual([]);
  // also with the DM's code, and when the DM adds them
  const code = (await call('POST', `table/invite?in=${one}`, {}, dee.cookie)).body.join;
  cy = await join('Cy');
  const rook = await fighter(cy, 'Rook');
  await call('POST', 'campaigns/join', { code }, cy.cookie);
  expect(at(rook)).toBe(one);
  const eve = await join('Eve');
  const wren = await fighter(eve, 'Wren');
  await call('PUT', `campaigns/${one}/members/${eve.id}`, { role: 'player' }, dee.cookie);
  expect(at(wren)).toBe(one);
});
it('the DM sees which players are in, also those without a character', async () => {
  const fay = await join('Fay');
  await call('POST', `campaigns/${one}/join`, {}, fay.cookie);
  const r = await roster(dee);
  expect(r.players[one]).toContain(fay.id);
  expect(r.names[fay.id]).toBe('Fay');
  expect((await roster(ann)).players).toEqual({});
});
it('a DM takes a character out and puts it back', async () => {
  expect((await act(dee, { ids: [sol], do: 'move', to: null })).status).toBe(200);
  expect((await roster(dee)).rows.find((c) => c.id === sol)).toMatchObject({ outside: true, owner: ann.id });
  // only to bring in, not to change
  for (const b of [{ do: 'delete' }, { do: 'archive' }, { do: 'copy' }, { do: 'tag', tag: 'x' }])
    expect((await act(dee, { ids: [sol], ...b })).status).toBe(404);
  expect((await call('POST', 'roster/files', { ids: [sol] }, dee.cookie)).status).toBe(404);
  // and nobody else can
  expect((await act(cy, { ids: [sol], do: 'move', to: one })).status).toBe(404);
  expect((await act(dee, { ids: [sol], do: 'move', to: one })).status).toBe(200);
  expect(at(sol)).toBe(one);
});
it('moving a character to another campaign of the same DM brings its player', async () => {
  expect((await act(dee, { ids: [sol], do: 'move', to: two })).status).toBe(200);
  expect(at(sol)).toBe(two);
  expect(app.hub.roleIn(two, ann.id)).toBe('player');
  expect(app.hub.roleIn(one, ann.id)).toBe('player');
  // someone who is in a campaign already keeps their spare characters out of the next one
  await act(ann, { ids: [sol], do: 'move', to: null });
  const third = (await call('POST', 'campaigns', { name: 'Third' }, dee.cookie)).body.id;
  await call('POST', `campaigns/${third}/join`, {}, ann.cookie);
  expect(at(sol)).toBeUndefined();
});
it('a copy goes to another campaign with its player, and the one here stays', async () => {
  const [a, b] = [one, (await call('POST', 'campaigns', { name: 'Fourth' }, dee.cookie)).body.id];
  await act(dee, { ids: [sol], do: 'move', to: a });
  expect((await act(ann, { ids: [sol], do: 'copy', to: b })).status).toBe(403);
  expect((await act(dee, { ids: [sol], do: 'copy', to: b })).status).toBe(200);
  expect(at(sol)).toBe(a);
  const made = [...app.shelf.characters.values()].filter((c) => c.campaign === b);
  expect(made.map((c) => [c.name, c.ownerId])).toEqual([['Sol', ann.id]]);
  expect(app.hub.roleIn(b, ann.id)).toBe('player');
  await act(dee, { ids: [sol], do: 'move', to: null });
});
it('the DM’s list hears when a player changes one that is outside', async () => {
  const stop = new AbortController();
  let got = '';
  const r = await fetch(url(`live?in=${one}`), { headers: { cookie: dee.cookie }, signal: stop.signal });
  void r
    .body!.pipeThrough(new TextDecoderStream())
    .pipeTo(new WritableStream({ write: (x) => void (got += x) }))
    .catch(() => undefined);
  await expect.poll(() => got.includes('hello')).toBe(true);
  const c = (await call('GET', `characters/${sol}?in=none`, undefined, ann.cookie)).body;
  await call('PUT', `characters/${sol}?in=none`, { ...c, name: 'Sol II' }, ann.cookie);
  await expect.poll(() => got.includes(sol)).toBe(true);
  stop.abort();
});
