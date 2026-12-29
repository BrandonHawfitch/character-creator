/** The DM's shops and free supplies: what is in them, what it costs, who may use them, and what was taken. */
import { useState } from 'preact/hooks';
import type { Person } from '../../shared/fight/index.ts';
import { money, priceOf, type Supply, type Ware } from '../../shared/supplies.ts';
import type { Edition, Item } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useFresh } from '../live.ts';
import { More } from '../menu.tsx';
import { useLibrary } from '../offer.tsx';
import { fill, stocks } from '../../shared/stock.ts';
import { uid } from '../../shared/util.ts';
import { ItemShelf } from '../shelf.tsx';
import { StockDialog } from '../stock.tsx';
import { EditionPick, startWith } from '../rules.tsx';
import { Confirm, Dialog, Edition_, errorText, Field, go, Icon, Note, NumberInput, useApp } from '../ui.tsx';
import { ItemView } from './library/entry.tsx';

type Act = (b: object, done?: string) => Promise<Supply[] | undefined>;

export function DmSupplies({ id }: { id?: string }) {
  const { say } = useApp();
  const f = useFresh<Supply[]>(
    () => api('GET', 'supplies'),
    (w) => w === 'supplies' || w === 'content',
  );
  const act: Act = async (b, done) => {
    try {
      const l = await api<Supply[]>('POST', 'supplies', b);
      f.set(l);
      if (done) say(done);
      return l;
    } catch (e) {
      say(errorText(e), true);
    }
  };
  if (!f.v) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const cur = f.v.find((s) => s.id === id);
  return cur ? <One key={cur.id} s={cur} act={act} /> : <All list={f.v} act={act} />;
}

