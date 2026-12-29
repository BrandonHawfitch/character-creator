/** Keeps what the DM and the players send each other, and tells the people concerned. */
import { randomInt } from 'node:crypto';
import fs from 'node:fs';

import path from 'node:path';
import { z } from 'zod';
import type { Person } from '../shared/fight/index.ts';
import {
  ALL_TOOLS,
  asks,
  gone,
  isOpen,
  onScreen,
  ROLLS,
  seenBy,
  TOOLS,
  type Answer,
  type Post,
  type Roller,
  type Tools,
} from '../shared/posts.ts';
import type { Edition, Item, Profile } from '../shared/types.ts';
import { no } from './http.ts';
import { Album } from './pictures.ts';
import { newId, writeJson } from './shelf.ts';
import type { Store } from './store.ts';
import { id, words } from './fields.ts';

interface World {
  profiles: () => Profile[];
  people: () => Person[];
  person: (id: string) => Person | undefined;
  online: (id: string) => boolean;
  item: (edition: Edition, id: string) => Item | undefined;
  /** puts an item on a character's sheet, as the thing with this id */ give: (
    char: string,
    item: string,
    entry: string,
  ) => Promise<unknown>;
  /** and takes that thing off again */ takeBack: (char: string, entry: string) => Promise<unknown>;
  tell: (who: (me: Profile | null) => boolean) => void;
}
const draftSchema = z.object({
  tool: z.enum(['vote', 'ask', 'message', 'handout', 'offer', 'roll', 'timer']),
  text: words(8000).default(''),
  title: words(200).optional(),
  to: z.array(id).max(100).default([]),
  options: z.array(words(200).min(1)).max(12).optional(),
  multi: z.boolean().optional(),
  show: z.enum(['none', 'totals', 'names']).optional(),
  when: z.enum(['live', 'closed']).optional(),
  kind: z.enum(['text', 'number', 'choice']).optional(),
  roll: z
    .object({
      what: z.string().refine((x) => ROLLS.includes(x)),
      dc: z.number().int().min(1).max(60).optional(),
      tell: z.boolean().optional(),
      chars: z.array(id).max(100),
    })
    .optional(),
  offer: z
    .object({
      edition: z.enum(['2014', '2024']),
      items: z.array(z.string().min(1).max(200)).max(20),
      chars: z.array(id).max(100),
      once: z.boolean().optional(),
    })
    .optional(),
  reply: z.boolean().optional(),
  screen: z.boolean().optional(),
  seconds: z.number().int().min(5).max(36_000).optional(),
  image: id.optional(),
});
type Draft = z.infer<typeof draftSchema>;
const KEEP = 400;

