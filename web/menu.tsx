/** Buttons that open a panel or a menu. */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, keepInView } from './ui.tsx';

/** A button whose panel opens beside it and stays on the screen. */
export function Pop({
  label,
  children,
  disabled,
  class: cls = '',
  tip,
  name,
}: {
  label: ComponentChildren;
  children: (close: () => void) => ComponentChildren;
  disabled?: boolean;
  class?: string;
  tip?: string;
  /** said instead of the label */ name?: string;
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
      <button
        aria-expanded={open}
        aria-label={name}
        disabled={disabled}
        data-tip={open ? undefined : tip}
        onClick={() => setOpen(!open)}
      >
        {label}
        {!name || label !== dots ? <Icon n="down" /> : null}
      </button>
      {open && (
        <div class={`menu ${cls}`} ref={menu} popover="manual">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** For rows and cards: the menu’s button is only three dots, so it needs a name. */
export const dots = <Icon n="more" />;
/** A menu for what isn't needed all the time. */
export const More = ({
  items,
  label = 'More',
  name,
}: {
  items: [string, () => void][];
  label?: ComponentChildren;
  name?: string;
}) => (
  <Pop label={label} name={name} disabled={!items.length}>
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
