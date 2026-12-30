/** The tournament as players and the table see it: the vote and its draw, bets, standings, and each player's own Chips. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type Board,
  coinsOf,
  type Mine,
  type PlayerTourney,
  type SeenTrial,
  teamPay,
  type Tourney,
} from '../../shared/tourney.ts';
import { api } from '../api.ts';
import { useFresh } from '../live.ts';
import { Left } from '../posts.tsx';
import { errorText, Field, Icon, Note, NumberInput, Segmented, useApp, useMedia, useTitle } from '../ui.tsx';
import { ordinal } from '../../shared/util.ts';

export interface TourneyAnswer {
  all?: Tourney;
  people?: { id: string; name: string; owner: string; player: string }[];
  seen?: PlayerTourney;
  board?: Board;
  now: number;
}
export function useTourney(from = 'tourney') {
  const f = useFresh<TourneyAnswer>(
    () => api('GET', from),
    (w) => w === 'tourney' || (from === 'tourney' && w === 'party'),
    from,
  );
  const skew = useRef(0);
  const last = useRef<TourneyAnswer>();
  if (f.v && f.v !== last.current) {
    last.current = f.v;
    skew.current = Date.now() - f.v.now;
  }
  return { ...f, ago: () => Date.now() - skew.current };
}
export type Send = (b: object) => Promise<boolean>;
export const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
export const plus = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

// ---------------------------------------------------------------- the draw

const SPIN = 5200;
/** Each game with its share of the tickets. For a few seconds after the draw a light runs over them, slower and slower, until it stops. */
export function Pool({
  games,
  pool,
  chosen,
  drawn,
  now,
  mine,
}: {
  games: { id: string; name: string; text?: string }[];
  pool: { game: string; n: number }[];
  chosen?: string;
  drawn?: { at: number; of: number };
  now: () => number;
  mine?: string;
}) {
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const [, tick] = useState(0);
  const gone = drawn ? now() - drawn.at : SPIN;
  const spin = !!drawn && !calm && gone < SPIN && pool.length > 1;
  useEffect(() => {
    if (!spin) return;
    const t = setInterval(() => tick((x) => x + 1), 60);
    return () => clearInterval(t);
  }, [spin]);
  const of = pool.reduce((n, p) => n + p.n, 0);
  const list = games.map((g) => ({ ...g, n: pool.find((p) => p.game === g.id)?.n ?? 0 }));
  const run = list.filter((g) => g.n);
  // counts down to the chosen one, with ever longer steps
  const left = Math.floor((1 - Math.min(1, gone / SPIN)) ** 2 * 30);
  const lit = spin
    ? run[(((run.findIndex((g) => g.id === chosen) - left) % run.length) + run.length) % run.length]?.id
    : chosen;
  return (
    <div class="stack tight">
      <ul class={`pool${spin ? ' spin' : ''}`}>
        {list.map((g) => (
          <li key={g.id} class={g.id === lit ? 'lit' : chosen && !spin ? 'lost' : ''}>
            <span class="grow">
              <b>{g.name}</b>
              {mine === g.id && <small> your vote</small>}
            </span>
            {of > 0 && (
              <span>
                {g.n} of {of}
              </span>
            )}
            <i style={{ width: `${of ? (g.n / of) * 100 : 0}%` }} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <p role="status" class="drawn">
        {spin ? (
          'Drawing…'
        ) : chosen ? (
          <>
            <b>{games.find((g) => g.id === chosen)?.name}</b> it is.
          </>
        ) : (
          ''
        )}
      </p>
    </div>
  );
}
/** The trial that is on, for everyone. */
function TrialNow({
  t,
  now,
  mine,
  bare,
}: {
  t: SeenTrial;
  now: () => number;
  mine?: string;
  /** what it is about is already said */ bare?: boolean;
}) {
  const game = t.games?.find((g) => g.id === t.chosen);
  return (
    <div class="stack tight">
      {t.text && !bare && <p>{t.text}</p>}
      {t.vote?.open ? (
        <>
          <p class="row between">
            <b>The vote is open: {t.vote.cast} voted</b>
            {t.vote.ends && <Left p={t.vote} now={now} />}
          </p>
          {!mine && (
            <ul class="pool">
              {t.games?.map((g) => (
                <li key={g.id}>
                  <span class="grow">
                    <b>{g.name}</b>
                    {g.text && <small class="block">{g.text}</small>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : t.vote?.pool?.length && t.games ? (
        <Pool games={t.games} pool={t.vote.pool} chosen={t.chosen} drawn={t.drawn} now={now} mine={mine} />
      ) : game ? (
        <p class="drawn">
          <b>{game.name}</b>
        </p>
      ) : null}
      {game?.text && !(t.drawn && now() - t.drawn.at < SPIN) && <p>{game.text}</p>}
      {t.sides && (
        <ul class="sides">
          {t.sides.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b>
              <small class="block">{s.who.join(', ')}</small>
            </li>
          ))}
        </ul>
      )}
      {t.bets?.open && (
        <p class="row between">
          <b>Bets are open. {t.bets.made === 1 ? '1 player has bet' : `${t.bets.made || 'No'} players have bet`}</b>
          {t.bets.ends && <Left p={t.bets} now={now} />}
        </p>
      )}
      {t.places && <Places t={t} />}
    </div>
  );
}
export const Places = ({ t }: { t: SeenTrial }) => (
  <ol class="places">
    {t.places!.map((p) => (
      <li key={p.place}>
        <b>{ordinal(p.place)}</b>
        <span class="grow">{p.names.join(', ')}</span>
        {p.points > 0 && <span>{plus(p.points)}</span>}
      </li>
    ))}
    {!!t.mvp?.length && (
      <li>
        <b>MVP</b>
        <span class="grow">{t.mvp.join(', ')}</span>
      </li>
    )}
    {!!t.crowd?.length && (
      <li>
        <b>Crowd</b>
        <span class="grow">{t.crowd.join(', ')}</span>
      </li>
    )}
  </ol>
);
function Ranks({ list, own, big }: { list: Board['standings']; own?: string[]; big?: boolean }) {
  return (
    <ol class={`ranks${big ? ' big' : ''}`} aria-label="Standings">
      {list.map((s) => (
        <li key={s.id} class={own?.includes(s.id) ? 'own' : ''}>
          <b class="rank_">{s.rank}</b>
          <span class="grow">{s.name}</span>
          <b>{s.points}</b>
        </li>
      ))}
    </ol>
  );
}
const Secrets = ({ n }: { n?: number }) =>
  n ? (
    <p class="soft">
      {n === 1 ? 'One round is' : `${n} rounds are`} still secret. The DM reveals {n === 1 ? 'it' : 'them'} when the
      time comes.
    </p>
  ) : null;

/** On the table, small or as large as the wall. */
export function TourneyBoard({ from, big }: { from: string; big?: boolean }) {
  const f = useTourney(`${from}/tourney`);
  const b = f.v?.board;
  if (!b) return <p>{f.v ? 'The tournament hasn’t begun.' : f.error ? errorText(f.error) : 'Loading…'}</p>;
  const t = b.trials.find((x) => x.id === b.now);
  const champ = b.finished ? b.standings.filter((s) => s.rank === 1) : [];
  return (
    <div class={`tboard${big ? ' big' : ''}${t ? ' two' : ''}`}>
      {t && (
        <section class="stack tight">
          <h2>{t.name}</h2>
          <TrialNow t={t} now={f.ago} />
        </section>
      )}
      <section class="stack tight">
        {champ.length > 0 && (
          <p class="champ">
            {champ.map((c) => c.name).join(' and ')} {champ.length > 1 ? 'win' : 'wins'} {b.name}!
          </p>
        )}
        <h2>{b.finished ? 'Final standings' : 'Standings'}</h2>
        <Ranks list={b.standings} big={big} />
        <Secrets n={b.secrets} />
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- a player's own page

/** How much, and on whom. */
function BetForm({
  t,
  r,
  folk,
  m,
  act,
}: {
  t: SeenTrial;
  r: PlayerTourney['rules'];
  folk: { id: string; name: string }[];
  m: Pick<Mine, 'id' | 'chips' | 'bet' | 'vote'>;
  act: Send;
}) {
  const teams = t.sides && t.games?.find((g) => g.id === t.chosen)?.team ? t.sides : undefined;
  const [kind, setKind] = useState<'win' | 'top'>(m.bet?.kind ?? 'top');
  const [on, setOn] = useState(m.bet?.on ?? '');
  const most = Math.min(r.maxBet, m.chips + (m.bet?.n ?? 0));
  const [n, setN] = useState(m.bet?.n ?? 1);
  const spare = m.chips + (m.bet?.n ?? 0);
  const nameFor = (id: string) =>
    teams?.find((s) => s.id === id)?.name ?? (id === m.id ? 'yourself' : (folk.find((f) => f.id === id)?.name ?? ''));
  const pay = teams ? teamPay(r, teams.length) : kind === 'top' ? r.payTop : on === m.id ? r.paySelf : r.payRival;
  const win = n * pay;
  const same = m.bet && m.bet.on === on && m.bet.n === n && (teams || m.bet.kind === kind);
  if (most < 1) return <p>No {r.coins} left to bet.</p>;
  return (
    <form
      class="stack tight"
      onSubmit={(e) => {
        e.preventDefault();
        void act({ do: 'bet', who: m.id, bet: { on, kind: teams ? 'win' : kind, n } });
      }}
    >
      {!teams && (
        <Segmented
          label="Kind of bet"
          value={kind}
          onSet={setKind}
          options={[
            { id: 'top', name: `In the top ${r.top}` },
            { id: 'win', name: 'Comes 1st' },
          ]}
        />
      )}
      <Field label={teams ? 'Which team wins' : 'Who'}>
        <select value={on} onChange={(e) => setOn(e.currentTarget.value)}>
          <option value="">Choose…</option>
          {teams
            ? teams.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))
            : folk.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id === m.id ? `${f.name} (you)` : f.name}
                </option>
              ))}
        </select>
      </Field>
      <fieldset class="amount">
        <legend>How many {r.coins}</legend>
        {r.maxBet <= 10 ? (
          <div class="chips">
            {Array.from({ length: r.maxBet }, (_, i) => i + 1).map((x) => (
              <button
                type="button"
                class="chip"
                key={x}
                aria-pressed={n === x}
                disabled={x > most}
                aria-label={coinsOf(x, r)}
                onClick={() => setN(x)}
              >
                {x}
              </button>
            ))}
          </div>
        ) : (
          <div class="row">
            <NumberInput label={r.coins} min={1} max={most} value={n} onSet={setN} />
            <button type="button" onClick={() => setN(most)}>
              All {most}
            </button>
          </div>
        )}
        <small class="block">
          {most < r.maxBet
            ? `You have ${coinsOf(spare, r)}, so ${most} is the most you can bet.`
            : `${most} is the most for one bet.`}
          {on && ` If you’re right, you win ${coinsOf(win, r)} on top.`}
        </small>
      </fieldset>
      {m.bet && (
        <p class={`betnow${same ? '' : ' differs'}`} role="status">
          <Icon n={same ? 'check' : 'warn'} />
          <span>
            {same ? 'Your bet is in: ' : 'Not changed yet. Your bet is still '}
            <b>{coinsOf(m.bet.n, r)}</b> on <b>{nameFor(m.bet.on)}</b>
            {!teams && (m.bet.kind === 'win' ? ' coming 1st' : ` in the top ${r.top}`)}.
          </span>
        </p>
      )}
      <div class="row">
        <button class="primary" disabled={!on || !!same}>
          {same ? 'Bet placed' : m.bet ? `Change it to ${coinsOf(n, r)}` : `Bet ${coinsOf(n, r)}`}
        </button>
        {m.bet && (
          <button
            type="button"
            onClick={() => {
              void act({ do: 'bet', who: m.id, bet: null });
            }}
          >
            Take it back
          </button>
        )}
      </div>
    </form>
  );
}
function Wagers({ v, m, act, open }: { v: PlayerTourney; m: Mine; act: Send; open: boolean }) {
  const [to, setTo] = useState('');
  const [n, setN] = useState(1);
  const most = Math.min(v.rules.maxBet, m.chips);
  const free = v.folk.filter((f) => f.id !== m.id && !m.duels.some((d) => d.from === f.id || d.to === f.id));
  if ((!open || !v.rules.wagers) && !m.duels.length) return null;
  return (
    <div class="stack tight">
      <h3>Friendly wagers</h3>
      {m.duels.map((d) => (
        <div class="line" key={d.id}>
          <span class="grow">
            <b>{d.other}</b>, {coinsOf(d.n, v.rules)} each{' '}
            <small class="block">
              {d.yes
                ? 'On. Whoever places higher takes both.'
                : d.asks
                  ? 'Wants to wager with you'
                  : 'Waiting for their answer'}
            </small>
          </span>
          {d.asks && open && (
            <button class="primary" onClick={() => void act({ do: 'duel-yes', id: d.id })}>
              Accept
            </button>
          )}
          {!d.yes && (
            <button onClick={() => void act({ do: 'duel-no', id: d.id })}>{d.asks ? 'No thanks' : 'Take back'}</button>
          )}
        </div>
      ))}
      {open && most > 0 && free.length > 0 && m.duels.length < v.rules.wagers && (
        <form
          class="row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (to && (await act({ do: 'duel', who: m.id, to, n: Math.min(n, most) }))) setTo('');
          }}
        >
          <select
            class="grow"
            style={{ width: 'auto' }}
            aria-label="Wager against"
            value={to}
            onChange={(e) => setTo(e.currentTarget.value)}
          >
            <option value="">Challenge a rival…</option>
            {free.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            style={{ width: 'auto' }}
            aria-label={`${v.rules.coins} each`}
            value={Math.min(n, most)}
            onChange={(e) => setN(Number(e.currentTarget.value))}
          >
            {Array.from({ length: most }, (_, i) => (
              <option key={i} value={i + 1}>
                {coinsOf(i + 1, v.rules)}
              </option>
            ))}
          </select>
          <button disabled={!to}>Ask</button>
        </form>
      )}
    </div>
  );
}
function VoteForm({
  t,
  v,
  m,
  act,
}: {
  t: SeenTrial;
  v: Pick<PlayerTourney, 'rules'>;
  m: Pick<Mine, 'id' | 'vote' | 'more' | 'chips'>;
  act: Send;
}) {
  const r = v.rules;
  const extra = m.more.length;
  return (
    <>
      <div class="choices" role="group" aria-label="Your vote">
        {t.games!.map((g) => (
          <button
            key={g.id}
            aria-pressed={m.vote === g.id}
            onClick={() => void act({ do: 'vote', who: m.id, game: g.id })}
          >
            <span>
              <b>{g.name}</b>
              {g.text && <small class="block">{g.text}</small>}
            </span>
          </button>
        ))}
      </div>
      <small>Each vote is a ticket in the draw. Nobody sees your vote.</small>
      {m.vote &&
        r.betting &&
        r.ticketMax > 0 &&
        (extra ? (
          <p class="row between">
            <span>
              Extra {extra > 1 ? `tickets: ${extra}` : 'ticket'} for{' '}
              <b>{t.games!.find((g) => g.id === m.more[0])?.name}</b>
            </span>
            <button class="quiet" onClick={() => void act({ do: 'ticket', who: m.id, game: null })}>
              Take back
            </button>
          </p>
        ) : null)}
      {m.vote && r.betting && extra < r.ticketMax && m.chips >= r.ticket && (
        <div>
          <button
            data-tip="If everyone votes for the same game, extra tickets don’t count and cost nothing."
            onClick={() => void act({ do: 'ticket', who: m.id, game: m.vote })}
          >
            Extra ticket for {t.games!.find((g) => g.id === m.vote)?.name} ({coinsOf(r.ticket, r)})
          </button>
        </div>
      )}
    </>
  );
}
export const History = ({ list, r }: { list: Mine['history']; r: PlayerTourney['rules'] }) =>
  list.length ? (
    <ul class="history">
      {list.map((e, i) => (
        <li key={i} class={e.waits ? 'waits' : ''}>
          <span class="grow">
            {e.why}
            {e.waits && <small> not settled yet</small>}
          </span>
          {e.points !== 0 && (
            <b>
              {plus(e.points)} {Math.abs(e.points) === 1 ? 'point' : 'points'}
            </b>
          )}
          {e.chips !== 0 && (
            <b>
              {plus(e.chips)} {Math.abs(e.chips) === 1 ? r.coin : r.coins}
            </b>
          )}
        </li>
      ))}
    </ul>
  ) : (
    <p class="soft">Nothing yet.</p>
  );

const Ace = ({ v, m, act }: { v: PlayerTourney; m: Mine; act: Send }) => {
  const list = v.trials.filter((t) => v.aceFor.includes(t.id));
  const now = list.find((t) => t.id === m.ace);
  if (!v.rules.doubles || !list.length || (!v.aceOpen && !now)) return null;
  return v.aceOpen ? (
    <div class="stack tight">
      <h3>Your secret {v.rules.pick}</h3>
      <p>What you earn for your place in this one is doubled. Only you and the DM see it.</p>
      <div class="choices" role="group" aria-label={`Your ${v.rules.pick}`}>
        {list.map((t) => (
          <button
            key={t.id}
            aria-pressed={m.ace === t.id}
            onClick={() => void act({ do: 'ace', who: m.id, trial: t.id })}
          >
            <span>
              <b>{t.name}</b>
              {t.text && <small class="block">{t.text}</small>}
            </span>
          </button>
        ))}
      </div>
    </div>
  ) : (
    <p>
      Your {v.rules.pick}: <b>{now!.name}</b>
    </p>
  );
};
export function PlayerPage() {
  const { me, say } = useApp();
  const f = useTourney();
  useTitle('Tournament');
  const v = f.v?.seen;
  const [sure, setSure] = useState('');
  const act: Send = async (b) => {
    try {
      f.set(await api('POST', 'tourney', b));
      return true;
    } catch (e) {
      say(errorText(e), true);
      f.again();
      return false;
    }
  };
  if (me.role === 'dm')
    return (
      <div class="stack">
        <h1>Tournament</h1>
        <p>
          You run it under <a href="#/dm/tourney">DM screen &gt; Tournament</a>.
        </p>
      </div>
    );
  if (!f.v) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  if (!v)
    return (
      <div class="stack">
        <h1>Tournament</h1>
        <div class="panel">
          <p>No tournament is on.</p>
        </div>
      </div>
    );
  const t = v.trials.find((x) => x.id === v.now);
  const past = v.trials.filter((x) => x.places && x.id !== v.now);
  // everyone is “1st” until somebody has points, which says nothing
  const scored = v.standings.some((x) => x.points);
  return (
    <div class="stack">
      <h1>{v.name}</h1>
      {!v.mine.length && (
        <div class="panel">
          <p>You aren’t in this one, but you can follow it here.</p>
        </div>
      )}
      {v.mine.map((m) => (
        <section class="panel stack tight" key={m.id}>
          <div class="row between">
            <h2>{m.name}</h2>
            {scored && (
              <span>
                {ordinal(m.rank)} of {v.people}
              </span>
            )}
          </div>
          <div class="purse">
            <div>
              <b>{m.points}</b>
              <span>{m.points === 1 ? 'point' : 'points'}</span>
            </div>
            {v.rules.betting && (
              <div>
                <b>{m.chips}</b>
                <span>{m.chips === 1 ? v.rules.coin : v.rules.coins}</span>
              </div>
            )}
            {t?.chosen &&
              !t.places &&
              v.rules.betting &&
              v.rules.rerollMax > 0 &&
              !v.finished &&
              (sure === m.id ? (
                <button
                  class="primary"
                  onClick={async () => {
                    setSure('');
                    if (await act({ do: 'reroll', who: m.id })) say('Paid. Roll that d20 again.');
                  }}
                >
                  Yes, pay {coinsOf(v.rules.reroll, v.rules)}
                </button>
              ) : (
                <button
                  disabled={!m.rerolls || m.chips < v.rules.reroll}
                  data-tip="Roll a d20 again that you have just rolled"
                  onClick={() => {
                    setSure(m.id);
                    setTimeout(() => setSure(''), 5000);
                  }}
                >
                  {m.rerolls ? `Reroll a d20 (${coinsOf(v.rules.reroll, v.rules)})` : 'No rerolls left'}
                </button>
              ))}
          </div>
          {t && (
            <div class="stack tight nowon">
              <h3>{t.name}</h3>
              {t.text && <p>{t.text}</p>}
              {t.vote?.open && t.games && <VoteForm {...{ t, v, m, act }} />}
              <TrialNow t={t} now={f.ago} mine={m.vote ?? 'none'} bare />
              {t.bets?.open ? (
                <>
                  <h3>Your bet</h3>
                  <BetForm key={`${t.id} ${JSON.stringify(m.bet)}`} {...{ t, m, act }} r={v.rules} folk={v.folk} />
                </>
              ) : m.bet && !t.places ? (
                <p>
                  Your bet: <b>{coinsOf(m.bet.n, v.rules)}</b> on{' '}
                  <b>
                    {t.sides?.find((s) => s.id === m.bet!.on)?.name ?? v.folk.find((x) => x.id === m.bet!.on)?.name}
                  </b>
                  {m.bet.kind === 'top' ? ` in the top ${v.rules.top}` : ' to win'}
                </p>
              ) : null}
              {!t.places && <Wagers {...{ v, m, act }} open={!!t.bets?.open} />}
            </div>
          )}
          <Ace {...{ v, m, act }} />
          <details class="fold">
            <summary>Where your {v.rules.betting ? `points and ${v.rules.coins}` : 'points'} came from</summary>
            <History list={m.history} r={v.rules} />
          </details>
        </section>
      ))}
      {!v.mine.length && t && (
        <section class="panel stack tight">
          <h2>{t.name}</h2>
          <TrialNow t={t} now={f.ago} />
        </section>
      )}
      <section class="panel stack tight">
        <h2>{v.finished ? 'Final standings' : 'Standings'}</h2>
        <Ranks list={v.standings} own={v.mine.map((m) => m.id)} />
        <Secrets n={v.secrets} />
      </section>
      {past.length > 0 && (
        <section class="panel stack tight">
          <h2>So far</h2>
          {past.map((x) => (
            <div key={x.id} class="stack tight">
              <h3>
                {x.name}
                {x.chosen && `: ${x.games?.find((g) => g.id === x.chosen)?.name}`}
              </h3>
              <Places t={x} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** What waits for this player, on whatever page they are. */
export function useCall(page?: string, view?: string): ComponentChildren {
  const { me } = useApp();
  const f = useTourney();
  const [away, setAway] = useState<string[]>([]);
  const v = f.v?.seen;
  if (me.role === 'dm' || !v?.mine.length || v.finished || (page === 'table' && view === 'contest')) return null;
  const t = v.trials.find((x) => x.id === v.now);
  const duel = t?.bets?.open ? v.mine.flatMap((m) => m.duels).find((d) => d.asks) : undefined;
  const calls: [string, string, string, string][] = [
    ...(t?.vote?.open && v.mine.some((m) => !m.vote)
      ? [[`v${t.id}`, 'Time to vote', t.name, 'Vote'] as [string, string, string, string]]
      : []),
    ...(duel
      ? [
          [
            `d${duel.id}`,
            'A wager for you',
            `${duel.other} bets ${coinsOf(duel.n, v.rules)} on placing above you.`,
            'Answer',
          ] as [string, string, string, string],
        ]
      : []),
    ...(t?.bets?.open && v.mine.some((m) => !m.bet && m.chips > 0)
      ? [
          [`b${t.id}`, 'Bets are open', t.games?.find((g) => g.id === t.chosen)?.name ?? t.name, 'Bet'] as [
            string,
            string,
            string,
            string,
          ],
        ]
      : []),
    ...(v.rules.doubles && v.aceOpen && v.aceFor.length > 0 && !t && v.mine.some((m) => !m.ace)
      ? [
          ['ace', `Choose your secret ${v.rules.pick}`, 'The round where your points count double.', 'Choose'] as [
            string,
            string,
            string,
            string,
          ],
        ]
      : []),
  ];
  const c = calls.find(([k]) => !away.includes(k));
  if (!c) return null;
  const put = () => setAway([...away, c[0]]);
  const ends = c[0][0] === 'v' ? t!.vote : c[0] === 'ace' ? undefined : t!.bets;
  return (
    <section class="postcard" key={c[0]} role="region" aria-label={c[1]}>
      <header class="row between">
        <h2>
          <Icon n={c[0][0] === 'v' ? 'vote' : 'd20'} />
          {c[1]}
        </h2>
        {ends?.ends && <Left p={ends} now={f.ago} />}
      </header>
      <span class="sr" role="status">
        {c[1]}. {c[2]}
      </span>
      <div class="postcardin">
        <p>{c[2]}</p>
      </div>
      <div class="row end">
        <button onClick={put}>Later</button>
        <a class="btn primary" href="#/table/contest">
          {c[3]}
        </a>
      </div>
    </section>
  );
}
