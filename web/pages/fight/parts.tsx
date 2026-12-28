/** Small pieces the fight and map pages share. */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type {
  Combatant,
  Encounter,
  Op,
  Person,
  Stats,
  Suggestion,
  TableSettings,
} from '../../../shared/fight/index.ts';
import type { Difficulty } from '../../../shared/monsters.ts';
import { clock } from '../../live.ts';

import { Icon, keepInView } from '../../ui.tsx';

export interface Full {
  e: Encounter;
  people: Record<string, Person>;
  hard: Difficulty;
  /** what players used on their own sheets, the newest first */ deeds: { at: string; text: string }[];
  suggestions: Suggestion[];
  undo: string | null;
  shown: boolean;
  settings: TableSettings;
  notes: string[];
  now: number;
}

export type Do = (op: Op) => Promise<boolean>;

export const vital = (c: Combatant, p?: Person) =>
  p ? { hp: p.hp, max: p.max, temp: p.temp, ac: p.ac } : { hp: c.hp, max: c.max, temp: c.temp, ac: c.block?.ac ?? 0 };

const statsText = (s: Stats) => {
  const all = Math.max(1, s.rounds);
  return [['The DM', s.dm, all] as const, ...s.people.map((p) => [p.name, p.ms, Math.max(1, p.rounds)] as const)];
};

export const StatsView = ({ s }: { s: Stats }) => (
  <>
    <p>
      {s.rounds} round{s.rounds === 1 ? '' : 's'} in {clock(s.ms / 1000)}.
    </p>
    <table class="data">
      <thead>
        <tr>
          <th>Who</th>
          <th>Total time</th>
          <th>Each round</th>
        </tr>
      </thead>
      <tbody>
        {statsText(s).map(([n, ms, r], i) => (
          <tr key={i}>
            <th scope="row">{n}</th>
            <td>{clock(ms / 1000)}</td>
            <td>{clock(ms / 1000 / r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </>
);

/** A menu for what isn't needed every turn. */
/** A button whose panel opens beside it and stays on the screen. */
export function Pop({
  label,
  children,
  disabled,
  class: cls = '',
  tip,
}: {
  label: ComponentChildren;
  children: (close: () => void) => ComponentChildren;
  disabled?: boolean;
  class?: string;
  tip?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (open && menu.current && ref.current ? keepInView(menu.current, ref.current) : undefined),
    [open],
  );
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
      }
    };
    addEventListener('pointerdown', away);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div class="more_" ref={ref}>
      <button aria-expanded={open} disabled={disabled} data-tip={open ? undefined : tip} onClick={() => setOpen(!open)}>
        {label}
        <Icon n="down" />
      </button>
      {open && (
        <div class={`menu ${cls}`} ref={menu} popover="manual">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export const More = ({ items, label = 'More' }: { items: [string, () => void][]; label?: string }) => (
  <Pop label={label} disabled={!items.length}>
    {(close) =>
      items.map(([t, g]) => (
        <button
          key={t}
          class="quiet"
          onClick={() => {
            close();
            g();
          }}
        >
          {t}
        </button>
      ))
    }
  </Pop>
);

export function Hard({ d }: { d: Difficulty }) {
  if (!d.xp) return null;
  return (
    <span
      data-tip={
        d.word
          ? `${d.names.map((n, i) => `${n}: ${d.budget[i].toLocaleString('en')} XP`).join('. ')}.${d.adjusted && d.adjusted !== d.xp ? ' Compared with the adjusted XP, which counts how many enemies there are.' : ''}`
          : 'Add the characters who are playing to see how hard this is.'
      }
      data-tip-title="Difficulty"
    >
      <b>{d.word || 'Add characters to rate it'}</b> · {d.xp.toLocaleString('en')} XP
      {d.adjusted && d.adjusted !== d.xp ? `, counts as ${d.adjusted.toLocaleString('en')}` : ''}
    </span>
  );
}

export const HpBar = ({ hp, max }: { hp: number; max: number }) => (
  <div class={`bar${hp * 2 <= max ? ' low' : ''}`}>
    <i style={{ width: `${Math.max(0, Math.min(100, (hp / Math.max(1, max)) * 100))}%` }} />
  </div>
);
