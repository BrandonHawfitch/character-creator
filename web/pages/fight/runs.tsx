/** Handing creatures to players, and those kept in reserve. */
import { type Combatant, type Encounter, inReserve, nameOf } from '../../../shared/fight/index.ts';
import { crText } from '../../../shared/monsters.ts';
import { Icon, useApp } from '../../ui.tsx';
import type { Do } from './parts.tsx';

/** Who runs a creature: nobody chosen means the DM. Several players may share one. */
export function PlayedBy({ value, set }: { value: string[]; set: (ids: string[]) => void }) {
  const { profiles } = useApp();
  const players = profiles.filter((x) => x.role !== 'dm');
  if (!players.length) return null;
  const on = value.filter((id) => players.some((p) => p.id === id));
  return (
    <div
      class="row playedby"
      role="group"
      aria-label="Played by"
      data-tip="They read what it can do on their own device, move it on their map, use its powers and end its turn. Choose several to share it."
    >
      <span>Played by</span>
      <span class="chips">
        <button type="button" class="chip" aria-pressed={!on.length} onClick={() => set([])}>
          You
        </button>
        {players.map((p) => (
          <button
            type="button"
            class="chip"
            key={p.id}
            aria-pressed={on.includes(p.id)}
            onClick={() => set(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])}
          >
            {p.name}
          </button>
        ))}
      </span>
    </div>
  );
}

export function useRunners() {
  const { profiles } = useApp();
  return (c: Combatant) => (c.players ?? []).flatMap((id) => profiles.find((p) => p.id === id)?.name ?? []);
}

/** Creatures that are ready but not in the fight, out of the way until they are wanted. */
export function Reserve({
  e,
  act,
  picked,
  onPick,
  brought,
}: {
  e: Encounter;
  act: Do;
  picked: string[];
  onPick: (id: string) => void;
  /** just came in, so it may need a place on the map */ brought?: (id: string) => void;
}) {
  const by = useRunners();
  const list = e.combatants.filter((c) => inReserve(e, c));
  if (!list.length) return null;
  return (
    <details class="reserve" open={list.some((c) => picked.includes(c.id)) || undefined}>
      <summary data-tip="Ready, but not in the fight. Players see one only if they run it.">
        In reserve <small>({list.length})</small>
      </summary>
      <ul>
        {list.map((c) => (
          <li key={c.id} class={picked.includes(c.id) ? 'on' : ''}>
            <button class="body" aria-pressed={picked.includes(c.id)} onClick={() => onPick(c.id)}>
              <b>{nameOf(c)}</b>
              <small>
                {[
                  c.block && c.block.id !== 'quick' && `CR ${crText(c.block.cr)}`,
                  `${c.max} HP`,
                  by(c).length && `played by ${by(c).join(' and ')}`,
                  c.notes?.split('\n')[0],
                ]
                  .filter(Boolean)
                  .join(', ')}
              </small>
            </button>
            <button
              class="small"
              data-tip={
                e.running ? 'It rolls initiative and joins the turn order' : 'It takes part from the start of the fight'
              }
              onClick={async () => {
                if (await act({ do: 'fight', ids: [c.id], on: true })) brought?.(c.id);
              }}
            >
              <Icon n="plus" />
              Bring in
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
