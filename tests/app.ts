/** A real server on a free port, with an empty data folder of its own that is deleted afterwards. */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import type { Replaced } from '../server/games.ts';
import { createApp } from '../server/app.ts';
import { type Plan, readGame } from '../shared/game.ts';
import { newCharacter, type Character, type Edition } from '../shared/types.ts';

type Options = Omit<Parameters<typeof createApp>[0], 'data'>;

/** A server and, close at hand, its first campaign: the one most tests play in. */
export function start(options: Parameters<typeof createApp>[0]) {
  const all = createApp(options);
  const first = () => [...all.hub.campaigns.values()][0] ?? all.hub.loose;
  return {
    ...all,
    get first() {
      return first();
    },
    get store() {
      return first().store;
    },
    /** everything that is wrong with its files */
    get said() {
      return [...all.hub.problems, ...all.shelf.problems, ...all.hub.all().flatMap((a) => a.store.problems)];
    },
  };
}

export function testApp(name: string, options: Options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `loreforge-${name}-`));
  const app = start({ data: dir, ...options });
  let base = '';
  beforeAll(async () => {
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
  });
  afterAll(async () => {
    await app.hub.close();
    app.server.closeAllConnections();
    app.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const url = (u: string) => base + u;
  const call = async (method: string, u: string, body?: unknown, cookie = '', headers: Record<string, string> = {}) => {
    const r = await fetch(base + u, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: r.status,
      cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '',
      body: (await r.json().catch(() => null)) as any,
    };
  };
  /** Sends something that isn’t JSON, such as a picture, and gives back the bytes of the answer. */
  const raw = async (u: string, body: Uint8Array | string, cookie: string, type = 'application/octet-stream') => {
    const r = await fetch(base + u, {
      method: 'POST',
      headers: { 'Content-Type': type, cookie },
      body: body as BodyInit,
    });
    return { status: r.status, bytes: Buffer.from(await r.arrayBuffer()) };
  };
  /** Adds a content pack or a game file as the DM does: what it would do, and what came of it. */
  const bring = async (
    file: unknown,
    cookie: string,
    say: { keep?: string[]; edits?: string[]; all?: boolean } = {},
  ) => {
    const body = JSON.stringify(readGame(JSON.stringify(file)));
    const got = await raw('game/look', body, cookie);
    const plan = JSON.parse(got.bytes.toString()) as Plan;
    if (got.status !== 200) return { status: got.status, plan, done: plan as unknown as Replaced };
    const r = await call('POST', 'game/replace', { ticket: plan.ticket, ...say }, cookie);
    return { status: r.status, plan, done: r.body as Replaced };
  };
  /** A new profile. The first one in an app is the DM. */
  const join = async (who: string) => {
    const r = await call('POST', 'profiles', { name: who });
    return { cookie: r.cookie, id: r.body.id as string };
  };
  /** A finished human fighter for a profile. Returns the character’s id. */
  const fighter = async (
    who: { cookie: string; id: string },
    as: string,
    { edition = '2014', build = {} }: { edition?: Edition; build?: Partial<Character['build']> } = {},
  ) => {
    const c = newCharacter(edition, who.id, 'x');
    const r = await call(
      'POST',
      'characters',
      {
        ...c,
        name: as,
        build: {
          ...c.build,
          done: true,
          species: 'human',
          abilities: { method: 'manual', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } },
          levels: [{ class: 'fighter', hp: 'max' }],
          ...build,
        },
      },
      who.cookie,
    );
    if (r.status !== 200) throw new Error(`Couldn’t make ${as}: ${JSON.stringify(r.body)}`);
    return r.body.id as string;
  };
  return {
    app,
    dir,
    /** the folder of the first campaign */ own: () => app.store.dir,
    url,
    call,
    raw,
    bring,
    join,
    fighter,
  };
}
