/** Documents the DM keeps in the app, and who may read each. Players are never told of one that isn't for them. */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { fileOf, picturesIn } from '../shared/markdown.ts';
import type { Profile } from '../shared/types.ts';
import { id, words } from './fields.ts';
import { no } from './http.ts';
import { Album } from './pictures.ts';
import { newId, writeJson } from './shelf.ts';
import type { Store } from './store.ts';

const doc = z.object({
  id,
  title: words(200).min(1),
  text: z.string().max(400_000),
  /** the file it came from, so a newer one takes its place */ file: words(200).optional(),
  /** who may read it: everyone, or these players. Nobody else but DMs */ to: z.union([
    z.literal('all'),
    z.array(id).max(200),
  ]),
  /** when it last changed */ at: z.number(),
});
export type Doc = z.infer<typeof doc>;
const saved = z.object({ docs: z.array(doc), pictures: z.record(z.string(), id) });
const ops = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('add'),
    docs: z
      .array(doc.pick({ title: true, text: true, file: true }))
      .min(1)
      .max(50),
  }),
  z.object({ do: z.literal('put'), id, title: doc.shape.title, text: doc.shape.text }),
  z.object({ do: z.literal('share'), ids: z.array(id).max(200), to: doc.shape.to }),
  z.object({ do: z.literal('move'), id, by: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ do: z.literal('delete'), id }),
]);

export class Handbook {
  private docs: Doc[] = [];
  /** by file name, in lower case */
  private pictures: Record<string, string> = {};
  private file: string;
  private album: Album;
  private store: Store;
  private tell: (who: (me: Profile | null) => boolean) => void;
  constructor(store: Store, data: string, tell: (who: (me: Profile | null) => boolean) => void) {
    this.store = store;
    this.tell = tell;
    this.file = path.join(data, 'handbook.json');
    this.album = new Album(data, 'handbook');
    try {
      const have = saved.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
      this.docs = have.docs;
      this.pictures = have.pictures;
      const used = new Set(Object.values(this.pictures));
      this.album.tidy((f) => used.has(f));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        store.problems.push('handbook.json couldn’t be read, so the handbook starts empty.');
    }
  }
  private reads = (me: Profile, d: Doc) => me.role === 'dm' || d.to === 'all' || d.to.includes(me.id);

