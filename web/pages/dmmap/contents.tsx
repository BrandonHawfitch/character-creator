/** What lies in a chest or a pile on the map, and which shop stands there. */
import { useState } from 'preact/hooks';
import { type Loot, money, type Supply } from '../../../shared/supplies.ts';
import type { Edition } from '../../../shared/types.ts';
import { uid } from '../../../shared/util.ts';
import { api } from '../../api.ts';
import { useFresh } from '../../live.ts';
import { useLibrary } from '../../offer.tsx';
import { ItemShelf } from '../../shelf.tsx';
import { Field, Icon, Note, NumberInput } from '../../ui.tsx';

export function Contents({
  name,
  edition,
  v,
  onSet,
}: {
  name: string;
  edition: Edition;
  v: Loot[];
  onSet: (l: Loot[]) => void;
}) {
  const { content, error } = useLibrary(edition);
  const [adding, setAdding] = useState(false);
  const [gold, setGold] = useState('');
  const cp = Math.round(Number(gold.replace(',', '.')) * 100);
  const full = v.length >= 60;
  return (
    <fieldset class="stack tight">
      <legend>What is in it</legend>
      {error && <Note bad>{error}</Note>}
      {v.length > 0 && (
        <ul class="stalls">
          {v.map((l) => (
            <li key={l.id}>
              <span class="grow">{l.name}</span>
              {!l.cp && (
                <NumberInput
                  label={`How many of ${l.name}`}
                  min={1}
                  max={999}
                  value={l.qty}
                  onSet={(qty) => onSet(v.map((x) => (x === l ? { ...x, qty } : x)))}
                />
              )}
              <button class="iconbtn" aria-label={`Take out ${l.name}`} onClick={() => onSet(v.filter((x) => x !== l))}>
                <Icon n="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="row">
        <button disabled={!content || full} onClick={() => setAdding(true)}>
          <Icon n="plus" />
          Add items
        </button>
        <form
          class="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!(cp > 0 && cp <= 100_000_000) || full) return;
            onSet([...v, { id: uid(), name: money(cp), qty: 1, cp }]);
            setGold('');
          }}
        >
          <input
            class="num price"
            inputMode="decimal"
            aria-label="Coins to add, in gold"
            placeholder="gold"
            value={gold}
            onInput={(e) => setGold(e.currentTarget.value)}
          />
          <button disabled={!(cp > 0) || full}>Add coins</button>
        </form>
      </div>
      {adding && content && (
        <ItemShelf
          title={`Put into ${name}`}
          content={content}
          has={v.flatMap((l) => l.item ?? [])}
          onClose={() => setAdding(false)}
          onAdd={async (l) => onSet([...v, ...l.map((x) => ({ ...x, qty: 1 }))].slice(0, 60))}
        />
      )}
    </fieldset>
  );
}

export function WhichShop({ edition, v, onSet }: { edition: Edition; v: string; onSet: (s: Supply) => void }) {
  const f = useFresh<Supply[]>(
    () => api('GET', 'supplies'),
    (w) => w === 'supplies',
  );
  const list = (f.v ?? []).filter((s) => s.edition === edition);
  const cur = list.find((s) => s.id === v);
  if (f.v && !list.length)
    return (
      <Note>
        There are no shops or supplies yet. <a href="#/dm/supplies">Make one under Shops</a>, then come back.
      </Note>
    );
  return (
    <>
      <Field label="Which one">
        <select
          value={cur ? v : ''}
          onChange={(e) => {
            const s = list.find((x) => x.id === e.currentTarget.value);
            if (s) onSet(s);
          }}
        >
          {!cur && <option value="">Pick one…</option>}
          {list.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      {cur && (
        <p class="soft">
          {!cur.open
            ? 'It’s closed, so nobody can use it yet. '
            : cur.here
              ? 'Open to whoever stands beside it. '
              : 'Open everywhere, not only from here. '}
          <a href={`#/dm/supplies/${cur.id}`}>Change it</a>
        </p>
      )}
    </>
  );
}
