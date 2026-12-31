/** Campaigns: choosing one, starting one, and looking after one. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { CampaignCard, PersonRow, Profile, Roster, RosterRow } from '../../shared/types.ts';
import { api, flushAll, forget } from '../api.ts';
import { useFresh } from '../live.ts';
import { dots, More, Pop } from '../menu.tsx';
import { Confirm, Dialog, errorText, Field, go, Icon, Note, useApp, useTitle } from '../ui.tsx';
import { rulesOf } from '../rules.tsx';
import { Invite } from './dmmap/invite.tsx';
import { type Change, Give, Move } from './moving.tsx';

export const COLORS = ['#4a5d8c', '#8c4a3b', '#3f6b57', '#7a5a1f', '#6d4680', '#2f6d7c', '#8a3f5e', '#55612f'];
export const Dot = ({ c }: { c?: string }) => <i class="cdot" style={{ '--c': c } as any} aria-hidden="true" />;

/** In the header: which campaign is open, and a way to another. Left out for players who are only in one. */
export function CampaignSwitch() {
  const { campaigns, campaign, mayRun, enter } = useApp();
  const mine = campaigns.filter((c) => c.role && !c.archived);
  const now = campaigns.find((c) => c.id === campaign);
  if (now && mine.length < 2 && !mayRun) return null;
  return (
    <div class="cswitch">
      <Pop
        name={`Campaign: ${now?.name ?? 'none'}`}
        label={
          <>
            <Dot c={now?.color} />
            <span class="cname">{now?.name ?? 'No campaign'}</span>
          </>
        }
        class="cmenu"
      >
        {(close) => (
          <>
            {mine.map((c) => (
              <button
                key={c.id}
                class="quiet"
                aria-current={c.id === campaign ? 'true' : undefined}
                onClick={() => {
                  close();
                  if (c.id !== campaign) void enter(c.id, true);
                }}
              >
                <Dot c={c.color} />
                <span class="grow">
                  {c.name}
                  <br />
                  <small>{c.role === 'dm' ? 'You’re the DM' : `DM: ${c.dms.join(', ')}`}</small>
                </span>
                {c.id === campaign && <Icon n="check" />}
              </button>
            ))}
            <a class="btn quiet" href="#/campaigns" onClick={close}>
              <Icon n="gear" />
              All campaigns
            </a>
          </>
        )}
      </Pop>
    </div>
  );
}

