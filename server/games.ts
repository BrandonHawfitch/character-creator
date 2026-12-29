/**
 * Remembers which games were added from files, and what each brought, so that a newer file of the same game can take the
 * place of the whole thing at once: what changed is replaced, what is gone from it goes, and the rest is left alone.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  ALL_PARTS,
  docId,
  type GameFile,
  gameId,
  type Installed,
  keyOf,
  type Edited,
  only,
  type Other,
  type Part,
  type Plan,
  type PlanRow,
  type Row,
  rowsOf,
} from '../shared/game.ts';
import { picturesIn } from '../shared/markdown.ts';
import type { Profile } from '../shared/types.ts';
import type { Encounter } from '../shared/fight/index.ts';
import { diffPack, type Kept, same, type Touch } from '../shared/connect.ts';
import { checkPack } from '../shared/schema.ts';
import { type OptionSet, type Pack, PACK_LISTS } from '../shared/types.ts';
import type { App } from './campaign.ts';
import type { Did, Fight, Prospect } from './connected.ts';
import type { Added, GameFiles, Placed } from './game.ts';
import { no } from './http.ts';
import { newId, sha, writeJson } from './shelf.ts';

const row = z.object({
  part: z.enum(ALL_PARTS as [Part, ...Part[]]),
  name: z.string(),
  edition: z.enum(['2014', '2024']).optional(),
  /** the one here */ to: z.string(),
  /** what the file had, and what was here right after adding it, each as a fingerprint */
  src: z.string(),
  mark: z.string(),
});
const record = z.object({
  name: z.string(),
  made: z.string(),
  added: z.string(),
  rows: z.record(z.string(), row),
  undo: z
    .object({
      file: z.string().regex(/^[\w-]+\.json$/),
      at: z.string(),
      removed: z.boolean().optional(),
      first: z.boolean().optional(),
    })
    .optional(),
});
type Rec = z.infer<typeof record>;
/** Everything a change to a game replaced or took away. */
interface Backup {
  before?: Rec;
  file: GameFile | null;
  shares: Record<string, 'all' | string[]>;
  tourney?: unknown;
  /** the order the packs were in */ order?: string[];
  /** what the change added, which goes again */ made: { part: Part; id: string }[];
}

/** What differs between two copies of the same thing without meaning anything. */
const IDLE = new Set(['rev', 'created', 'updated', 'made', 'addedBy', 'ownerId', 'campaign', 'image']);
const plain = (v: unknown, top = true): unknown =>
  Array.isArray(v)
    ? v.map((x) => plain(x, false))
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([k, x]) => x !== undefined && !(top && IDLE.has(k)))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [
              k,
              // a picture gets another id wherever it goes: where it lies counts, and its size (see here())
              k === 'image' && x && typeof x === 'object'
                ? { ...x, id: undefined, source: undefined }
                : plain(x, false),
            ]),
        )
      : v;
const print = (v: unknown) => sha(JSON.stringify(plain(v)) ?? '').slice(0, 24);

/** The file's version of a pack, tidied like one that is saved. A broken one is refused later, with the reason. */
const tidyPack = (p: Pack): Pack[] => {
  try {
    return [checkPack(p)];
  } catch {
    return [];
  }
};
const listOf = (p: Pack, l: (typeof PACK_LISTS)[number]) => (p[l] ?? []) as { id: string; name: string }[];

/** One thing out of a game file, with the pictures that belong to it. */
function pieceOf(f: GameFile, part: Part, id: string): unknown {
  switch (part) {
    case 'docs': {
      const d = f.docs?.find((x) => docId(x) === id);
      return d && { ...d, pictures: picturesIn(d.text).map((k) => f.pictures?.[k]) };
    }
    case 'kits':
      return f.kits?.find((x) => x.name === id);
    case 'tourney':
      return f.tourney;
    case 'settings':
      return f.settings;
    default:
      return (f[part] as { id: string }[] | undefined)?.find((x) => x.id === id);
  }
}

const KEEP_FILES = 30 * 60_000;

