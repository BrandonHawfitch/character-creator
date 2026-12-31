/** The DM's screen outside a fight: prepared encounters, the party at a glance, and what players get to see. */
import { timeName, TIMES } from './fight/turntime.tsx';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { signed } from '../../shared/engine.ts';
import type { Person, TableSettings } from '../../shared/fight/index.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Edition } from '../../shared/types.ts';
import type { EncounterFile, GameFile } from '../../shared/game.ts';
import { readFiles } from '../../shared/util.ts';
import { addGame, makeGame, saveFile } from './gamefile.tsx';
import { api } from '../api.ts';
import { StateDialog } from '../conditions.tsx';
import { EditionPick, startWith } from '../rules.tsx';
import { useFresh } from '../live.ts';
import { CONDITION } from '../../shared/terms.ts';
import {
  Confirm,
  Dialog,
  Edition_,
  errorText,
  Field,
  go,
  Icon,
  Note,
  rollD20,
  useApp,
  useTabInView,
  useTitle,
} from '../ui.tsx';
import { Invite } from './dmmap/invite.tsx';
import { Sample } from './campaigns.tsx';
import { ToolsPanel } from './dmtools.tsx';
import { PlayersSee } from './preview.tsx';
import { ScreenControl } from './screenctl.tsx';
import { DmSupplies } from './dmsupplies.tsx';
import { DmTourney } from './dmtourney/index.tsx';
import { FightPage } from './fight/index.tsx';
import { HpBar } from './fight/parts.tsx';
import { More } from '../menu.tsx';

interface Row {
  id: string;
  name: string;
  folder?: string;
  edition: Edition;
  updated: string;
  running: boolean;
  round: number;
  shown: boolean;
  place?: boolean;
  map?: string;
  open?: boolean;
  hard: string;
  who: string[];
}

export function DmPage({ path }: { path: string[] }) {
  const { me } = useApp();
  const [tab, id, view] = path;
  useTitle('DM screen');
  useTabInView(tab);
  if (me.role !== 'dm')
    return (
      <div class="stack">
        <h1>DM screen</h1>
        <Note>
          Only a DM can run encounters. To follow the fight, open the <a href="#/table">table</a>.
        </Note>
      </div>
    );
  if (tab === 'fight' && id) return <FightPage key={id} id={id} view={view} />;
  const now =
    tab === 'party' ||
    tab === 'settings' ||
    tab === 'tools' ||
    tab === 'maps' ||
    tab === 'screen' ||
    tab === 'tourney' ||
    tab === 'supplies' ||
    tab === 'view'
      ? tab
      : 'encounters';
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>DM screen</h1>
        <a class="btn" href="#/dm/view" aria-current={now === 'view' ? 'page' : undefined}>
          <Icon n="eye" />
          What players see
        </a>
      </div>
      <nav class="tabs plain" aria-label="DM screen">
        {(
          [
            ['encounters', 'Encounters', ''],
            ['maps', 'Maps', '/maps'],
            ['party', 'Party', '/party'],
            ['supplies', 'Shops', '/supplies'],
            ['screen', 'Table', '/screen'],
            ['tools', 'Table tools', '/tools'],
            ['tourney', 'Tournament', '/tourney'],
            ['settings', 'Table settings', '/settings'],
          ] as const
        ).map(([k, n, h]) => (
          <a key={k} href={`#/dm${h}`} aria-current={now === k ? 'page' : undefined}>
            {n}
          </a>
        ))}
      </nav>
      {now === 'party' ? (
        <Party />
      ) : now === 'tools' ? (
        <ToolsPanel />
      ) : now === 'screen' ? (
        <ScreenControl />
      ) : now === 'supplies' ? (
        <DmSupplies id={id} />
      ) : now === 'tourney' ? (
        <DmTourney />
      ) : now === 'view' ? (
        <PlayersSee />
      ) : now === 'settings' ? (
        <Settings_ />
      ) : (
        <Encounters key={now} maps={now === 'maps'} />
      )}
    </div>
  );
}

