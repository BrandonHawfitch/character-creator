/** The server: sign-in, the files of the interface, and handing each request to its route. */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import path from 'node:path';

import { Invalid } from '../shared/schema.ts';
import type { Profile } from '../shared/types.ts';
import { About } from './about.ts';
import { type Assets, assets as own } from './assets.ts';
import { Auth } from './auth.ts';
import type { Fetcher } from './books.ts';
import { HttpError, send, sendJson } from './http.ts';
import { Hub } from './hub.ts';
import { campaigns, roster } from './routes/campaigns.ts';
import { characters } from './routes/characters.ts';
import { Call, lost, type Route } from './routes/call.ts';
import { game } from './routes/game.ts';
import { helper } from './routes/helper.ts';
import { importing } from './routes/importing.ts';
import { library } from './routes/library.ts';
import { sheets } from './routes/sheets.ts';
import { shown } from './routes/shown.ts';
import { Shelf } from './shelf.ts';
import { upgrade } from './upgrade.ts';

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

const ROUTES: Route[] = [campaigns, roster, game, characters, sheets, library, importing];

export function createApp(opts: {
  data: string;
  assets?: Assets;
  hosts?: string[];
  /** tells copies with different data apart */ mark?: string;
  /** for tests: stands in for the internet */ fetcher?: Fetcher;
}) {
  upgrade(opts.data);
  const assets = opts.assets ?? own;
  const about = new About(assets);
  const auth = new Auth(opts.data);
  const shelf = new Shelf(opts.data, assets);
  const hub = new Hub(opts.data, shelf, auth, {
    fetcher: opts.fetcher,
    // read afresh, since it may be built again while this runs
    build: () => /assets\/(index-[\w-]+)\.js/.exec(assets('dist/index.html')?.toString('utf8') ?? '')?.[1] ?? '',
    assets,
  });
  /** What is wrong with the files, for those who can do something about it. */
  const problems = (me: Profile | null) =>
    me?.host || me?.role === 'dm'
      ? [
          ...hub.problems,
          ...shelf.problems,
          ...hub.all().flatMap((a) => (me.host || (a.info && a.info.members[me.id] === 'dm') ? a.store.problems : [])),
        ]
      : [];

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
  async function api(req: IncomingMessage, res: ServerResponse, parts: string[], q: URLSearchParams): Promise<void> {
    const c = new Call(req, res, parts);
    const { m, ok, json } = c;
    const [a, id, sub, subId] = parts;
    if (a === 'version' && m === 'GET')
      return ok({ app: 'loreforge', version: about.build.version, build: about.build.build, mark: opts.mark });
    if (a === 'helper') return helper(c, hub);
    // on a big screen: whoever has its link, no profile needed
    if (a === 'screen') return shown(c, hub.byToken(id), sub, subId);

    // ---- profiles
    const self = auth.me(req);
    if (a === 'login' && m === 'POST') {
      const b = await json();
      return ok({ ok: true }, { 'Set-Cookie': await auth.login(b.id, b.pin) });
    }
    if (a === 'logout' && m === 'POST') return ok({ ok: true }, { 'Set-Cookie': await auth.logout(req) });
    if (a === 'profiles' && !id && m === 'POST') {
      const b = await json();
      if (b.join && !hub.byCode(b.join))
        throw new HttpError(403, 'This invitation no longer works. Scan the DM’s current QR code.');
      // another DM for the campaign this is asked from
      const at = b.role === 'dm' && self ? hub.find(self, q.get('in')) : undefined;
      if (b.role === 'dm' && auth.list().length && !(at?.info?.members[self!.id] === 'dm'))
        throw new HttpError(403, 'Only a DM can add another DM.');
      const p = await auth.create(b);
      if (p.host) {
        // the first one of all: with a campaign to begin with, or those found in the folder
        const left = [...hub.campaigns.values()].filter((x) => !Object.keys(x.info!.members).length);
        for (const x of left) await hub.setMember(x, p.id, 'dm');
        if (!left.length) await hub.create({ name: String(b.campaign ?? '').trim() || 'My campaign' }, p.id);
      } else if (at) await hub.setMember(at, p.id, 'dm');
      else await hub.welcome(p, b.join);
      const made = auth.list().find((x) => x.id === p.id)!;
      return ok(made, self ? undefined : { 'Set-Cookie': await auth.session(p.id) });
    }

    // ---- which campaign this is about, and as whom
    const named = q.get('in');
    let app = self ? hub.find(self, named) : undefined;
    if (a === 'state' && self && !app) app = hub.find(self, null);
    if (self && !app)
      throw new HttpError(409, 'You’re no longer in that campaign. Refresh this page.', { campaign: 'gone' });
    const asIn = (p: Profile | null | undefined): Profile | null =>
      p && app ? { ...p, role: (app.info && app.info.members[p.id]) || 'player' } : null;
    let me = asIn(self);
    // a DM looking at a player's device: answered as for that player, and nothing can be changed
    const as = q.get('as');
    if (as === self?.id && me?.role === 'dm') {
      // a DM playing a character: a player like any other, for as long as this tab says so
      me = { ...me, role: 'player' };
    } else if (as) {
      if (me?.role !== 'dm') throw new HttpError(403, 'Only a DM can look at someone else’s view.');
      if (m !== 'GET' && !(a === 'table' && id === 'squares') && !(a === 'shown' && id === 'squares'))
        throw new HttpError(403, 'You are only looking. Nothing was changed.');
      me = app!.people().find((p) => p.id === as) ?? null;
      if (!me || me.role === 'dm') throw new HttpError(404, 'That player is no longer here.');
    }
    if (a === 'state' && m === 'GET')
      return ok({
        profiles: me ? app!.people() : auth.list(),
        me,
        campaigns: me && !as ? hub.cards(me) : [],
        campaign: app?.info?.id ?? null,
        mayRun: !!me && !as && hub.mayRun(me),
        problems: as ? [] : problems(me),
      });
    if (!me || !app) throw new HttpError(401, 'Choose a profile first.');
    if (a === 'about' && m === 'GET') {
      const looksAfter = !!me.host || me.role === 'dm';
      return ok({
        ...about.system(),
        profiles: auth.list().length,
        campaigns: hub.campaigns.size,
        characters: shelf.characters.size,
        packs: shelf.packs.size,
        errors: looksAfter ? about.errors() : [],
        problems: problems(me).length,
      });
    }
    if (a === 'profiles' && id) {
      const who = auth.list().find((p) => p.id === id);
      if (!who) throw new HttpError(404, 'No such profile.');
      if (m === 'PATCH') {
        const { role, ...b } = await json();
        if (role !== undefined) {
          // in this campaign
          if (me.role !== 'dm' || !app.info) throw new HttpError(403, 'Only a DM can change roles.');
          if (!app.info.members[id]) throw new HttpError(404, 'They aren’t in this campaign.');
          await hub.setMember(app, id, role === 'dm' ? 'dm' : 'player');
        }
        if (Object.keys(b).length) {
          if (id !== me.id && !hub.mayReset(me, who)) throw new HttpError(403, 'You can only change your own profile.');
          await auth.update(id, b, me);
        }
        return ok();
      }
      if (m === 'DELETE') {
        if (id !== me.id && !hub.mayReset(me, who)) throw new HttpError(403, 'Only a DM can remove a profile.');
        if ([...shelf.characters.values()].some((c) => c.ownerId === id))
          throw new HttpError(400, 'That profile still has characters. Delete or move them first.');
        if (id !== me.id) await hub.forget(id);
        await auth.remove(id, me);
        return ok();
      }
    }

    const call = Object.assign(c, { me, ghost: !!as && as !== self?.id });
    for (const route of ROUTES) if ((await route(call, app)) !== false) return;
    throw lost();
  }

  function files(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
    const sent = (body: Buffer, type: string, hashed = false) =>
      send(req, res, 200, body, {
        'Content-Type': TYPES[type] ?? 'application/octet-stream',
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
    if (pathname === '/helper/loreforge-ai.mjs') {
      const helper = assets('helper/loreforge-ai.mjs');
      if (helper) return sent(helper, '.mjs');
    }
    const name = path.posix.normalize(`dist${pathname}`);
    if (!name.startsWith('dist/')) throw new HttpError(404, 'Not found.');
    const ext = path.posix.extname(pathname);
    const file = name === 'dist/' ? undefined : assets(name);
    if (file) return sent(file, ext, pathname.startsWith('/assets/'));
    if (ext) throw new HttpError(404, 'Not found.');
    const page = assets('dist/index.html'); // the app does its own routing
    if (page) return sent(page, '.html');
    send(req, res, 503, 'The app hasn’t been built yet. Run: npm run build', {
      'Content-Type': 'text/plain; charset=utf-8',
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
      if (clean.startsWith('/api/')) await api(req, res, clean.slice(5).split('/'), searchParams);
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
      if (status === 500) {
        console.error(e);
        about.note(`${req.method} ${(req.url ?? '').replace(/\?.*$/, '')}`, e);
      }
      sendJson(req, res, status, {
        error: status === 500 ? 'Something went wrong on the server.' : (e as Error).message,
        ...(e instanceof HttpError ? e.extra : {}),
      });
    }
  });
  return { server, hub, auth, shelf, problems, about };
}
