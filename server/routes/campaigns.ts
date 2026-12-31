/** Campaigns, who is in them, and everyone's characters across all of them. */
import { currentHp } from '../../shared/combat.ts';
import { compute } from '../../shared/engine.ts';
import { checkRoster } from '../../shared/schema.ts';
import {
  PACK_LISTS,
  type Character,
  type Pack,
  type PackRow,
  type Roster,
  type RosterRow,
} from '../../shared/types.ts';
import { usesOf } from '../../shared/connect.ts';
import { asCopy } from '../../shared/craft.ts';
import type { App } from '../campaign.ts';
import type { Hub } from '../hub.ts';
import { no } from '../http.ts';
import { newId } from '../shelf.ts';
import { lost, type Route } from './call.ts';

export const campaigns: Route = async ({ m, me, ok, json, parts }, { hub, info }) => {
  const [a, id, sub, subId] = parts;
  if (a === 'people' && !id && m === 'GET') {
    // to look after everyone, or to add someone to a campaign
    if (!hub.mayRun(me)) throw no(403, 'Only a DM can do that.');
    return ok(
      hub.auth.list().map((p) => ({
        ...p,
        reset: hub.mayReset(me, p) && p.id !== me.id,
        campaigns: [...hub.campaigns.values()].flatMap((x) => (x.info!.members[p.id] ? [x.info!.name] : [])),
        characters: [...hub.shelf.characters.values()].filter((c) => c.ownerId === p.id).length,
      })),
    );
  }
  if (a !== 'campaigns') return false;
  if (!id && m === 'GET') return ok(hub.cards(me));
  if (!id && m === 'POST') {
    if (!hub.mayRun(me)) throw no(403, 'Ask whoever looks after this app to let you run campaigns.');
    const b = await json();
    const made = b.sample ? hub.createSample(me, b.sample === '2024' ? '2024' : '2014') : hub.create(b, me.id);
    return ok({ id: (await made).info!.id });
  }
  if (id === 'join' && m === 'POST') {
    const x = hub.byCode((await json()).code);
    if (!x) throw no(403, 'This invitation no longer works. Scan the DM’s current QR code.');
    if (!x.info!.members[me.id]) await hub.setMember(x, me.id, 'player');
    return ok({ id: x.info!.id });
  }
  const at = hub.campaigns.get(id ?? '');
  if (!at) throw no(404, 'That campaign is no longer here.');
  if (sub === 'join' && m === 'POST') {
    const i = at.info!;
    if (!i.members[me.id]) {
      if (!i.open || i.archived) throw no(403, 'Ask the DM for an invitation to this campaign.');
      await hub.setMember(at, me.id, 'player');
    }
    return ok({ id });
  }
  if (sub === 'leave' && m === 'POST') {
    await hub.setMember(at, me.id, null);
    return ok();
  }
  hub.managed(me, id);
  if (!sub && m === 'PATCH') {
    await hub.rename(at, await json());
    return ok();
  }
  if (!sub && m === 'DELETE') {
    await hub.drop(at);
    return ok();
  }
  if (sub === 'members' && !subId && m === 'GET') return ok(at.people());
  if (sub === 'members' && subId && m === 'PUT') {
    const { role } = await json();
    if (role !== 'dm' && role !== 'player' && role !== null) throw no(400, 'Unknown role.');
    await hub.setMember(at, subId, role);
    return ok();
  }
  if (sub === 'packs' && info?.id === id) {
    if (subId && m === 'PUT') {
      await hub.usePack(at, subId, (await json()).on === true);
      return ok();
    }
    if (m === 'GET') return ok(packs(hub, at));
  }
  throw lost();
};
/** Every pack of the library, whether it is used here, and by which characters. */
function packs(hub: Hub, at: App): PackRow[] {
  const { off, characters } = at.store;
  // what the built-in rules have as well isn't lost without the pack
  const free = new Set(hub.shelf.builtin.flatMap((p) => entries(p).map((k) => `${p.edition} ${k}`)));
  const used = [...characters.values()].map((c) => {
    try {
      return { name: c.name || 'Unnamed', keys: usesOf(c, hub.shelf.content(c.edition).content), edition: c.edition };
    } catch {
      return { name: c.name, keys: new Set<string>(), edition: c.edition };
    }
  });
  const others = [...hub.campaigns.values()].filter((a) => a !== at && !a.info!.archived);
  return [...hub.shelf.packs.values()].map((p) => ({
    id: p.id,
    name: p.name,
    edition: p.edition,
    on: !off.has(p.id),
    ...(p.synced ? { synced: true as const } : {}),
    ...(p.addedBy ? { addedBy: hub.auth.list().find((x) => x.id === p.addedBy)?.name ?? 'someone' } : {}),
    has: PACK_LISTS.flatMap((l) => (p[l]?.length ? [[l, p[l]!.length] as [typeof l, number]] : [])),
    others: others.filter((a) => !a.store.off.has(p.id)).length,
    by: used
      .filter((u) => u.edition === p.edition && entries(p).some((k) => u.keys.has(k) && !free.has(`${p.edition} ${k}`)))
      .map((u) => u.name),
  }));
}
const entries = (p: Pack) => PACK_LISTS.flatMap((l) => ((p[l] ?? []) as { id: string }[]).map((x) => `${l}/${x.id}`));

