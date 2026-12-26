import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { unbundle } from '../server/pictures.ts';
import { newCharacter } from '../shared/types.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-map-'));
const app = createApp({ data: dir });
let base = '';
beforeAll(async () => { await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`; });
afterAll(async () => { await app.store.flush(); app.server.closeAllConnections(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const call = async (method: string, url: string, body?: unknown, cookie = '') => { const r = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: await r.json().catch(() => null) as any }; };
const raw = async (url: string, body: Uint8Array | string, cookie: string, type = 'application/octet-stream') => { const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': type, cookie }, body: body as BodyInit }); return { status: r.status, bytes: Buffer.from(await r.arrayBuffer()) }; };
/** A stand-in for a cut-up picture: each "PNG" says which square it is. */
const cut = (cols: number, rows: number) => { const parts = Array.from({ length: cols * rows }, (_, i) => Buffer.concat([Buffer.from([0x89]), Buffer.from(`PNG square ${i}.`)])); const head = Buffer.from(JSON.stringify({ cols, rows, px: 40, type: 'image/png', list: parts.map((p, i) => [i, p.length]) })); const n = Buffer.alloc(4); n.writeUInt32LE(head.length); return Buffer.concat([n, head, ...parts]); };

it('a map: joining by code, moving in turn, and nothing sent that a player may not see', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const a = await call('POST', 'profiles', { name: 'Ann' }); const ann = a.cookie;
  const b = await call('POST', 'profiles', { name: 'Ben' }); const ben = b.cookie;
  const mk = async (owner: string, cookie: string, name: string) => { const c = newCharacter('2014', owner, 'x'); return (await call('POST', 'characters', { ...c, name, build: { ...c.build, done: true, species: 'human', abilities: { method: 'manual', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } }, levels: [{ class: 'fighter', hp: 'max' }] } }, cookie)).body.id as string; };
  const [aria, bo] = [await mk(a.body.id, ann, 'Aria'), await mk(b.body.id, ben, 'Bo')];
  const goblin = (await call('GET', 'content/2014', undefined, dm)).body[0].monsters.find((m: any) => m.id === 'goblin');
  const id = (await call('POST', 'fights', { name: 'Secret Lair', edition: '2014' }, dm)).body.id;
  const act = async (op: unknown) => { const r = await call('POST', `fights/${id}/do`, op, dm); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
  const map = (m: unknown) => act({ do: 'map', map: m });

  // joining
  const { join } = (await call('POST', 'table/invite', { address: '192.168.0.9:4008' }, dm)).body;
  expect(join).toMatch(/^[A-Z2-9]{6}$/);
  expect((await call('GET', 'table/settings', undefined, dm)).body.address).toBe('http://192.168.0.9:4008');
  expect((await call('POST', 'table/invite', {}, ann)).status).toBe(403);
  expect((await call('POST', 'table', { do: 'join', code: join, character: aria }, ann)).status).toBe(409); // nothing open yet
  await call('POST', 'table/show', { id }, dm);
  expect((await call('POST', 'table', { do: 'join', code: 'WRONG2', character: aria }, ann)).status).toBe(403);
  expect((await call('POST', 'table', { do: 'join', code: join, character: bo }, ann)).status).toBe(403);
  expect((await call('POST', 'table', { do: 'join', code: join.toLowerCase(), character: aria }, ann)).body.here).toEqual([aria]);
  await call('POST', 'table', { do: 'join', code: join, character: bo }, ben);
  expect((await call('POST', 'table', { do: 'join', code: join, character: bo }, ben)).body.here).toEqual([bo]); // twice is harmless

  // the picture
  expect((await raw('maps/squares', cut(20, 10), ann)).status).toBe(403);
  expect((await raw('maps/squares', cut(20, 10), dm, 'text/plain')).status).toBe(415);
  expect((await raw('maps', 'not a picture', dm)).status).toBe(400);
  const pic = JSON.parse((await raw('maps/squares', cut(20, 10), dm)).bytes.toString()).id;
  const source = JSON.parse((await raw('maps', Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG whole')]), dm)).bytes.toString()).id;

  await act({ do: 'add-monsters', block: { ...goblin, name: 'Grik the Betrayer' }, qty: 1 });
  const e = (await call('GET', `fights/${id}`, undefined, dm)).body.e;
  const at = (name: string) => e.combatants.find((c: any) => c.name === name).id;
  const [A, B, G] = [at('Aria'), at('Bo'), at('Grik the Betrayer')];
  await map({ m: 'new', cols: 20, rows: 10 });
  await map({ m: 'set', put: { image: { id: pic, source, across: 20, dx: 0, dy: 0 } } });
  await map({ m: 'walls', set: { ...Object.fromEntries(Array.from({ length: 10 }, (_, y) => [`10,${y},v`, 'wall'])), '15,3,v': 'secret', '3,8,h': 'secret' } });
  await map({ m: 'place', at: { [A]: [2, 5], [B]: [4, 5], [G]: [15, 5] } });
  expect((await call('GET', 'table/map', undefined, ann)).body).toMatchObject({ map: null, has: true, running: false });
  await act({ do: 'start', rolls: { [A]: 20, [B]: 15, [G]: 10 } });

  let v = (await call('GET', 'table/map', undefined, ann)).body;
  expect(v.map.tokens.map((t: any) => t.name)).toEqual(['Aria', 'Bo']);
  expect(v.map.mine[0]).toMatchObject({ id: A, left: 30, turn: true });
  // beyond the wall: nothing at all, in any answer a player can get
  for (const u of ['table/map', 'table']) { const t = JSON.stringify((await call('GET', u, undefined, ann)).body); expect(t).not.toMatch(/Grik|Betrayer|Secret Lair|secret|"15,3,v"/); expect(t).not.toContain(G); }
  for (let y = 0; y < 10; y++) expect(v.map.squares.slice(y * 20 + 10, y * 20 + 20)).toBe('0000000000');
  expect(v.map.walls.find((w: any) => w[0] === '3,8,h')[1]).toBe('wall'); // a secret door looks like a wall
  for (const u of [`fights/${id}`, `fights/${id}/map`, `maps/${pic}/squares`, `maps/${source}/source`]) expect((await call('GET', u, undefined, ann)).status).toBe(403);
  // asking for every square of the picture brings only the seen ones
  const got = unbundle((await raw('table/squares', JSON.stringify({ image: pic, want: Array.from({ length: 200 }, (_, i) => i) }), ann, 'application/json')).bytes);
  expect(got.at.size).toBe(100);
  expect([...got.at.keys()].every((i) => i % 20 < 10)).toBe(true);
  expect(got.at.get(45)!.toString()).toContain('square 45.');

  // moving: only yourself, only on your turn, only as the rules allow
  const go = (cookie: string, m: unknown) => call('POST', 'table', { do: 'map', map: m }, cookie);
  expect((await go(ann, { m: 'step', id: A, dx: 1, dy: 0, from: [2, 5] })).body.map.mine[0]).toMatchObject({ left: 25, back: true });
  expect((await go(ann, { m: 'step', id: B, dx: 1, dy: 0, from: [4, 5] })).status).toBe(403);
  expect((await go(ben, { m: 'step', id: B, dx: 1, dy: 0, from: [4, 5] })).body.error).toMatch(/isn’t your turn/);
  for (const m of [{ m: 'place', at: { [A]: [19, 5] } }, { m: 'team', ids: [A], to: '' }, { m: 'brush', who: 'all', at: 'all', to: '+' }, { m: 'door', edge: '3,8,h', to: 'open' }]) expect((await go(ann, m)).status, m.m).toBe(403);
  await map({ m: 'set', put: { moves: 'locked' } });
  expect((await go(ann, { m: 'back', id: A })).body.error).toMatch(/paused/);
  await map({ m: 'set', put: { moves: 'free' } });
  expect((await go(ben, { m: 'step', id: B, dx: 1, dy: 0, from: [4, 5] })).status).toBe(200);
  await map({ m: 'set', put: { moves: 'turns' } });

  // an alliance ends: Bo, behind the wall, drops off Ann's map and out of her turn order
  await map({ m: 'place', at: { [B]: [14, 5] } });
  expect(JSON.stringify((await call('GET', 'table/map', undefined, ann)).body)).toContain('Grik');
  await map({ m: 'team', ids: [B], to: 'two' });
  v = (await call('GET', 'table/map', undefined, ann)).body;
  expect(v.map.tokens.map((t: any) => t.name)).toEqual(['Aria']);
  expect((await call('GET', 'table', undefined, ann)).body.combatants.map((c: any) => c.name)).toEqual(['Aria']);
  expect((await call('GET', 'table/map', undefined, ben)).body.map.tokens.map((t: any) => t.name).sort()).toEqual(['Bo', 'Grik the Betrayer']);
  // "you're next" is about who really goes next, not who is next in the list a player can see
  const next = async (cookie: string) => [(await call('GET', 'table', undefined, cookie)).body.next, (await call('GET', 'table/map', undefined, cookie)).body.next];
  expect([await next(ben), await next(ann)]).toEqual([[true, true], [false, false]]);
  await act({ do: 'turn', id: B });
  expect(await next(ann)).toEqual([false, false]);
  await act({ do: 'turn', id: G });
  expect(await next(ann)).toEqual([true, true]);
  await act({ do: 'turn', id: A });
  // the shared screen gives neither away
  const token = (await call('POST', 'table/link', {}, dm)).body.token;
  expect((await call('GET', `screen/${token}/map`)).body.map.tokens).toEqual([]);

  // taking back a whole walk is one undo for the DM
  const x = (await call('GET', `fights/${id}`, undefined, dm)).body.e.map.tokens[A].x;
  await go(ann, { m: 'step', id: A, dx: 0, dy: 1, from: [x, 5] }); await go(ann, { m: 'step', id: A, dx: 0, dy: 1, from: [x, 6] });
  expect((await call('POST', `fights/${id}/undo`, {}, dm)).body.e.map.tokens[A]).toMatchObject({ x, y: 5 });
  await map({ m: 'set', put: { off: true } });
  expect((await call('GET', 'table/map', undefined, ann)).body.map).toBeNull();
  await app.store.flush();
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'encounters', `${id}.json`), 'utf8')).map.off).toBe(true);
}, 30_000);
