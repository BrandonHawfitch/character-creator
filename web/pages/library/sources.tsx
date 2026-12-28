/** The library by where things come from: every book and pack, how much is in it and what looks unfinished. */
import { useMemo, useState } from 'preact/hooks';
import { faults } from '../../../shared/quality.ts';
import type { Origin } from '../../../shared/sources.ts';
import { type Content, type Edition, type Pack, PACK_LISTS, type PackList } from '../../../shared/types.ts';
import { Icon, Note, Segmented } from '../../ui.tsx';
import { listName } from './index.tsx';
import type { Any, P } from './lists.tsx';

export type From = (l: PackList, id: string) => Origin;
/** `pack:<id>` or `book:<name>` */
export type SourceKey = string;
export const isFrom = (o: Origin, k: SourceKey) =>
  !k || (k.startsWith('pack:') ? o.packs.includes(k.slice(5)) : o.books.includes(k.slice(5)));

interface Row {
  l: PackList;
  e: Any;
  o: Origin;
  /** only looked for when a DM looks at the sources */
  readonly bad: string[];
}
/** Everything in the library with its origin and what is wrong with it. Worked out once for each version of it. */
const known = new WeakMap<Content, Row[]>();
function everything(content: Content, from: From): Row[] {
  let all = known.get(content);
  if (!all) {
    all = PACK_LISTS.flatMap((l) =>
      Object.values(content[l] as Record<string, Any>).map((e): Row => {
        let bad: string[] | undefined;
        return {
          l,
          e,
          o: from(l, e.id),
          get bad() {
            return (bad ??= faults(l, e, content));
          },
        };
      }),
    );
    known.set(content, all);
  }
  return all;
}

