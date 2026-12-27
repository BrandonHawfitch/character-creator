import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { AI_SCHEMA, AI_SYSTEM, LIMIT, aiPrompt, applyAi, type AiAnswer } from '../shared/import/ai.ts';
import { detectFormat } from '../shared/import/blocks.ts';
import { decode } from '../shared/import/decode.ts';
import { importText, KIND_LIST, toBlocks, type ImportOptions, type Kind } from '../shared/import/index.ts';
import { mergePacks } from '../shared/engine.ts';
import { checkCharacter, checkPack, Invalid } from '../shared/schema.ts';
import { EDITIONS, PACK_LISTS, type Edition, type Pack, type Profile } from '../shared/types.ts';
import { AiLink } from './ai.ts';
import { Auth } from './auth.ts';
import { Books, type Fetcher } from './books.ts';
import { fetchPage } from './fetch-page.ts';
import { HttpError, readBody, readJson, send, sendKept, sendJson } from './http.ts';
import { Pictures } from './pictures.ts';
import { newId, Store, withoutMonsters } from './store.ts';
import { Posts } from './posts.ts';
import { Stage } from './stage.ts';
import { Table } from './table.ts';
import { Tourney } from './tourney.ts';

const root = path.resolve(import.meta.dirname, '..');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon' };

