/** What a player keeps at hand: their own short list of attacks, spells and abilities, at the top of the sheet. */
import { useMemo, useState } from 'preact/hooks';
import {
  type Around,
  type Can,
  choosable,
  favorites,
  MOST_PINS,
  movePin,
  onlyPins,
  pinned,
  togglePin,
  whenOf,
} from '../../../shared/assist/quick.ts';
import { levelName } from '../../choices.tsx';
import { Dialog, Icon, Note, useChar } from '../../ui.tsx';
import type { Doing } from './doing.tsx';
import { Row } from './idea.tsx';

/** empty: what to show while nothing is chosen. */
export function FavoriteList({ d, a, empty = true }: { d: Doing; a?: Around; empty?: boolean }) {
  const { c, sheet, content } = useChar();
  const [open, setOpen] = useState(false);
  const list = useMemo(() => (c.quick ? favorites(c, sheet, content, a) : []), [c, sheet, content, a]);
  const used = (x: Can) =>
    !!c.play.turn && (x.time === 'action' || x.time === 'bonus' || x.time === 'reaction') && !!c.play.turn[x.time];
  if (!list.length && !empty) return null;
  return (
    <>
      {list.length ? (
        <section class="panel stack tight favs" aria-label="Favorites">
          <div class="row between">
            <h2>Favorites</h2>
            <button class="quiet" onClick={() => setOpen(true)}>
              <Icon n="edit" />
              Change
            </button>
          </div>
          <div class="favgrid">
            {list.map((x) => (
              <div key={x.key} class={`fav ${x.time}${used(x) ? ' spent' : ''}`}>
                <Row x={x} d={d} plain />
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div>
          <button class="quiet" onClick={() => setOpen(true)}>
            <Icon n="star" />
            Choose favorites to keep up here
          </button>
        </div>
      )}
      {open && <ChooseFavorites onClose={() => setOpen(false)} />}
    </>
  );
}

const GROUPS: [string, (x: Can) => boolean][] = [
  ['Attacks', (x) => !!x.attack],
  ['Abilities and items', (x) => !!x.act],
  ['Spells', (x) => !!x.spell],
  ['What anyone can do', (x) => !!x.std],
];

function ChooseFavorites({ onClose }: { onClose: () => void }) {
  const { c, sheet, content, update } = useChar();
  const [q, setQ] = useState('');
  const all = useMemo(() => choosable(c, sheet, content), [c, sheet, content]);
  const mine = favorites(c, sheet, content, undefined, all);
  const shown = mine.map((x) => x.key);
  const full = (c.quick?.pins.length ?? 0) >= MOST_PINS;
  const found = all.filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Dialog title="Favorites" onClose={onClose}>
      <p class="soft">Whatever you use most, in your own order. It stays at the top of your sheet.</p>
      {mine.length > 0 && (
        <ol class="favorder">
          {mine.map((x, i) => (
            <li key={x.key}>
              <b class="grow">{x.name}</b>
              <button
                class="iconbtn"
                disabled={!i}
                aria-label={`Move ${x.name} up`}
                onClick={() => update((y) => movePin(y, x.key, -1, shown))}
              >
                <Icon n="up" />
              </button>
              <button
                class="iconbtn"
                disabled={i === mine.length - 1}
                aria-label={`Move ${x.name} down`}
                onClick={() => update((y) => movePin(y, x.key, 1, shown))}
              >
                <Icon n="down" />
              </button>
              <button
                class="iconbtn"
                aria-label={`Remove ${x.name}`}
                onClick={() => update((y) => togglePin(y, x.key))}
              >
                <Icon n="close" />
              </button>
            </li>
          ))}
        </ol>
      )}
      {mine.length > 0 && (
        <label class="check">
          <input type="checkbox" checked={!c.quick?.only} onChange={() => update((y) => onlyPins(y, !y.quick?.only))} />
          The Quick view also suggests other things
        </label>
      )}
      {full && <Note>That’s the most you can keep here. Remove one to add another.</Note>}
      <input
        type="search"
        aria-label="Search what you can do"
        placeholder={`Search ${all.length} things you can do`}
        value={q}
        onInput={(e) => setQ(e.currentTarget.value)}
      />
      {!found.length && <Note>Nothing you can do is called that.</Note>}
      {GROUPS.map(([name, is]) => {
        const l = found.filter(is);
        return (
          l.length > 0 && (
            <section key={name} class="favpick">
              <h3>{name}</h3>
              {l.map((x) => {
                const on = pinned(c, x.key);
                return (
                  <button
                    key={x.key}
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() => update((y) => togglePin(y, x.key))}
                  >
                    <Icon n="star" />
                    <span class="grow">
                      <b>{x.name}</b>
                      <small>
                        {[x.spell && levelName(x.spell.spell.level), whenOf(x)].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                  </button>
                );
              })}
            </section>
          )
        );
      })}
    </Dialog>
  );
}
