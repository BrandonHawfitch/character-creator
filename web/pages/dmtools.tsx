/** The DM's side of the table tools: writing something, sending it, and following the answers. Also the switches in the Workshop. */
import { asThem } from '../as.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { asks, isOpen, results, rollName, TOOL, TOOLS, unread, type Post, type Tool } from '../../shared/posts.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Edition } from '../../shared/types.ts';

import { OfferSent, PickItems } from '../offer.tsx';
import { Left, Paragraphs, PIC, ResultBars, Talk, usePosts, when, Write } from '../posts.tsx';
import { Confirm, errorText, Field, Icon, Note, Segmented, useApp } from '../ui.tsx';

type SendTool = Exclude<Tool, 'note'>;
interface Form {
  tool: SendTool;
  text: string;
  title: string;
  /** null is everyone */ to: string[] | null;
  options: string[];
  multi: boolean;
  show: 'none' | 'totals' | 'names';
  when: 'live' | 'closed';
  kind: 'text' | 'number' | 'choice';
  what: string;
  dc: string;
  tell: boolean;
  chars: string[] | null;
  /** for an offer */ edition?: Edition;
  items: string[];
  once: boolean;
  reply: boolean;
  /** on the table; left alone, whatever goes to everyone does */ screen?: boolean;
  min: string;
  sec: string;
  image?: string;
  from?: string;
}
const blank = (tool: SendTool): Form => ({
  tool,
  text: '',
  title: '',
  to: null,
  options: ['Yes', 'No'],
  multi: false,
  show: 'totals',
  when: 'closed',
  kind: 'text',
  what: 'perception',
  dc: '',
  tell: false,
  chars: null,
  items: [],
  once: true,
  reply: true,
  min: tool === 'timer' ? '1' : '',
  sec: '',
});
const NAME: Record<SendTool, string> = {
  vote: 'Vote',
  ask: 'Question',
  message: 'Message',
  handout: 'Handout',
  offer: 'Offer items',
  roll: 'Roll',
  timer: 'Timer',
};
/** What was being written survives closing the panel. */
let kept: Form | null = null;

