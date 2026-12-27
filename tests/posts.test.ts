import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { newCharacter } from '../shared/types.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-posts-'));
const app = createApp({ data: dir });
let base = '';
let dm = ''; let ann = ''; let ben = ''; let A = ''; let B = ''; let aria = ''; let bo = '';
const call = async (method: string, url: string, body?: unknown, cookie = '') => { const r = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: await r.json().catch(() => null) as any }; };
const post = async (b: unknown, who = dm) => call('POST', 'posts', b, who);
const send = async (p: object) => { const r = await post({ do: 'send', post: { to: [A, B], ...p } }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.all.at(-1).id as string; };
const sees = async (who: string, id: string) => (await call('GET', 'posts', undefined, who)).body.posts.find((p: any) => p.id === id);
beforeAll(async () => {
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
  dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const a = await call('POST', 'profiles', { name: 'Ann' }); const b = await call('POST', 'profiles', { name: 'Ben' });
  [ann, A, ben, B] = [a.cookie, a.body.id, b.cookie, b.body.id];
  const mk = async (owner: string, cookie: string, name: string) => { const c = newCharacter('2014', owner, 'x'); return (await call('POST', 'characters', { ...c, name, build: { ...c.build, done: true, species: 'human', abilities: { method: 'manual', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } }, levels: [{ class: 'fighter', hp: 'max' }] } }, cookie)).body.id as string; };
  [aria, bo] = [await mk(A, ann, 'Aria'), await mk(B, ben, 'Bo')];
});
afterAll(async () => { app.server.closeAllConnections(); app.server.close(); await app.store.flush(); fs.rmSync(dir, { recursive: true, force: true }); });

