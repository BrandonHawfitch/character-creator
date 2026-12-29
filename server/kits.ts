/** Keeps the DM's parts lists. */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { type Kit, kitSchema } from '../shared/kits.ts';
import { no } from './http.ts';
import { newId, writeJson } from './shelf.ts';
import type { Store } from './store.ts';

const saved = z.record(z.string(), kitSchema);

export class Kits {
  private kits: Record<string, Kit> = {};
  private file: string;
  private store: Store;
  constructor(store: Store, data: string) {
    this.store = store;
    this.file = path.join(data, 'kits.json');
    try {
      this.kits = saved.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        store.problems.push('kits.json couldn’t be read, so there are no parts lists.');
    }
  }
  list = () => Object.entries(this.kits).map(([id, kit]) => ({ id, kit }));
  private keep(next: Record<string, Kit>) {
    return this.store.lock('kits', async () => {
      await writeJson(this.file, next);
      this.kits = next;
      return this.list();
    });
  }
  /** One with the same name is replaced. */
  async add(raw: unknown) {
    const r = kitSchema.safeParse(raw);
    if (!r.success) throw no(400, 'That isn’t a parts list from this app.');
    const same = this.list().find((x) => x.kit.name === r.data.name)?.id;
    if (!same && this.list().length >= 50) throw no(400, 'There are 50 parts lists already.');
    return this.keep({ ...this.kits, [same ?? newId()]: r.data });
  }
  remove(id: string) {
    const { [id]: _, ...rest } = this.kits;
    return this.keep(rest);
  }
}
