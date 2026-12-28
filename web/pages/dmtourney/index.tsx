/** Running a tournament: the program, the trial that is on, and the standings. */
import { useState } from 'preact/hooks';
import { coinsOf, gameOf, ledger, standings, type Trial } from '../../../shared/tourney.ts';
import { api } from '../../api.ts';
import { blank, EditTrial, Give, Paste, RulesForm, Who } from './dialogs.tsx';
import { TrialDesk } from './trial.tsx';
import { More } from '../fight/parts.tsx';
import { History, pts, type Send, type TourneyAnswer, useTourney } from '../tourney.tsx';
import { useStage } from '../../stage.tsx';
import { Confirm, Dialog, errorText, Icon, Note, useApp, useTitle } from '../../ui.tsx';

export type Ask =
  | 'folk'
  | 'rules'
  | 'give'
  | 'paste'
  | 'over'
  | { edit: Trial }
  | { gone: Trial }
  | { fresh: Trial }
  | { who: string }
  | null;

/** What to do next with a trial, in a word. */
const stateOf = (t: Trial) =>
  t.result
    ? 'Finished'
    : t.bets?.open
      ? 'Bets open'
      : t.chosen
        ? `Next: ${gameOf(t)?.name}`
        : t.vote?.open
          ? 'Voting'
          : t.vote
            ? 'Vote closed'
            : '';

