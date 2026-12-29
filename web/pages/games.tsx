/** Games as a whole: what is here, and putting a newer file in place of one with a single button. */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Kept, Touch } from '../../shared/connect.ts';
import {
  type GameFile,
  type Installed,
  keyOf,
  PARTS,
  type Plan,
  type PlanRow,
  type Row,
  rowsOf,
} from '../../shared/game.ts';
import { api, contentChanged } from '../api.ts';
import { big } from './gamefile.tsx';
import { Confirm, errorText, Icon, Note, useApp } from '../ui.tsx';

const day = (s: string) => {
  const d = new Date(s);
  return Number.isNaN(+d)
    ? ''
    : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`);
const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? ''));

/** The games that were added from files, each with what can be done to it. */
export function GamesHere({ round, changed }: { round: number; changed: () => void }) {
  const { say } = useApp();
  const [list, setList] = useState<Installed[] | null>(null);
  const [ask, setAsk] = useState<{ g: Installed; what: 'undo' | 'remove' } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Installed[]>('GET', 'game/games').then(setList, (e) => say(errorText(e), true));
  }, [round]);
  if (!list?.length) return null;
  const go = async (g: Installed, what: 'undo' | 'remove') => {
    setBusy(true);
    try {
      const r = await api<{ notes?: string[] }>('POST', `game/${what}`, { id: g.id });
      say(
        [what === 'undo' ? `${g.name} is back to how it was.` : `${g.name} was removed.`, ...(r.notes ?? [])].join(' '),
      );
      contentChanged();
      changed();
    } catch (e) {
      say(errorText(e), true);
    }
    setBusy(false);
  };
  return (
    <section class="panel stack tight">
      <h2>Games and packs here</h2>
      <ul class="gamelist">
        {list.map((g) => (
          <li key={g.id}>
            <div class="grow">
              <b>{g.name}</b>
              <small class="block">
                {g.count
                  ? `${things(g.count)}. File made ${day(g.made)}, added ${day(g.added)}`
                  : `Removed ${day(g.undo?.at ?? '')}`}
              </small>
            </div>
            {g.undo && (
              <button disabled={busy} onClick={() => setAsk({ g, what: 'undo' })}>
                <Icon n="undo" />
                {g.undo.removed ? 'Bring it back' : g.undo.first ? 'Undo adding it' : 'Undo the last update'}
              </button>
            )}
            {g.count > 0 && (
              <button disabled={busy} onClick={() => setAsk({ g, what: 'remove' })}>
                Remove…
              </button>
            )}
          </li>
        ))}
      </ul>
      {ask && (
        <Confirm
          title={
            ask.what === 'remove'
              ? `Remove ${ask.g.name}?`
              : ask.g.undo?.removed
                ? `Bring ${ask.g.name} back?`
                : ask.g.undo?.first
                  ? `Undo adding ${ask.g.name}?`
                  : 'Undo the last update?'
          }
          yes={ask.what === 'remove' ? 'Remove it' : ask.g.undo?.removed ? 'Bring it back' : 'Undo it'}
          onClose={() => setAsk(null)}
          onYes={() => void go(ask.g, ask.what)}
        >
          {ask.what === 'remove' ? (
            <p>
              Its {things(ask.g.count)} go, and fights that are running end. Players’ own characters and the table
              settings stay. You can bring it back afterwards.
            </p>
          ) : (
            <p>
              Everything the change on {day(ask.g.undo?.at ?? '')} replaced or removed comes back as it was, and what it
              added goes. Changes you made to those things since then are lost.
            </p>
          )}
        </Confirm>
      )}
    </section>
  );
}

function Names({ rows, children, open }: { rows: Row[]; children: ComponentChildren; open?: boolean }) {
  if (!rows.length) return null;
  const parts = [...new Set(rows.map((r) => r.part))];
  return (
    <details class="planpart" open={open}>
      <summary>{children}</summary>
      {parts.map((p) => (
        <p key={p}>
          <b>{PARTS[p]}:</b>{' '}
          {rows
            .filter((r) => r.part === p)
            .map((r) => r.name)
            .join(', ')}
        </p>
      ))}
    </details>
  );
}
type Choice = { keep: ReadonlySet<string>; all: boolean; edits: ReadonlySet<string> };
const START: Choice = { keep: new Set(), all: false, edits: new Set() };
const flip = (s: ReadonlySet<string>, k: string) => {
  const n = new Set(s);
  if (!n.delete(k)) n.add(k);
  return n;
};
type Looked = {
  file: GameFile;
  plan?: Plan;
  error?: string;
  done?: {
    added: number;
    removed: number;
    notes: string[];
    id: string;
    people: Touch[];
    fights: string[];
    elsewhere?: number;
    kept: Kept[];
  };
};

/** A long list, cut short until it is opened. */
function Some({ names, n = 6 }: { names: string[]; n?: number }) {
  const [open, setOpen] = useState(false);
  if (open || names.length <= n + 1) return <>{listed(names)}</>;
  return (
    <>
      {names.slice(0, n).join(', ')}{' '}
      <button class="quiet inline" onClick={() => setOpen(true)}>
        and {names.length - n} more
      </button>
    </>
  );
}
/** What a change of the library comes to for the characters here. */
function People({
  people,
  fights,
  elsewhere,
  kept,
  past,
}: {
  people: Touch[];
  fights: string[];
  elsewhere?: number;
  kept: Kept[];
  past?: boolean;
}) {
  if (!people.length && !fights.length && !kept.length && !elsewhere) return null;
  return (
    <div class="stack tight follows">
      {people.length > 0 && (
        <>
          <h3>{past ? 'Characters that changed' : 'Characters that change with it'}</h3>
          <ul class="log">
            {people.map((x) => (
              <li key={x.id}>
                <b>{x.name}</b>
                {x.numbers.length > 0 && <> {x.numbers.join(', ')}.</>}
                {x.changed.length > 0 && (
                  <>
                    {' '}
                    {past ? 'Has' : 'Gets'} the new version of <Some names={x.changed} />.
                  </>
                )}
                {x.open.length > 0 && (
                  <>
                    {' '}
                    <b class="flag">To choose:</b> {listed(x.open)}.
                  </>
                )}
                {x.lost.length > 0 && (
                  <>
                    {' '}
                    <b class="flag">Gone:</b> {listed(x.lost)}.
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {kept.length > 0 && (
        <p>
          <b>{past ? 'Kept' : 'Stays'}, because characters have it:</b>{' '}
          {kept.map((k) => `${k.name} (${listed([...new Set(k.who)])})`).join(', ')}. It’s no longer in the file.
        </p>
      )}
      {fights.length > 0 && (
        <p>
          <b>Creatures brought up to date in:</b> {listed(fights)}.
        </p>
      )}
      {!!elsewhere && (
        <p>
          The library is shared, so it also {past ? 'reached' : 'reaches'}{' '}
          {elsewhere === 1 ? 'one character or encounter' : `${elsewhere} characters or encounters`} in other campaigns.
        </p>
      )}
    </div>
  );
}

/** What saying yes comes to, for one file. */
const does = (p: Plan, c: Choice) => ({
  over: p.rows.filter((r) => (r.is === 'changed' || (c.all && r.is === 'same')) && !c.keep.has(keyOf(r))),
  fresh: p.rows.filter((r) => r.is === 'new' && !c.keep.has(keyOf(r))),
  gone: p.gone.filter((r) => !c.keep.has(keyOf(r))),
});
const nothing = (d: ReturnType<typeof does>) => !d.over.length && !d.fresh.length && !d.gone.length;

function PlanCard({ x, c, set, pieces }: { x: Looked; c: Choice; set: (c: Choice) => void; pieces: () => void }) {
  const { file, plan: p } = x;
  if (!p)
    return (
      <section class="panel stack tight">
        <h2>{file.name}</h2>
        {x.error ? <Note bad>{x.error}</Note> : <p>Comparing it with what is here…</p>}
      </section>
    );
  const { over, fresh, gone } = does(p, c);
  const same = p.rows.filter((r) => r.is === 'same');
  const blocked = p.rows.filter((r) => r.is === 'blocked');
  // changed here since it was added, and about to be replaced or removed
  const mine = [
    ...p.rows.filter((r) => r.touched && (r.is === 'changed' || (c.all && r.is === 'same'))),
    ...p.gone.filter((r) => r.touched),
  ] as PlanRow[];
  const busy = [...over, ...gone].filter((r) => (r as PlanRow).busy);
  const older = p.had && p.made < p.had.made;
  // library content is among what changes
  const books = [...over, ...fresh, ...gone].some((r) => r.part === 'packs');
  return (
    <section class="panel stack tight">
      <div>
        <h2>{p.name}</h2>
        <small>
          File made {day(p.made)}
          {p.had ? `. The one here was made ${day(p.had.made)}.` : ''}
        </small>
      </div>
      {older && <Note bad>This file is older than the one that is here.</Note>}
      {nothing(does(p, c)) ? (
        <p>
          <b>Nothing to do:</b> what is here already matches this file.
        </p>
      ) : (
        <div class="plan">
          <Names rows={over}>
            <b>{over.length}</b> replaced
          </Names>
          <Names rows={fresh} open={!over.length && !gone.length && fresh.length < 8}>
            <b>{fresh.length}</b> new
          </Names>
          <Names rows={gone}>
            <b>{gone.length}</b> removed: no longer part of this game
          </Names>
          {!c.all && (
            <Names rows={same}>
              <b>{same.length}</b> left alone: the same in both files
            </Names>
          )}
        </div>
      )}
      {p.rows.map(
        (r) =>
          r.diff &&
          over.includes(r) && (
            <div class="packdiff" key={keyOf(r)}>
              <b>{r.name}</b>
              {(
                [
                  ['changed', r.diff.changed],
                  ['new', r.diff.fresh],
                  ['removed', r.diff.gone],
                ] as const
              ).map(
                ([say, l]) =>
                  l.length > 0 && (
                    <p key={say}>
                      {l.length} {say}: <Some names={l} />
                    </p>
                  ),
              )}
              {!r.diff.changed.length && !r.diff.fresh.length && !r.diff.gone.length && (
                <p>The same entries, listed differently.</p>
              )}
            </div>
          ),
      )}
      {books && (
        <People
          people={p.people}
          fights={p.fights}
          elsewhere={p.elsewhere}
          kept={[...over, ...gone].flatMap((r) => ('kept' in r && r.kept) || [])}
        />
      )}
      {books && p.others.length > 0 && (
        <fieldset class="stack tight">
          <legend>
            <b>Other packs with the same content</b>
          </legend>
          <small>From now on the file’s version is used. Tick a pack to keep using that one instead.</small>
          {p.others.map((o) => {
            const k = `packs/${o.id}`;
            return (
              <label class="check" key={k}>
                <input type="checkbox" checked={c.keep.has(k)} onChange={() => set({ ...c, keep: flip(c.keep, k) })} />
                <span>
                  Keep using “{o.name}”
                  <small class="block">
                    {o.names.length
                      ? `${o.names.length === 1 ? '1 entry is' : `${o.names.length} entries are`} different in it. `
                      : 'It has the same entries. '}
                    {o.whole && !c.keep.has(k) && 'The file has everything in it, so this pack is deleted.'}
                  </small>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {books && p.edited.length > 0 && (
        <fieldset class="stack tight">
          <legend>
            <b>Edited by hand here</b>
          </legend>
          <small>Your version stays in use. Tick the ones where you’d rather have the file’s new version.</small>
          {p.edited.map((e) => (
            <label class="check" key={e.key}>
              <input
                type="checkbox"
                checked={c.edits.has(e.key)}
                onChange={() => set({ ...c, edits: flip(c.edits, e.key) })}
              />
              <span>Use the new {e.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {blocked.map((r) => (
        <Note key={keyOf(r)}>
          {r.name} is left out. {r.busy}
        </Note>
      ))}
      {busy.length > 0 && (
        <Note>
          In use right now: {listed(busy.map((r) => r.name))}.{' '}
          {busy.length === 1 ? 'It ends or closes' : 'They end or close'} for players when you continue.
        </Note>
      )}
      {p.results && !c.keep.has('tourney/program') && (
        <Note bad>The tournament starts over: votes, bets and results so far are cleared. Who takes part stays.</Note>
      )}
      {mine.length > 0 && (
        <fieldset class="stack tight">
          <legend>
            <b>Changed here since they were added</b>
          </legend>
          <small>Tick the ones to keep as they are here.</small>
          {mine.map((r) => {
            const k = keyOf(r);
            return (
              <label class="check" key={k}>
                <input type="checkbox" checked={c.keep.has(k)} onChange={() => set({ ...c, keep: flip(c.keep, k) })} />
                <span>
                  Keep my {r.name} <small>{PARTS[r.part]}</small>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {same.length > 0 && (
        <label class="check set_">
          <input type="checkbox" checked={c.all} onChange={() => set({ ...c, all: !c.all })} />
          <span>
            <b>Put everything back as in the file</b>
            <small class="block">Also replaces the {things(same.length)} that didn’t change between the files.</small>
          </span>
        </label>
      )}
      <div>
        <button class="quiet" onClick={pieces}>
          Choose piece by piece
        </button>
      </div>
    </section>
  );
}

/** One or more files that were chosen: what each would do, and one button for all of it. */
export function Replacing({
  files,
  onClose,
  pieces,
  back = 'Back to game files',
}: {
  files: GameFile[];
  onClose: () => void;
  pieces: (f: GameFile) => void;
  /** what the button that closes it says when it is done */ back?: string;
}) {
  const { say } = useApp();
  const [all, setAll] = useState<Looked[]>(files.map((file) => ({ file })));
  const [choice, setChoice] = useState<Choice[]>(files.map(() => START));
  const [busy, setBusy] = useState('');
  const put = <T,>(set: (f: (l: T[]) => T[]) => void, i: number, x: T | ((was: T) => T)) =>
    set((l) => l.map((y, j) => (j === i ? (typeof x === 'function' ? (x as (w: T) => T)(y) : x) : y)));
  useEffect(() => {
    let gone = false;
    void (async () => {
      for (const [i, file] of files.entries()) {
        try {
          const plan = (await (await big('look', JSON.stringify(file), 'application/octet-stream')).json()) as Plan;
          if (gone) return;
          put(setAll, i, { file, plan });
          // a character someone has been playing stays theirs unless the DM says otherwise
          const keep = plan.rows.filter((r) => r.part === 'characters' && r.touched && r.is === 'changed').map(keyOf);
          put(setChoice, i, { ...START, keep: new Set(keep) });
        } catch (e) {
          put(setAll, i, { file, error: errorText(e) });
        }
      }
    })();
    return () => {
      gone = true;
    };
  }, []);
  const ready = all.every((x) => x.plan || x.error);
  const todo = all
    .map((x, i) => ({ x, i, c: choice[i] }))
    .filter(({ x, c }) => x.plan && !x.done && !nothing(does(x.plan, c)));
  const run = async () => {
    for (const { x, i, c } of todo) {
      setBusy(x.file.name);
      try {
        const done = await api<Looked['done']>('POST', 'game/replace', {
          ticket: x.plan!.ticket,
          keep: [...c.keep],
          all: c.all,
          edits: [...c.edits],
        });
        put<Looked>(setAll, i, (was) => ({ ...was, done }));
      } catch (e) {
        put<Looked>(setAll, i, { file: x.file, error: errorText(e) });
        say(errorText(e), true);
        break;
      }
    }
    contentChanged();
    setBusy('');
  };
  const finished = all.some((x) => x.done) && !todo.length;
  const onlyBooks = files.every((f) => rowsOf(f).every((r) => r.part === 'packs'));
  const has = todo.some(({ x }) => x.plan!.rows.some((r) => r.to !== undefined) || x.plan!.gone.length);
  return (
    <div class="stack">
      {all.map((x, i) =>
        x.done ? (
          <section class="panel stack tight" key={x.file.name + i}>
            <h2>
              <Icon n="check" /> {x.file.name}
            </h2>
            <p role="status">
              Done: {things(x.done.added)} {x.plan?.had || has ? 'put in place' : 'added'}
              {x.done.removed ? `, ${x.done.removed} removed` : ''}.{' '}
              {x.file.docs?.length ? 'New documents are only yours until you share them. ' : ''}
              You can undo it under <a href="#/workshop/game">Game files</a>.
            </p>
            <People people={x.done.people} fights={x.done.fights} kept={x.done.kept} past />
            {x.done.notes.map((n) => (
              <Note key={n}>{n}</Note>
            ))}
          </section>
        ) : (
          <PlanCard
            key={x.file.name + i}
            {...{ x }}
            c={choice[i]}
            set={(c) => put(setChoice, i, c)}
            pieces={() => pieces(x.file)}
          />
        ),
      )}
      {ready && !finished && todo.length > 0 && (
        <p class="soft">
          {onlyBooks
            ? 'What players chose for their characters stays. You can undo this afterwards.'
            : 'What players chose for their characters, who may read which document and who takes part in the tournament stay as they are. You can undo this afterwards.'}
        </p>
      )}
      <div class="savebar">
        <button class="grow_" onClick={onClose} disabled={!!busy}>
          {finished || (ready && !todo.length) ? back : 'Cancel'}
        </button>
        {!finished && todo.length > 0 && (
          <button class="primary" disabled={!ready || !!busy} onClick={() => void run()}>
            {busy
              ? `Working on ${busy}…`
              : has
                ? todo.length > 1
                  ? 'Update them all'
                  : `Update ${todo[0].x.file.name}`
                : todo.length > 1
                  ? 'Add them all'
                  : `Add ${todo[0].x.file.name}`}
          </button>
        )}
        {finished && (
          <a class="btn primary" href={onlyBooks ? '#/library' : '#/dm'}>
            {onlyBooks ? 'Open the library' : 'Open the DM screen'}
          </a>
        )}
      </div>
    </div>
  );
}
