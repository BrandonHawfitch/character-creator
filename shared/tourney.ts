/**
 * A tournament: a program of rounds ("trials" in the code), votes with tickets, points by place, and tokens to bet ("chips").
 * What players call the tokens and the round that counts double is up to the DM, who can also do without either.
 * Points and Chips are never stored as totals. They are worked out from what happened, so correcting a result corrects everything after it.
 */
import { ordinal } from './util.ts';
interface Folk {
  /** the character */ id: string;
  name: string;
  /** the profile that plays them */ owner: string;
}
export interface Rules {
  /** tokens to bet are in the game */ betting: boolean;
  /** what one is called, and several */ coin: string;
  coins: string;
  /** everyone picks one round whose points count double */ doubles: boolean;
  /** what that pick is called */ pick: string;
  start: number;
  maxBet: number;
  /** points for 1st, 2nd, 3rd… */ places: number[];
  /** for each member of a winning team */ team: number;
  mvp: number;
  crowd: number;
  /** profit for each Chip bet, on top of the bet itself */ payRival: number;
  paySelf: number;
  payTop: number;
  top: number;
  payTeam: number;
  ticket: number;
  ticketMax: number;
  reroll: number;
  rerollMax: number;
  /** wagers a player may have in one trial */ wagers: number;
  /** at the end: one point for every so many Chips above a number, up to a limit */ swap: number;
  swapAbove: number;
  swapCap: number;
}
export const RULES: Rules = {
  betting: true,
  coin: 'Chip',
  coins: 'Chips',
  doubles: true,
  pick: 'Ace',
  start: 10,
  maxBet: 5,
  places: [5, 3, 1],
  team: 4,
  mvp: 1,
  crowd: 1,
  payRival: 2,
  paySelf: 1,
  payTop: 1,
  top: 3,
  payTeam: 1,
  ticket: 2,
  ticketMax: 1,
  reroll: 3,
  rerollMax: 1,
  wagers: 30,
  swap: 5,
  swapAbove: 0,
  swapCap: 3,
};
/** The more teams there are, the harder it is to pick the right one. */
export const teamPay = (r: Pick<Rules, 'payTeam'>, teams: number) => r.payTeam * Math.max(1, teams - 1);
export interface Game {
  id: string;
  name: string;
  text?: string;
  /** won by teams */ team?: boolean;
}
export interface Bet {
  on: string;
  kind: 'win' | 'top';
  n: number;
}
export interface Duel {
  id: string;
  from: string;
  to: string;
  n: number;
  yes?: boolean;
}
export interface Side {
  id: string;
  name: string;
  who: string[];
}
export interface Result {
  /** best first; several in one place are tied. Teams in a team game. */ places: string[][];
  /** instead of the usual points */ points?: number[];
  mvp?: string[];
  crowd?: string[];
}
export interface Trial {
  id: string;
  name: string;
  /** what players are told about it before the vote */ text?: string;
  games: Game[];
  /** players don't know there is such a trial */ secret?: boolean;
  /** players see its games */ shown?: boolean;
  vote?: { open: boolean; ends?: number; for: Record<string, string>; more: Record<string, string[]> };
  chosen?: string;
  drawn?: { at: number; roll: number; of: number; list: { game: string; n: number }[] };
  bets?: { open: boolean; ends?: number; list: Record<string, Bet> };
  duels?: Duel[];
  sides?: Side[];
  result?: Result;
}
/** Given or taken by hand, or spent on a reroll. */
export interface Extra {
  id: string;
  at: number;
  who: string;
  points: number;
  chips: number;
  why: string;
  trial?: string;
  reroll?: boolean;
}
export interface Tourney {
  on: boolean;
  name: string;
  rules: Rules;
  folk: Folk[];
  trials: Trial[];
  /** the trial that is on */ now?: string;
  aces: Record<string, string>;
  aceOpen: boolean;
  extra: Extra[];
  finished?: boolean;
}
/** "3 Chips", in the DM’s words. */
export const coinsOf = (n: number, r: Pick<Rules, 'coin' | 'coins'>) => `${n} ${n === 1 ? r.coin : r.coins}`;
export const NEW: Tourney = {
  on: false,
  name: 'Tournament',
  rules: RULES,
  folk: [],
  trials: [],
  aces: {},
  aceOpen: true,
  extra: [],
};