export function DmTourney() {
  const { say } = useApp();
  const f = useTourney();
  const stage = useStage();
  const [ask, setAsk] = useState<Ask>(null);
  const [sel, setSel] = useState('');
  const [aces, setAces] = useState(false);
  useTitle('Tournament');
  const s = f.v?.all;
  const act: Send = async (b) => {
    try {
      f.set(await api<TourneyAnswer>('POST', 'tourney', b));
      return true;
    } catch (e) {
      say(errorText(e), true);
      f.again();
      return false;
    }
  };
  if (!s) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const people = f.v!.people ?? [];
  const onTable = stage.v?.mode === 'tourney';
  const show = async () => {
    try {
      stage.set(await api('POST', 'stage', { do: 'show', mode: onTable ? 'auto' : 'tourney' }));
      say(onTable ? 'The table follows the game again.' : 'The tournament is on the table.');
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const t = s.trials.find((x) => x.id === (sel || s.now)) ?? s.trials.find((x) => !x.result) ?? s.trials.at(-1);
  const l = ledger(s);
  const rank = standings(s, l);
  if (!s.folk.length && !s.trials.length)
    return (
      <section class="panel stack tight">
        <h2>Run a tournament</h2>
        <p>
          Players vote on the next game, bet on who wins, and earn points by place. The app keeps the count, and
          everyone sees their own points and tokens on their phone.
        </p>
        <p>First choose who takes part. Characters have to be finished to be listed.</p>
        <div class="row">
          <button class="primary" onClick={() => setAsk('folk')}>
            Choose who takes part
          </button>
        </div>
        {ask === 'folk' && <Who s={s} people={people} act={act} onClose={() => setAsk(null)} />}
      </section>
    );
  return (
    <>
      <section class="panel stack tight">
        <div class="row between">
          <h2>{s.name}</h2>
          <div class="row">
            <button
              aria-pressed={onTable}
              data-tip="The vote, the draw and the standings, on the big screen and every player’s Table page"
              onClick={() => void show()}
            >
              <Icon n="eye" />
              {onTable ? 'On the table' : 'Show on the table'}
            </button>
            <More
              label="More"
              items={[
                ['Who takes part…', () => setAsk('folk')],
                ['Rules and payouts…', () => setAsk('rules')],
                [
                  s.finished
                    ? 'Go on with the tournament'
                    : s.rules.betting && s.rules.swap
                      ? `Finish: turn ${s.rules.coins} into points`
                      : 'Finish the tournament',
                  () => void act({ do: 'set', finished: !s.finished }),
                ],
                ['Start over…', () => setAsk('over')],
              ]}
            />
          </div>
        </div>
        <div class="toggles">
          <label class="check set_">
            <input type="checkbox" checked={s.on} onChange={() => void act({ do: 'set', on: !s.on })} />
            <span>
              <b>Open for players</b>
              <small class="block">
                {s.on
                  ? 'It’s on their Table page, under Tournament.'
                  : 'Players see nothing of it yet. Prepare it in peace.'}
              </small>
            </span>
          </label>
          {s.folk.length > 0 && s.rules.doubles && (
            <label class="check set_">
              <input
                type="checkbox"
                checked={s.aceOpen}
                onChange={() => void act({ do: 'set', aceOpen: !s.aceOpen })}
              />
              <span>
                <b>Players can choose their {s.rules.pick}</b>
                <small class="block">
                  {Object.keys(s.aces).length} of {s.folk.length} have. It locks by itself when a vote opens.
                </small>
              </span>
            </label>
          )}
        </div>
      </section>
      <div class={`tdesk${t ? '' : ' one'}`}>
        {t && <TrialDesk key={t.id} {...{ s, t, act, setAsk }} ago={f.ago} />}
        <div class="stack">
          <section class="panel stack tight">
            <div class="row between">
              <h2>Program</h2>
              <div class="row">
                <button onClick={() => setAsk('paste')}>Paste</button>
                <button class={s.trials.length ? '' : 'primary'} onClick={() => setAsk({ edit: blank() })}>
                  <Icon n="plus" />
                  Add a round
                </button>
              </div>
            </div>
            {!s.trials.length && <p>A round is a few games to vote on, or a single one.</p>}
            <ul class="painted">
              {s.trials.map((x) => (
                <li key={x.id}>
                  <button class={x === t ? 'on' : ''} aria-pressed={x === t} onClick={() => setSel(x.id)}>
                    <b>{x.name}</b>
                    {x.secret && !x.shown && ' '}
                    {x.secret && !x.shown && (
                      <span class="flag_">
                        <Icon n="hide" />
                        Secret
                      </span>
                    )}
                    <small class="block">
                      {[
                        x.id === s.now && 'on now',
                        stateOf(x) || `${x.games.length} game${x.games.length === 1 ? '' : 's'}`,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section class="panel stack tight">
            <div class="row between">
              <h2>{s.finished ? 'Final standings' : 'Standings'}</h2>
              <button disabled={!s.folk.length} onClick={() => setAsk('give')}>
                <Icon n="plus" />
                Give or take
              </button>
            </div>
            {!s.folk.length && (
              <p>
                Nobody takes part yet.{' '}
                <button class="quiet" onClick={() => setAsk('folk')}>
                  Choose who does
                </button>
              </p>
            )}
            <ol class="ranks" aria-label="Standings">
              {rank.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setAsk({ who: r.id })}>
                    <b class="rank_">{r.rank}</b>
                    <span class="grow">
                      {r.name}
                      {aces && (
                        <small class="block">
                          {s.rules.pick}: {s.trials.find((x) => x.id === s.aces[r.id])?.name ?? 'none yet'}
                        </small>
                      )}
                    </span>
                    {s.rules.betting && <small>{coinsOf(r.chips, s.rules)}</small>}
                    <b>{r.points}</b>
                  </button>
                </li>
              ))}
            </ol>
            {rank.length > 0 && s.rules.doubles && (
              <label class="check">
                <input type="checkbox" checked={aces} onChange={() => setAces(!aces)} />
                Show me who picked what
              </label>
            )}
          </section>
        </div>
      </div>
      {ask === 'folk' && <Who s={s} people={people} act={act} onClose={() => setAsk(null)} />}
      {ask === 'rules' && <RulesForm s={s} act={act} onClose={() => setAsk(null)} />}
      {ask === 'give' && <Give s={s} act={act} onClose={() => setAsk(null)} />}
      {ask === 'paste' && <Paste act={act} onClose={() => setAsk(null)} />}
      {ask === 'over' && (
        <Confirm
          title="Start the tournament over?"
          yes="Start over"
          onClose={() => setAsk(null)}
          onYes={() => void act({ do: 'over' })}
        >
          <p>
            All votes, bets, results, points and picks are deleted. The program, the people and the rules stay. This
            can’t be undone.
          </p>
        </Confirm>
      )}
      {ask && typeof ask === 'object' && 'edit' in ask && (
        <EditTrial t={ask.edit} act={act} onClose={() => setAsk(null)} />
      )}
      {ask && typeof ask === 'object' && 'gone' in ask && (
        <Confirm
          title={`Delete ${ask.gone.name}?`}
          yes="Delete"
          onClose={() => setAsk(null)}
          onYes={() => {
            setSel('');
            void act({ do: 'trial-off', trial: ask.gone.id });
          }}
        >
          <p>Its votes, bets and points go with it. This can’t be undone.</p>
        </Confirm>
      )}
      {ask && typeof ask === 'object' && 'fresh' in ask && (
        <Confirm
          title={`Clear ${ask.fresh.name}?`}
          yes="Clear it"
          onClose={() => setAsk(null)}
          onYes={() => void act({ do: 'fresh', trial: ask.fresh.id })}
        >
          <p>Its votes, bets, result and points are deleted, as if it was never played. This can’t be undone.</p>
        </Confirm>
      )}
      {ask && typeof ask === 'object' && 'who' in ask && (
        <Dialog title={s.folk.find((x) => x.id === ask.who)?.name ?? ''} onClose={() => setAsk(null)}>
          <div class="stack tight">
            <p>
              <b>{pts(rank.find((r) => r.id === ask.who)?.points ?? 0)}</b>
              {s.rules.betting && (
                <>
                  , <b>{coinsOf(rank.find((r) => r.id === ask.who)?.chips ?? 0, s.rules)}</b>
                </>
              )}
            </p>
            <History list={l.filter((e) => e.who === ask.who)} r={s.rules} />
            {l.some((e) => e.who === ask.who && e.extra) && (
              <>
                <h3>Given by hand</h3>
                {l
                  .filter((e) => e.who === ask.who && e.extra)
                  .map((e) => (
                    <div class="line" key={e.extra}>
                      <span class="grow">{e.why}</span>
                      <button onClick={() => void act({ do: 'give-off', id: e.extra })}>Take back</button>
                    </div>
                  ))}
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