/** Starts a small campaign that is ready to play, with a party, a map and two encounters. */
export function Sample() {
  const { me, enter, say } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      data-tip="A new campaign with a party, two encounters, a map and notes. Nothing else changes, and you can delete it afterwards."
      onClick={async () => {
        setBusy(true);
        try {
          const { id } = await api('POST', 'campaigns', { sample: rulesOf(me) === '2024' ? '2024' : '2014' });
          await enter(id);
          go('#/dm');
          say('The sample campaign is ready. Its notes are in the handbook.');
        } catch (e) {
          say(errorText(e), true);
        }
        setBusy(false);
      }}
    >
      Try a sample campaign
    </button>
  );
}
export function CampaignsPage({ path }: { path: string[] }) {
  const { campaigns } = useApp();
  const [id] = path;
  const one = campaigns.find((c) => c.id === id);
  return one ? <One key={one.id} c={one} /> : <All />;
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

function All() {
  const { campaigns, campaign, mayRun, me, enter, reload, say } = useApp();
  const [making, setMaking] = useState(false);
  useTitle('Campaigns');
  const card = (c: CampaignCard) => (
    <li class="camp" key={c.id} style={{ '--c': c.color } as any}>
      <h3>
        {c.name}
        {c.id === campaign && <span class="tag_">Open</span>}
      </h3>
      {c.about && <p class="clip">{c.about}</p>}
      <p class="soft">
        {c.dms.length ? `DM: ${c.dms.join(', ')}` : 'No DM'} · {count(c.players, 'player')} ·{' '}
        {count(c.characters, 'character')}
      </p>
      <div class="row">
        {c.role
          ? c.id !== campaign && (
              <button class="primary" onClick={() => void enter(c.id, true)}>
                Open
              </button>
            )
          : c.open &&
            !c.archived && (
              <button
                class="primary"
                onClick={async () => {
                  try {
                    await api('POST', `campaigns/${c.id}/join`, {});
                    await enter(c.id, true);
                  } catch (e) {
                    say(errorText(e), true);
                  }
                }}
              >
                Join
              </button>
            )}
        {(c.role || me.host) && (
          <a class="btn" href={`#/campaigns/${c.id}`}>
            {c.role === 'dm' || me.host ? 'Manage' : 'Details'}
          </a>
        )}
      </div>
    </li>
  );
  const mine = campaigns.filter((c) => c.role && !c.archived);
  const open = campaigns.filter((c) => !c.role && !c.archived);
  const old = campaigns.filter((c) => c.archived);
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>Campaigns</h1>
        {mayRun && (
          <div class="row">
            <Sample />
            <button class="primary" onClick={() => setMaking(true)}>
              <Icon n="plus" />
              New campaign
            </button>
          </div>
        )}
      </div>
      <p class="soft">
        Each campaign has its own characters, encounters, maps, table and handbook. The library is shared.
      </p>
      {!mine.length && (
        <Note>You’re not in a campaign yet. Join one below, or scan the QR code your DM shows you.</Note>
      )}
      {mine.length > 0 && <ul class="camps">{mine.map(card)}</ul>}
      {open.length > 0 && (
        <>
          <h2>You can join</h2>
          <ul class="camps">{open.map(card)}</ul>
        </>
      )}
      {old.length > 0 && (
        <details>
          <summary>Finished campaigns ({old.length})</summary>
          <ul class="camps">{old.map(card)}</ul>
        </details>
      )}
      <Code />
      {making && (
        <Make
          onClose={() => setMaking(false)}
          made={async (id) => {
            await reload();
            await enter(id, true);
          }}
        />
      )}
    </div>
  );
}
/** For an invitation that was read out instead of scanned. */
function Code() {
  const { enter, say } = useApp();
  const [code, setCode] = useState('');
  return (
    <form
      class="row"
      style={{ alignItems: 'end' }}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const { id } = await api('POST', 'campaigns/join', { code });
          await enter(id, true);
        } catch (x) {
          say(errorText(x), true);
        }
      }}
    >
      <Field label="Join with a code from the DM">
        <input
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={6}
          style={{ maxWidth: '10rem' }}
          value={code}
          onInput={(e) => setCode(e.currentTarget.value.toUpperCase())}
        />
      </Field>
      <button disabled={code.trim().length < 6}>Join</button>
    </form>
  );
}
interface Draft {
  name: string;
  about: string;
  color: string;
  open: boolean;
}
function Form({ v, set }: { v: Draft; set: (d: Draft) => void }) {
  return (
    <>
      <Field label="Name">
        <input required maxLength={80} value={v.name} onInput={(e) => set({ ...v, name: e.currentTarget.value })} />
      </Field>
      <Field label="About (optional)" hint="Anyone who may join can read this.">
        <textarea
          rows={3}
          maxLength={2000}
          value={v.about}
          onInput={(e) => set({ ...v, about: e.currentTarget.value })}
        />
      </Field>
      <fieldset class="swatches">
        <legend>Color</legend>
        {COLORS.map((c, i) => (
          <label key={c} style={{ '--c': c } as any}>
            <input type="radio" name="color" checked={v.color === c} onChange={() => set({ ...v, color: c })} />
            <span class="sr">Color {i + 1}</span>
          </label>
        ))}
      </fieldset>
      <label class="check">
        <input type="checkbox" checked={v.open} onChange={(e) => set({ ...v, open: e.currentTarget.checked })} />
        <span>
          <b>Anyone here can join</b>
          <br />
          <small>Off: only with your QR code, or when you add them.</small>
        </span>
      </label>
    </>
  );
}
function Make({ onClose, made }: { onClose: () => void; made: (id: string) => Promise<void> }) {
  const { campaigns } = useApp();
  const [v, set] = useState<Draft>({
    name: '',
    about: '',
    color: COLORS[campaigns.length % COLORS.length],
    open: true,
  });
  const [error, setError] = useState('');
  return (
    <Dialog title="New campaign" onClose={onClose}>
      <form
        class="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const { id } = await api('POST', 'campaigns', v);
            onClose();
            await made(id);
          } catch (x) {
            setError(errorText(x));
          }
        }}
      >
        <Form v={v} set={set} />
        {error && <Note bad>{error}</Note>}
        <div class="row end">
          <button class="primary" disabled={!v.name.trim()}>
            Start campaign
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** One character in the list of a campaign's players. */
function Who({ r, at, children }: { r: RosterRow; at?: string; children: ComponentChildren }) {
  return (
    <div class="line whose">
      <span class="grow">
        <b>{r.name || 'Unnamed'}</b>
        <br />
        <small>{[r.classes || 'No class yet', !r.done && 'not finished', at].filter(Boolean).join(' · ')}</small>
      </span>
      {children}
    </div>
  );
}

