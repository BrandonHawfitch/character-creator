/** What goes on at the table: fights, maps, posts, scenes, the tournament and who is listening. */
import { shown } from './shown.ts';
import { checkRows, LARGEST } from '../game.ts';
import { HttpError } from '../http.ts';
import { newId } from '../shelf.ts';
import { lost, type Route } from './call.ts';

export const game: Route = async (c, app) => {
  const { res, m, me, ok, bytes, file, picture, json, dmOnly, parts } = c;
  const { pictures, table, stage, posts, tourney } = app;
  const [a, id, sub] = parts;
  if (a === 'live' && m === 'GET') return table.listen(res, me, c.ghost);
  if (a === 'shown') return shown(c, app, id, sub);
  if (a === 'table' && id === 'party' && m === 'GET') return ok(table.partyView(me));
  if (a === 'table' && id === 'squares' && m === 'POST') return bytes(await table.squares(await json(), me));
  if (a === 'posts') {
    if (id === 'picture' && m === 'POST') {
      dmOnly();
      return ok(await posts.addPicture(await file(12_000_000)));
    }
    if (id === 'handout' && m === 'GET') return picture(await posts.picture(sub ?? '', me));
    if (!id && m === 'GET') return ok(posts.view(me));
    if (!id && m === 'POST') return ok(await posts.handle(me, await json()));
    throw lost();
  }
  if (a === 'stage') {
    if (id === 'picture' && m === 'POST') {
      dmOnly();
      return ok(await stage.addPicture(await file(12_000_000)));
    }
    if (id === 'scene' && m === 'GET') return picture(await stage.picture(sub ?? '', me));
    if (!id && m === 'GET') return ok(stage.view(me));
    if (!id && m === 'POST') return ok(await stage.handle(me, await json()));
    throw lost();
  }
  if (a === 'tourney' && !id) {
    if (m === 'GET') return ok(tourney.view(me));
    if (m === 'POST') return ok(await tourney.handle(me, await json()));
  }
  if (a === 'handbook') {
    if (id === 'picture' && m === 'POST') {
      dmOnly();
      await app.handbook.addPicture(sub ?? '', await file(12_000_000));
      return ok();
    }
    if (id === 'picture' && m === 'GET') return picture(await app.handbook.picture(me, sub ?? ''));
    if (id === 'titles' && m === 'GET') return ok(app.handbook.titles(me));
    if (!id && m === 'GET') return ok(app.handbook.view(me));
    if (!id && m === 'POST') {
      dmOnly();
      return ok(await app.handbook.handle(me, await json()));
    }
    throw lost();
  }
  // everything in one file, to take to another copy of the app
  if (a === 'game') {
    dmOnly();
    if (!id && m === 'GET') return ok(app.game.list());
    if (id === 'make' && m === 'POST') {
      const b = await json();
      const picks = Array.isArray(b.picks) ? b.picks.map(String) : [];
      return bytes(Buffer.from(JSON.stringify(await app.game.make(String(b.name ?? ''), picks))));
    }
    if (id === 'match' && m === 'POST') {
      const { rows } = await json();
      return ok(app.game.match(checkRows(rows)));
    }
    if (id === 'add' && m === 'POST') {
      const b = JSON.parse((await file(LARGEST)).toString('utf8'));
      const placed = new Map<string, string>();
      const write = app.game.prepare(b?.file, b?.to ?? {});
      const { value } = await app.games.change(() => write(me, placed));
      await app.games.note(b.file, placed);
      return ok(value);
    }
    // out of another campaign, as if it had come in a file
    if (id === 'from' && sub) {
      const from = app.hub.campaigns.get(sub);
      if (!from || from === app || app.hub.roleIn(sub, me.id) !== 'dm')
        throw new HttpError(403, 'You can only copy from campaigns you run.');
      if (m === 'GET') return ok(from.game.list().filter((r) => r.part !== 'packs'));
      if (m === 'POST') {
        const { picks } = await json();
        const f = await from.game.make(`From ${from.info!.name}`, Array.isArray(picks) ? picks.map(String) : []);
        return bytes(Buffer.from(JSON.stringify(f)));
      }
    }
    // a whole game at once
    if (id === 'games' && m === 'GET') return ok(app.games.list());
    if (id === 'look' && m === 'POST') return ok(app.games.look(JSON.parse((await file(LARGEST)).toString('utf8'))));
    if (id === 'replace' && m === 'POST') {
      const b = await json();
      const keep = Array.isArray(b.keep) ? b.keep.map(String) : [];
      const edits = Array.isArray(b.edits) ? b.edits.map(String) : [];
      return ok(await app.games.replace(me, String(b.ticket ?? ''), { keep, all: b.all === true, edits }));
    }
    if (id === 'undo' && m === 'POST') return ok(await app.games.undo(me, String((await json()).id ?? '')));
    if (id === 'remove' && m === 'POST') return ok(await app.games.remove(String((await json()).id ?? '')));
    throw lost();
  }
  if (a === 'kits') {
    dmOnly();
    if (!id && m === 'GET') return ok(app.kits.list());
    if (!id && m === 'POST') return ok(await app.kits.add(await json()));
    if (id && m === 'DELETE') return ok(await app.kits.remove(id));
    throw lost();
  }
  if (a === 'supplies') {
    if (!id && m === 'GET') {
      dmOnly();
      return ok(app.supplies.list());
    }
    // what one character finds open
    if (id === 'for' && m === 'GET') {
      const x = app.store.characters.get(sub ?? '');
      if (!x || (me.role !== 'dm' && x.ownerId !== me.id)) throw lost();
      return ok(app.supplies.stalls(x));
    }
    if (!id && m === 'POST') return ok(await app.supplies.handle(me, await json()));
    throw lost();
  }
  if (a === 'maps') {
    dmOnly();
    if (!id && m === 'POST') {
      const b = await file(25_000_000);
      const made = newId();
      await pictures.addSource(made, b);
      return ok({ id: made });
    }
    if (id === 'squares' && m === 'POST') {
      const b = await file(40_000_000);
      const made = newId();
      await pictures.addSquares(made, b);
      return ok({ id: made });
    }
    if (sub === 'source' && m === 'GET') return picture(await pictures.source(id));
    if (sub === 'squares' && m === 'GET') return bytes(await pictures.squares(id));
    throw lost();
  }
  if (a === 'table' || a === 'fights' || a === 'party')
    return ok(await table.handle(me, m, parts, m === 'POST' || m === 'PUT' ? await json() : undefined));

  return false;
};
