/** Shared pieces: dialogs, rolls, breakdowns, pick lists, rules text. */
import { createContext, type ComponentChildren, type JSX } from 'preact';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { rollD20, rollDice, type Roll } from '../shared/combat.ts';
import { signed, type Pick } from '../shared/engine.ts';
import type { CampaignCard, Character, Content, Edition, Profile, Sheet, Stat } from '../shared/types.ts';
import type { Live } from './api.ts';
import { explain, plainText } from './tips.tsx';

// ---------------------------------------------------------------- context

interface CharCtx {
  c: Character;
  live: Live;
  sheet: Sheet;
  content: Content;
  update: Live['update'];
}
export const CharContext = createContext<CharCtx>(null as unknown as CharCtx);
export const useChar = () => useContext(CharContext);

type Mode = 'normal' | 'adv' | 'dis';
export interface AppCtx {
  me: Profile;
  profiles: Profile[];
  reload: () => Promise<void>;
  campaigns: CampaignCard[];
  /** the open one; null outside of any */ campaign: string | null;
  mayRun: boolean;
  /** Opens a campaign, or 'none'. home: and goes to its start. */
  enter: (id: string, home?: boolean) => Promise<void>;
  say: (text: string, bad?: boolean) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  /** d20 test. Advantage that always applies is added by itself. */
  roll: (stat: Stat & { adv?: string[]; dis?: string[] }, label: string, crit?: number) => Roll;
  dice: (expr: string, label: string, crit?: boolean) => Roll;
}
export const AppContext = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(AppContext);
const always = (l?: string[]) => !!l?.some((x) => !x.includes(': '));
export function modeFor(chosen: Mode, s: { adv?: string[]; dis?: string[] }): Mode {
  const up = chosen === 'adv' || always(s.adv);
  const down = chosen === 'dis' || always(s.dis);
  return up === down ? 'normal' : up ? 'adv' : 'dis';
}
export { rollD20, rollDice, type Roll };

