/** Help for people who don't know the game well: which kinds someone wants. Nobody gets any they didn't ask for. */
import type { Help, Profile } from '../shared/types.ts';
import { HELP } from '../shared/types.ts';
import { Segmented, useApp } from './ui.tsx';

const TEXT: Record<Help, [string, string]> = {
  picks: [
    'Suggested choices',
    'When you make a character or level up, good picks are marked, and one tap fills in a step.',
  ],
  quick: ['Quick view', 'A short first page on your character sheet with only what matters right now.'],
  remind: ['Reminders', 'A small note when something you have would help, such as a way to end a condition.'],
};
export const useHelp = (what: Help) => !!useApp().me.help?.includes(what);
export const helpOf = (p: Pick<Profile, 'help'>) => p.help ?? [];

/** Asked when a profile is made, and in the settings. */
export function HelpChoice({ v, set }: { v?: Help[]; set: (h: Help[]) => void }) {
  return (
    <div class="stack tight">
      <Segmented
        label="How well do you know the game?"
        value={(v ? (v.length ? 'help' : 'none') : '') as 'help' | 'none'}
        onSet={(x) => set(x === 'none' ? [] : [...HELP])}
        options={[
          { id: 'help', name: 'Help me along' },
          { id: 'none', name: 'I know it well' },
        ]}
      />
      {!!v?.length && (
        <div class="stack tight">
          {HELP.map((h) => (
            <label class="check" key={h}>
              <input
                type="checkbox"
                checked={v.includes(h)}
                onChange={(e) => set(HELP.filter((x) => (x === h ? e.currentTarget.checked : v.includes(x))))}
              />
              <span>
                <b>{TEXT[h][0]}</b>
                <br />
                <small>{TEXT[h][1]}</small>
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
