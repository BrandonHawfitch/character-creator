/** What someone can set for themselves, and for a host, everyone's profiles. */
import { useEffect, useState } from 'preact/hooks';
import { AboutPanel } from '../about.tsx';
import { api } from '../api.ts';
import { HelpChoice } from '../help.tsx';
import { hushed, unhush } from '../remind.tsx';
import { RulesChoice, rulesOf } from '../rules.tsx';
import { setTipPrefs, Term, tipPrefs, type TipLevel } from '../tips.tsx';
import { errorText, Field, Segmented, useApp, useTitle } from '../ui.tsx';
import { Everyone } from './campaigns.tsx';

export function Settings({
  dark,
  flip,
  about,
}: {
  dark: boolean;
  flip: () => void;
  /** go to what version this is */ about?: boolean;
}) {
  const { me, reload, say } = useApp();
  const [pin, setPin] = useState('');
  const [name, setName] = useState(me.name);
  const [tips, setTips] = useState(tipPrefs);
  const tip = (p: Partial<ReturnType<typeof tipPrefs>>) => {
    setTipPrefs(p);
    setTips(tipPrefs());
  };
  useTitle('Settings');
  useEffect(() => {
    if (!about) return;
    // after the page has gone to its top, as it does for every new address
    const t = setTimeout(() => document.getElementById('about')?.scrollIntoView(), 60);
    return () => clearTimeout(t);
  }, [about]);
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
      {me.host && <Everyone />}
      <AboutPanel />
    </div>
  );
}
