/** Keeps the tournament: who may vote, bet and wager, and when. */
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Person } from '../shared/fight/index.ts';
import {
  board,
  byTeams,
  chipsOf,
  coinsOf,
  isOpen,
  landsOn,
  NEW,
  playerTourney,
  pool,
  rerollsLeft,
  RULES,
  type Tourney as State,
  type Trial,
} from '../shared/tourney.ts';
import type { Profile } from '../shared/types.ts';
import { no } from './http.ts';
import { newId, writeJson } from './shelf.ts';
import type { Store } from './store.ts';
import type { Program } from '../shared/game.ts';
import { id, words } from './fields.ts';

const n = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const ends = { open: z.boolean(), ends: z.number().optional() };
const points = z.array(n(0, 1000)).max(30);
const word = z.string().trim().min(1).max(30);
const rules = z.object({
  betting: z.boolean(),
  coin: word,
  coins: word,
  doubles: z.boolean(),
  pick: word,
  start: n(0, 10_000),
  maxBet: n(1, 10_000),
  places: points,
  team: n(0, 1000),
  mvp: n(0, 1000),
  crowd: n(0, 1000),
  payRival: n(0, 100),
  paySelf: n(0, 100),
  payTop: n(0, 100),
  top: n(1, 30),
  payTeam: n(0, 100),
  ticket: n(0, 1000),
  ticketMax: n(0, 20),
  reroll: n(0, 1000),
  rerollMax: n(0, 100),
  wagers: n(0, 30),
  swap: n(0, 10_000),
  swapAbove: n(0, 10_000),
  swapCap: n(0, 1000),
});
const game = z.object({ id, name: words(200).min(1), text: words(2000).optional(), team: z.boolean().optional() });
const side = z.object({ id, name: words(200).min(1), who: z.array(id).max(60) });
const result = z.object({
  places: z.array(z.array(id).min(1).max(60)).max(60),
  points: points.optional(),
  mvp: z.array(id).max(60).optional(),
  crowd: z.array(id).max(60).optional(),
});
const trial = z.object({
  id,
  name: words(200).min(1),
  text: words(2000).optional(),
  games: z.array(game).max(12),
  secret: z.boolean().optional(),
  shown: z.boolean().optional(),
  vote: z.object({ ...ends, for: z.record(id, id), more: z.record(id, z.array(id).max(20)) }).optional(),
  chosen: id.optional(),
  drawn: z
    .object({ at: z.number(), roll: z.number(), of: z.number(), list: z.array(z.object({ game: id, n: z.number() })) })
    .optional(),
  bets: z
    .object({
      ...ends,
      list: z.record(id, z.object({ on: id, kind: z.enum(['win', 'top']), n: n(1, 10_000) })),
    })
    .optional(),
  duels: z
    .array(z.object({ id, from: id, to: id, n: n(1, 10_000), yes: z.boolean().optional() }))
    .max(500)
    .optional(),
  sides: z.array(side).max(30).optional(),
  result: result.optional(),
});
const prepared = trial.pick({ id: true, name: true, text: true, games: true, secret: true });
const state = z.object({
  on: z.boolean(),
  name: words(200),
  rules,
  folk: z.array(z.object({ id, name: z.string(), owner: z.string() })).max(60),
  trials: z.array(trial).max(40),
  now: id.optional(),
  aces: z.record(id, id),
  aceOpen: z.boolean(),
  extra: z
    .array(
      z.object({
        id,
        at: z.number(),
        who: id,
        points: n(-10_000, 10_000),
        chips: n(-10_000, 10_000),
        why: z.string().max(300),
        trial: id.optional(),
        reroll: z.boolean().optional(),
      }),
    )
    .max(3000),
  finished: z.boolean().optional(),
});

interface World {
  people: () => Person[];
  profiles: () => Profile[];
  tell: () => void;
}

