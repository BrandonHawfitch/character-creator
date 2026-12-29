/** The lists: classes with their subclasses, spells, monsters, items and the rest. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { describeEffect } from '../../../shared/import/effects.ts';
import { crText } from '../../../shared/monsters.ts';
import { itemFact, weaponTerm } from '../../../shared/terms.ts';
import {
  ABILITY_NAMES,
  type Content,
  type Edition,
  type Feature,
  type Item,
  type Monster,
  type Option,
  type PackList,
  SKILLS,
} from '../../../shared/types.ts';
import { levelName } from '../../choices.tsx';
import { does } from './entry.tsx';
import { matches } from '../../gear.tsx';
import { listName, LISTS } from './index.tsx';
import { Term } from '../../tips.tsx';
import { hue, Icon, Note, Segmented } from '../../ui.tsx';

export type Any = Record<string, any>;

export const sorted = <T extends { name: string }>(l: Record<string, T>) =>
  Object.values(l).sort((a, b) => a.name.localeCompare(b.name));

type At = (...p: string[]) => string;

export interface P {
  content: Content;
  at: At;
  /** says what to list when only one source is wanted */
  has?: (l: PackList, id: string) => boolean;
}
const listed = <T extends { id: string }>(l: T[], list: PackList, has: P['has']) =>
  has ? l.filter((x) => has(list, x.id)) : l;

