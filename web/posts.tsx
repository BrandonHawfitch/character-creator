/** Votes, questions, messages, handouts, rolls and timers: the cards that slide in, the inbox, and what the table shows. */
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { asks, MESSAGE_FOR, unread, type Post, type Results, type Seen, type Tools } from '../shared/posts.ts';
import type { Edition } from '../shared/types.ts';
import { api } from './api.ts';
import { asThem } from './as.ts';
import { useFresh } from './live.ts';
import { OfferBody, OfferShown } from './offer.tsx';
import { ToolsPanel } from './pages/dmtools.tsx';
import { buzz, Dialog, errorText, Icon, Note, Segmented, useApp, useTitle } from './ui.tsx';

export interface Players {
  id: string;
  name: string;
  online: boolean;
  chars: string[];
}
/** all, players and chars are only sent to a DM */
interface PostsAnswer {
  tools: Tools;
  posts?: Seen[];
  all?: Post[];
  players?: Players[];
  chars?: { id: string; name: string; owner: string; edition: Edition }[];
  now: number;
}
interface Ctx {
  v?: PostsAnswer;
  error: unknown;
  send: (b: object) => Promise<string>;
  ago: () => number;
  open: boolean;
  setOpen: (o: boolean) => void;
  /** the post that can be answered on the table in front of this player */ laid: string;
  setLaid: (id: string) => void;
}
const PostsContext = createContext<Ctx>(null as unknown as Ctx);
export const usePosts = () => useContext(PostsContext);
export const PIC: Record<string, string> = {
  vote: 'vote',
  ask: 'ask',
  message: 'mail',
  handout: 'features',
  offer: 'items',
  roll: 'd20',
  timer: 'clock',
  note: 'edit',
};

export function PostsProvider({ children }: { children: ComponentChildren }) {
  const { me, say } = useApp();
  const f = useFresh<PostsAnswer>(
    () => api('GET', 'posts'),
    (w) => w === 'posts' || w === 'party' || w === 'people',
    `${me.id} ${me.role}`,
  );
  const skew = useRef(0);
  const last = useRef<PostsAnswer>();
  if (f.v && f.v !== last.current) {
    last.current = f.v;
    skew.current = Date.now() - f.v.now;
  }
  const [open, setOpen] = useState(false);
  const [laid, setLaid] = useState('');
  /** Answers with what went wrong, or nothing. */
  const send = async (b: object) => {
    try {
      f.set(await api<PostsAnswer>('POST', 'posts', b));
      return '';
    } catch (e) {
      f.again();
      return errorText(e);
    }
  };
  // a DM hears of notes and replies by name, wherever they are
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!f.v?.all) return;
    const now = f.v.all.filter((p) => unread(p, me.id, 'dm'));
    const keys = new Set(now.map((p) => `${p.id} ${p.moved.dm}`));
    if (known.current && !open)
      for (const p of now)
        if (!known.current.has(`${p.id} ${p.moved.dm}`)) {
          const l = p.thread.at(-1);
          say(`${f.v.players?.find((x) => x.id === (l?.who ?? p.to[0]))?.name ?? 'A player'} wrote to you.`);
          buzz(40);
        }
    known.current = keys;
  }, [f.v]);
  return (
    <PostsContext.Provider
      value={{ v: f.v, error: f.error, send, ago: () => Date.now() - skew.current, open, setOpen, laid, setLaid }}
    >
      {children}
      {open && me.role === 'dm' && (
        <Dialog wide title="Table tools" onClose={() => setOpen(false)}>
          <ToolsPanel />
        </Dialog>
      )}
    </PostsContext.Provider>
  );
}
/** Waiting for this player: new, or still without their answer. */
const answered = (p: Seen) =>
  p.roll
    ? p.roll.chars.every((c) => c.total !== undefined)
    : p.offer
      ? p.offer.chars.every((c) => c.took !== undefined)
      : p.answer !== undefined;
const waits = (p: Seen, tools?: Tools) => p.open && asks(p.tool) && !answered(p) && tools?.[p.tool] !== false;

