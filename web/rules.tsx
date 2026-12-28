/** Which rules someone plays by. The others stay out of their sight, except where something made for them is open. */
import type { Edition, Profile } from '../shared/types.ts';
import { Segmented, useApp } from './ui.tsx';

export type Rules = Edition | 'both';
export const rulesOf = (p: Pick<Profile, 'rules'>): Rules => p.rules ?? 'both';

/** The rules to start with: the only ones someone uses, or the ones they looked at last on this device. */
export const startWith = (p: Pick<Profile, 'rules'>): Edition =>
  p.rules ?? (localStorage.getItem('edition') === '2024' ? '2024' : '2014');

/** Switches between the two versions. Nothing at all for those who only use one, unless they are looking at the other. */
export function EditionPick({ v, set, label = 'Rules' }: { v?: Edition; set: (e: Edition) => void; label?: string }) {
  const { me } = useApp();
  if (me.rules && (!v || v === me.rules)) return null;
  return (
    <Segmented
      label={label}
      value={v ?? ('' as Edition)}
      onSet={(e) => {
        localStorage.setItem('edition', e);
        set(e);
      }}
      options={[
        { id: '2014', name: '2014 rules' },
        { id: '2024', name: '2024 rules' },
      ]}
    />
  );
}

/** Asked when a profile is made, and in the settings. */
export function RulesChoice({ v, set }: { v: Rules | ''; set: (r: Rules) => void }) {
  return (
    <Segmented
      label="Which rules do you use?"
      value={v as Rules}
      onSet={set}
      options={[
        { id: '2014', name: '2014' },
        { id: '2024', name: '2024' },
        { id: 'both', name: 'Both' },
      ]}
    />
  );
}