export interface Entry {
  who: string;
  points: number;
  chips: number;
  why: string;
  trial?: string;
  /** a bet that isn't settled */ waits?: boolean;
  extra?: string;
}
export const isOpen = (x: { open: boolean; ends?: number } | undefined, now: number) =>
  !!x?.open && (x.ends === undefined || now < x.ends);
export const gameOf = (t: Trial) => t.games.find((g) => g.id === t.chosen);
export const byTeams = (t: Trial) => !!gameOf(t)?.team;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The draw pool. Bought tickets can't break a unanimous vote, so then they don't count and cost nothing. */
export function pool(t: Trial): { list: { game: string; n: number }[]; of: number; sure: boolean } {
  const votes = Object.values(t.vote?.for ?? {});
  const sure = votes.length > 0 && votes.every((g) => g === votes[0]);
  const all = sure ? votes : [...votes, ...Object.values(t.vote?.more ?? {}).flat()];
  return {
    list: t.games.map((g) => ({ game: g.id, n: all.filter((x) => x === g.id).length })).filter((x) => x.n),
    of: all.length,
    sure,
  };
}
/** Whose tickets a roll of 1 to `of` lands on. */
export function landsOn(list: { game: string; n: number }[], roll: number) {
  let left = roll;
  for (const x of list) {
    left -= x.n;
    if (left <= 0) return x.game;
  }
  return list.at(-1)!.game;
}

/** The place of a person or a team: 1 for first, or Infinity when they aren't among the results. Two who tie for 1st leave no 2nd. */
export function placeOf(t: Trial, id: string): number {
  let before = 0;
  for (const g of t.result?.places ?? []) {
    if (g.includes(id)) return before + 1;
    before += g.length;
  }
  return Infinity;
}
const sideOf = (t: Trial, who: string) => t.sides?.find((s) => s.who.includes(who));
/** A person's place, through their team when it was a team game. */
export const placed = (t: Trial, who: string) => (byTeams(t) ? placeOf(t, sideOf(t, who)?.id ?? '') : placeOf(t, who));
export const pointsFor = (t: Trial, r: Rules) => t.result?.points ?? (byTeams(t) ? [r.team] : r.places);

