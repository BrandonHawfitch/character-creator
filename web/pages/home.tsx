/** Everyone's own characters, and for a DM those in their campaigns: finding, sorting and looking after them. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  HELP,
  newCharacter,
  type CampaignCard,
  type Character,
  type Edition,
  type Help,
  type Roster,
  type RosterRow,
} from '../../shared/types.ts';
import { api, flushAll, forget } from '../api.ts';
import { useFresh } from '../live.ts';
import { dots, More } from '../menu.tsx';
import {
  Confirm,
  Dialog,
  Edition_,
  errorText,
  Field,
  go,
  hue,
  Icon,
  Note,
  Segmented,
  useApp,
  useTitle,
} from '../ui.tsx';
import { ImportCharacters } from '../sheetfile.tsx';
import { Dot, Sample } from './campaigns.tsx';

type Sort = 'recent' | 'name' | 'level' | 'made';
interface View {
  q: string;
  /** a campaign's id, 'none' or 'all' */ where: string;
  who: string;
  rules: '' | Edition;
  tag: string;
  sort: Sort;
  list: boolean;
}
const save = (name: string, v: unknown) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' }));
  a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'character'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const ORDER: Record<Sort, (a: RosterRow, b: RosterRow) => number> = {
  recent: (a, b) => b.updated.localeCompare(a.updated),
  made: (a, b) => b.created.localeCompare(a.created),
  name: (a, b) => a.name.localeCompare(b.name),
  level: (a, b) => b.level - a.level || a.name.localeCompare(b.name),
};
/** With this many, finding one takes more than looking. */
const MANY = 7;
const n_ = (n: number) => `${n} character${n === 1 ? '' : 's'}`;

