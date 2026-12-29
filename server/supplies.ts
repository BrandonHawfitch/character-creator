/** Keeps the campaign's shops and supplies, and hands things over the counter. */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { itemName } from '../shared/craft.ts';
import { checkSupplyOp, supplySchema, type SupplyOp } from '../shared/schema.ts';
import {
  current,
  type Deal,
  gain,
  handed,
  leftFor,
  money,
  newSupply,
  offerFor,
  pay,
  priceOf,
  type Stall,
  type Stalls,
  stow,
  type Supply,
  takenBy,
  unstow,
  type Ware,
} from '../shared/supplies.ts';
import type { Character, Content, Edition, Profile } from '../shared/types.ts';
import { no } from './http.ts';
import { newId, writeJson } from './shelf.ts';
import { noted, type Store } from './store.ts';

const saved = z.array(supplySchema);

interface World {
  /** whether a character stands beside it on the map in play */
  beside: (character: string, supply: string) => boolean;
  tell: () => void;
}

export class Supplies {
  private all: Supply[] = [];
  private file: string;
  private store: Store;
  private w: World;
  constructor(store: Store, dir: string, w: World) {
    this.store = store;
    this.w = w;
    this.file = path.join(dir, 'supplies.json');
    try {
      this.all = saved.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        store.problems.push('supplies.json couldn’t be read, so there are no shops or supplies.');
    }
  }
  list = () => this.all.map(this.fresh);
  /** with every item as the library has it now */
  private fresh = (s: Supply): Supply => {
    const k = this.content(s.edition);
    return { ...s, wares: s.wares.map((w) => current(w, k)) };
  };
  private content = (e: Edition): Content => this.store.content(e).content;
  private async save(next: Supply[]) {
    await writeJson(this.file, next);
    this.all = next;
    this.w.tell();
  }
  private find(id: string) {
    const s = this.all.find((x) => x.id === id);
    if (!s) throw no(404, 'That shop or supply isn’t there any more.');
    return this.fresh(s);
  }
  private swap = (s: Supply) => this.save(this.all.map((x) => (x.id === s.id ? s : x)));

  /** One out of a file. Over one that is here, it stays as open as it was. */
  take(x: Supply, over?: string): Promise<string> {
    return this.store.lock('supplies', async () => {
      const old = this.all.find((s) => s.id === over);
      if (old) {
        const { open, who, taken, log } = old;
        await this.swap({ ...x, id: old.id, open, who, taken, log });
        return old.id;
      }
      if (this.all.length >= 60) throw no(400, 'There is room for 60 shops and supplies.');
      const id = this.all.some((s) => s.id === x.id) ? newId() : x.id;
      await this.save([...this.all, { ...x, id, open: false, who: [], taken: {}, log: [] }]);
      return id;
    });
  }
  drop = (id: string) => this.store.lock('supplies', () => this.save(this.all.filter((x) => x.id !== id)));

  // ---- for players
  private serves = (s: Supply, c: Character) =>
    s.open && s.edition === c.edition && (!s.who.length || s.who.includes(c.id));
  private stall(s: Supply, c: Character): Stall {
    const content = this.content(s.edition);
    const far = s.here && !this.w.beside(c.id, s.id);
    return {
      id: s.id,
      name: s.name,
      about: s.about,
      kind: s.kind,
      ...(far ? { far } : {}),
      ...(s.most ? { left: Math.max(0, s.most - takenBy(s, c.id)) } : {}),
      wares: far
        ? []
        : s.wares.map((w) => {
            const price = priceOf(s, w, content);
            return {
              id: w.id,
              ...(w.item ? { item: w.item } : {}),
              name: w.name,
              ...(w.qty === undefined ? {} : { qty: w.qty }),
              ...(price === undefined ? {} : { price }),
              most: leftFor(s, w, c.id),
            };
          }),
      wants: far
        ? []
        : c.inventory.flatMap((e) => {
            const price = offerFor(s, e, content);
            return price === undefined ? [] : [{ id: e.id, name: itemName(e, content), qty: e.qty, price }];
          }),
    };
  }
  /** What one character finds open. */
  stalls(c: Character): Stalls {
    return {
      id: c.id,
      name: c.name,
      edition: c.edition,
      coins: c.coins,
      stalls: this.all.filter((s) => this.serves(s, c)).map((s) => this.stall(this.fresh(s), c)),
    };
  }