export function createApp(opts: { data: string; content?: string; dist?: string; hosts?: string[]; /** for tests: stands in for the internet */ fetcher?: Fetcher }) {
  const store = new Store(opts.data, opts.content ?? path.join(root, 'content'));
  const auth = new Auth(opts.data);
  const ai = new AiLink();
  const pictures = new Pictures(opts.data);
  // a deleted encounter can still be brought back from the trash, so its picture stays as long as it does
  const trashed = fs.readdirSync(path.join(opts.data, 'trash')).filter((f) => f.startsWith('encounters-')).map((f) => fs.readFileSync(path.join(opts.data, 'trash', f), 'utf8'));
  if (!store.problems.some((p) => p.startsWith('encounters/'))) pictures.tidy((id) => [...store.encounters.values()].some((e) => e.map?.image?.id === id || e.map?.image?.source === id) || trashed.some((t) => t.includes(`"${id}"`)));
  const table = new Table(store, opts.data, pictures);
  const stage = new Stage(store, opts.data, { party: () => table.partyView(), tell: (what, data) => table.tell(what, data) });
  table.partyChanged = () => stage.partyChanged();
  const posts = new Posts(store, opts.data, { profiles: () => auth.list(), people: () => table.playing(), person: (x) => table.person(x), online: (x) => table.online(x), tell: (who) => table.tell('posts', {}, (l) => who(l.me)) });
  const tourney = new Tourney(store, opts.data, { people: () => table.playing(), profiles: () => auth.list(), tell: () => table.tell('tourney') });
  const books = new Books(store, opts.fetcher);
  const dist = opts.dist ?? path.join(root, 'dist');
  table.build = () => { try { return /assets\/(index-[\w-]+)\.js/.exec(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'))?.[1] ?? ''; } catch { return ''; } };

  /** Only names a home server goes by, so another site can't point its own name at us and use the browser as a go-between. */
  const hostOk = (h = '') => {
    const name = h.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
    return !!net.isIP(name) || !name.includes('.') || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(name) || (opts.hosts ?? []).includes(name);
  };
  const edition = (v: unknown): Edition => { if (!EDITIONS.includes(v as Edition)) throw new HttpError(400, 'Choose an edition: 2014 or 2024.'); return v as Edition; };
  const options = (b: any): ImportOptions => ({ edition: edition(b.edition), hint: Object.hasOwn(KIND_LIST, b.hint ?? '') ? (b.hint as Kind) : undefined, title: typeof b.title === 'string' ? b.title.slice(0, 200) : undefined, filename: typeof b.filename === 'string' ? b.filename.slice(0, 200) : undefined, url: typeof b.url === 'string' && /^https?:/.test(b.url) ? b.url : undefined });

  async function api(req: IncomingMessage, res: ServerResponse, parts: string[], as?: string | null): Promise<void> {
    const m = req.method ?? 'GET';
    const [a, id, sub, subId] = parts;
    const ok = (v: unknown = { ok: true }, h?: Record<string, string>) => sendJson(req, res, 200, v, h);

    const bytes = (b: Buffer, type = 'application/octet-stream') => send(req, res, 200, b, { 'Content-Type': type, 'Cache-Control': 'private, no-store' });
    /** A file from the browser. No plain web form can send this type, so other sites can't post here. */
    const file = async (limit: number) => { if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, 'Send the file itself.'); return readBody(req, limit); };

    // ---- the AI helper program (its own key, no cookie)
    if (a === 'helper') {
      const b = m === 'POST' ? await readJson(req) : {};
      if (id === 'connect' && m === 'POST') return ok({ key: ai.connect(b.code) });
      const h = ai.helper(req.headers['x-helper-key']);
      if (id === 'next' && m === 'POST') return ok({ job: await ai.next(h, new Promise((r) => res.on('close', () => r()))) });
      if (id === 'report' && m === 'POST') { ai.report(h, b, (job, answer) => applyAi(answer as AiAnswer, job.blocks!, store.content(job.options!.edition).content, job.options!)); return ok(); }
      throw new HttpError(404, 'Not found.');
    }

    /** The table: one and the same for everyone who looks at it. */
    const shown = async (sub?: string, subId?: string): Promise<void> => {
      if (m === 'GET' && sub === 'handout') { const p = await posts.picture(subId ?? '', null); return bytes(p.body, p.type); }
      if (m === 'GET' && sub === 'scene') { const p = await stage.picture(subId ?? '', null); return bytes(p.body, p.type); }
      if (m === 'GET') return sub === 'live' ? table.listen(res, null) : ok(sub === 'map' ? table.map() : sub === 'pic' ? { image: table.picture(subId ?? '') } : sub === 'posts' ? posts.view() : sub === 'stage' ? stage.view() : sub === 'tourney' ? tourney.view() : table.view());
      if (m === 'POST' && sub === 'squares') return bytes(await table.squares(await readJson(req)));
      throw new HttpError(404, 'Not found.');
    };
    // on a big screen: whoever has its link, no profile needed
    if (a === 'screen') { table.checkToken(id); return shown(sub, subId); }

    // ---- profiles
    const self = auth.me(req);
    let me = self;
    // a DM looking at a player's device: answered as for that player, and nothing can be changed
    if (as) {
      if (self?.role !== 'dm') throw new HttpError(403, 'Only a DM can look at someone else’s view.');
      if (m !== 'GET' && !(a === 'table' && id === 'squares') && !(a === 'shown' && id === 'squares')) throw new HttpError(403, 'You are only looking. Nothing was changed.');
      me = auth.list().find((p) => p.id === as) ?? null;
      if (!me || me.role === 'dm') throw new HttpError(404, 'That player is no longer here.');
    }
    if (a === 'state' && m === 'GET') return ok({ profiles: auth.list(), me, problems: me?.role === 'dm' ? store.problems : [] });
    if (a === 'login' && m === 'POST') { const b = await readJson(req); return ok({ ok: true }, { 'Set-Cookie': await auth.login(b.id, b.pin) }); }
    if (a === 'logout' && m === 'POST') return ok({ ok: true }, { 'Set-Cookie': await auth.logout(req) });
    if (a === 'profiles' && !id && m === 'POST') {
      const p = await auth.create(await readJson(req), me);
      return ok(p, me ? undefined : { 'Set-Cookie': await auth.session(p.id) });
    }
    if (!me) throw new HttpError(401, 'Choose a profile first.');
    if (a === 'profiles' && id) {
      if (m === 'PATCH') { await auth.update(id, await readJson(req), me); return ok(); }
      if (m === 'DELETE') {
        if ([...store.characters.values()].some((c) => c.ownerId === id)) throw new HttpError(400, 'That profile still has characters. Delete or move them first.');
        await auth.remove(id, me);
        return ok();
      }
    }

    const dmOnly = () => { if (me.role !== 'dm') throw new HttpError(403, 'Only a DM can add or change library content.'); };

    if (a === 'live' && m === 'GET') return table.listen(res, me, !!as);
    if (a === 'shown') return shown(id, sub);
    if (a === 'table' && id === 'party' && m === 'GET') return ok(table.partyView());
    if (a === 'table' && id === 'squares' && m === 'POST') return bytes(await table.squares(await readJson(req), me));
    if (a === 'posts') {
      if (id === 'picture' && m === 'POST') { dmOnly(); return ok(await posts.addPicture(await file(12_000_000))); }
      if (id === 'handout' && m === 'GET') { const p = await posts.picture(sub ?? '', me); return bytes(p.body, p.type); }
      if (!id && m === 'GET') return ok(posts.view(me));
      if (!id && m === 'POST') return ok(await posts.handle(me, await readJson(req)));
      throw new HttpError(404, 'Not found.');
    }
    if (a === 'stage') {
      if (id === 'picture' && m === 'POST') { dmOnly(); return ok(await stage.addPicture(await file(12_000_000))); }
      if (id === 'scene' && m === 'GET') { const p = await stage.picture(sub ?? '', me); return bytes(p.body, p.type); }
      if (!id && m === 'GET') return ok(stage.view(me));
      if (!id && m === 'POST') return ok(await stage.handle(me, await readJson(req)));
      throw new HttpError(404, 'Not found.');
    }
    if (a === 'tourney' && !id) { if (m === 'GET') return ok(tourney.view(me)); if (m === 'POST') return ok(await tourney.handle(me, await readJson(req))); }
    if (a === 'maps') {
      dmOnly();
      if (!id && m === 'POST') { const b = await file(25_000_000); const made = newId(); await pictures.addSource(made, b); return ok({ id: made }); }
      if (id === 'squares' && m === 'POST') { const b = await file(40_000_000); const made = newId(); await pictures.addSquares(made, b); return ok({ id: made }); }
      if (sub === 'source' && m === 'GET') { const p = await pictures.source(id); return bytes(p.body, p.type); }
      if (sub === 'squares' && m === 'GET') return bytes(await pictures.squares(id));
      throw new HttpError(404, 'Not found.');
    }
    if (a === 'table' || a === 'fights' || a === 'party') return ok(await table.handle(me, m, parts, m === 'POST' || m === 'PUT' ? await readJson(req) : undefined));

    // ---- characters
    if (a === 'characters') {
      const mine = (c: { ownerId: string }) => me.role === 'dm' || c.ownerId === me.id;
      if (!id && m === 'GET') return ok([...store.characters.values()].filter(mine));
      if (!id && m === 'POST') {
        const c = checkCharacter(await readJson(req));
        const owner = me.role === 'dm' && auth.list().some((p) => p.id === c.ownerId) ? c.ownerId : me.id;
        return ok(await store.saveCharacter({ ...c, id: newId(), ownerId: owner, created: new Date().toISOString() }, true));
      }
      const have = store.characters.get(id ?? '');
      if (!have || !mine(have)) throw new HttpError(404, 'That character doesn’t exist, or isn’t yours.');
      if (m === 'GET') return ok(have);
      if (m === 'PUT') {
        const c = checkCharacter(await readJson(req));
        if (c.id !== id) throw new HttpError(400, 'Wrong character.');
        if (c.edition !== have.edition) throw new HttpError(400, 'A character’s edition can’t change.');
        if (c.ownerId !== have.ownerId && (me.role !== 'dm' || !auth.list().some((p) => p.id === c.ownerId))) throw new HttpError(403, 'Only a DM can give a character to someone else.');
        return ok(await store.saveCharacter({ ...c, created: have.created }));
      }
      if (m === 'DELETE') { await store.deleteCharacter(id); return ok(); }
    }

    // ---- content
    if (a === 'content' && m === 'GET') {
      const c = store.content(edition(id));
      const [body, tag] = me.role === 'dm' ? [c.packs, c.tag] : [c.open, c.openTag];
      const headers = { ETag: tag, 'Cache-Control': 'private, no-cache' };
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); res.end(); return; }
      return sendKept(req, res, tag, body, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
    }
    if (a === 'packs') {
      if (m !== 'GET') dmOnly();
      // add entries to a pack, making it if needed
      if (m === 'POST' && !id) {
        const b = await readJson(req);
        const pid = String(b.id ?? '');
        if (store.builtin.some((p) => p.id === pid)) throw new HttpError(400, 'The built-in content can’t be changed. Save to your own pack.');
        if (store.packs.get(pid)?.synced) throw new HttpError(400, 'A synced book can’t be added to: the next sync would undo it. Save to your own pack.');
        await store.savePack(pid, (old) => {
          if (old) { if (old.edition !== b.edition) throw new HttpError(400, `“${old.name}” is for the ${old.edition} rules.`); }
          const next: any = old ? { ...old } : { format: 'loreforge.pack', version: 1, id: pid, name: b.name, edition: b.edition, description: b.description, addedBy: me.id };
          for (const l of PACK_LISTS) if (Array.isArray(b[l]) && b[l].length) { const ids = new Set(b[l].map((e: any) => e?.id)); next[l] = [...(next[l] ?? []).filter((e: any) => !ids.has(e.id)), ...b[l]]; }
          return next;
        });
        return ok();
      }
      // a whole pack file, as it is: replaces the pack with the same id
      if (m === 'POST' && id === 'whole') {
        const b = checkPack(await readJson(req));
        if (store.builtin.some((p) => p.id === b.id)) throw new HttpError(400, 'The built-in content can’t be changed.');
        if (b.id.startsWith('homebrew-') && store.packs.has(b.id)) throw new HttpError(400, 'This file would replace the edits made here. Add its entries through the review below instead.');
        if (store.packs.get(b.id) && store.packs.get(b.id)!.edition !== b.edition) throw new HttpError(400, 'A pack with this id is already here for the other edition.');
        await store.savePack(b.id, () => ({ ...b, addedBy: me.id }));
        return ok();
      }
      const pack = store.packs.get(id ?? '');
      if (!pack) throw new HttpError(404, 'That pack doesn’t exist, or is built in.');
      if (m === 'GET') return ok(me.role === 'dm' ? pack : withoutMonsters(pack));
      if (m === 'DELETE') {
        const list = PACK_LISTS.find((l) => l === sub);
        await store.savePack(pack.id, (old) => {
          if (!sub || !old) return null;
          if (!list) throw new HttpError(400, 'Unknown list.');
          const next = { ...old, [list]: (old[list] as { id: string }[] ?? []).filter((e) => e.id !== subId) } as Pack;
          return PACK_LISTS.some((l) => next[l]?.length) ? next : null;
        });
        return ok();
      }
    }

    // ---- whole books, for DMs
    if (a === 'books') {
      dmOnly();
      if (!id && m === 'GET') return ok(await books.view());
      if (id === 'job' && m === 'GET') return ok({ job: books.progress() });
      if (id === 'sync' && m === 'POST') return ok({ job: await books.start((await readJson(req)).books, me.id) });
    }

    // ---- importing, for DMs
    if (a === 'import' || a === 'ai') dmOnly();
    if (a === 'import' && m === 'POST') {
      const b = await readJson(req);
      const o = options(b);
      let text: string;
      if (typeof b.fetch === 'string' && b.fetch) { const p = await fetchPage(b.fetch); text = p.text; o.url = p.url; } else if (typeof b.base64 === 'string') text = decode(new Uint8Array(Buffer.from(b.base64, 'base64'))); else text = String(b.text ?? '');
      if (!text.trim()) throw new HttpError(400, 'There is nothing to read.');
      // entries read a moment ago and not saved yet: a class's own pages need to know the class
      let library = store.content(o.edition).content;
      if (b.also && typeof b.also === 'object') library = mergePacks(o.edition, [...store.packsFor(o.edition), checkPack({ ...Object.fromEntries(PACK_LISTS.map((l) => [l, b.also[l]])), format: 'loreforge.pack', version: 1, id: 'also', name: 'Import', edition: o.edition })]);
      const r = importText(text, library, o);
      return ok({ ...r, plain: r.plain?.slice(0, 400_000), url: o.url });
    }
    if (a === 'ai') {
      if (!id && m === 'GET') return ok(ai.view(me.id));
      if (id === 'pair' && m === 'POST') { await readJson(req); return ok({ code: ai.pair(me.id) }); }
      if (id === 'command' && m === 'POST') {
        const b = await readJson(req);
        if (b.type === 'install' || b.type === 'cancel') return ok({ id: ai.command(me.id, { type: b.type }) });
        if (b.type === 'download') return ok({ id: ai.command(me.id, { type: 'download', model: String(b.model).slice(0, 200) }) });
        if (b.type === 'extract') {
          const text = String(b.text ?? '');
          const o = options(b);
          const f = detectFormat(text, o.filename);
          const { blocks } = toBlocks(text, f === 'json' || f === 'csv' ? 'text' : f);
          const prompt = aiPrompt(blocks, o.hint);
          if (!blocks.length) throw new HttpError(400, 'There is nothing to read.');
          if (prompt.length > LIMIT) throw new HttpError(400, `That’s too long for a local model (${Math.round(prompt.length / 1000)}k characters; the limit is ${LIMIT / 1000}k). Keep just the part you need.`);
          return ok({ id: ai.command(me.id, { type: 'extract', model: String(b.model).slice(0, 200), system: AI_SYSTEM, prompt, schema: AI_SCHEMA }, { blocks, options: o }) });
        }
        throw new HttpError(400, 'Unknown request.');
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  function files(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
    if (pathname === '/helper/loreforge-ai.mjs') return send(req, res, 200, fs.readFileSync(path.join(root, 'helper', 'loreforge-ai.mjs')), { 'Content-Type': TYPES['.mjs'], 'Cache-Control': 'no-cache' });
    let file = path.join(dist, pathname);
    if (file !== dist && !file.startsWith(dist + path.sep)) throw new HttpError(404, 'Not found.');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) throw new HttpError(404, 'Not found.');
      file = path.join(dist, 'index.html'); // the app does its own routing
      if (!fs.existsSync(file)) return send(req, res, 503, 'The app hasn’t been built yet. Run: npm run build', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    const hashed = pathname.startsWith('/assets/');
    send(req, res, 200, fs.readFileSync(file), { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
    try {
      if (!hostOk(req.headers.host)) throw new HttpError(403, 'Unknown host name. Add it to LOREFORGE_HOSTS on the server.');
      const { pathname, searchParams } = new URL(req.url ?? '/', 'http://x');
      const clean = decodeURIComponent(pathname);
      if (clean.startsWith('/api/')) await api(req, res, clean.slice(5).split('/'), searchParams.get('as'));
      else files(req, res, clean);
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      const status = e instanceof HttpError ? e.status : e instanceof Invalid ? 400 : e instanceof SyntaxError || e instanceof URIError ? 400 : 500;
      if (status === 500) console.error(e);
      sendJson(req, res, status, { error: status === 500 ? 'Something went wrong on the server.' : (e as Error).message, ...(e instanceof HttpError ? e.extra : {}) });
    }
  });
  return { server, store, auth, ai, posts };
}
export type { Profile };

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const port = Number(process.env.PORT ?? 8080);
  const app = createApp({ data: process.env.LOREFORGE_DATA ?? path.join(root, 'data'), hosts: process.env.LOREFORGE_HOSTS?.toLowerCase().split(',').map((s) => s.trim()) });
  app.store.problems.forEach((p) => console.warn(`! ${p}`));
  const host = process.env.HOST ?? '0.0.0.0';
  app.server.listen(port, host, () => {
    console.log(`Loreforge is running:\n  http://localhost:${port}`);
    if (process.env.PUBLIC_URL) console.log(`  ${process.env.PUBLIC_URL}`); // set by the Prototype Hub; the container's own address is no use to anyone
    else if (host === '0.0.0.0') for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) console.log(`  http://${i.address}:${port}`);
  });
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { app.server.closeAllConnections(); app.server.close(() => { void app.store.flush().finally(() => process.exit(0)); }); });
}
