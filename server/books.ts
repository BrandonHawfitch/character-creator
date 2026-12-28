/** Whole books from Open5e, for the DM workshop: what there is, and a sync that runs in the background. */
import {
  convertBook,
  coreParent,
  mergeSync,
  O5E_KINDS,
  packIdOf,
  type O5eData,
  type O5eDocument,
  type O5eKind,
} from '../shared/import/open5e.ts';
import { mergePacks } from '../shared/engine.ts';
import { PACK_LISTS, type Pack } from '../shared/types.ts';
import { slug } from '../shared/util.ts';
import { fetchPage } from './fetch-page.ts';
import { HttpError } from './http.ts';
import type { Store } from './store.ts';

type Any = Record<string, any>;
export type Fetcher = (address: string) => Promise<{ text: string }>;
const API = 'https://api.open5e.com';
const KINDS = Object.keys(O5E_KINDS) as O5eKind[];
const DAY = 24 * 60 * 60 * 1000;
/** What the older API calls the books whose class lists or monster actions the newer one has lost. */
const OLDER: Record<string, string> = {
  deepm: 'dmag',
  deepmx: 'dmag-e',
  kp: 'kp',
  toh: 'toh',
  wz: 'warlock',
  'a5e-ag': 'a5e',
  open5e: 'o5e',
  tob: 'tob',
  tob2: 'tob2',
  tob3: 'tob3',
  ccdx: 'cc',
  'tob-2023': 'tob-2023',
  'a5e-mm': 'menagerie',
  bfrd: 'blackflag',
};

export interface Book {
  key: string;
  name: string;
  publisher: string;
  about?: string;
  url?: string;
  license: string;
  year?: number;
  /** made for a close relative of the 2014 rules */ variant?: string;
  counts: Partial<Record<O5eKind, number>>;
  synced?: { at: string; entries: number };
}
interface BookResult {
  key: string;
  name: string;
  ok: boolean;
  text: string;
  notes: string[];
}
export interface BookJob {
  running: boolean;
  done: number;
  total: number;
  now: string;
  results: BookResult[];
}

export class Books {
  private store: Store;
  private get: Fetcher;
  private known: { at: number; books: Book[]; docs: Map<string, O5eDocument> } | null = null;
  private asking: Promise<void> | null = null;
  private job: BookJob | null = null;
  /** how changes to the library are made, so that what is connected follows */
  change: (fn: () => Promise<unknown>) => Promise<unknown> = (fn) => fn();
  constructor(store: Store, get: Fetcher = fetchPage) {
    this.store = store;
    this.get = get;
  }