/** Prepared fights, or places to explore. A fight with a map of its own is listed under both. */
function Encounters({ maps }: { maps: boolean }) {
  const { say } = useApp();
  const f = useFresh<Row[]>(
    () => api('GET', 'fights'),
    (w) => w === 'fight',
  );
  const [making, setMaking] = useState(false);
  const [gone, setGone] = useState<Row | null>(null);
  const [q, setQ] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const run = async (g: () => Promise<unknown>, done = '') => {
    try {
      await g();
      f.again();
      if (done) say(done);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const save = async (r: Row) => {
    // with its map's picture inside
    const f: GameFile = JSON.parse(await (await makeGame(r.name, [`encounters/${r.id}`])).text());
    saveFile(r.name, JSON.stringify(f.encounters![0], null, 2));
  };
  if (!f.v) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const all = f.v.filter((r) => (maps ? r.place || r.map : !r.place));
  const show = (r: Row) =>
    run(
      () => api('POST', 'table/show', r.open ? { id: null } : { id: r.id, open: true }),
      r.open ? 'Players no longer see this map.' : `Players can explore ${r.name} now.`,
    );
  const rows = all
    .filter((r) => `${r.name} ${r.folder ?? ''} ${r.who.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.running) - Number(a.running) || b.updated.localeCompare(a.updated));
  const live = (r: Row) => r.running || (maps && !!r.open);
  const running = rows.filter(live);
  const rest = rows.filter((r) => !live(r));
  const folders = [...new Set(rest.map((r) => r.folder ?? ''))].sort(
    (a, b) => Number(!a) - Number(!b) || a.localeCompare(b),
  );
  const line = (r: Row) => (
    <div class="line enc" key={r.id}>
      <a class="grow" href={`#/dm/fight/${r.id}${maps ? '/map' : ''}`}>
        <b>{r.name}</b>
        <small class="block">
          {[
            maps && (r.map ? `${r.map} squares` : 'Not drawn yet'),
            maps && !r.place && 'part of an encounter',
            r.who.join(', ') || (maps ? '' : 'Nobody added yet'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </a>
      <span class="row" style={{ gap: '.3rem .6rem' }}>
        {r.running && <span class="st here">Round {r.round}</span>}
        {(maps ? r.open : r.shown) && (
          <span class="flag_">
            <Icon n="eye" />
            {r.open && !r.running ? 'Players are here' : 'Shown'}
          </span>
        )}
        {!maps && r.hard && <small>{r.hard}</small>}
        <Edition_ e={r.edition} />
      </span>
      {maps && r.map && !r.running && (
        <button class={r.open ? '' : 'primary'} onClick={() => void show(r)}>
          {r.open ? 'Stop showing' : 'Show to players'}
        </button>
      )}
      <More
        label="More"
        items={[
          [
            'Duplicate',
            () => void run(() => api('POST', 'fights', { copy: r.id }), 'Copied, with everyone back at full strength.'),
          ],
          ['Export', () => void run(() => save(r))],
          ['Delete', () => setGone(r)],
        ]}
      />
    </div>
  );
  return (
    <>
      <div class="row between">
        <div class="row">
          <button class="primary" onClick={() => setMaking(true)}>
            <Icon n="plus" />
            {maps ? 'New map' : 'New encounter'}
          </button>
          <button onClick={() => file.current?.click()}>Import {maps ? 'map' : 'encounter'} files</button>
        </div>
        {all.length > 8 && (
          <input
            type="search"
            style={{ width: '16rem' }}
            placeholder={maps ? 'Search maps' : 'Search encounters'}
            aria-label={maps ? 'Search maps' : 'Search encounters'}
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
        )}
      </div>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length)
            void run(
              async () => {
                const wrong = 'isn’t a Loreforge encounter. Monsters are imported in the Workshop.';
                const encounters = (await readFiles(files, 'loreforge.encounter', wrong)) as unknown as EncounterFile[];
                for (const e of encounters)
                  await addGame({ format: 'loreforge.game', version: 1, name: '', made: '', encounters: [e] }, {});
              },
              `${files.length > 1 ? `${files.length} files` : maps ? 'Map' : 'Encounter'} imported.`,
            );
        }}
      />
      {maps && !all.length && (
        <div class="panel stack tight" style={{ justifyItems: 'start' }}>
          <h2>No maps yet</h2>
          <p>
            Draw a place or use a picture of one, then show it to players. They walk around on it freely until you start
            combat, and again once it’s over.
          </p>
          <button class="primary" onClick={() => setMaking(true)}>
            Make the first one
          </button>
        </div>
      )}
      {!maps && !all.length && (
        <div class="panel stack tight" style={{ justifyItems: 'start' }}>
          <h2>No encounters yet</h2>
          <p>
            Prepare a fight with monsters from the library and your party, then run it from here: initiative, hit
            points, conditions and turns. Damage to a character changes their own sheet.
          </p>
          <div class="row">
            <button class="primary" onClick={() => setMaking(true)}>
              Make the first one
            </button>
            <Sample />
          </div>
          <p class="soft">
            Players join from <a href="#/dm/settings">Table settings</a>, with a QR code. The question mark at the top
            shows you around.
          </p>
        </div>
      )}
      {running.length > 0 && (
        <section class="panel">
          <h2>{maps ? 'Players are here' : 'Under way'}</h2>
          {running.map(line)}
        </section>
      )}
      {folders.map((d) => (
        <section class="panel" key={d}>
          <h2>
            {d ||
              (folders.length > 1 || running.length
                ? maps
                  ? 'Your maps'
                  : 'Prepared'
                : maps
                  ? 'Your maps'
                  : 'Encounters')}
          </h2>
          {rest.filter((r) => (r.folder ?? '') === d).map(line)}
        </section>
      ))}
      {all.length > 0 && !rows.length && <Note>Nothing matches “{q}”.</Note>}
      {making && (
        <NewFight
          place={maps}
          folders={[...new Set(f.v.flatMap((r) => r.folder ?? []))]}
          onClose={() => setMaking(false)}
        />
      )}
      {gone && (
        <Confirm
          title={`Delete ${gone.name}?`}
          yes="Delete"
          onClose={() => setGone(null)}
          onYes={() =>
            void run(
              () => api('DELETE', `fights/${gone.id}`),
              'Deleted. The file is in the trash folder on the server.',
            )
          }
        >
          <p>
            {gone.running
              ? 'The fight ends, and it'
              : gone.place
                ? 'The map'
                : gone.map
                  ? 'The encounter and its map'
                  : 'It'}{' '}
            {gone.map && !gone.place && !gone.running ? 'move' : 'moves'} to the server’s trash folder. Characters
            aren’t affected.
          </p>
        </Confirm>
      )}
    </>
  );
}
function NewFight({ place, folders, onClose }: { place: boolean; folders: string[]; onClose: () => void }) {
  const { me } = useApp();
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const [edition, setEdition] = useState<Edition>(startWith(me));
  return (
    <Dialog title={place ? 'New map' : 'New encounter'} onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api('POST', 'fights', { name, folder, edition, ...(place ? { place } : {}) });
            go(`#/dm/fight/${r.id}${place ? '/map' : ''}`);
          } catch (x) {
            setError(errorText(x));
          }
        }}
      >
        <Field label="Name">
          <input
            autoFocus
            maxLength={120}
            placeholder={place ? 'The old lighthouse' : 'Ambush at the ford'}
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Field>
        {!me.rules && (
          <div class="field">
            <b>Rules</b>
            <EditionPick v={edition} set={setEdition} />
            <small>Decides which monsters and characters can join. It can’t be changed later.</small>
          </div>
        )}
        <Field label="Folder (optional)">
          <input maxLength={120} list="folders" value={folder} onInput={(e) => setFolder(e.currentTarget.value)} />
        </Field>
        <datalist id="folders">
          {folders.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        {error && <Note bad>{error}</Note>}
        <div class="row end">
          <button class="primary">Create</button>
        </div>
      </form>
    </Dialog>
  );
}

