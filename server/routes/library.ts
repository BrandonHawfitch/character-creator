/** The library: what the browser gets, packs, and whole books. */
import { HttpError, sendKept } from '../http.ts';
import { withoutMonsters } from '../shelf.ts';
import { type Pack, PACK_LISTS } from '../../shared/types.ts';
import { edition, type Route } from './call.ts';

export const library: Route = async ({ req, res, m, me, ok, json, dmOnly, parts }, { store, hub, games }) => {
  const { books } = hub;
  const [a, id, sub, subId] = parts;
  if (a === 'content' && m === 'GET') {
    const c = store.content(edition(id));
    const [body, tag] = me.role === 'dm' ? [c.packs, c.tag] : [c.open, c.openTag];
    const headers = { ETag: tag, 'Cache-Control': 'private, no-cache' };
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    return sendKept(req, res, tag, body, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
  }
  if (a === 'packs') {
    if (m !== 'GET') dmOnly();
    // add entries to a pack, making it if needed
    if (m === 'POST' && !id) {
      const b = await json();
      const pid = String(b.id ?? '');
      if (store.builtin.some((p) => p.id === pid))
        throw new HttpError(400, 'The built-in content can’t be changed. Save to your own pack.');
      if (store.packs.get(pid)?.synced)
        throw new HttpError(
          400,
          'A synced book can’t be added to: the next sync would undo it. Save to your own pack.',
        );
      const { people } = await games.change(() =>
        store.savePack(pid, (old) => {
          if (old) {
            if (old.edition !== b.edition) throw new HttpError(400, `“${old.name}” is for the ${old.edition} rules.`);
          }
          const next: any = old
            ? { ...old }
            : {
                format: 'loreforge.pack',
                version: 1,
                id: pid,
                name: b.name,
                edition: b.edition,
                description: b.description,
                addedBy: me.id,
              };
          for (const l of PACK_LISTS)
            if (Array.isArray(b[l]) && b[l].length) {
              const ids = new Set(b[l].map((e: any) => e?.id));
              next[l] = [...(next[l] ?? []).filter((e: any) => !ids.has(e.id)), ...b[l]];
            }
          return next;
        }),
      );
      return ok({ ok: true, people });
    }
    const pack = store.packs.get(id ?? '');
    if (!pack) throw new HttpError(404, 'That pack doesn’t exist, or is built in.');
    if (m === 'GET') return ok(me.role === 'dm' ? pack : withoutMonsters(pack));
    if (m === 'DELETE') {
      const list = PACK_LISTS.find((l) => l === sub);
      await games.change(() =>
        store.savePack(pack.id, (old) => {
          if (!sub || !old) return null;
          if (!list) throw new HttpError(400, 'Unknown list.');
          const next = {
            ...old,
            [list]: ((old[list] as { id: string }[]) ?? []).filter((e) => e.id !== subId),
          } as Pack;
          return PACK_LISTS.some((l) => next[l]?.length) ? next : null;
        }),
      );
      return ok();
    }
  }

  if (a === 'books') {
    dmOnly();
    if (!id && m === 'GET') return ok(await books.view());
    if (id === 'job' && m === 'GET') return ok({ job: books.progress() });
    if (id === 'sync' && m === 'POST') return ok({ job: await books.start((await json()).books, me.id) });
  }

  return false;
};
