/** Shops and free supplies as a player finds them, on their items page and on the map. */
import { useMemo, useState } from 'preact/hooks';
import { groupOf } from '../shared/gear.ts';
import { type Loot, money, type Stall, type Stalls, worth } from '../shared/supplies.ts';
import { itemFact } from '../shared/terms.ts';
import type { Edition } from '../shared/types.ts';
import { api } from './api.ts';
import { useFresh } from './live.ts';
import { GROUPS } from './gear.tsx';
import { useLibrary } from './offer.tsx';
import { ItemView } from './pages/library/entry.tsx';
import { Dialog, errorText, Icon, Note, NumberInput, Prose, Segmented, useApp } from './ui.tsx';

/** What is open for one character, kept up to date. */
export const useStalls = (char: string) =>
  useFresh<Stalls>(
    () => api('GET', `supplies/for/${char}`),
    (w, d) =>
      w === 'supplies' || w === 'content' || w === 'map' || w === 'table' || (w === 'character' && d.id === char),
    char,
  );
const often = (n: number) => (n === 1 ? '1 more thing' : `${n} more things`);

/** On the items page: every place that is open. */
export function StallsPanel({ char, first }: { char: string; first: () => Promise<unknown> }) {
  const { v, set } = useStalls(char);
  const [open, setOpen] = useState('');
  if (!v?.stalls.length) return null;
  const cur = v.stalls.find((s) => s.id === open);
  return (
    <section class="panel stack tight">
      <h2>Shops and supplies</h2>
      <ul class="stalls">
        {v.stalls.map((s) => (
          <li key={s.id}>
            <div class="grow">
              <b>{s.name}</b>
              <small>
                {s.far
                  ? 'Walk up to it on the map to use it'
                  : [s.kind === 'shop' ? 'Shop' : 'Free to take', s.left !== undefined && `${often(s.left)} for you`]
                      .filter(Boolean)
                      .join(' · ')}
              </small>
            </div>
            <button disabled={s.far} onClick={() => setOpen(s.id)} aria-label={`Look around ${s.name}`}>
              Look around
            </button>
          </li>
        ))}
      </ul>
      {cur && !cur.far && <StallDialog v={v} s={cur} set={set} first={first} onClose={() => setOpen('')} />}
    </section>
  );
}
/** One place, by its id: for the map. */
export function StallAt({ char, id, onClose }: { char: string; id: string; onClose: () => void }) {
  const { v, set, error } = useStalls(char);
  const s = v?.stalls.find((x) => x.id === id);
  if (v && s && !s.far) return <StallDialog v={v} s={s} set={set} onClose={onClose} />;
  return (
    <Dialog title={s?.name ?? 'Shop'} onClose={onClose}>
      <p>
        {error ? errorText(error) : v ? (s ? 'You’re no longer beside it.' : 'It’s closed right now.') : 'Loading…'}
      </p>
    </Dialog>
  );
}

