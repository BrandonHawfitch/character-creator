/** Game files: everything made on one copy of the app arrives on another, and nothing is lost by adding it twice. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { keyOf, only, readGame, rowsOf, type GameFile, type Row, type State } from '../shared/game.ts';
import { testApp } from './app.ts';

const home = testApp('home');
const pi = testApp('pi');
type App = typeof home;
const png = (s: string) => Buffer.concat([Buffer.from([0x89]), Buffer.from(`PNG ${s}`)]);
const cut = (cols: number, rows: number) => {
  const parts = Array.from({ length: cols * rows }, (_, i) => png(`square ${i}`));
  const head = Buffer.from(
    JSON.stringify({ cols, rows, px: 40, type: 'image/png', list: parts.map((p, i) => [i, p.length]) }),
  );
  const n = Buffer.alloc(4);
  n.writeUInt32LE(head.length);
  return Buffer.concat([n, head, ...parts]);
};
const feat = (id: string, text = 'x') => ({ id, name: id, text });
const pack = (id: string, feats: unknown[], more = {}) => ({
  format: 'loreforge.pack',
  version: 1,
  id,
  name: id,
  edition: '2014',
  feats,
  ...more,
});
const kit = {
  format: 'loreforge.kit',
  version: 1,
  name: 'Golem',
  base: { hp: 80, ac: 14, speed: 30 },
  best: 'Fine',
  plain: 'Plain',
  parts: [{ name: 'Frame', options: [{ name: 'Titan', text: 'Big.', best: 'Bigger.' }] }],
};

const make = async (a: App, cookie: string, picks: string[], name = 'Game night'): Promise<GameFile> => {
  const r = await a.raw('game/make', JSON.stringify({ name, picks }), cookie, 'application/json');
  if (r.status !== 200) throw new Error(r.bytes.toString());
  return readGame(r.bytes.toString());
};
const match = async (a: App, cookie: string, f: GameFile): Promise<Record<string, State>> =>
  (await a.call('POST', 'game/match', { rows: rowsOf(f) }, cookie)).body;
const add = async (a: App, cookie: string, file: unknown, to: Record<string, string> = {}) => {
  const r = await a.raw('game/add', JSON.stringify({ file, to }), cookie);
  return { status: r.status, body: JSON.parse(r.bytes.toString()) };
};
const targets = (s: Record<string, State>) =>
  Object.fromEntries(Object.entries(s).flatMap(([k, x]) => (x.to ? [[k, x.to]] : [])));

let dee: { cookie: string; id: string };
let ann: { cookie: string; id: string };
let pam: { cookie: string; id: string };
let file: GameFile;
let aria = '';
let hill = '';

beforeAll(async () => {
  dee = await home.join('Dee');
  ann = await home.join('Ann');
  const ok = async (m: string, u: string, b?: unknown) => {
    const r = await home.call(m, u, b, dee.cookie);
    if (r.status !== 200) throw new Error(`${u}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const up = async (u: string, b: Buffer) => JSON.parse((await home.raw(u, b, dee.cookie)).bytes.toString()).id;
  aria = await home.fighter(ann, 'Aria');
  await ok('POST', 'packs', pack('relics', [feat('ring')]));
  await ok('POST', 'packs', pack('homebrew-2014', [feat('mine', 'from home')]));
  hill = (await ok('POST', 'fights', { name: 'The Hill', edition: '2014' })).id;
  const act = (op: unknown) => ok('POST', `fights/${hill}/do`, op);
  await act({ do: 'add-characters', ids: [aria] });
  await act({ do: 'add-quick', name: 'Crow', hp: 5, ac: 12, init: 1, side: 'foe' });
  await act({ do: 'map', map: { m: 'new', cols: 6, rows: 5 } });
  const image = { id: await up('maps/squares', cut(6, 5)), source: await up('maps', png('whole')), across: 6 };
  await act({ do: 'map', map: { m: 'set', put: { image: { ...image, dx: 0, dy: 0 } } } });
  await act({ do: 'map', map: { m: 'walls', set: { '2,1,v': 'secret' } } });
  await act({ do: 'map', map: { m: 'keep' } });
  await act({ do: 'start' });
  await ok('POST', 'kits', kit);
  await home.raw('handbook/picture/hill.png', png('hill'), dee.cookie);
  await home.raw('handbook/picture/unused.png', png('unused'), dee.cookie);
  await ok('POST', 'handbook', {
    do: 'add',
    docs: [
      { title: 'Rules', text: '# Rules\n\n![The hill](hill.png)', file: 'rules.md' },
      { title: 'Secrets', text: 'The finale.', file: 'secrets.md' },
    ],
  });
  const doc = (await ok('GET', 'handbook')).docs[0].id;
  await ok('POST', 'handbook', { do: 'share', ids: [doc], to: 'all' });
  await ok('POST', 'tourney', { do: 'set', name: 'The Games', rules: { places: [5, 4, 3], betting: false } });
  await ok('POST', 'tourney', {
    do: 'trial',
    trial: { id: 't', name: 'One', games: [{ id: 'g', name: 'Race' }], secret: true },
  });
  await ok('POST', 'tourney', { do: 'folk', ids: [aria] });
  await ok('POST', 'tourney', { do: 'give', ids: [aria], points: 3, chips: 0, why: 'x' });
  await ok('POST', 'stage', { do: 'save', scene: { title: 'Welcome', image: await up('stage/picture', png('inn')) } });
  await ok('POST', 'posts', {
    do: 'keep',
    post: { tool: 'vote', text: 'Left?', options: ['Yes', 'No'], to: [ann.id] },
  });
  await ok('POST', 'posts', { do: 'keep', post: { tool: 'handout', image: await up('posts/picture', png('note')) } });
  await ok('POST', 'posts', { do: 'send', post: { tool: 'message', text: 'Private words', to: [ann.id] } });
  await ok('POST', 'posts', { do: 'tools', tool: 'note', on: false });
  await ok('PUT', 'table/settings', { limit: 120 });
  const rows: Row[] = await ok('GET', 'game');
  expect(rows.map(keyOf).sort()).toEqual(
    [
      ...['packs/relics', 'packs/homebrew-2014', `characters/${aria}`, `encounters/${hill}`, 'kits/Golem'],
      ...['docs/rules.md', 'docs/secrets.md', 'tourney/program', 'settings/table'],
      ...rows.filter((r) => r.part === 'scenes' || r.part === 'kept').map(keyOf),
    ].sort(),
  );
  expect(rows.filter((r) => r.part === 'kept')).toHaveLength(2);
  file = await make(home, dee.cookie, rows.map(keyOf));
  pam = await pi.join('Pam');
});

it('holds what was prepared, and nothing private', () => {
  const text = JSON.stringify(file);
  expect(file.name).toBe('Game night');
  expect(text).not.toMatch(/Private words|unused|"folk"|"pin"/i);
  expect(file.people).toEqual({ [ann.id]: 'Ann' });
  expect(Object.keys(file.pictures!)).toEqual(['hill.png']);
  expect(file.encounters![0].picture).toMatchObject({ source: png('whole').toString('base64') });
});

it('is only for DMs', async () => {
  for (const [m, u] of [
    ['GET', 'game'],
    ['POST', 'game/make'],
    ['POST', 'game/match'],
  ])
    expect((await home.call(m, u, m === 'POST' ? {} : undefined, ann.cookie)).status, u).toBe(403);
  expect((await add(home, ann.cookie, file)).status).toBe(403);
  // another site can only send plain forms
  expect((await home.raw('game/add', '{}', dee.cookie, 'text/plain')).status).toBe(415);
});

it('adds nothing at all when one thing in it is broken', async () => {
  const bad = structuredClone(file);
  bad.encounters![0].combatants[0].hp = 'lots' as never;
  const r = await add(pi, pam.cookie, bad);
  expect(r.status).toBe(400);
  expect(r.body.error).toMatch(/^The Hill can’t be added, so nothing was/);
  const cutOff = structuredClone(file);
  cutOff.encounters![0].picture!.squares = 'AAAA';
  expect((await add(pi, pam.cookie, cutOff)).status).toBe(400);
  expect((await add(pi, pam.cookie, { format: 'loreforge.pack' })).status).toBe(400);
  expect((await add(pi, pam.cookie, only(file, new Set()))).status).toBe(400);
  expect((await pi.call('GET', 'game', undefined, pam.cookie)).body).toEqual([
    expect.objectContaining({ part: 'tourney' }),
    expect.objectContaining({ part: 'settings' }),
  ]);
});

it('arrives complete on another copy of the app', async () => {
  const annie = await pi.join('ann'); // the same player, under another id
  expect(await match(pi, pam.cookie, file)).toEqual({});
  const r = await add(pi, pam.cookie, file);
  expect(r).toEqual({ status: 200, body: { added: rowsOf(file).length, notes: [] } });
  const get = async (u: string, who = pam.cookie) => (await pi.call('GET', u, undefined, who)).body;

  const [c] = await get('characters', annie.cookie);
  expect(c).toMatchObject({ id: aria, name: 'Aria', ownerId: annie.id });
  const { e } = await get(`fights/${hill}`);
  expect(e).toMatchObject({ name: 'The Hill', running: false, round: 0 });
  expect(new Set(e.combatants.map((x: any) => x.character ?? x.name))).toEqual(new Set([aria, 'Crow']));
  const { map } = await get(`fights/${hill}/map`);
  expect(map.walls).toEqual({ '2,1,v': 'secret' });
  expect(map.start).toBeTruthy();
  const pic = await fetch(pi.url(`maps/${map.image.id}/squares`), { headers: { cookie: pam.cookie } });
  expect(Buffer.from(await pic.arrayBuffer()).equals(cut(6, 5))).toBe(true);
  const whole = await fetch(pi.url(`maps/${map.image.source}/source`), { headers: { cookie: pam.cookie } });
  expect(await whole.text()).toBe(png('whole').toString());

  // documents stay the DM's own until they are shared here
  expect((await get('handbook', annie.cookie)).docs).toEqual([]);
  const book = await get('handbook');
  expect(book.docs.map((d: any) => [d.title, d.to])).toEqual([
    ['Rules', []],
    ['Secrets', []],
  ]);
  const hillPic = await fetch(pi.url(`handbook/picture/${book.pictures['hill.png']}`), {
    headers: { cookie: pam.cookie },
  });
  expect(await hillPic.text()).toBe(png('hill').toString());

  const { all } = await get('tourney');
  expect(all).toMatchObject({ name: 'The Games', on: false, folk: [], extra: [] });
  expect(all.rules).toMatchObject({ places: [5, 4, 3], betting: false });
  expect(all.trials).toEqual([{ id: 't', name: 'One', games: [{ id: 'g', name: 'Race' }], secret: true }]);
  const stage = await get('stage');
  expect(stage.all.scenes).toHaveLength(1);
  expect(
    (await fetch(pi.url(`stage/scene/${stage.all.scenes[0].image}`), { headers: { cookie: pam.cookie } })).status,
  ).toBe(200);
  const posts = await get('posts');
  expect(posts.tools.note).toBe(false);
  expect(posts.all.map((p: any) => [p.tool, p.draft, p.to])).toEqual([
    ['vote', true, []],
    ['handout', true, []],
  ]);
  const note = posts.all[1];
  expect((await fetch(pi.url(`posts/handout/${note.id}`), { headers: { cookie: pam.cookie } })).status).toBe(200);
  expect((await get('table/settings')).settings.limit).toBe(120);
  expect((await get('kits')).map((k: any) => k.kit.name)).toEqual(['Golem']);
  expect((await get('packs/relics')).feats).toEqual([feat('ring')]);
});

it('a second time, it replaces instead of doubling, and keeps what changed hands here', async () => {
  const states = await match(pi, pam.cookie, file);
  expect(Object.keys(states).sort()).toEqual(rowsOf(file).map(keyOf).sort());
  expect(states['packs/homebrew-2014']).toEqual({ to: 'homebrew-2014', adds: true });
  const book = (await pi.call('GET', 'handbook', undefined, pam.cookie)).body;
  await pi.call('POST', 'handbook', { do: 'share', ids: [book.docs[0].id], to: 'all' }, pam.cookie);
  await pi.call('POST', 'packs', pack('homebrew-2014', [feat('mine', 'old'), feat('theirs')]), pam.cookie);

  const before = (await pi.call('GET', 'game', undefined, pam.cookie)).body;
  const next = structuredClone(file);
  next.encounters![0].name = 'The High Hill';
  next.docs![0].text = '# Rules\n\nNewer.';
  const r = await add(pi, pam.cookie, next, targets(states));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const after = (await pi.call('GET', 'game', undefined, pam.cookie)).body;
  expect(after.map(keyOf).sort()).toEqual(before.map(keyOf).sort());
  expect(after.find((x: Row) => x.part === 'encounters').name).toBe('The High Hill');
  const now = (await pi.call('GET', 'handbook', undefined, pam.cookie)).body.docs[0];
  expect(now).toMatchObject({ to: 'all', text: '# Rules\n\nNewer.' });
  const mine = (await pi.call('GET', 'packs/homebrew-2014', undefined, pam.cookie)).body.feats;
  expect(mine.map((x: any) => [x.id, x.text])).toEqual([
    ['theirs', 'x'],
    ['mine', 'from home'],
  ]);
  // what was replaced can be brought back
  const trash = fs.readdirSync(path.join(pi.dir, 'trash')).map((f) => f.split('-')[0]);
  expect(new Set(trash)).toEqual(new Set(['packs', 'characters', 'encounters', 'tournament']));
});

it('finds the same thing by name when it was made or imported separately', async () => {
  const f = structuredClone(only(file, new Set([`characters/${aria}`, `encounters/${hill}`])));
  f.characters![0].id = 'otherAria';
  f.encounters![0].id = 'otherHill';
  f.encounters![0].name = 'The High Hill';
  f.encounters![0].combatants.find((c) => c.character)!.character = 'otherAria';
  const states = await match(pi, pam.cookie, f);
  expect(states).toEqual({ 'characters/otherAria': { to: aria }, 'encounters/otherHill': { to: hill } });
  // only the encounter: its character is found among those here
  const r = await add(pi, pam.cookie, only(f, new Set(['encounters/otherHill'])), targets(states));
  expect(r.body).toEqual({ added: 1, notes: [] });
  const { e } = (await pi.call('GET', `fights/${hill}`, undefined, pam.cookie)).body;
  expect(e.combatants.some((c: any) => c.character === aria)).toBe(true);
  // the same names for the other rules are something else
  f.encounters![0].edition = '2024';
  expect(await match(pi, pam.cookie, f)).not.toHaveProperty('encounters/otherHill');
});

it('says so when a player or character is missing', async () => {
  const f = structuredClone(only(file, new Set([`characters/${aria}`])));
  f.people = { [ann.id]: 'Zoe' };
  f.characters![0].id = 'zoesHero';
  const r = await add(pi, pam.cookie, f);
  expect(r.body.notes).toEqual([expect.stringMatching(/^No profile here is called Zoe/)]);
  const e = structuredClone(only(file, new Set([`encounters/${hill}`])));
  e.encounters![0].combatants.find((c) => c.character)!.character = 'nobodyHere';
  const q = await add(pi, pam.cookie, e);
  expect(q.body.notes).toEqual([expect.stringMatching(/^One character isn’t here/)]);
});

it('leaves alone what is in use', async () => {
  await pi.call('POST', 'table/show', { id: hill, open: true }, pam.cookie);
  await pi.call('POST', 'tourney', { do: 'set', on: true }, pam.cookie);
  const states = await match(pi, pam.cookie, file);
  expect(states[`encounters/${hill}`].busy).toMatch(/^In use/);
  expect(states['tourney/program'].busy).toMatch(/open for players/);
  const f = only(file, new Set([`encounters/${hill}`]));
  expect((await add(pi, pam.cookie, f, { [`encounters/${hill}`]: hill })).status).toBe(409);
  // not even by saying it is new
  expect((await add(pi, pam.cookie, f)).status).toBe(409);
  const own = structuredClone(only(file, new Set(['packs/relics'])));
  own.packs![0].id = 'srd-2014';
  expect((await match(pi, pam.cookie, own))['packs/srd-2014'].busy).toMatch(/^Built in/);
  expect((await add(pi, pam.cookie, own)).status).toBe(409);
});

it('tells other files apart', () => {
  const say = (x: unknown) => () => readGame(typeof x === 'string' ? x : JSON.stringify(x), 'a.json');
  expect(say('{')).toThrow('a.json isn’t JSON.');
  expect(say({ format: 'loreforge.encounter' })).toThrow(/single encounter/);
  expect(say(null)).toThrow(/isn’t a game file/);
  expect(say({ format: 'loreforge.game', version: 2 })).toThrow(/newer version/);
  expect(say({ format: 'loreforge.game', version: 1, packs: [null] })).toThrow(/damaged/);
});
