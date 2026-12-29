/** Game files: choose what goes into one file, and what to add from one. */
import { asThem } from '../as.ts';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  ALL_PARTS,
  type GameFile,
  keyOf,
  only,
  PARTS,
  readGame,
  type Row,
  rowsOf,
  type State,
} from '../../shared/game.ts';
import { api, ApiError, contentChanged } from '../api.ts';
import { GamesHere, Replacing } from './games.tsx';
import { Confirm, Dialog, Edition_, errorText, Note, useApp } from '../ui.tsx';

type Found = Row & { synced?: boolean };
type Set_ = ReadonlySet<string>;

export const saveFile = (name: string, body: BlobPart) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  a.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'loreforge'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
/** Large bodies go as a file: the usual requests have a limit that pictures would exceed. */
export async function big(url: string, body: BodyInit, type: string): Promise<Response> {
  const r = await fetch(asThem(`/api/game/${url}`), { method: 'POST', headers: { 'Content-Type': type }, body }).catch(
    () => {
      throw new ApiError(0, 'Can’t reach the server.', null);
    },
  );
  if (r.ok) return r;
  const data = await r.json().catch(() => null);
  throw new ApiError(r.status, data?.error ?? `The server answered with an error (${r.status}).`, data);
}
export const makeGame = async (name: string, picks: string[]) =>
  (await big('make', JSON.stringify({ name, picks }), 'application/json')).blob();
export const addGame = async (
  file: GameFile,
  to: Record<string, string>,
): Promise<{ added: number; notes: string[] }> =>
  (await big('add', JSON.stringify({ file, to }), 'application/octet-stream')).json();

/** Game files and content packs, content first: characters and creatures may use it. */
export async function readGames(l: File[]): Promise<GameFile[]> {
  const all = await Promise.all(
    l.map(async (f) => readGame(await f.text(), f.name, new Date(f.lastModified).toISOString())),
  );
  const books = (f: GameFile) => (rowsOf(f).every((r) => r.part === 'packs') ? 0 : 1);
  return all.sort((a, b) => books(a) - books(b));
}