export class Games {
  private games: Record<string, Rec> = {};
  private app: App;
  private files: GameFiles;
  private file: string;
  private dir: string;
  /** files that were looked at and may be said yes to in a moment */
  private open = new Map<string, { f: GameFile; at: number }>();

  constructor(app: App, data: string) {
    this.app = app;
    this.files = app.game;
    this.file = path.join(data, 'games.json');
    this.dir = path.join(data, 'backups');
    try {
      this.games = z.record(z.string(), record).parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        app.store.problems.push('games.json couldn’t be read, so the app no longer knows which files games came from.');
    }
  }
  /** The packs that came with the games here. */
  packs = () =>
    Object.values(this.games).flatMap((g) => Object.values(g.rows).flatMap((r) => (r.part === 'packs' ? [r.to] : [])));
  /** Of everyone and everything a change to the library reaches: what is in this campaign, and how much is elsewhere. */
  private near(people: Touch[], fights: Fight[]) {
    const mine = people.filter((p) => this.app.store.characters.has(p.id));
    const here = fights.filter((f) => f.at === this.app).map((f) => f.name);
    const elsewhere = people.length - mine.length + fights.length - here.length;
    return { people: mine, fights: here, ...(elsewhere ? { elsewhere } : {}) };
  }
  private async keep(id: string, r: Rec | undefined) {
    const next = { ...this.games };
    if (r) next[id] = r;
    else delete next[id];
    await writeJson(this.file, next);
    this.games = next;
  }
  list(): Installed[] {
    const here = this.here();
    return Object.entries(this.games)
      .map(([id, g]) => ({
        id,
        name: g.name,
        made: g.made,
        added: g.added,
        count: Object.values(g.rows).filter((r) => here.has(keyOf({ part: r.part, id: r.to }))).length,
        ...(g.undo
          ? {
              undo: {
                at: g.undo.at,
                ...(g.undo.removed ? { removed: true } : {}),
                ...(g.undo.first ? { first: true } : {}),
              },
            }
          : {}),
      }))
      .filter((g) => g.count || g.undo)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** What is here, by key, as a fingerprint worked out when it is asked for. */
  private here() {
    const now = { ...this.files.here(), pictures: this.app.handbook.names() };
    const rows = new Map(rowsOf(now).map((r) => [keyOf(r), r]));
    const piece = (k: string) => {
      const r = rows.get(k);
      return r && this.markOf(r.part, pieceOf(now, r.part, r.id));
    };
    return { has: (k: string) => rows.has(k), get: (k: string) => rows.get(k), print: piece, rows };
  }
  private markOf(part: Part, x: unknown) {
    const image = part === 'encounters' && (x as Encounter).map?.image;
    return image ? `${print(x)} ${this.app.pictures.size(image.id)}` : print(x);
  }
  private busy(part: Part, id: string) {
    if (part === 'encounters' && this.app.table.busy(id))
      return this.app.store.encounters.get(id)?.running ? 'The fight is running.' : 'Players can see it now.';
    if (part === 'tourney' && this.app.tourney.running) return 'It is open for players.';
    return undefined;
  }

  look(raw: unknown): Plan {
    const f = raw as GameFile;
    if (f?.format !== 'loreforge.game' || f.version !== 1) throw no(400, 'That isn’t a game file from this app.');
    let rows: Row[];
    try {
      rows = rowsOf(f);
    } catch {
      throw no(400, 'That file is damaged.');
    }
    for (const [k, x] of this.open) if (x.at < Date.now() - KEEP_FILES) this.open.delete(k);
    while (this.open.size >= 6) this.open.delete(this.open.keys().next().value!);
    const ticket = newId();
    this.open.set(ticket, { f, at: Date.now() });
    return { ticket, ...this.compare(f, rows) };
  }
  private compare(f: GameFile, rows = rowsOf(f)): Omit<Plan, 'ticket'> {
    const id = gameId(f);
    const had = this.games[id];
    const here = this.here();
    const states = this.files.match(rows);
    const used = new Set<string>();
    const out = rows.map((r): PlanRow => {
      const k = keyOf(r);
      const rec = had?.rows[k];
      // a pack with this id for the other rules is something else
      const free = !(states[k]?.busy && !states[k].to);
      const known = free && rec && here.has(keyOf({ part: rec.part, id: rec.to })) ? rec.to : undefined;
      const to = known ?? states[k]?.to;
      if (to === undefined)
        return states[k]?.busy ? { ...r, is: 'blocked', busy: states[k].busy } : { ...r, is: 'new' };
      const at = keyOf({ part: r.part, id: to });
      used.add(at);
      const now = here.print(at);
      const piece = pieceOf(f, r.part, r.id);
      const same =
        (!!known && rec!.src === print(piece)) ||
        (!known && states[k]?.adds) ||
        (r.part === 'packs' && now === print(tidyPack(piece as Pack)[0]));
      // without a record there is no telling, except for a character: whoever plays it has surely changed it
      const touched = known ? rec!.mark !== now : r.part === 'characters';
      const busy = this.busy(r.part, to);
      return { ...r, to, is: same ? 'same' : 'changed', ...(touched ? { touched } : {}), ...(busy ? { busy } : {}) };
    });
    const gone = new Map<string, Plan['gone'][number]>();
    const leave = (part: Part, at: string, touched: boolean) => {
      const k = keyOf({ part, id: at });
      const r = here.get(k);
      if (!r || used.has(k) || part === 'settings' || at.startsWith('homebrew-')) return;
      const busy = this.busy(part, at);
      gone.set(k, { ...r, ...(touched ? { touched } : {}), ...(busy ? { busy } : {}) });
    };
    const inFile = new Set(rows.map(keyOf));
    const shared = this.app.hub.packsElsewhere(this.app);
    for (const [k, r] of Object.entries(had?.rows ?? {})) {
      if (inFile.has(k)) continue;
      const at = keyOf({ part: r.part, id: r.to });
      // a character that a player has made their own stays, unless the file itself says it goes
      if (r.part === 'characters' && !this.dms(r.to)) continue;
      // a game in another campaign has it too
      if (r.part === 'packs' && shared.has(r.to)) continue;
      leave(r.part, r.to, here.print(at) !== r.mark);
    }
    for (const r of Array.isArray(f.retired) ? f.retired : []) {
      if (!ALL_PARTS.includes(r?.part)) continue;
      leave(r.part, String(r.id), false);
      // the same sheet, imported by hand under another id: only one that was never made into a real character
      if (r.part === 'characters')
        for (const c of this.app.store.characters.values())
          if (c.name === r.name && !c.build.levels.length && c.overrides && Object.keys(c.overrides).length)
            leave('characters', c.id, false);
    }
    const put = out.flatMap((r) =>
      r.part === 'packs' && (r.is === 'new' || r.is === 'changed')
        ? tidyPack(f.packs!.find((p) => p.id === r.id)!)
        : [],
    );
    const others = this.others(
      put,
      new Set([...rows, ...gone.values()].filter((r) => r.part === 'packs').map((r) => r.id)),
    );
    const leaving = [...gone.values()].filter((r) => r.part === 'packs').map((r) => r.id);
    const then = this.app.hub.connected.prospect(
      put,
      new Set([...leaving, ...others.filter((o) => o.whole).map((o) => o.id)]),
      new Set(out.flatMap((r) => (r.part === 'characters' && r.to ? [r.to] : []))),
    );
    for (const r of out) {
      if (r.part !== 'packs' || r.is !== 'changed') continue;
      const will = then.packs.get(r.id);
      // only what characters still have sets it apart from the file: that was kept before
      if (will && print(tidyPack(will)[0]) === here.print(keyOf({ part: 'packs', id: r.to! }))) {
        r.is = 'same';
        continue;
      }
      r.diff = diffPack(this.app.store.packs.get(r.to!), will);
      const kept = then.kept.get(r.id);
      if (kept?.length) r.kept = kept;
    }
    for (const r of gone.values()) {
      const kept = r.part === 'packs' && then.kept.get(r.id);
      if (kept && kept.length) r.kept = kept;
    }
    const starts = out.some((r) => r.part === 'tourney' && r.is === 'changed') || gone.has('tourney/program');
    return {
      id,
      name: String(f.name),
      made: String(f.made),
      ...(had && Object.keys(had.rows).length ? { had: { made: had.made, added: had.added } } : {}),
      rows: out,
      gone: [...gone.values()],
      ...this.near(then.people, then.fights),
      others,
      edited: this.edited(put),
      ...(starts && this.app.tourney.played ? { results: true } : {}),
    };
  }
  /** Other packs with entries that the file has another version of, or that have nothing the file doesn't. */
  private others(put: Pack[], not: ReadonlySet<string>): Other[] {
    const { store } = this.app;
    const ours = put.filter((p) => !p.id.startsWith('homebrew-'));
    const elsewhere = new Set([...this.packs(), ...this.app.hub.packsElsewhere(this.app)]);
    return [...store.packs.values()].flatMap((q): Other[] => {
      const from = ours.filter((p) => p.edition === q.edition);
      if (!from.length || not.has(q.id) || q.id.startsWith('homebrew-') || q.synced) return [];
      const names: string[] = [];
      let whole = !elsewhere.has(q.id);
      const free = store.builtin.filter((p) => p.edition === q.edition);
      let shares = false;
      // the version that is here is in front of it already
      const order = [...store.packs.keys()];
      const behind = from.every((p) => order.indexOf(p.id) > order.indexOf(q.id));
      for (const l of PACK_LISTS)
        for (const x of listOf(q, l)) {
          const y = from.flatMap((p) => listOf(p, l)).find((z) => z.id === x.id);
          if (y) {
            shares = true;
            if (!same(x, y)) names.push(x.name);
            // lists of options add up, so one that has more is still needed
            const [a, b] = [x, y] as unknown as OptionSet[];
            if (l === 'optionSets' && a.options.some((o) => !b.options.some((z) => z.id === o.id))) whole = false;
          } else if (!free.some((p) => listOf(p, l).some((z) => same(z, x)))) whole = false;
        }
      return shares && (whole || (names.length && !behind)) ? [{ id: q.id, name: q.name, names, whole }] : [];
    });
  }
  /** Entries edited by hand here that the file has a new version of: the edit stays in front of it. */
  private edited(put: Pack[]): Edited[] {
    const { store } = this.app;
    return put.flatMap((p) => {
      const mine = store.packs.get(`homebrew-${p.edition}`);
      if (!mine || p.id === mine.id) return [];
      const old = store.packs.get(p.id);
      return PACK_LISTS.flatMap((l) =>
        listOf(mine, l).flatMap((x) => {
          const y = listOf(p, l).find((z) => z.id === x.id);
          const was = old && listOf(old, l).find((z) => z.id === x.id);
          return y && !same(x, y) && !same(was, y) ? [{ key: `${p.edition}/${l}/${x.id}`, name: x.name }] : [];
        }),
      );
    });
  }
  private dms(id: string) {
    const c = this.app.store.characters.get(id);
    return this.app.people().find((p) => p.id === c?.ownerId)?.role === 'dm';
  }

  /** One change to a game at a time. */
  private one<T>(fn: () => Promise<T>) {
    return this.app.hub.shelf.lock('library', fn);
  }
  /** Every other change to the library goes through here, so that what is connected follows. */
  async change<T>(fn: () => Promise<T>) {
    const { value, did } = await this.app.hub.change(fn);
    return { value, ...this.near(did.people, did.fights) };
  }
  /** What was rewritten only because the library changed doesn't count as changed here by hand. */
  async follow(did: Did) {
    const here = this.here();
    const next = structuredClone(this.games);
    let hit = false;
    for (const m of did.moved.filter((x) => !x.at || x.at === this.app))
      for (const g of Object.values(next))
        for (const r of Object.values(g.rows)) {
          const mark = r.part === m.part && r.to === m.id && r.mark === this.markOf(m.part, m.was);
          const now = mark && here.print(keyOf(m));
          if (now) [r.mark, hit] = [now, true];
        }
    if (!hit) return;
    await writeJson(this.file, next);
    this.games = next;
  }
  /** Notes what a file brought when only some of it was added. */
  note(raw: unknown, placed: Placed) {
    return this.one(async () => {
      const f = raw as GameFile;
      const id = gameId(f);
      const old = this.games[id];
      await this.keep(id, {
        name: String(f.name),
        made: old?.made ?? String(f.made),
        added: new Date().toISOString(),
        rows: { ...old?.rows, ...this.told(f, placed) },
        ...(old?.undo ? { undo: old.undo } : {}),
      });
    });
  }
  private told(f: GameFile, placed: Placed): Rec['rows'] {
    const here = this.here();
    return Object.fromEntries(
      rowsOf(f).flatMap((r) => {
        const to = placed.get(keyOf(r));
        const mark = to !== undefined && here.print(keyOf({ part: r.part, id: to }));
        return mark
          ? [
              [
                keyOf(r),
                {
                  part: r.part,
                  name: r.name,
                  ...(r.edition ? { edition: r.edition } : {}),
                  to,
                  src: print(pieceOf(f, r.part, r.id)),
                  mark,
                },
              ],
            ]
          : [];
      }),
    );
  }

  /** Puts everything the file has in place of what an earlier version of it left here. */
  replace(
    me: Profile,
    ticket: string,
    /** keep: rows that stay as they are here. edits: entries edited here that make way for the file's version */
    { keep = [], all = false, edits = [] }: { keep?: string[]; all?: boolean; edits?: string[] },
  ) {
    return this.one(async (): Promise<Replaced> => {
      const got = this.open.get(ticket);
      if (!got) throw no(410, 'That was too long ago. Choose the file again.');
      const { f } = got;
      // looked at again: things may have moved on since it was shown
      const plan = this.compare(f);
      const left = new Set(keep);
      const chosen = plan.rows.filter(
        (r) => (r.is === 'new' || r.is === 'changed' || (all && r.is === 'same')) && !left.has(keyOf(r)),
      );
      const gone = plan.gone.filter((r) => !left.has(keyOf(r)));
      const to = Object.fromEntries(chosen.flatMap((r) => (r.to !== undefined ? [[keyOf(r), r.to]] : [])));
      const over = chosen.filter((r) => r.to !== undefined);
      // library content: what characters still have stays, older packs that the file covers go
      const picked = only(f, new Set(chosen.map(keyOf)));
      const put = (picked.packs ?? []).flatMap(tidyPack);
      const others = put.length
        ? this.others(put, new Set([...plan.rows, ...plan.gone].filter((r) => r.part === 'packs').map((r) => r.id)))
        : [];
      const covered = others.filter((o) => o.whole && !left.has(`packs/${o.id}`)).map((o) => o.id);
      const first = others.filter((o) => left.has(`packs/${o.id}`)).map((o) => o.id);
      const then: Prospect = this.app.hub.connected.prospect(
        put,
        new Set([...gone.filter((r) => r.part === 'packs').map((r) => r.id), ...covered]),
        new Set(over.flatMap((r) => (r.part === 'characters' ? [r.to!] : []))),
      );
      if (picked.packs) picked.packs = picked.packs.map((p) => then.packs.get(p.id) ?? p);
      const kept: Kept[] = [...then.kept.values()].flat();
      const drops = this.edited(put).filter((x) => edits.includes(x.key));
      const own = [...new Set(drops.map((x) => `homebrew-${x.key.slice(0, 4)}`))];
      // everything is checked first: a broken file changes nothing
      const write = chosen.length ? this.files.prepare(picked, to, true) : async () => ({ added: 0, notes: [] });
      const back = await this.backUp(plan.id, [
        ...over.map((r) => ({ part: r.part, id: r.to! })),
        ...gone,
        ...[...covered, ...own].map((id) => ({ part: 'packs' as const, id })),
      ]);
      const old = this.games[plan.id];
      const placed: Placed = new Map();
      const finish = async (undoOnly = false) => {
        const here = this.here();
        const rows = { ...this.games[plan.id]?.rows };
        for (const r of gone)
          for (const [k, x] of Object.entries(rows))
            if (x.part === r.part && x.to === r.id) {
              // the part of a pack that stays for now is looked at again next time
              const mark = then.rest.has(r.id) && here.print(keyOf(r));
              if (mark) rows[k] = { ...x, mark };
              else delete rows[k];
            }
        await writeJson(path.join(this.dir, back.name), {
          ...back.data,
          made: chosen.flatMap((r) => {
            const at = r.to === undefined ? placed.get(keyOf(r)) : undefined;
            return at === undefined || at.startsWith('homebrew-') ? [] : [{ part: r.part, id: at }];
          }),
        });
        await this.keep(plan.id, {
          name: plan.name,
          made: undoOnly ? (old?.made ?? plan.made) : plan.made,
          added: new Date().toISOString(),
          rows: { ...rows, ...this.told(f, placed) },
          undo: { file: back.name, at: new Date().toISOString(), ...(old ? {} : { first: true }) },
        });
        await this.tidy();
      };
      const { store } = this.app;
      const { did, value, error } = await this.app.hub.connected.around(async () => {
        for (const r of over) await this.free(r.part, r.to!);
        for (const r of gone) await this.free(r.part, r.id);
        for (const r of gone) {
          const rest = r.part === 'packs' && then.rest.get(r.id);
          if (rest) await store.savePack(r.id, () => rest, true);
          else await this.drop(r.part, r.id);
        }
        const done = await write(me, placed);
        for (const id of covered) await store.savePack(id, () => then.rest.get(id) ?? null);
        for (const id of own)
          await store.savePack(id, (p) => {
            if (!p) return null;
            const next = { ...p } as Pack & Record<string, unknown>;
            for (const l of PACK_LISTS)
              if (p[l])
                (next as Record<string, unknown>)[l] = listOf(p, l).filter(
                  (x) => !drops.some((d) => d.key === `${p.edition}/${l}/${x.id}`),
                );
            return PACK_LISTS.some((l) => next[l]?.length) ? next : null;
          });
        // still the ones to use: what comes last counts
        for (const id of first) await store.savePack(id, (p) => p ?? null);
        return done;
      });
      await this.app.hub.follow(did);
      if (error || !value) {
        await finish(true);
        throw no(500, `It stopped part way: ${(error as Error).message} Press Undo to go back to how it was.`);
      }
      await finish();
      this.open.delete(ticket);
      return {
        ...value,
        removed: gone.filter((r) => !then.rest.has(r.id)).length + covered.length,
        id: plan.id,
        ...this.near(did.people, did.fights),
        kept,
      };
    });
  }

  /** Takes a whole game away again. What players have made their own stays. */
  remove(id: string) {
    return this.one(async () => {
      const g = this.games[id];
      if (!g) throw no(404, 'That game isn’t here.');
      const here = this.here();
      const shared = this.app.hub.packsElsewhere(this.app);
      const gone = Object.values(g.rows).filter(
        (r) =>
          here.has(keyOf({ part: r.part, id: r.to })) &&
          r.part !== 'settings' &&
          !r.to.startsWith('homebrew-') &&
          !(r.part === 'packs' && shared.has(r.to)) &&
          (r.part !== 'characters' || this.dms(r.to)),
      );
      const back = await this.backUp(
        id,
        gone.map((r) => ({ part: r.part, id: r.to })),
      );
      await writeJson(path.join(this.dir, back.name), back.data);
      await this.keep(id, { ...g, rows: {}, undo: { file: back.name, at: new Date().toISOString(), removed: true } });
      const { did, error } = await this.app.hub.connected.around(async () => {
        for (const r of gone) {
          await this.free(r.part, r.to);
          await this.drop(r.part, r.to);
        }
      });
      await this.app.hub.follow(did);
      if (error) throw error;
      await this.tidy();
      return { removed: gone.length };
    });
  }

  /** Back to how it was before the last change to a game. */
  undo(me: Profile, id: string) {
    return this.one(async () => {
      const g = this.games[id];
      if (!g?.undo) throw no(404, 'There is nothing to undo.');
      let b: Backup;
      try {
        b = JSON.parse(await fsp.readFile(path.join(this.dir, g.undo.file), 'utf8'));
      } catch {
        throw no(410, 'The backup is no longer there.');
      }
      const notes: string[] = [];
      const { did, error } = await this.app.hub.connected.around(() => this.restore(me, b, notes));
      await this.app.hub.follow(did);
      if (error) throw error;
      await this.keep(id, b.before);
      return { notes };
    });
  }
  private async restore(me: Profile, b: Backup, notes: string[]) {
    const here = this.here();
    for (const r of b.made)
      if (here.has(keyOf(r))) {
        await this.free(r.part, r.id);
        await this.drop(r.part, r.id);
      }
    if (b.file) {
      const { packs, ...rest } = b.file;
      for (const p of packs ?? []) await this.app.store.savePack(p.id, () => p);
      const f: GameFile = { ...rest };
      const rows = rowsOf(f);
      if (rows.length) {
        const at = this.here();
        const to = Object.fromEntries(rows.filter((r) => at.has(keyOf(r))).map((r) => [keyOf(r), r.id]));
        const write = this.files.prepare(f, to, true);
        for (const r of rows) if (at.has(keyOf(r))) await this.free(r.part, r.id);
        notes.push(...(await write(me, new Map())).notes);
      }
    }
    if (b.order) await this.app.store.arrange(b.order);
    if (Object.keys(b.shares).length) await this.app.handbook.putShares(b.shares);
    if (b.tourney) await this.app.tourney.putRaw(b.tourney);
  }

  private async backUp(id: string, list: { part: Part; id: string }[]) {
    const { handbook, tourney } = this.app;
    const keys = [...new Set(list.map(keyOf))];
    const shares = handbook.shares();
    const docs = new Set(list.filter((x) => x.part === 'docs').map((x) => x.id));
    const data: Backup = {
      before: this.games[id],
      file: keys.length ? await this.files.make('Backup', keys) : null,
      shares: Object.fromEntries(Object.entries(shares).filter(([k]) => docs.has(k))),
      ...(keys.includes('tourney/program') ? { tourney: tourney.raw() } : {}),
      order: [...this.app.store.packs.keys()],
      made: [],
    };
    await fsp.mkdir(this.dir, { recursive: true });
    return { name: `${id}-${Date.now()}.json`, data };
  }
  /** Old backups go, apart from the last few of each game and the ones that can still be undone. */
  private async tidy() {
    const used = new Set(Object.values(this.games).map((g) => g.undo?.file));
    const all = (await fsp.readdir(this.dir)).filter((x) => /-\d+\.json$/.test(x)).sort((a, b) => stamp(b) - stamp(a));
    const seen = new Map<string, number>();
    for (const x of all) {
      const g = x.replace(/-\d+\.json$/, '');
      const n = (seen.get(g) ?? 0) + 1;
      seen.set(g, n);
      if (n > 5 && !used.has(x)) await fsp.rm(path.join(this.dir, x), { force: true });
    }
  }
  /** Ends what is under way, so that it can be replaced or taken away. */
  private async free(part: Part, id: string) {
    if (part === 'encounters') await this.app.table.release(id);
    if (part === 'tourney' && this.app.tourney.running) await this.app.tourney.shut();
  }
  private async drop(part: Part, id: string) {
    const { store, table, kits, handbook, tourney, stage, posts, supplies } = this.app;
    switch (part) {
      case 'packs':
        return store.savePack(id, () => null);
      case 'characters':
        return store.deleteCharacter(id);
      case 'encounters':
        return table.drop(id);
      case 'supplies':
        return supplies.drop(id);
      case 'kits': {
        const x = kits.list().find((k) => k.kit.name === id);
        return void (x && (await kits.remove(x.id)));
      }
      case 'docs':
        return handbook.drop([id]);
      case 'tourney':
        return tourney.empty();
      case 'scenes':
        return stage.drop(id);
      case 'kept':
        return posts.drop(id);
    }
  }
}
/** What came of replacing a game. */
export type Replaced = Added & {
  removed: number;
  id: string;
  people: Touch[];
  fights: string[];
  elsewhere?: number;
  kept: Kept[];
};
const stamp = (x: string) => Number(/-(\d+)\.json$/.exec(x)![1]);