  private async json(path: string): Promise<Any> {
    for (let i = 0; ; i++) {
      try {
        return JSON.parse((await this.get(`${API}${path}`)).text);
      } catch (e) {
        if (i >= 2)
          throw new HttpError(
            502,
            `Open5e couldn’t be read: ${e instanceof SyntaxError ? 'it sent something unexpected.' : (e as Error).message.replace(/ You can paste.*$/, '')}`,
          );
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
  }
  private async all(path: string): Promise<Any[]> {
    const out: Any[] = [];
    for (let page = 1; page < 60; page++) {
      const r = await this.json(`${path}&limit=200&page=${page}&format=json`);
      out.push(...(r.results ?? []));
      if (!r.next) break;
    }
    return out;
  }

  private async load() {
    const docs = new Map<string, O5eDocument>();
    for (const d of (await this.json('/v2/documents/?limit=200&format=json')).results as O5eDocument[])
      docs.set(d.key, d);
    const counts = new Map<string, Partial<Record<O5eKind, number>>>();
    for (const k of KINDS) {
      const r = await this.json(
        `/v2/${k}/?fields=key,document${k === 'classes' ? ',subclass_of' : ''}&limit=5000&format=json`,
      );
      for (const x of r.results as Any[]) {
        if (k === 'classes' && !coreParent(x.subclass_of?.key)) continue;
        const c = counts.get(x.document?.key) ?? {};
        c[k] = (c[k] ?? 0) + 1;
        counts.set(x.document?.key, c);
      }
    }
    // the SRDs are built in; a book for the 2024 rules would need a reader of its own
    const books = [...docs.values()]
      .filter((d) => counts.has(d.key) && !/^srd/.test(d.key) && d.gamesystem?.key !== '5e-2024')
      .map((d): Book => ({
        key: d.key,
        name: d.name,
        publisher: d.publisher?.name ?? 'Open5e',
        about: d.desc,
        url: /^https?:\/\//.test(d.permalink ?? '') ? d.permalink : undefined,
        license: (d.licenses ?? [])
          .map((l) => (l.key === 'ogl-10a' ? 'OGL 1.0a' : l.key === 'cc-by-40' ? 'CC BY 4.0' : l.name))
          .join(' or '),
        year: Number(d.publication_date?.slice(0, 4)) || undefined,
        variant: d.gamesystem?.key === 'a5e' ? 'Level Up (A5E)' : d.key === 'bfrd' ? 'Black Flag' : undefined,
        counts: counts.get(d.key)!,
      }))
      .sort((a, b) => a.publisher.localeCompare(b.publisher) || a.name.localeCompare(b.name));
    this.known = { at: Date.now(), books, docs };
  }

  async view(): Promise<{ books: Book[]; job: BookJob | null }> {
    if (!this.known || Date.now() - this.known.at > DAY) {
      this.asking ??= this.load().finally(() => {
        this.asking = null;
      });
      // yesterday's list is better than none when the internet is down
      try {
        await this.asking;
      } catch (e) {
        if (!this.known) throw e;
      }
    }
    return {
      books: this.known!.books.map((b) => {
        const p = this.store.packs.get(packIdOf(b.key));
        return p
          ? { ...b, synced: { at: p.synced ?? '', entries: PACK_LISTS.reduce((n, l) => n + (p[l]?.length ?? 0), 0) } }
          : b;
      }),
      job: this.job,
    };
  }
  progress() {
    return this.job;
  }

  async start(keys: unknown, by: string): Promise<BookJob> {
    if (this.job?.running) throw new HttpError(409, 'A sync is already running.');
    const { books } = await this.view();
    if (this.job?.running) throw new HttpError(409, 'A sync is already running.');
    const chosen = books.filter((b) => Array.isArray(keys) && keys.includes(b.key));
    if (!chosen.length) throw new HttpError(400, 'Choose at least one book.');
    // books of spells first, so that subclasses in the others find them
    chosen.sort((a, b) => Number(!!a.counts.classes) - Number(!!b.counts.classes));
    const job: BookJob = { running: true, done: 0, total: chosen.length, now: chosen[0].name, results: [] };
    this.job = job;
    void (async () => {
      for (const b of chosen) {
        job.now = b.name;
        try {
          job.results.push(await this.sync(b, by));
        } catch (e) {
          if (!(e instanceof HttpError)) console.error(e);
          job.results.push({
            key: b.key,
            name: b.name,
            ok: false,
            text: e instanceof HttpError ? e.message : 'Something went wrong. Nothing was changed for this book.',
            notes: [],
          });
        }
        job.done++;
      }
      job.running = false;
      job.now = '';
    })();
    return job;
  }

  private async sync(b: Book, by: string): Promise<BookResult> {
    const data: O5eData = {};
    const at = encodeURIComponent(b.key);
    for (const k of KINDS)
      if (b.counts[k]) {
        const got = await this.all(`/v2/${k}/?document__key=${at}`);
        // a cut-off answer must not look like a smaller book
        if (got.length < b.counts[k]!)
          throw new HttpError(
            502,
            `Open5e sent only ${got.length} of ${b.counts[k]} ${k}. Nothing was changed for this book. Try again later.`,
          );
        data[k] = got;
      }
    const older = OLDER[b.key];
    const notes: string[] = [];
    if (older)
      try {
        if (data.spells?.some((s) => !s.classes?.length))
          data.spellClasses = Object.fromEntries(
            (await this.all(`/v1/spells/?document__slug=${older}&fields=name,dnd_class`)).map((s) => [
              slug(s.name),
              String(s.dnd_class ?? '')
                .split(',')
                .map((c) =>
                  slug(c)
                    .replace(/^sorceror$/, 'sorcerer')
                    .replace(/^herald$/, 'paladin'),
                )
                .filter(Boolean),
            ]),
          );
        const idle =
          data.creatures?.filter((c) => !c.actions?.some((a: Any) => a.action_type === 'ACTION')).length ?? 0;
        if (idle > 20)
          data.oldMonsters = Object.fromEntries(
            (
              await this.all(
                `/v1/monsters/?document__slug=${older}&fields=name,actions,bonus_actions,reactions,legendary_actions`,
              )
            ).map((m) => [slug(m.name), m]),
          );
      } catch {
        notes.push(
          'Some details that only the older part of Open5e has couldn’t be read. Sync again later to fill them in.',
        );
      }

    const id = packIdOf(b.key);
    const library = mergePacks(
      '2014',
      this.store.packsFor('2014').filter((p) => p.id !== id),
    );
    const made = convertBook(this.known!.docs.get(b.key)!, data, library);
    let sum = { added: 0, changed: 0, kept: 0 };
    await this.change(() =>
      this.store.savePack(id, (old): Pack => {
        const m = mergeSync(old, made.pack);
        sum = m;
        return { ...m.pack, addedBy: old?.addedBy ?? by, synced: new Date().toISOString() };
      }),
    );
    if (made.skipped.length)
      notes.push(`${made.skipped.length} couldn’t be read: ${made.skipped.slice(0, 5).join('; ')}`);
    if (sum.kept) notes.push(`${sum.kept} no longer on Open5e, kept because characters may use them.`);
    return {
      key: b.key,
      name: b.name,
      ok: true,
      text:
        sum.added || sum.changed
          ? [sum.added && `${sum.added} added`, sum.changed && `${sum.changed} updated`].filter(Boolean).join(', ')
          : 'Already up to date',
      notes: [...made.notes, ...notes],
    };
  }
}