/** Everything that gave or took points and Chips, in order. */
export function ledger(t: Tourney): Entry[] {
  const r = t.rules;
  const nm = (id: string, x?: Trial) =>
    t.folk.find((f) => f.id === id)?.name ?? x?.sides?.find((s) => s.id === id)?.name ?? 'someone';
  const out: Entry[] = [];
  const here = new Set(t.folk.map((f) => f.id));
  for (const x of t.trials) {
    const add = (who: string, points: number, chips: number, why: string, more: Partial<Entry> = {}) => {
      if (here.has(who) && (points || chips || more.waits)) out.push({ who, points, chips, why, trial: x.id, ...more });
    };
    const { sure } = pool(x);
    const voting = !!x.vote?.open;
    if (!sure || voting)
      for (const [who, l] of Object.entries(x.vote?.more ?? {}))
        add(
          who,
          0,
          -r.ticket * l.length,
          `${plural(l.length, 'extra ticket')} for ${x.games.find((g) => g.id === l[0])?.name ?? 'a game'}`,
        );
    const done = x.result;
    if (done) {
      const pts = pointsFor(x, r);
      for (const f of t.folk) {
        const p = placed(x, f.id);
        const got = pts[p - 1] ?? 0;
        const ace = r.doubles && t.aces[f.id] === x.id;
        add(
          f.id,
          got * (ace ? 2 : 1),
          0,
          `${byTeams(x) ? `${sideOf(x, f.id)?.name ?? 'Their team'}: ` : ''}${ordinal(p)} place${ace ? `, doubled by their ${r.pick}` : ''}`,
        );
      }
      for (const w of done.mvp ?? []) add(w, r.mvp, 0, 'Most valuable player');
      for (const w of done.crowd ?? []) add(w, r.crowd, 0, 'Crowd favorite');
    }
    for (const [who, b] of Object.entries(x.bets?.list ?? {})) {
      const why = `Bet on ${b.on === who ? 'themselves' : nm(b.on, x)}${b.kind === 'top' ? ` for the top ${r.top}` : ' to win'}`;
      if (!done) {
        add(who, 0, -b.n, why, { waits: true });
        continue;
      }
      const p = placeOf(x, b.on);
      const won = b.kind === 'top' ? p <= r.top : p === 1;
      const pay =
        b.kind === 'top'
          ? r.payTop
          : x.sides?.some((s) => s.id === b.on)
            ? teamPay(r, x.sides.length)
            : b.on === who
              ? r.paySelf
              : r.payRival;
      add(who, 0, won ? b.n * pay : -b.n, `${why}: ${won ? 'won' : 'lost'}`);
    }
    for (const d of x.duels ?? []) {
      if (!d.yes) continue;
      const [a, b] = [placed(x, d.from), placed(x, d.to)];
      for (const [who, other, mine, theirs] of [
        [d.from, d.to, a, b],
        [d.to, d.from, b, a],
      ] as const) {
        const why = `Wager against ${nm(other)}`;
        if (!done) add(who, 0, -d.n, why, { waits: true });
        else if (mine !== theirs) add(who, 0, mine < theirs ? d.n : -d.n, `${why}: ${mine < theirs ? 'won' : 'lost'}`);
      }
    }
    for (const e of t.extra) if (e.trial === x.id) add(e.who, e.points, e.chips, e.why, { extra: e.id });
  }
  for (const e of t.extra)
    if (here.has(e.who) && !t.trials.some((x) => x.id === e.trial))
      out.push({ who: e.who, points: e.points, chips: e.chips, why: e.why, extra: e.id });
  if (t.finished && r.betting)
    for (const f of t.folk) {
      const chips = r.start + out.reduce((n, e) => n + (e.who === f.id ? e.chips : 0), 0);
      const pts = r.swap > 0 ? Math.min(r.swapCap, Math.max(0, Math.floor((chips - r.swapAbove) / r.swap))) : 0;
      if (pts) out.push({ who: f.id, points: pts, chips: 0, why: `${r.coins} left over: ${chips}` });
    }
  return out;
}
export interface Standing {
  id: string;
  name: string;
  rank: number;
  points: number;
  chips: number;
}
/** Leftover Chips break ties, once it's over. */
export function standings(t: Tourney, l = ledger(t)): Standing[] {
  const all = t.folk.map((f) => ({
    id: f.id,
    name: f.name,
    points: l.reduce((n, e) => n + (e.who === f.id ? e.points : 0), 0),
    chips: t.rules.start + l.reduce((n, e) => n + (e.who === f.id ? e.chips : 0), 0),
  }));
  const ahead = (a: (typeof all)[0], b: (typeof all)[0]) => b.points - a.points || (t.finished ? b.chips - a.chips : 0);
  return all
    .sort((a, b) => ahead(a, b) || a.name.localeCompare(b.name))
    .map((x) => ({ ...x, rank: 1 + all.filter((y) => ahead(y, x) < 0).length }));
}
export const chipsOf = (t: Tourney, who: string) => standings(t).find((s) => s.id === who)?.chips ?? 0;
export const rerollsLeft = (t: Tourney, who: string) =>
  Math.max(
    0,
    (t.rules.betting ? t.rules.rerollMax : 0) -
      t.extra.filter((e) => e.reroll && e.who === who && e.trial === t.now).length,
  );

/** A trial as everyone may know it. Nothing of a secret one is in here but that it exists; votes only as a number until they close, bets never. */
export interface SeenTrial {
  id: string;
  name: string;
  text?: string;
  now?: boolean;
  games?: Game[];
  vote?: { open: boolean; ends?: number; cast: number; pool?: { game: string; n: number }[] };
  chosen?: string;
  drawn?: { at: number; roll: number; of: number };
  bets?: { open: boolean; ends?: number; made: number };
  sides?: { id: string; name: string; who: string[] }[];
  places?: { place: number; names: string[]; points: number }[];
  mvp?: string[];
  crowd?: string[];
}
export interface Mine {
  id: string;
  name: string;
  rank: number;
  points: number;
  chips: number;
  ace?: string;
  rerolls: number;
  vote?: string;
  more: string[];
  bet?: Bet;
  duels: (Duel & { other: string; asks: boolean })[];
  history: Entry[];
}
export interface Board {
  name: string;
  finished?: boolean;
  people: number;
  standings: { id: string; name: string; rank: number; points: number }[];
  trials: SeenTrial[];
  /** how many more there are that players may know of, but not what they are */ secrets?: number;
  now?: string;
}
export interface PlayerTourney extends Board {
  rules: Rules;
  /** they may choose or change their Ace */ aceOpen: boolean;
  aceFor: string[];
  folk: { id: string; name: string }[];
  mine: Mine[];
}