function All({ list, act }: { list: Supply[]; act: Act }) {
  const { me } = useApp();
  const [making, setMaking] = useState<Supply['kind'] | null>(null);
  const [name, setName] = useState('');
  const [edition, setEdition] = useState<Edition>(startWith(me));
  return (
    <div class="stack">
      <div class="row between">
        <p class="soft">Players find open ones on their Items page. Put one on a map to make them walk up to it.</p>
        <span class="row">
          <button onClick={() => setMaking('supply')}>
            <Icon n="plus" />
            Free supply
          </button>
          <button class="primary" onClick={() => setMaking('shop')}>
            <Icon n="plus" />
            Shop
          </button>
        </span>
      </div>
      {!list.length && (
        <Note>
          A shop sells things for coins. A free supply lets players help themselves, with a limit if you want one: a
          base camp’s stores, or the gear everyone starts with.
        </Note>
      )}
      <ul class="stalls cards_">
        {[...list]
          .sort((a, b) => Number(b.open) - Number(a.open) || a.name.localeCompare(b.name))
          .map((s) => (
            <li key={s.id} class="panel">
              <a class="grow" href={`#/dm/supplies/${s.id}`}>
                <b>{s.name}</b>
                <small>
                  {[
                    s.kind === 'shop' ? 'Shop' : 'Free supply',
                    `${s.wares.length} ${s.wares.length === 1 ? 'item' : 'items'}`,
                    s.who.length > 0 && `for ${s.who.length} ${s.who.length === 1 ? 'character' : 'characters'}`,
                    s.here && 'on the map',
                  ]
                    .filter(Boolean)
                    .join(' · ')}{' '}
                  <Edition_ e={s.edition} />
                </small>
              </a>
              <button
                aria-pressed={s.open}
                class="chip"
                aria-label={`${s.name} is open to players`}
                onClick={() => void act({ do: 'set', id: s.id, put: { open: !s.open } })}
              >
                {s.open && <Icon n="check" />}
                {s.open ? 'Open' : 'Closed'}
              </button>
            </li>
          ))}
      </ul>
      {making && (
        <Dialog title={making === 'shop' ? 'New shop' : 'New free supply'} onClose={() => setMaking(null)}>
          <form
            class="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void act({ do: 'new', kind: making, edition, name }).then((l) => l && go(`/dm/supplies/${l.at(-1)!.id}`));
            }}
          >
            <Field label="Name">
              <input
                autoFocus
                required
                maxLength={100}
                placeholder={making === 'shop' ? 'The Dented Anvil' : 'Base camp stores'}
                value={name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </Field>
            <EditionPick v={edition} set={setEdition} />
            <p class="soft">It starts closed, so you can fill it first.</p>
            <div class="row end">
              <button type="button" onClick={() => setMaking(null)}>
                Cancel
              </button>
              <button class="primary" disabled={!name.trim()}>
                Make it
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** A price in gold; empty is the usual one. */
function Price({ w, usual, onSet, label }: { w: Ware; usual?: number; onSet: (cp?: number) => void; label: string }) {
  const show = w.price === undefined ? '' : String(w.price / 100);
  return (
    <input
      class="num price"
      inputMode="decimal"
      aria-label={label}
      placeholder={usual === undefined ? 'set one' : String(usual / 100)}
      defaultValue={show}
      key={show}
      onBlur={(e) => {
        const t = e.currentTarget.value.trim().replace(',', '.');
        const n = Number(t);
        if (t && !(n >= 0 && n <= 1_000_000)) e.currentTarget.value = show;
        else if (t !== show) onSet(t ? Math.round(n * 100) : undefined);
      }}
    />
  );
}
/** A number that may be left empty. */
function Limit({
  v,
  onSet,
  label,
  empty,
  min = 0,
}: {
  v?: number;
  onSet: (n?: number) => void;
  label: string;
  empty: string;
  min?: number;
}) {
  const show = v === undefined ? '' : String(v);
  return (
    <input
      class="num"
      inputMode="numeric"
      aria-label={label}
      placeholder={empty}
      defaultValue={show}
      key={show}
      onBlur={(e) => {
        const t = e.currentTarget.value.trim();
        const n = Math.round(Number(t));
        if (t && !(n >= min && n <= 999)) e.currentTarget.value = show;
        else if (t !== show) onSet(t ? n : undefined);
      }}
    />
  );
}

function One({ s, act }: { s: Supply; act: Act }) {
  const { content, error } = useLibrary(s.edition);
  const party = useFresh<{ people: Person[] }>(
    () => api('GET', 'party'),
    (w) => w === 'party' || w === 'character',
  );
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [stocking, setStocking] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [about, setAbout] = useState<Item>();
  const [gone, setGone] = useState(false);
  const shop = s.kind === 'shop';
  const set = (put: Partial<Supply>) => void act({ do: 'set', id: s.id, put });
  const add = (put: Ware[]) =>
    void act({ do: 'wares', id: s.id, put }, `Added ${put.length} ${put.length === 1 ? 'item' : 'items'}.`);
  const ware = (w: Ware) => void act({ do: 'wares', id: s.id, put: [w] });
  const people = (party.v?.people ?? []).filter((p) => p.edition === s.edition);
  const wares = s.wares.filter((w) => w.name.toLowerCase().includes(q.trim().toLowerCase()));
  const tick = (on: boolean, put: (on: boolean) => Partial<Supply>, name: string, hint?: string) => (
    <label class="check">
      <input type="checkbox" checked={on} onChange={() => set(put(!on))} />
      <span>
        {name}
        {hint && <small class="block">{hint}</small>}
      </span>
    </label>
  );
  return (
    <div class="stack">
      <div class="row between">
        <a class="btn quiet" href="#/dm/supplies">
          <Icon n="back" />
          All shops and supplies
        </a>
        <More
          label="More"
          items={[
            [
              'Duplicate',
              () => void act({ do: 'copy', id: s.id }).then((l) => l && go(`/dm/supplies/${l.at(-1)!.id}`)),
            ],
            [
              'Start over: forget who took what',
              () => void act({ do: 'fresh', id: s.id }, 'Everyone can take their share again.'),
            ],
            ...(s.wares.length ? [['Empty it', () => setEmptying(true)] as [string, () => void]] : []),
            ['Delete', () => setGone(true)],
          ]}
        />
      </div>
      <section class="panel stack">
        <div class="row between">
          <h2>{s.name}</h2>
          <button class={s.open ? '' : 'primary'} onClick={() => set({ open: !s.open })}>
            {s.open ? 'Close it' : 'Open it to players'}
          </button>
        </div>
        <p class="soft">
          {s.open
            ? s.here
              ? 'Open to players who stand beside it on the map.'
              : 'Open now, on the players’ Items page.'
            : 'Closed: players can’t see it.'}
        </p>
        <details>
          <summary>Name, prices and who may use it</summary>
          <div class="stack">
            <div class="edgrid">
              <Field label="Name">
                <input
                  maxLength={100}
                  defaultValue={s.name}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim();
                    if (name && name !== s.name) set({ name });
                    else e.currentTarget.value = s.name;
                  }}
                />
              </Field>
              {shop && (
                <>
                  <Field label="Prices, in percent" hint="100 is the usual price">
                    <NumberInput max={1000} value={s.rate} onSet={(rate) => set({ rate })} />
                  </Field>
                  <Field label="Pays players, in percent" hint="Of the usual price. 0: it buys nothing">
                    <NumberInput max={1000} value={s.buys} onSet={(buys) => set({ buys })} />
                  </Field>
                </>
              )}
              <Field label="Most per character" hint="Counts everything they take. 0: no limit">
                <NumberInput max={999} value={s.most} onSet={(most) => set({ most })} />
              </Field>
            </div>
            <Field label="What players read there">
              <textarea
                rows={2}
                maxLength={4000}
                defaultValue={s.about}
                onBlur={(e) => e.currentTarget.value !== s.about && set({ about: e.currentTarget.value })}
              />
            </Field>
            {!shop &&
              tick(
                s.buys > 0,
                (on) => ({ buys: on ? 100 : 0 }),
                'Players can put things in',
                'Others can then take them out',
              )}
            {tick(
              s.here,
              (here) => ({ here }),
              'Only from beside it on the map',
              'Place it on a map under Areas, then Objects',
            )}
            <fieldset class="stack tight">
              <legend>Who may use it</legend>
              <div class="chips">
                <button class="chip" aria-pressed={!s.who.length} onClick={() => set({ who: [] })}>
                  {!s.who.length && <Icon n="check" />}
                  Everyone
                </button>
                {people.map((p) => {
                  const on = s.who.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      class="chip"
                      aria-pressed={on}
                      onClick={() => set({ who: on ? s.who.filter((x) => x !== p.id) : [...s.who, p.id] })}
                    >
                      {on && <Icon n="check" />}
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
        </details>
      </section>
      <section class="panel stack tight">
        <div class="row between">
          <h2>{shop ? 'For sale' : 'To take'}</h2>
          <span class="row">
            {s.wares.length > 0 && (
              <button disabled={!content} onClick={() => setStocking(true)}>
                Ready-made stock
              </button>
            )}
            <button class="primary" disabled={!content} onClick={() => setAdding(true)}>
              <Icon n="plus" />
              Add items
            </button>
          </span>
        </div>
        {error && <Note bad>{error}</Note>}
        {!s.wares.length && (
          <div class="note stack tight">
            <p>
              Nothing in it yet. Basic items are ordinary weapons, armor, ammunition, tools and adventuring gear, with
              no magic.
            </p>
            <div class="row">
              <button
                class="primary"
                disabled={!content}
                onClick={() => {
                  const l = fill(
                    stocks(content!).filter((x) => x.basic),
                    s.wares,
                  );
                  add(l.map((i) => ({ id: uid(), item: i.id, name: i.name.slice(0, 200) })));
                }}
              >
                Fill it with basic items
              </button>
              <button disabled={!content} onClick={() => setStocking(true)}>
                Choose what goes in
              </button>
            </div>
          </div>
        )}
        {s.wares.length > 9 && (
          <input
            type="search"
            aria-label="Search what is in it"
            placeholder={`Search ${s.wares.length} items`}
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
        )}
        {s.wares.length > 0 && (
          <div class="tablewrap">
            <table class="waretable">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  {shop && (
                    <th scope="col" data-tip="In gold. Empty: the usual price, shown in gray.">
                      Price, gp
                    </th>
                  )}
                  <th scope="col" data-tip="How many are left. Empty: as many as anyone wants.">
                    Stock
                  </th>
                  <th scope="col" data-tip="The most of this that one character may take. Empty: no limit.">
                    Each
                  </th>
                  <th>
                    <span class="sr">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {wares.map((w) => {
                  const i = content?.items[w.item ?? ''];
                  return (
                    <tr key={w.id}>
                      <th scope="row">
                        {i ? (
                          <button class="rowname" onClick={() => setAbout(i)}>
                            <b>{w.name}</b>
                          </button>
                        ) : (
                          <b>{w.name}</b>
                        )}
                        {shop && content && priceOf(s, w, content) === undefined && (
                          <small class="block danger">Needs a price before anyone can buy it</small>
                        )}
                      </th>
                      {shop && (
                        <td data-l="Price, gp">
                          <Price
                            w={w}
                            usual={content && priceOf(s, { ...w, price: undefined }, content)}
                            label={`Price of ${w.name} in gold`}
                            onSet={(price) => ware({ ...w, price })}
                          />
                        </td>
                      )}
                      <td data-l="Stock">
                        <Limit v={w.qty} empty="∞" label={`Stock of ${w.name}`} onSet={(qty) => ware({ ...w, qty })} />
                      </td>
                      <td data-l="Each">
                        <Limit
                          v={w.each}
                          min={1}
                          empty="∞"
                          label={`${w.name} per character`}
                          onSet={(each) => ware({ ...w, each })}
                        />
                      </td>
                      <td>
                        <button
                          class="iconbtn"
                          aria-label={`Remove ${w.name}`}
                          onClick={() => void act({ do: 'wares-off', id: s.id, ids: [w.id] })}
                        >
                          <Icon n="close" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {s.log.length > 0 && (
        <section class="panel stack tight">
          <h2>What happened here</h2>
          <ul class="stalls">
            {s.log.slice(0, 60).map((d) => (
              <li key={d.id}>
                <span class="grow">
                  <b>{d.name}</b> {d.kind === 'took' ? (shop ? 'bought' : 'took') : shop ? 'sold' : 'put in'}{' '}
                  {d.n > 1 && `${d.n} × `}
                  {d.what}
                  {d.paid ? ` for ${money(Math.abs(d.paid))}` : ''}
                </span>
                {d.back ? (
                  <small>Taken back</small>
                ) : (
                  <button
                    class="small quiet"
                    data-tip="Undoes this, with its money"
                    aria-label={`Undo: ${d.name}, ${d.what}`}
                    onClick={() => void act({ do: 'back', id: s.id, deal: d.id }, 'Undone.')}
                  >
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {adding && content && (
        <ItemShelf
          title={`Add to ${s.name}`}
          content={content}
          prices={shop}
          has={s.wares.flatMap((w) => w.item ?? [])}
          onClose={() => setAdding(false)}
          onAdd={(put) => act({ do: 'wares', id: s.id, put })}
        />
      )}
      {stocking && content && (
        <StockDialog
          s={s}
          content={content}
          onAdd={add}
          onRemove={(ids) => void act({ do: 'wares-off', id: s.id, ids }, `Removed ${ids.length}.`)}
          onClose={() => setStocking(false)}
        />
      )}
      {emptying && (
        <Confirm
          title={`Empty ${s.name}?`}
          yes="Empty it"
          onClose={() => setEmptying(false)}
          onYes={() => {
            setEmptying(false);
            void act({ do: 'wares-off', id: s.id, ids: s.wares.map((w) => w.id) }, 'It’s empty now.');
          }}
        >
          <p>All {s.wares.length} items go, with the prices and limits you set. What players took stays theirs.</p>
        </Confirm>
      )}
      {about && content && (
        <Dialog wide title={about.name} onClose={() => setAbout(undefined)}>
          <ItemView i={about} content={content} />
        </Dialog>
      )}
      {gone && (
        <Confirm
          title={`Delete ${s.name}?`}
          yes="Delete"
          onClose={() => setGone(false)}
          onYes={() => {
            void act({ do: 'delete', id: s.id });
            go('/dm/supplies');
          }}
        >
          <p>What players took from it stays theirs. This can’t be undone.</p>
        </Confirm>
      )}
    </div>
  );
}
