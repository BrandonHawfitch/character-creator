/** Items on offer: the DM picks some, and each character takes one, straight onto their sheet. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { gone, took, type Offer, type Post, type Seen } from '../shared/posts.ts';
import { itemFact } from '../shared/terms.ts';
import type { Content, Edition, Item } from '../shared/types.ts';
import { loadContent } from './api.ts';
import { closest, matches, TermLine } from './gear.tsx';
import { ItemView } from './pages/library/entry.tsx';
import { usePosts } from './posts.tsx';
import { Dialog, errorText, Icon, Note, Prose, useApp } from './ui.tsx';

export function useLibrary(edition: Edition) {
  const [content, setContent] = useState<Content>();
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    setError('');
    loadContent(edition).then(
      (x) => on && setContent(x.content),
      (e) => on && setError(errorText(e)),
    );
    return () => {
      on = false;
    };
  }, [edition]);
  return { content: content?.edition === edition ? content : undefined, error };
}
const kindOf = (i: Item) =>
  [i.rarity, i.category, i.attunement && 'needs attunement'].filter(Boolean).join(' · ') || 'Item';

// ---------------------------------------------------------------- for players

type Seen_ = NonNullable<Seen['offer']>;
function Choosing({ p, o, c, can }: { p: Seen; o: Seen_; c: Seen_['chars'][number]; can: boolean }) {
  const { send } = usePosts();
  const [sure, setSure] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const has = c.took !== undefined ? o.items[c.took] : undefined;
  if (c.took !== undefined)
    return (
      <div class="stack tight">
        <p class="row between">
          <span>
            <Icon n="check" /> {c.name} has <b>{has?.name ?? 'it'}</b>.
          </span>
          <a class="btn" href={`#/c/${c.id}/items`}>
            Open the sheet
          </a>
        </p>
        {has?.text && (
          <details>
            <summary>What it does</summary>
            <Prose text={has.text} />
          </details>
        )}
      </div>
    );
  if (!can) return <p class="soft">{c.name} took nothing.</p>;
  const take = async (value: number) => {
    setBusy(true);
    const e = await send({ do: 'answer', id: p.id, who: c.id, value });
    setBusy(false);
    setError(e);
    if (e) setSure(undefined);
  };
  return (
    <div class="stack tight">
      <b>{o.items.length === 1 ? `For ${c.name}` : `${c.name} takes one of these`}</b>
      {error && <Note bad>{error}</Note>}
      {o.items.map((i, n) => {
        const out = o.gone.includes(n);
        return (
          <article class={`offered${sure === n ? ' on' : ''}${out ? ' gone' : ''}`} key={n}>
            <h3>{i?.name ?? 'No longer in the library'}</h3>
            {i && (
              <>
                <span class="itemfacts">
                  {itemFact(i) && <b class="fact">{itemFact(i)}</b>}
                  <TermLine i={i} edition={o.edition} />
                  <small>{kindOf(i)}</small>
                </span>
                {!out && <Prose text={i.text} />}
              </>
            )}
            {out ? (
              <p class="soft">Somebody else took this.</p>
            ) : sure === n ? (
              <div class="row">
                <button class="primary" disabled={busy} onClick={() => void take(n)}>
                  Yes, take it
                </button>
                <button class="quiet" disabled={busy} onClick={() => setSure(undefined)}>
                  Not yet
                </button>
                <small>Only the DM can change it afterwards.</small>
              </div>
            ) : (
              i && (
                <div>
                  <button disabled={busy} aria-label={`Take ${i.name}`} onClick={() => setSure(n)}>
                    Take this
                  </button>
                </div>
              )
            )}
          </article>
        );
      })}
    </div>
  );
}
export function OfferBody({ p, can }: { p: Seen; can: boolean }) {
  const o = p.offer!;
  return (
    <>
      {o.once && o.chars.some((c) => c.took === undefined) && can && !p.alone && (
        <small>There is only one of each. Whoever takes it first has it.</small>
      )}
      {o.chars.map((c) => (
        <Choosing key={c.id} p={p} o={o} c={c} can={can} />
      ))}
    </>
  );
}
/** On the table: what there is, and who took what. */
export const OfferShown = ({ s }: { s: NonNullable<Seen['shown']> }) => (
  <>
    <ul class="plainopts">
      {s.items.map((i, n) => (
        <li key={n}>{i}</li>
      ))}
    </ul>
    {s.took.length > 0 && (
      <ul class="tookwhat">
        {s.took.map(([who, what]) => (
          <li key={who}>
            <b>{who}</b> took <b>{what}</b>
          </li>
        ))}
      </ul>
    )}
  </>
);

// ---------------------------------------------------------------- for the DM