export function ClassTree({ content, at, has }: P) {
  const subs = listed(sorted(content.subclasses), 'subclasses', has);
  const classes = sorted(content.classes).filter(
    (k) => !has || has('classes', k.id) || subs.some((s) => s.classId === k.id),
  );
  const lost = subs.filter((s) => !content.classes[s.classId]);
  return (
    <>
      <div class="tree">
        {classes.map((k) => {
          const mine = subs.filter((s) => s.classId === k.id);
          return (
            <section key={k.id} style={hue(k.id)} class="treecard">
              <h3>
                <a href={at('classes', k.id)}>{k.name}</a>
              </h3>
              <small>
                d{k.hitDie} hit die{k.spellcasting ? `, casts with ${ABILITY_NAMES[k.spellcasting.ability]}` : ''}
              </small>
              {mine.length ? (
                <ul>
                  {mine.map((s) => (
                    <li key={s.id}>
                      <a href={at('subclasses', s.id)}>{s.name}</a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p class="soft">No subclasses yet</p>
              )}
            </section>
          );
        })}
      </div>
      {!classes.length && <Note>No classes or subclasses from there.</Note>}
      {lost.length > 0 && (
        <Note>These subclasses belong to a class that isn’t in the library: {lost.map((s) => s.name).join(', ')}.</Note>
      )}
    </>
  );
}

export function List({ list, content, at, has, edition, dm }: P & { list: PackList; edition: Edition; dm: boolean }) {
  const [q, setQ] = useState('');
  const all = listed(sorted(content[list] as Record<string, any>), list, has) as Any[];
  const hit = (x: Any) => x.name.toLowerCase().includes(q.trim().toLowerCase());
  const head = (
    <div class="row between">
      <h2>{listName(list, edition)}</h2>
      {dm && (
        <a class="btn" href={`#/workshop/edit/${edition}/${list}/new`}>
          <Icon n="plus" />
          New
        </a>
      )}
    </div>
  );
  if (list === 'classes')
    return (
      <div class="stack">
        {head}
        <ClassTree {...{ content, at, has }} />
      </div>
    );
  if (list === 'spells')
    return (
      <div class="stack">
        {head}
        <Spells {...{ content, at, has }} />
      </div>
    );
  if (list === 'monsters')
    return (
      <div class="stack">
        {head}
        {dm ? <Monsters {...{ content, at, has }} /> : <Note>Only DMs can look up monsters.</Note>}
      </div>
    );
  if (list === 'items')
    return (
      <div class="stack">
        {head}
        <Items {...{ content, at, has }} />
      </div>
    );
  if (list === 'species') {
    const subs = listed(sorted(content.subspecies), 'subspecies', has);
    // a variant from another book is listed under what it belongs to
    const shown = sorted(content.species).filter(
      (s) => !has || has('species', s.id) || subs.some((x) => x.speciesId === s.id),
    );
    return (
      <div class="stack">
        {head}
        <div class="tree">
          {shown.map((s) => (
            <section class="treecard" key={s.id}>
              <h3>
                <a href={at('species', s.id)}>{s.name}</a>
              </h3>
              <small>
                {s.size}, {s.speed} ft
              </small>
              <ul>
                {subs
                  .filter((x) => x.speciesId === s.id)
                  .map((x) => (
                    <li key={x.id}>
                      <a href={at('subspecies', x.id)}>{x.name}</a>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
        {!shown.length && <Note>Nothing from there.</Note>}
      </div>
    );
  }
  const col: Record<string, [string, (x: Any) => ComponentChildren][]> = {
    subclasses: [
      ['Class', (x) => content.classes[x.classId]?.name ?? x.classId],
      ['Features', (x) => x.features.map((f: Feature) => f.name).join(', ')],
      ['Source', (x) => x.source],
    ],
    subspecies: [
      ['Belongs to', (x) => content.species[x.speciesId]?.name ?? x.speciesId],
      ['Traits', (x) => x.features.map((f: Feature) => f.name).join(', ')],
    ],
    backgrounds: [
      ['Skills', (x) => x.skills.map((s: string) => SKILLS[s]?.name ?? s).join(', ')],
      ['Source', (x) => x.source],
    ],
    feats: [
      ['Kind', (x) => (x.category ?? '').replace(/-/g, ' ')],
      ['Requires', (x) => x.prereqText ?? '–'],
      ['Source', (x) => x.source],
    ],
    optionSets: [
      ['Options', (x) => x.options.length],
      [
        'Includes',
        (x) =>
          `${x.options
            .slice(0, 5)
            .map((o: Option) => o.name)
            .join(', ')}${x.options.length > 5 ? '…' : ''}`,
      ],
    ],
    buffs: [['Does', (x) => x.effects.map(describeEffect).join('; ')]],
  };
  const rows = all.filter(hit);
  return (
    <div class="stack">
      {head}
      {all.length > 10 && (
        <input
          type="search"
          placeholder={`Search ${all.length}`}
          aria-label={`Search ${LISTS[list]}`}
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
      )}
      <div class="scroll">
        <table class="data">
          <thead>
            <tr>
              <th>Name</th>
              {col[list].map(([n]) => (
                <th key={n}>{n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <th scope="row">
                  <a href={at(list, x.id)}>{x.name}</a>
                </th>
                {col[list].map(([n, f]) => (
                  <td key={n}>{f(x)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Note>{q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}</Note>}
    </div>
  );
}

const Pick_ = ({
  label,
  v,
  set,
  options,
  all,
}: {
  label: string;
  v: string;
  set: (s: string) => void;
  options: [string, string][];
  all: string;
}) => (
  <select aria-label={label} value={v} onChange={(e) => set(e.currentTarget.value)}>
    <option value="">{all}</option>
    {options.map(([k, n]) => (
      <option key={k} value={k}>
        {n}
      </option>
    ))}
  </select>
);

function More({
  rows,
  children,
  step = 100,
}: {
  rows: number;
  step?: number;
  children: (n: number) => ComponentChildren;
}) {
  const [n, set] = useState(step);
  useEffect(() => set(step), [rows]);
  return (
    <>
      {children(n)}
      {rows > n && (
        <div>
          <button onClick={() => set(n + 200)}>Show more ({rows - n} left)</button>
        </div>
      )}
      {!rows && <Note>Nothing matches those filters.</Note>}
    </>
  );
}

export function Spells({ content, at, has }: P) {
  const [q, setQ] = useState('');
  const [lv, setLv] = useState('');
  const [cl, setCl] = useState('');
  const [sc, setSc] = useState('');
  const [tag, setTag] = useState('');
  const all = useMemo(
    () =>
      listed(Object.values(content.spells), 'spells', has).sort(
        (a, b) => a.level - b.level || a.name.localeCompare(b.name),
      ),
    [content, has],
  );
  const rows = all.filter(
    (s) =>
      s.name.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!lv || s.level === Number(lv)) &&
      (!cl || s.classes.includes(cl)) &&
      (!sc || s.school === sc) &&
      (!tag || (tag === 'ritual' ? s.ritual : tag === 'conc' ? s.concentration : !s.concentration)),
  );
  return (
    <>
      <div class="filterbar">
        <input
          type="search"
          placeholder={`Search ${all.length} spells`}
          aria-label="Search spells"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        <Pick_
          label="Level"
          all="Any level"
          v={lv}
          set={setLv}
          options={Array.from({ length: 10 }, (_, i) => [String(i), levelName(i)])}
        />
        <Pick_
          label="Class"
          all="Any class"
          v={cl}
          set={setCl}
          options={sorted(content.classes)
            .filter((k) => k.spellcasting)
            .map((k) => [k.id, k.name])}
        />
        <Pick_
          label="School"
          all="Any school"
          v={sc}
          set={setSc}
          options={[...new Set(all.map((s) => s.school))].sort().map((x) => [x, x])}
        />
        <Pick_
          label="Kind"
          all="Any kind"
          v={tag}
          set={setTag}
          options={[
            ['ritual', 'Rituals'],
            ['conc', 'Concentration'],
            ['free', 'No concentration'],
          ]}
        />
      </div>
      <More rows={rows.length}>
        {(n) => (
          <div class="scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>Spell</th>
                  <th>Level</th>
                  <th>School</th>
                  <th>Time</th>
                  <th>Range</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, n).map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      <a href={at('spells', s.id)}>{s.name}</a>
                      {s.concentration && <abbr data-tip="concentration">C</abbr>}
                      {s.ritual && <abbr data-tip="ritual">R</abbr>}
                    </th>
                    <td>{s.level || 'Cantrip'}</td>
                    <td>{s.school}</td>
                    <td>{s.time.replace(/,.*/, '')}</td>
                    <td>{s.range}</td>
                    <td>{s.duration.replace(/^Concentration, /i, '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </More>
    </>
  );
}

export function Monsters({ content, at, has }: P) {
  const [q, setQ] = useState('');
  const [cr, setCr] = useState('');
  const [ty, setTy] = useState('');
  const all = useMemo(() => listed(sorted(content.monsters), 'monsters', has), [content, has]);
  const kind = (m: Monster) => m.type.replace(/ \(.*/, '');
  const rows = all.filter(
    (m) =>
      `${m.name} ${m.type}`.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!cr || m.cr === Number(cr)) &&
      (!ty || kind(m) === ty),
  );
  return (
    <>
      <div class="filterbar">
        <input
          type="search"
          placeholder={`Search ${all.length} monsters`}
          aria-label="Search monsters"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        <Pick_
          label="Challenge"
          all="Any challenge"
          v={cr}
          set={setCr}
          options={[...new Set(all.map((m) => m.cr))].sort((a, b) => a - b).map((c) => [String(c), `CR ${crText(c)}`])}
        />
        <Pick_
          label="Type"
          all="Any type"
          v={ty}
          set={setTy}
          options={[...new Set(all.map(kind))]
            .filter(Boolean)
            .sort()
            .map((x) => [x, x])}
        />
      </div>
      <More rows={rows.length}>
        {(n) => (
          <div class="scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>Monster</th>
                  <th>CR</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>AC</th>
                  <th>HP</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, n).map((m) => (
                  <tr key={m.id}>
                    <th scope="row">
                      <a href={at('monsters', m.id)}>{m.name}</a>
                    </th>
                    <td>{crText(m.cr)}</td>
                    <td>{m.type}</td>
                    <td>{m.size}</td>
                    <td>{m.ac}</td>
                    <td>{m.hp}</td>
                    <td>{m.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </More>
    </>
  );
}

const KINDS = [
  { id: 'weapon', name: 'Weapons' },
  { id: 'armor', name: 'Armor' },
  { id: 'magic', name: 'Magic items' },
  { id: 'gear', name: 'Other gear' },
] as const;
const sortOf = (i: Item) => (i.kind === 'magic' ? 'magic' : i.kind === 'shield' ? 'armor' : i.kind);

function Items({ content, at, has }: P) {
  const [q, setQ] = useState('');
  const [chosen, setKind] = useState<'weapon' | 'armor' | 'magic' | 'gear'>('weapon');
  const [ra, setRa] = useState('');
  const [cat, setCat] = useState('');
  const all = useMemo(() => listed(sorted(content.items), 'items', has), [content, has]);
  const kinds = KINDS.filter((k) => all.some((i) => sortOf(i) === k.id));
  // one source may only have magic items
  const kind = kinds.some((k) => k.id === chosen) ? chosen : (kinds[0]?.id ?? 'weapon');
  // a search looks everywhere, so nobody has to know which tab a thing is under
  const here = q.trim()
    ? all.filter((i) => matches(i, q))
    : all.filter(
        (i) =>
          sortOf(i) === kind &&
          (!ra || kind !== 'magic' || (i.rarity ?? '').toLowerCase().includes(ra)) &&
          (!cat || i.category === cat),
      );
  const cats = [
    ...new Set(
      all
        .filter((i) => sortOf(i) === kind)
        .map((i) => i.category)
        .filter(Boolean),
    ),
  ].sort() as string[];
  const w = kind === 'weapon' && !q.trim();
  const a = kind === 'armor' && !q.trim();
  const m = kind === 'magic' && !q.trim();
  return (
    <>
      {kinds.length > 1 && (
        <div class="row">
          <Segmented
            label="Kind"
            value={kind}
            onSet={(k) => {
              setKind(k);
              setCat('');
              setQ('');
            }}
            options={kinds}
          />
        </div>
      )}
      <div class="filterbar">
        <input
          type="search"
          placeholder={`Search all ${all.length} items`}
          aria-label="Search items"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        {!q.trim() && cats.length > 1 && (
          <Pick_ label="Category" all="Any category" v={cat} set={setCat} options={cats.map((c) => [c, c])} />
        )}
        {m && (
          <Pick_
            label="Rarity"
            all="Any rarity"
            v={ra}
            set={setRa}
            options={['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].map((r) => [
              r,
              r[0].toUpperCase() + r.slice(1),
            ])}
          />
        )}
      </div>
      <More rows={here.length}>
        {(n) => (
          <div class="scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>Item</th>
                  {w ? (
                    <>
                      <th>Damage</th>
                      <th>Properties</th>
                      <th>Kind</th>
                      <th>Cost</th>
                    </>
                  ) : a ? (
                    <>
                      <th>AC</th>
                      <th>Kind</th>
                      <th>Strength</th>
                      <th>Stealth</th>
                      <th>Cost</th>
                    </>
                  ) : m ? (
                    <>
                      <th>Rarity</th>
                      <th>Kind</th>
                      <th>Attunement</th>
                      <th>In play</th>
                    </>
                  ) : (
                    <>
                      <th>Kind</th>
                      <th>Cost</th>
                      <th>Weight</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {here.slice(0, n).map((i) => (
                  <tr key={i.id}>
                    <th scope="row">
                      <a href={at('items', i.id)}>{i.name}</a>
                    </th>
                    {w ? (
                      <>
                        <td>
                          {i.weapon?.dice} {i.weapon?.type}
                        </td>
                        <td>
                          {i.weapon?.properties.length || i.weapon?.mastery ? (
                            <span class="termline">
                              {[...i.weapon.properties, ...(i.weapon.mastery ? [i.weapon.mastery] : [])].map((x) => (
                                <Term key={x} tip={weaponTerm(x, content.edition)}>
                                  {x === i.weapon?.mastery ? `${x} mastery` : x}
                                </Term>
                              ))}
                            </span>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td>
                          {i.weapon?.martial ? 'Martial' : 'Simple'} {i.weapon?.ranged ? 'ranged' : 'melee'}
                        </td>
                        <td>{i.cost ?? '–'}</td>
                      </>
                    ) : a ? (
                      <>
                        <td>{i.armor ? itemFact(i).slice(3) : '+2'}</td>
                        <td>{i.armor ? i.armor.kind[0].toUpperCase() + i.armor.kind.slice(1) : 'Shield'}</td>
                        <td>{i.armor?.strength ?? '–'}</td>
                        <td>{i.armor?.stealthDis ? 'Disadvantage' : '–'}</td>
                        <td>{i.cost ?? '–'}</td>
                      </>
                    ) : m ? (
                      <>
                        <td>{i.rarity}</td>
                        <td>{i.category}</td>
                        <td>{i.attunement ? (i.attuneText ? `by ${i.attuneText}` : 'Yes') : '–'}</td>
                        <td>{does(i) ? 'Applied' : 'Text'}</td>
                      </>
                    ) : (
                      <>
                        <td>{i.kind === 'magic' ? `Magic, ${i.rarity ?? ''}` : i.category}</td>
                        <td>{i.cost ?? '–'}</td>
                        <td>{i.weight ? `${i.weight} lb` : '–'}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </More>
    </>
  );
}