export function board(t: Tourney, now: number): Board {
  const nm = (id: string) => t.folk.find((f) => f.id === id)?.name ?? 'Someone';
  const seen = t.trials.filter((x) => !x.secret || x.shown);
  const secrets = t.trials.length - seen.length;
  return {
    name: t.name,
    ...(t.finished ? { finished: true } : {}),
    people: t.folk.length,
    ...(secrets ? { secrets } : {}),
    standings: standings(t).map(({ id, name, rank, points }) => ({ id, name, rank, points })),
    ...(seen.some((x) => x.id === t.now) ? { now: t.now } : {}),
    trials: seen.map((x): SeenTrial => {
      const open = isOpen(x.vote, now);
      const p = pool(x);
      const pts = pointsFor(x, t.rules);
      let before = 0;
      return {
        id: x.id,
        name: x.name,
        ...(x.text ? { text: x.text } : {}),
        ...(x.id === t.now ? { now: true } : {}),
        ...(x.shown ? { games: x.games } : x.chosen ? { games: x.games.filter((g) => g.id === x.chosen) } : {}),
        ...(x.vote
          ? {
              vote: {
                open,
                ...(x.vote.ends && open ? { ends: x.vote.ends } : {}),
                cast: Object.keys(x.vote.for).length,
                ...(open || !x.shown ? {} : { pool: p.list }),
              },
            }
          : {}),
        ...(x.chosen ? { chosen: x.chosen } : {}),
        ...(x.drawn && x.shown ? { drawn: { at: x.drawn.at, roll: x.drawn.roll, of: x.drawn.of } } : {}),
        ...(x.bets
          ? {
              bets: {
                open: isOpen(x.bets, now),
                ...(x.bets.ends && isOpen(x.bets, now) ? { ends: x.bets.ends } : {}),
                made: Object.keys(x.bets.list).length,
              },
            }
          : {}),
        ...(x.sides?.length ? { sides: x.sides.map((s) => ({ id: s.id, name: s.name, who: s.who.map(nm) })) } : {}),
        ...(x.result
          ? {
              places: x.result.places.map((g) => {
                const place = before + 1;
                before += g.length;
                return {
                  place,
                  names: g.map((i) => x.sides?.find((s) => s.id === i)?.name ?? nm(i)),
                  points: pts[place - 1] ?? 0,
                };
              }),
              mvp: (x.result.mvp ?? []).map(nm),
              crowd: (x.result.crowd ?? []).map(nm),
            }
          : {}),
      };
    }),
  };
}
export function playerTourney(t: Tourney, owner: string, now: number): PlayerTourney {
  const b = board(t, now);
  const l = ledger(t);
  const all = standings(t, l);
  const x = b.now ? t.trials.find((y) => y.id === b.now) : undefined;
  return {
    ...b,
    rules: t.rules,
    aceOpen: t.aceOpen,
    aceFor: t.trials.filter((y) => !y.secret).map((y) => y.id),
    folk: t.folk.map(({ id, name }) => ({ id, name })),
    mine: t.folk
      .filter((f) => f.owner === owner)
      .map((f) => {
        const s = all.find((y) => y.id === f.id)!;
        return {
          id: f.id,
          name: f.name,
          rank: s.rank,
          points: s.points,
          chips: s.chips,
          ...(t.aces[f.id] ? { ace: t.aces[f.id] } : {}),
          rerolls: b.now ? rerollsLeft(t, f.id) : 0,
          ...(x?.vote?.for[f.id] ? { vote: x.vote.for[f.id] } : {}),
          more: x?.vote?.more[f.id] ?? [],
          ...(x?.bets?.list[f.id] ? { bet: x.bets.list[f.id] } : {}),
          duels: (x?.duels ?? [])
            .filter((d) => d.from === f.id || d.to === f.id)
            .map((d) => ({
              ...d,
              other: t.folk.find((y) => y.id === (d.from === f.id ? d.to : d.from))?.name ?? 'Someone',
              asks: d.to === f.id && !d.yes,
            })),
          history: l.filter((e) => e.who === f.id && (!e.trial || b.trials.some((y) => y.id === e.trial))),
        };
      }),
  };
}