function Rows({
  rows,
  on,
  set,
  state = () => undefined,
}: {
  rows: Found[];
  on: Set_;
  set: (s: Set_) => void;
  state?: (r: Found) => { say?: ComponentChildren; off?: boolean } | undefined;
}) {
  const flip = (l: Found[], yes: boolean) => {
    const next = new Set(on);
    for (const r of l) {
      if (yes && !state(r)?.off) next.add(keyOf(r));
      else next.delete(keyOf(r));
    }
    set(next);
  };
  return (
    <div class="gamerows">
      {ALL_PARTS.map((p) => {
        const l = rows.filter((r) => r.part === p);
        if (!l.length) return null;
        const free = l.filter((r) => !state(r)?.off);
        const n = l.filter((r) => on.has(keyOf(r))).length;
        return (
          <fieldset key={p}>
            <legend class="sr">{PARTS[p]}</legend>
            <label class="check head">
              <input
                type="checkbox"
                checked={n > 0 && n === free.length}
                disabled={!free.length}
                ref={(x) => {
                  if (x) x.indeterminate = n > 0 && n < free.length;
                }}
                onChange={() => flip(l, n < free.length)}
              />
              <b class="grow">{PARTS[p]}</b>
              <small>
                {n} of {l.length}
              </small>
            </label>
            {l.map((r) => {
              const k = keyOf(r);
              const s = state(r);
              return (
                <label class="check" key={k}>
                  <input type="checkbox" checked={on.has(k)} disabled={s?.off} onChange={() => flip([r], !on.has(k))} />
                  <span class="grow">
                    {r.name}
                    {r.note && <small class="block">{r.note}</small>}
                  </span>
                  {s?.say}
                  {r.edition && <Edition_ e={r.edition} />}
                </label>
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
}

export function GameFilePage() {
  const [files, setFiles] = useState<GameFile[] | null>(null);
  const [piece, setPiece] = useState<GameFile | null>(null);
  const [round, setRound] = useState(0);
  const again = () => {
    setFiles(null);
    setPiece(null);
    setRound(round + 1);
  };
  if (piece) return <Adding key={piece.made + piece.name} file={piece} onClose={again} />;
  if (files) return <Replacing files={files} onClose={again} pieces={setPiece} />;
  return (
    <div class="stack">
      <Choosing open={setFiles} />
      <GamesHere round={round} changed={() => setRound(round + 1)} />
      <FromCampaign open={setPiece} />
      <Making key={round} />
    </div>
  );
}

/** Encounters, maps and documents of one campaign can be used in another. */
function FromCampaign({ open }: { open: (f: GameFile) => void }) {
  const { campaigns, campaign, say } = useApp();
  const mine = campaigns.filter((c) => c.role === 'dm' && c.id !== campaign);
  const [from, setFrom] = useState<(typeof mine)[number] | null>(null);
  const [rows, setRows] = useState<Found[] | null>(null);
  const [on, setOn] = useState<Set_>(new Set());
  const [busy, setBusy] = useState(false);
  if (!mine.length) return null;
  const look = async (c: (typeof mine)[number]) => {
    setFrom(c);
    setRows(null);
    setOn(new Set());
    try {
      setRows(await api<Found[]>('GET', `game/from/${c.id}`));
    } catch (e) {
      say(errorText(e), true);
      setFrom(null);
    }
  };
  const take = async () => {
    setBusy(true);
    try {
      const r = await big(`from/${from!.id}`, JSON.stringify({ picks: [...on] }), 'application/json');
      open(readGame(await r.text(), from!.name));
    } catch (e) {
      say(errorText(e), true);
    }
    setBusy(false);
  };
  return (
    <section class="panel stack tight">
      <h2>Copy from another campaign</h2>
      <p>Encounters with their maps, documents, scenes and more. The library is shared already.</p>
      <div class="row">
        {mine.map((c) => (
          <button key={c.id} onClick={() => void look(c)}>
            {c.name}
          </button>
        ))}
      </div>
      {from && (
        <Dialog wide title={`Copy from ${from.name}`} onClose={() => setFrom(null)}>
          <div class="stack tight">
            {!rows && <p>Loading…</p>}
            {rows && !rows.length && <p>There is nothing in it to copy yet.</p>}
            {rows && rows.length > 0 && (
              <>
                <Rows rows={rows} on={on} set={setOn} />
                <div class="savebar">
                  <span class="grow">{on.size ? `${on.size} ticked` : 'Nothing ticked'}</span>
                  <button class="primary" disabled={busy || !on.size} onClick={() => void take()}>
                    Continue
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Choosing({ open }: { open: (f: GameFile[]) => void }) {
  const { say } = useApp();
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const take = async (l: FileList | null | undefined) => {
    if (!l?.length) return;
    try {
      open(await readGames([...l]));
    } catch (x) {
      say(errorText(x), true);
    }
  };
  return (
    <section
      class={`panel stack tight dropzone${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take(e.dataTransfer?.files);
      }}
    >
      <h2>Add or update a game</h2>
      <p>
        A newer file of a game takes the place of the whole one here: what changed is replaced, and what is no longer in
        it goes. You see what will happen first, and can undo it.
      </p>
      <div class="row">
        <button class="primary" onClick={() => pick.current?.click()}>
          Choose game files
        </button>
        <small class="onlywide">or drop them here, several at once if you like</small>
      </div>
      <input
        ref={pick}
        type="file"
        multiple
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const l = e.currentTarget.files;
          void take(l).then(() => {
            if (pick.current) pick.current.value = '';
          });
        }}
      />
    </section>
  );
}

function Making() {
  const { say } = useApp();
  const [rows, setRows] = useState<Found[] | null>(null);
  const [on, setOn] = useState<Set_>(new Set());
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Found[]>('GET', 'game').then(
      (l) => {
        setRows(l);
        // whole books are free to sync on the other side, and large
        setOn(new Set(l.filter((r) => !r.synced).map(keyOf)));
      },
      (e) => setError(errorText(e)),
    );
  }, []);
  const make = async () => {
    setBusy(true);
    try {
      const title = name.trim() || 'My game';
      saveFile(title, await makeGame(title, [...on]));
      say('Game file made. Look in your downloads.');
    } catch (e) {
      say(errorText(e), true);
    }
    setBusy(false);
  };
  return (
    <details class="panel making">
      <summary>
        <h2>Make a game file</h2>
      </summary>
      <div class="stack tight">
        <p>
          One file with everything a game needs, pictures included, to add on another copy of the app or to keep as a
          backup. Give it the same name each time, and it updates the one that is there.
        </p>
        {error && <Note bad>{error}</Note>}
        {!rows && !error && <p>Loading…</p>}
        {rows && !rows.length && <p>There is nothing to put in one yet.</p>}
        {rows && rows.length > 0 && (
          <>
            <label class="field">
              <span>Name</span>
              <input
                value={name}
                placeholder="My game"
                maxLength={200}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </label>
            <div class="row">
              <button disabled={busy} onClick={() => setOn(new Set(rows.map(keyOf)))}>
                Tick everything
              </button>
              <button disabled={busy} onClick={() => setOn(new Set())}>
                Tick nothing
              </button>
            </div>
            <Rows rows={rows} on={on} set={setOn} />
            <small>
              Fights are saved as they are and start over where you add them. PINs, tournament results and messages that
              were already sent are never in the file.
            </small>
            <div class="savebar">
              <span class="grow">{on.size ? `${on.size} of ${rows.length} ticked` : 'Nothing ticked'}</span>
              <button class="primary" disabled={busy || !on.size} onClick={() => void make()}>
                {busy ? 'Making it…' : 'Make the file'}
              </button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

export function Adding({ file, onClose }: { file: GameFile; onClose: () => void }) {
  const { say } = useApp();
  const rows = useMemo(() => rowsOf(file), [file]);
  const [states, setStates] = useState<Record<string, State> | null>(null);
  const [on, setOn] = useState<Set_>(new Set());
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState<{ added: number; notes: string[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Record<string, State>>('POST', 'game/match', { rows: rows.map(({ note: _, ...r }) => r) }).then(
      (s) => {
        setStates(s);
        setOn(new Set(rows.map(keyOf).filter((k) => !s[k])));
      },
      (e) => setError(errorText(e)),
    );
  }, []);
  const over = rows.filter((r) => on.has(keyOf(r)) && states?.[keyOf(r)]?.to && !states[keyOf(r)].adds);
  const add = async () => {
    setAsk(false);
    setBusy(true);
    setError('');
    try {
      const to = Object.fromEntries(Object.entries(states!).flatMap(([k, s]) => (s.to ? [[k, s.to]] : [])));
      setDone(await addGame(only(file, on), to));
      contentChanged();
    } catch (e) {
      setError(errorText(e));
      say(errorText(e), true);
    }
    setBusy(false);
  };
  if (done)
    return (
      <section class="panel stack tight">
        <h2>Added</h2>
        <p>
          {done.added === 1 ? 'One thing' : `${done.added} things`} from “{file.name}” {done.added === 1 ? 'is' : 'are'}{' '}
          here now. Players see library content right away, and the rest only when you show or share it.
        </p>
        {done.notes.map((n) => (
          <Note key={n}>{n}</Note>
        ))}
        <div class="row">
          <a class="btn primary" href="#/dm">
            Open the DM screen
          </a>
          <button onClick={onClose}>Back to game files</button>
        </div>
      </section>
    );
  const here = states ? rows.filter((r) => states[keyOf(r)]?.to).length : 0;
  return (
    <section class="panel stack tight">
      <div class="row between">
        <h2>{file.name}</h2>
        <button onClick={onClose}>Close</button>
      </div>
      {error && <Note bad>{error}</Note>}
      {!states && !error && <p>Comparing it with what is here…</p>}
      {states && (
        <>
          <p>
            {here
              ? 'What is new is ticked. What is already here isn’t: tick it to replace the one you have.'
              : 'Everything in it is new here.'}
          </p>
          <div class="row">
            <button onClick={() => setOn(new Set(rows.map(keyOf).filter((k) => !states[k]?.busy)))}>
              Tick everything
            </button>
            <button onClick={() => setOn(new Set())}>Tick nothing</button>
          </div>
          <Rows
            rows={rows}
            on={on}
            set={setOn}
            state={(r) => {
              const s = states[keyOf(r)];
              if (!s) return { say: <small class="tag_">New</small> };
              if (s.busy) return { off: true, say: <small class="tag_ stop">{s.busy}</small> };
              const yes = on.has(keyOf(r));
              return {
                say: (
                  <small class={`tag_${yes && !s.adds ? ' over' : ''}`}>
                    {yes ? (s.adds ? 'Adds to the one here' : 'Replaces the one here') : 'Already here'}
                  </small>
                ),
              };
            }}
          />
          <div class="savebar">
            <span class="grow">
              {on.size
                ? `${on.size} of ${rows.length} ticked${over.length ? `, ${over.length} of them replace something` : ''}`
                : 'Nothing ticked'}
            </span>
            <button
              class="primary"
              disabled={busy || !on.size}
              onClick={() => (over.length ? setAsk(true) : void add())}
            >
              {busy ? 'Adding…' : 'Add what is ticked'}
            </button>
          </div>
        </>
      )}
      {ask && (
        <Confirm
          title={`Replace ${over.length === 1 ? 'one thing' : `${over.length} things`} here?`}
          yes="Replace"
          onClose={() => setAsk(false)}
          onYes={() => void add()}
        >
          <p>
            {over
              .slice(0, 6)
              .map((r) => r.name)
              .join(', ')}
            {over.length > 6 && ` and ${over.length - 6} more`}. The version in the file takes its place.
          </p>
          <p>
            Replaced maps, encounters, characters, content and tournaments are kept in the server’s trash folder.
            Replaced documents, scenes, parts lists, messages and settings aren’t.
          </p>
        </Confirm>
      )}
    </section>
  );
}