/** Whatever is typed or chosen here isn’t a shortcut. */
export const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement;
  return (
    !!t.closest?.('input:not([type=checkbox], [type=radio]), textarea, select, dialog, [contenteditable]') ||
    !!document.querySelector('dialog[open]')
  );
};
export const go = (hash: string) => {
  location.hash = hash;
};
export function useMedia(q: string) {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const x = matchMedia(q);
    const f = () => set(x.matches);
    x.addEventListener('change', f);
    return () => x.removeEventListener('change', f);
  }, [q]);
  return m;
}
/** On a phone a row of tabs can be wider than the screen: brings the one that is open into view. */
export function useTabInView(tab?: string) {
  useEffect(() => {
    const a = document.querySelector<HTMLElement>('.tabs.plain a[aria-current]');
    if (a?.parentElement) a.parentElement.scrollLeft = a.offsetLeft - a.parentElement.offsetLeft - 60;
  }, [tab]);
}
export function useTitle(t: string) {
  useEffect(() => {
    document.title = t ? `${t} · Loreforge` : 'Loreforge';
  }, [t]);
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const HUES: Record<string, number> = {
  artificer: 65,
  barbarian: 28,
  bard: 345,
  cleric: 95,
  druid: 135,
  fighter: 45,
  monk: 195,
  paladin: 80,
  ranger: 155,
  rogue: 280,
  sorcerer: 15,
  warlock: 312,
  wizard: 250,
};
export const hue = (cls?: string) =>
  ({
    '--hue': String(cls ? (HUES[cls] ?? [...cls].reduce((n, x) => n + x.charCodeAt(0) * 7, 0) % 360) : 75),
  }) as JSX.CSSProperties;

// ---------------------------------------------------------------- small things

const ICONS: Record<string, string> = {
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 7.500v.5',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  vote: 'M4 20h16M6 16V9M12 16V4M18 16v-5',
  ask: 'M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17v.5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2h-2z',
  map: 'M9 4 3.500 6.500v13L9 17l6 3 5.500-2.500v-13L15 7zM9 4v13M15 7v13',
  target: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 2v6M12 16v6M2 12h6M16 12h6',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hide: 'M3 3l18 18M10 5.300A9.500 9.500 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.700M6 7.500A17 17 0 0 0 2 12s4 7 10 7a9.500 9.500 0 0 0 4-.9M10 10a3 3 0 0 0 4 4',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1.500 1.500M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1.500-1.500',
  heart: 'M12 20S4 15 4 9a4 4 0 0 1 8-1.500A4 4 0 0 1 20 9c0 6-8 11-8 11z',
  skull: 'M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14zM9 11v1M15 11v1M12 15v1',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  quick: 'M13 3L5 14h6l-1 7 8-11h-6z',
  more: 'M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  play: 'M14.5 4 20 3l-1 5.500L9 18.500 5.500 15zM4 13l7 7M7 17l-4 4',
  abilities: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21c0-5 3.500-8 8-8s8 3 8 8',
  spells: 'M12 3l2.200 6.300L21 11l-6.800 1.700L12 19l-2.200-6.300L3 11l6.800-1.700zM19 16v5M16.500 18.500h5',
  items: 'M6 9h12l1.500 12h-15zM9 9V7a3 3 0 0 1 6 0v2M9 14h6',
  features: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM9 9h6M9 13h6',
  about: 'M4 20l1-5L16 4l4 4L9 19z',
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 5L4 10l5 5M4 10h11a4.500 4.500 0 0 1 0 9h-4',
  theme: 'M20 14A8.500 8.500 0 0 1 10 4a8.500 8.500 0 1 0 10 10z',
  check: 'M5 13l4 4L19 7',
  right: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  dn: 'M12 5v14M6 13l6 6 6-6',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zM8 14.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  edit: 'M4 20l1-5L16 4l4 4L9 19z',
  star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z',
  up: 'M12 19V5M6 11l6-6 6 6',
  d20: 'M12 2.500 20.500 7v10L12 21.500 3.500 17V7zM12 7l5 8.500H7zM12 2.500V7M3.500 7 12 7l8.500 0M3.500 17l3.500-1.500M20.500 17 17 15.500M12 21.500l-5-6M12 21.500l5-6',
};
export const Icon = ({ n }: { n: string }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[n]} />
  </svg>
);
/** Says which rules something is for. Someone who only uses those doesn’t need telling. */
export function Edition_({ e, always }: { e: Edition; always?: boolean }) {
  const app = useContext(AppContext) as AppCtx | null;
  if (!always && app?.me.rules === e) return null;
  return <span class={`edition e${e}`}>{e} rules</span>;
}
export const Note = ({ children, bad }: { children: ComponentChildren; bad?: boolean }) => (
  <p class={`note${bad ? ' bad' : ''}`} role={bad ? 'alert' : undefined}>
    {children}
  </p>
);
export function Field({
  label,
  hint,
  tip,
  children,
}: {
  label: string;
  hint?: string;
  tip?: string;
  children: ComponentChildren;
}) {
  return (
    <label class="field">
      <span data-tip={tip}>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
/** A number box you can type in freely; the value is kept when you leave it or press Enter. */
export function NumberInput({
  value,
  min = 0,
  max = 9999,
  onSet,
  label,
  id,
}: {
  value: number;
  min?: number;
  max?: number;
  onSet: (n: number) => void;
  label?: string;
  id?: string;
}) {
  const [t, setT] = useState(String(value));
  useEffect(() => setT(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(t));
    if (t.trim() === '' || !Number.isFinite(n)) return setT(String(value));
    const v = Math.min(max, Math.max(min, n));
    setT(String(v));
    if (v !== value) onSet(v);
  };
  return (
    <input
      id={id}
      class="num"
      type="text"
      inputMode={min < 0 ? 'text' : 'numeric'}
      value={t}
      aria-label={label}
      onInput={(e) => setT(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
      onFocus={(e) => e.currentTarget.select()}
    />
  );
}
export function Segmented<T extends string>({
  label,
  value,
  options,
  onSet,
}: {
  label: string;
  value: T;
  options: { id: T; name: ComponentChildren; tip?: string }[];
  onSet: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset class="seg">
      <legend class="sr">{label}</legend>
      {options.map((o) => (
        <label key={o.id} class={value === o.id ? 'on' : ''} data-tip={o.tip}>
          <input type="radio" name={name} checked={value === o.id} onChange={() => onSet(o.id)} />
          {o.name}
        </label>
      ))}
    </fieldset>
  );
}

export function Dialog({
  title,
  onClose,
  children,
  wide,
}: {
  title: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => (back?.isConnected ? back.focus() : undefined);
  }, []);
  return (
    <dialog
      ref={ref}
      class={wide ? 'wide' : ''}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="dialog">
        <header>
          <h2 id={id}>{title}</h2>
          <button class="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon n="close" />
          </button>
        </header>
        <div class="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
export function Confirm({
  title,
  children,
  yes,
  onYes,
  onClose,
}: {
  title: string;
  children: ComponentChildren;
  yes: string;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <div class="row end">
        <button onClick={onClose}>Cancel</button>
        <button
          class="primary"
          onClick={() => {
            onClose();
            onYes();
          }}
        >
          {yes}
        </button>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- rules text (a little Markdown, never HTML)

const inline = (t: string): ComponentChildren[] =>
  t.split(/(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/).map((p) => {
    if (/^\*\*\*.+\*\*\*$/.test(p))
      return (
        <strong>
          <em>{p.slice(3, -3)}</em>
        </strong>
      );
    if (/^\*\*.+\*\*$/.test(p)) return <strong>{p.slice(2, -2)}</strong>;
    if (/^(\*.+\*|_.+_)$/.test(p)) return <em>{p.slice(1, -1)}</em>;
    return p;
  });
export function Prose({ text }: { text?: string }) {
  if (!text) return null;
  const out: ComponentChildren[] = [];
  let list: ComponentChildren[] = [];
  let table: string[][] = [];
  const flush = () => {
    if (list.length) out.push(<ul>{list}</ul>);
    if (table.length) {
      const [h, ...rows] = table;
      out.push(
        <div class="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {h.map((x) => (
                  <th>{inline(x)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  {r.map((x) => (
                    <td>{inline(x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    }
    list = [];
    table = [];
  };
  for (const raw of text.split(/\n+/)) {
    const l = raw.trim();
    if (!l) continue;
    if (/^\|?.+\|.+/.test(l) && (l.startsWith('|') || table.length || l.split(' | ').length > 1)) {
      if (list.length) flush();
      if (!/^[\s|:-]+$/.test(l))
        table.push(
          l
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((x) => x.trim()),
        );
      continue;
    }
    const li = /^[-•*]\s+(.*)/.exec(l);
    if (li) {
      if (table.length) flush();
      list.push(<li>{inline(li[1])}</li>);
      continue;
    }
    flush();
    const h = /^#{1,6}\s+(.*)/.exec(l);
    out.push(
      h ? (
        <p>
          <strong>{inline(h[1])}</strong>
        </p>
      ) : (
        <p>{inline(l)}</p>
      ),
    );
  }
  flush();
  return <div class="prose">{out}</div>;
}

// ---------------------------------------------------------------- numbers that explain themselves

export const fmt = (n: number, sign?: boolean) => (sign ? signed(n) : String(n));
export function Breakdown({
  title,
  stat,
  id,
  sign,
  onClose,
  notes,
  unit,
}: {
  title: string;
  stat: Stat & { adv?: string[]; dis?: string[] };
  id?: string;
  sign?: boolean;
  onClose: () => void;
  notes?: ComponentChildren;
  unit?: string;
}) {
  const { c, update } = useChar();
  const calc = stat.calculated ?? stat.value;
  const set = (n: number | null) =>
    update((x) => {
      const o = { ...x.overrides };
      if (n === null) delete o[id!];
      else o[id!] = n;
      return { ...x, overrides: o };
    });
  return (
    <Dialog title={title} onClose={onClose}>
      <table class="parts">
        <tbody>
          {stat.parts.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.label}</th>
              <td>{typeof p.value === 'number' ? (i === 0 && !sign ? p.value : signed(p.value)) : p.value}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{stat.calculated !== undefined ? 'Calculated' : 'Total'}</th>
            <td>
              {fmt(calc, sign)}
              {unit}
            </td>
          </tr>
        </tfoot>
      </table>
      {stat.adv?.map((a) => (
        <p>
          <b>Advantage</b> {a}
        </p>
      ))}
      {stat.dis?.map((a) => (
        <p>
          <b>Disadvantage</b> {a}
        </p>
      ))}
      {notes}
      {id && (
        <div class="override">
          <Field
            label="Set by hand"
            hint={
              c.overrides[id] !== undefined
                ? 'This replaces the calculated value until you clear it.'
                : 'Only if the calculated value is wrong for your table.'
            }
          >
            <NumberInput value={stat.value} min={-20} onSet={(n) => set(n === calc ? null : n)} />
          </Field>
          {c.overrides[id] !== undefined && (
            <button onClick={() => set(null)}>Use calculated ({fmt(calc, sign)})</button>
          )}
        </div>
      )}
    </Dialog>
  );
}
/** A number that opens its breakdown. A hand-set value has a mark and says so. */
export function StatButton({
  title,
  short,
  stat,
  id,
  sign,
  big,
  unit,
  notes,
}: {
  title: string;
  /** for a narrow screen */ short?: string;
  stat: Stat & { adv?: string[]; dis?: string[] };
  id?: string;
  sign?: boolean;
  big?: boolean;
  unit?: string;
  notes?: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const by = stat.calculated !== undefined;
  return (
    <>
      <button
        class={`stat${big ? ' big' : ''}${by ? ' byhand' : ''}`}
        data-tip={explain(title)}
        data-tip-more
        onClick={() => setOpen(true)}
        aria-label={`${title}: ${fmt(stat.value, sign)}${unit ?? ''}${by ? ', set by hand' : ''}. Show how it’s worked out`}
      >
        <span class="stat-v">
          {fmt(stat.value, sign)}
          {unit && <small>{unit}</small>}
          {by && <sup aria-hidden="true">✎</sup>}
        </span>
        <span class="stat-l">
          {short ? (
            <>
              <span class="roomy">{title}</span>
              <span class="narrow">{short}</span>
            </>
          ) : (
            title
          )}
        </span>
      </button>
      {open && <Breakdown {...{ title, stat, id, sign, notes, unit }} onClose={() => setOpen(false)} />}
    </>
  );
}
/** Name opens the breakdown; the number rolls. */
export function RollRow({
  title,
  stat,
  id,
  mark,
  sub,
}: {
  title: string;
  stat: Stat & { adv?: string[]; dis?: string[]; prof?: number };
  id?: string;
  mark?: boolean;
  sub?: string;
}) {
  const [open, setOpen] = useState(false);
  const { roll } = useApp();
  const p = stat.prof ?? 0;
  const word = p === 2 ? 'expertise' : p === 1 ? 'proficient' : p === 0.5 ? 'half proficiency' : '';
  const a = modeFor('normal', stat);
  return (
    <div class="rollrow">
      {mark && (
        <span class={`pip p${p === 0.5 ? 'h' : p}`} data-tip={`${title}: ${word || 'not proficient'}`} data-tip-more />
      )}
      <button
        class="rowname"
        data-tip={explain(title)}
        data-tip-more
        onClick={() => setOpen(true)}
        aria-label={`${title}${word ? `, ${word}` : ''}. Show how it’s worked out`}
      >
        {title}
        {sub && <small> {sub}</small>}
        {stat.calculated !== undefined && <span data-tip="Set by hand"> ✎</span>}
      </button>
      {(stat.adv || stat.dis) && (
        <span
          class="flag"
          role="img"
          aria-label={
            a === 'adv' ? 'advantage' : a === 'dis' ? 'disadvantage' : 'sometimes has advantage or disadvantage'
          }
          data-tip={[
            ...(stat.adv ?? []).map((x) => `Advantage: ${x}`),
            ...(stat.dis ?? []).map((x) => `Disadvantage: ${x}`),
          ].join('. ')}
        >
          {a === 'adv' ? 'ADV' : a === 'dis' ? 'DIS' : '*'}
        </span>
      )}
      <button class="rollbtn" onClick={() => roll(stat, title)} aria-label={`Roll ${title}, ${signed(stat.value)}`}>
        {signed(stat.value)}
      </button>
      {open && <Breakdown title={title} stat={stat} id={id} sign onClose={() => setOpen(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- picking things

/** A pick that has to name something, and can be made again for something else. */
function Each({
  p,
  blocked,
  chosen,
  onPick,
}: {
  p: Pick;
  blocked: boolean;
  chosen: string[];
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const { label, items } = p.each!;
  const list = items.filter((i) => !chosen.includes(i.id) && (!s || i.name.toLowerCase().includes(s)));
  const n = chosen.filter((id) => id.startsWith(`${p.id}:`)).length;
  const pick = (id: string) => {
    onPick(id);
    setQ('');
  };
  return (
    <>
      <button class="pick" aria-expanded={open} disabled={blocked} onClick={() => setOpen(!open)}>
        <span class="tick" aria-hidden="true">
          <Icon n={open ? 'down' : 'plus'} />
        </span>
        <span>
          <b>{p.name}</b>
          <small>
            {p.locked ??
              (n
                ? `${n} chosen. Take it again for another item.`
                : 'Choose an item. You can take this more than once.')}
          </small>
        </span>
      </button>
      {open && !blocked && (
        <div class="stack tight eachlist">
          <details>
            <summary>How it works</summary>
            <Prose text={p.text} />
          </details>
          <input
            type="search"
            placeholder={`Search ${items.length} items, or type another`}
            aria-label={label}
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
          <ul class="picks" aria-label={label}>
            {[...list]
              .sort((a, b) => Number(!!a.locked) - Number(!!b.locked))
              .map((i) => (
                <li key={i.id}>
                  <button
                    class="pick"
                    disabled={!!i.locked}
                    data-tip={plainText(i.text)}
                    data-tip-title={i.name}
                    data-tip-more
                    onClick={() => pick(i.id)}
                  >
                    <span class="tick" aria-hidden="true" />
                    <span>
                      <b>{i.name}</b>
                      <small>{i.locked ?? i.note}</small>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
          {q.trim() && !items.some((i) => i.name.toLowerCase() === s) && (
            <div>
              <button onClick={() => pick(`${p.id}:~${q.trim().slice(0, 80)}`)}>
                <Icon n="plus" />
                Use “{q.trim()}”
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
/** Cards for picking one or more entries, with search once the list is long. Text opens on request. */
export function PickList({
  picks,
  chosen,
  count,
  onChange,
  open: unfolded,
  label,
  empty,
  why = {},
}: {
  picks: Pick[];
  chosen: string[];
  count: number;
  onChange: (ids: string[]) => void;
  /** show every option, also when it is decided */
  open?: boolean;
  label: string;
  empty?: string;
  /** what is suggested, with the reason: shown first */ why?: Record<string, string>;
}) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(!!unfolded);
  const [open, setOpen] = useState<string | null>(null);
  const done = count === 1 && chosen.length === 1 && !all;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = done
      ? picks.filter((p) => chosen.includes(p.id))
      : s
        ? picks.filter((p) => p.name.toLowerCase().includes(s) || p.source?.toLowerCase().includes(s))
        : picks;
    return [...list].sort(
      (a, b) =>
        (done ? 0 : Number(b.id in why) - Number(a.id in why)) ||
        Number(!!a.locked && !chosen.includes(a.id)) - Number(!!b.locked && !chosen.includes(b.id)),
    );
  }, [picks, q, done, chosen, why]);
  const toggle = (id: string) => {
    if (chosen.includes(id)) onChange(chosen.filter((x) => x !== id));
    else if (count === 1) {
      onChange([id]);
      setAll(!!unfolded);
      setQ('');
    } else if (chosen.length < count) onChange([...chosen, id]);
  };
  if (!picks.length)
    return <Note>{empty ?? 'Nothing in the library fits this yet. A DM can add content in the Workshop.'}</Note>;
  return (
    <div class="picklist">
      {!done && picks.length > 9 && (
        <input
          type="search"
          placeholder={`Search ${picks.length} options`}
          aria-label={`Search ${label}`}
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
      )}
      <ul class="picks" aria-label={label}>
        {shown.map((p) => {
          const on = chosen.includes(p.id);
          const blocked = !on && (!!p.locked || (count > 1 && chosen.length >= count));
          if (p.each)
            return (
              <li key={p.id} class="eachof">
                <Each p={p} blocked={blocked} chosen={chosen} onPick={(id) => onChange([...chosen, id])} />
              </li>
            );
          return (
            <li key={p.id} class={on ? 'on' : ''}>
              <button
                class="pick"
                data-tip={p.text ? plainText(p.text) : undefined}
                data-tip-title={p.name}
                data-tip-more
                aria-pressed={on}
                disabled={blocked}
                onClick={() => toggle(p.id)}
              >
                <span class="tick" aria-hidden="true">
                  {on && <Icon n="check" />}
                </span>
                <span>
                  <b>{p.name}</b>
                  {p.source && <small> {p.source}</small>}
                  {p.locked && !on && <small class="locked">{p.locked}</small>}
                  {p.id in why && !on && <Suggested why={why[p.id]} />}
                </span>
              </button>
              {p.text && (
                <button
                  class="more"
                  aria-expanded={open === p.id}
                  aria-label={`About ${p.name}`}
                  onClick={() => setOpen(open === p.id ? null : p.id)}
                >
                  {open === p.id ? 'Hide' : 'Read'}
                </button>
              )}
              {open === p.id && <Prose text={p.text} />}
            </li>
          );
        })}
      </ul>
      {!shown.length && <Note>No matches for “{q}”.</Note>}
      {done && picks.length > 1 && (
        <button class="quiet" onClick={() => setAll(true)}>
          Change
        </button>
      )}
    </div>
  );
}
/** The mark on something suggested, with the reason if there is one. */
export const Suggested = ({ why }: { why?: string }) => (
  <small class="sug">
    <b>Suggested</b>
    {why && ` ${why}`}
  </small>
);
export function Chips({
  picks,
  chosen,
  count,
  onChange,
  label,
  why = {},
}: {
  picks: Pick[];
  chosen: string[];
  count: number;
  onChange: (ids: string[]) => void;
  label: string;
  why?: Record<string, string>;
}) {
  return (
    <div class="chips" role="group" aria-label={label}>
      {picks.map((p) => {
        const on = chosen.includes(p.id);
        const full = !on && chosen.length >= count && count > 1;
        return (
          <button
            key={p.id}
            class={`chip${p.id in why && !on ? ' sugchip' : ''}`}
            aria-pressed={on}
            disabled={!on && (!!p.locked || full)}
            data-tip={p.locked ?? (p.text ? plainText(p.text) : explain(p.name))}
            {...(p.locked ? {} : { 'data-tip-more': true })}
            onClick={() => onChange(on ? chosen.filter((x) => x !== p.id) : count === 1 ? [p.id] : [...chosen, p.id])}
          >
            {on && <Icon n="check" />}
            {p.name}
            {p.locked && !on && <small> {p.locked.toLowerCase()}</small>}
            {p.id in why && !on && <small>{why[p.id] || 'Suggested'}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Places an open menu beside its button, wherever on the screen there is room for all of it. */
export function keepInView(menu: HTMLElement, by: HTMLElement): () => void {
  // above everything, so no scrolling box or bar can cut it off
  try {
    menu.showPopover();
  } catch {
    /* older browsers: shown in place, still fixed to the screen */
  }
  const put = () => {
    const [w, h, gap] = [document.documentElement.clientWidth, window.innerHeight, 8];
    const b = by.getBoundingClientRect();
    menu.style.maxHeight = '';
    menu.style.maxWidth = `${w - 2 * gap}px`;
    const under = h - b.bottom - gap - 4;
    const over = b.top - gap - 4;
    const tall = menu.scrollHeight + 2;
    const down = under >= Math.min(tall, 260) || under >= over;
    const room = Math.max(120, down ? under : over);
    menu.style.maxHeight = `${Math.min(room, h - 2 * gap)}px`;
    const size = menu.getBoundingClientRect();
    // lined up with the button's right edge when that fits, else its left, else against the side of the screen
    const x = b.right - size.width >= gap ? b.right - size.width : b.left;
    menu.style.left = `${Math.max(gap, Math.min(x, w - size.width - gap))}px`;
    menu.style.top = `${Math.max(gap, Math.min(down ? b.bottom + 4 : b.top - size.height - 4, h - size.height - gap))}px`;
  };
  put();
  addEventListener('resize', put);
  addEventListener('scroll', put, true);
  return () => {
    removeEventListener('resize', put);
    removeEventListener('scroll', put, true);
  };
}

/** A short shake, on phones that can. */
export const buzz = (p: number | number[]) => {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* not on this device */
  }
};
