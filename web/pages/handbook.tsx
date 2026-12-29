/** The handbook: documents the DM put in the app, to read and search during the game. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type Block, fileOf, type Inline, inline, parse, parts, search, titleOf } from '../../shared/markdown.ts';
import { api } from '../api.ts';
import { asThem } from '../as.ts';
import { useFresh } from '../live.ts';
import { Confirm, Dialog, errorText, Field, go, Icon, Note, Segmented, useApp, useTitle } from '../ui.tsx';

interface Doc {
  id: string;
  title: string;
  text: string;
  file?: string;
  at: number;
  /** only the DM is told */ to?: 'all' | string[];
}
interface Book {
  docs: Doc[];
  pictures: Record<string, string>;
}
const SEEN = 'handbookSeen';
const seen = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? '{}') ?? {};
  } catch {
    return {};
  }
};
/** Not opened on this device since it last changed. */
export const isNew = (d: { id: string; at: number }) => (seen()[d.id] ?? 0) < d.at;

export function HandbookPage({ path }: { path: string[] }) {
  const { me } = useApp();
  const dm = me.role === 'dm';
  const f = useFresh<Book>(
    () => api('GET', 'handbook'),
    (w) => w === 'handbook',
  );
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState<'edit' | 'new' | 'delete' | 'share' | null>(null);
  const docs = f.v?.docs;
  const read = useMemo(
    () =>
      (docs ?? []).map((d) => {
        const blocks = parse(d.text);
        return { ...d, blocks, parts: parts(blocks) };
      }),
    [docs],
  );
  const doc = read.find((d) => d.id === path[0]);
  useTitle(doc?.title ?? 'Handbook');
  const hits = useMemo(() => search(read, q), [read, q]);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!doc) return;
    localStorage.setItem(SEEN, JSON.stringify({ ...seen(), [doc.id]: doc.at }));
  }, [doc?.id, doc?.at]);
  const spot = path[1] ?? '';
  useEffect(() => {
    if (!doc || q) return;
    if (!spot) return;
    // after the page has gone to its top, as it does for every new address
    const t = setTimeout(() => document.getElementById(`h-${spot}`)?.scrollIntoView(), 30);
    return () => clearTimeout(t);
  }, [doc?.id, spot, q]);
  if (f.error && !f.v) return <Note bad>{errorText(f.error)}</Note>;
  if (!f.v) return <p>Loading…</p>;
  const act = (b: object) => api<Book>('POST', 'handbook', b).then(f.set);
  const finding = !!q.trim();
  const list = (
    <nav class="hblist" aria-label="Documents">
      {read.map((d) => (
        <div key={d.id} class={d.id === doc?.id ? 'on' : ''}>
          <a
            href={`#/handbook/${d.id}`}
            aria-current={d.id === doc?.id && !finding ? 'page' : undefined}
            onClick={() => setQ('')}
          >
            <span class="grow">{d.title}</span>
            {isNew(d) && d.id !== doc?.id && !dm && <span class="new_">New</span>}
            {dm && (
              <small>
                {d.to === 'all'
                  ? 'Everyone'
                  : d.to?.length
                    ? `${d.to.length} player${d.to.length > 1 ? 's' : ''}`
                    : 'Only you'}
              </small>
            )}
          </a>
          {d.id === doc?.id && <Contents doc={d} onGo={() => setQ('')} />}
        </div>
      ))}
    </nav>
  );
  return (
    <div class={`handbook${doc || finding ? ' reading' : ''}`}>
      <div class="pagehead">
        <h1>Handbook</h1>
        {dm && (
          <div class="row">
            <Upload docs={f.v.docs} act={act} again={f.again} />
            <button onClick={() => setAsk('new')}>
              <Icon n="edit" />
              Write one
            </button>
          </div>
        )}
      </div>
      {read.length > 0 && (
        <div class="hbfind" role="search">
          <input
            type="search"
            aria-label="Search the handbook"
            placeholder={read.length > 1 ? `Search all ${read.length} documents` : 'Search'}
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
          {finding && <button onClick={() => setQ('')}>Clear</button>}
        </div>
      )}
      {!read.length ? (
        <div class="panel stack tight">
          {dm ? (
            <>
              <h2>Nothing here yet</h2>
              <p>
                Add documents for your players to read and search during the game: house rules, the world, how tonight
                works. Markdown and plain text files work, with pictures and tables.
              </p>
              <p>Nobody else sees a document until you say who may read it.</p>
            </>
          ) : (
            <p>The DM hasn’t shared any documents yet.</p>
          )}
        </div>
      ) : (
        <div class="hbcols">
          <div class="hbside">{list}</div>
          <section class="hbmain" ref={page} aria-live={finding ? 'polite' : undefined}>
            {finding ? (
              <div class="stack tight">
                <p class="soft">
                  {hits.length
                    ? `${hits.length === 40 ? 'The first 40' : hits.length} place${hits.length === 1 ? '' : 's'} with “${q.trim()}”`
                    : `Nothing about “${q.trim()}”. Try fewer or shorter words.`}
                </p>
                <ul class="hits">
                  {hits.map((h) => (
                    <li key={`${h.doc} ${h.part}`}>
                      <a href={`#/handbook/${h.doc}${h.part ? `/${h.part}` : ''}`} onClick={() => setQ('')}>
                        <b>{h.title}</b>
                        <small>{read.find((d) => d.id === h.doc)?.title}</small>
                        <span>{h.around.map((a) => (a.hit ? <mark>{a.text}</mark> : a.text))}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : doc ? (
              <>
                <a class="hbback" href="#/handbook">
                  <Icon n="back" />
                  All documents
                </a>
                {dm && (
                  <div class="row between hbtools">
                    <span>
                      <Icon n={doc.to === 'all' || doc.to?.length ? 'eye' : 'hide'} />{' '}
                      {doc.to === 'all' ? 'Everyone can read this' : <Who to={doc.to as string[]} />}
                    </span>
                    <div class="row">
                      <button class={doc.to?.length ? '' : 'primary'} onClick={() => setAsk('share')}>
                        Who can read it
                      </button>
                      <button onClick={() => setAsk('edit')}>
                        <Icon n="edit" />
                        Edit
                      </button>
                      <button
                        class="iconbtn"
                        aria-label="Move up in the list"
                        disabled={read[0].id === doc.id}
                        onClick={() => void act({ do: 'move', id: doc.id, by: -1 })}
                      >
                        <Icon n="up" />
                      </button>
                      <button
                        class="iconbtn"
                        aria-label="Move down in the list"
                        disabled={read[read.length - 1].id === doc.id}
                        onClick={() => void act({ do: 'move', id: doc.id, by: 1 })}
                      >
                        <Icon n="dn" />
                      </button>
                      <button class="danger" onClick={() => setAsk('delete')}>
                        Delete
                      </button>
                    </div>
                  </div>
                )}
                {doc.parts.filter((p) => p.id).length > 2 && (
                  <details class="hbtoc" key={doc.id}>
                    <summary>Contents</summary>
                    <Contents doc={doc} onGo={() => page.current?.querySelector('details')?.removeAttribute('open')} />
                  </details>
                )}
                <Markdown blocks={doc.blocks} doc={doc.id} title={doc.title} book={f.v} dm={dm} />
              </>
            ) : (
              <p class="soft hbpick">Choose a document, or search all of them.</p>
            )}
          </section>
        </div>
      )}
      {(ask === 'new' || (ask === 'edit' && doc)) && (
        <Write
          doc={ask === 'edit' ? doc : undefined}
          book={f.v}
          onClose={() => setAsk(null)}
          save={async (title, text) => {
            await act(
              ask === 'edit' ? { do: 'put', id: doc!.id, title, text } : { do: 'add', docs: [{ title, text }] },
            );
            setAsk(null);
          }}
        />
      )}
      {ask === 'share' && doc && <Share doc={doc} act={act} onClose={() => setAsk(null)} />}
      {ask === 'delete' && doc && (
        <Confirm
          title={`Delete ${doc.title}?`}
          yes="Delete it"
          onClose={() => setAsk(null)}
          onYes={async () => {
            await act({ do: 'delete', id: doc.id });
            go('#/handbook');
          }}
        >
          <p>It’s gone for everyone. This can’t be undone.</p>
        </Confirm>
      )}
    </div>
  );
}

const Who = ({ to }: { to: string[] }) => {
  const { profiles } = useApp();
  const l = profiles.filter((p) => to.includes(p.id)).map((p) => p.name);
  return <>{l.length ? `Only ${l.join(', ')} can read this` : 'Only you can read this'}</>;
};

export const Contents = ({
  doc,
  base = `#/handbook/${doc.id}`,
  onGo,
}: {
  doc: { id: string; title: string; parts: ReturnType<typeof parts> };
  /** the address its parts are under */ base?: string;
  onGo?: () => void;
}) => {
  const l = doc.parts.filter((p) => p.id);
  // a single top heading is the title
  const tops = l.filter((p) => p.level === Math.min(...l.map((x) => x.level)));
  const list = l[0] === tops[0] && (tops.length === 1 || l[0].title === doc.title) ? l.slice(1) : l;
  const low = Math.min(...list.map((p) => p.level));
  return (
    <ul class="hbparts">
      {list
        .filter((p) => p.level <= low + 1)
        .map((p) => (
          <li key={p.id} class={p.level > low ? 'sub' : ''}>
            <a
              href={`${base}/${p.id}`}
              onClick={() => {
                onGo?.();
                // the same address again would do nothing
                setTimeout(() => document.getElementById(`h-${p.id}`)?.scrollIntoView(), 30);
              }}
            >
              {p.title}
            </a>
          </li>
        ))}
    </ul>
  );
};

/** Only links that go somewhere harmless: other pages on the web, and places in the handbook. */
const NONE: Book = { docs: [], pictures: {} };
const web = (to: string) => /^https?:\/\//i.test(to);

export function Markdown({
  blocks,
  doc,
  title,
  book = NONE,
  dm,
  base = `#/handbook/${doc}`,
}: {
  blocks: Block[];
  doc: string;
  title: string;
  book?: Book;
  dm?: boolean;
  base?: string;
}) {
  const pic = (src: string, alt: string) => {
    const id = book.pictures[fileOf(src)];
    return id ? (
      <img src={asThem(`/api/handbook/picture/${id}`)} alt={alt} loading="lazy" />
    ) : dm ? (
      <em class="soft">[Picture not added yet: {fileOf(src) || alt}]</em>
    ) : null;
  };
  const link = (to: string, text: ComponentChildren) => {
    if (web(to))
      return (
        <a href={to} target="_blank" rel="noreferrer noopener">
          {text}
        </a>
      );
    if (to.startsWith('#')) return <a href={`${base}/${to.slice(1)}`}>{text}</a>;
    const other = book.docs.find((d) => d.file && d.file.toLowerCase() === fileOf(to));
    const at = to.split('#')[1];
    return other ? <a href={`#/handbook/${other.id}${at ? `/${at}` : ''}`}>{text}</a> : <>{text}</>;
  };
  const put = (l: Inline[]): ComponentChildren =>
    l.map((x) =>
      typeof x === 'string' ? (
        x
      ) : x.t === 'b' ? (
        <strong>{put(x.text)}</strong>
      ) : x.t === 'i' ? (
        <em>{put(x.text)}</em>
      ) : x.t === 'code' ? (
        <code>{put(x.text)}</code>
      ) : x.t === 'img' ? (
        pic(x.src, x.alt)
      ) : (
        link(x.to, put(x.text))
      ),
    );
  const say = (t: string) => put(inline(t));
  const show = (l: Block[]): ComponentChildren =>
    l.map((b, i) => {
      if (b.t === 'h') {
        const H = `h${Math.min(6, b.level + 1)}` as 'h2';
        return (
          <H id={`h-${b.id}`} key={b.id} class={`l${b.level}`}>
            {say(b.text)}
          </H>
        );
      }
      if (b.t === 'p') return <p key={i}>{say(b.text)}</p>;
      if (b.t === 'code') return <pre key={i}>{b.text}</pre>;
      if (b.t === 'hr') return <hr key={i} />;
      if (b.t === 'quote') return <blockquote key={i}>{show(b.blocks)}</blockquote>;
      if (b.t === 'img') return <figure key={i}>{pic(b.src, b.alt)}</figure>;
      if (b.t === 'table')
        return (
          <div class="scroll" tabIndex={0} key={i}>
            <table>
              <thead>
                <tr>
                  {b.head.map((x, n) => (
                    <th key={n}>{say(x)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, n) => (
                  <tr key={n}>
                    {r.map((x, k) => (
                      <td key={k}>{say(x)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      const items = b.items.map((x, n) => (
        <li key={n}>
          {say(x.text)}
          {show(x.sub)}
        </li>
      ));
      return b.start === undefined ? (
        <ul key={i}>{items}</ul>
      ) : (
        <ol key={i} start={b.start}>
          {items}
        </ol>
      );
    });
  const first = blocks[0];
  return (
    <article class="hbtext">
      {!(first?.t === 'h' && first.level === 1) && <h2 class="l1">{title}</h2>}
      {show(blocks)}
    </article>
  );
}

function Upload({ docs, act, again }: { docs: Doc[]; act: (b: object) => Promise<void>; again: () => void }) {
  const { say } = useApp();
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    setBusy(true);
    try {
      const pics = files.filter((f) => f.type.startsWith('image/'));
      const texts = files.filter((f) => !pics.includes(f));
      const wrong = texts.find((f) => !/\.(md|markdown|txt)$/i.test(f.name));
      if (wrong)
        throw new Error(`${wrong.name} isn’t a Markdown or text file. Save it as Markdown (.md) or text (.txt) first.`);
      const news = await Promise.all(
        texts.map(async (f) => {
          const text = await f.text();
          return { title: titleOf(text, f.name).slice(0, 200), text, file: f.name };
        }),
      );
      for (const p of pics) {
        const r = await fetch(asThem(`/api/handbook/picture/${encodeURIComponent(p.name)}`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: p,
        });
        if (!r.ok)
          throw new Error(`${p.name}: ${(await r.json().catch(() => null))?.error ?? 'it couldn’t be saved.'}`);
      }
      const again_ = news.filter((n) => docs.some((d) => d.file === n.file)).length;
      if (news.length) await act({ do: 'add', docs: news });
      else again();
      const n = (k: number, w: string) => (k ? `${k} ${w}${k === 1 ? '' : 's'}` : '');
      say(
        `${[n(news.length - again_, 'new document'), n(again_, 'updated document'), n(pics.length, 'picture')].filter(Boolean).join(', ')} added.${news.length > again_ ? ' Only you can read new ones until you share them.' : ''}`,
      );
    } catch (e) {
      say(errorText(e), true);
    }
    setBusy(false);
  };
  return (
    <>
      <input
        ref={pick}
        type="file"
        multiple
        hidden
        accept=".md,.markdown,.txt,image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const l = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (l.length) void add(l);
        }}
      />
      <button
        class="primary"
        disabled={busy}
        data-tip="Markdown or text files, and the pictures they show. A file you added before is replaced by the newer one."
        onClick={() => pick.current?.click()}
      >
        <Icon n="plus" />
        {busy ? 'Adding…' : 'Add files'}
      </button>
    </>
  );
}

function Share({ doc, act, onClose }: { doc: Doc; act: (b: object) => Promise<void>; onClose: () => void }) {
  const { profiles, say } = useApp();
  const players = profiles.filter((p) => p.role !== 'dm');
  const was = doc.to ?? [];
  const [kind, setKind] = useState<'none' | 'all' | 'some'>(was === 'all' ? 'all' : was.length ? 'some' : 'none');
  const [on, setOn] = useState<string[]>(was === 'all' ? [] : was);
  const save = async () => {
    try {
      await act({ do: 'share', ids: [doc.id], to: kind === 'all' ? 'all' : kind === 'some' ? on : [] });
      onClose();
    } catch (e) {
      say(errorText(e), true);
    }
  };
  return (
    <Dialog title={`Who can read ${doc.title}?`} onClose={onClose}>
      <div class="stack">
        <Segmented<'none' | 'all' | 'some'>
          label="Who can read it"
          value={kind}
          onSet={setKind}
          options={[
            { id: 'none', name: 'Only you' },
            { id: 'all', name: 'Everyone' },
            { id: 'some', name: 'Chosen players' },
          ]}
        />
        {kind === 'some' && (
          <div class="row">
            {players.map((p) => (
              <label class="check" key={p.id}>
                <input
                  type="checkbox"
                  checked={on.includes(p.id)}
                  onChange={() => setOn(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])}
                />
                {p.name}
              </label>
            ))}
            {!players.length && <p>There are no players yet.</p>}
          </div>
        )}
        <p class="soft">It appears on their phones right away. Players aren’t told about documents they can’t read.</p>
        <div class="row end">
          <button onClick={onClose}>Cancel</button>
          <button class="primary" disabled={kind === 'some' && !on.length} onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Write({
  doc,
  book,
  save,
  onClose,
}: {
  doc?: Doc;
  book: Book;
  save: (title: string, text: string) => Promise<void>;
  onClose: () => void;
}) {
  const { say } = useApp();
  const [title, setTitle] = useState(doc?.title ?? '');
  const [text, setText] = useState(doc?.text ?? '');
  const [look, setLook] = useState<'write' | 'read'>('write');
  return (
    <Dialog wide title={doc ? `Edit ${doc.title}` : 'New document'} onClose={onClose}>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save(title.trim(), text).catch((x) => say(errorText(x), true));
        }}
      >
        <Field label="Title">
          <input required maxLength={200} value={title} onInput={(e) => setTitle(e.currentTarget.value)} />
        </Field>
        <Segmented<'write' | 'read'>
          label="View"
          value={look}
          onSet={setLook}
          options={[
            { id: 'write', name: 'Write' },
            { id: 'read', name: 'Preview' },
          ]}
        />
        {look === 'write' ? (
          <Field
            label="Text"
            hint="# Heading, ## smaller heading, **bold**, *italic*, - list, 1. numbered list, > quote"
          >
            <textarea rows={16} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          </Field>
        ) : (
          <div class="panel">
            <Markdown blocks={parse(text)} doc="" title={title || 'Untitled'} book={book} dm />
          </div>
        )}
        <div class="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button class="primary" disabled={!title.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
