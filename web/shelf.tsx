/** A dialog over the library’s items, for filling a shop, a supply or a chest. */
import { useMemo, useState } from 'preact/hooks';
import { groupOf } from '../shared/gear.ts';
import { money, valueOf, type Ware } from '../shared/supplies.ts';
import type { Content, Item } from '../shared/types.ts';
import { uid } from '../shared/util.ts';
import { closest, GROUPS, matches } from './gear.tsx';
import { Dialog, Icon, Note } from './ui.tsx';

const MOST = 400;
/** The library, to put things from it somewhere, one by one or a whole shelf at once. */
export function ItemShelf({
  title,
  content,
  has,
  prices,
  onAdd,
  onClose,
}: {
  title: string;
  content: Content;
  /** what is there already, by item */ has: string[];
  prices?: boolean;
  onAdd: (l: Pick<Ware, 'id' | 'item' | 'name'>[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [rare, setRare] = useState('');
  const items = useMemo(() => Object.values(content.items), [content]);
  const rarities = useMemo(
    () => ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary'].filter((r) => items.some((i) => i.rarity === r)),
    [items],
  );
  const inIt = new Set(has);
  const found = items
    .filter(
      (i) =>
        (!kind || groupOf(i) === kind) &&
        (!rare || (rare === 'plain' ? !i.rarity : i.rarity === rare)) &&
        (!q.trim() || matches(i, q)),
    )
    .sort(closest(q));
  const rest = found.filter((i) => !inIt.has(i.id));
  const make = (i: Item) => ({ id: uid(), item: i.id, name: i.name.slice(0, 200) });
  return (
    <Dialog wide title={title} onClose={onClose}>
      <div class="filterbar">
        <input
          type="search"
          autoFocus
          aria-label="Item name"
          placeholder="Search, or type anything"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
          <option value="">All kinds</option>
          {GROUPS.filter((g) => items.some((i) => groupOf(i) === g)).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select aria-label="Rarity" value={rare} onChange={(e) => setRare(e.currentTarget.value)}>
          <option value="">Any rarity</option>
          <option value="plain">Not magic</option>
          {rarities.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      <div class="row">
        {rest.length > 1 && (q.trim() || kind || rare) && (
          <button disabled={has.length + rest.length > MOST} onClick={() => void onAdd(rest.map(make))}>
            <Icon n="plus" />
            Add all {rest.length}
          </button>
        )}
        {q.trim() && !found.some((i) => i.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button onClick={() => void onAdd([{ id: uid(), name: q.trim().slice(0, 200) }]).then(() => setQ(''))}>
            <Icon n="plus" />
            Add “{q.trim()}” as something of your own
          </button>
        )}
      </div>
      <ul class="itemlist">
        {found.slice(0, 60).map((i) => {
          const v = valueOf(i);
          return (
            <li key={i.id}>
              <div class="grow">
                <b class="name">{i.name}</b>
                <small class="block">
                  {[i.rarity, i.category, prices && (v === undefined ? 'no usual price' : money(v))]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <button disabled={inIt.has(i.id)} aria-label={`Add ${i.name}`} onClick={() => void onAdd([make(i)])}>
                {inIt.has(i.id) ? 'Added' : 'Add'}
              </button>
            </li>
          );
        })}
      </ul>
      {found.length > 60 && <Note>{found.length - 60} more. Type to narrow the list.</Note>}
      {!found.length && <Note>Nothing in the library is called that.</Note>}
    </Dialog>
  );
}