export class Posts {
  private tools: Tools = { ...ALL_TOOLS };
  private posts: Post[] = [];
  private file: string;
  private album: Album;
  private store: Store;
  private w: World;
  private clock: ReturnType<typeof setTimeout> | undefined;
  constructor(store: Store, data: string, w: World) {
    this.store = store;
    this.w = w;
    this.file = path.join(data, 'posts.json');
    this.album = new Album(data, 'handouts');
    try {
      const have = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const t of TOOLS) if (typeof have.tools?.[t] === 'boolean') this.tools[t] = have.tools[t];
      this.posts = (Array.isArray(have.posts) ? have.posts : [])
        .filter((p: any) => p && typeof p.id === 'string' && TOOLS.includes(p.tool) && Array.isArray(p.to))
        .map((p: any) => ({
          ...p,
          text: String(p.text ?? ''),
          answers: p.answers ?? {},
          thread: p.thread ?? [],
          moved: p.moved ?? {},
          seen: p.seen ?? {},
        }));
      this.album.tidy((f) => this.posts.some((p) => p.image === f));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        store.problems.push('posts.json couldn’t be read, so votes, messages and handouts start empty.');
    }
    this.wind();
  }
  stop() {
    clearTimeout(this.clock);
  }
  private name = (x: string) => this.w.profiles().find((p) => p.id === x)?.name ?? 'Someone';
  private roller = (c: string, what: string): Roller | undefined => {
    const p = this.w.person(c);
    if (!p) return undefined;
    const bonus = what.startsWith('save.')
      ? p.saves[what.slice(5)]
      : what.startsWith('check.')
        ? p.checks[what.slice(6)]
        : p.skills[what];
    return { id: c, name: p.name, owner: p.owner, bonus: bonus ?? 0, lean: p.lean[what] ?? 'normal' };
  };
  private charName = (c: string) => this.w.person(c)?.name ?? 'Someone';
  private players() {
    return this.w.profiles().filter((p) => p.role !== 'dm');
  }
  private find(x: unknown): Post {
    const p = this.posts.find((q) => q.id === x);
    if (!p) throw no(404, 'That was deleted.');
    return p;
  }

  /** Votes with a time limit close by themselves. */
  private wind() {
    clearTimeout(this.clock);
    const next = Math.min(
      ...this.posts.filter((p) => p.ends !== undefined && !p.closed && !p.draft).map((p) => p.ends!),
    );
    if (!Number.isFinite(next)) return;
    this.clock = setTimeout(
      () => {
        const over = this.posts.filter((p) => p.ends !== undefined && !p.closed && !p.draft && p.ends <= Date.now());
        if (over.length)
          void this.change(() => {
            over.forEach((p) => this.close(p));
            return over;
          }).catch(() => undefined);
        else this.wind();
      },
      Math.max(0, Math.min(next - Date.now(), 2 ** 31 - 1)) + 20,
    );
    this.clock.unref();
  }
  private close(p: Post) {
    p.closed = true;
    if (p.tool === 'vote' && p.show !== 'none' && p.when !== 'live') for (const x of p.to) p.moved[x] = Date.now();
  }
  /** Changes, saves, and tells everyone concerned. */
  private change(f: () => Post[] | 'all'): Promise<void> {
    return this.store.lock('posts', async () => {
      const hit = f();
      // a timer that ran out is of no use to anyone afterwards
      this.posts = this.posts.filter((p) => !(p.tool === 'timer' && p.closed && (p.ends ?? 0) < Date.now() - 20_000));
      const spare = this.posts
        .filter((p) => (!p.draft && !isOpen(p, Date.now())) || (!asks(p.tool) && !p.draft))
        .slice(0, Math.max(0, this.posts.length - KEEP));
      if (spare.length) {
        this.posts = this.posts.filter((p) => !spare.includes(p));
        await this.sweep(spare);
      }
      await writeJson(this.file, { tools: this.tools, posts: this.posts });
      this.wind();
      this.w.tell(
        (me) =>
          hit === 'all' ||
          (me ? me.role === 'dm' || hit.some((p) => !p.draft && (p.screen || p.to.includes(me.id))) : true),
      );
    });
  }
  /** Pictures go with the last post that shows them. */
  private async sweep(gone: Post[]) {
    for (const p of gone) if (p.image && !this.posts.some((q) => q.image === p.image)) await this.album.drop(p.image);
  }

  private laid = (p: Post, now: number) => onScreen(p, now, this.name, this.charName, this.w.item);
  view(me?: Profile) {
    const now = Date.now();
    if (!me)
      return {
        posts: this.posts.flatMap((p) => (this.tools[p.tool] ? (this.laid(p, now) ?? []) : [])).slice(-20),
        now,
      };
    if (me.role !== 'dm')
      return {
        tools: this.tools,
        posts: this.posts.flatMap((p) =>
          p.tool === 'timer' && !this.tools.timer
            ? []
            : (seenBy(p, me.id, now, this.name, this.roller, this.w.item) ?? []),
        ),
        now,
      };
    const people = this.w.people();
    return {
      tools: this.tools,
      all: this.posts,
      now,
      players: this.players().map((p) => {
        const own = people.filter((c) => c.owner === p.id);
        return { id: p.id, name: p.name, online: this.w.online(p.id), chars: own.map((c) => c.name) };
      }),
      chars: people.map((c) => ({ id: c.id, name: c.name, owner: c.owner, edition: c.edition })),
    };
  }
  addPicture(b: Buffer) {
    return this.album.add(b);
  }
  async picture(x: string, me: Profile | null): Promise<{ body: Buffer; type: string }> {
    const p = this.posts.find((q) => q.id === x);
    if (!p?.image || !(me ? me.role === 'dm' || (!p.draft && p.to.includes(me.id)) : this.laid(p, Date.now())))
      throw no(404, 'That picture is no longer here.');
    return this.album.get(p.image);
  }

  // ---- for game files: only what wasn't sent yet, and not who it was meant for
  kept = () =>
    this.posts
      .filter((p) => p.draft)
      .map((p) => ({
        id: p.id,
        ...draftSchema.omit({ image: true }).parse({
          ...p,
          to: [],
          ...(p.roll ? { roll: { ...p.roll, chars: [] } } : {}),
          ...(p.offer ? { offer: { ...p.offer, chars: [] } } : {}),
        }),
      }));
  pictureOf = async (x: string) => {
    const image = this.posts.find((p) => p.id === x)?.image;
    return image && this.album.has(image) ? (await this.album.get(image)).body : undefined;
  };
  get switches() {
    return this.tools;
  }
  /** no tool was switched off */
  get usual() {
    return TOOLS.every((t) => this.tools[t] === ALL_TOOLS[t]);
  }
  setSwitches(t: Partial<Tools> | undefined) {
    return this.change(() => {
      for (const k of TOOLS) if (typeof t?.[k] === 'boolean') this.tools[k] = t[k];
      return 'all';
    });
  }
  checkKept(raw: unknown): { id: string; draft: Draft; picture?: Buffer } {
    const { picture, image: _, id: x, ...b } = (raw ?? {}) as Record<string, unknown>;
    const made = picture ? Buffer.from(String(picture), 'base64') : undefined;
    if (made) this.album.check(made);
    return { id: String(x), draft: this.check({ ...b, to: [] }, !!made), picture: made };
  }
  async take({ id: own, draft, picture }: { id: string; draft: Draft; picture?: Buffer }, over?: string) {
    const image = picture ? (await this.album.add(picture)).id : undefined;
    const p = this.make({ ...draft, ...(image ? { image } : {}) }, true);
    const old = this.posts.find((q) => q.id === over && q.draft);
    if (old) p.id = old.id;
    else if (/^[A-Za-z0-9]{6,40}$/.test(own) && !this.posts.some((q) => q.id === own)) p.id = own;
    await this.change(() => {
      this.posts = [...this.posts.filter((q) => q !== old), p];
      return [p];
    });
    if (old) await this.sweep([old]);
    return p.id;
  }

  async drop(x: string) {
    const p = this.find(x);
    await this.change(() => {
      this.posts = this.posts.filter((q) => q !== p);
      return [p];
    });
    await this.sweep([p]);
  }
  private check(b: any, pictured = false): Draft {
    const r = draftSchema.safeParse(b);
    if (!r.success)
      throw no(400, `That can’t be sent. ${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}`);
    const d = r.data;
    const listed = d.tool === 'vote' || (d.tool === 'ask' && d.kind === 'choice');
    if (listed && (d.options?.length ?? 0) < 2) throw no(400, 'Give at least two choices.');
    if (listed && new Set(d.options!.map((x) => x.toLowerCase())).size < d.options!.length)
      throw no(400, 'Two of the choices are the same.');
    if ((asks(d.tool) || d.tool === 'message') && d.tool !== 'roll' && d.tool !== 'offer' && !d.text)
      throw no(400, d.tool === 'message' ? 'Write a message first.' : 'Write a question first.');
    if (d.tool === 'handout' && !d.text && !d.image && !pictured) throw no(400, 'Add a picture or some text first.');
    if (d.image && !this.album.has(d.image)) throw no(400, 'Add the picture again.');
    if (d.tool === 'timer' && !d.seconds) throw no(400, 'Set how long the timer runs.');
    if (d.tool === 'roll' && !d.roll) throw no(400, 'Choose what to roll.');
    if (d.tool === 'offer' && !d.offer?.items.length) throw no(400, 'Choose at least one item.');
    if (d.offer && new Set(d.offer.items).size < d.offer.items.length)
      throw no(400, 'One of the items is in there twice.');
    return {
      ...d,
      roll: d.tool === 'roll' ? d.roll : undefined,
      offer: d.tool === 'offer' ? d.offer : undefined,
      options: listed ? d.options : undefined,
      seconds: d.tool === 'vote' || d.tool === 'timer' ? d.seconds : undefined,
    };
  }
  private make(d: Draft, draft: boolean): Post {
    const now = Date.now();
    const known = new Set(this.players().map((p) => p.id));
    const cast = d.roll ?? d.offer;
    const chars = [...new Set(cast?.chars)].filter((c) => this.w.person(c));
    const to = cast
      ? [...new Set(chars.map((c) => this.w.person(c)!.owner))].filter((x) => known.has(x))
      : [...new Set(d.to)].filter((x) => known.has(x));
    if (!draft && (cast ? !chars.length : !to.length && !d.screen))
      throw no(400, cast ? 'Choose at least one character.' : 'Choose at least one player.');
    if (!draft && d.offer) {
      const { edition, items } = d.offer;
      if (chars.some((c) => this.w.person(c)!.edition !== edition))
        throw no(400, `These items are from the ${edition} rules. Choose characters who use those.`);
      if (items.some((i) => !this.w.item(edition, i)))
        throw no(400, 'One of the items isn’t in the library any more. Take it out and send again.');
      if (d.offer.once && chars.length > items.length)
        throw no(400, 'There are fewer items than characters. Add more, or let several take the same one.');
    }
    return {
      ...d,
      id: newId(),
      at: now,
      to,
      ...(d.roll ? { roll: { ...d.roll, chars } } : {}),
      ...(d.offer ? { offer: { ...d.offer, chars } } : {}),
      ...(draft ? { draft: true } : { ...(d.seconds ? { ends: now + d.seconds * 1000 } : {}) }),
      answers: {},
      thread: [],
      moved: draft ? {} : Object.fromEntries(to.map((x) => [x, now])),
      seen: {},
    };
  }
  private rolled(p: Post, c: string, b: any): Answer {
    const r = this.roller(c, p.roll!.what);
    if (!r) throw no(404, 'That character is no longer here.');
    const sign = `${r.bonus < 0 ? '−' : '+'} ${Math.abs(r.bonus)}`;
    if (b.die !== undefined) {
      const n = Number(b.die);
      if (!Number.isInteger(n) || n < 1 || n > 20) throw no(400, 'A d20 shows 1 to 20.');
      return { v: n, at: Date.now(), total: n + r.bonus, detail: `${n} ${sign}, own dice` };
    }
    const mode = ['adv', 'dis', 'normal'].includes(b.mode) ? b.mode : r.lean;
    const dice = Array.from({ length: mode === 'normal' ? 1 : 2 }, () => randomInt(1, 21));
    const kept = mode === 'dis' ? Math.min(...dice) : Math.max(...dice);
    return {
      v: kept,
      at: Date.now(),
      total: kept + r.bonus,
      detail: `${dice.join(' and ')}${mode === 'adv' ? ' with advantage' : mode === 'dis' ? ' with disadvantage' : ''} ${sign}`,
    };
  }

  /** One character takes one item. It is theirs only once it is on the sheet. */
  private async choose(p: Post, c: string, n: unknown, by: string) {
    const o = p.offer!;
    if (!Number.isInteger(n) || o.items[n as number] === undefined) throw no(400, 'Choose one of the items.');
    const i = n as number;
    if (!this.w.person(c)) throw no(404, 'That character is no longer here.');
    if (!this.w.item(o.edition, o.items[i])) throw no(409, 'That item isn’t in the library any more. Tell the DM.');
    const now = Date.now();
    const entry = newId();
    const was = { closed: p.closed, moved: { ...p.moved } };
    await this.change(() => {
      if (p.closed) throw no(409, 'This is closed.');
      if (p.answers[c]) throw no(409, 'That was already chosen.');
      if (gone(p).includes(i)) throw no(409, 'Somebody else just took that one.');
      p.answers[c] = { v: [i], at: now, entry };
      p.seen[by] = now;
      const owner = this.w.person(c)!.owner;
      // chosen for them: that is news
      if (owner !== by) p.moved[owner] = now;
      if (o.chars.every((x) => p.answers[x] || !this.w.person(x))) p.closed = true;
      return [p];
    });
    try {
      if (!(await this.w.give(c, o.items[i], entry))) throw no(404, 'That couldn’t be put on the sheet.');
    } catch (e) {
      await this.change(() => {
        delete p.answers[c];
        p.closed = was.closed;
        p.moved = was.moved;
        return [p];
      });
      throw e;
    }
  }

  async handle(me: Profile, b: any): Promise<unknown> {
    const dm = me.role === 'dm';
    const now = Date.now();
    const text = (max = 4000) => {
      const t = String(b.text ?? '').trim();
      if (!t) throw no(400, 'Write something first.');
      if (t.length > max) throw no(400, `That’s too long. ${max} letters is the most.`);
      return t;
    };
    if (b.do === 'read') {
      const ids = Array.isArray(b.ids) ? b.ids : [];
      const hit = this.posts.filter((p) => ids.includes(p.id) && (dm || (!p.draft && p.to.includes(me.id))));
      if (hit.length)
        await this.store.lock('posts', async () => {
          for (const p of hit) p.seen[me.id] = now;
          await writeJson(this.file, { tools: this.tools, posts: this.posts });
          this.w.tell((x) => x?.id === me.id || (!dm && x?.role === 'dm'));
        });
      return this.view(me);
    }
    if (!dm) {
      await this.fromPlayer(me, b, now, text);
      return this.view(me);
    }
    switch (b.do) {
      case 'tools': {
        if (!TOOLS.includes(b.tool)) throw no(400, 'Unknown tool.');
        await this.change(() => {
          this.tools[b.tool as keyof Tools] = !!b.on;
          return 'all';
        });
        break;
      }
      case 'send':
      case 'keep': {
        const d = this.check(b.post);
        if (b.do === 'send' && !this.tools[d.tool]) throw no(409, 'That tool is switched off in the Workshop.');
        const p = this.make(d, b.do === 'keep');
        // a kept one is replaced by its new version, or by what was sent from it
        const old = b.from ? this.posts.find((q) => q.id === b.from && q.draft) : undefined;
        await this.change(() => {
          this.posts = [...this.posts.filter((q) => q !== old), p];
          return [p];
        });
        if (old) await this.sweep([old]);
        break;
      }
      case 'close': {
        const p = this.find(b.id);
        await this.change(() => {
          if (!p.closed) this.close(p);
          return [p];
        });
        break;
      }
      case 'delete': {
        await this.drop(b.id);
        break;
      }
      case 'clear': {
        const gone = this.posts.filter((p) => !p.draft && !(isOpen(p, now) && (asks(p.tool) || p.tool === 'timer')));
        await this.change(() => {
          this.posts = this.posts.filter((p) => !gone.includes(p));
          return gone;
        });
        await this.sweep(gone);
        break;
      }
      case 'reply': {
        const p = this.find(b.id);
        const t = text();
        if (!p.to.includes(b.who)) throw no(400, 'That player isn’t part of this.');
        await this.change(() => {
          p.thread.push({ who: b.who, by: 'dm', text: t, at: now });
          p.moved[b.who] = now;
          p.seen[me.id] = now;
          return [p];
        });
        break;
      }
      case 'more': {
        const p = this.find(b.id);
        const known = new Set(this.players().map((x) => x.id));
        const add = (Array.isArray(b.to) ? b.to : []).filter((x: any) => known.has(x) && !p.to.includes(x));
        if (p.roll || p.offer || p.tool === 'note' || p.draft) throw no(400, 'That can’t be sent to more people.');
        await this.change(() => {
          p.to.push(...add);
          for (const x of add) p.moved[x] = now;
          return [p];
        });
        break;
      }
      case 'screen': {
        const p = this.find(b.id);
        await this.change(() => {
          p.screen = !!b.on;
          return 'all';
        });
        break;
      }
      case 'again': {
        const p = this.find(b.id);
        // a finished offer opens again for the one who gives something back
        if (!isOpen(p, now) && !(p.offer && !p.draft)) throw no(409, 'That is closed.');
        const entry = p.offer && p.answers[b.who]?.entry;
        if (entry) await this.w.takeBack(b.who, entry);
        await this.change(() => {
          delete p.answers[b.who];
          if (p.offer) p.closed = false;
          const owner = p.roll || p.offer ? this.w.person(b.who)?.owner : b.who;
          if (owner && p.to.includes(owner)) p.moved[owner] = now;
          return [p];
        });
        break;
      }
      case 'roll': {
        const p = this.find(b.id);
        if (!p.roll?.chars.includes(b.who) || p.answers[b.who] || !isOpen(p, now))
          throw no(409, 'That roll was already made.');
        const a = this.rolled(p, b.who, b);
        await this.change(() => {
          if (p.answers[b.who]) throw no(409, 'That roll was already made.');
          p.answers[b.who] = a;
          return [p];
        });
        break;
      }
      case 'choose': {
        const p = this.find(b.id);
        if (!p.offer?.chars.includes(b.who) || p.draft) throw no(400, 'That character isn’t part of this.');
        await this.choose(p, b.who, b.value, me.id);
        break;
      }
      case 'timer': {
        const p = this.find(b.id);
        if (p.tool !== 'timer' || p.closed || p.draft) throw no(409, 'That timer is over.');
        await this.change(() => {
          if (b.set === 'pause' && p.ends !== undefined) {
            p.left = Math.max(0, p.ends - now);
            p.ends = undefined;
          } else if (b.set === 'go' && p.left !== undefined) {
            p.ends = now + p.left;
            p.left = undefined;
          }
          const add = Number(b.add);
          if (Number.isFinite(add) && Math.abs(add) <= 3600) {
            if (p.left !== undefined) p.left = Math.max(0, p.left + add * 1000);
            else p.ends = Math.max(now, p.ends!) + add * 1000;
          }
          return [p];
        });
        break;
      }
      default:
        throw no(400, 'Unknown request.');
    }
    return this.view(me);
  }

  private async fromPlayer(me: Profile, b: any, now: number, text: (max?: number) => string) {
    if (b.do === 'note') {
      if (!this.tools.note) throw no(409, 'The DM isn’t taking notes right now.');
      const t = text();
      await this.change(() => {
        const p: Post = {
          id: newId(),
          tool: 'note',
          at: now,
          text: t,
          to: [me.id],
          answers: {},
          thread: [],
          moved: { dm: now },
          seen: { [me.id]: now },
        };
        this.posts.push(p);
        return [p];
      });
      return;
    }
    const p = this.posts.find((q) => q.id === b.id && !q.draft && q.to.includes(me.id));
    if (!p) throw no(404, 'The DM took that back.');
    if (!this.tools[p.tool]) throw no(409, 'The DM has switched this off for now.');
    if (b.do === 'reply') {
      if (!(p.tool === 'note' || (p.tool === 'message' && p.reply)))
        throw no(403, 'This message doesn’t take replies.');
      const t = text();
      await this.change(() => {
        p.thread.push({ who: me.id, by: 'player', text: t, at: now });
        p.moved.dm = now;
        p.seen[me.id] = now;
        return [p];
      });
      return;
    }
    if (b.do !== 'answer' || !asks(p.tool)) throw no(403, 'Only the DM can do that.');
    if (!isOpen(p, now)) throw no(409, p.tool === 'vote' ? 'This vote is closed.' : 'This is closed.');
    if (p.offer) {
      const c = String(b.who);
      if (!p.offer.chars.includes(c) || this.w.person(c)?.owner !== me.id) throw no(403, 'That isn’t your character.');
      await this.choose(p, c, b.value, me.id);
      return;
    }
    let key = me.id;
    let a: Answer;
    if (p.roll) {
      key = String(b.who);
      if (!p.roll.chars.includes(key) || this.w.person(key)?.owner !== me.id)
        throw no(403, 'That isn’t your character.');
      if (p.answers[key]) throw no(409, 'That roll was already made.');
      a = this.rolled(p, key, b);
    } else if (p.options) {
      const v = [...new Set(Array.isArray(b.value) ? b.value : [])].filter(
        (i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < p.options!.length,
      );
      if (!v.length || (!p.multi && v.length > 1)) throw no(400, p.multi ? 'Choose at least one.' : 'Choose one.');
      a = { v, at: now };
    } else if (p.kind === 'number') {
      const n = Number(b.value);
      if (b.value === '' || b.value === null || !Number.isFinite(n) || Math.abs(n) > 1e9)
        throw no(400, 'Enter a number.');
      a = { v: n, at: now };
    } else {
      const t = String(b.value ?? '').trim();
      if (!t) throw no(400, 'Write something first.');
      if (t.length > 4000) throw no(400, 'That’s too long.');
      a = { v: t, at: now };
    }
    await this.change(() => {
      if (p.roll && p.answers[key]) throw no(409, 'That roll was already made.');
      if (p.closed) throw no(409, 'This is closed.');
      p.answers[key] = a;
      p.seen[me.id] = now;
      return [p];
    });
  }
}
