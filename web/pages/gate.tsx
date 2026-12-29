/** Who is playing: choosing a profile, or making one. */
import { useState } from 'preact/hooks';
import type { Help, Profile } from '../../shared/types.ts';
import { api, forget, type AppState } from '../api.ts';
import { HelpChoice } from '../help.tsx';
import { RulesChoice, type Rules } from '../rules.tsx';
import { errorText, Field, Icon, Note, useTitle } from '../ui.tsx';
import { COLORS } from './campaigns.tsx';

export function Gate({
  state,
  reload,
  code,
}: {
  state: AppState;
  reload: () => Promise<void>;
  /** from the DM's QR code */ code?: string;
}) {
  const first = !state.profiles.length;
  const joining = code !== undefined;
  const [adding, setAdding] = useState(first);
  const [who, setWho] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [campaign, setCampaign] = useState('');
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
              api('POST', 'profiles', {
                name,
                pin,
                rules,
                help,
                color: COLORS[state.profiles.length % COLORS.length],
                ...(first ? { campaign } : code ? { join: code } : {}),
              }),
            );
          }}
        >
          <p>
            {first
              ? 'Welcome. Make the first profile: it’s the DM’s, and looks after everything here.'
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
          {first && (
            <Field label="Your campaign (optional)" hint="You can rename it, and add more campaigns, at any time.">
              <input
                maxLength={80}
                autoComplete="off"
                placeholder="My campaign"
                value={campaign}
                onInput={(e) => setCampaign(e.currentTarget.value)}
              />
            </Field>
          )}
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
