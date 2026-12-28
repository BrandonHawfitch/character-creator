import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fetchPage, isPublic } from '../server/fetch-page.ts';
import { newCharacter } from '../shared/types.ts';
import { testApp } from './app.ts';

const { dir, url, call } = testApp('server');

describe('server', () => {
  let dm = '',
    ann = '',
    bob = '',
    annId = '';
  it('profiles: first is a DM, players can’t make DMs, PINs are checked and limited', async () => {
    dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    const a = await call('POST', 'profiles', { name: 'Ann', pin: '1234' });
    ann = a.cookie;
    annId = a.body.id;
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
  it('each profile says which rules it uses, and can change its mind', async () => {
    const make = (name: string, rules?: unknown) => call('POST', 'profiles', { name, rules });
    const a = await make('Rae', '2014');
    expect(a.body).toMatchObject({ rules: '2014' });
    expect((await make('Bo', 'both')).body.rules).toBeUndefined();
    expect((await make('Cy')).body.rules).toBeUndefined();
    expect((await make('Di', '1974')).status).toBe(400);
    const mine = async () => (await call('GET', 'state', undefined, a.cookie)).body.me.rules;
    const set = (rules: unknown) => call('PATCH', `profiles/${a.body.id}`, { rules }, a.cookie);
    await set('2024');
    expect(await mine()).toBe('2024');
    expect((await set('x')).status).toBe(400);
    await call('PATCH', `profiles/${a.body.id}`, { name: 'Rae R' }, a.cookie);
    expect(await mine()).toBe('2024');
    await set('both');
    expect(await mine()).toBeUndefined();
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
    const two = await Promise.all([
      call('PUT', `characters/${c.id}`, { ...c, name: 'A' }, ann),
      call('PUT', `characters/${c.id}`, { ...c, name: 'B' }, ann),
    ]);
    expect(two.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await call('PUT', `characters/${c.id}`, { ...c, rev: 2, edition: '2014' }, ann)).status).toBe(400);
    expect((await call('PUT', `characters/${c.id}`, { ...c, rev: 2, ownerId: 'bob' }, ann)).status).toBe(403);
    expect((await call('DELETE', `characters/${c.id}`, undefined, ann)).status).toBe(200);
    expect(fs.readdirSync(path.join(dir, 'trash')).length).toBe(1);
  });
  it('a fight: live on every screen, the character’s own sheet changes, and players get only what they may see', async () => {
    const goblin = (await call('GET', 'content/2014', undefined, dm)).body[0].monsters.find(
      (m: any) => m.id === 'goblin',
    );
    expect((await call('GET', 'content/2014', undefined, ann)).body[0].monsters).toBeUndefined();
    const base14 = newCharacter('2014', annId, 'x');
    const c = (
      await call(
        'POST',
        'characters',
        {
          ...base14,
          name: 'Brakka',
          build: {
            ...base14.build,
            done: true,
            abilities: { method: 'manual', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } },
            levels: [{ class: 'fighter', hp: 'max' }],
          },
        },
        ann,
      )
    ).body; // 12 HP
    for (const u of ['fights', 'party', 'table/settings'])
      expect((await call('GET', u, undefined, ann)).status).toBe(403);
    expect((await call('GET', 'table', undefined, ann)).body).toBeNull();
    const id = (await call('POST', 'fights', { name: 'Ambush', edition: '2014' }, dm)).body.id;
    const act = async (op: unknown) => {
      const r = await call('POST', `fights/${id}/do`, op, dm);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };
    await act({ do: 'add-monsters', block: goblin, qty: 2, hidden: true });
    let f = await act({ do: 'add-characters', ids: [c.id] });
    expect(f.hard.word).toBe('Deadly');
    const [g1, g2, me] = f.e.combatants.map((x: any) => x.id);

    // a player's screen hears about it
    const stop = new AbortController();
    const live = await fetch(url('live'), { headers: { cookie: ann }, signal: stop.signal });
    const reader = live.body!.getReader();
    let heard = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          heard += new TextDecoder().decode(value);
        }
      } catch {
        /* stopped */
      }
    })();

    await act({ do: 'start', rolls: { [me]: 18, [g1]: 12, [g2]: 5 } });
    f = await act({ do: 'hp', ids: [me], kind: 'damage', amount: 5 });
    expect(f.people[c.id]).toMatchObject({ hp: 7, max: 12 });
    expect((await call('GET', `characters/${c.id}`, undefined, ann)).body.play.hp).toBe(7);
    await act({ do: 'set', ids: [g1], put: { hidden: false } });
    const v = (await call('GET', 'table', undefined, ann)).body;
    expect(v.combatants.map((x: any) => x.name)).toEqual(['Brakka', 'Goblin 1']);
    expect(JSON.stringify(v)).not.toContain('Goblin 2');
    await vi.waitFor(() => {
      expect(heard).toContain('event: table');
      expect(heard).toContain(c.id);
    });
    stop.abort();
    expect(heard).not.toContain('event: fight');

    // suggestions, and ending one's own turn only
    expect((await call('POST', 'table', { do: 'suggest', targets: [g2], kind: 'damage', amount: 4 }, ann)).status).toBe(
      400,
    );
    expect((await call('POST', 'table', { do: 'suggest', targets: [g1], kind: 'damage', amount: 9 }, ann)).status).toBe(
      200,
    );
    f = (await call('GET', `fights/${id}`, undefined, dm)).body;
    expect(f.suggestions).toMatchObject([{ from: 'Ann', amount: 9 }]);
    f = (await call('POST', `fights/${id}/suggestions/${f.suggestions[0].id}`, { answer: 'half' }, dm)).body;
    expect(f.e.combatants.find((x: any) => x.id === g1).hp).toBe(3);
    expect((await call('POST', 'table', { do: 'end-turn', id: g1 }, ann)).status).toBe(403);
    expect((await call('POST', 'table', { do: 'end-turn', id: me }, bob)).status).toBe(403);
    expect((await call('POST', 'table', { do: 'end-turn', id: me }, ann)).status).toBe(200);
    expect((await call('POST', 'table', { do: 'end-turn', id: me }, ann)).status).toBe(409);

    // undo takes back the DM's change and keeps what the player did since
    await act({ do: 'hp', ids: [me], kind: 'damage', amount: 3 });
    const now = (await call('GET', `characters/${c.id}`, undefined, ann)).body;
    await call('PUT', `characters/${c.id}`, { ...now, coins: { ...now.coins, gp: 7 } }, ann);
    f = (await call('POST', `fights/${id}/undo`, {}, dm)).body;
    expect(f.people[c.id].hp).toBe(7);
    expect((await call('GET', `characters/${c.id}`, undefined, ann)).body.coins.gp).toBe(7);

    // the shared screen
    expect((await call('GET', 'screen/')).status).toBe(404);
    expect((await call('GET', 'screen/undefined')).status).toBe(404);
    const { token } = (await call('POST', 'table/link', {}, dm)).body;
    expect((await call('GET', `screen/${token}`)).body.combatants.length).toBe(2);
    await call('POST', 'table/link', { renew: true }, dm);
    expect((await call('GET', `screen/${token}`)).status).toBe(404);

    const copy = (await call('POST', 'fights', { copy: id }, dm)).body.id;
    expect((await call('GET', `fights/${copy}`, undefined, dm)).body.e).toMatchObject({
      name: 'Ambush (copy)',
      running: false,
    });
    expect((await call('GET', `characters/${c.id}`, undefined, ann)).body.play.turn).not.toBeNull();
    expect((await call('DELETE', `fights/${id}`, undefined, dm)).status).toBe(200);
    expect((await call('GET', `characters/${c.id}`, undefined, ann)).body.play.turn).toBeNull();
    expect((await call('GET', 'table', undefined, ann)).body).toBeNull();
    expect((await call('POST', 'party/do', { ids: [c.id], do: 'long' }, dm)).status).toBe(200);
    expect((await call('GET', 'party', undefined, dm)).body.people[0].hp).toBe(12);
    await call('DELETE', `characters/${c.id}`, undefined, ann);
  });
  it('content packs are checked, and only a DM changes or imports them', async () => {
    const feat = { id: 'x', name: 'X', text: '', effects: [{ type: 'bonus', target: 'ac', value: '1' }] };
    expect(
      (
        await call(
          'POST',
          'packs',
          {
            id: 'mine',
            name: 'Mine',
            edition: '2014',
            feats: [{ ...feat, effects: [{ type: 'bonus', target: 'ac', value: '1 +' }] }],
          },
          dm,
        )
      ).body.error,
    ).toMatch(/X, effects/);
    expect(
      (await call('POST', 'packs', { id: '../evil', name: 'Mine', edition: '2014', feats: [feat] }, dm)).status,
    ).toBe(400);
    expect((await call('POST', 'packs', { id: 'mine', name: 'Mine', edition: '2014', feats: [feat] }, dm)).status).toBe(
      200,
    );
    expect(
      (await call('POST', 'packs', { id: 'mine', name: 'Mine', edition: '2014', feats: [feat] }, bob)).status,
    ).toBe(403);
    expect((await call('GET', 'content/2014', undefined, bob)).body.map((p: any) => p.id)).toContain('mine');
    expect((await call('GET', 'content/2024', undefined, bob)).body.map((p: any) => p.id)).not.toContain('mine');
    for (const [m, u] of [
      ['DELETE', 'packs/mine/feats/x'],
      ['POST', 'import'],
      ['GET', 'ai'],
    ])
      expect((await call(m, u, m === 'POST' ? { text: 'x', edition: '2014' } : undefined, ann)).status, u).toBe(403);
    // the DM's own versions come last, so they win over anything imported later
    expect(
      (await call('POST', 'packs', { id: 'homebrew-2014', name: 'Homebrew', edition: '2014', feats: [feat] }, dm))
        .status,
    ).toBe(200);
    expect((await call('POST', 'packs', { id: 'zz', name: 'ZZ', edition: '2014', feats: [feat] }, dm)).status).toBe(
      200,
    );
    expect((await call('GET', 'content/2014', undefined, bob)).body.at(-1).id).toBe('homebrew-2014');
    expect((await call('DELETE', 'packs/mine/feats/x', undefined, dm)).status).toBe(200);
    expect((await call('GET', 'packs/mine', undefined, ann)).status).toBe(404);
  });
  it('refuses odd hosts, form posts and paths outside the app', async () => {
    const raw = (p: string, headers: Record<string, string>) =>
      new Promise<number>((r) =>
        http.get(url('').replace('/api/', p), { headers }, (x) => {
          x.resume();
          r(x.statusCode!);
        }),
      );
    expect(await raw('/api/state', { host: 'evil.example.com' })).toBe(403);
    expect(await raw('/api/state', { host: 'raspberrypi.local:8080' })).toBe(200);
    expect(await raw('/..%2f..%2fpackage.json', { host: 'localhost' })).toBe(404);
    expect(
      (
        await fetch(url('logout'), {
          method: 'POST',
          body: 'x',
          headers: { 'Content-Type': 'text/plain', cookie: bob },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(url('characters'), {
          method: 'POST',
          body: '{}',
          headers: { 'Content-Type': 'text/plain', cookie: ann },
        })
      ).status,
    ).toBe(415);
  });
  it('the page fetcher stays out of the home network', async () => {
    for (const ip of [
      '127.0.0.1',
      '192.168.1.1',
      '10.0.0.1',
      '172.20.0.1',
      '169.254.1.1',
      '100.64.0.1',
      '::1',
      '::ffff:192.168.1.1',
      'fe80::1',
      'fd00::1',
      '64:ff9b::a00:1',
      '2002:c0a8:101::',
    ])
      expect([ip, isPublic(ip)]).toEqual([ip, false]);
    for (const ip of ['1.1.1.1', '2606:4700::1111']) expect(isPublic(ip)).toBe(true);
    for (const u of [
      'http://127.0.0.1/',
      'http://localhost/',
      'http://[::1]/',
      'http://2130706433/',
      'http://0x7f.1/',
      'file:///etc/passwd',
      'http://[::ffff:127.0.0.1]/',
    ])
      await expect(fetchPage(u), u).rejects.toThrow(/private|Only http|couldn’t/);
  });
  it('the AI helper link: pairing, a job, and wording copied from the source', async () => {
    const { code } = (await call('POST', 'ai/pair', {}, dm)).body;
    expect((await call('POST', 'ai/command', { type: 'install' }, dm)).status).toBe(409);
    const { key } = (await call('POST', 'helper/connect', { code })).body;
    expect((await call('POST', 'helper/connect', { code })).status).toBe(403);
    const h = { 'x-helper-key': key };
    const waiting = call('POST', 'helper/next', {}, '', h);
    const text =
      'Knight of Ash\n\nEmber Ward\n\nFrom 3rd level you gain a +1 bonus to AC.\n\nCinder Step\n\nAt 7th level your speed increases by 10 feet.';
    expect((await call('POST', 'ai/command', { type: 'extract', model: 'm', edition: '2014', text }, dm)).status).toBe(
      200,
    );
    const job = (await waiting).body.job;
    expect(job.prompt).toMatch(/\[1\] Knight of Ash/);
    await call(
      'POST',
      'helper/report',
      {
        job: job.id,
        done: true,
        answer: {
          entries: [
            {
              kind: 'subclass',
              name: 'Knight of Ash',
              parent: 'Fighter',
              first: 1,
              last: 5,
              features: [
                { name: 'Ember Ward', level: 3, first: 2, last: 3 },
                { name: 'Made Up', level: 7, first: 4, last: 5 },
              ],
            },
          ],
        },
      },
      '',
      h,
    );
    const j = (await call('GET', 'ai', undefined, dm)).body.jobs[0];
    expect(j.state).toBe('done');
    expect(j.result.drafts[0].entry).toMatchObject({
      name: 'Knight of Ash',
      classId: 'fighter',
      features: [
        { name: 'Ember Ward', level: 3, effects: [{ type: 'bonus', target: 'ac', value: '1' }] },
        { level: 7 },
      ],
    });
    expect(j.result.drafts[0].notes[0]).toMatch(/Made Up/);
    expect((await call('GET', 'ai', undefined, ann)).status).toBe(403);
  });
  it('tells open pages at once when someone joins, is renamed or leaves', async () => {
    const stop = new AbortController();
    const live = await fetch(url('live'), { headers: { cookie: dm }, signal: stop.signal });
    let heard = '';
    void live
      .body!.pipeThrough(new TextDecoderStream())
      .pipeTo(new WritableStream({ write: (x) => void (heard += x) }))
      .catch(() => undefined);
    const times = (n: number) => expect.poll(() => heard.split('event: people').length - 1, { timeout: 3000 }).toBe(n);
    const late = await call('POST', 'profiles', { name: 'Latecomer' });
    await times(1);
    expect((await call('GET', 'state', undefined, dm)).body.profiles.map((p: any) => p.name)).toContain('Latecomer');
    await call('PATCH', `profiles/${late.body.id}`, { name: 'Early Bird' }, late.cookie);
    await times(2);
    await call('DELETE', `profiles/${late.body.id}`, undefined, dm);
    await times(3);
    stop.abort();
  });
  it('built-in and converted content passes the checks', async () => {
    const { checkPack } = await import('../shared/schema.ts');
    for (const f of ['content/srd-2014.json', 'content/srd-2024.json', 'data/packs/custom-builder-full.json'])
      if (fs.existsSync(f)) {
        const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(JSON.stringify(checkPack(raw)).length, f).toBeGreaterThan(JSON.stringify(raw).length * 0.999);
      }
  });
});
