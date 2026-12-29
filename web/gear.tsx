/** Items with everything you need to choose between them: numbers, what each word means, and what they do for you. */
import { useMemo, useState } from 'preact/hooks';
import { lacks } from '../shared/engine.ts';
import { groupOf, tryOn } from '../shared/gear.ts';
import { itemFact, itemTerms, weaponTerm } from '../shared/terms.ts';
import type { Edition, Item } from '../shared/types.ts';
import { ItemView } from './pages/library/entry.tsx';
import { Term } from './tips.tsx';
import { Dialog, Icon, Note, useChar } from './ui.tsx';

export const GROUPS = [
  'Weapons',
  'Armor and shields',
  'Magic items',
  'Potions and scrolls',
  'Ammunition',
  'Gear',
  'Your own',
];

/** "Heavy · Two-handed · Martial", each with its meaning on hover, focus or a tap. */
export const TermLine = ({ i, edition }: { i: Item; edition: Edition }) => {
  const terms = itemTerms(i, edition);
  return terms.length ? (
    <span class="termline">
      {terms.map((t) => (
        <Term key={t.name} tip={t.text}>
          {t.name}
        </Term>
      ))}
    </span>
  ) : null;
};

/** The numbers and words of an item, for a card or a row. */
export function ItemFacts({ i, you, untrained }: { i: Item; you?: string; untrained?: string }) {
  const { content } = useChar();
  const fact = itemFact(i);
  return (
    <span class="itemfacts">
      {fact && <b class="fact">{fact}</b>}
      <TermLine i={i} edition={content.edition} />
      <small>
        {[
          !i.weapon && !i.armor && i.kind !== 'shield' && (i.rarity ? `${i.rarity} ${i.category ?? ''}` : i.category),
          i.weapon && (i.weapon.ranged ? 'Ranged' : 'Melee'),
          i.weapon?.range,
          i.cost,
          i.weight ? `${i.weight} lb` : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {you && <small class="you">For you: {you}</small>}
      {untrained && <small class="danger">You aren’t trained with {untrained}</small>}
    </span>
  );
}

/** A round i that opens everything about one item. */
export function AboutItem({ i }: { i: Item }) {
  const { content } = useChar();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        class="iconbtn"
        aria-label={`About ${i.name}`}
        data-tip="Everything about it"
        onClick={() => setOpen(true)}
      >
        <Icon n="info" />
      </button>
      {open && (
        <Dialog wide title={i.name} onClose={() => setOpen(false)}>
          <ItemView i={i} content={content} />
        </Dialog>
      )}
    </>
  );
}

/** By name, or by the words for what kind of thing it is. */
export const matches = (i: Item, q: string) => {
  const w = q.trim().toLowerCase();
  return i.name.toLowerCase().includes(w) || !!i.category?.toLowerCase().includes(w);
};
/** Names that start like the search come first, then those with a word that does. */
export const closest = (q: string) => {
  const w = q.trim().toLowerCase();
  const far = (i: Item) => {
    const n = i.name.toLowerCase();
    return n.startsWith(w) ? 0 : n.includes(` ${w}`) ? 1 : n.includes(w) ? 2 : 3;
  };
  return (a: Item, b: Item) => far(a) - far(b) || a.name.localeCompare(b.name);
};

const PROPS = /^(ammunition|finesse|heavy|light|loading|reach|thrown|two-handed|versatile)/i;
const SHOWN = 60;

/** Search, narrow by what a weapon can do, compare, and take one. */
export function ItemBrowser({
  items,
  onPick,
  verb,
  own,
}: {
  items: Item[];
  onPick: (i: Item) => void;
  verb: string;
  /** lets something be added that isn't in the library */
  own?: (name: string) => void;
}) {
  const { c, content, sheet } = useChar();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [fits, setFits] = useState(false);
  const [prop, setProp] = useState('');
  const [open, setOpen] = useState('');
  const kinds = useMemo(() => GROUPS.filter((g) => items.some((i) => groupOf(i) === g)), [items]);
  const need = (i: Item) => lacks({ id: '', qty: 1 }, i, sheet);
  const some = useMemo(() => items.some((i) => need(i)) && items.some((i) => !need(i)), [items, sheet]);
  const has = (i: Item, p: string) => !!i.weapon?.properties.some((x) => x.toLowerCase().startsWith(p.toLowerCase()));
  const weapons = (kinds.length === 1 ? kinds[0] : kind) === 'Weapons';
  const props = useMemo(
    () =>
      [...new Set(items.flatMap((i) => i.weapon?.properties ?? []).map((p) => PROPS.exec(p)?.[0] ?? ''))]
        .filter(Boolean)
        .sort(),
    [items],
  );
  const list = useMemo(
    () =>
      items
        .filter(
          (i) =>
            (!kind || groupOf(i) === kind) &&
            (!fits || !need(i)) &&
            (!weapons || !prop || has(i, prop)) &&
            matches(i, q),
        )
        .sort(closest(q)),
    [items, sheet, q, kind, fits, prop, weapons],
  );
  const shown = list.slice(0, SHOWN);
  const you = useMemo(() => tryOn(c, content, shown), [c, content, list]);
  return (
    <>
      <div class="filterbar">
        <input
          type="search"
          autoFocus
          placeholder={own ? 'Search, or type anything' : 'Search'}
          aria-label="Item name"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        {kinds.length > 1 && (
          <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
            <option value="">All kinds</option>
            {kinds.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        {some && (
          <label class="check">
            <input type="checkbox" checked={fits} onChange={() => setFits(!fits)} />
            Only what I’m trained with
          </label>
        )}
      </div>
      {weapons && props.length > 1 && (
        <div class="stack tight">
          <div class="chips" role="group" aria-label="Show weapons that are">
            {props.map((p) => (
              <button
                type="button"
                key={p}
                class="chip"
                aria-pressed={prop === p}
                onClick={() => setProp(prop === p ? '' : p)}
              >
                {p}
              </button>
            ))}
          </div>
          <p class="soft meaning" aria-live="polite">
            {prop ? (
              <>
                <b>{prop}:</b> {weaponTerm(prop, content.edition)}
              </>
            ) : (
              'Press a word to see what it means and which weapons have it.'
            )}
          </p>
        </div>
      )}
      {own && q.trim() && (
        <div>
          <button
            type="button"
            onClick={() => {
              own(q.trim());
              setQ('');
            }}
          >
            <Icon n="plus" />
            Add “{q.trim()}” as your own item
          </button>
        </div>
      )}
      <ul class="itemlist">
        {shown.map((i) => (
          <li key={i.id}>
            <div class="grow">
              <b class="name">{i.name}</b>
              <ItemFacts i={i} you={you[i.id]} untrained={need(i)} />
            </div>
            <div class="itembtns">
              <button type="button" class="primary" onClick={() => onPick(i)} aria-label={`${verb} ${i.name}`}>
                {verb}
              </button>
              <button
                type="button"
                class="quiet"
                aria-expanded={open === i.id}
                aria-label={`About ${i.name}`}
                onClick={() => setOpen(open === i.id ? '' : i.id)}
              >
                {open === i.id ? 'Close' : 'Details'}
              </button>
            </div>
            {open === i.id && (
              <div class="itemmore">
                <ItemView i={i} content={content} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.length > SHOWN && <Note>{list.length - SHOWN} more. Type to narrow the list.</Note>}
      {!list.length && <Note>Nothing matches.</Note>}
    </>
  );
}
