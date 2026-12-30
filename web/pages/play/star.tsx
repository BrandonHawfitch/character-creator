/** The star beside whatever can be done: keeps it at the top, with the favorites. */
import { MOST_PINS, pinned, togglePin } from '../../../shared/assist/quick.ts';
import { Icon, useApp, useChar } from '../../ui.tsx';

export function Star({ k, name, word }: { /** as in quick.ts */ k: string; name: string; word?: boolean }) {
  const { c, update } = useChar();
  const { say } = useApp();
  const on = pinned(c, k);
  return (
    <button
      class={word ? 'star worded' : 'iconbtn star'}
      aria-pressed={on}
      aria-label={`${name}: ${on ? 'a favorite' : 'make it a favorite'}`}
      data-tip={on ? 'Take it out of your favorites' : 'Keep it at the top, with your favorites'}
      onClick={() => {
        if (!on && (c.quick?.pins.length ?? 0) >= MOST_PINS) {
          say(`You already have ${MOST_PINS} favorites. Take one out first.`, true);
          return;
        }
        update((y) => togglePin(y, k));
        say(on ? `${name} is no longer a favorite.` : `${name} is now with your favorites.`);
      }}
    >
      <Icon n="star" />
      {word && (on ? 'A favorite' : 'Add to favorites')}
    </button>
  );
}
