/** Puts a game into one file, and adds what is in such a file to this app. */
import { z } from 'zod';
import { asCopy } from '../shared/craft.ts';
import { checkCharacter, checkEncounter, checkPack, checkSupply } from '../shared/schema.ts';
import {
  ALL_PARTS,
  docId,
  type EncounterFile,
  type GameFile,
  keyOf,
  only,
  type Part,
  type Row,
  rowsOf,
  type State,
} from '../shared/game.ts';
import { kitSchema } from '../shared/kits.ts';
import { PACK_LISTS, type Character, type Pack, type Profile } from '../shared/types.ts';
import { no } from './http.ts';
import type { App } from './campaign.ts';
import { newId } from './shelf.ts';

const SAFE = /^[A-Za-z0-9-]{1,80}$/;
export const LARGEST = 300_000_000;

const row = z.object({
  part: z.enum(ALL_PARTS as [Part, ...Part[]]),
  id: z.string().max(300),
  name: z.string().max(9000),
  edition: z.enum(['2014', '2024']).optional(),
});
export function checkRows(raw: unknown): Row[] {
  const r = z.array(row).max(5000).safeParse(raw);
  if (!r.success) throw no(400, 'That list couldn’t be read.');
  return r.data;
}

/** Where each row of a file ended up here, by its key. */
export type Placed = Map<string, string>;
export interface Added {
  added: number;
  notes: string[];
}

export class GameFiles {
  private app: App;
  constructor(app: App) {
    this.app = app;
  }

  /** Everything here, without the pictures. */
  here(): GameFile {
    const { store, people, table, kits, handbook, tourney, stage, posts, supplies } = this.app;
    const characters = [...store.characters.values()].map(({ campaign: _, ...c }): Character => c);
    return {
      format: 'loreforge.game',
      version: 1,
      name: '',
      made: new Date().toISOString(),
      people: Object.fromEntries(people().map((p) => [p.id, p.name])),
      packs: [...store.packs.values()],
      characters,
      encounters: [...store.encounters.values()],
      supplies: supplies.list().map((s) => ({ ...s, open: false, who: [], taken: {}, log: [] })),
      kits: kits.list().map((x) => x.kit),
      docs: handbook.all(),
      tourney: tourney.program().trials.length ? tourney.program() : undefined,
      scenes: stage.scenes(),
      kept: posts.kept(),
      settings: { table: table.settings, tools: posts.switches },
    };
  }
  list(): (Row & { synced?: boolean })[] {
    const books = new Set([...this.app.store.packs.values()].filter((p) => p.synced).map((p) => p.id));
    return rowsOf({ ...this.here(), pictures: this.app.handbook.names() }).map((r) =>
      r.part === 'packs' && books.has(r.id) ? { ...r, synced: true } : r,
    );
  }
  async make(name: string, picks: string[]): Promise<GameFile> {
    const { pictures, handbook, stage, posts } = this.app;
    const f = only({ ...this.here(), pictures: handbook.names() }, new Set(picks));
    if (!rowsOf(f).length) throw no(400, 'Tick something to put in the file first.');
    f.name = name.trim().slice(0, 200) || 'My game';
    const owners = new Set(f.characters?.map((c) => c.ownerId));
    f.people = Object.fromEntries(Object.entries(f.people ?? {}).filter(([k]) => owners.has(k)));
    let size = 0;
    const put = (b: Buffer) => {
      size += b.length * 1.34;
      if (size > LARGEST * 0.9) throw no(413, 'That is too much for one file. Make several, with fewer maps in each.');
      return b.toString('base64');
    };
    for (const e of f.encounters ?? []) {
      const p = e.map?.image;
      if (!p || !pictures.has(p.id, 'squares')) continue;
      e.picture = { squares: put(await pictures.squares(p.id)) };
      if (pictures.has(p.source, 'source')) e.picture.source = put((await pictures.source(p.source)).body);
    }
    for (const [k, x] of Object.entries(f.pictures ?? {})) f.pictures![k] = put(await handbook.file_(x));
    for (const s of f.scenes ?? []) {
      if (s.image) s.picture = put(await stage.file_(s.image));
      delete s.image;
    }
    for (const p of f.kept ?? []) {
      const x = await posts.pictureOf(p.id);
      if (x) p.picture = put(x);
    }
    return f;
  }

