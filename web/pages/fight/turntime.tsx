/** How long a player's turn may take: as usual, or something else for this fight. */
import type { TableSettings } from '../../../shared/fight/index.ts';
import { spanOf } from '../../../shared/util.ts';
import { api } from '../../api.ts';
import { Dialog, errorText, Field, NumberInput, useApp } from '../../ui.tsx';
import type { Do, Full } from './parts.tsx';

/** Seconds to choose from. Any other number can be typed. */
export const TIMES = [30, 60, 90, 120, 180, 300];

export const timeName = (n: number) => (n ? spanOf(n) : 'No limit');

export function TurnTime({
  full,
  act,
  again,
  onClose,
}: {
  full: Full;
  act: Do;
  again: () => void;
  onClose: () => void;
}) {
  const { say } = useApp();
  const { e, settings } = full;
  const now = e.limit ?? settings.limit;
  const set = (seconds: number | null) =>
    void act({ do: 'limit', seconds: seconds === settings.limit ? null : seconds });
  const always = async () => {
    try {
      await api('PUT', 'table/settings', { limit: now } satisfies Partial<TableSettings>);
      await act({ do: 'limit', seconds: null });
      again();
      say(`${timeName(now)} is now the usual time for a turn.`);
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const choice = (n: number) => (
    <button key={n} class={now === n ? 'primary' : ''} aria-pressed={now === n} onClick={() => set(n)}>
      {timeName(n)}
    </button>
  );
  return (
    <Dialog title="Time for a turn" onClose={onClose}>
      <div class="stack">
        <p>
          Counts down on everyone’s screen while a player has the turn, starting with the turn that is on. When it runs
          out it only says so: you still decide when to move on.
        </p>
        <section class="stack tight">
          <h3>In this fight</h3>
          <div class="row" role="group" aria-label="Time for a turn in this fight">
            {[0, ...TIMES].map(choice)}
          </div>
          <Field label="Or any number of seconds">
            <NumberInput value={now} max={3600} onSet={(n) => set(n)} />
          </Field>
          {e.limit !== undefined ? (
            <div class="row between">
              <span>Usually it’s {timeName(settings.limit).toLowerCase()}.</span>
              <button onClick={() => void always()}>Use {timeName(now).toLowerCase()} for every fight</button>
            </div>
          ) : (
            <p class="soft">This is the usual time, from Table settings.</p>
          )}
        </section>
        {e.running && now > 0 && (
          <section class="stack tight">
            <h3>Only this turn</h3>
            <div class="row">
              {[30, 60, 120].map((n) => (
                <button key={n} onClick={() => void act({ do: 'more-time', seconds: n })}>
                  {spanOf(n)} more
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}
