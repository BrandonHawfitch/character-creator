/** Several campaigns in one copy of the app: what they share, what stays apart, and who may do what. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CampaignCard, RosterRow } from '../shared/types.ts';
import { start, testApp } from './app.ts';

const { app, dir, url, call, raw, bring, join, fighter } = testApp('campaigns');
type Who = { cookie: string; id: string };
let dee: Who, ann: Who, bob: Who;
let one = '';
let two = '';
let sol = '';
const feat = (id: string, text = 'Text.') => ({ id, name: id, text });
const pack = (id: string, feats: object[] = [feat(`${id}-feat`)]) => ({
  format: 'loreforge.pack',
  version: 1,
  id,
  name: id,
  edition: '2014',
  feats,
});
const state = async (who: Who, at = '') =>
  (await call('GET', `state${at && `?in=${at}`}`, undefined, who.cookie)).body as {
    me: { role: string; host?: true };
    profiles: { id: string; name: string; role: string }[];
    campaign: string | null;
    campaigns: CampaignCard[];
    mayRun: boolean;
  };
const roster = async (who: Who) => (await call('GET', 'roster', undefined, who.cookie)).body.rows as RosterRow[];
const feats = async (who: Who, at: string) =>
  ((await call('GET', `content/2014?in=${at}`, undefined, who.cookie)).body as any[]).flatMap((p) =>
    p.id.startsWith('srd') ? [] : [p.id],
  );

it('begins with one campaign, and nobody has to think about it', async () => {
  dee = await join('Dee');
  ann = await join('Ann');
  bob = await join('Bob');
  const s = await state(dee);
  one = s.campaign!;
  expect(s.me).toMatchObject({ role: 'dm', host: true });
  expect(s.campaigns).toMatchObject([{ name: 'My campaign', role: 'dm', players: 2, dms: ['Dee'] }]);
  expect(await state(ann)).toMatchObject({ campaign: one, me: { role: 'player' }, mayRun: false });
  sol = await fighter(ann, 'Sol');
});

describe('two at once', () => {
  it('only those who are allowed start one, and its DM is nobody special elsewhere', async () => {
    expect((await call('POST', 'campaigns', { name: 'Mutiny' }, bob.cookie)).status).toBe(403);
    expect((await call('PATCH', `profiles/${bob.id}`, { runs: true }, ann.cookie)).status).toBe(403);
    expect((await call('PATCH', `profiles/${bob.id}`, { runs: true }, bob.cookie)).status).toBe(403);
    await call('PATCH', `profiles/${bob.id}`, { runs: true }, dee.cookie);
    expect((await call('POST', 'campaigns', { name: '  ' }, bob.cookie)).status).toBe(400);
    const r = await call('POST', 'campaigns', { name: 'The Deep' }, bob.cookie);
    two = r.body.id;
    // in two now, so there is no telling which one is meant until it is named
    expect((await state(bob)).campaign).toBeNull();
    expect((await state(bob, one)).me.role).toBe('player');
    expect((await state(bob, two)).me.role).toBe('dm');
    expect((await call('GET', `fights?in=${two}`, undefined, bob.cookie)).status).toBe(200);
    expect((await call('GET', `fights?in=${one}`, undefined, bob.cookie)).status).toBe(403);
  });
  it('someone who isn’t in one gets nothing from it, not even the host', async () => {
    for (const who of [dee, ann])
      for (const u of ['fights', 'characters', 'table', 'posts', 'handbook', 'content/2014', 'party', 'game'])
        expect([u, (await call('GET', `${u}?in=${two}`, undefined, who.cookie)).status]).toEqual([u, 409]);
    expect((await call('GET', `state?in=${two}`, undefined, ann.cookie)).body.campaign).toBe(one);
  });
  it('characters, encounters and people stay apart', async () => {
    await call('POST', `fights?in=${two}`, { edition: '2014', name: 'Kraken' }, bob.cookie);
    await call('POST', `fights?in=${one}`, { edition: '2014', name: 'Goblins' }, dee.cookie);
    const names = async (who: Who, at: string) =>
      (await call('GET', `fights?in=${at}`, undefined, who.cookie)).body.map((f: any) => f.name);
    expect(await names(bob, two)).toEqual(['Kraken']);
    expect(await names(dee, one)).toEqual(['Goblins']);
    expect((await call('GET', `characters?in=${two}`, undefined, bob.cookie)).body).toEqual([]);
    expect((await call('GET', `characters/${sol}?in=${two}`, undefined, bob.cookie)).status).toBe(404);
    expect((await state(bob, two)).profiles.map((p) => p.name)).toEqual(['Bob']);
  });
  it('anyone can join an open one; a closed one takes an invitation', async () => {
    await call('PATCH', `campaigns/${two}`, { open: false }, bob.cookie);
    expect((await state(ann)).campaigns.map((c) => c.name)).toEqual(['My campaign']);
    expect((await call('POST', `campaigns/${two}/join`, {}, ann.cookie)).status).toBe(403);
    const { join: code } = (await call('POST', `table/invite?in=${two}`, {}, bob.cookie)).body;
    expect((await call('POST', 'campaigns/join', { code: 'WRONG2' }, ann.cookie)).status).toBe(403);
    expect((await call('POST', 'campaigns/join', { code: code.toLowerCase() }, ann.cookie)).body.id).toBe(two);
    expect((await state(ann, two)).me.role).toBe('player');
    // someone new with the code goes straight there, and nowhere else
    const c = await call('POST', 'profiles', { name: 'Cy', join: code });
    expect((await call('GET', 'state', undefined, c.cookie)).body.campaign).toBe(two);
    expect((await call('POST', 'profiles', { name: 'Eve', join: 'NOPE22' })).status).toBe(403);
    expect((await call('PUT', `campaigns/${two}/members/${c.body.id}`, { role: null }, bob.cookie)).status).toBe(200);
    expect((await call('GET', 'state', undefined, c.cookie)).body.campaign).toBeNull();
  });
  it('news of one doesn’t reach the other', async () => {
    const hear = async (who: Who, at: string) => {
      const stop = new AbortController();
      const got: string[] = [];
      const r = await fetch(url(`live?in=${at}`), {
        headers: { cookie: who.cookie },
        signal: stop.signal,
      });
      void r
        .body!.pipeThrough(new TextDecoderStream())
        .pipeTo(
          new WritableStream({ write: (x) => void got.push(...[...x.matchAll(/event: (\w+)/g)].map((m) => m[1])) }),
        )
        .catch(() => undefined);
      return { got, stop: () => stop.abort() };
    };
    const [a, b] = [await hear(ann, one), await hear(ann, two)];
    await expect.poll(() => a.got.includes('hello') && b.got.includes('hello')).toBe(true);
    await call('PUT', `table/settings?in=${two}`, { suggest: false }, bob.cookie);
    await expect.poll(() => b.got.includes('table')).toBe(true);
    expect(a.got).not.toContain('table');
    a.stop();
    b.stop();
  });
});

describe('the library', () => {
  it('is shared, and each campaign says which packs it uses', async () => {
    expect((await bring(pack('shared'), dee.cookie)).status).toBe(200);
    expect(await feats(dee, one)).toEqual(['shared']);
    expect(await feats(bob, two)).toEqual(['shared']);
    const put = (who: Who, at: string, on: boolean, via = at) =>
      call('PUT', `campaigns/${at}/packs/shared?in=${via}`, { on }, who.cookie);
    expect((await put(ann, one, false)).status).toBe(403);
    expect((await put(bob, one, false, two)).status).toBe(403);
    expect((await put(dee, one, false)).status).toBe(200);
    expect(await feats(ann, one)).toEqual([]);
    expect(await feats(ann, two)).toEqual(['shared']);
    // outside of any campaign only what all of them use
    expect(await feats(ann, 'none')).toEqual([]);
    expect(app.hub.campaigns.get(one)!.store.content('2014').content.feats['shared-feat']).toBeUndefined();
    await put(dee, one, true);
    expect(await feats(ann, 'none')).toEqual(['shared']);
  });
  it('tells who needs a pack before it is switched off', async () => {
    await call(
      'PUT',
      `characters/${sol}?in=${one}`,
      {
        ...(await call('GET', `characters/${sol}?in=${one}`, undefined, ann.cookie)).body,
        build: {
          ...app.shelf.characters.get(sol)!.build,
          levels: Array.from({ length: 4 }, () => ({ class: 'fighter', hp: 'avg' })),
          choices: { 'fighter/asi-4': ['feat:shared-feat'] },
        },
      },
      ann.cookie,
    );
    const l = (await call('GET', `campaigns/${one}/packs?in=${one}`, undefined, dee.cookie)).body;
    expect(l).toMatchObject([{ id: 'shared', on: true, has: [['feats', 1]], others: 1 }]);
    expect((await call('GET', `campaigns/${two}/packs?in=${two}`, undefined, bob.cookie)).body[0].by).toEqual([]);
  });
  it('an update reaches the characters of every campaign, and names only those that are here', async () => {
    const deep = await fighter({ ...bob, cookie: bob.cookie }, 'Lost', {}).catch(() => '');
    // Bob is in two campaigns, so without naming one it goes to neither
    expect(app.shelf.characters.get(deep)!.campaign).toBeUndefined();
    await call('POST', 'roster/do', { ids: [deep], do: 'move', to: two }, bob.cookie);
    await app.shelf.changeCharacter(deep, (c) => ({ ...c, inventory: [{ id: 'x', item: 'orb', qty: 1 }] }));
    await app.shelf.changeCharacter(sol, (c) => ({ ...c, inventory: [{ id: 'x', item: 'orb', qty: 1 }] }));
    const items = (name: string, id = 'orb') => ({
      ...pack('gear'),
      feats: undefined,
      items: [{ id, name, kind: 'gear', text: `This is ${id}.` }],
    });
    await bring(items('Orb'), dee.cookie);
    const { plan, done } = await bring(items('Orb', 'the-orb'), dee.cookie);
    for (const x of [plan, done]) {
      expect(x.people.map((p) => p.name)).toEqual(['Sol']);
      expect(x.elsewhere).toBe(1);
    }
    // renamed for both of them
    expect(app.shelf.characters.get(sol)!.inventory[0].item).toBe('the-orb');
    expect(app.shelf.characters.get(deep)!.inventory[0].item).toBe('the-orb');
  });
  it('packs that come with a whole game are for its campaign, and stay while another one has them', async () => {
    const game = {
      format: 'loreforge.game',
      version: 1,
      name: 'Night',
      made: '2030-01-01T00:00:00.000Z',
      packs: [pack('relics')],
      docs: [{ title: 'Rules', text: 'Be nice.' }],
    };
    const add = async (who: Who, at: string) => {
      const got = await raw(`game/look?in=${at}`, JSON.stringify(game), who.cookie);
      const plan = JSON.parse(got.bytes.toString());
      return call('POST', `game/replace?in=${at}`, { ticket: plan.ticket }, who.cookie);
    };
    expect((await add(dee, one)).status).toBe(200);
    expect(await feats(dee, one)).toContain('relics');
    expect(await feats(bob, two)).not.toContain('relics');
    expect((await add(bob, two)).status).toBe(200);
    const games = (await call('GET', `game/games?in=${two}`, undefined, bob.cookie)).body;
    await call('POST', `game/remove?in=${two}`, { id: games.find((g: any) => g.name === 'Night').id }, bob.cookie);
    expect(app.shelf.packs.has('relics')).toBe(true);
    expect((await call('GET', `handbook?in=${two}`, undefined, bob.cookie)).body.docs).toEqual([]);
    expect((await call('GET', `handbook?in=${one}`, undefined, dee.cookie)).body.docs).toHaveLength(1);
  });
  it('copies encounters and documents from another campaign, for someone who runs both', async () => {
    expect((await call('GET', `game/from/${one}?in=${two}`, undefined, bob.cookie)).status).toBe(403);
    await call('PUT', `campaigns/${two}/members/${dee.id}`, { role: 'dm' }, bob.cookie);
    const rows = (await call('GET', `game/from/${one}?in=${two}`, undefined, dee.cookie)).body as any[];
    expect(rows.map((r) => r.part)).not.toContain('packs');
    const picks = rows.filter((r) => r.name === 'Goblins').map((r) => `${r.part}/${r.id}`);
    const file = (await call('POST', `game/from/${one}?in=${two}`, { picks }, dee.cookie)).body;
    expect(file).toMatchObject({ format: 'loreforge.game', name: 'From My campaign' });
    expect((await raw(`game/add?in=${two}`, JSON.stringify({ file, to: {} }), dee.cookie)).status).toBe(200);
    const names = (at: string) => [...app.hub.campaigns.get(at)!.store.encounters.values()].map((e) => e.name).sort();
    expect(names(two)).toEqual(['Goblins', 'Kraken']);
    expect(names(one)).toEqual(['Goblins']);
  });
});

describe('characters across campaigns', () => {
  const act = (who: Who, b: object) => call('POST', 'roster/do', b, who.cookie);
  const get = (id: string) => app.shelf.characters.get(id)!;
  it('lists them all with what a list needs, and nobody else’s', async () => {
    const l = await roster(ann);
    expect(l).toMatchObject([
      { name: 'Sol', campaign: one, level: 4, classes: 'Fighter 4', species: 'Human', done: true, tags: [] },
    ]);
    expect(l[0].max).toBeGreaterThan(20);
    // both campaigns are Dee's to run
    expect((await roster(dee)).map((c) => c.name).sort()).toEqual(['Lost', 'Sol']);
  });
  it('moves, tags, archives, copies and deletes several at once', async () => {
    const more = await Promise.all(['A', 'B', 'C'].map((n) => fighter(ann, n)));
    expect((await act(bob, { ids: more, do: 'delete' })).status).toBe(404);
    await act(ann, { ids: more, do: 'move', to: one });
    expect(more.map((x) => get(x).campaign)).toEqual([one, one, one]);
    await act(ann, { ids: more, do: 'tag', tag: 'spare' });
    await act(ann, { ids: more, do: 'tag', tag: 'Spare' });
    expect(get(more[0]).tags).toEqual(['spare']);
    expect((await act(ann, { ids: more, do: 'tag', tag: ' ' })).status).toBe(400);
    await act(ann, { ids: more, do: 'untag', tag: 'spare' });
    expect(get(more[0]).tags).toBeUndefined();
    const at = get(more[0]).updated;
    await act(ann, { ids: more, do: 'archive' });
    expect(get(more[0])).toMatchObject({ archived: true, updated: at });
    // put away: not at the table
    const party = (await call('GET', `party?in=${one}`, undefined, dee.cookie)).body.people.map((p: any) => p.name);
    expect(party).toEqual(['Sol']);
    await act(ann, { ids: [more[0]], do: 'unarchive' });
    expect(get(more[0]).archived).toBeUndefined();
    await act(ann, { ids: [more[0]], do: 'copy' });
    const copy = (await roster(ann)).find((c) => c.name === 'A (copy)')!;
    expect(copy.campaign).toBe(one);
    const files = (await call('POST', 'roster/files', { ids: more }, ann.cookie)).body;
    expect(files.map((c: any) => [c.name, c.campaign])).toEqual([
      ['A', undefined],
      ['B', undefined],
      ['C', undefined],
    ]);
    await act(ann, { ids: [...more, copy.id], do: 'delete' });
    expect((await roster(ann)).map((c) => c.name)).toEqual(['Sol']);
  });
  it('brings a deleted one back to where it was', async () => {
    const bin = (await call('GET', 'roster/bin', undefined, ann.cookie)).body as any[];
    expect(bin.map((b) => b.name).sort()).toEqual(['A', 'A (copy)', 'B', 'C']);
    expect((await call('GET', 'roster/bin', undefined, bob.cookie)).body).toEqual([]);
    const { file } = bin.find((b) => b.name === 'B');
    expect((await call('POST', 'roster/restore', { file }, bob.cookie)).status).toBe(404);
    expect((await call('POST', 'roster/restore', { file: '../profiles.json' }, ann.cookie)).status).toBe(404);
    const c = (await call('POST', 'roster/restore', { file }, ann.cookie)).body;
    expect(c).toMatchObject({ name: 'B', campaign: one });
    expect((await call('POST', 'roster/restore', { file }, ann.cookie)).status).toBe(404);
    await act(ann, { ids: [c.id], do: 'delete' });
  });
  it('a character’s file can’t say where it belongs', async () => {
    const c = get(sol);
    const got = await call('PUT', `characters/${sol}?in=${one}`, { ...c, campaign: two }, ann.cookie);
    expect(got.body.campaign).toBe(one);
    // and only goes where its player is
    await call('PUT', `campaigns/${two}/members/${ann.id}`, { role: null }, bob.cookie);
    expect((await act(ann, { ids: [sol], do: 'move', to: two })).status).toBe(403);
    expect((await act(dee, { ids: [sol], do: 'move', to: two })).status).toBe(400);
    expect(get(sol).campaign).toBe(one);
  });
  it('a link to one in another campaign says which', async () => {
    const r = await call('GET', `characters/${sol}?in=none`, undefined, ann.cookie);
    expect(r).toMatchObject({ status: 404, body: { campaign: one } });
    expect((await call('GET', `characters/${sol}?in=none`, undefined, bob.cookie)).body.campaign).toBeUndefined();
  });
});

describe('coming and going', () => {
  it('there is always a DM, and always a host', async () => {
    expect((await call('PUT', `campaigns/${one}/members/${dee.id}`, { role: 'player' }, dee.cookie)).status).toBe(400);
    expect((await call('POST', `campaigns/${one}/leave`, {}, dee.cookie)).status).toBe(400);
    expect((await call('PATCH', `profiles/${dee.id}`, { host: false }, dee.cookie)).status).toBe(400);
    expect((await call('DELETE', `profiles/${dee.id}`, undefined, bob.cookie)).status).toBe(403);
  });
  it('a DM sets new PINs only for those who are in nobody else’s campaign', async () => {
    // Ann is only in Dee's first campaign, which isn't Bob's
    expect((await call('PATCH', `profiles/${ann.id}`, { pin: '1111' }, bob.cookie)).status).toBe(403);
    const l = (await call('GET', 'people', undefined, bob.cookie)).body as any[];
    expect(l.find((p) => p.name === 'Ann')).toMatchObject({ reset: false, campaigns: ['My campaign'], characters: 1 });
    expect((await call('GET', 'people', undefined, ann.cookie)).status).toBe(403);
  });
  it('whoever leaves takes their characters along', async () => {
    await call('POST', `campaigns/${one}/leave`, {}, ann.cookie);
    expect(app.shelf.characters.get(sol)!.campaign).toBeUndefined();
    expect((await call('GET', `characters?in=${one}`, undefined, dee.cookie)).body).toEqual([]);
    const s = await state(ann);
    expect(s).toMatchObject({ campaign: null, me: { role: 'player' } });
    // the sheet still opens, saves and hears of changes
    const c = (await call('GET', `characters/${sol}?in=none`, undefined, ann.cookie)).body;
    expect((await call('PUT', `characters/${sol}?in=none`, { ...c, name: 'Sol II' }, ann.cookie)).status).toBe(200);
    expect((await call('POST', 'fights?in=none', { edition: '2014' }, ann.cookie)).status).toBe(403);
    await call('POST', `campaigns/${one}/join`, {}, ann.cookie);
    await call('POST', 'roster/do', { ids: [sol], do: 'move', to: one }, ann.cookie);
  });
  it('archives and deletes a campaign without losing characters', async () => {
    expect((await call('DELETE', `campaigns/${one}`, undefined, bob.cookie)).status).toBe(403);
    await call('PATCH', `campaigns/${one}`, { archived: true }, dee.cookie);
    // it isn't offered to anyone new, but those in it still find it
    const { cookie } = await join('Fay');
    expect((await call('GET', 'state', undefined, cookie)).body.campaigns.map((c: any) => c.name)).toEqual([]);
    expect((await state(ann)).campaigns).toMatchObject([{ archived: true }]);
    expect((await call('DELETE', `campaigns/${one}`, undefined, dee.cookie)).status).toBe(200);
    expect(app.shelf.characters.get(sol)!.campaign).toBeUndefined();
    expect(fs.existsSync(path.join(dir, 'campaigns', one))).toBe(false);
    expect(fs.readdirSync(path.join(dir, 'trash')).some((f) => f.startsWith(`campaign-${one}`))).toBe(true);
    expect((await call('GET', `state?in=${one}`, undefined, dee.cookie)).body.campaign).toBe(two);
  });
  it('is all there after a restart', async () => {
    const again = start({ data: dir });
    expect(again.said).toEqual([]);
    expect([...again.hub.campaigns.values()].map((a) => a.info!.name)).toEqual(['The Deep']);
    expect(again.hub.campaigns.get(two)!.store.encounters.size).toBe(2);
    expect(again.hub.loose.store.characters.has(sol)).toBe(true);
    await again.hub.close();
  });
});

describe('folders from before there were campaigns', () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-old-'));
  afterAll(() => fs.rmSync(at, { recursive: true, force: true }));
  const put = (f: string, v: unknown) => {
    fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true });
    fs.writeFileSync(path.join(at, f), typeof v === 'string' ? v : JSON.stringify(v));
  };
  const json = (f: string) => JSON.parse(fs.readFileSync(path.join(at, f), 'utf8'));
  const old = () => {
    const c = { ...app.shelf.characters.get(sol)!, ownerId: 'p2', campaign: undefined };
    const e = [...app.hub.campaigns.get(two)!.store.encounters.values()][0];
    put('profiles.json', [
      { id: 'p1', name: 'Pat', role: 'dm', color: '#111111' },
      { id: 'p2', name: 'Quinn', role: 'player', color: '#222222' },
      { id: 'p3', name: 'Rio', role: 'dm', color: '#333333' },
    ]);
    put(`characters/${c.id}.json`, c);
    put('characters/bad.json', 'not json');
    put(`encounters/${e.id}.json`, e);
    put('handouts/pic', '\x89PNG');
    put('table.json', { token: 'abc', join: 'ABC234' });
    put('trash/encounters-x-1.json', '{}');
    put('trash/characters-x-1.json', '{}');
    return { c, e };
  };
  it('become one campaign with everyone and everything in it', async () => {
    const { c, e } = old();
    const a = start({ data: at });
    const [game] = [...a.hub.campaigns.values()];
    expect(game.info).toMatchObject({ name: 'My campaign', members: { p1: 'dm', p2: 'player', p3: 'dm' } });
    expect([...game.store.characters.keys()]).toEqual([c.id]);
    expect([...game.store.encounters.keys()]).toEqual([e.id]);
    expect(game.table.code).toBe('ABC234');
    expect(a.auth.list()).toMatchObject([
      { id: 'p1', role: 'dm', host: true },
      { id: 'p2', role: 'player' },
      { id: 'p3', role: 'dm', runs: true },
    ]);
    // nothing of anyone's was touched, and the old files are still there
    expect(json(`characters/${c.id}.json`)).toEqual({ ...JSON.parse(JSON.stringify(c)), campaign: game.info!.id });
    expect(fs.readFileSync(path.join(at, 'characters/bad.json'), 'utf8')).toBe('not json');
    expect(json(`before-campaigns/characters/${c.id}.json`).campaign).toBeUndefined();
    expect(json('before-campaigns/profiles.json')[0].role).toBe('dm');
    expect(fs.existsSync(path.join(game.store.dir, 'trash/encounters-x-1.json'))).toBe(true);
    expect(fs.existsSync(path.join(at, 'trash/characters-x-1.json'))).toBe(true);
    await a.hub.close();
    const b = start({ data: at });
    expect([...b.hub.campaigns.values()].map((x) => x.info)).toEqual([game.info]);
    await b.hub.close();
  });
  it('carry on when the first start was cut short', async () => {
    fs.rmSync(at, { recursive: true });
    const { e, c } = old();
    // half way: the encounters had moved, the rest hadn't
    put('campaigns/.moving.json', { id: 'half' });
    fs.mkdirSync(path.join(at, 'campaigns/half'), { recursive: true });
    fs.renameSync(path.join(at, 'encounters'), path.join(at, 'campaigns/half/encounters'));
    const a = start({ data: at });
    const game = a.hub.campaigns.get('half')!;
    expect([[...game.store.encounters.keys()], [...game.store.characters.keys()]]).toEqual([[e.id], [c.id]]);
    expect(game.info!.members).toEqual({ p1: 'dm', p2: 'player', p3: 'dm' });
    expect(fs.existsSync(path.join(at, 'campaigns/.moving.json'))).toBe(false);
    await a.hub.close();
  });
  it('are left alone when a newer version made them', () => {
    put('version.json', { format: 99 });
    expect(() => start({ data: at })).toThrow(/newer version/);
  });
});
