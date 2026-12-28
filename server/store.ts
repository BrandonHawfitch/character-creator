/** Plain JSON files on disk. Every write goes to a temporary file first, so a power cut can't leave half a character. */
import { randomBytes, createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { mergePacks } from '../shared/engine.ts';
import type { Encounter } from '../shared/fight/index.ts';
import { checkCharacter, checkEncounter, checkPack } from '../shared/schema.ts';
import { EDITIONS, type Character, type Content, type Edition, type Pack } from '../shared/types.ts';
import { HttpError } from './http.ts';

export const newId = () => randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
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

/** What was added last counts, and a DM's own edits always do. */
const rank = (p: Pack) => (p.id.startsWith('homebrew-') ? 1 : 0);
export class Store {
  dir: string;
  characters = new Map<string, Character>();
  packs = new Map<string, Pack>();
  /** the library changed */ onPacks: () => void = () => {};
  encounters = new Map<string, Encounter>();
  /** told about every saved character */
  onCharacter: (c: Character) => void = () => {};
  builtin: Pack[] = [];
  problems: string[] = [];
  private queue = new Map<string, Promise<unknown>>();
  private cache = new Map<Edition, { packs: string; tag: string; open: string; openTag: string; content: Content }>();

  constructor(dir: string, contentDir: string) {
    this.dir = dir;
    for (const d of ['characters', 'packs', 'encounters', 'trash'])
      fs.mkdirSync(path.join(dir, d), { recursive: true });
    for (const y of EDITIONS)
      this.builtin.push(JSON.parse(fs.readFileSync(path.join(contentDir, `srd-${y}.json`), 'utf8')));
    const load = <T extends { id: string }>(sub: string, check: (d: unknown) => T, into: Map<string, T>) => {
      // oldest first: where two packs have the same entry, the one that came last counts (see packsFor)
      const age = (f: string) => fs.statSync(path.join(dir, sub, f)).mtimeMs;
      const found = fs.readdirSync(path.join(dir, sub)).filter((f) => f.endsWith('.json'));
      const files =
        sub === 'packs' ? found.map((f) => ({ f, at: age(f) })).sort((a, b) => a.at - b.at) : found.map((f) => ({ f }));
      for (const { f } of files) {
        // a file edited by hand may be broken: say so and leave it alone
        try {
          const x = check(JSON.parse(fs.readFileSync(path.join(dir, sub, f), 'utf8')));
          if (`${x.id}.json` !== f) throw new Error(`its id is "${x.id}", which doesn’t match the file name`);
          into.set(x.id, x);
        } catch (e) {
          this.problems.push(`${sub}/${f} was skipped: ${(e as Error).message}`);
        }
      }
    };
    load('characters', checkCharacter, this.characters);
    load('packs', checkPack, this.packs);
    load('encounters', checkEncounter, this.encounters);
  }

  /** One change at a time per file. */
  lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.queue.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => undefined);
    this.queue.set(key, tail);
    void tail.then(() => {
      if (this.queue.get(key) === tail) this.queue.delete(key);
    });
    return run;
  }
  private file(sub: string, id: string) {
    if (!SAFE.test(id)) throw new HttpError(400, 'Bad id.');
    return path.join(this.dir, sub, `${id}.json`);
  }
  private async trash(sub: string, id: string) {
    await fsp.rename(this.file(sub, id), path.join(this.dir, 'trash', `${sub}-${id}-${Date.now()}.json`));
  }
  /** Before something is replaced by what is in a file: the old one can still be brought back. */
  async copyToTrash(sub: 'characters' | 'packs' | 'encounters', id: string) {
    if (this[sub].has(id))
      await fsp.copyFile(this.file(sub, id), path.join(this.dir, 'trash', `${sub}-${id}-${Date.now()}.json`));
  }

  saveCharacter(c: Character, isNew = false): Promise<Character> {
    return this.lock(`c/${c.id}`, async () => {
      const have = this.characters.get(c.id);
      if (!isNew) {
        if (!have) throw new HttpError(404, 'That character no longer exists.');
        if (have.rev !== c.rev)
          throw new HttpError(409, 'This character was changed on another device.', { current: have });
      }
      const next = { ...c, rev: isNew ? 1 : c.rev + 1, updated: new Date().toISOString() };
      await writeJson(this.file('characters', c.id), next);
      this.characters.set(c.id, next);
      this.onCharacter(next);
      return next;
    });
  }
  /** A change made by the server itself, on top of whatever is there now. */
  changeCharacter(id: string, f: (c: Character) => Character): Promise<{ before: Character; after: Character } | null> {
    return this.lock(`c/${id}`, async () => {
      const before = this.characters.get(id);
      if (!before) return null;
      const changed = f(before);
      if (changed === before) return null;
      const after = checkCharacter({ ...changed, rev: before.rev + 1, updated: new Date().toISOString() });
      await writeJson(this.file('characters', id), after);
      this.characters.set(id, after);
      this.onCharacter(after);
      return { before, after };
    });
  }
  /** Call inside lock(`f/${id}`). */
  async putEncounter(e: Encounter, soon = false): Promise<Encounter> {
    const next = checkEncounter({ ...e, rev: e.rev + 1, updated: new Date().toISOString() });
    if (!soon) {
      await this.writeEncounter(next);
      this.encounters.set(e.id, next);
      return next;
    }
    // steps on the map come quickly, and a memory card is slow: these are written together a moment later
    this.encounters.set(e.id, next);
    if (!this.late.has(e.id))
      this.late.set(
        e.id,
        setTimeout(() => {
          void this.writeLate(e.id).catch((x) => console.error(x));
        }, 1000),
      );
    return next;
  }
  private late = new Map<string, ReturnType<typeof setTimeout>>();
  private writeEncounter(e: Encounter) {
    clearTimeout(this.late.get(e.id));
    this.late.delete(e.id);
    return this.lock(`w/${e.id}`, () => writeJson(this.file('encounters', e.id), e, false));
  }
  private async writeLate(id: string) {
    const e = this.encounters.get(id);
    if (e) await this.writeEncounter(e);
    else this.late.delete(id);
  }
  /** Before stopping: whatever is still waiting to be written. */
  async flush() {
    await Promise.all([...this.late.keys()].map((id) => this.writeLate(id)));
  }
  async dropEncounter(id: string) {
    clearTimeout(this.late.get(id));
    this.late.delete(id);
    await this.lock(`w/${id}`, async () => undefined);
    await this.trash('encounters', id);
    this.encounters.delete(id);
  }
  deleteCharacter(id: string) {
    return this.lock(`c/${id}`, async () => {
      if (!this.characters.has(id)) throw new HttpError(404, 'That character no longer exists.');
      await this.trash('characters', id);
      this.characters.delete(id);
    });
  }

  /** `still`: it keeps its place, so that it doesn't outrank packs that were added later. */
  savePack(id: string, change: (have: Pack | undefined) => Pack | null, still = false) {
    return this.lock(`p/${id}`, async () => {
      const next = change(this.packs.get(id));
      if (next === null) {
        if (this.packs.has(id)) {
          await this.trash('packs', id);
          this.packs.delete(id);
          this.onPacks();
        }
      } else {
        const ok = checkPack(next);
        const at = still && this.packs.has(id) && (await fsp.stat(this.file('packs', id))).mtime;
        await writeJson(this.file('packs', id), ok);
        if (at) await fsp.utimes(this.file('packs', id), at, at);
        // to the end, as it will be after a restart
        else this.packs.delete(id);
        this.packs.set(id, ok);
        this.onPacks();
      }
      this.cache.clear();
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
      this.cache.clear();
    });
  }
  packsFor(edition: Edition, packs: Iterable<Pack> = this.packs.values()) {
    return [...this.builtin, ...packs].filter((p) => p.edition === edition).sort((a, b) => rank(a) - rank(b));
  }
  content(edition: Edition) {
    let hit = this.cache.get(edition);
    if (!hit) {
      const list = this.packsFor(edition);
      const tagOf = (s: string) => `"${createHash('sha1').update(s).digest('base64url')}"`;
      const packs = JSON.stringify(list);
      const open = JSON.stringify(list.map(withoutMonsters));
      hit = { packs, tag: tagOf(packs), open, openTag: tagOf(open), content: mergePacks(edition, list) };
      this.cache.set(edition, hit);
    }
    return hit;
  }
}
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
