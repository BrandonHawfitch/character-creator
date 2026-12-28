/** The fields every form is made of. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { checkFormula } from '../../shared/formula.ts';
import { describeFormula } from '../../shared/import/effects.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS } from '../../shared/types.ts';
import { DAMAGE, slug } from '../../shared/util.ts';
import { clean } from './index.tsx';
import { Icon } from '../ui.tsx';

export type Any = Record<string, any>;

export type Set_ = (p: Any) => void;

// ---------------------------------------------------------------- fields

export const F = ({
  label,
  hint,
  bad,
  children,
}: {
  label: string;
  hint?: ComponentChildren;
  bad?: string | null;
  children: ComponentChildren;
}) => (
  <label class="field">
    <span>{label}</span>
    {children}
    {bad ? <small class="danger">{bad}</small> : hint && <small>{hint}</small>}
  </label>
);

export const Txt = ({
  label,
  v,
  set,
  hint,
  ph,
  list,
}: {
  label: string;
  v?: string;
  set: (s: string) => void;
  hint?: string;
  ph?: string;
  list?: string;
}) => (
  <F label={label} hint={hint}>
    <input value={v ?? ''} placeholder={ph} list={list} onInput={(e) => set(e.currentTarget.value)} />
  </F>
);

export const Area = ({
  label,
  v,
  set,
  hint,
  rows = 5,
}: {
  label: string;
  v?: string;
  set: (s: string) => void;
  hint?: string;
  rows?: number;
}) => (
  <F label={label} hint={hint}>
    <textarea rows={rows} value={v ?? ''} onInput={(e) => set(e.currentTarget.value)} />
  </F>
);

/** A number that may be left empty. */
export const Num = ({
  label,
  v,
  set,
  hint,
  min = -999,
}: {
  label: string;
  v?: number;
  set: (n: number | undefined) => void;
  hint?: string;
  min?: number;
}) => (
  <F label={label} hint={hint}>
    <input
      type="number"
      min={min}
      value={v ?? ''}
      onInput={(e) => {
        const t = e.currentTarget.value;
        set(t === '' || !Number.isFinite(Number(t)) ? undefined : Number(t));
      }}
    />
  </F>
);