/** Narrows every list of the library to one book or pack. */
export function SourcePick({
  content,
  packs,
  from,
  dm,
  v,
  set,
}: {
  content: Content;
  packs: Pack[];
  from: From;
  dm: boolean;
  v: SourceKey;
  set: (k: SourceKey) => void;
}) {
  const [books, own] = useMemo(() => {
    const b = new Set<string>();
    const p = new Set<string>();
    for (const r of everything(content, from)) {
      if (!dm && r.l === 'monsters') continue;
      r.o.books.forEach((x) => b.add(x));
      r.o.packs.forEach((x) => p.add(x));
    }
    const named = packs.filter((x) => p.has(x.id) && !b.has(x.name));
    return [[...b].sort((x, y) => x.localeCompare(y)), named.sort((x, y) => x.name.localeCompare(y.name))];
  }, [content, packs, dm]);
  if (books.length + own.length < 2) return null;
  return (
    <select
      class="sourcepick"
      aria-label="Show only what is from"
      value={v}
      onChange={(e) => set(e.currentTarget.value)}
    >
      <option value="">From any source</option>
      <optgroup label="Books">
        {books.map((b) => (
          <option key={b} value={`book:${b}`}>
            {b}
          </option>
        ))}
      </optgroup>
      {own.length > 0 && (
        <optgroup label="Packs">
          {own.map((p) => (
            <option key={p.id} value={`pack:${p.id}`}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export interface Group {
  key: SourceKey;
  name: string;
  note?: string;
  rows: Row[];
  bad: number;
}
/** The books or the packs, by name; the built-in rules first. */
export function groups(content: Content, packs: Pack[], from: From, by: 'book' | 'pack', dm: boolean): Group[] {
  const m = new Map<string, Row[]>();
  for (const r of everything(content, from)) {
    if (!dm && r.l === 'monsters') continue;
    for (const k of by === 'pack' ? r.o.packs : r.o.books) m.set(k, [...(m.get(k) ?? []), r]);
  }
  const pack = new Map(packs.map((p) => [p.id, p]));
  const first = (n: string) => (n.startsWith('SRD') ? 0 : 1);
  return [...m]
    .map(([k, rows]) => ({
      key: `${by}:${k}`,
      name: by === 'pack' ? (pack.get(k)?.name ?? k) : k,
      note:
        by === 'pack'
          ? pack.get(k)?.synced
            ? 'Synced book'
            : k.startsWith('srd')
              ? 'Built in'
              : undefined
          : undefined,
      rows,
      bad: dm ? rows.filter((r) => r.bad.length).length : 0,
    }))
    .sort((a, b) => first(a.name) - first(b.name) || a.name.localeCompare(b.name));
}
const ONE: Record<string, string> = {
  classes: 'class',
  subclasses: 'subclass',
  species: 'species',
  subspecies: 'subspecies',
};
const what = (rows: Row[], edition: Edition) =>
  PACK_LISTS.map((l) => [l, rows.filter((r) => r.l === l).length] as const)
    .filter(([, n]) => n)
    .map(([l, n]) => {
      const many = l === 'items' ? 'items' : listName(l, edition).toLowerCase();
      return `${n} ${n === 1 ? (ONE[many] ?? many.replace(/s$/, '')) : many}`;
    })
    .join(', ');

export function Sources({
  content,
  packs,
  from,
  at,
  dm,
  edition,
}: P & { packs: Pack[]; from: From; dm: boolean; edition: Edition }) {
  const [by, setBy] = useState<'book' | 'pack'>('book');
  const [sort, setSort] = useState<'name' | 'size' | 'bad'>('name');
  const list = useMemo(() => groups(content, packs, from, by, dm), [content, packs, by, dm]);
  const shown = [...list].sort((a, b) =>
    sort === 'size'
      ? b.rows.length - a.rows.length
      : sort === 'bad'
        ? b.bad - a.bad || b.rows.length - a.rows.length
        : 0,
  );
  return (
    <div class="stack">
      <h2>By source</h2>
      <div class="row">
        <Segmented
          label="Group by"
          value={by}
          onSet={setBy}
          options={[
            { id: 'book', name: 'Books', tip: 'The book each entry says it is from' },
            {
              id: 'pack',
              name: 'Packs',
              tip: 'The files they were added with: what you import, sync or make yourself',
            },
          ]}
        />
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.currentTarget.value as typeof sort)}>
          <option value="name">Sort by name</option>
          <option value="size">Largest first</option>
          {dm && <option value="bad">Most to check first</option>}
        </select>
      </div>
      <ul class="sources">
        {shown.map((g) => (
          <li key={g.key}>
            <a href={at('sources', g.key)}>
              <span class="grow">
                <b>{g.name}</b>
                {g.note && <small> {g.note}</small>}
                <small class="block">{what(g.rows, edition)}</small>
              </span>
              {dm && (g.bad ? <span class="chip fake warn">{g.bad} to check</span> : <Whole />)}
            </a>
          </li>
        ))}
      </ul>
      {dm && (
        <p class="soft">
          “To check” means something seems to be missing: a description, a table the text mentions, or a spell that
          isn’t in the library. It’s a hint, not proof that the rest is right.
        </p>
      )}
    </div>
  );
}
const Whole = () => (
  <span class="soft whole">
    <Icon n="check" /> Looks complete
  </span>
);

/** Everything from one book or pack, by kind. */
export function Source({
  content,
  packs,
  from,
  at,
  dm,
  edition,
  id,
}: P & { packs: Pack[]; from: From; dm: boolean; edition: Edition; id: SourceKey }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(false);
  const g = useMemo(
    () => groups(content, packs, from, id.startsWith('pack:') ? 'pack' : 'book', dm).find((x) => x.key === id),
    [content, packs, id, dm],
  );
  const head = (
    <p class="crumbs">
      <a href={at('sources')}>By source</a>
    </p>
  );
  if (!g)
    return (
      <div class="stack">
        {head}
        <Note>Nothing in the {edition} library is from there any more.</Note>
      </div>
    );
  const word = q.trim().toLowerCase();
  const rows = g.rows
    .filter((r) => (!only || r.bad.length) && r.e.name.toLowerCase().includes(word))
    .sort((a, b) => a.e.name.localeCompare(b.e.name));
  const belongs = (r: Row) =>
    r.l === 'subclasses'
      ? content.classes[r.e.classId]?.name
      : r.l === 'subspecies'
        ? content.species[r.e.speciesId]?.name
        : r.l === 'spells'
          ? r.e.level
            ? `level ${r.e.level}`
            : 'cantrip'
          : undefined;
  return (
    <div class="stack">
      {head}
      <div>
        <h2 class="big">{g.name}</h2>
        <p class="soft">{what(g.rows, edition)}</p>
      </div>
      {dm && !g.bad && (
        <p>
          <Whole />
        </p>
      )}
      <div class="filterbar">
        <input
          type="search"
          placeholder={`Search these ${g.rows.length}`}
          aria-label="Search this source"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        {dm && g.bad > 0 && (
          <label class="check">
            <input type="checkbox" checked={only} onChange={() => setOnly(!only)} />
            <span>Only the {g.bad} to check</span>
          </label>
        )}
      </div>
      {PACK_LISTS.map((l) => {
        const mine = rows.filter((r) => r.l === l);
        if (!mine.length) return null;
        return (
          <details
            class="panel fromlist"
            key={l + (word || only ? ' found' : '')}
            open={!!word || only || mine.length <= 40}
          >
            <summary>
              <b>{listName(l, edition)}</b> <small>{mine.length}</small>
            </summary>
            <ul>
              {mine.map((r) => (
                <li key={r.e.id}>
                  <a href={at(l, r.e.id)}>{r.e.name}</a>
                  {belongs(r) && <small> {belongs(r)}</small>}
                  {dm && r.bad.length > 0 && (
                    <small class="block flagged">
                      <Icon n="warn" /> {r.bad.join('. ')}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      {!rows.length && <Note>Nothing matches.</Note>}
    </div>
  );
}
