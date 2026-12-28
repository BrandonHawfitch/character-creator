/** Profiles and the list of characters. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentHp } from '../../shared/combat.ts';
import { compute } from '../../shared/engine.ts';
import {
  HELP,
  newCharacter,
  type Character,
  type Content,
  type Edition,
  type Help,
  type Profile,
} from '../../shared/types.ts';
import { readFiles } from '../../shared/util.ts';
import { api, flushAll, forget, loadContent, type AppState } from '../api.ts';
import { HelpChoice } from '../help.tsx';
import { hushed, unhush } from '../remind.tsx';
import { RulesChoice, rulesOf, type Rules } from '../rules.tsx';
import { setTipPrefs, Term, tipPrefs, type TipLevel } from '../tips.tsx';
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

const COLORS = ['#8c4a3b', '#3f6b57', '#4a5d8c', '#7a5a1f', '#6d4680', '#2f6d7c', '#8a3f5e', '#55612f'];

export function Gate({ state, reload, joining }: { state: AppState; reload: () => Promise<void>; joining?: boolean }) {
  const first = !state.profiles.length;
  const [adding, setAdding] = useState(first);
  const [who, setWho] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  // most groups agree on one: start from what the DM uses, if they chose
  const [rules, setRules] = useState<Rules | ''>(state.profiles.find((p) => p.role === 'dm')?.rules ?? '');
  const [help, setHelp] = useState<Help[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('');
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await f();
      forget();
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const enter = (p: Profile) => {
    if (p.hasPin) {
      setWho(p);
      setPin('');
      setError('');
    } else void run(() => api('POST', 'login', { id: p.id }));
  };
  return (
    <main class="gate">
      <h1>Loreforge</h1>
      {adding ? (
        <form
          class="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              api('POST', 'profiles', { name, pin, rules, help, color: COLORS[state.profiles.length % COLORS.length] }),
            );
          }}
        >
          <p>
            {first
              ? 'Welcome. Make the first profile: it’s the DM’s, and can see every character.'
              : 'Add your profile.'}
          </p>
          <Field label="Your name">
            <input
              required
              autoFocus
              maxLength={40}
              autoComplete="off"
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
          </Field>
          <div class="field">
            <b>Which D&D rules do you use?</b>
            <RulesChoice v={rules} set={setRules} />
            <small>
              {rules === 'both'
                ? 'You’ll choose for each character.'
                : 'You only see the ones you choose. You can switch or show both later, in your settings.'}
            </small>
          </div>
          <div class="field">
            <b>How well do you know the game?</b>
            <HelpChoice v={help} set={setHelp} />
            <small>You can change this at any time, in your settings.</small>
          </div>
          <Field label="PIN (optional)" hint="4 to 12 digits. Keeps other players out of your characters.">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={pin}
              onInput={(e) => setPin(e.currentTarget.value)}
            />
          </Field>
          {error && <Note bad>{error}</Note>}
          <div class="row">
            <button class="primary" disabled={busy || !rules || !help}>
              Start
            </button>
            {!first && (
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setError('');
                }}
              >
                Back
              </button>
            )}
          </div>
        </form>
      ) : who ? (
        <form
          class="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api('POST', 'login', { id: who.id, pin }));
          }}
        >
          <Field label={`${who.name}’s PIN`}>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              autoComplete="current-password"
              value={pin}
              onInput={(e) => setPin(e.currentTarget.value)}
            />
          </Field>
          {error && <Note bad>{error}</Note>}
          <div class="row">
            <button class="primary" disabled={busy}>
              Open
            </button>
            <button type="button" onClick={() => setWho(null)}>
              Back
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>{joining ? 'You’re joining the game. Who are you?' : 'Who’s playing?'}</p>
          <div class="people">
            {state.profiles.map((p) => (
              <button key={p.id} class="person" disabled={busy} onClick={() => enter(p)}>
                <span class="sigil" style={{ '--c': p.color } as any} aria-hidden="true">
                  {p.name[0].toUpperCase()}
                </span>
                <b>{p.name}</b>
                <small>
                  {p.role === 'dm' ? 'DM' : 'Player'}
                  {p.hasPin && ' · PIN'}
                </small>
              </button>
            ))}
          </div>
          {error && <Note bad>{error}</Note>}
          <button
            class="quiet"
            onClick={() => {
              setAdding(true);
              setPin('');
            }}
          >
            <Icon n="plus" />
            {joining ? 'I’m new here' : 'Add a profile'}
          </button>
        </>
      )}
    </main>
  );
}

export function Home() {
  const { me, profiles, say } = useApp();
  const [list, setList] = useState<Character[] | null>(null);
  const [content, setContent] = useState<Partial<Record<Edition, Content>>>({});
  const [error, setError] = useState('');
  const [making, setMaking] = useState(false);
  const [gone, setGone] = useState<Character | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useTitle('Characters');
  const load = async () => {
    try {
      await flushAll();
      const l = await api<Character[]>('GET', 'characters');
      setList(l.sort((a, b) => b.updated.localeCompare(a.updated)));
      await Promise.all(
        [...new Set(l.map((c) => c.edition))].map(async (e) => {
          const x = await loadContent(e);
          setContent((o) => ({ ...o, [e]: x.content }));
        }),
      );
    } catch (e) {
      setError(errorText(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const act = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      await load();
      say(done);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const save = (c: Character) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }));
    a.download = `${c.name || 'character'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const card = (c: Character) => {
    const k = content[c.edition];
    const s = k && compute(c, k);
    const hp = s ? currentHp(c, s) : 0;
    return (
      <li class="card" key={c.id} style={hue(c.build.levels[0]?.class)}>
        <div class="spine" aria-hidden="true">
          {(c.name || '?')[0].toUpperCase()}
        </div>
        <div class="in">
          <h3>
            <a href={`#/c/${c.id}/${c.build.done ? 'play' : 'build/species'}`}>{c.name || 'Unnamed'}</a>
          </h3>
          <p>{s?.classes.map((x) => `${x.name} ${x.level}`).join(', ') || 'No class yet'}</p>
          <p class="row" style={{ gap: '.3rem .8rem' }}>
            <Edition_ e={c.edition} />
            {!c.build.done ? (
              <span>Not finished</span>
            ) : (
              s && (
                <>
                  <span>
                    <b>{hp}</b>/{s.hp.value} HP
                  </span>
                  <span>
                    AC <b>{s.ac.value}</b>
                  </span>
                </>
              )
            )}
          </p>
          {s && c.build.done && (
            <div class={`bar${hp <= s.hp.value / 4 ? ' low' : ''}`}>
              <i style={{ width: `${(hp / Math.max(1, s.hp.value)) * 100}%` }} />
            </div>
          )}
          <div class="tools">
            <button
              class="quiet"
              onClick={() => act(() => api('POST', 'characters', { ...c, name: `${c.name} (copy)` }), 'Copied.')}
              aria-label={`Duplicate ${c.name}`}
            >
              Duplicate
            </button>
            <button class="quiet" onClick={() => save(c)} aria-label={`Export ${c.name}`}>
              Export
            </button>
            <button class="quiet danger" onClick={() => setGone(c)} aria-label={`Delete ${c.name}`}>
              Delete
            </button>
          </div>
        </div>
      </li>
    );
  };
  const mine = list?.filter((c) => c.ownerId === me.id) ?? [];
  const groups = profiles
    .filter((p) => p.id !== me.id)
    .map((p) => ({ p, l: list?.filter((c) => c.ownerId === p.id) ?? [] }))
    .filter((g) => g.l.length);
  return (
    <>
      <div class="pagehead">
        <h1>Characters</h1>
        <div class="row">
          <button onClick={() => file.current?.click()}>Import character files</button>
          <button class="primary" onClick={() => setMaking(true)}>
            <Icon n="plus" />
            New character
          </button>
        </div>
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
            void act(
              async () => {
                const wrong =
                  'isn’t a Loreforge character. Classes, spells and other content are imported in the DM workshop.';
                for (const c of await readFiles(files, 'loreforge.character', wrong))
                  await api('POST', 'characters', { ...c, ownerId: me.id });
              },
              files.length > 1 ? `${files.length} characters imported.` : 'Character imported.',
            );
        }}
      />
      {error && <Note bad>{error}</Note>}
      {!me.help && <Offer />}
      {!list && !error && <p>Loading…</p>}
      {list && !mine.length && !groups.length && (
        <div class="panel stack tight" style={{ justifyItems: 'start' }}>
          <h2>No characters yet</h2>
          <p>
            You’ll be walked through race or species, abilities, background, class and gear. It takes about ten minutes,
            and you can stop at any point.
          </p>
          <button class="primary" onClick={() => setMaking(true)}>
            Make your first character
          </button>
        </div>
      )}
      <ul class="cards">{mine.map(card)}</ul>
      {groups.map((g) => (
        <section key={g.p.id} style={{ marginTop: '2rem' }}>
          <h2 style={{ marginBottom: '.8rem' }}>{g.p.name}</h2>
          <ul class="cards">{g.l.map(card)}</ul>
        </section>
      ))}
      {making && <NewCharacter onClose={() => setMaking(false)} />}
      {gone && (
        <Confirm
          title={`Delete ${gone.name || 'this character'}?`}
          yes="Delete"
          onClose={() => setGone(null)}
          onYes={() =>
            act(async () => {
              await api('DELETE', `characters/${gone.id}`);
              forget(gone.id);
            }, 'Deleted. The file is in the trash folder on the server.')
          }
        >
          <p>It’s removed from the list and moved to the server’s trash folder.</p>
        </Confirm>
      )}
    </>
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

export function Settings({ dark, flip }: { dark: boolean; flip: () => void }) {
  const { me, profiles, reload, say } = useApp();
  const [pin, setPin] = useState('');
  const [name, setName] = useState(me.name);
  const [tips, setTips] = useState(tipPrefs);
  const tip = (p: Partial<ReturnType<typeof tipPrefs>>) => {
    setTipPrefs(p);
    setTips(tipPrefs());
  };
  useTitle('Settings');
  const run = async (f: () => Promise<unknown>, t: string) => {
    try {
      await f();
      await reload();
      say(t);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  return (
    <div class="stack" style={{ maxWidth: '40rem' }}>
      <h1>Settings</h1>
      <section class="panel stack">
        <h2>Rules</h2>
        <p>
          Which version of the D&D rules do you use? The other one is hidden in the library and wherever you make
          something.
        </p>
        <div>
          <RulesChoice
            v={rulesOf(me)}
            set={(rules) =>
              void run(
                () => api('PATCH', `profiles/${me.id}`, { rules }),
                rules === 'both' ? 'You see both versions now.' : `You only see the ${rules} rules now.`,
              )
            }
          />
        </div>
        <small>Characters and fights made for the other rules stay, and still open.</small>
      </section>
      <section class="panel stack">
        <h2>Help</h2>
        <p>For anyone who doesn’t play often. Each part can be on or off, and nothing about your characters changes.</p>
        <HelpChoice
          v={me.help ?? []}
          set={(help) =>
            void run(
              () => api('PATCH', `profiles/${me.id}`, { help }),
              help.length ? 'Your help is set.' : 'Help is off.',
            )
          }
        />
        {me.help?.includes('remind') && hushed(me.id).length > 0 && (
          <div>
            <button
              onClick={() => {
                unhush(me.id);
                say('All reminders can appear again.');
              }}
            >
              Bring back reminders you turned off
            </button>
          </div>
        )}
      </section>
      <section class="panel stack">
        <h2>Tooltips</h2>
        <p>
          Explanations that appear when you point at something, reach it with the keyboard, or press and hold it on a
          phone.
        </p>
        <div>
          <Segmented
            label="How many tooltips"
            value={tips.level}
            onSet={(level: TipLevel) => tip({ level })}
            options={[
              { id: 'off', name: 'Off' },
              { id: 'essential', name: 'Essentials' },
              { id: 'all', name: 'Everything' },
            ]}
          />
        </div>
        <p class="soft">
          {tips.level === 'off'
            ? 'None. Tapping a name still opens its full text.'
            : tips.level === 'essential'
              ? 'Rules words with a dotted underline, conditions and warnings.'
              : 'Also features, spells, items, skills and controls. Good while learning the game.'}
        </p>
        {tips.level !== 'off' && (
          <>
            <div>
              <Segmented
                label="How soon"
                value={String(tips.delay)}
                onSet={(d) => tip({ delay: Number(d) })}
                options={[
                  { id: '0', name: 'At once' },
                  { id: '350', name: 'After a moment' },
                  { id: '900', name: 'Only when I wait' },
                ]}
              />
            </div>
            <p>
              Try it: a dagger is <Term>Finesse</Term>, <Term>Light</Term> and <Term>Thrown</Term>
              {tips.level === 'all' && (
                <>
                  , and{' '}
                  <span class="chip fake" data-tip="perception" data-tip-more>
                    Perception
                  </span>{' '}
                  is a skill
                </>
              )}
              .
            </p>
          </>
        )}
        <small>Kept on this device only.</small>
      </section>
      <section class="panel stack">
        <h2>Appearance</h2>
        <div>
          <Segmented
            label="Theme"
            value={dark ? 'dark' : 'light'}
            onSet={(v) => {
              if ((v === 'dark') !== dark) flip();
            }}
            options={[
              { id: 'light', name: 'Light' },
              { id: 'dark', name: 'Dark' },
            ]}
          />
        </div>
      </section>
      <h2>Your profile</h2>
      <form
        class="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api('PATCH', `profiles/${me.id}`, { name }), 'Name saved.');
        }}
      >
        <Field label="Name">
          <input value={name} maxLength={40} onInput={(e) => setName(e.currentTarget.value)} />
        </Field>
        <div>
          <button>Save name</button>
        </div>
      </form>
      <form
        class="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api('PATCH', `profiles/${me.id}`, { pin }), pin ? 'PIN set.' : 'PIN removed.');
          setPin('');
        }}
      >
        <Field
          label={me.hasPin ? 'New PIN' : 'Set a PIN'}
          hint={me.hasPin ? 'Leave it empty to remove your PIN.' : '4 to 12 digits.'}
        >
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            value={pin}
            onInput={(e) => setPin(e.currentTarget.value)}
          />
        </Field>
        <div>
          <button disabled={!pin && !me.hasPin}>{pin || !me.hasPin ? 'Save PIN' : 'Remove PIN'}</button>
        </div>
      </form>
      {me.role === 'dm' && (
        <section class="panel">
          <h2>Everyone</h2>
          <p class="soft">
            DMs see every character and have the DM workshop, where content is created, imported and changed. Players
            can only read the library.
          </p>
          {profiles.map((p) => (
            <div class="line" key={p.id}>
              <b class="grow">{p.name}</b>
              <select
                aria-label={`${p.name}’s role`}
                style={{ width: 'auto' }}
                value={p.role}
                onChange={(e) =>
                  run(() => api('PATCH', `profiles/${p.id}`, { role: e.currentTarget.value }), 'Role changed.')
                }
              >
                <option value="player">Player</option>
                <option value="dm">DM</option>
              </select>
              {p.id !== me.id && (
                <>
                  {p.hasPin && (
                    <button onClick={() => run(() => api('PATCH', `profiles/${p.id}`, { pin: '' }), 'PIN removed.')}>
                      Clear PIN
                    </button>
                  )}
                  <button
                    class="danger"
                    onClick={() => run(() => api('DELETE', `profiles/${p.id}`), 'Profile removed.')}
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
