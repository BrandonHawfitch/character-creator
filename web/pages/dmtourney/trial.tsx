/** One trial from the vote to the result. */
import { useState } from 'preact/hooks';
import { byTeams, gameOf, isOpen, pool, type Side, type Tourney, type Trial } from '../../../shared/tourney.ts';

import type { Ask } from './index.tsx';
import { ResultForm } from './result.tsx';
import { More } from '../fight/parts.tsx';
import { Pool, type Send } from '../tourney.tsx';
import { Left } from '../../posts.tsx';
import { Field, Icon, Note } from '../../ui.tsx';
import { uid } from '../../../shared/util.ts';

const TIMES: [string, string][] = [
  ['0', 'No time limit'],
  ['30', '30 seconds'],
  ['60', '1 minute'],
  ['120', '2 minutes'],
  ['300', '5 minutes'],
];

const Time = ({ v, set }: { v: string; set: (x: string) => void }) => (
  <select style={{ width: 'auto' }} aria-label="Time limit" value={v} onChange={(e) => set(e.currentTarget.value)}>
    {TIMES.map(([k, n]) => (
      <option key={k} value={k}>
        {n}
      </option>
    ))}
  </select>
);

/** One trial, top to bottom in the order it is played. */
export function TrialDesk({
  s,
  t,
  act,
  setAsk,
  ago,
}: {
  s: Tourney;
  t: Trial;
  act: Send;
  setAsk: (a: Ask) => void;
  ago: () => number;
}) {
  const [vt, setVt] = useState('0');
  const [bt, setBt] = useState('120');
  const nm = (id: string) =>
    s.folk.find((x) => x.id === id)?.name ?? t.sides?.find((x) => x.id === id)?.name ?? 'someone';
  const voting = isOpen(t.vote, ago());
  const betting = isOpen(t.bets, ago());
  const votes = t.vote?.for ?? {};
  const p = pool(t);
  const game = gameOf(t);
  const teams = byTeams(t);
  const missing = s.folk.filter((x) => !votes[x.id]);
  const bets = Object.entries(t.bets?.list ?? {});
  const go = (b: object) => void act({ trial: t.id, ...b });
  return (
    <section class="panel stack tight" aria-label={t.name}>
      <div class="row between">
        <h2>{t.name}</h2>
        <More
          label="More"
          items={[
            ['Edit name and games…', () => setAsk({ edit: t })],
            ['Move up', () => go({ do: 'move', by: -1 })],
            ['Move down', () => go({ do: 'move', by: 1 })],
            ['Clear it, to play again…', () => setAsk({ fresh: t })],
            ['Delete…', () => setAsk({ gone: t })],
          ]}
        />
      </div>
      {t.secret && !t.shown && (
        <Note>
          Players see only that there is one more trial, still secret.{' '}
          <button onClick={() => go({ do: 'go' })}>Reveal it</button>
        </Note>
      )}
      {!t.secret && !t.shown && <p class="soft">Players see its name but not its games until the vote opens.</p>}
      <h3>1. The game</h3>
      {t.vote && !t.chosen ? (
        <>
          <p class="row between">
            <b>
              {Object.keys(votes).length} of {s.folk.length} voted{voting ? '' : ', closed'}
            </b>
            {voting && t.vote.ends && <Left p={t.vote} now={ago} />}
          </p>
          <Pool games={t.games} pool={p.list} now={ago} />
          {p.sure && p.of > 1 && <p>Everyone agrees so far, so this one is certain.</p>}
          {voting && missing.length > 0 && <p class="soft">Waiting for {missing.map((x) => x.name).join(', ')}</p>}
          <div class="row">
            <button
              class="primary"
              disabled={!p.of}
              data-tip="Closes the vote and draws one ticket. Everyone watching the table sees it run."
              onClick={() => go({ do: 'draw' })}
            >
              <Icon n="d20" />
              Draw{p.of > 0 && ` 1 of ${p.of}`}
            </button>
            {voting ? (
              <button onClick={() => go({ do: 'vote-close' })}>Close the vote</button>
            ) : (
              <button onClick={() => go({ do: 'vote-open' })}>Open it again</button>
            )}
          </div>
          <details class="fold">
            <summary>Who voted for what, and voting for someone</summary>
            <div class="stack tight">
              {s.folk.map((x) => (
                <label class="row between nowrap" key={x.id}>
                  <span>
                    {x.name}
                    {(t.vote!.more[x.id]?.length ?? 0) > 0 && <small> +{t.vote!.more[x.id].length} ticket</small>}
                  </span>
                  <select
                    style={{ width: '60%' }}
                    disabled={!voting}
                    value={votes[x.id] ?? ''}
                    onChange={(e) =>
                      e.currentTarget.value && go({ do: 'vote', who: x.id, game: e.currentTarget.value })
                    }
                  >
                    <option value="">Not yet</option>
                    {t.games.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>
        </>
      ) : t.chosen ? (
        <>
          {t.drawn ? (
            <Pool games={t.games} pool={t.drawn.list} chosen={t.chosen} drawn={t.drawn} now={ago} />
          ) : (
            <p class="drawn">
              <b>{game?.name}</b>
            </p>
          )}
          {!t.result && t.games.length > 1 && (
            <div>
              <button class="quiet" onClick={() => go({ do: 'choose', game: null })}>
                Choose again
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div class="row">
            {t.games.length > 1 && (
              <>
                <button class="primary" onClick={() => go({ do: 'vote-open', seconds: Number(vt) })}>
                  Open the vote
                </button>
                <Time v={vt} set={setVt} />
              </>
            )}
          </div>
          {t.games.length > 0 ? (
            <div class="row">
              <span>{t.games.length > 1 ? 'Or without a vote:' : ''}</span>
              {t.games.map((g) => (
                <button
                  key={g.id}
                  onClick={() => {
                    void act({ do: 'choose', trial: t.id, game: g.id }).then((ok) => {
                      if (ok && !t.secret) go({ do: 'go' });
                    });
                  }}
                >
                  {t.games.length > 1 ? g.name : `Play ${g.name}`}
                </button>
              ))}
            </div>
          ) : (
            <p>
              No games yet. <button onClick={() => setAsk({ edit: t })}>Add games</button>
            </p>
          )}
        </>
      )}
      {t.chosen && teams && <Teams {...{ s, t, act }} />}
      {t.chosen && (
        <>
          {s.rules.betting && <h3>{teams ? 3 : 2}. Bets</h3>}
          {t.result || !s.rules.betting ? null : betting ? (
            <>
              <p class="row between">
                <b>
                  {bets.length} of {s.folk.length} have bet
                </b>
                {t.bets!.ends && <Left p={t.bets!} now={ago} />}
              </p>
              <div class="row">
                <button class="primary" onClick={() => go({ do: 'bets-close' })}>
                  Close the bets
                </button>
              </div>
            </>
          ) : t.secret && !t.shown ? (
            <p class="soft">Reveal the round first. Opening bets would give it away.</p>
          ) : (
            <div class="row">
              <button
                class={t.bets ? '' : 'primary'}
                disabled={teams && (t.sides?.length ?? 0) < 2}
                onClick={() => go({ do: 'bets-open', seconds: Number(bt) })}
              >
                {t.bets ? 'Open bets again' : 'Open the bets'}
              </button>
              <Time v={bt} set={setBt} />
            </div>
          )}
          {(bets.length > 0 || !!t.duels?.length) && (
            <details class="fold">
              <summary>
                {bets.length} bet{bets.length === 1 ? '' : 's'}
                {t.duels?.length ? `, ${t.duels.length} wager${t.duels.length === 1 ? '' : 's'}` : ''}. Only you see
                them.
              </summary>
              <ul class="history">
                {bets.map(([w, b]) => (
                  <li key={w}>
                    <span class="grow">
                      <b>{nm(w)}</b>: {b.on === w ? 'themselves' : nm(b.on)}{' '}
                      {b.kind === 'top' ? `in the top ${s.rules.top}` : 'to win'}
                    </span>
                    <b>{b.n}</b>
                  </li>
                ))}
                {t.duels?.map((d) => (
                  <li key={d.id}>
                    <span class="grow">
                      <b>{nm(d.from)}</b> against <b>{nm(d.to)}</b>
                      {!d.yes && ', not accepted yet'}
                    </span>
                    <b>{d.n} each</b>
                  </li>
                ))}
              </ul>
              {!t.result && (
                <div>
                  <button onClick={() => go({ do: 'bets-back' })}>Give all bets back</button>
                </div>
              )}
            </details>
          )}
          <h3>{(teams ? 3 : 2) + (s.rules.betting ? 1 : 0)}. The result</h3>
          <ResultForm key={JSON.stringify([t.chosen, t.result, t.sides])} {...{ s, t, act }} />
        </>
      )}
    </section>
  );
}

export function Teams({ s, t, act }: { s: Tourney; t: Trial; act: Send }) {
  const sides = t.sides ?? [];
  const save = (l: Side[]) => act({ do: 'sides', trial: t.id, sides: l });
  const NAMES = ['Red', 'Blue', 'Green', 'Gold', 'Violet', 'Silver'];
  const deal = (n: number) => {
    const l = [...s.folk];
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    void save(
      Array.from({ length: n }, (_, i) => ({
        id: sides[i]?.id ?? uid(),
        name: sides[i]?.name ?? `${NAMES[i] ?? i + 1} team`,
        who: l.filter((_, k) => k % n === i).map((x) => x.id),
      })),
    );
  };
  const most = Math.max(2, Math.min(6, Math.floor(s.folk.length / 2)));
  return (
    <>
      <h3>2. Teams</h3>
      <div class="row">
        <span>Deal at random into</span>
        {Array.from({ length: most - 1 }, (_, i) => i + 2).map((n) => (
          <button key={n} disabled={!!t.result} onClick={() => deal(n)}>
            {n} teams
          </button>
        ))}
      </div>
      {sides.length > 0 && (
        <details class="fold">
          <summary>{sides.map((x) => `${x.name} (${x.who.length})`).join(', ')}</summary>
          <div class="stack tight">
            {sides.map((x) => (
              <Field key={x.id} label="Team name">
                <input
                  defaultValue={x.name}
                  maxLength={200}
                  onBlur={(e) => {
                    const v = e.currentTarget.value.trim();
                    if (v && v !== x.name) void save(sides.map((y) => (y.id === x.id ? { ...y, name: v } : y)));
                  }}
                />
              </Field>
            ))}
            {s.folk.map((f) => (
              <label class="row between nowrap" key={f.id}>
                <span>{f.name}</span>
                <select
                  style={{ width: '60%' }}
                  disabled={!!t.result}
                  value={sides.find((x) => x.who.includes(f.id))?.id ?? ''}
                  onChange={(e) => {
                    const to = e.currentTarget.value;
                    void save(
                      sides.map((y) => ({
                        ...y,
                        who: [...y.who.filter((w) => w !== f.id), ...(y.id === to ? [f.id] : [])],
                      })),
                    );
                  }}
                >
                  <option value="">No team</option>
                  {sides.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