export const Sel = ({
  label,
  v,
  set,
  options,
  empty,
  hint,
}: {
  label: string;
  v?: string;
  set: (s: string) => void;
  options: [string, string][];
  empty?: string;
  hint?: string;
}) => (
  <F label={label} hint={hint}>
    <select value={v ?? ''} onChange={(e) => set(e.currentTarget.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {v && !options.some(([k]) => k === v) && <option value={v}>{v.replace(/-/g, ' ')}</option>}
      {options.map(([k, n]) => (
        <option key={k} value={k}>
          {n}
        </option>
      ))}
    </select>
  </F>
);

export const Tick = ({ label, v, set }: { label: string; v?: boolean; set: (b: boolean) => void }) => (
  <label class="check">
    <input type="checkbox" checked={!!v} onChange={() => set(!v)} />
    {label}
  </label>
);

/** Several values, comma separated. Kept as typed until you leave the box. */
export function Words({
  label,
  v = [],
  set,
  hint,
  list,
}: {
  label: string;
  v?: string[];
  set: (s: string[]) => void;
  hint?: string;
  list?: string;
}) {
  const [t, setT] = useState<string | null>(null);
  return (
    <F label={label} hint={hint}>
      <input
        value={t ?? v.join(', ')}
        list={list}
        onInput={(e) => {
          const x = e.currentTarget.value;
          setT(x);
          set(
            x
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          );
        }}
        onBlur={() => setT(null)}
      />
    </F>
  );
}

export const Pickers = ({
  label,
  v = [],
  set,
  options,
}: {
  label: string;
  v?: string[];
  set: (s: string[]) => void;
  options: [string, string][];
}) => (
  <fieldset class="field">
    <legend>{label}</legend>
    <div class="chips">
      {options.map(([k, n]) => (
        <button
          type="button"
          key={k}
          class="chip"
          aria-pressed={v.includes(k)}
          onClick={() => set(v.includes(k) ? v.filter((x) => x !== k) : [...v, k])}
        >
          {v.includes(k) && <Icon n="check" />}
          {n}
        </button>
      ))}
    </div>
  </fieldset>
);

export const Calc = ({
  label,
  v,
  set,
  hint,
  ph,
  optional,
}: {
  label: string;
  v?: string;
  set: (s: string) => void;
  hint?: string;
  ph?: string;
  optional?: boolean;
}) => {
  const bad = v?.trim() ? checkFormula(v) : optional ? null : 'Needed';
  return (
    <F label={label} bad={bad} hint={v && /[a-z(]/i.test(v) ? describeFormula(v) : hint}>
      <input
        spellcheck={false}
        class="mono"
        value={v ?? ''}
        placeholder={ph}
        onInput={(e) => set(e.currentTarget.value)}
      />
    </F>
  );
};

export const orNone = (s: string) => s || undefined;

export const abil: [string, string][] = ABILITIES.map((a) => [a, ABILITY_NAMES[a]]);

export const skills: [string, string][] = Object.entries(SKILLS).map(([k, s]) => [k, s.name]);

export const damage = DAMAGE.split('|');

export const byName = (l: Record<string, { id: string; name: string }>): [string, string][] =>
  Object.values(l)
    .map((x): [string, string] => [x.id, x.name])
    .sort((a, b) => a[1].localeCompare(b[1]));

/** A list of things that each open to a small form. */
export function Rows({
  title,
  one,
  rows = [],
  set,
  name,
  sub,
  make,
  children,
  open: start,
}: {
  title?: string;
  one: string;
  rows?: Any[];
  set: (l: any[]) => void;
  name: (x: Any) => ComponentChildren;
  sub?: (x: Any) => ComponentChildren;
  make: () => Any;
  children: (x: Any, put: Set_, i: number) => ComponentChildren;
  open?: number;
}) {
  const [open, setOpen] = useState<number | null>(start ?? null);
  const put = (i: number) => (p: Any) => set(rows.map((r, j) => (j === i ? clean({ ...r, ...p }) : r)));
  const move = (i: number, d: number) => {
    const l = [...rows];
    [l[i], l[i + d]] = [l[i + d], l[i]];
    set(l);
    setOpen(i + d);
  };
  return (
    <div class="edrows">
      {title && <h4>{title}</h4>}
      {rows.map((r, i) => (
        <div class={`edrow${open === i ? ' open' : ''}`} key={i}>
          <div class="row edhead">
            <button
              type="button"
              class="rowname grow"
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? null : i)}
            >
              <Icon n={open === i ? 'down' : 'right'} />
              <span>
                {name(r) || <i>Unnamed</i>}
                {sub && <small> {sub(r)}</small>}
              </span>
            </button>
            {open === i && rows.length > 1 && (
              <>
                <button type="button" class="iconbtn" disabled={!i} aria-label="Move up" onClick={() => move(i, -1)}>
                  <Icon n="up" />
                </button>
                <button
                  type="button"
                  class="iconbtn"
                  disabled={i === rows.length - 1}
                  aria-label="Move down"
                  onClick={() => move(i, 1)}
                >
                  <Icon n="dn" />
                </button>
              </>
            )}
            <button
              type="button"
              class="iconbtn"
              aria-label={`Remove this ${one}`}
              onClick={() => {
                set(rows.filter((_, j) => j !== i));
                setOpen(null);
              }}
            >
              <Icon n="close" />
            </button>
          </div>
          {open === i && <div class="edbody">{children(r, put(i), i)}</div>}
        </div>
      ))}
      <div>
        <button
          type="button"
          class="quiet"
          onClick={() => {
            set([...rows, make()]);
            setOpen(rows.length);
          }}
        >
          <Icon n="plus" />
          Add {/^[aeiou]/i.test(one) ? 'an' : 'a'} {one}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- everything a feature can hold

/** Ids inside an entry are made from names, and stay put once something refers to them. */
export const idFor = (name: string, taken: string[], first: string) => {
  const b = slug(name) || first;
  let id = b;
  for (let n = 2; taken.includes(id); n++) id = `${b}-${n}`;
  return id;
};