function StallDialog({
  v,
  s,
  set,
  first,
  onClose,
}: {
  v: Stalls;
  s: Stall;
  set: (v: Stalls) => void;
  /** saves what was changed on the sheet a moment ago */ first?: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { say } = useApp();
  const { content } = useLibrary(v.edition);
  const [side, setSide] = useState<'take' | 'give'>('take');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [n, setN] = useState<Record<string, number>>({});
  const [sure, setSure] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const shop = s.kind === 'shop';
  const has = worth(v.coins);
  const shelf = (item?: string) => groupOf(content?.items[item ?? '']);
  const wares = useMemo(
    () =>
      s.wares.filter((w) => w.name.toLowerCase().includes(q.trim().toLowerCase()) && (!kind || shelf(w.item) === kind)),
    [s.wares, q, kind, content],
  );
  const kinds = useMemo(() => GROUPS.filter((g) => s.wares.some((w) => shelf(w.item) === g)), [s.wares, content]);
  const act = async (b: object, done: string) => {
    setBusy(true);
    try {
      await first?.();
      set(await api<Stalls>('POST', 'supplies', { id: s.id, char: v.id, ...b }));
      say(done);
    } catch (e) {
      say(errorText(e), true);
    }
    setSure('');
    setN({});
    setBusy(false);
  };
  const several = (k: number, name: string) => (k > 1 ? `${k} × ${name}` : name);
  return (
    <Dialog wide title={s.name} onClose={onClose}>
      {s.about && <Prose text={s.about} />}
      <p class="facts">
        {shop && (
          <span>
            {v.name} has <b>{has ? money(has) : 'no money'}</b>
          </span>
        )}
        {s.left !== undefined && (
          <span>
            {v.name} can take <b>{often(s.left)}</b>
          </span>
        )}
      </p>
      {s.wants.length > 0 && (
        <Segmented
          label="What to do here"
          value={side}
          onSet={setSide}
          options={[
            { id: 'take', name: shop ? 'Buy' : 'Take' },
            { id: 'give', name: shop ? 'Sell' : 'Put in' },
          ]}
        />
      )}
      {side === 'take' || !s.wants.length ? (
        <>
          {s.wares.length > 9 && (
            <div class="filterbar">
              <input
                type="search"
                aria-label="Search what is here"
                placeholder={`Search ${s.wares.length} things`}
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
              />
              {kinds.length > 1 && (
                <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
                  <option value="">Everything</option>
                  {kinds.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          <ul class="itemlist wares">
            {wares.map((w) => {
              const i = content?.items[w.item ?? ''];
              const k = Math.max(1, Math.min(n[w.id] ?? 1, w.most));
              const cost = (w.price ?? 0) * k;
              const no =
                w.qty === 0
                  ? 'None left'
                  : !w.most
                    ? 'You’ve had your share'
                    : w.price === undefined
                      ? 'Ask the DM for a price'
                      : cost > has
                        ? 'You can’t pay for it'
                        : '';
              return (
                <li key={w.id}>
                  <div class="grow">
                    <b class="name">{w.name}</b>
                    <small class="block">
                      {[
                        i && itemFact(i),
                        i?.rarity,
                        i?.attunement && 'needs attunement',
                        w.qty !== undefined && w.qty > 0 && `${w.qty} left`,
                        w.most > 0 && w.most < (w.qty ?? 999) && `${w.most} for you`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {no && <small class="block danger">{no}</small>}
                  </div>
                  {shop && w.price !== undefined && <b class="price">{money(w.price)}</b>}
                  <div class="itembtns">
                    {!no && w.most > 1 && (
                      <NumberInput
                        label={`How many of ${w.name}`}
                        min={1}
                        max={w.most}
                        value={k}
                        onSet={(x) => {
                          setN({ ...n, [w.id]: x });
                          setSure('');
                        }}
                      />
                    )}
                    <button
                      class={sure === w.id || !shop ? 'primary' : ''}
                      disabled={!!no || busy}
                      aria-label={`${shop ? 'Buy' : 'Take'} ${w.name}`}
                      onClick={() =>
                        shop && cost && sure !== w.id
                          ? setSure(w.id)
                          : void act(
                              { do: 'take', ware: w.id, n: k },
                              `${v.name} ${shop ? 'bought' : 'took'} ${several(k, w.name)}.`,
                            )
                      }
                    >
                      {!shop ? 'Take' : !cost ? 'Take' : sure === w.id ? `Yes, pay ${money(cost)}` : 'Buy'}
                    </button>
                    {i && (
                      <button
                        class="quiet"
                        aria-expanded={about === w.id}
                        aria-label={`About ${w.name}`}
                        onClick={() => setAbout(about === w.id ? '' : w.id)}
                      >
                        {about === w.id ? 'Close' : 'Details'}
                      </button>
                    )}
                  </div>
                  {about === w.id && i && (
                    <div class="itemmore">
                      <ItemView i={i} content={content!} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {!s.wares.length && <Note>There is nothing here yet.</Note>}
          {s.wares.length > 0 && !wares.length && <Note>Nothing here is called that.</Note>}
        </>
      ) : (
        <ul class="itemlist wares">
          {s.wants.map((w) => {
            const k = Math.max(1, Math.min(n[w.id] ?? 1, w.qty));
            return (
              <li key={w.id}>
                <div class="grow">
                  <b class="name">{w.name}</b>
                  {w.qty > 1 && <small class="block">You have {w.qty}</small>}
                </div>
                {shop && <b class="price">{money(w.price)}</b>}
                <div class="itembtns">
                  {w.qty > 1 && (
                    <NumberInput
                      label={`How many of ${w.name}`}
                      min={1}
                      max={w.qty}
                      value={k}
                      onSet={(x) => {
                        setN({ ...n, [w.id]: x });
                        setSure('');
                      }}
                    />
                  )}
                  <button
                    class={sure === w.id ? 'primary' : ''}
                    disabled={busy}
                    aria-label={`${shop ? 'Sell' : 'Put in'} ${w.name}`}
                    onClick={() =>
                      sure !== w.id
                        ? setSure(w.id)
                        : void act(
                            { do: 'give', entry: w.id, n: k },
                            shop
                              ? `${v.name} sold ${several(k, w.name)} for ${money(w.price * k)}.`
                              : `${v.name} put in ${several(k, w.name)}.`,
                          )
                    }
                  >
                    {sure !== w.id
                      ? shop
                        ? 'Sell'
                        : 'Put in'
                      : shop
                        ? `Yes, for ${money(w.price * k)}`
                        : 'Yes, put it in'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p class="soft">
        <Icon n="info" /> Things go straight into the inventory. If you made a mistake, the DM can take it back.
      </p>
    </Dialog>
  );
}

/** What lies in a chest or a pile on the map. */
export function Chest({
  t,
  edition,
  take,
  onClose,
}: {
  t: { name: string; items?: Loot[] };
  edition: Edition;
  take: (picks: { id: string; n: number }[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const { content } = useLibrary(edition);
  const [n, setN] = useState<Record<string, number>>({});
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const l = t.items ?? [];
  const get = async (picks: { id: string; n: number }[]) => {
    setBusy(true);
    await take(picks);
    setN({});
    setBusy(false);
  };
  return (
    <Dialog title={t.name} onClose={onClose}>
      <ul class="itemlist wares">
        {l.map((x) => {
          const i = content?.items[x.item ?? ''];
          const k = Math.max(1, Math.min(n[x.id] ?? x.qty, x.qty));
          return (
            <li key={x.id}>
              <div class="grow">
                <b class="name">{x.name}</b>
                <small class="block">
                  {[x.qty > 1 && `${x.qty} here`, i && itemFact(i), i?.rarity].filter(Boolean).join(' · ')}
                </small>
              </div>
              <div class="itembtns">
                {x.qty > 1 && (
                  <NumberInput
                    label={`How many of ${x.name}`}
                    min={1}
                    max={x.qty}
                    value={k}
                    onSet={(v) => setN({ ...n, [x.id]: v })}
                  />
                )}
                <button disabled={busy} aria-label={`Take ${x.name}`} onClick={() => void get([{ id: x.id, n: k }])}>
                  Take
                </button>
                {i && (
                  <button
                    class="quiet"
                    aria-expanded={about === x.id}
                    aria-label={`About ${x.name}`}
                    onClick={() => setAbout(about === x.id ? '' : x.id)}
                  >
                    {about === x.id ? 'Close' : 'Details'}
                  </button>
                )}
              </div>
              {about === x.id && i && (
                <div class="itemmore">
                  <ItemView i={i} content={content!} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div class="row between">
        <span class="soft">Things go straight onto the sheet.</span>
        {l.length > 1 && (
          <button class="primary" disabled={busy} onClick={() => void get(l.map((x) => ({ id: x.id, n: x.qty })))}>
            Take all
          </button>
        )}
      </div>
    </Dialog>
  );
}