function One({ c }: { c: CampaignCard }) {
  const { me, reload, say, enter, campaign, campaigns } = useApp();
  const runs = c.role === 'dm' || !!me.host;
  const [v, set] = useState<Draft>({ name: c.name, about: c.about, color: c.color, open: c.open });
  const [ask, setAsk] = useState<'leave' | 'delete' | null>(null);
  const [inviting, setInviting] = useState(false);
  useTitle(c.name);
  const people = useFresh<Profile[]>(
    () => (runs ? api('GET', `campaigns/${c.id}/members`) : Promise.resolve([])),
    (w) => w === 'people',
    c.id,
  );
  const all = useFresh<PersonRow[]>(
    () => (runs ? api('GET', 'people') : Promise.resolve([])),
    (w) => w === 'people',
  );
  const roster = useFresh<Roster | null>(
    () => (runs ? api('GET', 'roster') : Promise.resolve(null)),
    (w) => w === 'people' || w === 'character' || w === 'content',
    c.id,
  );
  const list = (roster.v?.rows ?? []).slice().sort((x, y) => x.name.localeCompare(y.name));
  const [moving, setMoving] = useState<RosterRow | null>(null);
  const [giving, setGiving] = useState<RosterRow | null>(null);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      await reload();
      people.again();
      all.again();
      roster.again();
      if (done) say(done);
      return true;
    } catch (e) {
      say(errorText(e), true);
      return false;
    }
  };
  const member = (id: string, role: Profile['role'] | null, done: string) =>
    run(() => api('PUT', `campaigns/${c.id}/members/${id}`, { role }), done);
  const change: Change = (what, rows, done, more = {}) =>
    run(async () => {
      await flushAll();
      await api('POST', 'roster/do', { ids: rows.map((r) => r.id), do: what, ...more });
      if (what === 'move') rows.forEach((r) => forget(r.id));
    }, done);
  const open = async (r: RosterRow) => {
    if (r.campaign !== campaign) await enter(r.campaign ?? 'none');
    go(`#/c/${r.id}/${r.done ? 'play' : 'build/species'}`);
  };
  const left = all.v?.filter((p) => !people.v?.some((x) => x.id === p.id)) ?? [];
  const dirty = v.name !== c.name || v.about !== c.about || v.color !== c.color || v.open !== c.open;
  return (
    <div class="stack" style={{ maxWidth: '44rem' }}>
      <a href="#/campaigns">All campaigns</a>
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>
          <Dot c={c.color} /> {c.name}
        </h1>
        {c.role && c.id !== campaign && (
          <button class="primary" onClick={() => void enter(c.id, true)}>
            Open
          </button>
        )}
      </div>
      {c.archived && <Note>This campaign is finished. Everything in it is still here.</Note>}
      {!runs ? (
        <section class="panel stack tight">
          {c.about && <p style={{ whiteSpace: 'pre-line' }}>{c.about}</p>}
          <p class="soft">
            {c.dms.length ? `DM: ${c.dms.join(', ')}` : 'No DM'} · {count(c.players, 'player')} ·{' '}
            {count(c.characters, 'character')}
          </p>
        </section>
      ) : (
        <>
          <section class="panel stack">
            <div class="row between">
              <h2>Players and characters</h2>
              {c.id === campaign && c.role === 'dm' && !c.archived && (
                <button onClick={() => setInviting(true)}>Invite players</button>
              )}
            </div>
            <div>
              {people.v?.map((p) => {
                const more = all.v?.find((x) => x.id === p.id);
                const theirs = list.filter((r) => r.owner === p.id && !r.archived);
                const here = theirs.filter((r) => r.campaign === c.id);
                const loose = theirs.filter((r) => !r.campaign);
                const else_ = theirs.filter((r) => r.campaign && r.campaign !== c.id);
                const acts: [string, () => void][] = [
                  ...(more?.reset && p.hasPin
                    ? [
                        [
                          'Clear their PIN',
                          () =>
                            void run(() => api('PATCH', `profiles/${p.id}`, { pin: '' }), `${p.name} has no PIN now.`),
                        ] as [string, () => void],
                      ]
                    : []),
                  ...(p.id !== me.id
                    ? [
                        [
                          'Remove from this campaign',
                          () => void member(p.id, null, `${p.name} is no longer in ${c.name}.`),
                        ] as [string, () => void],
                      ]
                    : []),
                ];
                return (
                  <section class="member" key={p.id} aria-label={p.name}>
                    <div class="row nowrap">
                      <h3 class="grow">
                        {p.name}
                        {p.id === me.id && <small> (you)</small>}
                      </h3>
                      <select
                        class="fit"
                        aria-label={`${p.name}’s role`}
                        value={p.role}
                        onChange={async (e) => {
                          const el = e.currentTarget;
                          if (!(await member(p.id, el.value as Profile['role'], 'Role changed.'))) el.value = p.role;
                        }}
                      >
                        <option value="player">Player</option>
                        <option value="dm">DM</option>
                      </select>
                      {acts.length > 0 && <More label={dots} items={acts} name={`More for ${p.name}`} />}
                    </div>
                    {here.map((r) => (
                      <Who key={r.id} r={r}>
                        <More
                          label={dots}
                          name={`More for ${r.name || 'this character'}`}
                          items={[
                            ['Open the sheet', () => void open(r)],
                            ['Move or copy to a campaign…', () => setMoving(r)],
                            ['Give to someone…', () => setGiving(r)],
                            [
                              'Take out of this campaign',
                              () =>
                                void change('move', [r], `${r.name || 'The character'} is in no campaign now.`, {
                                  to: null,
                                }),
                            ],
                          ]}
                        />
                      </Who>
                    ))}
                    {!here.length && c.role === 'dm' && p.role === 'player' && (
                      <p class="soft">No character in this campaign yet.</p>
                    )}
                    {loose.map((r) => (
                      <Who key={r.id} r={r} at="In no campaign">
                        <button
                          aria-label={`Bring in ${r.name || 'Unnamed'}`}
                          onClick={() =>
                            void change('move', [r], `${r.name || 'The character'} is in ${c.name} now.`, { to: c.id })
                          }
                        >
                          Bring in
                        </button>
                      </Who>
                    ))}
                    {else_.length > 0 && (
                      <details>
                        <summary>In your other campaigns ({else_.length})</summary>
                        {else_.map((r) => (
                          <Who
                            key={r.id}
                            r={r}
                            at={`In ${campaigns.find((x) => x.id === r.campaign)?.name ?? 'another campaign'}`}
                          >
                            <button aria-label={`Move or copy ${r.name || 'Unnamed'}`} onClick={() => setMoving(r)}>
                              Move or copy…
                            </button>
                          </Who>
                        ))}
                      </details>
                    )}
                  </section>
                );
              }) ?? <p>Loading…</p>}
            </div>
            {left.length > 0 && (
              <details class="others" open={left.length <= 4 || undefined}>
                <summary>Not in this campaign ({left.length})</summary>
                {left.map((p) => (
                  <div class="line" key={p.id}>
                    <span class="grow">
                      <b>{p.name}</b>
                      <br />
                      <small>
                        {p.campaigns.length
                          ? `In ${p.campaigns.join(', ')}`
                          : `In no campaign · ${
                              p.characters
                                ? p.characters === 1
                                  ? '1 character, who comes along'
                                  : `${p.characters} characters, who come along`
                                : 'no characters yet'
                            }`}
                      </small>
                    </span>
                    <button
                      aria-label={`Add ${p.name}`}
                      onClick={() => void member(p.id, 'player', `${p.name} is in ${c.name} now.`)}
                    >
                      Add
                    </button>
                  </div>
                ))}
              </details>
            )}
            {c.role !== 'dm' && <small>Only a DM of this campaign sees the characters in it.</small>}
            <small>
              A DM sees every character here and runs the table. Anyone removed keeps their characters, outside the
              campaign.
            </small>
          </section>
          <section class="panel stack">
            <h2>Content</h2>
            <p>The library is shared by all campaigns. Each one can leave out packs it doesn’t use.</p>
            {c.id === campaign && c.role === 'dm' ? (
              <div>
                <a class="btn" href="#/workshop/packs">
                  Choose packs
                </a>
              </div>
            ) : (
              <small>Open this campaign to choose its packs.</small>
            )}
          </section>
          <form
            class="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api('PATCH', `campaigns/${c.id}`, v), 'Saved.');
            }}
          >
            <h2>Name and look</h2>
            <Form v={v} set={set} />
            <div>
              <button class={dirty ? 'primary' : ''} disabled={!dirty || !v.name.trim()}>
                Save
              </button>
            </div>
          </form>
        </>
      )}
      <section class="panel stack">
        <h2>{runs ? 'Finish or leave' : 'Leave'}</h2>
        <div class="row">
          {runs && (
            <button
              onClick={() =>
                void run(
                  () => api('PATCH', `campaigns/${c.id}`, { archived: !c.archived }),
                  c.archived ? 'It’s back among your campaigns.' : 'Moved to finished campaigns.',
                )
              }
            >
              {c.archived ? 'Continue this campaign' : 'Mark as finished'}
            </button>
          )}
          {c.role && <button onClick={() => setAsk('leave')}>Leave</button>}
          {runs && (
            <button class="danger" onClick={() => setAsk('delete')}>
              Delete
            </button>
          )}
        </div>
        {runs && <small>A finished campaign keeps everything, and is out of the way.</small>}
      </section>
      {moving && <Move rows={[moving]} onClose={() => setMoving(null)} change={change} />}
      {giving && <Give r={giving} onClose={() => setGiving(null)} change={change} />}
      {inviting && <Invite onClose={() => setInviting(false)} />}
      {ask === 'leave' && (
        <Confirm
          title={`Leave ${c.name}?`}
          yes="Leave"
          onClose={() => setAsk(null)}
          onYes={() => void run(() => api('POST', `campaigns/${c.id}/leave`, {})).then((ok) => ok && go('#/campaigns'))}
        >
          <p>Your characters come with you, outside of any campaign. You can join again later.</p>
        </Confirm>
      )}
      {ask === 'delete' && (
        <Confirm
          title={`Delete ${c.name}?`}
          yes="Delete campaign"
          onClose={() => setAsk(null)}
          onYes={() =>
            void run(() => api('DELETE', `campaigns/${c.id}`), 'Deleted.').then((ok) => ok && go('#/campaigns'))
          }
        >
          <p>
            Its encounters, maps, handbook, messages and tournament go. They move to the server’s trash folder. Players
            keep their {count(c.characters, 'character')}. The library doesn’t change.
          </p>
          <p>
            To put it out of the way without losing anything, choose <b>Mark as finished</b> instead.
          </p>
        </Confirm>
      )}
    </div>
  );
}

