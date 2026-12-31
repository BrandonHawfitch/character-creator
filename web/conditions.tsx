/** Choosing conditions: the common ones at once, everything else a tap away. */
import { useState } from 'preact/hooks';
import { GROUPS, type StateGroup, STATES } from '../shared/conditions.ts';
import { Dialog } from './ui.tsx';

/** `on`: what is chosen or in effect. Pressing one that is on takes it off. */
export function StateChips({ on, pick }: { on: string[]; pick: (name: string) => void }) {
  const [more, setMore] = useState(() => STATES.some((x) => x.group !== 'basic' && on.includes(x.name)));
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const hits = STATES.filter((x) => `${x.name} ${x.text}`.toLowerCase().includes(q)).sort(
    (a, b) => Number(b.name.toLowerCase().includes(q)) - Number(a.name.toLowerCase().includes(q)),
  );
  const chips = (l: readonly (typeof STATES)[number][], label: string) => (
    <div class="chips" role="group" aria-label={label}>
      {l.map((x) => (
        <button
          type="button"
          class="chip"
          key={x.name}
          aria-pressed={on.includes(x.name)}
          data-tip={x.text}
          onClick={() => pick(x.name)}
        >
          {x.name}
        </button>
      ))}
    </div>
  );
  const last = STATES.find((x) => x.name === on.at(-1));
  return (
    <div class="stack tight states">
      {!q &&
        chips(
          STATES.filter((x) => x.group === 'basic'),
          GROUPS.basic,
        )}
      {more ? (
        <>
          <input
            type="search"
            aria-label="Find a condition"
            placeholder="Find one: speed, unseen, fire…"
            value={find}
            onInput={(e) => setFind(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
          {q ? (
            hits.length ? (
              chips(hits, 'Found')
            ) : (
              <p class="soft">Nothing by that name.</p>
            )
          ) : (
            (['bad', 'good', 'away'] as StateGroup[]).map((g) => (
              <section class="stack tight" key={g}>
                <h3>{GROUPS[g]}</h3>
                {chips(
                  STATES.filter((x) => x.group === g),
                  GROUPS[g],
                )}
              </section>
            ))
          )}
        </>
      ) : (
        <button type="button" class="quiet start" onClick={() => setMore(true)}>
          More conditions…
        </button>
      )}
      {last && (
        <p class="soft">
          <b>{last.name}:</b> {last.text}
        </p>
      )}
    </div>
  );
}
export function StateDialog({
  title,
  on,
  pick,
  onClose,
}: {
  title: string;
  on: string[];
  pick: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <StateChips {...{ on, pick }} />
      <div class="row end">
        <button class="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
