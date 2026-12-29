/** Starts the server: sign-in, the files of the interface, and handing each request to its route. */
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { receive } from '../shared/gear.ts';
import { Invalid } from '../shared/schema.ts';
import type { Profile } from '../shared/types.ts';
import { AiLink } from './ai.ts';
import { Auth } from './auth.ts';
import { Books, type Fetcher } from './books.ts';
import { Connected } from './connected.ts';

import { HttpError, send, sendJson } from './http.ts';
import { Pictures } from './pictures.ts';
import { Store } from './store.ts';
import { Posts } from './posts.ts';
import { GameFiles } from './game.ts';
import { Games } from './games.ts';
import { Handbook } from './handbook.ts';
import { Kits } from './kits.ts';
import { Stage } from './stage.ts';
import { Table } from './table.ts';
import { Tourney } from './tourney.ts';
import { helper } from './routes/helper.ts';
import { shown } from './routes/shown.ts';
import { game } from './routes/game.ts';
import { characters } from './routes/characters.ts';
import { library } from './routes/library.ts';
import { importing } from './routes/importing.ts';
import { type App, Call, lost, type Route } from './routes/call.ts';

const root = path.resolve(import.meta.dirname, '..');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const ROUTES: Route[] = [game, characters, library, importing];

export function createApp(opts: {
  data: string;
  content?: string;
  dist?: string;
  hosts?: string[];
  /** for tests: stands in for the internet */ fetcher?: Fetcher;
}) {
  const store = new Store(opts.data, opts.content ?? path.join(root, 'content'));
  const auth = new Auth(opts.data);
  const ai = new AiLink();
  const pictures = new Pictures(opts.data);
  // a deleted encounter can still be brought back from the trash, so its picture stays as long as it does
  const trashed = fs
    .readdirSync(path.join(opts.data, 'trash'))
    .filter((f) => f.startsWith('encounters-'))
    .map((f) => fs.readFileSync(path.join(opts.data, 'trash', f), 'utf8'));
  if (!store.problems.some((p) => p.startsWith('encounters/')))
    pictures.tidy(
      (id) =>
        [...store.encounters.values()].some((e) => e.map?.image?.id === id || e.map?.image?.source === id) ||
        trashed.some((t) => t.includes(`"${id}"`)),
    );
  const table = new Table(store, opts.data, pictures);
  auth.changed = () => table.tell('people');
  const stage = new Stage(store, opts.data, {
    party: () => table.partyView(),
    tell: (what, data) => table.tell(what, data),
  });
  table.partyChanged = () => stage.partyChanged();
  const posts = new Posts(store, opts.data, {
    profiles: () => auth.list(),
    people: () => table.playing(),
    person: (x) => table.person(x),
    online: (x) => table.online(x),
    item: (e, x) => store.content(e).content.items[x],
    give: (c, item, entry) =>
      store.changeCharacter(c, (x) => receive(x, store.content(x.edition).content, item, entry)),
    takeBack: (c, entry) =>
      store.changeCharacter(c, (x) =>
        x.inventory.some((e) => e.id === entry) ? { ...x, inventory: x.inventory.filter((e) => e.id !== entry) } : x,
      ),
    tell: (who) => table.tell('posts', {}, (l) => who(l.me)),
  });
  const tourney = new Tourney(store, opts.data, {
    people: () => table.playing(),
    profiles: () => auth.list(),
    tell: () => table.tell('tourney'),
  });
  const books = new Books(store, opts.fetcher);
  const kits = new Kits(store, opts.data);
  const handbook = new Handbook(store, opts.data, (who) => table.tell('handbook', {}, (l) => who(l.me)));
  const connected = new Connected(store, table);
  const kept = { connected, store, auth, ai, pictures, table, stage, posts, tourney, books, kits, handbook };
  const game = new GameFiles(kept);
  const app: App = { ...kept, game, games: new Games(kept, game, opts.data) };
  books.change = (fn) => app.games.change(fn);
  const dist = opts.dist ?? path.join(root, 'dist');
  table.names = (x) => auth.list().find((p) => p.id === x)?.name ?? '';
  table.build = () => {
    try {
      return /assets\/(index-[\w-]+)\.js/.exec(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'))?.[1] ?? '';
    } catch {
      return '';
    }
  };

  /** Only names a home server goes by, so another site can't point its own name at us and use the browser as a go-between. */
  const hostOk = (h = '') => {
    const name = h
      .replace(/:\d+$/, '')
      .replace(/^\[|\]$/g, '')
      .toLowerCase();
    return (
      !!net.isIP(name) ||
      !name.includes('.') ||
      /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(name) ||
      (opts.hosts ?? []).includes(name)
    );
  };
  async function api(req: IncomingMessage, res: ServerResponse, parts: string[], as?: string | null): Promise<void> {
    const c = new Call(req, res, parts);
    const { m, ok, json } = c;
    const [a, id, sub, subId] = parts;
    if (a === 'helper') return helper(c, app);
    // on a big screen: whoever has its link, no profile needed
    if (a === 'screen') {
      table.checkToken(id);
      return shown(c, app, sub, subId);
    }

    // ---- profiles
    const self = auth.me(req);
    let me = self;
    // a DM looking at a player's device: answered as for that player, and nothing can be changed
    if (as) {
      if (self?.role !== 'dm') throw new HttpError(403, 'Only a DM can look at someone else’s view.');
      if (m !== 'GET' && !(a === 'table' && id === 'squares') && !(a === 'shown' && id === 'squares'))
        throw new HttpError(403, 'You are only looking. Nothing was changed.');
      me = auth.list().find((p) => p.id === as) ?? null;
      if (!me || me.role === 'dm') throw new HttpError(404, 'That player is no longer here.');
    }
    if (a === 'state' && m === 'GET')
      return ok({ profiles: auth.list(), me, problems: me?.role === 'dm' ? store.problems : [] });
    if (a === 'login' && m === 'POST') {
      const b = await json();
      return ok({ ok: true }, { 'Set-Cookie': await auth.login(b.id, b.pin) });
    }
    if (a === 'logout' && m === 'POST') return ok({ ok: true }, { 'Set-Cookie': await auth.logout(req) });
    if (a === 'profiles' && !id && m === 'POST') {
      const p = await auth.create(await json(), me);
      return ok(p, me ? undefined : { 'Set-Cookie': await auth.session(p.id) });
    }
    if (!me) throw new HttpError(401, 'Choose a profile first.');
    if (a === 'profiles' && id) {
      if (m === 'PATCH') {
        await auth.update(id, await json(), me);
        return ok();
      }
      if (m === 'DELETE') {
        if ([...store.characters.values()].some((c) => c.ownerId === id))
          throw new HttpError(400, 'That profile still has characters. Delete or move them first.');
        await auth.remove(id, me);
        return ok();
      }
    }

    const call = Object.assign(c, { me, ghost: !!as });
    for (const route of ROUTES) if ((await route(call, app)) !== false) return;
    throw lost();
  }

  function files(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
    if (pathname === '/helper/loreforge-ai.mjs')
      return send(req, res, 200, fs.readFileSync(path.join(root, 'helper', 'loreforge-ai.mjs')), {
        'Content-Type': TYPES['.mjs'],
        'Cache-Control': 'no-cache',
      });
    let file = path.join(dist, pathname);
    if (file !== dist && !file.startsWith(dist + path.sep)) throw new HttpError(404, 'Not found.');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) throw new HttpError(404, 'Not found.');
      file = path.join(dist, 'index.html'); // the app does its own routing
      if (!fs.existsSync(file))
        return send(req, res, 503, 'The app hasn’t been built yet. Run: npm run build', {
          'Content-Type': 'text/plain; charset=utf-8',
        });
    }
    const hashed = pathname.startsWith('/assets/');
    send(req, res, 200, fs.readFileSync(file), {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
    );
    try {
      if (!hostOk(req.headers.host))
        throw new HttpError(403, 'Unknown host name. Add it to LOREFORGE_HOSTS on the server.');
      const { pathname, searchParams } = new URL(req.url ?? '/', 'http://x');
      const clean = decodeURIComponent(pathname);
      if (clean.startsWith('/api/')) await api(req, res, clean.slice(5).split('/'), searchParams.get('as'));
      else files(req, res, clean);
    } catch (e) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status =
        e instanceof HttpError
          ? e.status
          : e instanceof Invalid
            ? 400
            : e instanceof SyntaxError || e instanceof URIError
              ? 400
              : 500;
      if (status === 500) console.error(e);
      sendJson(req, res, status, {
        error: status === 500 ? 'Something went wrong on the server.' : (e as Error).message,
        ...(e instanceof HttpError ? e.extra : {}),
      });
    }
  });
  return { server, store, auth, ai, posts };
}
export type { Profile };

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const port = Number(process.env.PORT ?? 8080);
  const app = createApp({
    data: process.env.LOREFORGE_DATA ?? path.join(root, 'data'),
    hosts: process.env.LOREFORGE_HOSTS?.toLowerCase()
      .split(',')
      .map((s) => s.trim()),
  });
  app.store.problems.forEach((p) => console.warn(`! ${p}`));
  const host = process.env.HOST ?? '0.0.0.0';
  app.server.listen(port, host, () => {
    console.log(`Loreforge is running:\n  http://localhost:${port}`);
    if (process.env.PUBLIC_URL)
      console.log(`  ${process.env.PUBLIC_URL}`); // set by the Prototype Hub; the container's own address is no use to anyone
    else if (host === '0.0.0.0')
      for (const list of Object.values(os.networkInterfaces()))
        for (const i of list ?? [])
          if (i.family === 'IPv4' && !i.internal) console.log(`  http://${i.address}:${port}`);
  });
  for (const s of ['SIGINT', 'SIGTERM'] as const)
    process.on(s, () => {
      app.server.closeAllConnections();
      app.server.close(() => {
        void app.store.flush().finally(() => process.exit(0));
      });
    });
}
