/** Everyone’s characters. */
import { HttpError } from '../http.ts';
import { newId } from '../shelf.ts';
import { checkCharacter } from '../../shared/schema.ts';
import type { Route } from './call.ts';

/** Only the server says where a character is. */
export const characters: Route = async ({ m, me, ok, json, parts }, { store, hub, people }) => {
  const [a, id] = parts;
  if (a === 'characters') {
    const mine = (c: { ownerId: string }) => me.role === 'dm' || c.ownerId === me.id;
    if (!id && m === 'GET') return ok([...store.characters.values()].filter(mine));
    if (!id && m === 'POST') {
      const c = checkCharacter(await json());
      const owner = me.role === 'dm' && people().some((p) => p.id === c.ownerId) ? c.ownerId : me.id;
      return ok(
        await store.saveCharacter({ ...c, id: newId(), ownerId: owner, created: new Date().toISOString() }, true),
      );
    }
    const have = store.characters.get(id ?? '');
    if (!have || !mine(have)) {
      // a link to one from another campaign: say where to look
      const other = hub.shelf.characters.get(id ?? '');
      const at = other && hub.mayTouch(me, other) ? { campaign: other.campaign ?? 'none' } : undefined;
      throw new HttpError(404, 'That character doesn’t exist, or isn’t yours.', at);
    }
    if (m === 'GET') return ok(have);
    if (m === 'PUT') {
      const c = checkCharacter(await json());
      if (c.id !== id) throw new HttpError(400, 'Wrong character.');
      if (c.edition !== have.edition) throw new HttpError(400, 'A character’s edition can’t change.');
      if (c.ownerId !== have.ownerId && (me.role !== 'dm' || !people().some((p) => p.id === c.ownerId)))
        throw new HttpError(403, 'Only a DM can give a character to someone else.');
      return ok(await store.saveCharacter({ ...c, created: have.created }));
    }
    if (m === 'DELETE') {
      await store.deleteCharacter(id);
      return ok();
    }
  }

  return false;
};