// ---------------------------------------------------------------- characters, wherever they are

const known = new WeakMap<Character, { tag: string; row: RosterRow }>();
/** What a list needs to know about a character. */
function rowOf(hub: Hub, c: Character): RosterRow {
  const k = ((c.campaign && hub.campaigns.get(c.campaign)) || hub.loose).store.content(c.edition);
  const hit = known.get(c);
  if (hit?.tag === k.tag) return hit.row;
  const row: RosterRow = {
    id: c.id,
    name: c.name,
    edition: c.edition,
    owner: c.ownerId,
    level: c.build.levels.length,
    classes: '',
    created: c.created,
    updated: c.updated,
    tags: c.tags ?? [],
    ...(c.build.levels[0] ? { hue: c.build.levels[0].class } : {}),
    ...(c.campaign ? { campaign: c.campaign } : {}),
    ...(c.build.done ? { done: true } : {}),
    ...(c.archived ? { archived: true } : {}),
  };
  try {
    const s = compute(c, k.content);
    row.classes = s.classes.map((x) => `${x.name} ${x.level}`).join(', ');
    row.species =
      (c.build.subspecies && k.content.subspecies[c.build.subspecies]?.name) ||
      (c.build.species && k.content.species[c.build.species]?.name) ||
      undefined;
    if (c.build.done) Object.assign(row, { hp: currentHp(c, s), max: s.hp.value, ac: s.ac.value });
  } catch {
    // one that can't be worked out is still in the list, to be opened, exported or deleted
    row.classes = c.build.levels.length ? `Level ${c.build.levels.length}` : '';
  }
  known.set(c, { tag: k.tag, row });
  return row;
}

