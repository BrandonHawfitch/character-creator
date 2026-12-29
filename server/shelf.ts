/**
 * What every campaign shares: the characters, the library, and writing files safely. Each write goes to a temporary
 * file first, so a power cut can't leave half a character.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { mergePacks } from '../shared/engine.ts';
import { echoes } from '../shared/craft.ts';
import { checkCharacter, checkPack } from '../shared/schema.ts';
import { EDITIONS, type Character, type Content, type Edition, type Pack } from '../shared/types.ts';
import type { Assets } from './assets.ts';
import { HttpError } from './http.ts';

export const newId = () => randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SAFE = /^[A-Za-z0-9-]{1,80}$/;

export async function writeJson(file: string, value: unknown, pretty = true) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const h = await fsp.open(tmp, 'w');
  try {
    await h.writeFile(JSON.stringify(value, null, pretty ? 2 : undefined));
    await h.sync();
  } finally {
    await h.close();
  }
  // Windows briefly locks files that a virus scanner is reading
  for (let i = 0; ; i++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      if (i >= 5) {
        await fsp.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 40 * (i + 1)));
    }
  }
}

/** What players may have: everything but the monsters. */
export const withoutMonsters = ({ monsters, ...p }: Pack): Pack => p;

/** One change at a time for each name. */
export class Locks {
  private queue = new Map<string, Promise<unknown>>();
  lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.queue.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => undefined);
    this.queue.set(key, tail);
    void tail.then(() => {
      if (this.queue.get(key) === tail) this.queue.delete(key);
    });
    return run;
  }
}

/** Folders of JSON files, one for each thing, with a trash folder beside them. */
export class Files extends Locks {
  dir: string;
  problems: string[] = [];
  constructor(dir: string, folders: string[]) {
    super();
    this.dir = dir;
    for (const d of [...folders, 'trash']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  }
  protected load<T extends { id: string }>(
    sub: string,
    check: (d: unknown) => T,
    into: Map<string, T>,
    { byAge = false }: { byAge?: boolean } = {},
  ) {
    const files = fs.readdirSync(path.join(this.dir, sub)).filter((f) => f.endsWith('.json'));
    if (byAge) {
      const at = new Map(files.map((f) => [f, fs.statSync(path.join(this.dir, sub, f)).mtimeMs]));
      files.sort((a, b) => at.get(a)! - at.get(b)!);
    }
    for (const f of files) {
      // a file edited by hand may be broken: say so and leave it alone
      try {
        const x = check(JSON.parse(fs.readFileSync(path.join(this.dir, sub, f), 'utf8')));
        if (`${x.id}.json` !== f) throw new Error(`its id is "${x.id}", which doesn’t match the file name`);
        into.set(x.id, x);
      } catch (e) {
        this.problems.push(`${sub}/${f} was skipped: ${(e as Error).message}`);
      }
    }
  }
  file(sub: string, id: string) {
    if (!SAFE.test(id)) throw new HttpError(400, 'Bad id.');
    return path.join(this.dir, sub, `${id}.json`);
  }
  async trash(sub: string, id: string) {
    await fsp.rename(this.file(sub, id), path.join(this.dir, 'trash', `${sub}-${id}-${Date.now()}.json`));
  }
  /** Before something is replaced: the old one can still be brought back. */
  async copyToTrash(sub: string, id: string) {
    const from = this.file(sub, id);
    if (fs.existsSync(from)) await fsp.copyFile(from, path.join(this.dir, 'trash', `${sub}-${id}-${Date.now()}.json`));
  }
}

/** A character in the trash. */
export interface Binned {
  file: string;
  at: number;
  c: Character;
}
interface Merged {
  packs: string;
  tag: string;
  /** the same without monsters */ open: string;
  openTag: string;
  content: Content;
}
const NONE: ReadonlySet<string> = new Set();

/** What was added last counts, and a DM's own edits always do. */
const rank = (p: Pack) => (p.id.startsWith('homebrew-') ? 1 : 0);

export class Shelf extends Files {
  characters = new Map<string, Character>();
  packs = new Map<string, Pack>();
  builtin: Pack[] = [];
  /** told about every change to the library */
  readonly libraryChanged = new Set<() => void>();
  /** told about every character that was saved, moved (`was` is where it had been) or deleted (`now` is undefined) */
  readonly characterChanged = new Set<(now: Character | undefined, was: Character | undefined) => void>();
  private cache = new Map<string, Merged>();

  constructor(dir: string, assets: Assets) {
    super(dir, ['characters', 'packs']);
    for (const y of EDITIONS) {
      const free = assets(`content/srd-${y}.json`);
      if (!free) throw new Error(`The built-in ${y} rules are missing. Run: npm run content`);
      this.builtin.push(JSON.parse(free.toString('utf8')));
    }
    this.load('characters', checkCharacter, this.characters);
    // oldest first: where two packs have the same entry, the one that came last counts (see packsFor)
    this.load('packs', checkPack, this.packs, { byAge: true });
  }

