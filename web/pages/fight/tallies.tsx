/** Counters: one number for the whole fight, or one for each in it. */
import { useState } from 'preact/hooks';
import type { Combatant, Encounter, Tally } from '../../../shared/fight/index.ts';
import { Dialog, Field, Icon, Note, NumberInput, Segmented } from '../../ui.tsx';
import { uid } from '../../../shared/util.ts';
import type { Do } from './parts.tsx';

const SHOW: Record<Tally['show'], string> = {
  all: 'Everyone sees it',
  own: 'Each sees their own',
  dm: 'Only you see it',
};
/** The numbers for the whole fight, always in reach. */
export function TallyBar({ e, act, manage }: { e: Encounter; act: Do; manage: () => void }) {
  const l = e.tallies?.filter((t) => !t.each) ?? [];
  if (!l.length) return null;
  return (
    <div class="tallybar" role="group" aria-label="Counters">
      {l.map((t) => (
        <div class="tally" key={t.id}>
          <button aria-label={`One less: ${t.name}`} onClick={() => void act({ do: 'count', id: t.id, by: -1 })}>
            <Icon n="minus" />
          </button>
          <button class="quiet" data-tip={`${SHOW[t.show]}. Click to change it.`} onClick={manage}>
            {t.name} <b>{t.value}</b>
            {t.max !== undefined && `/${t.max}`}
            {t.show === 'dm' && <Icon n="hide" />}
          </button>
          <button
            aria-label={`One more: ${t.name}`}
            disabled={t.max !== undefined && t.value >= t.max}
            onClick={() => void act({ do: 'count', id: t.id, by: 1 })}
          >
            <Icon n="plus" />
          </button>
        </div>
      ))}
    </div>
  );
}
/** For whoever is selected. */
export function CountFor({ e, sel, act }: { e: Encounter; sel: Combatant[]; act: Do }) {
  const ids = sel.map((c) => c.id);
  return (
    <div class="countfor">
      {e.tallies
        ?.filter((t) => t.each)
        .map((t) => {
          const now = sel.map((c) => c.counts?.[t.id] ?? t.from);
          return (
            <div class="row between nowrap" key={t.id}>
              <span>{t.name}</span>
              <div class="stepper">
                <button
                  aria-label={`One less: ${t.name}`}
                  onClick={() => void act({ do: 'count', id: t.id, ids, by: -1 })}
                >
                  −
                </button>
                <b>{now.every((n) => n === now[0]) ? now[0] : '…'}</b>
                <button
                  aria-label={`One more: ${t.name}`}
                  onClick={() => void act({ do: 'count', id: t.id, ids, by: 1 })}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
    </div>
  );
}
export function TallyDialog({ e, act, onClose }: { e: Encounter; act: Do; onClose: () => void }) {
  const [name, setName] = useState('');
  const [each, setEach] = useState<'one' | 'each'>('each');
  const put = (t: Tally, p: Partial<Tally>) => act({ do: 'tally', put: { ...t, ...p } });
  const list = e.tallies ?? [];
  return (
    <Dialog wide title="Counters" onClose={onClose}>
      <div class="stack tight">
        {!list.length && (
          <p>
            Count anything during a fight: points for each player, or one number for everyone, such as a difficulty that
            keeps rising.
          </p>
        )}
        {list.map((t) => (
          <section class="tallyset" key={t.id}>
            <div class="row between">
              <h3>
                {t.name} <small>{t.each ? 'each their own' : 'one for everyone'}</small>
              </h3>
              <button class="quiet" onClick={() => void act({ do: 'tally-off', id: t.id })}>
                Delete
              </button>
            </div>
            <div class="row wrapfields">
              <Field label="Name">
                <input
                  value={t.name}
                  maxLength={60}
                  onChange={(x) => {
                    const name = x.currentTarget.value.trim();
                    if (name) void put(t, { name });
                    else x.currentTarget.value = t.name;
                  }}
                />
              </Field>
              {!t.each && (
                <Field label="Now">
                  <NumberInput value={t.value} min={-9999} onSet={(value) => void put(t, { value })} />
                </Field>
              )}
              <Field label="Starts at" tip="Where it goes back to when you reset the encounter">
                <NumberInput value={t.from} min={-9999} onSet={(from) => void put(t, { from })} />
              </Field>
              <Field label="Highest" tip="0 for no limit">
                <NumberInput value={t.max ?? 0} onSet={(max) => void put(t, { max: max || undefined })} />
              </Field>
              <Field label="Who sees it">
                <select value={t.show} onChange={(x) => void put(t, { show: x.currentTarget.value as Tally['show'] })}>
                  {(['all', ...(t.each ? ['own'] : []), 'dm'] as Tally['show'][]).map((k) => (
                    <option key={k} value={k}>
                      {SHOW[k]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </section>
        ))}
        <form
          class="tallyset stack tight"
          onSubmit={async (x) => {
            x.preventDefault();
            if (
              name.trim() &&
              (await act({
                do: 'tally',
                put: {
                  id: uid(),
                  name: name.trim(),
                  from: 0,
                  show: 'all',
                  ...(each === 'each' ? { each: true } : {}),
                },
              }))
            )
              setName('');
          }}
        >
          <h3>New counter</h3>
          <Field label="Name">
            <input
              value={name}
              maxLength={60}
              placeholder={each === 'each' ? 'Hill points' : 'DC'}
              onInput={(x) => setName(x.currentTarget.value)}
            />
          </Field>
          <Segmented
            label="What it counts"
            value={each}
            onSet={setEach}
            options={[
              { id: 'each', name: 'One for each character' },
              { id: 'one', name: 'One for everyone together' },
            ]}
          />
          <div class="row end">
            <button class="primary" disabled={!name.trim() || list.length >= 30}>
              Add
            </button>
          </div>
        </form>
        {list.some((t) => t.each) && (
          <Note>
            To change someone’s own count, select them and press <b>Count</b> at the bottom.
          </Note>
        )}
      </div>
    </Dialog>
  );
}