function Party() {
  const { say, profiles, roll } = useApp();
  const f = useFresh<{ people: Person[]; away: string[] }>(
    () => api('GET', 'party'),
    (w) => w === 'party' || w === 'character',
  );
  const [on, setOn] = useState<string[]>([]);
  const [n, setN] = useState('');
  const [what, setWhat] = useState('perception');
  const [got, setGot] = useState<{ title: string; rows: { name: string; total: number; detail: string }[] } | null>(
    null,
  );
  const [ask, setAsk] = useState<'long' | 'short' | 'event' | 'condition' | null>(null);
  const [fresh, setFresh] = useState({
    heal: localStorage.getItem('eventHeal') === 'on',
    clear: localStorage.getItem('eventClear') === 'on',
  });
  if (!f.v) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const here = f.v.people.filter((p) => !f.v!.away.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const out = f.v.people.filter((p) => f.v!.away.includes(p.id));
  const picked = here.filter((p) => on.includes(p.id));
  const target = picked.length ? picked : here;
  const act = async (b: object) => {
    try {
      const r = await api('POST', 'party/do', { ids: target.map((p) => p.id), ...b });
      r.notes.forEach((x: string) => say(x));
      setN('');
      f.again();
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const away = async (ids: string[]) => {
    try {
      await api('PUT', 'party/away', { away: ids });
      setOn([]);
      f.again();
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const amount = Math.floor(Number(n) || 0);
  const all = () => {
    const [title, get] = what.startsWith('save.')
      ? [`${ABILITY_NAMES[what.slice(5) as 'str']} save`, (p: Person) => p.saves[what.slice(5)]]
      : what === 'initiative'
        ? ['Initiative', (p: Person) => p.init]
        : [SKILLS[what].name, (p: Person) => p.skills[what]];
    setGot({
      title: title as string,
      rows: target
        .map((p) => {
          const r = rollD20((get as (p: Person) => number)(p), '');
          return { name: p.name, total: r.total, detail: r.detail };
        })
        .sort((a, b) => b.total - a.total),
    });
  };
  if (!f.v.people.length) return <Note>Finished characters appear here.</Note>;
  return (
    <>
      <div class="panel stack tight">
        <p>
          <b>{picked.length ? picked.map((p) => p.name).join(', ') : 'Everyone at the table'}</b>{' '}
          <small>{picked.length ? '' : 'Tick characters below to choose only some.'}</small>
        </p>
        <div class="row">
          <input
            class="num"
            inputMode="numeric"
            aria-label="Amount"
            placeholder="0"
            value={n}
            onInput={(e) => setN(e.currentTarget.value.replace(/\D/g, '').slice(0, 5))}
          />
          <button class="hurt" disabled={!amount} onClick={() => void act({ do: 'damage', amount })}>
            Damage
          </button>
          <button class="mend" disabled={!amount} onClick={() => void act({ do: 'heal', amount })}>
            Heal
          </button>
          <button disabled={!amount} onClick={() => void act({ do: 'temp', amount })}>
            Temp HP
          </button>
          <button onClick={() => setAsk('condition')}>Add a condition…</button>
          <button onClick={() => setAsk('short')}>Short rest</button>
          <button onClick={() => setAsk('long')}>Long rest</button>
          <button
            data-tip="For contests: brings back everything that works once per event"
            onClick={() => setAsk('event')}
          >
            New event
          </button>
          <button onClick={() => void act({ do: 'inspiration', on: true })}>Give inspiration</button>
        </div>
        <div class="row">
          <select
            aria-label="What to roll"
            style={{ width: 'auto' }}
            value={what}
            onChange={(e) => setWhat(e.currentTarget.value)}
          >
            <optgroup label="Skills">
              {Object.entries(SKILLS).map(([k, s]) => (
                <option key={k} value={k}>
                  {s.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Saves">
              {ABILITIES.map((a) => (
                <option key={a} value={`save.${a}`}>
                  {ABILITY_NAMES[a]} save
                </option>
              ))}
            </optgroup>
            <option value="initiative">Initiative</option>
          </select>
          <button onClick={all}>
            <Icon n="d20" />
            Roll for {picked.length ? 'them' : 'everyone'}
          </button>
        </div>
        {got && (
          <div class="note" role="status">
            <b>{got.title}</b>{' '}
            {got.rows.map((r, i) => (
              <span key={r.name} data-tip={r.detail}>
                {i > 0 && ', '}
                {r.name} <b>{r.total}</b>
              </span>
            ))}{' '}
            <button class="quiet" onClick={() => setGot(null)}>
              Clear
            </button>
          </div>
        )}
      </div>
      <div class="partygrid">
        {here.map((p) => (
          <article class={`panel stack tight member${on.includes(p.id) ? ' on' : ''}`} key={p.id}>
            <div class="row between">
              <label class="check grow">
                <input
                  type="checkbox"
                  checked={on.includes(p.id)}
                  onChange={() => setOn(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])}
                />
                <h3>{p.name}</h3>
              </label>
              <Edition_ e={p.edition} />
            </div>
            <p class="soft">
              {p.line}
              {profiles.find((x) => x.id === p.owner) && `, played by ${profiles.find((x) => x.id === p.owner)!.name}`}
            </p>
            <div class="row between">
              <span>
                <b>{p.hp}</b>/{p.max} HP{p.temp > 0 && ` +${p.temp}`}
                {p.hp <= 0 && ` · death saves ${p.death.success}–${p.death.fail}`}
              </span>
              <span>
                AC <b>{p.ac}</b>
              </span>
            </div>
            <HpBar hp={p.hp} max={p.max} />
            {(p.conditions.length > 0 || p.concentration || p.exhaustion > 0 || p.inspiration) && (
              <div class="chips">
                {p.conditions.map((x) => (
                  <button
                    key={x}
                    class="chip"
                    data-tip={CONDITION[x]}
                    aria-label={`End ${x} on ${p.name}`}
                    onClick={() => void act({ do: 'condition', condition: x, on: false, ids: [p.id] })}
                  >
                    {x}
                    <Icon n="close" />
                  </button>
                ))}
                {p.exhaustion > 0 && <span class="tag_">Exhaustion {p.exhaustion}</span>}
                {p.concentration && <span class="tag_ conc_">Concentrating: {p.concentration}</span>}
                {p.inspiration && (
                  <button
                    class="chip"
                    aria-label={`Take back ${p.name}’s inspiration`}
                    onClick={() => void act({ do: 'inspiration', on: false, ids: [p.id] })}
                  >
                    Inspiration
                    <Icon n="close" />
                  </button>
                )}
              </div>
            )}
            <dl class="nums_">
              {(
                [
                  ['Perception', p.passive.perception, 'Passive Perception'],
                  ['Insight', p.passive.insight, 'Passive Insight'],
                  ['Investig.', p.passive.investigation, 'Passive Investigation'],
                  ['Initiative', signed(p.init), 'Initiative bonus'],
                  ['Speed', p.speed, 'Speed in feet'],
                  ...p.dcs.map((d) => ['Save DC', d.dc, `${d.name} spell save DC`]),
                ] as [string, ComponentChildren, string][]
              ).map(([k, v, t]) => (
                <div key={t} data-tip={t}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p class="facts small_">
              {p.slots.map((s) => (
                <span key={s.level}>
                  {s.level === 'pact' ? 'Pact' : `Level ${s.level}`} slots <b>{s.left}</b>/{s.max}
                </span>
              ))}
              {p.resources.map((r) => (
                <span key={r.name}>
                  {r.name} <b>{r.left}</b>/{r.max}
                </span>
              ))}
              <span>
                Hit Dice <b>{p.hitDice.left}</b>/{p.hitDice.max}
              </span>
            </p>
            {(p.senses || p.languages) && <p class="soft">{[p.senses, p.languages].filter(Boolean).join('. ')}</p>}
            <div class="row">
              <button
                class="quiet"
                onClick={() => roll({ value: p.skills.perception, parts: [] }, `${p.name}: Perception`)}
              >
                Roll Perception
              </button>
              <a class="btn quiet" href={`#/c/${p.id}/play`}>
                Open sheet
              </a>
              <button class="quiet" onClick={() => void away([...f.v!.away, p.id])}>
                Not playing
              </button>
            </div>
          </article>
        ))}
      </div>
      {out.length > 0 && (
        <section class="panel">
          <h2>Not playing</h2>
          {out.map((p) => (
            <div class="line" key={p.id}>
              <span class="grow">
                <b>{p.name}</b> <small>{p.line}</small>
              </span>
              <button onClick={() => void away(f.v!.away.filter((x) => x !== p.id))}>Bring back</button>
            </div>
          ))}
        </section>
      )}
      {ask === 'event' && (
        <Confirm
          title="Begin a new event?"
          yes="Begin"
          onClose={() => setAsk(null)}
          onYes={() => {
            for (const [k, v] of [
              ['eventHeal', fresh.heal],
              ['eventClear', fresh.clear],
            ] as const)
              localStorage.setItem(k, v ? 'on' : 'off');
            void act({ do: 'event', ...fresh }).then(() => say('Once-per-event uses are back.'));
          }}
        >
          <p>
            {target.map((p) => p.name).join(', ')}: everything that works once per event comes back. Spell slots and
            other uses stay as they are.
          </p>
          <label class="check">
            <input type="checkbox" checked={fresh.heal} onChange={() => setFresh({ ...fresh, heal: !fresh.heal })} />
            Full hit points too
          </label>
          <label class="check">
            <input type="checkbox" checked={fresh.clear} onChange={() => setFresh({ ...fresh, clear: !fresh.clear })} />
            End all conditions
          </label>
        </Confirm>
      )}
      {ask === 'condition' && (
        <StateDialog
          title={`Conditions for ${target.length === 1 ? target[0].name : `${target.length} characters`}`}
          on={target[0]?.conditions.filter((x) => target.every((p) => p.conditions.includes(x))) ?? []}
          pick={(x) => void act({ do: 'condition', condition: x, on: !target.every((p) => p.conditions.includes(x)) })}
          onClose={() => setAsk(null)}
        />
      )}
      {(ask === 'long' || ask === 'short') && (
        <Confirm
          title={ask === 'long' ? 'Long rest?' : 'Short rest?'}
          yes={ask === 'long' ? 'Take a long rest' : 'Take a short rest'}
          onClose={() => setAsk(null)}
          onYes={() => void act({ do: ask })}
        >
          <p>
            {target.map((p) => p.name).join(', ')}:{' '}
            {ask === 'long'
              ? 'hit points, spell slots and most features come back.'
              : 'features that recover on a short rest come back. Players spend Hit Dice on their own sheets.'}{' '}
            Each sheet then shows what came back and what can be changed.
          </p>
        </Confirm>
      )}
    </>
  );
}

const HP_WAYS = [
  ['words', 'In words: healthy, hurt, bloodied, down'],
  ['taken', 'Damage taken so far'],
  ['exact', 'Exact hit points'],
  ['none', 'Nothing'],
] as const;
function Settings_() {
  const { say } = useApp();
  const [v, set] = useState<{ settings: TableSettings } | null>(null);
  const [invite, setInvite] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api('GET', 'table/settings').then(set, (e) => setError(errorText(e)));
  }, []);
  if (!v) return error ? <Note bad>{error}</Note> : <p>Loading…</p>;
  const s = v.settings;
  const put = async (p: Partial<TableSettings>) => {
    set({ ...v, settings: { ...s, ...p } });
    try {
      await api('PUT', 'table/settings', p);
    } catch (e) {
      set(v);
      say(errorText(e), true);
    }
  };
  const tick = (k: keyof TableSettings, label: string, hint?: string) => (
    <label class="check set_" key={k}>
      <input type="checkbox" checked={!!s[k]} onChange={() => void put({ [k]: !s[k] })} />
      <span>
        {label}
        {hint && <small class="block">{hint}</small>}
      </span>
    </label>
  );
  const sel = <K extends keyof TableSettings>(k: K, label: string, options: readonly (readonly [string, string])[]) => (
    <Field label={label}>
      <select value={String(s[k])} onChange={(e) => void put({ [k]: e.currentTarget.value } as Partial<TableSettings>)}>
        {options.map(([a, b]) => (
          <option key={a} value={a}>
            {b}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <div class="setgrid">
      <section class="panel stack tight">
        <h2>Invite players</h2>
        <p>Players scan a QR code to join with their character and see the turn order and map.</p>
        <div>
          <button class="primary" onClick={() => setInvite(true)}>
            <Icon n="qr" />
            Show the QR code
          </button>
        </div>
        {invite && <Invite onClose={() => setInvite(false)} />}
      </section>
      <section class="panel stack tight">
        <h2>A big screen</h2>
        <p>
          A TV or tablet can show the table to everyone. Its link, and what is on the table, are under{' '}
          <a href="#/dm/screen">Table</a>.
        </p>
      </section>
      <section class="panel stack tight">
        <h2>What players may know</h2>
        {sel('monsterHp', 'Health of monsters', HP_WAYS)}
        {sel('playerHp', 'Health of each other’s characters', HP_WAYS)}
        {tick('early', 'Monsters before the fight starts')}
        {tick('round', 'The round')}
        {tick('timer', 'How long this turn has taken')}
        {tick('reactions', 'Whose reaction is used')}
        {tick('colors', 'Colors')}
        {tick('pictures', 'Pictures')}
        {tick('activeFirst', 'Start the list with whoever’s turn it is')}
      </section>
      <section class="panel stack tight">
        <h2>Players may</h2>
        {tick('suggest', 'Suggest damage, healing and conditions', 'You accept, halve or reject each one.')}
        <p class="soft">They can always set their own initiative and end their own turn.</p>
      </section>
      <section class="panel stack tight">
        <h2>Rules for a fight</h2>
        {sel('hpFrom', 'Hit points of new monsters', [
          ['average', 'The average in the stat block'],
          ['rolled', 'Rolled from their hit dice'],
        ])}
        <Field
          label="Time for a character’s turn"
          hint="Counts down for everyone. It says when time is up, but never ends the turn by itself. In a fight, press the clock to change it for that fight."
        >
          <select value={s.limit} onChange={(e) => void put({ limit: Number(e.currentTarget.value) })}>
            {[...new Set([0, ...TIMES, s.limit])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {timeName(n)}
                </option>
              ))}
          </select>
        </Field>
        <Field
          label="Someone invisible is noticed within"
          hint="At the end of their turn, those this near learn the square. Whoever also hides is only noticed by a passive Perception that matches their Stealth."
        >
          <select value={s.ears} onChange={(e) => void put({ ears: Number(e.currentTarget.value) })}>
            {[...new Set([0, 10, 15, 20, 30, 60, s.ears])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} feet` : 'Never: I point them out myself'}
                </option>
              ))}
          </select>
        </Field>
        <Field
          label="Someone who hides is told"
          hint="Under Hide on their map. The second also gives away how alert their rivals are, and their senses."
        >
          <select
            value={s.tellSeen ? 'all' : 'own'}
            onChange={(e) => void put({ tellSeen: e.currentTarget.value === 'all' })}
          >
            <option value="own">Only what they can tell themselves</option>
            <option value="all">Exactly who sees them, and why</option>
          </select>
        </Field>
        {sel('watch', 'On their own map, someone knocked out sees', [
          ['all', 'Everything, except what you hide'],
          ['table', 'Only what everyone still in can see'],
        ])}
        {sel('group', 'Monsters share initiative', [
          ['none', 'No, each has their own'],
          ['name', 'With others of the same kind'],
          ['sides', 'All enemies together, all allies together'],
        ])}
        {tick('reroll', 'Monsters roll initiative again each round')}
        {tick('concentration', 'Ask for a concentration save after damage')}
        {tick('skipDown', 'Skip monsters that are down')}
        {tick('negative', 'Let monsters go below 0 hit points')}
        {sel('stats', 'After a fight, show how long turns took', [
          ['none', 'To nobody'],
          ['dm', 'To me'],
          ['all', 'To everyone'],
        ])}
      </section>
    </div>
  );
}
