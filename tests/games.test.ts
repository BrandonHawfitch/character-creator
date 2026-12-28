/** Replacing a whole game with a newer file of it: only what changed is touched, what is gone goes, and it can be undone. */
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Store } from '../server/store.ts';
import { newCharacter } from '../shared/types.ts';
import { type GameFile, keyOf, type Plan, readGame } from '../shared/game.ts';
import { testApp } from './app.ts';

const home = testApp('games-home');
const pi = testApp('games-pi');
const png = (s: string) => Buffer.concat([Buffer.from([0x89]), Buffer.from(`PNG ${s}`)]);
/** A map picture cut into squares, the way the app sends it. */
const cut = (say: string) => {
  const parts = Array.from({ length: 30 }, (_, i) => png(`${say} ${i}`));
  const head = Buffer.from(
    JSON.stringify({ cols: 6, rows: 5, px: 40, type: 'image/png', list: parts.map((p, i) => [i, p.length]) }),
  );
  const n = Buffer.alloc(4);
  n.writeUInt32LE(head.length);
  return Buffer.concat([n, head, ...parts]);
};
const feat = (id: string, text = 'x') => ({ id, name: id, text });
const pack = (id: string, feats: unknown[]) => ({
  format: 'loreforge.pack',
  version: 1,
  id,
  name: id,
  edition: '2014',
  feats,
});
type Who = { cookie: string; id: string };
let pam: Who;
let ann: Who;
let v1: GameFile;

const ask = async (m: string, u: string, b?: unknown, who = pam) => {
  const r = await pi.call(m, u, b, who.cookie);
  if (r.status !== 200) throw new Error(`${u}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};
const look = async (f: unknown): Promise<Plan> =>
  JSON.parse((await pi.raw('game/look', JSON.stringify(f), pam.cookie)).bytes.toString());
const is = (p: Plan) => Object.fromEntries(p.rows.map((r) => [keyOf(r), r.is]));
const keys = async () => ((await ask('GET', 'game')) as any[]).map(keyOf).sort();
/** A newer file of the same game. */
const next = (f: GameFile, change: (f: GameFile) => void): GameFile => {
  const n = structuredClone(f);
  n.made = new Date().toISOString();
  change(n);
  return n;
};

beforeAll(async () => {
  const dee = await home.join('Dee');
  const ok = async (m: string, u: string, b?: unknown) => {
    const r = await home.call(m, u, b, dee.cookie);
    if (r.status !== 200) throw new Error(`${u}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  await ok('POST', 'packs', pack('relics', [feat('ring')]));
  for (const name of ['Hill', 'Pit']) {
    const { id } = await ok('POST', 'fights', { name, edition: '2014' });
    await ok('POST', `fights/${id}/do`, { do: 'add-quick', name: 'Crow', hp: 5, ac: 12, init: 1, side: 'foe' });
    await ok('POST', `fights/${id}/do`, { do: 'map', map: { m: 'new', cols: 6, rows: 5 } });
  }
  await ok('POST', 'handbook', {
    do: 'add',
    docs: [
      { title: 'Rules', text: 'One.', file: 'rules.md' },
      { title: 'Old news', text: 'Gone soon.', file: 'old.md' },
    ],
  });
  await ok('POST', 'tourney', { do: 'set', name: 'Games' });
  await ok('POST', 'tourney', {
    do: 'trial',
    trial: {
      id: 't',
      name: 'One',
      games: [
        { id: 'g', name: 'Race' },
        { id: 'h', name: 'Duel' },
      ],
    },
  });
  await ok('POST', 'posts', { do: 'keep', post: { tool: 'message', text: 'Welcome' } });
  await ok('POST', 'stage', { do: 'save', scene: { title: 'Inn', text: 'Warm.' } });
  const rows = await ok('GET', 'game');
  const r = await home.raw(
    'game/make',
    JSON.stringify({ name: 'Game night', picks: rows.map(keyOf) }),
    dee.cookie,
    'application/json',
  );
  v1 = readGame(r.bytes.toString());
  pam = await pi.join('Pam');
  ann = await pi.join('Ann');
});