export function ToolsPanel() {
  const { me, say } = useApp();
  const { v, error, send, setOpen } = usePosts();
  const [f, setF_] = useState<Form | null>(kept);
  const setF = (x: Form | null) => {
    kept = x;
    setF_(x);
  };
  const [clear, setClear] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  // what is on screen counts as read
  const fresh = v?.all?.filter((p) => unread(p, me.id, 'dm')).map((p) => p.id) ?? [];
  const [lit, setLit] = useState<string[]>([]);
  useEffect(() => {
    if (!fresh.length) return;
    setLit((l) => [...new Set([...l, ...fresh])]);
    const t = setTimeout(() => void send({ do: 'read', ids: fresh }), 800);
    return () => clearTimeout(t);
  }, [fresh.join()]);
  if (!v?.all) return error ? <Note bad>{errorText(error)}</Note> : <p>Loading…</p>;
  const now = v.now;
  const on = TOOLS.filter((t): t is SendTool => t !== 'note' && v.tools[t]);
  const use = (p: Post, from?: string) => {
    const s = p.seconds ?? 0;
    setF({
      ...blank(p.tool as SendTool),
      text: p.text,
      title: p.title ?? '',
      to: p.to.length && from ? p.to : null,
      options: p.options ?? ['', ''],
      multi: !!p.multi,
      show: p.show ?? 'totals',
      when: p.when ?? 'closed',
      kind: p.kind ?? 'text',
      what: p.roll?.what ?? 'perception',
      dc: p.roll?.dc ? String(p.roll.dc) : '',
      tell: !!p.roll?.tell,
      chars: from && (p.roll ?? p.offer)?.chars.length ? (p.roll ?? p.offer)!.chars : null,
      edition: p.offer?.edition,
      items: p.offer?.items ?? [],
      once: p.offer ? !!p.offer.once : true,
      reply: p.reply ?? true,
      screen: p.draft ? !!p.screen : undefined,
      min: s ? String(Math.floor(s / 60)) : '',
      sec: s % 60 ? String(s % 60) : '',
      image: p.image,
      from,
    });
    top.current?.scrollIntoView({ block: 'nearest' });
  };
  const live = [...v.all].reverse().filter((p) => !p.draft && isOpen(p, now) && (asks(p.tool) || p.tool === 'timer'));
  const talks = [...v.all]
    .filter((p) => p.tool === 'note' || p.tool === 'message')
    .sort((a, b) => (b.moved.dm ?? b.at) - (a.moved.dm ?? a.at))
    .filter((p) => !p.draft);
  const drafts = [...v.all].reverse().filter((p) => p.draft);
  const past = [...v.all]
    .reverse()
    .filter((p) => !p.draft && !live.includes(p) && !talks.includes(p) && p.tool !== 'timer');
  const row = (p: Post) => <Sent key={p.id} p={p} lit={lit.includes(p.id)} use={use} />;
  return (
    <div class="stack" ref={top}>
      <nav class="toolpick" aria-label="What to send">
        {on.map((t) => (
          <button
            key={t}
            aria-pressed={f?.tool === t}
            data-tip={TOOL[t].about}
            onClick={() =>
              setF(f?.tool === t ? null : { ...blank(t), ...(f ? { text: f.text, title: f.title, to: f.to } : {}) })
            }
          >
            <Icon n={PIC[t]} />
            {NAME[t]}
          </button>
        ))}
      </nav>
      {on.length < TOOLS.length - 1 && (
        <p class="soft">
          {on.length ? 'Some tools are switched off.' : 'All of these tools are switched off.'} Choose them in the{' '}
          <a href="#/workshop/tools" onClick={() => setOpen(false)}>
            Workshop
          </a>
          .
        </p>
      )}
      {!v.players!.length && (
        <Note>
          No players yet. They make their own profile when they first open the app, for example with the QR code under
          Invite.
        </Note>
      )}
      {f && on.includes(f.tool) && (
        <Compose
          key={f.tool + (f.from ?? '')}
          f={f}
          set={setF}
          done={(x) => {
            setF(null);
            say(x);
          }}
        />
      )}
      {live.length > 0 && (
        <section class="stack tight">
          <h3>Open now</h3>
          {live.map(row)}
        </section>
      )}
      {talks.length > 0 && (
        <section class="stack tight">
          <h3>Messages and notes</h3>
          {talks.slice(0, 6).map(row)}
          {talks.length > 6 && (
            <details>
              <summary>{talks.length - 6} earlier</summary>
              <div class="stack tight">{talks.slice(6).map(row)}</div>
            </details>
          )}
        </section>
      )}
      {drafts.length > 0 && (
        <section class="stack tight">
          <h3>Kept for later</h3>
          {drafts.map(row)}
        </section>
      )}
      {past.length > 0 && (
        <details open={past.length < 4}>
          <summary>Closed and sent ({past.length})</summary>
          <div class="stack tight">{past.map(row)}</div>
        </details>
      )}
      {(past.length > 0 || talks.length > 0) && (
        <div>
          <button class="quiet" onClick={() => setClear(true)}>
            Clear what’s finished
          </button>
        </div>
      )}
      {!v.all.length && !f && on.length > 0 && (
        <p class="soft">
          Choose what to send. It slides in on each player’s screen, whatever page they’re on. What goes to everyone is
          on the table too.
        </p>
      )}
      {clear && (
        <Confirm
          title="Clear what’s finished?"
          yes="Delete for everyone"
          onClose={() => setClear(false)}
          onYes={() => void send({ do: 'clear' }).then((e) => say(e || 'Cleared.', !!e))}
        >
          <p>
            Deletes closed votes, questions, offers and rolls, and all messages, notes and handouts, from the players’
            inboxes too. This can’t be undone. Open ones and those kept for later stay.
          </p>
        </Confirm>
      )}
    </div>
  );
}

