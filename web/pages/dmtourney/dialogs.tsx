/** Preparing trials, giving points, and the rules. */
import { useState } from 'preact/hooks';
import { type Game, NEW, type Rules, RULES, type Tourney, type Trial } from '../../../shared/tourney.ts';

import type { Send, TourneyAnswer } from '../tourney.tsx';
import { Dialog, Field, Icon, NumberInput, useApp } from '../../ui.tsx';
import { uid } from '../../../shared/util.ts';

export const blank = (): Trial => ({ id: uid(), name: '', games: [] });

export function Who({
  s,
  people,
  act,
  onClose,
}: {
  s: Tourney;
  people: NonNullable<TourneyAnswer['people']>;
  act: Send;
  onClose: () => void;
}) {
  const all = [
    ...people,
    ...s.folk.filter((x) => !people.some((p) => p.id === x.id)).map((x) => ({ ...x, player: 'not at the table' })),
  ];
  const [on, setOn] = useState<string[]>(
    s.folk.length ? s.folk.map((x) => x.id) : people.filter((p) => p.player).map((p) => p.id),
  );
  return (
    <Dialog title="Who takes part" onClose={onClose}>
      <div class="stack tight">
        {!all.length && <p>No finished characters yet. They appear here once a player has completed one.</p>}
        {all.map((p) => (
          <label class="check" key={p.id}>
            <input
              type="checkbox"
              checked={on.includes(p.id)}
              onChange={() => setOn(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])}
            />
            <span>
              <b>{p.name}</b>
              {p.player && <small class="block">{p.player}</small>}
            </span>
          </label>
        ))}
        <div class="row end">
          <button onClick={onClose}>Cancel</button>
          <button class="primary" onClick={() => void act({ do: 'folk', ids: on }).then((ok) => ok && onClose())}>
            Save ({on.length})
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function EditTrial({ t, act, onClose }: { t: Trial; act: Send; onClose: () => void }) {
  const [name, setName] = useState(t.name);
  const [text, setText] = useState(t.text ?? '');
  const [secret, setSecret] = useState(!!t.secret);
  const [games, setGames] = useState<Game[]>(t.games.length ? t.games : [{ id: uid(), name: '' }]);
  const put = (id: string, p: Partial<Game>) => setGames(games.map((g) => (g.id === id ? { ...g, ...p } : g)));
  const save = async () => {
    const ok = await act({
      do: 'trial',
      trial: {
        id: t.id,
        name: name.trim(),
        ...(text.trim() ? { text: text.trim() } : {}),
        ...(secret ? { secret: true } : {}),
        games: games
          .filter((g) => g.name.trim())
          .map((g) => ({
            id: g.id,
            name: g.name.trim(),
            ...(g.text?.trim() ? { text: g.text.trim() } : {}),
            ...(g.team ? { team: true } : {}),
          })),
      },
    });
    if (ok) onClose();
  };
  return (
    <Dialog wide title={t.name ? `Edit ${t.name}` : 'New round'} onClose={onClose}>
      <div class="stack tight">
        <Field label="Name" hint="Players see it from the start, unless the round is a secret.">
          <input
            autoFocus
            maxLength={200}
            value={name}
            placeholder="Round 1: Arena"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Field>
        <Field label="A line about it (optional)" hint="Players read it before the vote.">
          <input maxLength={2000} value={text} onInput={(e) => setText(e.currentTarget.value)} />
        </Field>
        <label class="check set_">
          <input type="checkbox" checked={secret} onChange={() => setSecret(!secret)} />
          <span>
            <b>Secret</b>
            <small class="block">
              Players are told only that there is one more round, until you reveal it. Nobody can pick it to count
              double.
            </small>
          </span>
        </label>
        <h3>Games</h3>
        {games.map((g, i) => (
          <div class="tallyset stack tight" key={g.id}>
            <div class="row nowrap">
              <input
                class="grow"
                aria-label={`Game ${i + 1}`}
                placeholder={`Game ${i + 1}`}
                maxLength={200}
                value={g.name}
                onInput={(e) => put(g.id, { name: e.currentTarget.value })}
              />
              <button
                class="iconbtn"
                aria-label={`Remove game ${i + 1}`}
                onClick={() => setGames(games.filter((x) => x.id !== g.id))}
              >
                <Icon n="close" />
              </button>
            </div>
            <input
              aria-label={`About game ${i + 1}`}
              placeholder="What players read when they vote (optional)"
              maxLength={2000}
              value={g.text ?? ''}
              onInput={(e) => put(g.id, { text: e.currentTarget.value })}
            />
            <label class="check">
              <input type="checkbox" checked={!!g.team} onChange={() => put(g.id, { team: !g.team })} />
              Played in teams
            </label>
          </div>
        ))}
        <div>
          <button disabled={games.length >= 12} onClick={() => setGames([...games, { id: uid(), name: '' }])}>
            <Icon n="plus" />
            Add a game
          </button>
        </div>
        <div class="row end">
          <button onClick={onClose}>Cancel</button>
          <button class="primary" disabled={!name.trim()} onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** A whole program from plain text: "# Trial", then "- Game: what it is". */
function readProgram(text: string): Trial[] {
  const out: Trial[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    const mark = (s: string, w: string) => {
      const r = new RegExp(`\\s*\\(${w}\\)\\s*`, 'i');
      return r.test(s) ? { on: true, s: s.replace(r, ' ').trim() } : { on: false, s };
    };
    if ((m = /^#+\s*(.+)$/.exec(line))) {
      const x = mark(m[1], 'secret');
      out.push({ id: uid(), name: x.s.slice(0, 200), games: [], ...(x.on ? { secret: true } : {}) });
    } else if (!line || !out.length) continue;
    else if ((m = /^[-*•]\s*(.+)$/.exec(line))) {
      const x = mark(m[1], 'teams?');
      const i = x.s.indexOf(': ');
      const t = out.at(-1)!;
      if (t.games.length < 12)
        t.games.push({
          id: uid(),
          name: (i > 0 ? x.s.slice(0, i) : x.s).slice(0, 200),
          ...(i > 0
            ? {
                text: x.s
                  .slice(i + 2)
                  .trim()
                  .slice(0, 2000),
              }
            : {}),
          ...(x.on ? { team: true } : {}),
        });
    } else {
      const t = out.at(-1)!;
      t.text = `${t.text ? `${t.text} ` : ''}${line}`.slice(0, 2000);
    }
  }
  return out;
}

export function Paste({ act, onClose }: { act: Send; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const l = readProgram(text);
  const add = async () => {
    setBusy(true);
    for (const t of l)
      if (!(await act({ do: 'trial', trial: t }))) {
        setBusy(false);
        return;
      }
    onClose();
  };
  return (
    <Dialog wide title="Paste a program" onClose={onClose}>
      <div class="stack tight">
        <p>
          One line for each round, starting with <b>#</b>. Under it, one line for each game, starting with <b>-</b>. Add{' '}
          <b>(secret)</b> or <b>(teams)</b> where it applies.
        </p>
        <textarea
          rows={12}
          class="mono"
          aria-label="Program"
          placeholder={
            '# Round 1: Arena\nFight each other\n- The Pit: no magic\n- King of the Hill: hold the moving hill\n# Round 2: Teams\n- Capture the Flag (teams)\n# The finale (secret)\n- One last game'
          }
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        {l.length > 0 && (
          <p>
            {l
              .map(
                (t) =>
                  `${t.name}${t.secret ? ' (secret)' : ''}: ${t.games.length} game${t.games.length === 1 ? '' : 's'}`,
              )
              .join('. ')}
            .
          </p>
        )}
        <div class="row end">
          <button onClick={onClose}>Cancel</button>
          <button class="primary" disabled={!l.length || busy} onClick={() => void add()}>
            Add {l.length || ''} round{l.length === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function Give({ s, act, onClose }: { s: Tourney; act: Send; onClose: () => void }) {
  const { say } = useApp();
  const [on, setOn] = useState<string[]>([]);
  const [p, setP] = useState(0);
  const [c, setC] = useState(0);
  const [why, setWhy] = useState('');
  return (
    <Dialog title="Give or take" onClose={onClose}>
      <div class="stack tight">
        <div class="row">
          {s.folk.map((x) => (
            <button
              key={x.id}
              aria-pressed={on.includes(x.id)}
              onClick={() => setOn(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])}
            >
              {x.name}
            </button>
          ))}
        </div>
        <div class="row">
          <Field label="Points" hint="Below 0 to take">
            <NumberInput value={p} min={-1000} max={1000} onSet={setP} />
          </Field>
          {s.rules.betting && (
            <Field label={s.rules.coins} hint="Below 0 to take">
              <NumberInput value={c} min={-1000} max={1000} onSet={setC} />
            </Field>
          )}
        </div>
        <Field label="Why" hint="They read it in their history.">
          <input maxLength={300} value={why} onInput={(e) => setWhy(e.currentTarget.value)} />
        </Field>
        <div class="row end">
          <button onClick={onClose}>Cancel</button>
          <button
            class="primary"
            disabled={!on.length || (!p && !c)}
            onClick={() =>
              void act({ do: 'give', ids: on, points: p, chips: c, why }).then((ok) => {
                if (ok) {
                  say('Done.');
                  onClose();
                }
              })
            }
          >
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function RulesForm({ s, act, onClose }: { s: Tourney; act: Send; onClose: () => void }) {
  const [r, setR] = useState<Rules>(s.rules);
  const [name, setName] = useState(s.name);
  const [places, setPlaces] = useState(s.rules.places.join(', '));
  const list = places
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  const bad = !list.length || list.some((x) => !Number.isInteger(x) || x < 0);
  const num = (
    k: Exclude<keyof Rules, 'places' | 'betting' | 'doubles' | 'coin' | 'coins' | 'pick'>,
    label: string,
    tip?: string,
    min = 0,
  ) => (
    <Field label={label} tip={tip} key={k}>
      <NumberInput value={r[k]} min={min} max={1000} onSet={(v) => setR((x) => ({ ...x, [k]: v }))} />
    </Field>
  );
  const word = (k: 'coin' | 'coins' | 'pick', label: string) => (
    <Field label={label}>
      <input value={r[k]} maxLength={30} onInput={(e) => setR((x) => ({ ...x, [k]: e.currentTarget.value }))} />
    </Field>
  );
  const tick = (k: 'betting' | 'doubles', name: string, text: string) => (
    <label class="check set_">
      <input type="checkbox" checked={r[k]} onChange={() => setR((x) => ({ ...x, [k]: !x[k] }))} />
      <span>
        <b>{name}</b>
        <small class="block">{text}</small>
      </span>
    </label>
  );
  const nameless = !r.coin.trim() || !r.coins.trim() || !r.pick.trim();
  return (
    <Dialog wide title="Rules and payouts" onClose={onClose}>
      <div class="stack tight">
        <p>Changes count for rounds already played too: every total is worked out again.</p>
        <Field label="Name of the tournament">
          <input value={name} maxLength={200} onInput={(e) => setName(e.currentTarget.value)} />
        </Field>
        <h3>Points</h3>
        <div class="rulegrid">
          <Field label="By place" hint={bad ? 'Whole numbers, such as 5, 3, 1' : undefined}>
            <input value={places} onInput={(e) => setPlaces(e.currentTarget.value)} />
          </Field>
          {num('team', 'Winning team', 'For each member')}
          {num('mvp', 'MVP')}
          {num('crowd', 'Crowd favorite')}
        </div>
        {tick(
          'doubles',
          'A round that counts double',
          'Each player secretly picks one round. What they earn for their place in it is doubled.',
        )}
        {r.doubles && <div class="rulegrid">{word('pick', 'What players call that pick')}</div>}
        {tick(
          'betting',
          'Tokens to bet',
          'Players bet on who wins. Without them, a tournament is only votes and points.',
        )}
        {r.betting && (
          <>
            <div class="rulegrid">
              {word('coin', 'What one is called')}
              {word('coins', 'Several of them')}
              {num('start', 'To begin with')}
              {num('maxBet', 'Most in one bet', undefined, 1)}
              {num('ticket', 'Extra ticket costs')}
              {num('ticketMax', 'Extra tickets a vote', '0 to sell none')}
              {num('reroll', 'Reroll costs')}
              {num('rerollMax', 'Rerolls a round', '0 to sell none')}
              {num('wagers', 'Wagers a round', 'Players bet against each other on who places higher. 0 to have none.')}
            </div>
            <h3>Profit for each one bet</h3>
            <div class="rulegrid">
              {num('payRival', 'A rival comes 1st')}
              {num('paySelf', 'You come 1st yourself')}
              {num('payTop', `Someone in the top ${r.top}`)}
              {num('top', 'How many are the top', undefined, 1)}
              {num('payTeam', 'A team wins', 'For each other team: with 4 teams, 3 times this')}
            </div>
            <h3>At the end</h3>
            <div class="rulegrid">
              {num('swap', `${r.coins} for 1 point`, '0 for no exchange')}
              {num(
                'swapAbove',
                `Counting only ${r.coins} above`,
                `Set it to ${r.start} so that only profit counts. Otherwise someone who never bets still earns points for it.`,
              )}
              {num('swapCap', 'Most points this way')}
            </div>
          </>
        )}
        <div class="row end">
          <button
            class="quiet"
            onClick={() => {
              setR(NEW.rules);
              setPlaces(RULES.places.join(', '));
            }}
          >
            Back to the usual
          </button>
          <button onClick={onClose}>Cancel</button>
          <button
            class="primary"
            disabled={bad || nameless}
            onClick={() => void act({ do: 'set', name, rules: { ...r, places: list } }).then((ok) => ok && onClose())}
          >
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}