  // ---- characters
  private async put(c: Character) {
    const was = this.characters.get(c.id);
    await writeJson(this.file('characters', c.id), c);
    this.characters.set(c.id, c);
    for (const f of this.characterChanged) f(c, was);
    return c;
  }
  async saveCharacter(c: Character, isNew = false): Promise<Character> {
    const was = isNew ? undefined : this.characters.get(c.id);
    const now = await this.lock(`c/${c.id}`, async () => {
      const have = this.characters.get(c.id);
      if (!isNew) {
        if (!have) throw new HttpError(404, 'That character no longer exists.');
        if (have.rev !== c.rev)
          throw new HttpError(409, 'This character was changed on another device.', { current: have });
      }
      return this.put({ ...c, rev: isNew ? 1 : c.rev + 1, updated: new Date().toISOString() });
    });
    if (was) await this.echo(was, now);
    return now;
  }
  /** Magic somebody put into another character's things ends for both. */
  private async echo(was: Character, now: Character) {
    for (const e of echoes(was, now)) await this.changeCharacter(e.id, e.change, false, true);
  }
  /** A change made by the server itself, on top of whatever is there now. `still`: it doesn't count as being worked on. */
  async changeCharacter(
    id: string,
    f: (c: Character) => Character,
    still = false,
    quiet = false,
  ): Promise<{ before: Character; after: Character } | null> {
    const r = await this.lock(`c/${id}`, async () => {
      const before = this.characters.get(id);
      if (!before) return null;
      const changed = f(before);
      if (changed === before) return null;
      const updated = still ? before.updated : new Date().toISOString();
      return { before, after: await this.put(checkCharacter({ ...changed, rev: before.rev + 1, updated })) };
    });
    if (r && !quiet) await this.echo(r.before, r.after);
    return r;
  }
  deleteCharacter(id: string) {
    return this.lock(`c/${id}`, async () => {
      const was = this.characters.get(id);
      if (!was) throw new HttpError(404, 'That character no longer exists.');
      await this.trash('characters', id);
      this.characters.delete(id);
      for (const f of this.characterChanged) f(undefined, was);
    });
  }
  /** Deleted characters, the last one first, each as it was when it went. */
  async binned(mine: (c: Character) => boolean): Promise<Binned[]> {
    const out = new Map<string, Binned>();
    for (const file of await fsp.readdir(path.join(this.dir, 'trash'))) {
      const m = /^characters-(.+)-(\d+)\.json$/.exec(file);
      if (!m || this.characters.has(m[1]) || (out.get(m[1])?.at ?? 0) > Number(m[2])) continue;
      try {
        const c = checkCharacter(JSON.parse(await fsp.readFile(path.join(this.dir, 'trash', file), 'utf8')));
        if (mine(c)) out.set(m[1], { file, at: Number(m[2]), c });
      } catch {
        /* a damaged one can't be brought back */
      }
    }
    return [...out.values()].sort((a, b) => b.at - a.at);
  }
  async unbin(b: Binned, change: (c: Character) => Character) {
    const c = await this.saveCharacter(change(b.c), true);
    await fsp.rm(path.join(this.dir, 'trash', b.file), { force: true });
    return c;
  }

  // ---- the library
  private news() {
    this.cache.clear();
    for (const f of this.libraryChanged) f();
  }
  /** `still`: it keeps its place, so that it doesn't outrank packs that were added later. */
  savePack(id: string, change: (have: Pack | undefined) => Pack | null, still = false) {
    return this.lock(`p/${id}`, async () => {
      const next = change(this.packs.get(id));
      if (next === null) {
        if (!this.packs.has(id)) return;
        await this.trash('packs', id);
        this.packs.delete(id);
        return this.news();
      }
      const ok = checkPack(next);
      const at = still && this.packs.has(id) && (await fsp.stat(this.file('packs', id))).mtime;
      await writeJson(this.file('packs', id), ok);
      if (at) await fsp.utimes(this.file('packs', id), at, at);
      // to the end, as it will be after a restart
      else this.packs.delete(id);
      this.packs.set(id, ok);
      this.news();
    });
  }
  /** Puts packs back in an earlier order. Those it doesn't name come first. */
  arrange(order: string[]) {
    return this.lock('packs', async () => {
      const all = [...this.packs.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const now = Date.now();
      for (const [i, id] of all.entries()) {
        const at = new Date(now - (all.length - i) * 1000);
        await fsp.utimes(this.file('packs', id), at, at);
      }
      this.packs = new Map(all.map((id) => [id, this.packs.get(id)!]));
      this.news();
    });
  }
  packsFor(edition: Edition, packs: Iterable<Pack> = this.packs.values()) {
    return [...this.builtin, ...packs].filter((p) => p.edition === edition).sort((a, b) => rank(a) - rank(b));
  }
  /** Everything for an edition put together, apart from packs that are switched off. */
  content(edition: Edition, off: ReadonlySet<string> = NONE): Merged {
    const without = [...off].filter((id) => this.packs.get(id)?.edition === edition).sort();
    const key = [edition, ...without].join(' ');
    let hit = this.cache.get(key);
    if (!hit) {
      const list = this.packsFor(edition).filter((p) => !without.includes(p.id));
      const tagOf = (s: string) => `"${createHash('sha1').update(s).digest('base64url')}"`;
      const packs = JSON.stringify(list);
      const open = JSON.stringify(list.map(withoutMonsters));
      hit = { packs, tag: tagOf(packs), open, openTag: tagOf(open), content: mergePacks(edition, list) };
      // a few combinations at most are in use at once
      if (this.cache.size >= 8) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, hit);
    }
    return hit;
  }
}