describe('a whole game', () => {
  it('goes in at once, and a file that brings nothing new changes nothing', async () => {
    const p = await look(v1);
    expect(new Set(Object.values(is(p)))).toEqual(new Set(['new']));
    expect(p.gone).toEqual([]);
    expect(p.had).toBeUndefined();
    const r = await ask('POST', 'game/replace', { ticket: p.ticket });
    expect(r).toMatchObject({ added: p.rows.length, removed: 0, notes: [] });
    const [g] = await ask('GET', 'game/games');
    expect(g).toMatchObject({ id: 'game-night', name: 'Game night', count: p.rows.length, undo: { first: true } });
    const again = await look(v1);
    expect(new Set(Object.values(is(again)))).toEqual(new Set(['same']));
    expect(again.rows.some((r) => r.touched)).toBe(false);
    // the same yes can't be given twice
    expect((await pi.call('POST', 'game/replace', { ticket: p.ticket }, pam.cookie)).status).toBe(410);
  });

  it('replaces what changed, removes what is gone and leaves the rest as it was made here', async () => {
    const fights = (await ask('GET', 'fights')) as any[];
    const [hill, pit] = ['Hill', 'Pit'].map((n) => fights.find((f) => f.name === n).id);
    // changed here: the hill, which the file leaves alone, and the pit, which it changes
    for (const id of [hill, pit])
      await ask('POST', `fights/${id}/do`, { do: 'map', map: { m: 'walls', set: { '1,1,v': 'wall' } } });
    const book = (await ask('GET', 'handbook')).docs;
    await ask('POST', 'handbook', { do: 'share', ids: book.map((d: any) => d.id), to: 'all' });
    // and in use: that is no obstacle, and it is said beforehand
    await ask('POST', 'table/show', { id: pit, open: true });
    await ask('POST', `fights/${pit}/do`, { do: 'start' });
    await ask('POST', 'tourney', { do: 'set', on: true });
    const before = await keys();

    const v2 = next(v1, (f) => {
      f.encounters!.find((e) => e.name === 'Pit')!.name = 'Deep pit';
      f.docs = [
        { title: 'Rules', text: 'Two.', file: 'rules.md' },
        { title: 'Extra', text: 'More.', file: 'extra.md' },
      ];
      f.packs![0].feats = [feat('crown') as any];
      f.kept = [];
      f.scenes = [];
    });
    const p = await look(v2);
    expect(p.had).toBeTruthy();
    expect(is(p)).toMatchObject({
      [`encounters/${hill}`]: 'same',
      [`encounters/${pit}`]: 'changed',
      'docs/rules.md': 'changed',
      'docs/extra.md': 'new',
      'packs/relics': 'changed',
      'tourney/program': 'same',
    });
    expect(p.rows.find((r) => r.id === pit)).toMatchObject({ touched: true, busy: 'The fight is running.' });
    expect(p.rows.find((r) => r.part === 'packs')!.touched).toBeUndefined();
    expect(p.gone.map((r) => r.part).sort()).toEqual(['docs', 'kept', 'scenes']);

    expect(await ask('POST', 'game/replace', { ticket: p.ticket })).toMatchObject({ added: 4, removed: 3, notes: [] });
    const e = (await ask('GET', `fights/${pit}`)).e;
    expect(e).toMatchObject({ name: 'Deep pit', running: false });
    expect((await ask('GET', `fights/${pit}/map`)).map.walls).toEqual({});
    expect((await ask('GET', `fights/${hill}/map`)).map.walls).toEqual({ '1,1,v': 'wall' });
    expect((await ask('GET', 'handbook')).docs.map((d: any) => [d.title, d.text, d.to])).toEqual([
      ['Rules', 'Two.', 'all'],
      ['Extra', 'More.', []],
    ]);
    expect((await ask('GET', 'packs/relics')).feats).toEqual([feat('crown')]);
    // what the file didn't change goes on
    expect((await ask('GET', 'tourney')).all.on).toBe(true);

    // and all of it can be taken back
    const [g] = await ask('GET', 'game/games');
    expect(g.undo.at).toBeTruthy();
    expect(g.undo.first).toBeUndefined();
    await ask('POST', 'game/undo', { id: g.id });
    expect(await keys()).toEqual(before);
    expect((await ask('GET', `fights/${pit}`)).e.name).toBe('Pit');
    expect((await ask('GET', `fights/${pit}/map`)).map.walls).toEqual({ '1,1,v': 'wall' });
    const back = (await ask('GET', 'handbook')).docs;
    expect(new Set(back.map((d: any) => `${d.title} ${d.text} ${d.to}`))).toEqual(
      new Set(['Rules One. all', 'Old news Gone soon. all']),
    );
    expect((await ask('GET', 'packs/relics')).feats).toEqual([feat('ring')]);
    // the version from before counts again
    expect(new Set(Object.values(is(await look(v1))))).toEqual(new Set(['same']));
  });

  it('keeps what the DM ticks, and can put everything back as it is in the file', async () => {
    const v3 = next(v1, (f) => {
      f.docs![0].text = 'Three.';
      f.packs![0].feats = [feat('sword') as any];
    });
    const p = await look(v3);
    await ask('POST', 'game/replace', { ticket: p.ticket, keep: ['docs/rules.md'] });
    expect((await ask('GET', 'handbook')).docs.find((d: any) => d.title === 'Rules').text).toBe('One.');
    expect((await ask('GET', 'packs/relics')).feats).toEqual([feat('sword')]);
    // it still counts as changed the next time
    const again = await look(v3);
    expect(is(again)['docs/rules.md']).toBe('changed');
    const hill = again.rows.find((r) => r.name === 'Hill')!;
    expect(hill).toMatchObject({ is: 'same', touched: true });
    await ask('POST', 'game/replace', { ticket: again.ticket, all: true });
    expect((await ask('GET', `fights/${hill.to}/map`)).map.walls).toEqual({});
    expect((await ask('GET', 'handbook')).docs.find((d: any) => d.title === 'Rules').text).toBe('Three.');
  });

  it('takes the place of a copy that was added before the app kept track', async () => {
    // the same things under other ids, as if imported by hand
    const other = next(v1, (f) => {
      f.name = 'By another name';
      f.encounters!.forEach((e, i) => (e.id = `handmade${i}`));
      f.retired = [{ part: 'characters', id: 'oldsheet1', name: 'Ogre' }];
    });
    const mk = async (who: Who, name: string, more: object) => {
      const c = { ...newCharacter('2014', who.id, 'x'), name, ...more };
      return (await ask('POST', 'characters', c, who)).id as string;
    };
    const sheet = await mk(pam, 'Ogre', { overrides: { ac: 11 } });
    const hero = await mk(ann, 'Ogre', {
      build: { ...newCharacter('2014', ann.id, 'x').build, done: true, levels: [{ class: 'fighter', hp: 'max' }] },
    });
    const count = (await keys()).length;
    const p = await look(other);
    const { 'settings/table': _, ...others } = is(p);
    expect(new Set(Object.values(others))).toEqual(new Set(['changed']));
    expect(p.gone).toMatchObject([{ part: 'characters', id: sheet }]);
    await ask('POST', 'game/replace', { ticket: p.ticket });
    expect(await keys()).toHaveLength(count - 1);
    expect((await ask('GET', 'characters')).map((c: any) => c.id)).toEqual([hero]);
    await ask('POST', 'game/undo', { id: 'by-another-name' });
    expect((await ask('GET', 'characters')).map((c: any) => c.id).sort()).toEqual([hero, sheet].sort());
    expect((await ask('GET', 'game/games')).map((g: any) => g.id)).toEqual(['game-night']);
  });

  it('changes nothing when the file is broken, and says so when a tournament starts over', async () => {
    const bad = next(v1, (f) => {
      f.docs![0].text = 'Four.';
      (f.packs![0] as any).edition = '2014';
      (f.packs![0] as any).feats = [{ id: 'x' }];
    });
    const was = await keys();
    const r = await pi.call('POST', 'game/replace', { ticket: (await look(bad)).ticket }, pam.cookie);
    expect(r.status).toBe(400);
    expect(await keys()).toEqual(was);
    expect((await ask('GET', 'handbook')).docs.some((d: any) => d.text === 'Four.')).toBe(false);

    const hero = (await ask('GET', 'characters', undefined, ann))[0].id;
    await ask('POST', 'tourney', { do: 'folk', ids: [hero] });
    await ask('POST', 'tourney', { do: 'vote-open', trial: 't' });
    const more = next(v1, (f) => f.tourney!.trials.push({ id: 'u', name: 'Two', games: [] }));
    const p = await look(more);
    expect(p.results).toBe(true);
    await ask('POST', 'game/replace', { ticket: p.ticket });
    let all = (await ask('GET', 'tourney')).all;
    expect([all.on, all.trials.length, all.folk.length, !!all.trials[0].vote]).toEqual([false, 2, 1, false]);
    await ask('POST', 'game/undo', { id: 'game-night' });
    all = (await ask('GET', 'tourney')).all;
    expect([all.trials.length, all.folk.length, !!all.trials[0].vote]).toEqual([1, 1, true]);
  });

  it('tells a new picture of a map from the old one, in the file and here', async () => {
    const withPic = (say: string) =>
      next(v1, (f) => {
        const e = f.encounters!.find((x) => x.name === 'Hill')!;
        e.map!.image = { id: 'pic1', source: 'pic2', across: 6, dx: 0, dy: 0 };
        e.picture = { squares: cut(say).toString('base64'), source: png(say).toString('base64') };
      });
    const hillIs = (p: Plan) => p.rows.find((r) => r.name === 'Hill')!;
    const put = async (f: GameFile) => ask('POST', 'game/replace', { ticket: (await look(f)).ticket });
    await put(withPic('one'));
    expect(hillIs(await look(withPic('one')))).toMatchObject({ is: 'same' });
    expect(hillIs(await look(withPic('one'))).touched).toBeUndefined();
    expect(hillIs(await look(withPic('two')))).toMatchObject({ is: 'changed' });
    // the DM chose another one here
    const id = hillIs(await look(v1)).to!;
    const image = JSON.parse((await pi.raw('maps/squares', cut('three!'), pam.cookie)).bytes.toString()).id;
    const source = JSON.parse((await pi.raw('maps', png('whole'), pam.cookie)).bytes.toString()).id;
    await ask('POST', `fights/${id}/do`, {
      do: 'map',
      map: { m: 'set', put: { image: { id: image, source, across: 6, dx: 0, dy: 0 } } },
    });
    expect(hillIs(await look(withPic('one'))).touched).toBe(true);
    // and it comes back when the update that replaced it is undone
    await put(withPic('two'));
    await ask('POST', 'game/undo', { id: 'game-night' });
    const got = (await ask('GET', `fights/${id}/map`)).map.image.id;
    const pic = await fetch(pi.url(`maps/${got}/squares`), { headers: { cookie: pam.cookie } });
    expect(Buffer.from(await pic.arrayBuffer()).equals(cut('three!'))).toBe(true);
    await put(v1);
  });

  it('lets what was added last count, also after a restart', async () => {
    const one = (id: string, text: string) => ({ ...pack(id, [feat('shared-feat', text)]) });
    const saved = async (x: object) =>
      expect((await pi.raw('packs/whole', JSON.stringify(x), pam.cookie, 'application/json')).status).toBe(200);
    const now = (s: Store) => s.content('2014').content.feats['shared-feat'].text;
    // by name, the newer one would come first
    await saved(one('zz-old', 'Old.'));
    await new Promise((r) => setTimeout(r, 30));
    await saved(one('aa-new', 'New.'));
    const fresh = () => new Store(pi.dir, path.join(import.meta.dirname, '../content'));
    expect(now(fresh())).toBe('New.');
    await new Promise((r) => setTimeout(r, 30));
    await saved(one('zz-old', 'Old, but corrected.'));
    expect(now(fresh())).toBe('Old, but corrected.');
    const live = (await ask('GET', 'content/2014')) as { id: string }[];
    expect(live.findIndex((p) => p.id === 'zz-old')).toBeGreaterThan(live.findIndex((p) => p.id === 'aa-new'));
    for (const id of ['zz-old', 'aa-new']) await ask('DELETE', `packs/${id}`);
  });

  it('can be removed as a whole, and brought back', async () => {
    const was = await keys();
    const { removed } = await ask('POST', 'game/remove', { id: 'game-night' });
    expect(removed).toBeGreaterThan(5);
    // players' characters and the settings stay
    expect((await keys()).every((k) => /^(characters|settings)/.test(k))).toBe(true);
    const [g] = await ask('GET', 'game/games');
    expect(g).toMatchObject({ count: 0, undo: { removed: true } });
    await ask('POST', 'game/undo', { id: g.id });
    expect(await keys()).toEqual(was);
  });

  it('is only for DMs', async () => {
    for (const [m, u] of [
      ['GET', 'games'],
      ['POST', 'replace'],
      ['POST', 'undo'],
      ['POST', 'remove'],
    ] as const)
      expect((await pi.call(m, `game/${u}`, m === 'POST' ? {} : undefined, ann.cookie)).status).toBe(403);
    expect((await pi.raw('game/look', JSON.stringify(v1), ann.cookie)).status).toBe(403);
  });
});