export function InboxButton() {
  const { me } = useApp();
  const { v, setOpen } = usePosts();
  if (me.role === 'dm') {
    const n = v?.all?.filter((p) => unread(p, me.id, 'dm')).length ?? 0;
    return (
      <button
        class="quiet inboxbtn"
        aria-label={`Table tools${n ? `, ${n} new from players` : ''}`}
        data-tip="Votes, questions, messages, handouts, items, rolls and timers"
        onClick={() => setOpen(true)}
      >
        <Icon n="mail" />
        {n > 0 && <b class="badge">{n}</b>}
      </button>
    );
  }
  const list = v?.posts?.filter((p) => p.tool !== 'timer') ?? [];
  if (!list.length && !v?.tools.note) return null;
  const n = list.filter((p) => p.unread || waits(p, v?.tools)).length;
  return (
    <a
      class="btn quiet inboxbtn"
      href="#/inbox"
      aria-label={`Inbox${n ? `, ${n} waiting` : ''}`}
      data-tip="Everything the DM sent you, and notes to the DM"
    >
      <Icon n="mail" />
      {n > 0 && <b class="badge">{n}</b>}
    </a>
  );
}

// ---------------------------------------------------------------- timers

const face = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};
/** Seconds left on the server's clock, ticking. */
export function useLeft(p: { ends?: number; left?: number }, now: () => number) {
  const [, tick] = useState(0);
  const ms = p.left ?? (p.ends !== undefined ? p.ends - now() : 0);
  const run = p.ends !== undefined && ms > -9000;
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [run, p.ends]);
  return ms;
}
export function Left({ p, now }: { p: { ends?: number; left?: number }; now: () => number }) {
  const ms = useLeft(p, now);
  return (
    <span class={`left_${ms <= 10_000 && p.left === undefined ? ' soon' : ''}`} role="timer">
      <Icon n="clock" />
      {face(ms)}
      {p.left !== undefined && ' paused'}
    </span>
  );
}
function Countdown({
  p,
  now,
  big,
}: {
  p: Pick<Seen, 'id' | 'text' | 'ends' | 'left'>;
  now: () => number;
  big?: boolean;
}) {
  const ms = useLeft(p, now);
  const over = p.left === undefined && ms <= 0;
  const rang = useRef(over);
  useEffect(() => {
    if (over && !rang.current) {
      rang.current = true;
      buzz([200, 100, 200]);
    }
    if (!over) rang.current = false;
  }, [over]);
  if (p.left === undefined && ms < -8000) return null;
  return (
    <div
      class={`countdown${big ? ' big' : ''}${ms <= 10_000 && p.left === undefined ? ' soon' : ''}`}
      role="timer"
      aria-label={over ? `Time’s up. ${p.text}` : p.text || 'Timer'}
    >
      <b>{over ? 'Time’s up' : face(ms)}</b>
      {p.text && <span>{p.text}</span>}
      {p.left !== undefined && <span>Paused</span>}
    </div>
  );
}

// ---------------------------------------------------------------- one post, as a player sees it