export class Tourney {
  private s: State = structuredClone(NEW);
  private file: string;
  private store: Store;
  private w: World;
  private clock: ReturnType<typeof setTimeout> | undefined;
  constructor(store: Store, data: string, w: World) {
    this.store = store;
    this.w = w;
    this.file = path.join(data, 'tournament.json');
    try {
      const have = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const r = state.safeParse({ ...NEW, ...have, rules: { ...RULES, ...have.rules } });
      if (!r.success) throw new Error('not valid');
      this.s = r.data;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        store.problems.push(
          'tournament.json couldn’t be read, so the tournament starts empty. The old file was kept as tournament.broken.json.',
        );
        try {
          fs.copyFileSync(this.file, path.join(data, 'tournament.broken.json'));
        } catch {
          /* nothing to keep */
        }
      }
    }
    this.wind();
  }
  stop() {
    clearTimeout(this.clock);
  }
  /** When a vote or the betting runs out of time, everyone hears of it. */
  private wind() {
    clearTimeout(this.clock);
    const next = Math.min(
      ...this.s.trials
        .flatMap((t) => [t.vote, t.bets])
        .filter((x) => x?.open && x.ends !== undefined && x.ends > Date.now())
        .map((x) => x!.ends!),
    );
    if (!Number.isFinite(next)) return;
    this.clock = setTimeout(
      () => {
        this.w.tell();
        this.wind();
      },
      Math.min(next - Date.now(), 2 ** 31 - 1) + 20,
    );
    this.clock.unref();
  }
  /** The change is worked out on a copy, one at a time, and only kept once it is saved. */
  private change(f: (s: State) => void) {
    return this.store.lock('tourney', async () => {
      const next = structuredClone(this.s);
      f(next);
      await writeJson(this.file, next);
      this.s = next;
      this.wind();
      this.w.tell();
    });
  }
  view(me?: Profile) {
    const now = Date.now();
    if (me?.role === 'dm')
      return {
        all: this.s,
        now,
        people: this.w.people().map((p) => ({
          id: p.id,
          name: p.name,
          owner: p.owner,
          player: this.w.profiles().find((x) => x.id === p.owner)?.name ?? '',
        })),
      };
    if (!this.s.on) return { now };
    return me ? { seen: playerTourney(this.s, me.id, now), now } : { board: board(this.s, now), now };
  }

  // ---- for game files: what was prepared, without who takes part and what happened
  program(): Program {
    return {
      name: this.s.name,
      rules: this.s.rules,
      trials: this.s.trials.map(({ id, name, text, games, secret }) => ({
        id,
        name,
        ...(text ? { text } : {}),
        games,
        ...(secret ? { secret } : {}),
      })),
    };
  }
  get running() {
    return this.s.on;
  }
  checkProgram(raw: unknown): Program {
    const r = state
      .pick({ name: true })
      .extend({ rules, trials: z.array(prepared).max(40) })
      .safeParse(raw);
    if (!r.success) throw no(400, `${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}`);
    return r.data;
  }
  /** the whole tournament, with who takes part and what happened, to put it back later */
  raw = (): unknown => structuredClone(this.s);
  async putRaw(raw: unknown) {
    const r = state.safeParse(raw);
    if (r.success)
      await this.change((s) => {
        for (const k of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[k];
        Object.assign(s, r.data);
      });
  }
  shut = () =>
    this.change((s) => {
      s.on = false;
    });
  /** No program at all. Those who take part stay. */
  empty = () =>
    this.change((s) => {
      const { folk } = s;
      for (const k of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[k];
      Object.assign(s, structuredClone(NEW), { folk });
    });
  /** something was already played, so a new program means starting over */
  get played() {
    return this.s.trials.some((t) => t.vote || t.result);
  }
  /** Takes the place of the whole program here. Those who take part stay. */
  async take(p: Program) {
    if (this.s.trials.length)
      await writeJson(path.join(path.dirname(this.file), 'trash', `tournament-${Date.now()}.json`), this.s);
    await this.change((s) => {
      Object.assign(s, structuredClone(NEW), { folk: s.folk, name: p.name, rules: p.rules, trials: p.trials });
      delete s.now;
      delete s.finished;
    });
  }

  async handle(me: Profile, b: any) {
    const dm = me.role === 'dm';
    const find = (s: State, x: unknown): Trial => {
      const t = s.trials.find((y) => y.id === x);
      if (!t) throw no(404, 'That round was deleted.');
      return t;
    };
    const who = (s: State): string => {
      const f = s.folk.find((y) => y.id === b.who);
      if (!f) throw no(404, 'That character isn’t in the tournament.');
      if (!dm && f.owner !== me.id) throw no(403, 'That isn’t your character.');
      return f.id;
    };
    /** The trial that is on. Players can't touch any other. */
    const on = (s: State) => {
      if (!s.on && !dm) throw no(409, 'The tournament is closed right now.');
      const t = find(s, dm && b.trial ? b.trial : s.now);
      if (!dm && t.secret && !t.shown) throw no(404, 'Nothing is on right now.');
      return t;
    };
    const whole = (v: unknown, lo: number, hi: number, say: string) => {
      const x = Number(v);
      if (!Number.isInteger(x) || x < lo || x > hi) throw no(400, say);
      return x;
    };
    const now = Date.now();
    switch (b.do) {
      // ---- what a player can do for their own character, and a DM for anyone
      case 'ace':
        await this.change((s) => {
          const w = who(s);
          if (!s.on && !dm) throw no(409, 'The tournament is closed right now.');
          if (!s.aceOpen && !dm) throw no(409, 'It’s too late to choose now.');
          if (b.trial === null) {
            delete s.aces[w];
            return;
          }
          const t = find(s, b.trial);
          if (t.secret) throw no(400, 'That one can’t be chosen.');
          s.aces[w] = t.id;
        });
        break;
      case 'vote':
        await this.change((s) => {
          const w = who(s);
          const t = on(s);
          if (!isOpen(t.vote, now)) throw no(409, 'This vote is closed.');
          if (!t.games.some((g) => g.id === b.game)) throw no(400, 'Choose one of the games.');
          t.vote!.for[w] = b.game;
        });
        break;
      case 'ticket':
        await this.change((s) => {
          const w = who(s);
          const t = on(s);
          if (!isOpen(t.vote, now)) throw no(409, 'This vote is closed.');
          if (b.game === null) {
            delete t.vote!.more[w];
            return;
          }
          if (!t.vote!.for[w]) throw no(400, 'Vote first.');
          if (!t.games.some((g) => g.id === b.game)) throw no(400, 'Choose one of the games.');
          const have = t.vote!.more[w] ?? [];
          const most = s.rules.betting ? s.rules.ticketMax : 0;
          if (have.length >= most)
            throw no(400, most ? `No more than ${most} extra in one vote.` : 'Extra tickets aren’t sold.');
          if (chipsOf(s, w) < s.rules.ticket) throw no(400, `Not enough ${s.rules.coins}.`);
          t.vote!.more[w] = [...have, b.game];
        });
        break;
      case 'bet':
        await this.change((s) => {
          const w = who(s);
          const t = on(s);
          if (!isOpen(t.bets, now) || t.result) throw no(409, 'Betting is closed.');
          const had = t.bets!.list[w];
          if (!b.bet) {
            delete t.bets!.list[w];
            return;
          }
          const teams = !!t.sides?.length && byTeams(t);
          if (!(teams ? t.sides!.some((x) => x.id === b.bet.on) : s.folk.some((x) => x.id === b.bet.on)))
            throw no(400, teams ? 'Bet on one of the teams.' : 'Choose who to bet on.');
          const most = Math.min(s.rules.maxBet, chipsOf(s, w) + (had?.n ?? 0));
          if (most < 1) throw no(400, `No ${s.rules.coins} left to bet.`);
          t.bets!.list[w] = {
            on: b.bet.on,
            kind: b.bet.kind === 'top' && !teams ? 'top' : 'win',
            n: whole(b.bet.n, 1, most, `Bet 1 to ${most}.`),
          };
        });
        break;
      case 'duel':
        await this.change((s) => {
          const w = who(s);
          const t = on(s);
          if (!isOpen(t.bets, now) || t.result) throw no(409, 'Wagers are closed.');
          if (b.to === w || !s.folk.some((x) => x.id === b.to)) throw no(400, 'Choose a rival.');
          if (t.duels?.some((d) => (d.from === w && d.to === b.to) || (d.from === b.to && d.to === w)))
            throw no(409, 'You two already have a wager.');
          if ((t.duels ?? []).filter((d) => d.from === w || d.to === w).length >= s.rules.wagers)
            throw no(400, s.rules.wagers ? `No more than ${s.rules.wagers} in one round.` : 'There are no wagers.');
          const most = Math.min(s.rules.maxBet, chipsOf(s, w));
          if (most < 1) throw no(400, `No ${s.rules.coins} left to wager.`);
          t.duels = [
            ...(t.duels ?? []),
            { id: newId(), from: w, to: b.to, n: whole(b.n, 1, most, `Wager 1 to ${most}.`) },
          ];
        });
        break;
      case 'duel-yes':
      case 'duel-no':
        await this.change((s) => {
          const t = on(s);
          const d = t.duels?.find((x) => x.id === b.id);
          if (!d) throw no(404, 'That wager was taken back.');
          const own = (x: string) => dm || s.folk.find((f) => f.id === x)?.owner === me.id;
          if (b.do === 'duel-no') {
            if (!own(d.from) && !own(d.to)) throw no(403, 'That isn’t your wager.');
            if (d.yes && !dm) throw no(409, 'A wager both agreed to stands.');
            t.duels = t.duels!.filter((x) => x !== d);
            return;
          }
          if (!own(d.to)) throw no(403, 'That isn’t yours to accept.');
          if (d.yes) return;
          if (!isOpen(t.bets, now) || t.result) throw no(409, 'Wagers are closed.');
          for (const x of [d.from, d.to])
            if (chipsOf(s, x) < d.n)
              throw no(
                400,
                `${s.folk.find((f) => f.id === x)?.name ?? 'Someone'} doesn’t have ${coinsOf(d.n, s.rules)} any more.`,
              );
          d.yes = true;
        });
        break;
      case 'reroll':
        await this.change((s) => {
          const w = who(s);
          const t = on(s);
          if (!rerollsLeft(s, w) && !dm) throw no(409, 'No rerolls left in this round.');
          if (chipsOf(s, w) < s.rules.reroll) throw no(400, `Not enough ${s.rules.coins}.`);
          s.extra.push({
            id: newId(),
            at: now,
            who: w,
            points: 0,
            chips: -s.rules.reroll,
            why: 'Reroll',
            trial: t.id,
            reroll: true,
          });
        });
        break;
      default:
        if (!dm) throw no(403, 'Only a DM can do that.');
        await this.change((s) => this.run(s, b, find, now));
    }
    return this.view(me);
  }
  private run(s: State, b: any, find: (s: State, x: unknown) => Trial, now: number) {
    const check = <T>(schema: z.ZodType<T>, v: unknown): T => {
      const r = schema.safeParse(v);
      if (!r.success)
        throw no(400, `That can’t be saved. ${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}`);
      return r.data;
    };
    const time = () => {
      const x = Number(b.seconds);
      return Number.isFinite(x) && x > 0 && x <= 36_000 ? { ends: now + x * 1000 } : {};
    };
    const known = new Set(s.folk.map((f) => f.id));
    switch (b.do) {
      case 'set':
        if (typeof b.on === 'boolean') s.on = b.on;
        if (typeof b.aceOpen === 'boolean') s.aceOpen = b.aceOpen;
        if (typeof b.finished === 'boolean') s.finished = b.finished || undefined;
        if (b.name !== undefined) s.name = check(words(200), b.name) || 'Tournament';
        if (b.rules) s.rules = check(rules, { ...s.rules, ...b.rules });
        break;
      case 'folk': {
        const l = this.w.people();
        const old = new Map(s.folk.map((f) => [f.id, f]));
        s.folk = [...new Set(check(z.array(id).max(60), b.ids))].flatMap((x) => {
          const p = l.find((q) => q.id === x);
          return p ? [{ id: p.id, name: p.name, owner: p.owner }] : (old.get(x) ?? []);
        });
        for (const t of s.trials)
          if (t.vote && !t.chosen)
            for (const l of [t.vote.for, t.vote.more])
              for (const w of Object.keys(l)) if (!s.folk.some((f) => f.id === w)) delete l[w];
        break;
      }
      case 'trial': {
        const x = check(prepared, b.trial);
        const i = s.trials.findIndex((t) => t.id === x.id);
        if (i >= 0) {
          const was = s.trials[i];
          const gone = (g: string) => !x.games.some((y) => y.id === g);
          if (
            [
              ...Object.values(was.vote?.for ?? {}),
              ...Object.values(was.vote?.more ?? {}).flat(),
              was.chosen ?? x.games[0]?.id,
            ].some((g) => g && gone(g))
          )
            throw no(409, 'Someone voted for a game you removed. Clear this round first.');
          s.trials[i] = { ...was, text: undefined, secret: undefined, ...x };
          if (x.secret) for (const [w, a] of Object.entries(s.aces)) if (a === x.id) delete s.aces[w];
        } else {
          if (s.trials.length >= 40) throw no(400, 'That’s the most rounds there can be.');
          s.trials.push(x);
        }
        break;
      }
      case 'trial-off':
        find(s, b.trial);
        s.trials = s.trials.filter((t) => t.id !== b.trial);
        s.extra = s.extra.filter((e) => e.trial !== b.trial);
        for (const [w, a] of Object.entries(s.aces)) if (a === b.trial) delete s.aces[w];
        if (s.now === b.trial) s.now = undefined;
        break;
      case 'move': {
        const i = s.trials.indexOf(find(s, b.trial));
        const j = Math.max(0, Math.min(s.trials.length - 1, i + (b.by > 0 ? 1 : -1)));
        s.trials.splice(j, 0, ...s.trials.splice(i, 1));
        break;
      }
      case 'go': {
        const t = find(s, b.trial);
        s.now = t.id;
        t.shown = true;
        break;
      }
      case 'stop':
        s.now = undefined;
        break;
      // back to before anyone voted; the trial itself stays as it was prepared
      case 'fresh': {
        const t = find(s, b.trial);
        s.trials[s.trials.indexOf(t)] = {
          id: t.id,
          name: t.name,
          ...(t.text ? { text: t.text } : {}),
          games: t.games,
          ...(t.secret ? { secret: true } : {}),
        };
        s.extra = s.extra.filter((e) => e.trial !== t.id);
        if (s.now === t.id) s.now = undefined;
        break;
      }
      case 'vote-open': {
        const t = find(s, b.trial);
        if (t.games.length < 2) throw no(400, 'Give this round at least two games first.');
        if (t.result) throw no(409, 'This round already has a result.');
        s.now = t.id;
        t.shown = true;
        t.chosen = undefined;
        t.drawn = undefined;
        t.vote = { for: t.vote?.for ?? {}, more: t.vote?.more ?? {}, open: true, ...time() };
        s.aceOpen = false;
        break;
      }
      case 'vote-close': {
        const t = find(s, b.trial);
        if (t.vote) {
          t.vote.open = false;
          delete t.vote.ends;
        }
        break;
      }
      case 'draw': {
        const t = find(s, b.trial);
        const p = pool(t);
        if (!t.vote || !p.of) throw no(400, 'Nobody has voted. Choose the game yourself instead.');
        if (t.drawn) throw no(409, 'It was already drawn.');
        t.vote.open = false;
        delete t.vote.ends;
        const roll = randomInt(1, p.of + 1);
        t.chosen = landsOn(p.list, roll);
        t.drawn = { at: now, roll, of: p.of, list: p.list };
        break;
      }
      case 'choose': {
        const t = find(s, b.trial);
        if (b.game !== null && !t.games.some((g) => g.id === b.game)) throw no(400, 'Choose one of the games.');
        if (t.chosen !== b.game && t.bets && Object.keys(t.bets.list).length)
          throw no(409, 'There are already bets on this game. Take them back first.');
        if (t.vote) {
          t.vote.open = false;
          delete t.vote.ends;
        }
        t.chosen = b.game ?? undefined;
        t.drawn = undefined;
        if (t.chosen) s.aceOpen = false;
        break;
      }
      case 'sides': {
        const t = find(s, b.trial);
        const l = check(z.array(side).max(30), b.sides);
        if (l.some((x) => known.has(x.id))) throw no(400, 'Unknown team.');
        if (t.bets && Object.values(t.bets.list).some((x) => !known.has(x.on) && !l.some((y) => y.id === x.on)))
          throw no(409, 'Someone bet on a team you removed.');
        t.sides = l.map((x) => ({ ...x, who: x.who.filter((y) => known.has(y)) }));
        break;
      }
      case 'bets-open': {
        const t = find(s, b.trial);
        if (!s.rules.betting) throw no(409, 'There are no bets in this tournament.');
        if (t.result) throw no(409, 'This round already has a result.');
        if (byTeams(t) && (t.sides?.length ?? 0) < 2) throw no(400, 'Set up the teams first.');
        s.now = t.id;
        t.shown = true;
        t.bets = { list: t.bets?.list ?? {}, open: true, ...time() };
        break;
      }
      case 'bets-close': {
        const t = find(s, b.trial);
        if (t.bets) {
          t.bets.open = false;
          delete t.bets.ends;
        }
        t.duels = t.duels?.filter((d) => d.yes);
        break;
      }
      case 'bets-back': {
        const t = find(s, b.trial);
        t.bets = undefined;
        t.duels = undefined;
        break;
      }
      case 'result': {
        const t = find(s, b.trial);
        const r = check(result, b.result);
        if (!t.chosen) {
          if (t.games.length === 1) t.chosen = t.games[0].id;
          else throw no(400, 'Choose which game was played first.');
        }
        const ids = byTeams(t) ? new Set((t.sides ?? []).map((x) => x.id)) : known;
        const all = r.places.flat();
        if (!all.length) throw no(400, 'Say who came first.');
        if (
          all.some((x) => !ids.has(x)) ||
          new Set(all).size < all.length ||
          [...(r.mvp ?? []), ...(r.crowd ?? [])].some((x) => !known.has(x))
        )
          throw no(400, 'Someone is listed twice, or isn’t in the tournament.');
        t.shown = true;
        if (t.vote) {
          t.vote.open = false;
          delete t.vote.ends;
        }
        if (t.bets) {
          t.bets.open = false;
          delete t.bets.ends;
        }
        t.duels = t.duels?.filter((d) => d.yes);
        t.result = r;
        s.aceOpen = false;
        break;
      }
      case 'result-off': {
        const t = find(s, b.trial);
        t.result = undefined;
        break;
      }
      case 'give': {
        const l = check(z.array(id).min(1).max(60), b.ids).filter((x) => known.has(x));
        const x = check(z.object({ points: n(-1000, 1000), chips: n(-1000, 1000), why: words(300) }), {
          points: b.points ?? 0,
          chips: b.chips ?? 0,
          why: b.why ?? '',
        });
        if (!x.points && !x.chips) throw no(400, 'Enter an amount.');
        for (const w of l)
          s.extra.push({
            id: newId(),
            at: now,
            who: w,
            ...x,
            why: x.why || 'From the DM',
            ...(s.now ? { trial: s.now } : {}),
          });
        break;
      }
      case 'give-off':
        s.extra = s.extra.filter((e) => e.id !== b.id);
        break;
      case 'over':
        s.trials = s.trials.map((t) => ({
          id: t.id,
          name: t.name,
          ...(t.text ? { text: t.text } : {}),
          games: t.games,
          ...(t.secret ? { secret: true } : {}),
        }));
        s.extra = [];
        s.aces = {};
        s.aceOpen = true;
        s.now = undefined;
        s.finished = undefined;
        break;
      default:
        throw no(400, 'Unknown request.');
    }
  }
}