  /** What each row would replace here. The same id counts first, then the same name for the same rules. */
  match(rows: Row[]): Record<string, State> {
    const { store, table, kits, handbook, tourney, stage, posts, supplies } = this.app;
    const out: Record<string, State> = {};
    const have: Record<Part, { id: string; name: string; edition?: string }[]> = {
      packs: [],
      characters: [...store.characters.values()],
      encounters: [...store.encounters.values()],
      supplies: supplies.list(),
      kits: kits.list().map((x) => ({ id: x.kit.name, name: x.kit.name })),
      docs: handbook.all().map((d) => ({ id: docId(d), name: d.title })),
      tourney: tourney.program().trials.length ? [{ id: 'program', name: '' }] : [],
      scenes: stage.scenes(),
      kept: posts.kept().map((p) => ({ id: p.id, name: p.title || p.text })),
      settings: table.usual && posts.usual ? [] : [{ id: 'table', name: '' }],
    };
    for (const part of ALL_PARTS) {
      const mine = rows.filter((r) => r.part === part);
      const taken = new Set<string>();
      const claim = (r: Row, x: { id: string } | undefined) => {
        if (!x || taken.has(x.id)) return;
        taken.add(x.id);
        out[keyOf(r)] = { to: x.id };
      };
      const fits = (r: Row, x: { edition?: string }) => !r.edition || r.edition === x.edition;
      for (const r of mine)
        claim(
          r,
          have[part].find((x) => x.id === r.id && fits(r, x)),
        );
      for (const r of mine)
        if (!out[keyOf(r)])
          claim(
            r,
            have[part].find((x) => !taken.has(x.id) && !!x.name && x.name === r.name && fits(r, x)),
          );
    }
    for (const r of rows) {
      const k = keyOf(r);
      const to = out[k]?.to;
      if (r.part === 'encounters' && to && table.busy(to))
        out[k] = { to, busy: 'In use here right now. End the fight and stop showing it first.' };
      if (r.part === 'tourney' && to && tourney.running)
        out[k] = { to, busy: 'A tournament is open for players here. Close it first.' };
      if (r.part !== 'packs') continue;
      const old = store.packs.get(r.id);
      if (store.builtin.some((p) => p.id === r.id)) out[k] = { busy: 'Built in, so it’s already here.' };
      else if (old && old.edition !== r.edition)
        out[k] = { busy: `A pack with this id is here for the ${old.edition} rules.` };
      else if (old) out[k] = { to: old.id, ...(old.id.startsWith('homebrew-') ? { adds: true } : {}) };
    }
    return out;
  }

