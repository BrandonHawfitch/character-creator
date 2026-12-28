/** What must never go wrong: who is the DM, wrong PINs, other people’s things, and damaged files. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Auth } from '../server/auth.ts';
import { createApp } from '../server/index.ts';
import { Album, Pictures } from '../server/pictures.ts';
import { testApp } from './app.ts';
import { c24 } from './helpers.ts';

const png = (s: string) => Buffer.concat([Buffer.from([0x89]), Buffer.from(`PNG ${s}`)]);

describe('damaged files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-safety-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  it('never starts without its profiles, or whoever came first would be the DM', () => {
    fs.writeFileSync(path.join(dir, 'profiles.json'), '[{"id":');
    expect(() => new Auth(dir)).toThrow(/profiles\.json can’t be read/);
    expect(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')).toBe('[{"id":'); // untouched
    fs.rmSync(path.join(dir, 'profiles.json'));
  });
  it('starts with anything else broken, says so, and leaves the files alone', () => {
    for (const d of ['characters', 'encounters', 'packs']) {
      fs.mkdirSync(path.join(dir, d), { recursive: true });
      fs.writeFileSync(path.join(dir, d, 'bad.json'), 'not json');
    }
    for (const f of ['tournament.json', 'stage.json', 'sessions.json']) fs.writeFileSync(path.join(dir, f), '{');
    const app = createApp({ data: dir });
    const said = app.store.problems.join('\n');
    for (const x of ['characters/bad.json', 'encounters/bad.json', 'packs/bad.json', 'tournament.json', 'stage.json'])
      expect(said).toContain(x);
    expect(fs.readFileSync(path.join(dir, 'characters', 'bad.json'), 'utf8')).toBe('not json');
    expect(fs.existsSync(path.join(dir, 'tournament.broken.json'))).toBe(true);
    app.server.close();
  });
  it('pictures nobody uses go after a day; those in use stay, and names can’t reach other folders', async () => {
    const a = new Album(dir, 'letters');
    const [kept, unused, recent] = [await a.add(png('1')), await a.add(png('2')), await a.add(png('3'))].map(
      (x) => x.id,
    );
    const old = new Date(Date.now() - 2 * 864e5);
    for (const x of [kept, unused]) fs.utimesSync(path.join(dir, 'letters', x), old, old);
    a.tidy((x) => x === kept);
    expect([kept, unused, recent].map((x) => a.has(x))).toEqual([true, false, true]);
    expect((await a.get(kept)).type).toBe('image/png');
    await expect(a.get('../stage.json')).rejects.toThrow(/no longer here/);
    await expect(a.add(Buffer.from('<svg/>'))).rejects.toThrow(/isn’t a picture/);
    await a.drop(kept);
    expect(a.has(kept)).toBe(false);

    const p = new Pictures(dir);
    await p.addSource('used', png('m'));
    await p.addSource('lost', png('n'));
    const month = new Date(Date.now() - 30 * 864e5);
    for (const x of ['used', 'lost']) fs.utimesSync(path.join(dir, 'maps', `${x}.source`), month, month);
    p.tidy((x) => x === 'used');
    expect([p.has('used', 'source'), p.has('lost', 'source'), p.has('../stage', 'source')]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('people', () => {
  const { app, call, join, fighter, raw } = testApp('people');
  let dm = { cookie: '', id: '' };
  let ann = { cookie: '', id: '' };
  let ben = { cookie: '', id: '' };
  beforeAll(async () => {
    dm = await join('Dee');
    ann = await join('Ann');
    ben = await join('Ben');
  });
  it('only the first profile is a DM by itself, and there is always one left', async () => {
    const l = (await call('GET', 'state')).body.profiles as any[];
    expect(l.map((p) => p.role)).toEqual(['dm', 'player', 'player']);
    expect((await call('POST', 'profiles', { name: 'Eve', role: 'dm' }, ann.cookie)).status).toBe(403);
    expect((await call('POST', 'profiles', { name: ' ann ' })).status).toBe(400); // the name is taken
    expect((await call('PATCH', `profiles/${ann.id}`, { role: 'dm' }, ann.cookie)).status).toBe(403);
    expect((await call('PATCH', `profiles/${ben.id}`, { name: 'Bad' }, ann.cookie)).status).toBe(403);
    expect((await call('PATCH', `profiles/${dm.id}`, { role: 'player' }, dm.cookie)).status).toBe(400);
    expect((await call('DELETE', `profiles/${dm.id}`, undefined, dm.cookie)).status).toBe(400);
  });
  it('a PIN is asked for, never sent out, and can’t be guessed quickly', async () => {
    expect((await call('PATCH', `profiles/${ben.id}`, { pin: '12' }, ben.cookie)).status).toBe(400);
    expect((await call('PATCH', `profiles/${ben.id}`, { pin: '2468' }, ben.cookie)).status).toBe(200);
    const l = await call('GET', 'state');
    expect(l.body.profiles.find((p: any) => p.id === ben.id).hasPin).toBe(true);
    expect(JSON.stringify(l.body)).not.toMatch(/salt|hash/);
    expect((await call('POST', 'login', { id: ben.id, pin: '2468' })).status).toBe(200);
    const tries = await Promise.all(
      Array.from({ length: 12 }, (_, i) => call('POST', 'login', { id: ben.id, pin: `000${i % 10}` })),
    );
    expect(tries.filter((x) => x.status === 401).length).toBeLessThanOrEqual(5);
    expect(tries.some((x) => x.status === 429)).toBe(true);
    expect((await call('POST', 'login', { id: ben.id, pin: '2468' })).status).toBe(429); // even the right one waits
  });
  it('players can’t reach each other’s characters, or anything of the DM’s', async () => {
    const c = await fighter(ann, 'Aria');
    expect((await call('GET', `characters/${c}`, undefined, ann.cookie)).status).toBe(200);
    expect((await call('GET', `characters/${c}`, undefined, ben.cookie)).status).toBe(404);
    expect((await call('GET', `characters/${c}`, undefined, dm.cookie)).status).toBe(200);
    expect((await call('DELETE', `characters/${c}`, undefined, ben.cookie)).status).toBe(404);
    const id = (await call('POST', 'fights', { name: 'Secret', edition: '2014' }, dm.cookie)).body.id;
    const tries: [string, string, unknown?][] = [
      ['GET', 'fights'],
      ['GET', `fights/${id}`],
      ['POST', `fights/${id}/do`, { do: 'end' }],
      ['DELETE', `fights/${id}`],
      ['GET', 'party'],
      ['POST', 'table/show', { id, open: true }],
      ['POST', 'table/link', {}],
      ['PUT', 'table/settings', {}],
      ['POST', 'stage', { do: 'show', mode: 'blank' }],
      ['POST', 'tourney', { do: 'over' }],
    ];
    for (const [m, u, b] of tries) {
      expect([m, u, (await call(m, u, b, ann.cookie)).status]).toEqual([m, u, 403]);
      expect([m, u, (await call(m, u, b)).status]).toEqual([m, u, 401]);
    }
    expect((await raw('stage/picture', png('x'), ann.cookie)).status).toBe(403);
    expect((await call('GET', 'nothing-here', undefined, dm.cookie)).status).toBe(404);
  });
  it('a DM can look through a player’s eyes, but not act as them; a player can’t look at all', async () => {
    await fighter(ben, 'Bo');
    const seen = await call('GET', `characters?as=${ann.id}`, undefined, dm.cookie);
    expect(seen.body.map((c: any) => c.name)).toEqual(['Aria']);
    expect(app.store.characters.size).toBe(2);
    expect((await call('GET', `fights?as=${ann.id}`, undefined, dm.cookie)).status).toBe(403);
    expect((await call('POST', `stage?as=${ann.id}`, { do: 'show', mode: 'blank' }, dm.cookie)).status).toBe(403);
    expect((await call('GET', `fights?as=${dm.id}`, undefined, ben.cookie)).status).toBe(403);
  });
  it('a 2024 fight: rolls, damage and concentration by the newer rules', async () => {
    const hero = await fighter(ann, 'Nova', {
      edition: '2024',
      build: { levels: Array.from({ length: 5 }, (_, i) => ({ class: 'fighter', hp: i ? 'avg' : 'max' })) },
    });
    const id = (await call('POST', 'fights', { name: 'New', edition: '2024' }, dm.cookie)).body.id;
    const act = async (op: unknown) => {
      const r = await call('POST', `fights/${id}/do`, op, dm.cookie);
      expect(r.status, JSON.stringify([op, r.body])).toBe(200);
      return (await call('GET', `fights/${id}`, undefined, dm.cookie)).body.e;
    };
    const mage = Object.values(c24.monsters).find((m) => m.name === 'Mage')!;
    await act({ do: 'add-characters', ids: [hero] });
    let e = await act({ do: 'add-monsters', block: { ...mage, hp: 200, hitDice: undefined }, qty: 1 });
    const [H, M] = [e.combatants.find((c: any) => c.character), e.combatants.find((c: any) => c.block)];
    e = await act({ do: 'start', rolls: { [H.id]: 20, [M.id]: 5 } });
    expect(e.active).toBe(H.id);
    await act({ do: 'concentrate', id: M.id, on: 'Fly' });
    e = await act({ do: 'hp', ids: [M.id], kind: 'damage', amount: 90 });
    expect(e.checks.map((c: any) => c.dc)).toEqual([30]);
    await act({ do: 'hp', ids: [H.id], kind: 'damage', amount: 10 });
    const c = (await call('GET', `characters/${hero}`, undefined, ann.cookie)).body;
    expect(c.play.hp).toBeGreaterThan(0);
    e = await act({ do: 'next' });
    expect(e.active).toBe(M.id);
    expect((await call('GET', 'table', undefined, ann.cookie)).body.round).toBe(1);
  });
});