/** For whoever looks after this copy of the app: everyone who has a profile. */
export function Everyone() {
  const { me, reload, say } = useApp();
  const list = useFresh<PersonRow[]>(
    () => api('GET', 'people'),
    (w) => w === 'people',
  );
  const [gone, setGone] = useState<PersonRow | null>(null);
  const run = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      await reload();
      list.again();
      say(done);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const put = (p: PersonRow, b: object, done: string) => void run(() => api('PATCH', `profiles/${p.id}`, b), done);
  return (
    <section class="panel stack">
      <h2>Everyone</h2>
      <p class="soft">You look after this copy of Loreforge, as a host. A host manages every profile and campaign.</p>
      <div>
        {list.v?.map((p) => {
          const acts: [string, () => void][] = [
            p.host
              ? ['Stop being a host', () => put(p, { host: false }, 'Changed.')]
              : ['Make them a host too', () => put(p, { host: true }, `${p.name} is a host now.`)],
          ];
          if (!p.host && p.role !== 'dm')
            acts.push(
              p.runs
                ? ['Don’t let them start campaigns', () => put(p, { runs: false }, 'Changed.')]
                : ['Let them start campaigns', () => put(p, { runs: true }, `${p.name} can start campaigns now.`)],
            );
          if (p.hasPin && p.id !== me.id) acts.push(['Clear their PIN', () => put(p, { pin: '' }, 'PIN removed.')]);
          if (p.id !== me.id) acts.push(['Remove their profile', () => setGone(p)]);
          return (
            <div class="line" key={p.id}>
              <span class="grow">
                <b>{p.name}</b>
                <small>
                  {p.host ? ' host' : p.runs ? ' can start campaigns' : ''}
                  <br />
                  {p.campaigns.join(', ') || 'In no campaign'} · {count(p.characters, 'character')}
                </small>
              </span>
              <More label={dots} items={acts} name={`More for ${p.name}`} />
            </div>
          );
        }) ?? <p>Loading…</p>}
      </div>
      {gone && (
        <Confirm
          title={`Remove ${gone.name}?`}
          yes="Remove"
          onClose={() => setGone(null)}
          onYes={() => void run(() => api('DELETE', `profiles/${gone.id}`), 'Profile removed.')}
        >
          <p>
            {gone.characters
              ? `${gone.name} still has ${count(gone.characters, 'character')}. Delete them or give them to someone else first.`
              : 'They lose access. Their messages and votes stay where they were.'}
          </p>
        </Confirm>
      )}
    </section>
  );
}
