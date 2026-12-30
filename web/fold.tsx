/** A part of a page that folds away, and stays that way on this device. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

export function Fold({
  id,
  title,
  note,
  open = true,
  class: cls = '',
  children,
}: {
  /** what to remember it by */ id: string;
  title: ComponentChildren;
  /** beside the title, also while it is closed */ note?: ComponentChildren;
  /** how it starts out */ open?: boolean;
  class?: string;
  children: ComponentChildren;
}) {
  const key = `fold ${id}`;
  const [on, setOn] = useState(() => (localStorage.getItem(key) ?? (open ? '1' : '0')) === '1');
  return (
    <details
      class={`fold ${cls}`}
      open={on}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (e.target !== e.currentTarget || now === on) return;
        setOn(now);
        localStorage.setItem(key, now ? '1' : '0');
      }}
    >
      <summary>
        {title}
        {note}
      </summary>
      {on && <div class="foldin">{children}</div>}
    </details>
  );
}
