import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/index.ts';
import { fetchPage, isPublic } from '../server/fetch-page.ts';
import { newCharacter } from '../shared/types.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-'));
const app = createApp({ data: dir });
let base = '';
beforeAll(async () => { await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`; });
afterAll(() => { app.server.closeAllConnections(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = async (method: string, url: string, body?: unknown, cookie = '', headers: Record<string, string> = {}) => {
  const r = await fetch(base + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '', body: await r.json().catch(() => null) as any };
};

describe('server', () => {
  let dm = '', ann = '', bob = '', annId = '';
  it('profiles: first is a DM, players can’t make DMs, PINs are checked and limited', async () => {
    dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    const a = await call('POST', 'profiles', { name: 'Ann', pin: '1234' });
    ann = a.cookie; annId = a.body.id;
    expect(a.body).toMatchObject({ role: 'player', hasPin: true });
    expect(a.body.pin).toBeUndefined();
    bob = (await call('POST', 'profiles', { name: 'Bob' })).cookie;
    expect((await call('POST', 'profiles', { name: 'Evil', role: 'dm' }, bob)).status).toBe(403);
    expect((await call('POST', 'profiles', { name: 'Evil', role: 'dm' })).status).toBe(403);
    expect((await call('PATCH', `profiles/${annId}`, { pin: '' }, bob)).status).toBe(403);
    expect((await call('POST', 'login', { id: annId, pin: '1234' })).status).toBe(200);
    const codes = await Promise.all(Array.from({ length: 8 }, () => call('POST', 'login', { id: annId, pin: '9999' })));
    expect(codes.filter((x) => x.status === 401).length).toBe(5);
    expect(codes.filter((x) => x.status === 429).length).toBe(3);
    expect(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')).not.toContain('1234"');
  });
  it('characters belong to their owner; conflicts are reported; deletes go to the trash', async () => {
    const c = (await call('POST', 'characters', { ...newCharacter('2024', annId, 'x'), name: 'Aria' }, ann)).body;
    expect(c.rev).toBe(1);
    expect((await call('GET', `characters/${c.id}`, undefined, bob)).status).toBe(404);
    expect((await call('PUT', `characters/${c.id}`, c, bob)).status).toBe(404);
    expect((await call('DELETE', `characters/${c.id}`, undefined, bob)).status).toBe(404);
    expect((await call('GET', 'characters', undefined, bob)).body).toEqual([]);
    expect((await call('GET', 'characters', undefined, dm)).body.length).toBe(1);
    expect((await call('GET', 'characters')).status).toBe(401);
    const two = await Promise.all([call('PUT', `characters/${c.id}`, { ...c, name: 'A' }, ann), call('PUT', `characters/${c.id}`, { ...c, name: 'B' }, ann)]);
    expect(two.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await call('PUT', `characters/${c.id}`, { ...c, rev: 2, edition: '2014' }, ann)).status).toBe(400);
    expect((await call('PUT', `characters/${c.id}`, { ...c, rev: 2, ownerId: 'bob' }, ann)).status).toBe(403);
    expect((await call('DELETE', `characters/${c.id}`, undefined, ann)).status).toBe(200);
    expect(fs.readdirSync(path.join(dir, 'trash')).length).toBe(1);
  });
  it('content packs are checked, and only a DM changes or imports them', async () => {
    const feat = { id: 'x', name: 'X', text: '', effects: [{ type: 'bonus', target: 'ac', value: '1' }] };
    expect((await call('POST', 'packs', { id: 'mine', name: 'Mine', edition: '2014', feats: [{ ...feat, effects: [{ type: 'bonus', target: 'ac', value: '1 +' }] }] }, dm)).body.error).toMatch(/X, effects/);
    expect((await call('POST', 'packs', { id: '../evil', name: 'Mine', edition: '2014', feats: [feat] }, dm)).status).toBe(400);
    expect((await call('POST', 'packs', { id: 'mine', name: 'Mine', edition: '2014', feats: [feat] }, dm)).status).toBe(200);
    expect((await call('POST', 'packs', { id: 'mine', name: 'Mine', edition: '2014', feats: [feat] }, bob)).status).toBe(403);
    expect((await call('GET', 'content/2014', undefined, bob)).body.map((p: any) => p.id)).toContain('mine');
    expect((await call('GET', 'content/2024', undefined, bob)).body.map((p: any) => p.id)).not.toContain('mine');
    for (const [m, u] of [['DELETE', 'packs/mine/feats/x'], ['POST', 'import'], ['GET', 'ai']]) expect((await call(m, u, m === 'POST' ? { text: 'x', edition: '2014' } : undefined, ann)).status, u).toBe(403);
    // the DM's own versions come last, so they win over anything imported later
    expect((await call('POST', 'packs', { id: 'homebrew-2014', name: 'Homebrew', edition: '2014', feats: [feat] }, dm)).status).toBe(200);
    expect((await call('POST', 'packs', { id: 'zz', name: 'ZZ', edition: '2014', feats: [feat] }, dm)).status).toBe(200);
    expect((await call('GET', 'content/2014', undefined, bob)).body.at(-1).id).toBe('homebrew-2014');
    expect((await call('DELETE', 'packs/mine/feats/x', undefined, dm)).status).toBe(200);
    expect((await call('GET', 'packs/mine', undefined, ann)).status).toBe(404);
  });
  it('refuses odd hosts, form posts and paths outside the app', async () => {
    const raw = (p: string, headers: Record<string, string>) => new Promise<number>((r) => http.get(base.replace('/api/', p), { headers }, (x) => { x.resume(); r(x.statusCode!); }));
    expect(await raw('/api/state', { host: 'evil.example.com' })).toBe(403);
    expect(await raw('/api/state', { host: 'raspberrypi.local:8080' })).toBe(200);
    expect(await raw('/..%2f..%2fpackage.json', { host: 'localhost' })).toBe(404);
    expect((await fetch(`${base}logout`, { method: 'POST', body: 'x', headers: { 'Content-Type': 'text/plain', cookie: bob } })).status).toBe(200);
    expect((await fetch(`${base}characters`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain', cookie: ann } })).status).toBe(415);
  });
  it('the page fetcher stays out of the home network', async () => {
    for (const ip of ['127.0.0.1', '192.168.1.1', '10.0.0.1', '172.20.0.1', '169.254.1.1', '100.64.0.1', '::1', '::ffff:192.168.1.1', 'fe80::1', 'fd00::1', '64:ff9b::a00:1', '2002:c0a8:101::']) expect([ip, isPublic(ip)]).toEqual([ip, false]);
    for (const ip of ['1.1.1.1', '2606:4700::1111']) expect(isPublic(ip)).toBe(true);
    for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'file:///etc/passwd', 'http://[::ffff:127.0.0.1]/']) await expect(fetchPage(u), u).rejects.toThrow(/private|Only http|couldn’t/);
  });
  it('the AI helper link: pairing, a job, and wording copied from the source', async () => {
    const { code } = (await call('POST', 'ai/pair', {}, dm)).body;
    expect((await call('POST', 'ai/command', { type: 'install' }, dm)).status).toBe(409);
    const { key } = (await call('POST', 'helper/connect', { code })).body;
    expect((await call('POST', 'helper/connect', { code })).status).toBe(403);
    const h = { 'x-helper-key': key };
    const waiting = call('POST', 'helper/next', {}, '', h);
    const text = 'Knight of Ash\n\nEmber Ward\n\nFrom 3rd level you gain a +1 bonus to AC.\n\nCinder Step\n\nAt 7th level your speed increases by 10 feet.';
    expect((await call('POST', 'ai/command', { type: 'extract', model: 'm', edition: '2014', text }, dm)).status).toBe(200);
    const job = (await waiting).body.job;
    expect(job.prompt).toMatch(/\[1\] Knight of Ash/);
    await call('POST', 'helper/report', { job: job.id, done: true, answer: { entries: [{ kind: 'subclass', name: 'Knight of Ash', parent: 'Fighter', first: 1, last: 5, features: [{ name: 'Ember Ward', level: 3, first: 2, last: 3 }, { name: 'Made Up', level: 7, first: 4, last: 5 }] }] } }, '', h);
    const j = (await call('GET', 'ai', undefined, dm)).body.jobs[0];
    expect(j.state).toBe('done');
    expect(j.result.drafts[0].entry).toMatchObject({ name: 'Knight of Ash', classId: 'fighter', features: [{ name: 'Ember Ward', level: 3, effects: [{ type: 'bonus', target: 'ac', value: '1' }] }, { level: 7 }] });
    expect(j.result.drafts[0].notes[0]).toMatch(/Made Up/);
    expect((await call('GET', 'ai', undefined, ann)).status).toBe(403);
  });
  it('built-in and converted content passes the checks', async () => {
    const { checkPack } = await import('../shared/schema.ts');
    for (const f of ['content/srd-2014.json', 'content/srd-2024.json', 'data/packs/custom-builder-full.json']) if (fs.existsSync(f)) {
      const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
      expect(JSON.stringify(checkPack(raw)).length, f).toBeGreaterThan(JSON.stringify(raw).length * 0.999);
    }
  });
});