export const roster: Route = async ({ m, me, ok, json, parts }, { hub, info }) => {
  const [a, id] = parts;
  if (a !== 'roster') return false;
  const { shelf } = hub;
  const may = (c: Character) => hub.mayTouch(me, c);
  if (!id && m === 'GET') {
    const rows = [...shelf.characters.values()]
      .filter((c) => hub.mayBring(me, c))
      .map((c): RosterRow => (may(c) ? rowOf(hub, c) : { ...rowOf(hub, c), outside: true }));
    const players = hub.playersOf(me);
    const nowhere = hub.mayRun(me) ? hub.nowhere().filter((x) => x !== me.id) : [];
    const names = Object.fromEntries(hub.auth.list().map((p) => [p.id, p.name]));
    const seen = new Set([...rows.map((r) => r.owner), ...Object.values(players).flat(), ...nowhere]);
    const got: Roster = {
      rows,
      names: Object.fromEntries(Object.entries(names).filter(([k]) => seen.has(k))),
      players,
      nowhere,
    };
    return ok(got);
  }
  if (id === 'bin' && m === 'GET')
    return ok(
      (await shelf.binned(may)).slice(0, 200).map(({ file, at, c }) => ({
        file,
        at,
        name: c.name,
        edition: c.edition,
        level: c.build.levels.length,
        owner: c.ownerId,
      })),
    );
  if (id === 'restore' && m === 'POST') {
    const { file } = await json();
    const b = (await shelf.binned(may)).find((x) => x.file === file);
    if (!b) throw no(404, 'That one is no longer in the bin.');
    // back where it was, when that is still there and they are still in it
    const back = hub.roleIn(b.c.campaign, b.c.ownerId) ? b.c.campaign : undefined;
    const owner = hub.auth.list().some((p) => p.id === b.c.ownerId) ? b.c.ownerId : me.id;
    return ok(
      await shelf.unbin(b, ({ campaign: _, ...c }) => ({ ...c, ownerId: owner, ...(back ? { campaign: back } : {}) })),
    );
  }
  if (m !== 'POST' || (id !== 'files' && id !== 'do')) throw lost();
  const b = checkRoster(await json());
  const list = [...new Set(b.ids)].map((x) => {
    const c = shelf.characters.get(x);
    if (!c || !(b.do === 'move' ? hub.mayBring(me, c) : may(c)))
      throw no(404, 'That character doesn’t exist, or isn’t yours.');
    return c;
  });
  if (id === 'files') return ok(list.map(({ campaign: _, ...c }) => c));
  const each = async (f: (c: Character) => Character) => {
    for (const c of list) await shelf.changeCharacter(c.id, f, true);
  };
  switch (b.do) {
    case 'archive':
      await each((c) => (c.archived ? c : { ...c, archived: true }));
      break;
    case 'unarchive':
      await each((c) => (c.archived ? (({ archived: _, ...x }) => x)(c) : c));
      break;
    case 'tag':
      await each((c) =>
        c.tags?.some((t) => t.toLowerCase() === b.tag!.toLowerCase()) || (c.tags?.length ?? 0) >= 20
          ? c
          : { ...c, tags: [...(c.tags ?? []), b.tag!] },
      );
      break;
    case 'untag':
      await each((c) => {
        const tags = c.tags?.filter((t) => t !== b.tag);
        return tags?.length === (c.tags?.length ?? 0)
          ? c
          : (({ tags: _, ...x }) => (tags?.length ? { ...x, tags } : x))(c);
      });
      break;
    case 'move':
      for (const c of list) await hub.moveCharacter(me, c, b.to || undefined);
      break;
    case 'give':
      for (const c of list) {
        const { campaign } = c;
        if (!me.host && hub.roleIn(campaign, me.id) !== 'dm')
          throw no(403, 'Only a DM can give a character to someone else.');
        if (!hub.auth.list().some((p) => p.id === b.to) || (campaign && !hub.roleIn(campaign, b.to!)))
          throw no(400, 'They aren’t in this campaign.');
      }
      await each((c) => (c.ownerId === b.to ? c : { ...c, ownerId: b.to! }));
      break;
    case 'copy':
      for (const c of list) {
        const at = new Date().toISOString();
        // for another campaign it stays the same person's
        if (b.to) await hub.letIn(me, c, b.to);
        // otherwise a copy is one's own, and in a campaign its maker is in
        const to = b.to ? b.to : hub.roleIn(c.campaign, me.id) ? c.campaign : info?.id;
        const { campaign: _, archived: __, ...x } = asCopy(c, newId());
        await shelf.saveCharacter(
          {
            ...x,
            ownerId: hub.roleIn(to, c.ownerId) === undefined && to ? me.id : c.ownerId,
            name: b.to && b.to !== c.campaign ? c.name : `${c.name} (copy)`.slice(0, 200),
            created: at,
            ...(to ? { campaign: to } : {}),
          },
          true,
        );
      }
      break;
    case 'delete':
      for (const c of list) await shelf.deleteCharacter(c.id);
      break;
  }
  return ok();
};
