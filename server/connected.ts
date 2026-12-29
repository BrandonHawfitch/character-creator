/** Changes to the library, together with everything that follows from them: see shared/connect.ts. */
import {
  freshen,
  keepUsed,
  type Kept,
  leftOut,
  movesOf,
  type Moves,
  relink,
  relinkPack,
  type Touch,
  touches,
  type Users,
  usesOf,
} from '../shared/connect.ts';
import { mergePacks } from '../shared/engine.ts';
import type { Part } from '../shared/game.ts';
import { type Character, type Content, type Edition, EDITIONS, type Pack } from '../shared/types.ts';
import type { App } from './campaign.ts';
import type { Shelf } from './shelf.ts';

/** What followed from a change. */
export interface Did {
  people: Touch[];
  /** encounters whose creatures were brought up to date */ fights: Fight[];
  /** everything that was rewritten along the way, as it was. `at`: the campaign of an encounter */
  moved: { part: Part; id: string; was: unknown; at?: App }[];
}
export interface Fight {
  name: string;
  at: App;
}
/** The library as a change would leave it. */
export interface Prospect {
  /** packs as they will be saved: with what characters still need */ packs: Map<string, Pack>;
  /** packs that go, apart from what characters still need */ rest: Map<string, Pack>;
  kept: Map<string, Kept[]>;
  people: Touch[];
  fights: Fight[];
}

/** One character that can't be worked out shouldn't get in the way of all the others. */
const tried = <T>(fn: () => T, other: T): T => {
  try {
    return fn();
  } catch (e) {
    console.error(e);
    return other;
  }
};

export class Connected {
  private store: Shelf;
  private apps: () => App[];
  /** The library is shared, so a change to it is followed in every campaign. */
  constructor(shelf: Shelf, apps: () => App[]) {
    this.store = shelf;
    this.apps = apps;
  }
  private people(e: Edition) {
    return [...this.store.characters.values()].filter((c) => c.edition === e);
  }
  private touched(list: Character[], before: Content, after: Content, mv: Moves) {
    return list
      .flatMap((c) => tried(() => touches(c, before, after, mv), null) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** What it would come to if `put` were added (last) and `drop` went. `but`: characters that are replaced as well. */
  prospect(put: Pack[], drop: ReadonlySet<string>, but: ReadonlySet<string> = new Set()): Prospect {
    const out: Prospect = { packs: new Map(), rest: new Map(), kept: new Map(), people: [], fights: [] };
    for (const e of EDITIONS) {
      const mine = put.filter((p) => p.edition === e);
      const going = [...drop].flatMap((id) => {
        const p = this.store.packs.get(id);
        return p?.edition === e ? [p] : [];
      });
      if (!mine.length && !going.length) continue;
      const ids = new Set(mine.map((p) => p.id));
      const others = [...this.store.packs.values()].filter((p) => !ids.has(p.id) && !drop.has(p.id));
      const before = this.store.content(e).content;
      const bare = mergePacks(e, this.store.packsFor(e, [...others, ...mine]));
      const gone = leftOut(this.store.packsFor(e), this.store.packsFor(e, [...others, ...mine]));
      const mv = movesOf(before, bare, gone);
      // what another pack of the same change brings is not missing
      const brought = leftOut(mine, []);
      const unmet = new Set([...gone].filter((k) => !brought.has(k)));
      const people = this.people(e).filter((c) => !but.has(c.id));
      const users: Users = people.map((c) => ({
        name: c.name || 'Unnamed',
        uses: tried(() => usesOf(c, before), new Set<string>()),
      }));
      const now: Pack[] = [];
      for (const p of mine) {
        const own = p.id.startsWith('homebrew-');
        const r = own ? { pack: p, kept: [] } : keepUsed(this.store.packs.get(p.id), p, bare, mv, users, unmet);
        out.packs.set(p.id, r.pack ?? p);
        out.kept.set(p.id, r.kept);
        now.push(r.pack ?? p);
      }
      const left: Pack[] = [];
      for (const p of going) {
        const r = keepUsed(
          p,
          undefined,
          mergePacks(e, this.store.packsFor(e, [...others, ...left, ...now])),
          mv,
          users,
        );
        out.kept.set(p.id, r.kept);
        if (!r.pack) continue;
        out.rest.set(p.id, r.pack);
        left.push(r.pack);
      }
      const after = mergePacks(e, this.store.packsFor(e, [...others, ...left, ...now]));
      out.people.push(...this.touched(people, before, after, mv));
      for (const at of this.apps())
        for (const x of at.store.encounters.values())
          if (x.edition === e && !x.running && x.combatants.some((c) => freshen(c, before, after, mv) !== c))
            out.fights.push({ name: x.name, at });
    }
    return out;
  }

  /**
   * Runs something that changes the library, and lets everything connected follow. When it fails half way, what did
   * change is still followed. One at a time: see Games.change.
   */
  async around<T>(fn: () => Promise<T>): Promise<{ did: Did; value?: T; error?: unknown }> {
    const before = EDITIONS.map((e) => this.store.content(e).content);
    const had = EDITIONS.map((e) => this.store.packsFor(e));
    const did: Did = { people: [], fights: [], moved: [] };
    let value: T | undefined;
    let error: unknown;
    try {
      value = await fn();
    } catch (e) {
      error = e;
    }
    for (const [i, e] of EDITIONS.entries()) {
      let after = this.store.content(e).content;
      if (after === before[i]) continue;
      const mv = movesOf(before[i], after, leftOut(had[i], this.store.packsFor(e)));
      for (const p of [...this.store.packs.values()]) {
        if (p.edition !== e || relinkPack(p, mv) === p) continue;
        did.moved.push({ part: 'packs', id: p.id, was: p });
        await this.store.savePack(p.id, (x) => (x ? relinkPack(x, mv) : null), true);
      }
      after = this.store.content(e).content;
      const people = this.people(e);
      did.people.push(...this.touched(people, before[i], after, mv));
      for (const c of people) {
        const r = await this.store.changeCharacter(c.id, (x) => tried(() => relink(x, before[i], after, mv), x));
        if (r) did.moved.push({ part: 'characters', id: c.id, was: r.before });
      }
      for (const at of this.apps())
        for (const x of [...at.store.encounters.values()]) {
          if (x.edition !== e) continue;
          const was = await at.table.refresh(x.id, (c) => freshen(c, before[i], after, mv));
          if (!was) continue;
          did.fights.push({ name: x.name, at });
          did.moved.push({ part: 'encounters', id: x.id, was, at });
        }
    }
    return { did, value, error };
  }
}
