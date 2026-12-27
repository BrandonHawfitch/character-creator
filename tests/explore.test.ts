import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { newCharacter } from '../shared/types.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-explore-'));
const app = createApp({ data: dir });
let base = '';
let dm = ''; let ann = ''; let ben = ''; let aria = ''; let bo = ''; let goblin: any;
const call = async (method: string, url: string, body?: unknown, cookie = '') => { const r = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: await r.json().catch(() => null) as any }; };
beforeAll(async () => {
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
  dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const a = await call('POST', 'profiles', { name: 'Ann' }); const b = await call('POST', 'profiles', { name: 'Ben' });
  [ann, ben] = [a.cookie, b.cookie];
  const mk = async (owner: string, cookie: string, name: string) => { const c = newCharacter('2014', owner, 'x'); return (await call('POST', 'characters', { ...c, name, build: { ...c.build, done: true, species: 'human', abilities: { method: 'manual', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } }, levels: [{ class: 'fighter', hp: 'max' }] } }, cookie)).body.id as string; };
  [aria, bo] = [await mk(a.body.id, ann, 'Aria'), await mk(b.body.id, ben, 'Bo')];
  goblin = (await call('GET', 'content/2014', undefined, dm)).body[0].monsters.find((m: any) => m.id === 'goblin');
});
afterAll(async () => { await app.store.flush(); app.server.closeAllConnections(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

it('a map without a fight: free exploring, turns once combat starts, and exploring again after', async () => {
  const id = (await call('POST', 'fights', { name: 'Old Mill', edition: '2014', place: true }, dm)).body.id;
  const act = async (op: unknown) => { const r = await call('POST', `fights/${id}/do`, op, dm); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
  const map = (m: unknown) => act({ do: 'map', map: m });
  const see = async (who: string) => (await call('GET', 'table/map', undefined, who)).body;
  expect((await call('POST', 'table/show', { id, open: true }, dm)).status).toBe(409); // nothing drawn yet
  await map({ m: 'new', cols: 20, rows: 10 });
  expect((await see(ann)).fight).toBe(false); // not shown, so players hear nothing of it
  await call('POST', 'table/show', { id, open: true }, dm);
  await act({ do: 'add-monsters', block: goblin, qty: 2 });
  const e = async () => (await call('GET', `fights/${id}`, undefined, dm)).body.e;
  const list = (await e()).combatants;
  const [A, B] = [aria, bo].map((x) => list.find((c: any) => c.character === x).id); // showing it brought everyone in
  const [G, H] = list.filter((c: any) => c.block).map((c: any) => c.id);
  await map({ m: 'walls', set: Object.fromEntries(Array.from({ length: 10 }, (_, y) => [`10,${y},v`, 'wall'])) });
  await map({ m: 'place', at: { [A]: [2, 5], [B]: [4, 5], [G]: [6, 2], [H]: [15, 5] } });

  const step = (who: string, c: string, x: number, y: number, dx = 1) => call('POST', 'table', { do: 'map', map: { m: 'step', id: c, dx, dy: 0, from: [x, y] } }, who);
  let v = await see(ann);
  expect(v.map).toMatchObject({ exploring: true, moves: 'free' });
  expect(v.map.mine[0]).not.toHaveProperty('why');
  expect(v.map.tokens.map((t: any) => t.id).sort()).toEqual([A, B, G].sort()); // the goblin behind the wall isn't sent
  const table = (await call('GET', 'table', undefined, ann)).body;
  expect(table).toMatchObject({ running: false, exploring: true, map: true });
  expect(JSON.stringify(table)).not.toContain(H);
  // both walk at once, as far as they like, and nobody counts feet
  for (let i = 0; i < 7; i++) expect((await step(ann, A, 2 + (i % 2), 5, i % 2 ? -1 : 1)).body).not.toHaveProperty('error');
  expect((await step(ben, B, 4, 5)).status).toBe(200);
  expect((await e()).map.tokens[A]).toMatchObject({ x: 3 });
  expect((await e()).map.tokens[A].moved ?? 0).toBe(0);
  expect((await call('POST', 'table', { do: 'map', map: { m: 'dash', id: A } }, ann)).status).toBe(409);
  expect((await call('POST', 'table', { do: 'map', map: { m: 'set', put: { open: false } } }, ann)).status).toBe(403);
  // the DM's undo takes back the DM's own change, not the players' walking
  await map({ m: 'set', put: { light: 'dim' } });
  await step(ben, B, 5, 5);
  await call('POST', `fights/${id}/undo`, {}, dm);
  expect((await e()).map).toMatchObject({ light: 'bright', tokens: { [B]: { x: 6 } } });
  // paused
  await map({ m: 'set', put: { roam: 'locked' } });
  expect((await step(ben, B, 6, 5)).body.error).toMatch(/paused/);
  await map({ m: 'set', put: { roam: 'free', moves: 'free' } });

  // combat: by turns, whatever was set before, with one goblin staying out of it
  const seen = (await e()).map.seen[A];
  await act({ do: 'start', rolls: { [A]: 20, [B]: 15, [G]: 10 }, out: [H] });
  expect((await e()).map).toMatchObject({ moves: 'turns', seen: { [A]: seen } });
  expect((await call('GET', `characters/${bo}`, undefined, ben)).body.play.turn).toMatchObject({ round: 1, action: false }); // the sheet follows from the start
  expect((await step(ben, B, 6, 5)).body.error).toMatch(/turn/);
  expect((await step(ann, A, 3, 5)).status).toBe(200);
  expect((await see(ann)).map.mine[0]).toMatchObject({ left: 25, turn: true });
  expect(JSON.stringify(await see(ann))).not.toMatch(/"(start|home)"/);
  const order = [];
  for (let i = 0; i < 4; i++) { order.push((await e()).active); await act({ do: 'next' }); }
  expect(order).toEqual([A, B, G, A]);
  await act({ do: 'fight', ids: [H], on: true });
  expect((await e()).combatants.find((c: any) => c.id === H)).toMatchObject({ initiative: expect.any(Number) });
  await act({ do: 'fight', ids: [(await e()).active], on: false });
  expect((await e()).combatants.find((c: any) => c.id === B)).toMatchObject({ out: true, initiative: null });
  expect((await call('GET', `characters/${bo}`, undefined, ben)).body.play.turn).toBeNull();

  await act({ do: 'end' });
  expect((await see(ben)).map).toMatchObject({ exploring: true, moves: 'free' });
  expect((await step(ben, B, 6, 5)).status).toBe(200);
  await call('POST', 'table/show', { id: null }, dm);
  expect((await see(ann)).fight).toBe(false);
  expect((await step(ann, A, 4, 5)).status).toBe(400);
});

it('a prepared encounter keeps its map to itself, and maps can be copied', async () => {
  const id = (await call('POST', 'fights', { name: 'Ambush', edition: '2014' }, dm)).body.id;
  await call('POST', `fights/${id}/do`, { do: 'add-monsters', block: goblin, qty: 1 }, dm);
  const mill = (await call('GET', 'fights', undefined, dm)).body.find((f: any) => f.place);
  const from = (await call('GET', `fights/${mill.id}/map`, undefined, dm)).body.map;
  expect((await call('POST', `fights/${id}/do`, { do: 'map', map: { m: 'load', map: from } }, dm)).body.map).toMatchObject({ cols: 20, walls: from.walls, tokens: {}, seen: {} });
  await call('POST', 'table/show', { id }, dm); // shown as a fight to come
  expect((await call('GET', 'table/map', undefined, ann)).body).toMatchObject({ map: null, has: true });
  expect((await call('GET', 'table', undefined, ann)).body).toMatchObject({ exploring: false, map: false });
  // a copy begins at the starting point, wherever the original is now
  const at = async (f: string) => (await call('GET', `fights/${f}`, undefined, dm)).body.e;
  const g = (await at(id)).combatants[0].id;
  const doing = (map: unknown) => call('POST', `fights/${id}/do`, { do: 'map', map }, dm);
  await doing({ m: 'place', at: { [g]: [3, 3] } }); await doing({ m: 'keep' }); await doing({ m: 'place', at: { [g]: [9, 9] } });
  expect((await at(id)).map.start.at).toBeGreaterThan(1e12);
  const twin = await at((await call('POST', 'fights', { copy: id }, dm)).body.id);
  expect([twin.map.tokens[g], (await at(id)).map.tokens[g]]).toEqual([{ x: 3, y: 3 }, { x: 9, y: 9 }]);
  expect((await call('POST', `fights/${id}/undo`, {}, dm)).status).toBe(200);
  expect((await at(id)).map.tokens[g]).toEqual({ x: 3, y: 3 });
  await call('POST', 'table/show', { id: null }, dm);
});

it('the table screen shows what the DM picks, and nothing that is only prepared', async () => {
  const { token } = (await call('POST', 'table/link', {}, dm)).body;
  const stage = async (b: unknown, who = dm) => call('POST', 'stage', b, who);
  const screen = async () => (await call('GET', `screen/${token}/stage`)).body;
  const png = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG tavern')]);
  const pic = async (who: string) => { const r = await fetch(`${base}stage/picture`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie: who }, body: png }); return { status: r.status, body: await r.json() as any }; };
  expect((await pic(ann)).status).toBe(403);
  const image = (await pic(dm)).body.id;
  expect((await stage({ do: 'save', scene: { name: 'x' } })).status).toBe(400);
  expect((await stage({ do: 'show', mode: 'blank' }, ann)).status).toBe(403);
  const all = (await stage({ do: 'save', scene: { name: 'Traitor reveal', title: 'Drinking contest', image, rank: true, mood: 'embers', lines: [{ name: 'Aria', value: 1 }, { name: 'Bo', value: 3 }, { name: 'The spy', value: 9, hidden: true }, { name: 'Barrels', value: 2, max: 5 }] } })).body.all;
  const s = all.scenes[0];
  expect(await screen()).toEqual({ mode: 'auto', mood: 'none' });
  const got = async (url: string, who = '') => (await fetch(base + url, { headers: { cookie: who } })).status;
  expect(await got(`screen/${token}/scene/${image}`)).toBe(404); // prepared, not shown
  await stage({ do: 'show', mode: 'scene', scene: s.id });
  let v = await screen();
  expect(v).toMatchObject({ mode: 'scene', mood: 'embers', scene: { title: 'Drinking contest' } });
  expect(v.scene.lines.map((l: any) => l.name)).toEqual(['Bo', 'Barrels', 'Aria']);
  expect(JSON.stringify(v)).not.toMatch(/Traitor|spy/);
  expect(await got(`screen/${token}/scene/${image}`)).toBe(200);
  // the table is the same for a player, for the DM and on the big screen
  for (const p of ['', '/stage', '/map', '/posts']) { const strip = (x: any) => JSON.stringify(x, (k, y) => (k === 'now' ? 0 : y)); const [x, y, z] = [(await call('GET', `screen/${token}${p}`)).body, (await call('GET', `shown${p}`, undefined, ann)).body, (await call('GET', `shown${p}`, undefined, dm)).body].map(strip); expect([y, z]).toEqual([x, x]); }
  expect(await got('shown/stage')).toBe(401);
  expect(await got(`shown/scene/${image}`, ann)).toBe(200);
  // the DM looks at a player's device: their answers, and no changes
  const annId = (await call('GET', 'state', undefined, ann)).body.me.id;
  expect((await call('GET', `state?as=${annId}`, undefined, dm)).body.me.id).toBe(annId);
  expect((await call('GET', `table?as=${annId}`, undefined, dm)).body?.combatants).toEqual((await call('GET', 'table', undefined, ann)).body?.combatants);
  expect((await call('GET', `fights?as=${annId}`, undefined, dm)).status).toBe(403);
  expect((await call('POST', `stage?as=${annId}`, { do: 'show', mode: 'blank' }, dm)).status).toBe(403);
  expect((await call('GET', `state?as=${annId}`, undefined, ann)).status).toBe(403);
  expect((await call('GET', 'table/party', undefined, ann)).body.map((p: any) => p.name)).toEqual(['Aria', 'Bo']);
  expect((await call('GET', 'stage', undefined, ann)).body).not.toHaveProperty('all');
  // scores stay within a track
  const barrels = s.lines.find((l: any) => l.name === 'Barrels').id;
  await stage({ do: 'score', id: s.id, line: barrels, by: 50 });
  expect((await screen()).scene.lines.find((l: any) => l.id === barrels).value).toBe(5);
  await Promise.all(Array.from({ length: 5 }, () => stage({ do: 'score', id: s.id, line: s.lines[0].id, by: 1 })));
  expect((await screen()).scene.lines.find((l: any) => l.id === s.lines[0].id).value).toBe(6);
  const die = (await stage({ do: 'fx', fx: { kind: 'die', sides: 6 } })).body.fx.result;
  expect(die >= 1 && die <= 6).toBe(true);
  expect((await stage({ do: 'fx', fx: { kind: 'words' } })).status).toBe(400);
  expect(['Aria', 'Bo', 'Barrels']).toContain((await stage({ do: 'pick', id: s.id })).body.fx.text);
  await stage({ do: 'show', mode: 'party' });
  expect((await screen()).party.map((p: any) => p.name)).toEqual(['Aria', 'Bo']);
  await stage({ do: 'show', mode: 'scene', scene: s.id });
  await stage({ do: 'delete', id: s.id });
  expect((await screen()).mode).toBe('auto');
  expect(fs.readdirSync(path.join(dir, 'scenes'))).toEqual([]);
});