  titles = (me: Profile) => this.docs.filter((d) => this.reads(me, d)).map(({ id, title, at }) => ({ id, title, at }));
  view(me: Profile) {
    const docs = this.docs.filter((d) => this.reads(me, d));
    if (me.role === 'dm') return { docs, pictures: this.pictures };
    const shown = new Set(docs.flatMap((d) => picturesIn(d.text)));
    return {
      docs: docs.map(({ id, title, text, file, at }) => ({ id, title, text, at, ...(file ? { file } : {}) })),
      pictures: Object.fromEntries(Object.entries(this.pictures).filter(([k]) => shown.has(k))),
    };
  }
  async picture(me: Profile, x: string) {
    if (!Object.values(this.view(me).pictures).includes(x)) throw no(404, 'That picture isn’t here.');
    return this.album.get(x);
  }
  // ---- for game files
  all = () => this.docs.map(({ title, text, file }) => ({ title, text, ...(file ? { file } : {}) }));
  names = () => this.pictures;
  file_ = async (x: string) => (await this.album.get(x)).body;
  checkDoc(raw: unknown): Pick<Doc, 'title' | 'text' | 'file'> {
    const r = doc.pick({ title: true, text: true, file: true }).safeParse(raw);
    if (!r.success) throw no(400, 'it is too long, or has no title.');
    return r.data;
  }
  /** who may read each, by file or title */
  shares = () => Object.fromEntries(this.docs.map((d) => [d.file ?? d.title, d.to]));
  putShares(to: Record<string, Doc['to']>) {
    return this.keep(() => ({ docs: this.docs.map((d) => ({ ...d, to: to[d.file ?? d.title] ?? d.to })) }));
  }
  drop(which: string[]) {
    return this.keep(() => ({ docs: this.docs.filter((d) => !which.includes(d.file ?? d.title)) }));
  }
  /** New ones are only the DM's until shared; one that takes another's place is read by the same people. */
  async take(
    news: Pick<Doc, 'title' | 'text' | 'file'>[],
    over: (d: { title: string; file?: string }) => string | undefined,
  ) {
    await this.keep(() => {
      const docs = [...this.docs];
      for (const x of news) {
        const at = over(x);
        const i = at === undefined ? -1 : docs.findIndex((d) => (d.file ?? d.title) === at);
        if (i >= 0) docs[i] = { ...docs[i], ...x, at: Date.now() };
        else docs.push({ ...x, id: newId(), to: [], at: Date.now() });
      }
      if (docs.length > 200) throw no(400, 'There is room for 200 documents.');
      return { docs };
    });
  }
  private keep(f: () => { docs?: Doc[]; pictures?: Record<string, string> }) {
    return this.store.lock('handbook', async () => {
      const was = this.docs;
      const next = { docs: this.docs, pictures: this.pictures, ...f() };
      await writeJson(this.file, next);
      this.docs = next.docs;
      this.pictures = next.pictures;
      // whoever could read what changed, before or after: nobody else hears that anything did
      const old = new Map(was.map((d) => [d.id, d]));
      const now = new Map(next.docs.map((d) => [d.id, d]));
      const order = was.map((d) => d.id).join() !== next.docs.map((d) => d.id).join();
      const hit = [...was, ...next.docs].filter((d) => order || old.get(d.id) !== now.get(d.id));
      this.tell((me) => !!me && (me.role === 'dm' || hit.some((d) => this.reads(me, d))));
    });
  }
  async addPicture(name: string, b: Buffer) {
    const key = fileOf(name);
    if (!key || key.length > 200) throw no(400, 'That picture needs a name.');
    if (!(key in this.pictures) && Object.keys(this.pictures).length >= 500)
      throw no(400, 'There are 500 pictures already.');
    const { id: made } = await this.album.add(b);
    const old = this.pictures[key];
    await this.keep(() => ({ pictures: { ...this.pictures, [key]: made } }));
    if (old) await this.album.drop(old);
  }
  async handle(me: Profile, raw: unknown) {
    const r = ops.safeParse(raw);
    if (!r.success) {
      const long = r.error.issues.some((i) => i.path.includes('text'));
      throw no(400, long ? 'That document is too long.' : 'That couldn’t be read.');
    }
    const op = r.data;
    const at = Date.now();
    const known = (x: string) => {
      if (!this.docs.some((d) => d.id === x)) throw no(404, 'That document was deleted.');
    };
    if (op.do !== 'add' && op.do !== 'share') known(op.id);
    await this.keep(() => {
      const docs = [...this.docs];
      if (op.do === 'add') {
        for (const x of op.docs) {
          const i = x.file ? docs.findIndex((d) => d.file === x.file) : -1;
          // a newer version of the same file: whoever could read it still can
          if (i >= 0) docs[i] = { ...docs[i], title: x.title, text: x.text, at };
          else docs.push({ ...x, id: newId(), to: [], at });
        }
        if (docs.length > 200) throw no(400, 'There is room for 200 documents.');
      } else if (op.do === 'put')
        return { docs: docs.map((d) => (d.id === op.id ? { ...d, title: op.title, text: op.text, at } : d)) };
      else if (op.do === 'share') return { docs: docs.map((d) => (op.ids.includes(d.id) ? { ...d, to: op.to } : d)) };
      else if (op.do === 'delete') return { docs: docs.filter((d) => d.id !== op.id) };
      else {
        const i = docs.findIndex((d) => d.id === op.id);
        const j = i + op.by;
        if (j >= 0 && j < docs.length) [docs[i], docs[j]] = [docs[j], docs[i]];
      }
      return { docs };
    });
    return this.view(me);
  }
}