export function ResultBars({ options, r, mine }: { options: string[]; r: Results; mine?: number[] }) {
  const top = Math.max(1, ...r.counts);
  return (
    <ul class="bars" aria-label="Results">
      {options.map((o, i) => (
        <li key={i} class={r.counts[i] === top && r.counts[i] > 0 ? 'top' : ''}>
          <span class="grow">
            <b>{o}</b>
            {mine?.includes(i) && <small> (your vote)</small>}
            {r.names && r.names[i].length > 0 && <small class="block">{r.names[i].join(', ')}</small>}
          </span>
          <b>{r.counts[i]}</b>
          <i style={{ width: `${(r.counts[i] / Math.max(1, r.voted)) * 100}%` }} aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
}
export function Paragraphs({ text }: { text: string }) {
  return (
    <div class="letter">
      {text.split(/\n{2,}/).map((t, i) => (
        <p key={i}>{t}</p>
      ))}
    </div>
  );
}
export function Talk({ lines, them }: { lines: { by: string; text: string; at: number }[]; them: string }) {
  const { me } = useApp();
  const side = me.role === 'dm' ? 'dm' : 'player';
  return lines.length ? (
    <ul class="talk">
      {lines.map((l, i) => (
        <li key={i} class={l.by === side ? 'own' : ''}>
          <small>{l.by === side ? 'You' : them}</small>
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  ) : null;
}
export function Write({
  label,
  button,
  big,
  onSend,
}: {
  label: string;
  button: string;
  big?: boolean;
  onSend: (t: string) => Promise<string>;
}) {
  const [t, setT] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!t.trim() || busy) return;
    setBusy(true);
    const e = await onSend(t.trim());
    setBusy(false);
    setError(e);
    if (!e) setT('');
  };
  return (
    <form
      class="write"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <textarea
        rows={big ? 3 : 1}
        maxLength={4000}
        aria-label={label}
        placeholder={label}
        value={t}
        onInput={(e) => setT(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void go();
          }
        }}
      />
      <button class={big ? 'primary' : ''} disabled={!t.trim() || busy}>
        {button}
      </button>
      {error && <Note bad>{error}</Note>}
    </form>
  );
}

function RollFor({
  c,
  name,
  id,
  off,
}: {
  c: NonNullable<Seen['roll']>['chars'][number];
  name: string;
  id: string;
  off: boolean;
}) {
  const { send } = usePosts();
  const [mode, setMode] = useState(c.lean);
  const [own, setOwn] = useState(false);
  const [die, setDie] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (b: object) => {
    if (busy) return;
    setBusy(true);
    setError(await send({ do: 'answer', id, who: c.id, ...b }));
    setBusy(false);
  };
  if (c.total !== undefined)
    return (
      <div class="rolled_">
        <b>{c.total}</b>
        <span>
          {c.name}
          <small class="block">{c.detail}</small>
        </span>
        {c.pass !== undefined && <strong class={c.pass ? 'good_' : 'bad_'}>{c.pass ? 'Success' : 'Failure'}</strong>}
      </div>
    );
  if (off) return <p class="soft">{c.name} didn’t roll.</p>;
  return (
    <div class="stack tight">
      <b>
        {c.name}: {name} {c.bonus < 0 ? '−' : '+'}
        {Math.abs(c.bonus)}
      </b>
      {own ? (
        <form
          class="row"
          onSubmit={(e) => {
            e.preventDefault();
            void go({ die: Number(die) });
          }}
        >
          <input
            class="num"
            autoFocus
            inputMode="numeric"
            aria-label="What the d20 shows"
            placeholder="d20"
            value={die}
            onInput={(e) => setDie(e.currentTarget.value.replace(/\D/g, '').slice(0, 2))}
          />
          <button class="primary" disabled={busy || !(Number(die) >= 1 && Number(die) <= 20)}>
            Send
          </button>
          <button type="button" class="quiet" onClick={() => setOwn(false)}>
            Back
          </button>
          <small>Enter what the d20 shows. Your bonus is added for you.</small>
        </form>
      ) : (
        <>
          <Segmented
            label="How to roll"
            value={mode}
            onSet={setMode}
            options={[
              { id: 'normal', name: 'Normal' },
              { id: 'adv', name: 'Advantage' },
              { id: 'dis', name: 'Disadv.' },
            ]}
          />
          <div class="row">
            <button class="primary" disabled={busy} onClick={() => void go({ mode })}>
              <Icon n="d20" />
              Roll
            </button>
            <button onClick={() => setOwn(true)}>I rolled my own dice</button>
          </div>
        </>
      )}
      {error && <Note bad>{error}</Note>}
    </div>
  );
}
function PostBody({ p, from = 'posts/handout' }: { p: Seen; from?: string }) {
  const { v, send, ago } = usePosts();
  const [pick, setPick] = useState<number[]>(Array.isArray(p.answer) ? p.answer : []);
  const [text, setText] = useState(p.answer !== undefined && !Array.isArray(p.answer) ? String(p.answer) : '');
  const [change, setChange] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const off = v?.tools[p.tool] === false;
  const can = p.open && !off;
  const answer = async (value: unknown) => {
    setBusy(true);
    const e = await send({ do: 'answer', id: p.id, value });
    setBusy(false);
    setError(e);
    if (!e) setChange(false);
  };
  const form = can && (p.tool === 'vote' || p.tool === 'ask') && (p.answer === undefined || change);
  const names = p.options && Array.isArray(p.answer) ? p.answer.map((i) => p.options![i]).join(', ') : p.answer;
  return (
    <div class="stack tight postbody">
      {p.image && (
        <a
          class="handpic"
          href={asThem(`/api/${from}/${p.id}`)}
          target="_blank"
          rel="noreferrer"
          data-tip="Open the picture on its own"
        >
          <img src={asThem(`/api/${from}/${p.id}`)} alt={p.title || 'Picture from the DM'} />
        </a>
      )}
      {p.text && <Paragraphs text={p.text} />}
      {p.tool === 'vote' && p.open && (
        <small>
          {p.show === 'none'
            ? 'Only the DM sees the result.'
            : p.show === 'names'
              ? `Everyone sees who chose what${p.when === 'live' ? '' : ', once it closes'}.`
              : `Everyone sees the totals${p.when === 'live' ? '' : ' once it closes'}. The DM sees who chose what.`}
        </small>
      )}
      {p.open && p.ends !== undefined && p.tool === 'vote' && <Left p={p} now={ago} />}
      {form && p.options && (
        <>
          <div class="choices" role="group" aria-label={p.text}>
            {p.options.map((o, i) => (
              <button
                key={i}
                disabled={busy}
                aria-pressed={pick.includes(i)}
                onClick={() => {
                  if (p.multi) setPick(pick.includes(i) ? pick.filter((x) => x !== i) : [...pick, i]);
                  else {
                    setPick([i]);
                    void answer([i]);
                  }
                }}
              >
                {o}
              </button>
            ))}
          </div>
          {p.multi && (
            <div class="row">
              <button class="primary" disabled={!pick.length || busy} onClick={() => void answer(pick)}>
                Send
              </button>
              <small>Choose as many as you like.</small>
            </div>
          )}
        </>
      )}
      {form && !p.options && (
        <form
          class="write"
          onSubmit={(e) => {
            e.preventDefault();
            void answer(text);
          }}
        >
          {p.kind === 'number' ? (
            <input
              inputMode="text"
              class="num"
              aria-label="Your answer"
              value={text}
              onInput={(e) => setText(e.currentTarget.value.replace(/[^\d.-]/g, '').slice(0, 10))}
            />
          ) : (
            <textarea
              rows={2}
              maxLength={4000}
              aria-label="Your answer"
              placeholder="Your answer"
              value={text}
              onInput={(e) => setText(e.currentTarget.value)}
            />
          )}
          <button class="primary" disabled={!text.trim() || busy}>
            Send
          </button>
        </form>
      )}
      {!form && p.answer !== undefined && (p.tool === 'ask' || !p.results) && (
        <p class="row between">
          <span>
            You answered: <b>{names}</b>
          </span>
        </p>
      )}
      {!form && can && p.answer !== undefined && (
        <div>
          <button class="quiet" onClick={() => setChange(true)}>
            Change my answer
          </button>
        </div>
      )}
      {!form && p.results && p.options && (
        <ResultBars options={p.options} r={p.results} mine={Array.isArray(p.answer) ? p.answer : undefined} />
      )}
      {p.roll?.chars.map((c) => (
        <RollFor key={c.id} c={c} name={p.roll!.name} id={p.id} off={!can} />
      ))}
      {p.offer && <OfferBody p={p} can={can} />}
      {asks(p.tool) && !p.open && p.tool !== 'roll' && !p.offer && p.answer === undefined && (
        <p class="soft">Closed. You didn’t answer.</p>
      )}
      {asks(p.tool) && p.open && off && <p class="soft">The DM has paused this.</p>}
      <Talk lines={p.thread} them="DM" />
      {p.reply && !off && (
        <Write
          label={p.tool === 'note' ? 'Add to this note' : 'Reply to the DM'}
          button="Send"
          onSend={(t) => send({ do: 'reply', id: p.id, text: t })}
        />
      )}
      {error && <Note bad>{error}</Note>}
    </div>
  );
}
const titleOf = (p: { tool: string; title?: string; roll?: { name?: string } }) =>
  p.title ||
  (
    {
      vote: 'Vote',
      ask: 'Question from the DM',
      message: 'Message from the DM',
      handout: 'Handout',
      offer: 'Something for you',
      roll: p.roll?.name ?? 'Roll',
      timer: 'Timer',
      note: 'Your note to the DM',
    } as Record<string, string>
  )[p.tool];

// ---------------------------------------------------------------- the card that slides in, on any page

/** other: something else that waits, shown when no post does */
export function PostBar({ page, other }: { page?: string; other?: ComponentChildren }) {
  const { me } = useApp();
  const { v, send, ago, open, laid } = usePosts();
  const [at, setAt] = useState('');
  const [away, setAway] = useState<string[]>([]);
  const timers = (me.role === 'dm' ? (v?.tools.timer ? (v.all ?? []) : []) : (v?.posts ?? [])).filter(
    (p) => p.tool === 'timer' && !('draft' in p && p.draft) && !('closed' in p && p.closed && !p.ends),
  );
  // the card on screen stays until it is put away, even once it is answered or read elsewhere
  const list =
    me.role === 'dm' || page === 'inbox'
      ? []
      : (v?.posts ?? []).filter(
          (p) =>
            p.tool !== 'timer' &&
            p.id !== laid &&
            ((p.unread &&
              !(p.tool === 'note' && !p.thread.length) &&
              !away.includes(`${p.id} ${p.thread.length} ${p.open}`)) ||
              p.id === at),
        );
  // once it was read, it may slide in again when there is more to say
  useEffect(() => {
    setAway((l) => l.filter((k) => v?.posts?.some((p) => p.unread && k.startsWith(`${p.id} `))));
  }, [v?.posts]);
  // what waits for an answer goes first; a result nobody can change any more steps aside for it
  const now = list.find((x) => x.id === at);
  const next = list.find((x) => waits(x, v?.tools));
  const p = (now && asks(now.tool) && !now.open && next) || now || next || list[0];
  useEffect(() => {
    if (p && p.id !== at) {
      setAt(p.id);
      buzz([40, 50, 40]);
    }
  }, [p?.id]);
  const put = () => {
    if (!p) return;
    setAway([...away, `${p.id} ${p.thread.length} ${p.open}`]);
    setAt('');
    void send({ do: 'read', ids: [p.id] });
  };
  if ((!p && !timers.length && !other) || (me.role === 'dm' && open)) return null;
  const todo = p && waits(p, v?.tools);
  return (
    <>
      {timers.length > 0 && (
        <div class="timerbar">
          {timers.map((t) => (
            <Countdown key={t.id} p={t} now={ago} />
          ))}
        </div>
      )}
      <div class="postbar">
        <div class="postbar_">
          {p && (
            <section class="postcard" key={p.id} role="region" aria-label={titleOf(p)}>
              <header class="row between">
                <h2>
                  <Icon n={PIC[p.tool]} />
                  {titleOf(p)}
                </h2>
                {list.length > 1 && <small>{list.length - 1} more after this</small>}
              </header>
              <span class="sr" role="status">
                New from the DM: {titleOf(p)}. {p.text}
              </span>
              <div class="postcardin">
                <PostBody p={p} />
              </div>
              <div class="row between">
                <small>{todo ? 'It waits for you in the inbox.' : p.alone ? 'Sent only to you.' : ''}</small>
                <button class={todo ? '' : 'primary'} onClick={put}>
                  {todo ? 'Later' : 'Done'}
                </button>
              </div>
            </section>
          )}
          {!p && other}
        </div>
      </div>
    </>
  );
}

export function InboxPage() {
  const { v, error, send, ago } = usePosts();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [writing, setWriting] = useState(false);
  const { say } = useApp();
  useTitle('Inbox');
  const list = [...(v?.posts ?? [])].filter((p) => p.tool !== 'timer').reverse();
  // opened by itself: whatever was new when the page opened, and what waits for an answer
  const fresh = list.filter((p) => p.unread).map((p) => p.id);
  useEffect(() => {
    if (!fresh.length) return;
    setOpen((o) => ({ ...o, ...Object.fromEntries(fresh.map((x) => [x, true])) }));
    const t = setTimeout(() => void send({ do: 'read', ids: fresh }), 600);
    return () => clearTimeout(t);
  }, [fresh.join()]);
  // and stays open once it is answered, to show what came of it
  const waiting = list.filter((p) => waits(p, v?.tools)).map((p) => p.id);
  useEffect(() => {
    if (waiting.length) setOpen((o) => ({ ...Object.fromEntries(waiting.map((x) => [x, true])), ...o }));
  }, [waiting.join()]);
  if (!v) return error ? <Note bad>{errorText(error)}</Note> : <p>Loading…</p>;
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>Inbox</h1>
        {v.tools.note && (
          <button class="primary" aria-expanded={writing} onClick={() => setWriting(!writing)}>
            <Icon n="edit" />
            Write to the DM
          </button>
        )}
      </div>
      {writing && v.tools.note && (
        <section class="panel stack tight">
          <p>Only the DM sees this. Other players aren’t told that you wrote.</p>
          <Write
            big
            label="Your note to the DM"
            button="Send to the DM"
            onSend={async (text) => {
              const e = await send({ do: 'note', text });
              if (!e) {
                setWriting(false);
                say('Sent to the DM.');
              }
              return e;
            }}
          />
        </section>
      )}
      {!list.length && (
        <div class="panel">
          <p>
            Nothing here yet. Votes, messages and handouts from the DM appear by themselves, on whatever page you’re on.
          </p>
        </div>
      )}
      {list.map((p) => {
        const w = waits(p, v.tools);
        const on = open[p.id] ?? w;
        return (
          <section class={`panel inboxitem${w ? ' waits' : ''}`} key={p.id}>
            <button class="inboxhead" aria-expanded={on} onClick={() => setOpen({ ...open, [p.id]: !on })}>
              <Icon n={PIC[p.tool]} />
              <span class="grow">
                <b>{titleOf(p)}</b>
                <small class="block">{p.text.slice(0, 90) || ' '}</small>
              </span>
              {w && <span class="st here">Answer</span>}
              {!w && p.open && p.ends !== undefined && <Left p={p} now={ago} />}
              <small>{when(p.at)}</small>
            </button>
            {on && <PostBody p={p} />}
          </section>
        );
      })}
    </div>
  );
}
export const when = (t: number) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

// ---------------------------------------------------------------- the screen for the whole table

/** Table tools on the table. In the app, players answer right there instead of on a card. */
export function ScreenPosts({ from, app }: { from: string; app?: boolean }) {
  const f = useFresh<{ posts: Seen[]; now: number }>(
    () => api('GET', `${from}/posts`),
    (w) => w === 'posts',
    from,
  );
  const ctx = usePosts() as Ctx | null;
  const skew = useRef(0);
  const last = useRef<unknown>();
  if (f.v && f.v !== last.current) {
    last.current = f.v;
    skew.current = Date.now() - f.v.now;
  }
  const now = () => Date.now() - skew.current;
  const list = f.v?.posts ?? [];
  // one thing at a time: the newest. A closed vote stays until something else is sent or it is taken off
  const p = list.filter((x) => x.tool !== 'timer').at(-1);
  // in the app, timers run at the top of every page
  const timers = app ? [] : list.filter((x) => x.tool === 'timer');
  useEffect(() => {
    if (p?.tool !== 'message') return;
    const t = setTimeout(f.again, Math.max(0, p.at + MESSAGE_FOR - now()) + 200);
    return () => clearTimeout(t);
  }, [p?.id]);
  const own = app ? ctx?.v?.posts?.find((x) => x.id === p?.id) : undefined;
  useEffect(() => {
    if (!app || !ctx) return;
    ctx.setLaid(own?.id ?? '');
    return () => ctx.setLaid('');
  }, [own?.id]);
  useEffect(() => {
    if (own?.unread) void ctx!.send({ do: 'read', ids: [own.id] });
  }, [own?.id, own?.unread]);
  if (!p && !timers.length) return null;
  const inside =
    p &&
    (own ? (
      <>
        <h2>
          <Icon n={PIC[p.tool]} />
          {titleOf(own)}
        </h2>
        <PostBody key={p.id} p={own} />
      </>
    ) : (
      <>
        {(p.title || p.tool !== 'handout') && <h2>{p.shown ? 'On offer' : titleOf(p)}</h2>}
        {p.image && <img src={asThem(`/api/${from}/handout/${p.id}`)} alt={p.title ?? 'Picture from the DM'} />}
        {p.text && <Paragraphs text={p.text} />}
        {p.open && p.tool === 'vote' && p.ends !== undefined && <Left p={p} now={now} />}
        {p.results ? (
          <ResultBars options={p.options!} r={p.results} />
        ) : (
          p.options && (
            <ul class="plainopts">
              {p.options.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          )
        )}
        {p.shown && <OfferShown s={p.shown} />}
        {p.open && p.got && p.got[1] > 0 && (
          <p class="soft">
            {p.got[0]} of {p.got[1]}{' '}
            {p.tool === 'roll'
              ? 'have rolled'
              : p.tool === 'vote'
                ? 'have voted'
                : p.tool === 'offer'
                  ? 'have chosen'
                  : 'have answered'}
          </p>
        )}
      </>
    ));
  return (
    <aside class={app ? 'ontable' : 'screenposts'}>
      {timers.map((t) => (
        <Countdown key={t.id} p={t} now={now} big />
      ))}
      {p && (
        <section class="panel stack tight" key={p.id}>
          {inside}
        </section>
      )}
    </aside>
  );
}
