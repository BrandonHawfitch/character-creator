/** The DM's remote control for the table. */
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  EFFECTS,
  LIMITS,
  MOOD_NAMES,
  MOODS,
  type Line,
  type Mode,
  type Scene,
  type Stage,
} from '../../shared/stage.ts';
import { api } from '../api.ts';
import { useStage, type StageAnswer } from '../stage.tsx';
import { Confirm, Dialog, errorText, Field, Icon, Note, useApp } from '../ui.tsx';
import { upload } from './dmtools.tsx';
import { More } from './fight/parts.tsx';
import { TablePreview } from './preview.tsx';

const VIEWS: [Exclude<Mode, 'scene'>, string, string][] = [
  ['auto', 'Follow the game', 'The map or the turn order when there is one, otherwise a title'],
  ['map', 'Map only', 'The open map, as large as it goes'],
  ['order', 'Turn order', 'Who is fighting and whose turn it is, without the map'],
  ['party', 'The party', 'Every character at the table with their health, by your settings'],
  ['tourney', 'Tournament', 'The vote, the draw and the standings'],
  ['blank', 'Blank', 'A dark screen. Weather and effects still show.'],
];
const FX: Record<string, [string, string]> = {
  flash: ['Lightning', 'One bright flash'],
  shake: ['Shake', 'The screen shakes for a moment'],
  confetti: ['Confetti', 'For winners'],
};
const what = (s: Scene) =>
  [s.image && 'picture', s.text && 'text', s.lines?.length && `${s.lines.length} score${s.lines.length > 1 ? 's' : ''}`]
    .filter(Boolean)
    .join(', ') || 'title';