const MOST = 20;
/** Search the library and gather what to offer. */
export function PickItems({
  edition,
  picked,
  set,
}: {
  edition: Edition;
  picked: string[];
  set: (ids: string[]) => void;
}) {
  const { content, error } = useLibrary(edition);
  const [q, setQ] = useState('');
  const [about, setAbout] = useState<Item>();
  const found = useMemo(
    () =>
      q.trim() && content
        ? Object.values(content.items)
            .filter((i) => matches(i, q))
            .sort(closest(q))
        : [],
    [content, q],
  );
  if (error) return <Note bad>{error}</Note>;
  if (!content) return <p>Loading the library…</p>;
  const rest = found.filter((i) => !picked.includes(i.id));
  const add = (l: Item[]) => {
    set([...picked, ...l.map((i) => i.id)].slice(0, MOST));
  };
  const look = (i: Item) => (
    <button
      type="button"
      class="iconbtn"
      aria-label={`About ${i.name}`}
      data-tip="Everything about it"
      onClick={() => setAbout(i)}
    >
      <Icon n="info" />
    </button>
  );
  return (
    <fieldset class="stack tight pickitems">
      <legend>
        <b>Items to choose from</b>
      </legend>
      {picked.length > 0 && (
        <ul class="offerlist" aria-label="On offer">
          {picked.map((id) => {
            const i = content.items[id];
            return (
              <li key={id}>
                <span class="grow">
                  <b>{i?.name ?? 'No longer in the library'}</b>
                  {i && <small class="block">{kindOf(i)}</small>}
                </span>
                {i && look(i)}
                <button
                  type="button"
                  class="iconbtn"
                  aria-label={`Take out ${i?.name ?? 'this item'}`}
                  onClick={() => set(picked.filter((x) => x !== id))}
                >
                  <Icon n="close" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {picked.length < MOST ? (
        <input
          type="search"
          aria-label="Search the library for items"
          placeholder="Search by name or kind, such as ring"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
      ) : (
        <small>That is as many as one offer can hold.</small>
      )}
      {q.trim() && picked.length < MOST && (
        <>
          {rest.length > 1 && rest.length <= 12 && picked.length + rest.length <= MOST && (
            <div>
              <button
                type="button"
                onClick={() => {
                  add(rest);
                  setQ('');
                }}
              >
                <Icon n="plus" />
                Add all {rest.length}
              </button>
            </div>
          )}
          <ul class="offerlist found" aria-label="Found in the library">
            {rest.slice(0, 40).map((i) => (
              <li key={i.id}>
                <span class="grow">
                  <b>{i.name}</b>
                  <small class="block">{kindOf(i)}</small>
                </span>
                {look(i)}
                <button type="button" aria-label={`Add ${i.name}`} onClick={() => add([i])}>
                  Add
                </button>
              </li>
            ))}
          </ul>
          {rest.length > 40 && <small>{rest.length - 40} more. Type to narrow the list.</small>}
          {!found.length && <small>Nothing in the {edition} library is called that.</small>}
          {found.length > 0 && !rest.length && <small>Everything found is already on offer.</small>}
        </>
      )}
      {about && (
        <Dialog wide title={about.name} onClose={() => setAbout(undefined)}>
          <ItemView i={about} content={content} />
        </Dialog>
      )}
    </fieldset>
  );
}

/** What was offered and who took what, with a way to choose for someone or take it back. */
export function OfferSent({ p, open }: { p: Post; open: boolean }) {
  const { say } = useApp();
  const { v, send } = usePosts();
  const o = p.offer as Offer;
  const { content } = useLibrary(o.edition);
  const called = (n: number) => content?.items[o.items[n]]?.name ?? 'an item';
  const act = async (b: object) => {
    const e = await send({ id: p.id, ...b });
    if (e) say(e, true);
  };
  const out = gone(p);
  return (
    <>
      <p class="soft">{o.items.map((_, n) => called(n)).join(' · ')}</p>
      {!p.draft && (
        <ul class="rolls">
          {o.chars.map((c) => {
            const n = took(p, c);
            const name = v!.chars!.find((x) => x.id === c)?.name ?? 'A character';
            return (
              <li key={c}>
                <span class="grow">
                  <b>{name}</b>
                  <small class="block">{n === undefined ? 'Hasn’t chosen' : `Took ${called(n)}`}</small>
                </span>
                {n !== undefined ? (
                  <button
                    class="small quiet"
                    aria-label={`Take it back from ${name}`}
                    data-tip="Takes it off their sheet and lets them choose again"
                    onClick={() => void act({ do: 'again', who: c })}
                  >
                    Take back
                  </button>
                ) : (
                  open && (
                    <select
                      aria-label={`Choose for ${name}`}
                      value=""
                      onChange={(e) => {
                        const x = e.currentTarget.value;
                        e.currentTarget.value = '';
                        if (x) void act({ do: 'choose', who: c, value: Number(x) });
                      }}
                    >
                      <option value="">Choose for them…</option>
                      {o.items.map(
                        (id, i) =>
                          !out.includes(i) && (
                            <option key={id} value={i}>
                              {called(i)}
                            </option>
                          ),
                      )}
                    </select>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