  // ---- everything that changes something
  handle(me: Profile, raw: unknown): Promise<unknown> {
    const op = checkSupplyOp(raw);
    const dm = me.role === 'dm';
    if (!dm && op.do !== 'take' && op.do !== 'give') throw no(403, 'Only a DM can do that.');
    // one at a time, so two people can't both take the last one
    return this.store.lock('supplies', async () => {
      if (op.do === 'take' || op.do === 'give') {
        const c = this.store.characters.get(op.char);
        if (!c || (!dm && c.ownerId !== me.id)) throw no(403, 'That isn’t your character.');
        const s = this.find(op.id);
        if (!this.serves(s, c)) throw no(409, `${s.name} isn’t open for ${c.name} right now.`);
        if (s.here && !this.w.beside(c.id, s.id)) throw no(409, `${c.name} has to be beside it on the map.`);
        await (op.do === 'take' ? this.sell(s, c, op.ware, op.n) : this.give(s, c, op.entry, op.n));
        return this.stalls(this.store.characters.get(c.id)!);
      }
      await this.manage(op);
      return this.list();
    });
  }
  private note(s: Supply, d: Omit<Deal, 'id' | 'at'>): Deal[] {
    return [{ id: newId(), at: Date.now(), ...d }, ...s.log].slice(0, 200);
  }
  private async sell(s: Supply, c: Character, ware: string, n: number) {
    const w = s.wares.find((x) => x.id === ware);
    if (!w) throw no(409, 'That isn’t for sale any more.');
    const price = priceOf(s, w, this.content(s.edition));
    if (price === undefined) throw no(409, 'That has no price yet. Ask the DM.');
    const most = leftFor(s, w, c.id);
    if (n > most) throw no(409, most ? `${c.name} can take ${most} of those now.` : 'There are none left to take.');
    const paid = price * n;
    const entry = newId();
    let done = false;
    await this.store.changeCharacter(c.id, (x) => {
      const coins = pay(x.coins, paid);
      if (!coins) return x;
      done = true;
      const what = `${n > 1 ? `${n} × ` : ''}${w.name}`;
      return noted(
        stow({ ...x, coins }, handed(w, this.content(s.edition)), n, entry),
        s.kind === 'shop' ? `Bought ${what} at ${s.name} for ${money(paid)}.` : `Took ${what} from ${s.name}.`,
      );
    });
    if (!done) throw no(409, `${c.name} can’t pay ${money(paid)}.`);
    await this.swap({
      ...s,
      wares: s.wares.map((x) => (x === w && x.qty !== undefined ? { ...x, qty: x.qty - n } : x)),
      taken: { ...s.taken, [c.id]: { ...s.taken[c.id], [w.id]: (s.taken[c.id]?.[w.id] ?? 0) + n } },
      log: this.note(s, { who: c.id, name: c.name, what: w.name, ware: w.id, entry, n, paid, kind: 'took' }),
    });
  }
  private async give(s: Supply, c: Character, entry: string, n: number) {
    const content = this.content(s.edition);
    let got: { ware: Omit<Ware, 'id' | 'qty'>; price: number } | undefined;
    await this.store.changeCharacter(c.id, (x) => {
      const e = x.inventory.find((y) => y.id === entry && y.qty >= n);
      const price = e && offerFor(s, e, content);
      if (!e || price === undefined) return x;
      const { base, bonus, notes } = e;
      const like = { ...(base ? { base } : {}), ...(bonus ? { bonus } : {}), ...(notes ? { notes } : {}) };
      const name = itemName(e, content);
      got = {
        price,
        ware: {
          ...(e.item && content.items[e.item] ? { item: e.item } : {}),
          name: name.slice(0, 200),
          ...(Object.keys(like).length ? { like } : {}),
        },
      };
      return noted(
        {
          ...x,
          coins: gain(x.coins, price * n),
          inventory: x.inventory.flatMap((y) => (y !== e ? [y] : y.qty > n ? [{ ...y, qty: y.qty - n }] : [])),
        },
        s.kind === 'shop'
          ? `Sold ${n > 1 ? `${n} × ` : ''}${name} at ${s.name} for ${money(price * n)}.`
          : `Put ${n > 1 ? `${n} × ` : ''}${name} into ${s.name}.`,
      );
    });
    if (!got) throw no(409, 'They don’t take that, or you no longer have it.');
    const { ware, price } = got;
    const same = ware.like
      ? undefined
      : s.wares.find((w) => !w.like && (ware.item ? w.item === ware.item : !w.item && w.name === ware.name));
    const id = same?.id ?? newId();
    await this.swap({
      ...s,
      wares: same
        ? s.wares.map((w) => (w === same && w.qty !== undefined ? { ...w, qty: w.qty + n } : w))
        : [...s.wares, { id, qty: n, ...ware }],
      log: this.note(s, {
        who: c.id,
        name: c.name,
        what: ware.name,
        ware: id,
        entry,
        n,
        paid: -price * n,
        kind: 'gave',
      }),
    });
  }
  private async manage(op: Exclude<SupplyOp, { do: 'take' | 'give' }>) {
    if (op.do === 'new') {
      if (this.all.length >= 60) throw no(400, 'There is room for 60 shops and supplies.');
      return this.save([
        ...this.all,
        { ...newSupply(newId(), op.kind, op.edition, op.name), buys: op.kind === 'shop' ? 50 : 0 },
      ]);
    }
    const s = this.find(op.id);
    if (op.do === 'delete') return this.save(this.all.filter((x) => x.id !== s.id));
    if (op.do === 'copy')
      return this.save([
        ...this.all,
        { ...s, id: newId(), name: `${s.name} (copy)`.slice(0, 100), open: false, taken: {}, log: [] },
      ]);
    if (op.do === 'set') return this.swap({ ...s, ...op.put });
    if (op.do === 'fresh') return this.swap({ ...s, taken: {}, log: [] });
    if (op.do === 'wares') {
      const wares = [...s.wares];
      for (const w of op.put) {
        const i = wares.findIndex((x) => x.id === w.id);
        if (i >= 0) wares[i] = w;
        else wares.push(w);
      }
      if (wares.length > 400) throw no(400, 'There is room for 400 different things in one.');
      return this.swap({ ...s, wares });
    }
    if (op.do === 'wares-off') return this.swap({ ...s, wares: s.wares.filter((w) => !op.ids.includes(w.id)) });
    // back: undoes one deal, with its money
    const d = s.log.find((x) => x.id === op.deal && !x.back);
    if (!d) throw no(409, 'That was already taken back.');
    const w = s.wares.find((x) => x.id === d.ware);
    const lib = this.content(s.edition).items;
    const item = w?.item ?? Object.values(lib).find((i) => i.name === d.what)?.id;
    const thing = { ...(item ? { item } : {}), name: d.what, ...(w?.like ? { like: w.like } : {}) };
    let ok = false;
    const c = await this.store.changeCharacter(d.who, (x) => {
      if (d.kind === 'took') {
        const next = unstow(x, thing, d.n, d.entry);
        if (!next) return x;
        ok = true;
        return noted(
          { ...next, coins: gain(next.coins, d.paid) },
          `${s.name} took back ${d.what}${d.paid ? ` and returned ${money(d.paid)}` : ''}.`,
        );
      }
      const coins = pay(x.coins, -d.paid);
      if (!coins || (w?.qty ?? d.n) < d.n) return x;
      ok = true;
      return noted(
        stow({ ...x, coins }, handed(thing, this.content(s.edition)), d.n, newId()),
        `${s.name} returned ${d.what}.`,
      );
    });
    if (!c) throw no(409, `${d.name} isn’t in this campaign any more.`);
    if (!ok)
      throw no(409, `${d.name} no longer has ${d.kind === 'took' ? 'that' : 'the money'}, or it has been passed on.`);
    const back = d.kind === 'took' ? d.n : -d.n;
    const mine = s.taken[d.who];
    await this.swap({
      ...s,
      wares: s.wares.map((x) => (x === w && x.qty !== undefined ? { ...x, qty: x.qty + back } : x)),
      ...(d.kind === 'took' && mine
        ? { taken: { ...s.taken, [d.who]: { ...mine, [d.ware]: Math.max(0, (mine[d.ware] ?? 0) - d.n) } } }
        : {}),
      log: s.log.map((x) => (x === d ? { ...x, back: true } : x)),
    });
  }
}