it('a vote shows players exactly as much as the DM chose', async () => {
  const id = await send({ tool: 'vote', text: 'Trust him?', options: ['Yes', 'No'], show: 'names', when: 'closed' });
  expect((await post({ do: 'answer', id, value: [0, 1] }, ann)).status).toBe(400);
  expect((await post({ do: 'answer', id, value: [7] }, ann)).status).toBe(400);
  await post({ do: 'answer', id, value: [0] }, ann); await post({ do: 'answer', id, value: [1] }, ann); // changed their mind
  expect(await sees(ben, id)).toMatchObject({ open: true, unread: true, show: 'names' });
  expect(await sees(ben, id)).not.toHaveProperty('results');
  expect(await sees(ann, id)).toMatchObject({ answer: [1], unread: false });
  await post({ do: 'close', id });
  expect((await sees(ben, id)).results).toEqual({ counts: [0, 1], voted: 1, of: 2, names: [[], ['Ann']] });
  expect((await sees(ann, id)).unread).toBe(true); // the result is news
  expect((await post({ do: 'answer', id, value: [0] }, ben)).status).toBe(409);
  const totals = await send({ tool: 'vote', text: 'Left?', options: ['Yes', 'No'], show: 'totals', when: 'live' });
  await post({ do: 'answer', id: totals, value: [0] }, ann);
  expect((await sees(ben, totals)).results).toEqual({ counts: [1, 0], voted: 1, of: 2 });
  const secret = await send({ tool: 'vote', text: 'Right?', options: ['Yes', 'No'], show: 'none' });
  await post({ do: 'answer', id: secret, value: [0] }, ann); await post({ do: 'close', id: secret });
  expect(JSON.stringify(await sees(ben, secret))).not.toMatch(/results|counts|Ann|answers/);
});
it('a vote with a time limit closes by itself', async () => {
  const id = await send({ tool: 'vote', text: 'Quick!', options: ['A', 'B'], show: 'totals', when: 'closed', seconds: 5 });
  const p = (app as any).posts.posts.find((x: any) => x.id === id); p.ends = Date.now() + 60; (app as any).posts.wind();
  await new Promise((r) => setTimeout(r, 250));
  expect(await sees(ann, id)).toMatchObject({ open: false, results: { voted: 0 } });
});
it('answers, messages and notes stay between one player and the DM', async () => {
  const q = await send({ tool: 'ask', text: 'What do you fear?', kind: 'text' });
  await post({ do: 'answer', id: q, value: 'Spiders' }, ann);
  const n = await send({ tool: 'ask', text: 'How many?', kind: 'number' });
  expect((await post({ do: 'answer', id: n, value: 'lots' }, ann)).status).toBe(400);
  const m = await send({ tool: 'message', text: 'You hear a whisper.', reply: true });
  await post({ do: 'reply', id: m, text: 'I follow it' }, ann);
  await post({ do: 'reply', id: m, who: A, text: 'It leads down' });
  expect((await sees(ann, m)).thread.map((l: any) => [l.by, l.text])).toEqual([['player', 'I follow it'], ['dm', 'It leads down']]);
  const only = await send({ tool: 'message', text: 'The ring is cursed', to: [A], reply: false });
  expect((await post({ do: 'reply', id: only, text: 'hm' }, ann)).status).toBe(403);
  expect((await post({ do: 'reply', id: only, text: 'hm' }, ben)).status).toBe(404);
  expect((await post({ do: 'note', text: 'I pocket the ring' }, ann)).status).toBe(200);
  const kept = await post({ do: 'keep', post: { tool: 'handout', title: 'Later', text: 'The traitor is Ann', to: [B] } });
  expect(kept.status).toBe(200);
  expect(JSON.stringify((await call('GET', 'posts', undefined, ben)).body)).not.toMatch(/Spiders|follow it|leads down|cursed|pocket|traitor/);
  expect(JSON.stringify((await call('GET', 'posts', undefined, dm)).body)).toMatch(/Spiders.*pocket the ring/);
  for (const b of [{ do: 'send', post: { tool: 'message', text: 'x', to: [B] } }, { do: 'tools', tool: 'vote', on: false }, { do: 'close', id: m }, { do: 'delete', id: m }, { do: 'clear' }]) expect((await post(b, ann)).status, b.do).toBeGreaterThanOrEqual(403);
});
it('rolls use the character’s own bonus, once, by their own player', async () => {
  const r = await send({ tool: 'roll', roll: { what: 'save.str', dc: 15, chars: [aria, bo] } });
  expect((await post({ do: 'answer', id: r, who: bo, die: 20 }, ann)).status).toBe(403);
  expect((await post({ do: 'answer', id: r, who: aria, die: 21 }, ann)).status).toBe(400);
  await post({ do: 'answer', id: r, who: aria, die: 10 }, ann);
  const mine = (await sees(ann, r)).roll;
  expect(mine.chars).toHaveLength(1);
  expect(mine.chars[0]).toMatchObject({ name: 'Aria', total: 10 + mine.chars[0].bonus });
  expect(mine.chars[0].bonus).toBe(5); // strength 16 and proficient
  expect(JSON.stringify(await sees(ann, r))).not.toMatch(/"dc"|pass|Bo/);
  expect((await post({ do: 'answer', id: r, who: aria }, ann)).status).toBe(409);
  await post({ do: 'again', id: r, who: aria });
  expect((await post({ do: 'answer', id: r, who: aria, mode: 'adv' }, ann)).body.posts.find((p: any) => p.id === r).roll.chars[0].detail).toMatch(/ and .* with advantage/);
  expect((await post({ do: 'roll', id: r, who: bo })).status).toBe(200);
});
it('the table shows what was asked, and only how many have answered', async () => {
  const shown = async () => (await call('GET', 'shown/posts', undefined, ben)).body.posts;
  const secret = await send({ tool: 'message', text: 'Only for Ann', to: [A] });
  const q = await send({ tool: 'ask', kind: 'text', text: 'What do you fear?', to: [A, B], screen: true });
  await post({ do: 'answer', id: q, value: 'Drowning' }, ann);
  const r = await send({ tool: 'roll', roll: { what: 'perception', dc: 17, chars: [aria, bo] }, screen: true });
  await post({ do: 'answer', id: r, who: aria, die: 13 }, ann);
  const l = await shown();
  expect(l.find((p: any) => p.id === secret)).toBeUndefined();
  expect(l.find((p: any) => p.id === q)).toMatchObject({ text: 'What do you fear?', got: [1, 2] });
  expect(l.find((p: any) => p.id === r)).toMatchObject({ roll: { name: 'Perception', chars: [] }, got: [1, 2] });
  expect(JSON.stringify(l)).not.toMatch(/Drowning|"dc"|Only for Ann|"total"/);
  await post({ do: 'close', id: q });
  expect((await shown()).find((p: any) => p.id === q)).toBeUndefined();
  await post({ do: 'delete', id: r });
});
it('handout pictures are only for those they were sent to', async () => {
  const pic = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG letter')]);
  const up = (c: string) => fetch(base + 'posts/picture', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie: c }, body: pic });
  expect((await up(ann)).status).toBe(403);
  const image = ((await (await up(dm)).json()) as any).id;
  const h = await send({ tool: 'handout', title: 'Letter', image, to: [A] });
  const get = async (c: string, u = `posts/handout/${h}`) => (await fetch(base + u, { headers: { cookie: c } })).status;
  expect([await get(ann), await get(dm), await get(ben), await get('')]).toEqual([200, 200, 404, 401]);
  const token = (await call('POST', 'table/link', {}, dm)).body.token;
  expect(await get('', `screen/${token}/handout/${h}`)).toBe(404);
  await post({ do: 'more', id: h, to: [B] }); expect(await get(ben)).toBe(200);
  const s = await send({ tool: 'handout', title: 'For all', image, screen: true });
  expect((await call('GET', `screen/${token}/posts`)).body.posts.map((p: any) => p.title)).toEqual(['For all']);
  expect(await get('', `screen/${token}/handout/${s}`)).toBe(200);
  await post({ do: 'screen', id: s, on: false }); expect(await get('', `screen/${token}/handout/${s}`)).toBe(404);
  await post({ do: 'delete', id: h }); expect(await get(ben)).toBe(404); expect(fs.existsSync(path.join(dir, 'handouts', image))).toBe(true);
  await post({ do: 'delete', id: s }); expect(fs.existsSync(path.join(dir, 'handouts', image))).toBe(false);
});
it('timers pause, and a tool that is off can’t be used', async () => {
  const t = await send({ tool: 'timer', text: 'Decide', seconds: 60 });
  await post({ do: 'timer', id: t, set: 'pause' });
  expect((await sees(ann, t)).left).toBeGreaterThan(55_000);
  await post({ do: 'timer', id: t, add: 30 }); await post({ do: 'timer', id: t, set: 'go' });
  expect((await sees(ann, t)).ends - Date.now()).toBeGreaterThan(80_000);
  const v = await send({ tool: 'vote', text: 'Still?', options: ['Yes', 'No'] });
  for (const tool of ['vote', 'timer', 'note']) await post({ do: 'tools', tool, on: false });
  expect((await post({ do: 'send', post: { tool: 'vote', text: 'x', options: ['a', 'b'], to: [A] } })).status).toBe(409);
  expect((await post({ do: 'answer', id: v, value: [0] }, ann)).status).toBe(409);
  expect((await post({ do: 'note', text: 'hello' }, ann)).status).toBe(409);
  expect([await sees(ann, t), (await sees(ann, v)).text]).toEqual([undefined, 'Still?']);
  await app.store.flush();
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'posts.json'), 'utf8')).tools).toMatchObject({ vote: false, ask: true });
});