export function Home({ tour }: { tour: () => void }) {
  const { me, say, campaigns, campaign, enter, mayRun } = useApp();
  const got = useFresh<Roster>(
    async () => {
      await flushAll();
      return api('GET', 'roster');
    },
    (w) => w === 'character' || w === 'content' || w === 'people',
    `${campaign}`,
  );
  const rows = useMemo(() => got.v?.rows.filter((r) => !r.outside) ?? [], [got.v]);
  const nameOf = (id: string) => got.v?.names[id] ?? 'Someone';
  const [v, setV] = useState<View>(() => ({
    q: '',
    where: campaign ?? 'all',
    who: '',
    rules: '',
    tag: '',
    sort: (localStorage.getItem('rosterSort') as Sort) || 'recent',
    list: localStorage.getItem('rosterList') === 'on',
  }));
  const set = (p: Partial<View>) => {
    if (p.sort) localStorage.setItem('rosterSort', p.sort);
    if (p.list !== undefined) localStorage.setItem('rosterList', p.list ? 'on' : 'off');
    setV((o) => ({ ...o, ...p }));
  };
  useEffect(() => set({ where: campaign ?? 'all' }), [campaign]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [making, setMaking] = useState(false);
  const [bin, setBin] = useState(false);
  const [ask, setAsk] = useState<{ what: 'delete' | 'tag' | 'move' | 'give'; rows: RosterRow[] } | null>(null);
  useTitle('Characters');

  const act = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      got.again();
      say(done);
      return true;
    } catch (e) {
      say(errorText(e), true);
      return false;
    }
  };
  const change = (what: string, list: RosterRow[], done: string, more: object = {}) =>
    act(async () => {
      await flushAll();
      await api('POST', 'roster/do', { ids: list.map((c) => c.id), do: what, ...more });
      if (what === 'delete' || what === 'move') list.forEach((c) => forget(c.id));
    }, done);
  const exported = (list: RosterRow[]) =>
    act(async () => {
      await flushAll();
      const files = await api<Character[]>('POST', 'roster/files', { ids: list.map((c) => c.id) });
      // several go into one file, which can be read back the same way
      save(files.length === 1 ? files[0].name : `${files.length} characters`, files.length === 1 ? files[0] : files);
    }, 'Exported.');

  // only campaigns that have someone in the list are worth choosing
  const places = campaigns.filter((c) => c.role && (c.id === campaign || rows.some((r) => r.campaign === c.id)));
  const loose = rows.some((r) => !r.campaign);
  const choice = places.length + (loose ? 1 : 0) > 1;
  const where = choice ? v.where : 'all';
  const inPlace = rows.filter((r) => where === 'all' || (r.campaign ?? 'none') === where);
  const owners = [...new Set(rows.map((r) => r.owner))].filter((o) => o !== me.id);
  const tags = [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b));
  const words = v.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = useMemo(
    () =>
      inPlace
        .filter(
          (r) =>
            (!v.who || r.owner === v.who) &&
            (!v.rules || r.edition === v.rules) &&
            (!v.tag || r.tags.includes(v.tag)) &&
            words.every((w) =>
              `${r.name} ${r.classes} ${r.species ?? ''} ${r.tags.join(' ')} ${nameOf(r.owner)} level ${r.level}`
                .toLowerCase()
                .includes(w),
            ),
        )
        .sort(ORDER[v.sort]),
    [got.v, v, where],
  );
  const now = hits.filter((r) => !r.archived);
  const away = hits.filter((r) => r.archived);
  const narrowed = !!(v.q || v.who || v.rules || v.tag);
  const tools = rows.length >= MANY || narrowed;
  const chosen = picked ? rows.filter((r) => picked.has(r.id)) : [];
  const here = campaigns.find((c) => c.id === campaign);
  const placeName = (id?: string) => campaigns.find((c) => c.id === id)?.name;

  const open = (r: RosterRow) => `#/c/${r.id}/${r.done ? 'play' : 'build/species'}`;
  const click = (r: RosterRow) => (e: MouseEvent) => {
    if (picked) {
      e.preventDefault();
      const next = new Set(picked);
      if (!next.delete(r.id)) next.add(r.id);
      setPicked(next);
    } else if ((r.campaign ?? null) !== campaign) {
      // the sheet belongs to its own campaign, with that one's library
      e.preventDefault();
      void enter(r.campaign ?? 'none').then(() => go(open(r)));
    }
  };
  const menu = (r: RosterRow) => {
    const dm = r.campaign && campaigns.find((c) => c.id === r.campaign)?.role === 'dm';
    const l: [string, () => void][] = [
      ['Duplicate', () => void change('copy', [r], 'Copied.')],
      ['Export', () => void exported([r])],
      ['Tags…', () => setAsk({ what: 'tag', rows: [r] })],
      ...(campaigns.some((c) => c.role && c.id !== r.campaign) || r.campaign
        ? [['Move to a campaign…', () => setAsk({ what: 'move', rows: [r] })] as [string, () => void]]
        : []),
      ...(r.campaign
        ? [
            [
              'Take out of this campaign',
              () => void change('move', [r], `${r.name || 'The character'} is in no campaign now.`, { to: null }),
            ] as [string, () => void],
          ]
        : []),
      ...(dm ? [['Give to someone…', () => setAsk({ what: 'give', rows: [r] })] as [string, () => void]] : []),
      r.archived
        ? ['Bring back', () => void change('unarchive', [r], `${r.name || 'Your character'} is back in the list.`)]
        : ['Put away', () => void change('archive', [r], 'Put away. You’ll find it at the end of the list.')],
      ['Delete…', () => setAsk({ what: 'delete', rows: [r] })],
    ];
    return <More label={dots} items={l} name={`More for ${r.name || 'this character'}`} />;
  };
  const sub = (r: RosterRow) => (
    <>
      {r.owner !== me.id && where !== 'all' ? '' : r.owner !== me.id && <span>{nameOf(r.owner)}</span>}
      {where === 'all' && choice && <span>{placeName(r.campaign) ?? 'No campaign'}</span>}
      {r.tags.map((t) => (
        <span class="tag_" key={t}>
          {t}
        </span>
      ))}
    </>
  );
  const pick = (r: RosterRow) =>
    picked && (
      <span class={`tick${picked.has(r.id) ? ' on' : ''}`} aria-hidden="true">
        {picked.has(r.id) && <Icon n="check" />}
      </span>
    );
  const link = (r: RosterRow) => (
    <a href={open(r)} onClick={click(r)} role={picked ? 'checkbox' : undefined} aria-checked={picked?.has(r.id)}>
      {r.name || 'Unnamed'}
    </a>
  );
  const card = (r: RosterRow) => (
    <li class={`card${picked?.has(r.id) ? ' on' : ''}`} key={r.id} style={hue(r.hue)}>
      <div class="spine" aria-hidden="true">
        {(r.name || '?')[0].toUpperCase()}
      </div>
      <div class="in">
        <div class="cardtop">
          <h3>{link(r)}</h3>
          {picked ? pick(r) : menu(r)}
        </div>
        <p>
          {r.classes || 'No class yet'}
          {r.species && <span class="soft"> · {r.species}</span>}
        </p>
        <p class="row facts">
          <Edition_ e={r.edition} />
          {!r.done ? (
            <span>Not finished</span>
          ) : (
            r.max !== undefined && (
              <>
                <span>
                  <b>{r.hp}</b>/{r.max} HP
                </span>
                <span>
                  AC <b>{r.ac}</b>
                </span>
              </>
            )
          )}
          {sub(r)}
        </p>
        {r.done && r.max !== undefined && (
          <div class={`bar${r.hp! <= r.max / 4 ? ' low' : ''}`}>
            <i style={{ width: `${(r.hp! / Math.max(1, r.max)) * 100}%` }} />
          </div>
        )}
      </div>
    </li>
  );
  const line = (r: RosterRow) => (
    <li class={`rline${picked?.has(r.id) ? ' on' : ''}`} key={r.id} style={hue(r.hue)}>
      {pick(r)}
      <i class="hueline" aria-hidden="true" />
      <div class="grow">
        <b>{link(r)}</b>
        <small class="row facts">
          <span>{r.classes || 'No class yet'}</span>
          <Edition_ e={r.edition} />
          {!r.done && <span>Not finished</span>}
          {sub(r)}
        </small>
      </div>
      {r.done && r.max !== undefined && (
        <small class="nums">
          {r.hp}/{r.max} HP
          <br />
          AC {r.ac}
        </small>
      )}
      {!picked && menu(r)}
    </li>
  );
  const show = (l: RosterRow[]) =>
    v.list ? <ul class="panel rlines">{l.map(line)}</ul> : <ul class="cards">{l.map(card)}</ul>;
  const mine = now.filter((r) => r.owner === me.id);
  const others = owners
    .map((o) => ({ o, l: now.filter((r) => r.owner === o) }))
    .filter((g) => g.l.length)
    .sort((a, b) => nameOf(a.o).localeCompare(nameOf(b.o)));
  const none =
    narrowed || !campaign || where === 'none'
      ? []
      : (got.v?.players[campaign] ?? []).filter((p) => !rows.some((r) => r.owner === p && r.campaign === campaign));
  const elsewhere = where === 'all' ? 0 : rows.length - inPlace.length;

  return (
    <div class="home">
      <div class="pagehead">
        <h1>Characters</h1>
        <div class="row">
          <ImportCharacters onDone={got.again}>Import</ImportCharacters>
          <button class="primary" onClick={() => setMaking(true)}>
            <Icon n="plus" />
            New character
          </button>
        </div>
      </div>
      {got.error && !got.v ? <Note bad>{errorText(got.error)}</Note> : null}
      {!me.help && <Offer />}
      {!got.v && !got.error && <p>Loading…</p>}
      {got.v && !campaign && (
        <Note>
          {campaigns.some((c) => c.role) ? (
            <>
              No campaign is open. <a href="#/campaigns">Choose one</a> to see its table, map and handbook.
            </>
          ) : (
            <>
              You’re not in a campaign yet. You can make characters already, and{' '}
              <a href="#/campaigns">join a campaign</a> when there is one.
            </>
          )}
        </Note>
      )}
      {got.v && here && !narrowed && (
        <Waiting
          at={here}
          v={got.v}
          rows={rows}
          bring={(r) =>
            void change('move', [r], `${r.name || 'The character'} is in ${here.name} now.`, { to: here.id })
          }
          add={(id) =>
            void act(
              () => api('PUT', `campaigns/${here.id}/members/${id}`, { role: 'player' }),
              `${nameOf(id)} is in ${here.name} now.`,
            )
          }
        />
      )}
      {got.v && !rows.length && (
        <div class="panel stack tight" style={{ justifyItems: 'start' }}>
          <h2>No characters yet</h2>
          <p>
            You’ll be walked through race or species, abilities, background, class and gear. It takes about ten minutes,
            and you can stop at any point.
          </p>
          <p>
            Already have one on another sheet? <b>Import</b> reads a PDF, Word or text file that was filled in on a
            computer, and shows you what to check.
          </p>
          <div class="row">
            <button class="primary" onClick={() => setMaking(true)}>
              Make your first character
            </button>
            {!me.toured?.includes('start') && <button onClick={tour}>Show me around</button>}
            {mayRun && <Sample />}
          </div>
        </div>
      )}
      {(choice || tools) && (
        <div class="finder" role="search">
          {choice && (
            <select aria-label="Campaign" value={where} onChange={(e) => set({ where: e.currentTarget.value })}>
              {places.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {loose && <option value="none">Not in a campaign</option>}
              <option value="all">All campaigns</option>
            </select>
          )}
          {tools && (
            <>
              <input
                type="search"
                placeholder="Find by name, class or tag"
                aria-label="Find a character"
                value={v.q}
                onInput={(e) => set({ q: e.currentTarget.value })}
              />
              {owners.length > 0 && (
                <select aria-label="Player" value={v.who} onChange={(e) => set({ who: e.currentTarget.value })}>
                  <option value="">All players</option>
                  {[me.id, ...owners].map((o) => (
                    <option key={o} value={o}>
                      {o === me.id ? 'Mine' : nameOf(o)}
                    </option>
                  ))}
                </select>
              )}
              {new Set(rows.map((r) => r.edition)).size > 1 && (
                <select
                  aria-label="Rules"
                  value={v.rules}
                  onChange={(e) => set({ rules: e.currentTarget.value as View['rules'] })}
                >
                  <option value="">Both rules</option>
                  <option value="2014">2014 rules</option>
                  <option value="2024">2024 rules</option>
                </select>
              )}
              {tags.length > 0 && (
                <select aria-label="Tag" value={v.tag} onChange={(e) => set({ tag: e.currentTarget.value })}>
                  <option value="">All tags</option>
                  {tags.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
              <select aria-label="Order" value={v.sort} onChange={(e) => set({ sort: e.currentTarget.value as Sort })}>
                <option value="recent">Changed last</option>
                <option value="made">Newest first</option>
                <option value="name">By name</option>
                <option value="level">By level</option>
              </select>
              <Segmented
                label="Show as"
                value={v.list ? 'list' : 'cards'}
                onSet={(x) => set({ list: x === 'list' })}
                options={[
                  { id: 'cards', name: 'Cards' },
                  { id: 'list', name: 'List' },
                ]}
              />
            </>
          )}
        </div>
      )}
      {rows.length > 1 && (
        <div class="row between picking">
          {picked ? (
            <>
              <b role="status">{n_(picked.size)} chosen</b>
              <div class="row">
                <button onClick={() => setPicked(new Set(hits.map((r) => r.id)))}>All {hits.length}</button>
                <More
                  label="Do"
                  items={
                    chosen.length
                      ? [
                          ['Add a tag…', () => setAsk({ what: 'tag', rows: chosen })],
                          ['Move to a campaign…', () => setAsk({ what: 'move', rows: chosen })],
                          ['Put away', () => void change('archive', chosen, `${n_(chosen.length)} put away.`)],
                          [
                            'Bring back',
                            () => void change('unarchive', chosen, `${n_(chosen.length)} back in the list.`),
                          ],
                          ['Duplicate', () => void change('copy', chosen, 'Copied.')],
                          ['Export', () => void exported(chosen)],
                          ['Delete…', () => setAsk({ what: 'delete', rows: chosen })],
                        ]
                      : []
                  }
                />
                <button onClick={() => setPicked(null)}>Done</button>
              </div>
            </>
          ) : (
            <>
              <span class="soft">{n_(now.length)}</span>
              <button class="quiet" onClick={() => setPicked(new Set())}>
                Choose several
              </button>
            </>
          )}
        </div>
      )}
      {got.v && rows.length > 0 && !hits.length && (
        <div class="row">
          <p>{narrowed ? 'No character matches.' : 'Nobody here yet.'}</p>
          {narrowed && <button onClick={() => set({ q: '', who: '', rules: '', tag: '' })}>Show all</button>}
        </div>
      )}
      {mine.length > 0 && show(mine)}
      {others.map((g) => (
        <section key={g.o} style={{ marginTop: '2rem' }}>
          <h2 style={{ marginBottom: '.8rem' }}>{nameOf(g.o)}</h2>
          {show(g.l)}
        </section>
      ))}
      {none.length > 0 && (
        <section style={{ marginTop: '2rem' }}>
          <h2 style={{ marginBottom: '.8rem' }}>Players without a character here</h2>
          <p>{none.map(nameOf).join(', ')}</p>
        </section>
      )}
      {away.length > 0 && (
        <details class="away" open={narrowed || undefined}>
          <summary>Put away ({away.length})</summary>
          {show(away)}
        </details>
      )}
      <p class="row foot">
        {elsewhere > 0 && !narrowed && (
          <button class="aslink" onClick={() => set({ where: 'all' })}>
            {n_(elsewhere)} in other places
          </button>
        )}
        {got.v && (
          <button class="aslink" onClick={() => setBin(true)}>
            Deleted characters
          </button>
        )}
      </p>
      {making && <NewCharacter onClose={() => setMaking(false)} />}
      {bin && <Bin onClose={() => setBin(false)} back={() => got.again()} nameOf={nameOf} />}
      {ask?.what === 'delete' && (
        <Confirm
          title={
            ask.rows.length > 1 ? `Delete ${n_(ask.rows.length)}?` : `Delete ${ask.rows[0].name || 'this character'}?`
          }
          yes="Delete"
          onClose={() => setAsk(null)}
          onYes={() => {
            setPicked(null);
            void change('delete', ask.rows, 'Deleted. You can still get it back under Deleted characters.');
          }}
        >
          {ask.rows.length > 1 && <p>{ask.rows.map((r) => r.name || 'Unnamed').join(', ')}</p>}
          <p>
            You can get {ask.rows.length > 1 ? 'them' : 'it'} back under <b>Deleted characters</b>, at the end of the
            list. To only tidy up, use <b>Put away</b>.
          </p>
        </Confirm>
      )}
      {ask?.what === 'tag' && (
        <Tags rows={ask.rows} known={tags} onClose={() => setAsk(null)} change={change} now={rows} />
      )}
      {ask?.what === 'move' && <Move rows={ask.rows} onClose={() => setAsk(null)} change={change} />}
      {ask?.what === 'give' && <Give r={ask.rows[0]} onClose={() => setAsk(null)} change={change} />}
    </div>
  );
}
/** Characters and people that could be in the open campaign and aren't, each with a button that brings them in. */
function Waiting({
  at,
  v,
  rows,
  bring,
  add,
}: {
  at: CampaignCard;
  v: Roster;
  rows: RosterRow[];
  bring: (r: RosterRow) => void;
  add: (id: string) => void;
}) {
  const { me } = useApp();
  const dm = at.role === 'dm';
  const mine = rows.some((r) => r.owner === me.id && r.campaign === at.id);
  const list = [
    // one's own spare ones aren't news to someone who has a character here
    ...rows.filter((r) => r.owner === me.id && !r.campaign && !r.archived && !dm && !mine),
    ...v.rows.filter((r) => dm && r.outside && !r.archived && v.players[at.id]?.includes(r.owner)),
  ];
  const people = dm ? v.nowhere : [];
  if (!list.length && !people.length) return null;
  return (
    <section class="panel stack tight" style={{ marginBottom: '1.5rem' }}>
      <h2>Not in {at.name} yet</h2>
      <div>
        {people.map((id) => (
          <div class="line" key={id}>
            <span class="grow">
              <b>{v.names[id]}</b>
              <br />
              <small>Has a profile, but is in no campaign. Their characters come along.</small>
            </span>
            <button aria-label={`Add ${v.names[id]}`} onClick={() => add(id)}>
              Add player
            </button>
          </div>
        ))}
        {list.map((r) => (
          <div class="line" key={r.id}>
            <span class="grow">
              <b>{r.name || 'Unnamed'}</b>
              <br />
              <small>
                {[r.owner !== me.id && v.names[r.owner], r.classes || 'No class yet', `${r.edition} rules`]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <button aria-label={`Bring in ${r.name || 'Unnamed'}`} onClick={() => bring(r)}>
              Bring in
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
type Change = (what: string, list: RosterRow[], done: string, more?: object) => Promise<boolean>;

function Tags({
  rows,
  now,
  known,
  onClose,
  change,
}: {
  rows: RosterRow[];
  now: RosterRow[];
  known: string[];
  onClose: () => void;
  change: Change;
}) {
  const [t, setT] = useState('');
  // as they are after the last change
  const at = rows.map((r) => now.find((x) => x.id === r.id) ?? r);
  const have = [...new Set(at.flatMap((r) => r.tags))];
  const add = (tag: string) => {
    setT('');
    void change('tag', at, `Tagged “${tag}”.`, { tag });
  };
  const rest = known.filter((k) => !at.every((r) => r.tags.includes(k)));
  return (
    <Dialog title={rows.length > 1 ? `Tags for ${n_(rows.length)}` : `Tags for ${rows[0].name}`} onClose={onClose}>
      <div class="stack">
        <p class="soft">Your own words for sorting, such as “one-shot”, “backup” or a party’s name.</p>
        {have.length > 0 && (
          <div class="chips">
            {have.map((x) => (
              <button key={x} class="chip" onClick={() => void change('untag', at, 'Tag removed.', { tag: x })}>
                {x}
                <Icon n="close" />
                <span class="sr">remove</span>
              </button>
            ))}
          </div>
        )}
        <form
          class="row"
          style={{ alignItems: 'end' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (t.trim()) add(t.trim());
          }}
        >
          <Field label="New tag">
            <input autoFocus maxLength={40} value={t} onInput={(e) => setT(e.currentTarget.value)} />
          </Field>
          <button disabled={!t.trim()}>Add</button>
        </form>
        {rest.length > 0 && (
          <div class="chips">
            {rest.map((x) => (
              <button key={x} class="chip" onClick={() => add(x)}>
                <Icon n="plus" />
                {x}
              </button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
function Move({ rows, onClose, change }: { rows: RosterRow[]; onClose: () => void; change: Change }) {
  const { campaigns } = useApp();
  const all = (id?: string) => rows.every((r) => r.campaign === id);
  const go_ = async (to: string | undefined, name: string) => {
    onClose();
    await change('move', rows, rows.length > 1 ? `Moved to ${name}.` : `${rows[0].name || 'Moved'}: now in ${name}.`, {
      to: to ?? null,
    });
  };
  return (
    <Dialog
      title={rows.length > 1 ? `Move ${n_(rows.length)}` : `Move ${rows[0].name || 'character'}`}
      onClose={onClose}
    >
      <div class="stack">
        <p>A character is in one campaign at a time. To play them in two, duplicate them first.</p>
        <div class="stack tight">
          {campaigns
            .filter((c) => c.role && !c.archived)
            .map((c) => (
              <button key={c.id} class="movebtn" disabled={all(c.id)} onClick={() => void go_(c.id, c.name)}>
                <Dot c={c.color} />
                {c.name}
                {all(c.id) && <small>already here</small>}
              </button>
            ))}
          <button class="movebtn" disabled={all()} onClick={() => void go_(undefined, 'no campaign')}>
            <Dot />
            No campaign
          </button>
        </div>
        <small>
          What they have from a pack the new campaign doesn’t use won’t count there until its DM switches that pack on.
        </small>
      </div>
    </Dialog>
  );
}
function Give({ r, onClose, change }: { r: RosterRow; onClose: () => void; change: Change }) {
  const { me } = useApp();
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('GET', `campaigns/${r.campaign}/members`).then(setList, (e) => setError(errorText(e)));
  }, []);
  return (
    <Dialog title={`Give ${r.name || 'this character'} to`} onClose={onClose}>
      {error && <Note bad>{error}</Note>}
      <div class="stack tight">
        {list
          ?.filter((p) => p.id !== r.owner)
          .map((p) => (
            <button
              key={p.id}
              class="movebtn"
              onClick={() => {
                onClose();
                void change(
                  'give',
                  [r],
                  `${r.name || 'The character'} is ${p.id === me.id ? 'yours' : `${p.name}’s`} now.`,
                  {
                    to: p.id,
                  },
                );
              }}
            >
              {p.name}
              {p.id === me.id && <small>you</small>}
            </button>
          ))}
        {list?.length === 1 && <p>Nobody else is in this campaign yet.</p>}
      </div>
    </Dialog>
  );
}
interface Binned {
  file: string;
  at: number;
  name: string;
  edition: Edition;
  level: number;
  owner: string;
}
function Bin({ onClose, back, nameOf }: { onClose: () => void; back: () => void; nameOf: (id: string) => string }) {
  const { me, say } = useApp();
  const [list, setList] = useState<Binned[] | null>(null);
  const load = () =>
    api<Binned[]>('GET', 'roster/bin').then(setList, (e) => {
      say(errorText(e), true);
      setList([]);
    });
  useEffect(() => void load(), []);
  return (
    <Dialog title="Deleted characters" onClose={onClose}>
      {!list ? (
        <p>Loading…</p>
      ) : !list.length ? (
        <p>There are none.</p>
      ) : (
        <div>
          {list.map((b) => (
            <div class="line" key={b.file}>
              <span class="grow">
                <b>{b.name || 'Unnamed'}</b>
                <br />
                <small>
                  Level {b.level} · {b.edition} rules{b.owner !== me.id && ` · ${nameOf(b.owner)}`} · deleted{' '}
                  {new Date(b.at).toLocaleDateString()}
                </small>
              </span>
              <button
                onClick={async () => {
                  try {
                    await api('POST', 'roster/restore', { file: b.file });
                    say(`${b.name || 'The character'} is back.`);
                    back();
                    await load();
                  } catch (e) {
                    say(errorText(e), true);
                  }
                }}
              >
                Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
/** For profiles from before there was any help to choose. Answered once, then gone. */
function Offer() {
  const { me, reload, say } = useApp();
  const set = async (help: Help[]) => {
    try {
      await api('PATCH', `profiles/${me.id}`, { help });
      await reload();
      say(help.length ? 'Help is on. Change it in your settings.' : 'No help, then. You’ll find it in your settings.');
    } catch (e) {
      say(errorText(e), true);
    }
  };
  return (
    <section class="panel offer" aria-label="Help while you play">
      <p>
        <b>Want some help while you play?</b> Suggested choices, a short sheet for your turn, and reminders of what you
        can do.
      </p>
      <div class="row">
        <button class="primary" onClick={() => void set([...HELP])}>
          Help me along
        </button>
        <button onClick={() => void set([])}>No thanks</button>
      </div>
    </section>
  );
}
function NewCharacter({ onClose }: { onClose: () => void }) {
  const { me, say } = useApp();
  const [name, setName] = useState('');
  const [edition, setEdition] = useState<Edition | null>(me.rules ?? null);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const c = await api<Character>('POST', 'characters', {
        ...newCharacter(edition!, me.id, 'new'),
        name: name.trim(),
      });
      go(`#/c/${c.id}/build/species`);
    } catch (e) {
      say(errorText(e), true);
      setBusy(false);
    }
  };
  const opt = (e: Edition, text: string) => (
    <li class={edition === e ? 'on' : ''}>
      <button class="pick" aria-pressed={edition === e} onClick={() => setEdition(e)}>
        <span class="tick" aria-hidden="true">
          {edition === e && <Icon n="check" />}
        </span>
        <span>
          <Edition_ e={e} />
          <br />
          <span>{text}</span>
        </span>
      </button>
    </li>
  );
  return (
    <Dialog title="New character" onClose={onClose}>
      <Field label="Name">
        <input
          autoFocus
          maxLength={80}
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
          placeholder="You can decide later"
        />
      </Field>
      {me.rules ? (
        <p class="soft">
          For the {me.rules} rules. Which rules you see is up to you, in your <a href="#/profile">settings</a>.
        </p>
      ) : (
        <>
          <h3>Which rules is your group using?</h3>
          <ul class="picks">
            {opt('2014', 'The original fifth edition Player’s Handbook. Ability bonuses come from race.')}
            {opt('2024', 'The revised Player’s Handbook. Ability bonuses come from background.')}
          </ul>
          <Note>This can’t be changed later, because the two versions don’t mix. Ask your DM if you’re not sure.</Note>
        </>
      )}
      <div class="row end">
        <button class="primary" disabled={!edition || busy} onClick={start}>
          Start building
        </button>
      </div>
    </Dialog>
  );
}
