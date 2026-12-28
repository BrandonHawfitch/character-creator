/** Adding monsters, characters and others to a fight. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Person } from '../../../shared/fight/index.ts';
import { crText } from '../../../shared/monsters.ts';
import type { Content, Monster } from '../../../shared/types.ts';
import { api, loadContent } from '../../api.ts';
import { FromParts } from './kit.tsx';
import type { Do, Full } from './parts.tsx';
import { PlayedBy } from './runs.tsx';

import { StatBlock } from '../../statblock.tsx';
import { Dialog, errorText, Field, Icon, Note, NumberInput, Segmented, useApp } from '../../ui.tsx';

export function Add({ full, act, onClose }: { full: Full; act: Do; onClose: () => void }) {
  const { say, profiles } = useApp();
  const { e, settings } = full;
  const [tab, setTab] = useState<'monsters' | 'party' | 'quick' | 'parts' | 'saved'>('monsters');
  const [content, setContent] = useState<Content | null>(null);
  const [q, setQ] = useState('');
  const [cr, setCr] = useState('');
  const [type, setType] = useState('');
  const [n, setN] = useState(40);
  const [qty, setQty] = useState(1);
  const [hp, setHp] = useState<'average' | 'rolled' | 'max' | 'minion'>(settings.hpFrom);
  const [hidden, setHidden] = useState(false);
  const [ally, setAlly] = useState(false);
  const [reserve, setReserve] = useState(false);
  const [by, setBy] = useState<string[]>([]);
  const [look, setLook] = useState<Monster | null>(null);
  const [party, setParty] = useState<{ people: Person[]; away: string[] } | null>(null);
  const [on, setOn] = useState<string[]>([]);
  const [saved, setSaved] = useState<{ id: string; name: string; edition: string; who: string[] }[] | null>(null);
  const [quick, setQuick] = useState({
    name: '',
    hp: '10',
    ac: '10',
    init: '0',
    side: 'foe' as 'foe' | 'ally',
    exact: false,
  });
  const place = quick.name.trim() || 'Lair';
  useEffect(() => {
    void loadContent(e.edition).then(
      (x) => setContent(x.content),
      (x) => say(errorText(x), true),
    );
    void api('GET', 'party').then(
      (x) => {
        setParty(x);
        setOn(
          x.people
            .filter(
              (p: Person) =>
                p.edition === e.edition && !x.away.includes(p.id) && !e.combatants.some((c) => c.character === p.id),
            )
            .map((p: Person) => p.id),
        );
      },
      (x) => say(errorText(x), true),
    );
    void api('GET', 'fights').then(setSaved, () => setSaved([]));
  }, []);
  const all = useMemo(
    () => Object.values(content?.monsters ?? {}).sort((a, b) => a.name.localeCompare(b.name)),
    [content],
  );
  const crs = [...new Set(all.map((m) => m.cr))].sort((a, b) => a - b);
  const types = [...new Set(all.map((m) => m.type.replace(/ \(.*/, '')))].filter(Boolean).sort();
  const s = q.trim().toLowerCase();
  const rows = all
    .filter(
      (m) =>
        (!s || m.name.toLowerCase().includes(s) || m.type.toLowerCase().includes(s)) &&
        (!cr || m.cr === Number(cr)) &&
        (!type || m.type.startsWith(type)),
    )
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(s)) - Number(a.name.toLowerCase().startsWith(s)));
  useEffect(() => setN(40), [q, cr, type]);
  const add = async (m: Monster) => {
    if (
      await act({
        do: 'add-monsters',
        block: m,
        qty,
        hp,
        ...(hidden ? { hidden } : {}),
        ...(reserve ? { reserve } : {}),
        ...(by.length ? { players: by } : {}),
        side: ally ? 'ally' : 'foe',
      })
    ) {
      const who = profiles.filter((p) => by.includes(p.id)).map((p) => p.name);
      say(
        `Added ${qty > 1 ? `${qty} × ` : ''}${m.name}${who.length ? `, played by ${who.join(' and ')}` : ''}${reserve ? ', in reserve' : ''}.`,
      );
      // the next one is probably somebody else's
      setBy([]);
    }
  };
  const people = party?.people.filter((p) => p.edition === e.edition) ?? [];
  return (
    <Dialog wide title="Add combatants" onClose={onClose}>
      <Segmented
        label="From"
        value={tab}
        onSet={setTab}
        options={[
          { id: 'monsters', name: 'Monsters' },
          { id: 'party', name: 'Characters' },
          { id: 'quick', name: 'Quick' },
          {
            id: 'parts',
            name: 'From parts',
            tip: 'Put a creature together from a parts list, and hand it to a player',
          },
          { id: 'saved', name: 'Another encounter' },
        ]}
      />
      {tab === 'monsters' &&
        (look ? (
          <div class="stack tight">
            <div class="row between">
              <button onClick={() => setLook(null)}>
                <Icon n="back" />
                Back to the list
              </button>
              <button
                class="primary"
                onClick={() => {
                  void add(look);
                  setLook(null);
                }}
              >
                Add {qty > 1 && `${qty} × `}
                {look.name}
              </button>
            </div>
            <h3>{look.name}</h3>
            <StatBlock m={look} />
          </div>
        ) : (
          <>
            <div class="filterbar">
              <input
                type="search"
                autoFocus
                placeholder={`Search ${all.length} monsters`}
                aria-label="Search monsters"
                value={q}
                onInput={(x) => setQ(x.currentTarget.value)}
              />
              <select aria-label="Challenge" value={cr} onChange={(x) => setCr(x.currentTarget.value)}>
                <option value="">Any challenge</option>
                {crs.map((c) => (
                  <option key={c} value={c}>
                    CR {crText(c)}
                  </option>
                ))}
              </select>
              <select aria-label="Type" value={type} onChange={(x) => setType(x.currentTarget.value)}>
                <option value="">Any type</option>
                {types.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div class="row addopts">
              <label class="row">
                How many <NumberInput value={qty} min={1} max={50} onSet={setQty} label="How many" />
              </label>
              <label class="row">
                Hit points{' '}
                <select value={hp} onChange={(x) => setHp(x.currentTarget.value as 'average')}>
                  <option value="average">Average</option>
                  <option value="rolled">Rolled</option>
                  <option value="max">Maximum (boss)</option>
                  <option value="minion">1 (minion)</option>
                </select>
              </label>
              <label class="check">
                <input type="checkbox" checked={hidden} onChange={() => setHidden(!hidden)} />
                Hidden
              </label>
              <label class="check">
                <input type="checkbox" checked={ally} onChange={() => setAlly(!ally)} />
                Ally
              </label>
              <label
                class="check"
                data-tip="Ready, but outside the fight until you press Bring in. Handy for reinforcements, or for creatures players will choose from."
              >
                <input type="checkbox" checked={reserve} onChange={() => setReserve(!reserve)} />
                In reserve
              </label>
            </div>
            <PlayedBy value={by} set={setBy} />
            {!content ? (
              <p>Loading…</p>
            ) : (
              <div class="scroll pickmon">
                <table class="data">
                  <thead>
                    <tr>
                      <th>Monster</th>
                      <th>CR</th>
                      <th>Type</th>
                      <th>AC</th>
                      <th>HP</th>
                      <td />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, n).map((m) => (
                      <tr key={m.id}>
                        <th scope="row">
                          <button class="aslink" onClick={() => setLook(m)}>
                            {m.name}
                          </button>
                          {m.source && !m.source.startsWith('SRD') && <small> {m.source}</small>}
                        </th>
                        <td>{crText(m.cr)}</td>
                        <td>{m.type}</td>
                        <td>{m.ac}</td>
                        <td>{m.hp}</td>
                        <td>
                          <button class="small" onClick={() => void add(m)} aria-label={`Add ${m.name}`}>
                            Add
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > n && (
                  <button class="quiet" onClick={() => setN(n + 100)}>
                    Show more ({rows.length - n} left)
                  </button>
                )}
                {!rows.length && (
                  <Note>
                    Nothing matches. You can <a href={`#/workshop/edit/${e.edition}/monsters/new`}>make a monster</a> or{' '}
                    <a href="#/workshop/import">import one</a>.
                  </Note>
                )}
              </div>
            )}
          </>
        ))}
      {tab === 'party' &&
        (!party ? (
          <p>Loading…</p>
        ) : !people.length ? (
          <Note>There are no finished characters for the {e.edition} rules.</Note>
        ) : (
          <form
            class="stack tight"
            onSubmit={async (x) => {
              x.preventDefault();
              if (await act({ do: 'add-characters', ids: on })) onClose();
            }}
          >
            {people.map((p) => {
              const here = e.combatants.some((c) => c.character === p.id);
              return (
                <label class="check line" key={p.id}>
                  <input
                    type="checkbox"
                    disabled={here}
                    checked={here || on.includes(p.id)}
                    onChange={() => setOn(on.includes(p.id) ? on.filter((y) => y !== p.id) : [...on, p.id])}
                  />
                  <span class="grow">
                    <b>{p.name}</b>{' '}
                    <small>
                      {p.line}
                      {here && ', already here'}
                    </small>
                  </span>
                </label>
              );
            })}
            <p class="soft">Their hit points and conditions stay in step with their own sheets.</p>
            <div class="row end">
              <button class="primary" disabled={!on.length}>
                Add {on.length || ''}
              </button>
            </div>
          </form>
        ))}
      {tab === 'quick' && (
        <form
          class="stack tight"
          onSubmit={async (x) => {
            x.preventDefault();
            if (
              quick.name.trim() &&
              (await act({
                do: 'add-quick',
                name: quick.name.trim(),
                hp: Math.max(1, Number(quick.hp) || 1),
                ac: Math.max(0, Number(quick.ac) || 10),
                init: Number(quick.init) || 0,
                side: quick.side,
                ...(quick.exact ? { exact: true } : {}),
              }))
            ) {
              say(`Added ${quick.name}.`);
              setQuick({ ...quick, name: '' });
            }
          }}
        >
          <p class="soft">Just a name and three numbers, for when somebody unexpected joins in.</p>
          <Field label="Name">
            <input
              required
              maxLength={120}
              value={quick.name}
              onInput={(x) => setQuick({ ...quick, name: x.currentTarget.value })}
            />
          </Field>
          <div class="edgrid">
            {(
              [
                ['hp', 'Hit points'],
                ['ac', 'Armor Class'],
                ['init', quick.exact ? 'Initiative' : 'Initiative bonus'],
              ] as const
            ).map(([k, l]) => (
              <Field key={k} label={l}>
                <input
                  inputMode="text"
                  value={quick[k]}
                  onInput={(x) => setQuick({ ...quick, [k]: x.currentTarget.value.replace(/[^\d-]/g, '') })}
                />
              </Field>
            ))}
          </div>
          <Segmented
            label="Side"
            value={quick.side}
            onSet={(side) => setQuick({ ...quick, side })}
            options={[
              { id: 'foe', name: 'Enemy' },
              { id: 'ally', name: 'Ally' },
            ]}
          />
          <label class="check set_">
            <input
              type="checkbox"
              checked={quick.exact}
              onChange={() => setQuick({ ...quick, exact: !quick.exact, init: quick.exact ? '0' : '20' })}
            />
            <span>
              Always acts on this initiative
              <small class="block">
                For a lair, a trap or the place itself, such as 20. It is never rolled and goes last in a tie. Players
                see its name unless you hide it.
              </small>
            </span>
          </label>
          <div class="row end">
            {!e.combatants.some((c) => c.name === place) && (
              <button
                type="button"
                data-tip="Adds a turn for what the place itself does each round. Type a name above to call it something else"
                onClick={async () => {
                  if (await act({ do: 'add-quick', name: place, hp: 1, ac: 10, init: 20, side: 'foe', exact: true }))
                    say(`Added ${place}, always on 20.`);
                }}
              >
                Add a {place} turn on 20
              </button>
            )}
            <button class="primary">Add</button>
          </div>
        </form>
      )}
      {tab === 'parts' && <FromParts act={act} />}
      {tab === 'saved' &&
        (!saved ? (
          <p>Loading…</p>
        ) : (
          (() => {
            const l = saved.filter((x) => x.id !== e.id && x.edition === e.edition && x.who.length);
            return l.length ? (
              <>
                {l.map((x) => (
                  <div class="line" key={x.id}>
                    <span class="grow">
                      <b>{x.name}</b>
                      <small class="block">{x.who.join(', ')}</small>
                    </span>
                    <button
                      onClick={async () => {
                        try {
                          const other = await api<Full>('GET', `fights/${x.id}`);
                          if (
                            await act({
                              do: 'add-from',
                              combatants: other.e.combatants
                                .filter((c) => c.block)
                                .map((c) => ({ ...c, hp: c.max, temp: 0, used: {} })),
                            })
                          ) {
                            say(`Added everyone from ${x.name}.`);
                            onClose();
                          }
                        } catch (y) {
                          say(errorText(y), true);
                        }
                      }}
                    >
                      Add its monsters
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <Note>No other {e.edition} encounters have anyone in them yet.</Note>
            );
          })()
        ))}
    </Dialog>
  );
}