function Who({
  label,
  all,
  picked,
  set,
}: {
  label: string;
  all: { id: string; name: string; hint?: string; dot?: boolean }[];
  picked: string[] | null;
  set: (x: string[] | null) => void;
}) {
  return (
    <div>
      <b>{label}</b>
      <div class="chips towho" role="group" aria-label={label}>
        <button type="button" class="chip" aria-pressed={!picked} onClick={() => set(null)}>
          Everyone
        </button>
        {all.map((p) => (
          <button
            type="button"
            class="chip"
            key={p.id}
            aria-pressed={!!picked?.includes(p.id)}
            data-tip={p.hint}
            onClick={() => {
              const l = picked?.includes(p.id) ? picked.filter((x) => x !== p.id) : [...(picked ?? []), p.id];
              set(l.length ? l : null);
            }}
          >
            {p.dot !== undefined && <i class={`dot${p.dot ? ' on' : ''}`} />}
            {p.name}
            {p.dot && <span class="sr"> (connected)</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
function Compose({ f, set, done }: { f: Form; set: (f: Form | null) => void; done: (say: string) => void }) {
  const { v, send } = usePosts();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<Form>) => set({ ...f, ...p });
  const t = f.tool;
  const list = t === 'vote' || (t === 'ask' && f.kind === 'choice');
  const seconds = (Number(f.min) || 0) * 60 + (Number(f.sec) || 0);
  // items belong to one set of rules, and so do the characters who can use them
  const sets = [...new Set(v!.chars!.map((c) => c.edition))].sort();
  const edition =
    f.edition ??
    v!.chars!.find((c) => c.id === f.chars?.[0])?.edition ??
    (sets.length === 1 ? sets[0] : (v!.chars![0]?.edition ?? '2014'));
  const cast = t === 'offer' ? v!.chars!.filter((c) => c.edition === edition) : v!.chars!;
  const byChar = t === 'roll' || t === 'offer';
  const onTable = f.screen ?? !(byChar ? f.chars : f.to);
  const post = async (how: 'send' | 'keep') => {
    setBusy(true);
    setError('');
    const everyone = v!.players!.map((p) => p.id);
    const b = {
      tool: t,
      text: f.text,
      ...(t === 'handout' && f.title.trim() ? { title: f.title } : {}),
      to: byChar ? [] : (f.to ?? everyone),
      ...(list ? { options: f.options.map((o) => o.trim()).filter(Boolean), multi: f.multi } : {}),
      ...(t === 'vote' ? { show: f.show, when: f.when } : {}),
      ...(t === 'ask' ? { kind: f.kind } : {}),
      ...(t === 'roll'
        ? {
            roll: {
              what: f.what,
              tell: f.tell,
              chars: f.chars ?? v!.chars!.map((c) => c.id),
              ...(f.dc ? { dc: Number(f.dc) } : {}),
            },
          }
        : {}),
      ...(t === 'offer'
        ? { offer: { edition, items: f.items, chars: f.chars ?? cast.map((c) => c.id), once: f.once } }
        : {}),
      ...(t === 'message' ? { reply: f.reply } : {}),
      screen: onTable,
      ...((t === 'timer' || t === 'vote') && seconds ? { seconds } : {}),
      ...(t === 'handout' && f.image ? { image: f.image } : {}),
    };
    const e = await send({ do: how, post: b, ...(f.from ? { from: f.from } : {}) });
    setBusy(false);
    if (e) setError(e);
    else
      done(
        how === 'keep' ? 'Kept for later. Players don’t see it.' : t === 'timer' ? 'The timer is running.' : 'Sent.',
      );
  };
  const picture = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      put({ image: (await upload(file)).id });
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const digits = (n: number) => (e: { currentTarget: HTMLInputElement }) =>
    e.currentTarget.value.replace(/\D/g, '').slice(0, n);
  const check = (k: 'multi' | 'tell' | 'reply' | 'once', label: string, hint?: string) => (
    <label class="check">
      <input type="checkbox" checked={f[k]} onChange={() => put({ [k]: !f[k] })} />
      <span>
        {label}
        {hint && <small class="block">{hint}</small>}
      </span>
    </label>
  );
  return (
    <form
      class="panel stack tight compose"
      onSubmit={(e) => {
        e.preventDefault();
        void post('send');
      }}
    >
      {t === 'offer' && sets.length > 1 && (
        <Segmented
          label="Rules"
          value={edition}
          onSet={(e) => put({ edition: e, ...(e !== edition ? { chars: null, items: [] } : {}) })}
          options={sets.map((e) => ({ id: e, name: `${e} rules` }))}
        />
      )}
      {byChar ? (
        <Who
          label={t === 'roll' ? 'Who rolls' : 'Who chooses'}
          all={cast.map((c) => ({ id: c.id, name: c.name }))}
          picked={f.chars}
          set={(chars) => put({ chars })}
        />
      ) : (
        <Who
          label="To"
          all={v!.players!.map((p) => ({
            id: p.id,
            name: p.name,
            dot: p.online,
            hint: `${p.chars.length ? `Plays ${p.chars.join(' and ')}` : 'No finished character'}. ${p.online ? 'Has the app open.' : 'Doesn’t have the app open right now; it will be waiting for them.'}`,
          }))}
          picked={f.to}
          set={(to) => put({ to })}
        />
      )}
      {t === 'ask' && (
        <div>
          <b>They answer with</b>
          <Segmented
            label="They answer with"
            value={f.kind}
            onSet={(kind) => put({ kind })}
            options={[
              { id: 'text', name: 'Words' },
              { id: 'number', name: 'A number' },
              { id: 'choice', name: 'A pick from a list' },
            ]}
          />
        </div>
      )}
      {t === 'roll' && (
        <div class="row wrapfields">
          <Field label="Roll">
            <select value={f.what} onChange={(e) => put({ what: e.currentTarget.value })}>
              <optgroup label="Skills">
                {Object.entries(SKILLS).map(([k, s]) => (
                  <option key={k} value={k}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Saving throws">
                {ABILITIES.map((a) => (
                  <option key={a} value={`save.${a}`}>
                    {ABILITY_NAMES[a]} save
                  </option>
                ))}
              </optgroup>
              <optgroup label="Ability checks">
                {ABILITIES.map((a) => (
                  <option key={a} value={`check.${a}`}>
                    {ABILITY_NAMES[a]} check
                  </option>
                ))}
              </optgroup>
            </select>
          </Field>
          <Field label="DC (optional)" tip="Marks who succeeds, for you.">
            <input class="num" inputMode="numeric" value={f.dc} onInput={(e) => put({ dc: digits(2)(e) })} />
          </Field>
        </div>
      )}
      {t === 'handout' && (
        <>
          <Field label="Title (optional)">
            <input
              maxLength={200}
              placeholder="A sealed letter"
              value={f.title}
              onInput={(e) => put({ title: e.currentTarget.value })}
            />
          </Field>
          <div class="row picpick">
            <label class="btn">
              <Icon n="plus" />
              {f.image ? 'Change picture' : 'Add a picture'}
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
            {f.image && (
              <>
                <span class="good_">
                  <Icon n="check" />
                  Picture added
                </span>
                <button type="button" class="quiet" onClick={() => put({ image: undefined })}>
                  Remove
                </button>
              </>
            )}
          </div>
        </>
      )}
      <Field
        label={
          t === 'vote' || t === 'ask'
            ? 'Question'
            : t === 'message'
              ? 'Message'
              : t === 'handout' || t === 'offer'
                ? 'Text (optional)'
                : t === 'roll'
                  ? 'What for (optional)'
                  : 'What it’s for (optional)'
        }
      >
        {t === 'timer' || t === 'roll' ? (
          <input
            maxLength={200}
            placeholder={t === 'timer' ? 'The bridge collapses' : 'The floor gives way'}
            value={f.text}
            onInput={(e) => put({ text: e.currentTarget.value })}
          />
        ) : (
          <textarea
            rows={t === 'handout' ? 6 : 2}
            maxLength={8000}
            placeholder={t === 'vote' ? 'Do we trust the stranger?' : t === 'offer' ? 'The chest creaks open.' : ''}
            value={f.text}
            onInput={(e) => put({ text: e.currentTarget.value })}
          />
        )}
      </Field>
      {t === 'offer' && (
        <>
          <PickItems key={edition} edition={edition} picked={f.items} set={(items) => put({ items })} />
          {check('once', 'There is only one of each', 'What one character takes is gone for the others.')}
        </>
      )}
      {list && (
        <fieldset class="stack tight">
          <legend>
            <b>Choices</b>
          </legend>
          {f.options.map((o, i) => (
            <div class="row nowrap" key={i}>
              <input
                class="grow"
                maxLength={200}
                aria-label={`Choice ${i + 1}`}
                value={o}
                onInput={(e) => put({ options: f.options.map((x, j) => (j === i ? e.currentTarget.value : x)) })}
              />
              {f.options.length > 2 && (
                <button
                  type="button"
                  class="iconbtn"
                  aria-label={`Remove choice ${i + 1}`}
                  onClick={() => put({ options: f.options.filter((_, j) => j !== i) })}
                >
                  <Icon n="close" />
                </button>
              )}
            </div>
          ))}
          {f.options.length < 12 && (
            <div>
              <button type="button" onClick={() => put({ options: [...f.options, ''] })}>
                <Icon n="plus" />
                Add a choice
              </button>
            </div>
          )}
          {check('multi', 'They may choose more than one')}
        </fieldset>
      )}
      {t === 'vote' && (
        <>
          <div>
            <b>What players see of the result</b>
            <Segmented
              label="What players see of the result"
              value={f.show}
              onSet={(show) => put({ show })}
              options={[
                { id: 'none', name: 'Nothing', tip: 'Only you see the result' },
                { id: 'totals', name: 'Totals', tip: 'How many votes each choice got' },
                {
                  id: 'names',
                  name: 'Totals and names',
                  tip: 'Everyone sees who chose what, and is told so before voting',
                },
              ]}
            />
          </div>
          {f.show !== 'none' && (
            <div>
              <b>When they see it</b>
              <Segmented
                label="When they see it"
                value={f.when}
                onSet={(w) => put({ when: w })}
                options={[
                  { id: 'closed', name: 'When it closes' },
                  { id: 'live', name: 'As votes come in' },
                ]}
              />
            </div>
          )}
        </>
      )}
      {(t === 'timer' || t === 'vote') && (
        <div>
          <b>{t === 'timer' ? 'How long' : 'Closes by itself after (optional)'}</b>
          <div class="row">
            <input
              class="num"
              inputMode="numeric"
              aria-label="Minutes"
              placeholder="0"
              value={f.min}
              onInput={(e) => put({ min: digits(3)(e) })}
            />
            min
            <input
              class="num"
              inputMode="numeric"
              aria-label="Seconds"
              placeholder="0"
              value={f.sec}
              onInput={(e) => put({ sec: digits(2)(e) })}
            />
            sec
            {t === 'timer' &&
              [30, 60, 300].map((s) => (
                <button
                  type="button"
                  key={s}
                  class="small"
                  onClick={() => put({ min: String(Math.floor(s / 60)), sec: s % 60 ? String(s % 60) : '' })}
                >
                  {s < 60 ? `${s} sec` : `${s / 60} min`}
                </button>
              ))}
          </div>
        </div>
      )}
      {t === 'message' && check('reply', 'They may reply', 'Each reply comes only to you. Other players don’t see it.')}
      {t === 'roll' && f.dc && check('tell', 'Tell each player whether they succeed')}
      <label class="check">
        <input type="checkbox" checked={onTable} onChange={() => put({ screen: !onTable })} />
        <span>
          Also on the table
          <small class="block">
            {onTable ? 'Everyone can see it there.' : 'Only those you chose see it.'}
            {onTable && (t === 'ask' || t === 'roll')
              ? ' Answers and results stay with you; the table shows only how many are in.'
              : ''}
            {onTable && t === 'offer' ? ' It shows who took what.' : ''}
          </small>
        </span>
      </label>
      {error && <Note bad>{error}</Note>}
      <div class="row between">
        <button type="button" class="quiet" onClick={() => set(null)}>
          Cancel
        </button>
        <div class="row">
          {t !== 'timer' && (
            <button
              type="button"
              disabled={busy}
              data-tip="Prepare it now and send it when the moment comes"
              onClick={() => void post('keep')}
            >
              Keep for later
            </button>
          )}
          <button class="primary" disabled={busy}>
            {t === 'timer' ? 'Start' : 'Send'}
          </button>
        </div>
      </div>
    </form>
  );
}
export async function upload(file: File, to = 'posts'): Promise<{ id: string }> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error('That file isn’t a picture this browser can read.');
  });
  const k = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const b = await new Promise<Blob>((ok, no) =>
    c.toBlob((x) => (x ? ok(x) : no(new Error('This browser couldn’t save the picture.'))), 'image/webp', 0.85),
  );
  const r = await fetch(asThem(`/api/${to}/picture`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: b,
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? 'The picture couldn’t be sent to the server.');
  return j;
}

/** Something that was sent, and what came back. */
function Sent({ p, lit, use }: { p: Post; lit: boolean; use: (p: Post, from?: string) => void }) {
  const { say } = useApp();
  const { v, send, ago } = usePosts();
  const [gone, setGone] = useState(false);
  const [more, setMore] = useState(false);
  const name = (id: string) => v!.players!.find((x) => x.id === id)?.name ?? 'Someone';
  const char = (id: string) => v!.chars!.find((x) => x.id === id)?.name ?? 'A character';
  const act = async (b: object) => {
    const e = await send({ id: p.id, ...b });
    if (e) say(e, true);
  };
  const open = isOpen(p, v!.now);
  const all = p.to.length > 1 && p.to.length === v!.players!.length;
  const to =
    p.tool === 'note' ? `From ${name(p.to[0])}` : all ? 'Everyone' : p.to.map(name).join(', ') || 'Only on the table';
  const waiting = p.roll || p.offer ? [] : p.to.filter((x) => p.answers[x] === undefined);
  const rest = v!.players!.filter((x) => !p.to.includes(x.id));
  const read = p.to.filter((x) => (p.seen[x] ?? 0) >= (p.moved[x] ?? 0));
  const people =
    p.tool === 'note' || p.tool === 'message'
      ? p.to.filter((x) => p.tool === 'note' || p.to.length === 1 || p.thread.some((l) => l.who === x))
      : [];
  return (
    <article class={`panel stack tight sent${lit ? ' lit' : ''}`}>
      <div class="row between top_">
        <span class="row nowrap">
          <Icon n={PIC[p.tool]} />
          <b>
            {p.title ||
              (p.roll
                ? `${rollName(p.roll.what)}${p.roll.dc ? `, DC ${p.roll.dc}` : ''}`
                : p.tool === 'note'
                  ? to
                  : NAME[p.tool as SendTool])}
          </b>
        </span>
        <small>
          {!p.draft && p.tool !== 'note' && !p.roll && !p.offer && `${to} · `}
          {when(p.at)}
        </small>
      </div>
      {p.text &&
        (p.text.length > 400 ? (
          <details>
            <summary>{p.text.slice(0, 80)}…</summary>
            <Paragraphs text={p.text} />
          </details>
        ) : (
          <Paragraphs text={p.text} />
        ))}
      {p.image && <img class="thumb" src={asThem(`/api/posts/handout/${p.id}`)} alt="" />}
      {!p.draft && p.tool === 'vote' && <ResultBars options={p.options!} r={results(p, name, true)} />}
      {!p.draft && p.tool === 'ask' && Object.keys(p.answers).length > 0 && (
        <dl class="answers">
          {p.to
            .filter((x) => p.answers[x])
            .map((x) => {
              const a = p.answers[x].v;
              return (
                <div key={x}>
                  <dt>{name(x)}</dt>
                  <dd>{Array.isArray(a) ? a.map((i) => p.options![i]).join(', ') : a}</dd>
                </div>
              );
            })}
        </dl>
      )}
      {p.offer && <OfferSent p={p} open={open} />}
      {!p.draft && p.roll && (
        <ul class="rolls">
          {p.roll.chars
            .map((c) => ({ c, a: p.answers[c] }))
            .sort((a, b) => (b.a?.total ?? -99) - (a.a?.total ?? -99))
            .map(({ c, a }) => (
              <li key={c}>
                <b class="tot">{a?.total ?? '…'}</b>
                <span class="grow">
                  {char(c)}
                  <small class="block">{a?.detail ?? 'Hasn’t rolled'}</small>
                </span>
                {a && p.roll!.dc !== undefined && (
                  <strong class={a.total! >= p.roll!.dc ? 'good_' : 'bad_'}>
                    {a.total! >= p.roll!.dc ? 'Success' : 'Failure'}
                  </strong>
                )}
                {open &&
                  (a ? (
                    <button
                      class="small quiet"
                      data-tip="Takes this result back and asks again"
                      onClick={() => void act({ do: 'again', who: c })}
                    >
                      Again
                    </button>
                  ) : (
                    <button class="small" onClick={() => void act({ do: 'roll', who: c })}>
                      Roll for them
                    </button>
                  ))}
              </li>
            ))}
        </ul>
      )}
      {open && (p.tool === 'vote' || p.tool === 'ask') && p.to.length > 0 && (
        <small>{waiting.length ? `Waiting for ${waiting.map(name).join(', ')}` : 'Everyone has answered.'}</small>
      )}
      {!p.draft && (p.tool === 'message' || p.tool === 'handout') && p.to.length > 0 && (
        <small>
          {read.length === p.to.length
            ? 'Everyone has seen it.'
            : `Not seen yet by ${p.to
                .filter((x) => !read.includes(x))
                .map(name)
                .join(', ')}`}
        </small>
      )}
      {people.map((x) => (
        <div key={x} class="stack tight">
          <Talk lines={p.thread.filter((l) => l.who === x)} them={name(x)} />
          <Write
            label={`Reply to ${name(x)}`}
            button="Send"
            onSend={(text) => send({ do: 'reply', id: p.id, who: x, text })}
          />
        </div>
      ))}
      {more && (
        <div class="chips towho" role="group" aria-label="Send to more players">
          {rest.map((x) => (
            <button
              class="chip"
              key={x.id}
              onClick={() => {
                setMore(false);
                void act({ do: 'more', to: [x.id] });
              }}
            >
              {x.name}
            </button>
          ))}
        </div>
      )}
      <div class="row">
        {open && (p.tool === 'vote' || p.tool === 'timer') && (p.ends !== undefined || p.left !== undefined) && (
          <Left p={p} now={ago} />
        )}
        {open && p.tool === 'timer' && (
          <>
            <button class="small" onClick={() => void act({ do: 'timer', set: p.left !== undefined ? 'go' : 'pause' })}>
              {p.left !== undefined ? 'Resume' : 'Pause'}
            </button>
            <button class="small" onClick={() => void act({ do: 'timer', add: 30 })}>
              +30 sec
            </button>
            <button class="small" onClick={() => void act({ do: 'delete' })}>
              Stop
            </button>
          </>
        )}
        {open && asks(p.tool) && (
          <button class="small primary" onClick={() => void act({ do: 'close' })}>
            {p.tool === 'vote' ? 'Close the vote' : 'Close'}
          </button>
        )}
        {p.draft && (
          <button class="small primary" onClick={() => use(p, p.id)}>
            Open to send
          </button>
        )}
        {!p.draft && p.tool !== 'note' && p.tool !== 'timer' && p.tool !== 'message' && (
          <button
            class="small quiet"
            data-tip="Fills in the form with this, to change and send again"
            onClick={() => use(p)}
          >
            Use again
          </button>
        )}
        {!p.draft &&
          rest.length > 0 &&
          (p.tool === 'handout' ||
            p.tool === 'message' ||
            (open && p.tool === 'vote') ||
            (open && p.tool === 'ask')) && (
            <button class="small quiet" onClick={() => setMore(!more)}>
              Send to more
            </button>
          )}
        {!p.draft && (p.tool === 'vote' || p.tool === 'handout' || p.offer || (open && asks(p.tool))) && (
          <button class="small quiet" onClick={() => void act({ do: 'screen', on: !p.screen })}>
            {p.screen ? 'Take off the table' : 'Put on the table'}
          </button>
        )}
        {p.tool !== 'timer' && (
          <button class="small quiet" onClick={() => (p.draft ? void act({ do: 'delete' }) : setGone(true))}>
            Delete
          </button>
        )}
      </div>
      {gone && (
        <Confirm
          title="Delete this?"
          yes="Delete for everyone"
          onClose={() => setGone(false)}
          onYes={() => void act({ do: 'delete' })}
        >
          <p>
            It disappears from the players’ inboxes too, with any answers. This can’t be undone.
            {p.offer && ' Items that were taken stay on their sheets.'}
          </p>
        </Confirm>
      )}
    </article>
  );
}

/** In the Workshop: which tools there are at the moment. */
export function ToolSwitches() {
  const { v, error, send, setOpen } = usePosts();
  const { say } = useApp();
  if (!v?.all) return error ? <Note bad>{errorText(error)}</Note> : <p>Loading…</p>;
  const flip = async (tool: Tool, on: boolean) => {
    const e = await send({ do: 'tools', tool, on });
    if (e) say(e, true);
  };
  return (
    <section class="panel stack tight">
      <div class="row between">
        <h2>Table tools</h2>
        <button onClick={() => setOpen(true)}>
          <Icon n="mail" />
          Open the tools
        </button>
      </div>
      <p>
        Choose what can be used right now. You reach the tools with the envelope at the top of every page. Switching one
        off takes effect at once: nothing new can be sent, and players can’t answer until it’s back on. They can still
        read what they already have.
      </p>
      {TOOLS.map((t) => (
        <label class="toolswitch" key={t}>
          <Icon n={PIC[t]} />
          <span class="grow">
            <b>{TOOL[t].name}</b>
            <small class="block">{TOOL[t].about}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={v.tools[t]}
            onChange={(e) => void flip(t, e.currentTarget.checked)}
          />
        </label>
      ))}
      <div class="row">
        <button
          class="quiet"
          onClick={async () => {
            for (const t of TOOLS) if (!v.tools[t]) await flip(t, true);
          }}
        >
          Switch all on
        </button>
        <button
          class="quiet"
          onClick={async () => {
            for (const t of TOOLS) if (v.tools[t]) await flip(t, false);
          }}
        >
          Switch all off
        </button>
      </div>
    </section>
  );
}