function ScreenLink() {
  const { say } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    api('GET', 'table/settings').then(
      (r) => setToken(r.token),
      (e) => say(errorText(e), true),
    );
  }, []);
  const link = async (b: object) => {
    try {
      setToken((await api('POST', 'table/link', b)).token);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const url = token ? `${location.origin}/#/screen/${token}` : '';
  return (
    <section class="panel stack tight">
      <h2>Put the table on a big screen</h2>
      <p>
        Open this link on a TV, monitor or tablet that everyone can see. It shows the table, needs no profile, and holds
        only what players may know. Anyone on your network who has the link can open it.
      </p>
      {token === null ? (
        <p>Loading…</p>
      ) : url ? (
        <>
          <input
            readOnly
            class="mono"
            value={url}
            aria-label="Link to the table"
            onFocus={(e) => e.currentTarget.select()}
          />
          <div class="row">
            <a class="btn primary" href={url} target="_blank" rel="noreferrer">
              Open it here
            </a>
            <button onClick={() => void link({ renew: true })}>Make a new link</button>
            <button onClick={() => void link({ off: true })}>Turn off</button>
          </div>
        </>
      ) : (
        <div>
          <button class="primary" onClick={() => void link({})}>
            Make a link
          </button>
        </div>
      )}
    </section>
  );
}

export function ScreenControl() {
  const { say } = useApp();
  const f = useStage();
  const [edit, setEdit] = useState<Partial<Scene> | null>(null);
  const [gone, setGone] = useState<Scene | null>(null);
  const [words, setWords] = useState('');
  const [sides, setSides] = useState('20');
  if (!f.v?.all) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const v = f.v;
  const s: Stage = v.all!;
  const send = async (b: object) => {
    try {
      const r = await api<StageAnswer & { fx?: { kind: string; sides?: number; result?: number; text?: string } }>(
        'POST',
        'stage',
        b,
      );
      f.set(r);
      if (r.fx?.kind === 'die') say(`The d${r.fx.sides} shows ${r.fx.result}.`);
      if (r.fx && 'do' in b && (b as { do: string }).do === 'pick') say(`Picked: ${r.fx.text}.`);
      return '';
    } catch (e) {
      const t = errorText(e);
      say(t, true);
      return t;
    }
  };
  const now = v.mode === 'scene' ? s.scenes.find((x) => x.id === s.scene) : undefined;
  return (
    <>
      <section class="panel stack tight">
        <div class="row between">
          <h2>On the table now: {now ? now.name : VIEWS.find(([k]) => k === v.mode)?.[1]}</h2>
        </div>
        <p>The big screen and every player’s Table page show the same.</p>
        <div class="viewpick" role="group" aria-label="What the table shows">
          {VIEWS.map(([k, n, tip]) => (
            <button
              key={k}
              aria-pressed={v.mode === k}
              data-tip={tip}
              onClick={() => void send({ do: 'show', mode: k })}
            >
              {n}
            </button>
          ))}
        </div>
        {now?.lines && now.lines.length > 0 && <Live s={now} send={send} />}
        <TablePreview />
      </section>
      <div class="setgrid">
        <section class="panel stack tight">
          <h2>Weather</h2>
          <p class="soft">
            Drawn over whatever is on the screen, until you change it.
            {now?.mood &&
              now.mood !== 'none' &&
              s.mood === 'none' &&
              ` This scene brings its own: ${MOOD_NAMES[now.mood].toLowerCase()}.`}
          </p>
          <div class="viewpick" role="group" aria-label="Weather">
            {MOODS.map((m) => (
              <button key={m} aria-pressed={s.mood === m} onClick={() => void send({ do: 'mood', mood: m })}>
                {MOOD_NAMES[m]}
              </button>
            ))}
          </div>
        </section>
        <section class="panel stack tight">
          <h2>Effects</h2>
          <p class="soft">Each plays once.</p>
          <div class="row">
            {EFFECTS.filter((k) => FX[k]).map((k) => (
              <button key={k} data-tip={FX[k][1]} onClick={() => void send({ do: 'fx', fx: { kind: k } })}>
                {FX[k][0]}
              </button>
            ))}
          </div>
          <div class="row">
            <select
              aria-label="Which die"
              style={{ width: 'auto' }}
              value={sides}
              onChange={(e) => setSides(e.currentTarget.value)}
            >
              {[4, 6, 8, 10, 12, 20, 100].map((n) => (
                <option key={n} value={n}>
                  d{n}
                </option>
              ))}
            </select>
            <button
              data-tip="Everyone watches it land. You see the result too."
              onClick={() => void send({ do: 'fx', fx: { kind: 'die', sides: Number(sides) } })}
            >
              <Icon n="d20" />
              Roll it big
            </button>
          </div>
          <form
            class="row nowrap"
            onSubmit={async (e) => {
              e.preventDefault();
              if (words.trim() && !(await send({ do: 'fx', fx: { kind: 'words', text: words.trim() } }))) setWords('');
            }}
          >
            <input
              class="grow"
              maxLength={120}
              placeholder="Round two!"
              aria-label="Words across the screen"
              value={words}
              onInput={(e) => setWords(e.currentTarget.value)}
            />
            <button disabled={!words.trim()}>Show words</button>
          </form>
        </section>
      </div>
      <section class="panel stack tight">
        <div class="row between">
          <h2>Scenes</h2>
          <button class="primary" onClick={() => setEdit({})}>
            <Icon n="plus" />
            New scene
          </button>
        </div>
        {!s.scenes.length && (
          <p>
            A scene is anything you want everyone to look at: a picture of a place, a riddle, the rules of a tavern game
            with a scoreboard, or a track that fills up as the ritual nears its end.
          </p>
        )}
        {s.scenes.map((x) => (
          <div class="line enc" key={x.id}>
            <span class="grow">
              <b>{x.name}</b>
              <small class="block">{what(x)}</small>
            </span>
            {now?.id === x.id ? (
              <button onClick={() => void send({ do: 'show', mode: 'auto' })}>Stop showing</button>
            ) : (
              <button class="primary" onClick={() => void send({ do: 'show', mode: 'scene', scene: x.id })}>
                Show
              </button>
            )}
            <button onClick={() => setEdit(x)}>
              <Icon n="edit" />
              Edit
            </button>
            <More
              label="More"
              items={[
                [
                  'Duplicate',
                  () =>
                    void send({ do: 'save', scene: { ...x, id: undefined, name: `${x.name} (copy)`.slice(0, 200) } }),
                ],
                ['Delete', () => setGone(x)],
              ]}
            />
          </div>
        ))}
      </section>
      <ScreenLink />
      {edit && <Edit s={edit} live={!!now && now.id === edit.id} send={send} onClose={() => setEdit(null)} />}
      {gone && (
        <Confirm
          title={`Delete ${gone.name}?`}
          yes="Delete"
          onClose={() => setGone(null)}
          onYes={() => void send({ do: 'delete', id: gone.id })}
        >
          <p>Its picture and scores go with it. This can’t be undone.</p>
        </Confirm>
      )}
    </>
  );
}

/** Quick changes to the score that is on the screen. */
function Live({ s, send }: { s: Scene; send: (b: object) => Promise<string> }) {
  const [by, setBy] = useState('1');
  const n = Math.max(1, Number(by) || 1);
  return (
    <div class="stack tight">
      <div class="row between">
        <h3>Change the score</h3>
        <div class="row">
          <label class="row">
            Steps of{' '}
            <input
              class="num"
              inputMode="numeric"
              value={by}
              onInput={(e) => setBy(e.currentTarget.value.replace(/\D/g, '').slice(0, 5))}
            />
          </label>
          <button
            data-tip="Shows one of the names below across the screen, chosen by chance"
            onClick={() => void send({ do: 'pick', id: s.id })}
          >
            Pick one at random
          </button>
        </div>
      </div>
      {s.lines!.map((l) => (
        <div class="line" key={l.id}>
          <span class="grow">
            <b>{l.name}</b>
            {l.hidden && <small> hidden from players</small>}
          </span>
          <button
            class="iconbtn"
            aria-label={`${l.name}: ${n} less`}
            onClick={() => void send({ do: 'score', id: s.id, line: l.id, by: -n })}
          >
            <Icon n="minus" />
          </button>
          <b class="scoren">
            {l.value}
            {l.max && `/${l.max}`}
          </b>
          <button
            class="iconbtn"
            aria-label={`${l.name}: ${n} more`}
            onClick={() => void send({ do: 'score', id: s.id, line: l.id, by: n })}
          >
            <Icon n="plus" />
          </button>
          <button
            class="iconbtn"
            aria-label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`}
            data-tip={l.hidden ? 'Show this line to players' : 'Hide this line from players'}
            onClick={() => void send({ do: 'hide', id: s.id, line: l.id, on: !l.hidden })}
          >
            <Icon n={l.hidden ? 'hide' : 'eye'} />
          </button>
        </div>
      ))}
    </div>
  );
}

type Row = { id: string; name: string; value: string; max: string; hidden?: boolean };
function Edit({
  s,
  live,
  send,
  onClose,
}: {
  s: Partial<Scene>;
  live: boolean;
  send: (b: object) => Promise<string>;
  onClose: () => void;
}) {
  const { say } = useApp();
  const [v, set] = useState({
    name: s.name ?? '',
    title: s.title ?? '',
    text: s.text ?? '',
    image: s.image,
    fit: s.fit ?? 'whole',
    rank: !!s.rank,
    mood: s.mood ?? 'none',
  });
  const row = (l?: Line): Row => ({
    id: l?.id ?? crypto.getRandomValues(new Uint32Array(2)).join(''),
    name: l?.name ?? '',
    value: String(l?.value ?? 0),
    max: l?.max ? String(l.max) : '',
    ...(l?.hidden ? { hidden: true } : {}),
  });
  const [rows, setRows] = useState<Row[]>((s.lines ?? []).map(row));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (x: Partial<typeof v>) => set({ ...v, ...x });
  const change = (id: string, x: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...x } : r)));
  const saving = useRef(false);
  const save = async (show: boolean) => {
    if (saving.current) return;
    if (rows.some((r) => !r.name.trim() && (r.max || Number(r.value)))) {
      setError('Give every score line a name, or remove it.');
      return;
    }
    saving.current = true;
    const lines = rows
      .filter((r) => r.name.trim())
      .map((r) => {
        const max = Number(r.max) || undefined;
        const n = Math.trunc(Number(r.value)) || 0;
        return {
          id: r.id,
          name: r.name.trim(),
          value: max ? Math.max(0, Math.min(max, n)) : n,
          ...(max ? { max } : {}),
          ...(r.hidden ? { hidden: true } : {}),
        };
      });
    const e = await send({
      do: 'save',
      show,
      scene: {
        ...(s.id ? { id: s.id } : {}),
        name: v.name,
        ...(v.title.trim() ? { title: v.title } : {}),
        ...(v.text.trim() ? { text: v.text } : {}),
        ...(v.image ? { image: v.image, fit: v.fit } : {}),
        ...(lines.length ? { lines, rank: v.rank } : {}),
        ...(v.mood !== 'none' ? { mood: v.mood } : {}),
      },
    });
    saving.current = false;
    if (e) setError(e);
    else onClose();
  };
  const picture = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const { id } = await upload(file, 'stage');
      set((x) => ({ ...x, image: id }));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const party = async () => {
    try {
      const r: { people: { id: string; name: string }[]; away: string[] } = await api('GET', 'party');
      const add = r.people.filter((p) => !r.away.includes(p.id) && !rows.some((x) => x.name === p.name));
      setRows([...rows, ...add.map((p) => ({ ...row(), name: p.name }))].slice(0, LIMITS.lines));
    } catch (e) {
      say(errorText(e), true);
    }
  };
  return (
    <Dialog wide title={s.id ? `Edit ${s.name}` : 'New scene'} onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <Field label="Name, for you" hint="Players never see it. Left empty, the title is used.">
          <input
            maxLength={200}
            placeholder="Drinking contest"
            value={v.name}
            onInput={(e) => put({ name: e.currentTarget.value })}
          />
        </Field>
        <Field label="Title on the screen">
          <input
            maxLength={300}
            placeholder="The Brass Tankard Challenge"
            value={v.title}
            onInput={(e) => put({ title: e.currentTarget.value })}
          />
        </Field>
        <Field label="Text">
          <textarea rows={4} maxLength={8000} value={v.text} onInput={(e) => put({ text: e.currentTarget.value })} />
        </Field>
        <div class="row picpick">
          <label class="btn">
            <Icon n="plus" />
            {v.image ? 'Change picture' : 'Add a picture'}
            <input
              type="file"
              accept="image/*"
              class="sr"
              onChange={(e) => {
                const x = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (x) void picture(x);
              }}
            />
          </label>
          {busy && <span role="status">Adding the picture…</span>}
          {v.image && !busy && (
            <>
              <span class="good_">
                <Icon n="check" />
                Picture added
              </span>
              <button type="button" class="quiet" onClick={() => put({ image: undefined })}>
                Remove
              </button>
              <label class="check">
                <input
                  type="checkbox"
                  checked={v.fit === 'fill'}
                  onChange={() => put({ fit: v.fit === 'fill' ? 'whole' : 'fill' })}
                />
                Fill the screen, with the words on top
              </label>
            </>
          )}
        </div>
        <fieldset class="stack tight">
          <legend>
            <b>Scores and tracks</b>
          </legend>
          <p class="soft">
            For minigames, chases and countdowns. Give one a “full at” number and it becomes a track that fills up.
          </p>
          {rows.map((r) => (
            <div class="row nowrap scorerow" key={r.id}>
              <input
                class="grow"
                maxLength={200}
                placeholder="Name"
                aria-label="Name"
                value={r.name}
                onInput={(e) => change(r.id, { name: e.currentTarget.value })}
              />
              <label>
                Now
                <input
                  class="num"
                  inputMode="text"
                  value={r.value}
                  onInput={(e) => change(r.id, { value: e.currentTarget.value.replace(/[^\d-]/g, '').slice(0, 7) })}
                />
              </label>
              <label>
                Full at
                <input
                  class="num"
                  inputMode="numeric"
                  placeholder="–"
                  value={r.max}
                  onInput={(e) => change(r.id, { max: e.currentTarget.value.replace(/\D/g, '').slice(0, 7) })}
                />
              </label>
              <button
                type="button"
                class="iconbtn"
                aria-label={`Remove ${r.name || 'this line'}`}
                onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
              >
                <Icon n="close" />
              </button>
            </div>
          ))}
          <div class="row">
            {rows.length < LIMITS.lines && (
              <button type="button" onClick={() => setRows([...rows, row()])}>
                <Icon n="plus" />
                Add a line
              </button>
            )}
            <button type="button" onClick={() => void party()}>
              Add the party
            </button>
            {rows.length > 1 && (
              <label class="check">
                <input type="checkbox" checked={v.rank} onChange={() => put({ rank: !v.rank })} />
                Highest first
              </label>
            )}
          </div>
        </fieldset>
        <Field label="Weather with this scene">
          <select value={v.mood} onChange={(e) => put({ mood: e.currentTarget.value as typeof v.mood })}>
            {MOODS.map((m) => (
              <option key={m} value={m}>
                {MOOD_NAMES[m]}
              </option>
            ))}
          </select>
        </Field>
        {error && <Note bad>{error}</Note>}
        <div class="row end">
          {!live && (
            <button type="button" disabled={busy} onClick={() => void save(true)}>
              Save and show
            </button>
          )}
          <button class="primary" disabled={busy}>
            {live ? 'Save, and update the screen' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