  /**
   * Adds what is in the file. `to` says what each row takes the place of, as `match` told; the rest is new.
   * Everything is checked before anything is written.
   */
  async add(me: Profile, raw: unknown, to: Record<string, string>): Promise<Added> {
    return this.prepare(raw, to)(me, new Map());
  }
  /**
   * The checks of `add`, giving back what writes it all. `placed` is filled in as it goes, so that a write that fails
   * half way can still be taken back. With `later`, what is in use may still be freed before writing.
   */
  prepare(raw: unknown, to: Record<string, string>, later = false): (me: Profile, placed: Placed) => Promise<Added> {
    const f = raw as GameFile;
    if (f?.format !== 'loreforge.game' || f.version !== 1) throw no(400, 'That isn’t a game file from this app.');
    const { hub, store, pictures, table, kits, handbook, tourney, stage, posts, supplies } = this.app;
    const named = <T>(what: string, fn: () => T): T => {
      try {
        return fn();
      } catch (e) {
        throw no(400, `${what} can’t be added, so nothing was: ${(e as Error).message}`);
      }
    };
    const list = <T>(l: T[] | undefined): T[] => (Array.isArray(l) ? l : []);
    let rows: Row[] = [];
    named('This file', () => (rows = rowsOf(f)));
    if (!rows.length) throw no(400, 'There is nothing ticked.');
    const goes = (part: Part, id: string) => {
      const k = keyOf({ part, id });
      return Object.hasOwn(to, k) ? String(to[k]) : undefined;
    };
    const states = this.match(rows);
    for (const r of rows)
      if (states[keyOf(r)]?.busy && !(later && states[keyOf(r)].to))
        throw no(409, `${r.name}: ${states[keyOf(r)].busy}`);

    // ---- check
    const packs = list(f.packs).map((p) => named(p.name, () => checkPack(p)));
    const characters = list(f.characters).map((c) => named(c.name, () => checkCharacter(c)));
    const encounters = list(f.encounters).map(({ picture, ...e }: EncounterFile) =>
      named(e.name, () => ({
        e: checkEncounter(e),
        squares: picture && Buffer.from(String(picture.squares), 'base64'),
        source: picture?.source ? Buffer.from(String(picture.source), 'base64') : undefined,
      })),
    );
    for (const x of encounters) {
      const at = goes('encounters', x.e.id);
      if (at && !later && table.busy(at)) throw no(409, `${x.e.name} is in use here right now.`);
      named(x.e.name, () => x.squares && pictures.checkSquares(x.squares));
      named(x.e.name, () => x.source && pictures.check(x.source));
    }
    const shops = list(f.supplies).map((s) => named(s.name, () => checkSupply(s)));
    const parts = list(f.kits).map((k) =>
      named(k.name, () => {
        const r = kitSchema.safeParse(k);
        if (!r.success) throw no(400, 'it isn’t a parts list from this app.');
        return r.data;
      }),
    );
    const docs = list(f.docs).map((d) => named(d.title, () => handbook.checkDoc(d)));
    const shown = Object.entries(f.pictures ?? {}).map(([k, v]) => {
      const b = Buffer.from(String(v), 'base64');
      named(`The picture ${k}`, () => pictures.check(b));
      return [k, b] as const;
    });
    const scenes = list(f.scenes).map((s) => named(s.name, () => stage.checkScene(s)));
    const kept = list(f.kept).map((p) => named(p.title || 'A message kept for later', () => posts.checkKept(p)));
    /** more than content: a game, whose new packs are for this campaign only */
    const whole = rows.some((r) => r.part !== 'packs');
    const program = f.tourney && named('The tournament', () => tourney.checkProgram(f.tourney));
    const settings = f.settings && named('The settings', () => table.checkSettings(f.settings!.table));

    // ---- write, in the order things point to each other
    return async (me, placed) => {
      const put = (part: Part, id: string, at: string) => placed.set(keyOf({ part, id }), at);
      const notes: string[] = [];
      const fresh = packs.filter((p) => !store.packs.has(p.id) && !p.id.startsWith('homebrew-')).map((p) => p.id);
      for (const p of packs) {
        await store.copyToTrash('packs', p.id);
        await store.savePack(p.id, (old) => {
          if (!old || !p.id.startsWith('homebrew-')) return { ...p, addedBy: me.id };
          const next = { ...old } as Pack & Record<string, unknown>;
          for (const l of PACK_LISTS) {
            const mine = (p[l] ?? []) as { id: string }[];
            if (!mine.length) continue;
            const ids = new Set(mine.map((x) => x.id));
            (next as Record<string, unknown>)[l] = [
              ...((old[l] ?? []) as { id: string }[]).filter((x) => !ids.has(x.id)),
              ...mine,
            ];
          }
          return next;
        });
        put('packs', p.id, p.id);
      }
      if (whole) await hub.keepTo(this.app, fresh);
      /** where a character of the file is found here */
      const who = new Map<string, string>();
      for (const [k, v] of Object.entries(to))
        if (k.startsWith('characters/') && store.characters.has(String(v))) who.set(k.slice(11), String(v));
      const people = this.app.people();
      const owner = (c: Character) => {
        const name = String(f.people?.[c.ownerId] ?? '').toLowerCase();
        const same = people.find((p) => p.id === c.ownerId && p.name.toLowerCase() === name);
        if (same) return same.id;
        return (people.find((p) => p.name.toLowerCase() === name) ?? me).id;
      };
      const lost = new Set<string>();
      for (const c of characters) {
        const at = goes('characters', c.id);
        const old = at ? store.characters.get(at) : undefined;
        if (old && old.edition === c.edition) {
          await store.copyToTrash('characters', old.id);
          await store.changeCharacter(old.id, (now) => ({
            ...c,
            id: now.id,
            ownerId: now.ownerId,
            campaign: now.campaign,
            created: now.created,
          }));
          put('characters', c.id, old.id);
          continue;
        }
        const id = SAFE.test(c.id) && c.id.length > 5 && !hub.shelf.characters.has(c.id) ? c.id : newId();
        const by = owner(c);
        const name = f.people?.[c.ownerId];
        if (name && by === me.id && name.toLowerCase() !== me.name.toLowerCase()) lost.add(name);
        await store.saveCharacter({ ...(id === c.id ? c : asCopy(c, id)), ownerId: by }, true);
        who.set(c.id, id);
        put('characters', c.id, id);
      }
      if (lost.size)
        notes.push(
          `No profile here is called ${[...lost].join(' or ')}, so their characters are yours for now. You can hand them over on each character’s details page.`,
        );
      /** where each shop went, for the maps it stands on */
      const shop = new Map<string, string>();
      for (const s of shops) {
        const at = await supplies.take(s, goes('supplies', s.id));
        shop.set(s.id, at);
        put('supplies', s.id, at);
      }
      let missing = 0;
      for (const x of encounters) {
        let { e } = x;
        if (e.map?.image) {
          let image: typeof e.map.image | undefined;
          if (x.squares) {
            image = { ...e.map.image, id: newId() };
            await pictures.addSquares(image.id, x.squares);
            if (x.source) {
              image.source = newId();
              await pictures.addSource(image.source, x.source);
            }
          }
          e = { ...e, map: { ...e.map, image } };
        }
        if (e.map?.things?.some((t) => t.supply))
          e = {
            ...e,
            map: {
              ...e.map,
              things: e.map.things.map((t) => (t.supply ? { ...t, supply: shop.get(t.supply) ?? t.supply } : t)),
            },
          };
        const combatants = e.combatants.flatMap((c) => {
          if (!c.character) return [c];
          const at = who.get(c.character) ?? c.character;
          if (store.characters.get(at)?.edition === e.edition) return [{ ...c, character: at }];
          missing++;
          return [];
        });
        put('encounters', e.id, await table.bring({ ...e, combatants }, goes('encounters', e.id)));
      }
      if (missing)
        notes.push(
          `${missing === 1 ? 'One character isn’t' : `${missing} characters aren’t`} here, so ${missing === 1 ? 'they were' : 'they were all'} left out of the encounters.`,
        );
      for (const k of parts) {
        await kits.add(k);
        put('kits', k.name, k.name);
      }
      for (const [k, b] of shown) await handbook.addPicture(k, b);
      if (docs.length) await handbook.take(docs, (d) => goes('docs', docId(d)));
      for (const d of docs) put('docs', docId(d), docId(d));
      if (program) {
        await tourney.take(program);
        put('tourney', 'program', 'program');
      }
      for (const s of scenes) put('scenes', s.scene.id, await stage.take(s, goes('scenes', s.scene.id)));
      for (const p of kept) put('kept', p.id, await posts.take(p, goes('kept', p.id)));
      if (settings) {
        await table.putSettings(settings);
        await posts.setSwitches(f.settings!.tools);
        put('settings', 'table', 'table');
      }
      return { added: rows.length, notes };
    };
  }
}
