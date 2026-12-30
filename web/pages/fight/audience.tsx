/** The audience: what those who are out may do together, once a round. */
import { useState } from 'preact/hooks';
import { type Encounter, type Favor, nameOf, type Person, type Vote, watchers } from '../../../shared/fight/index.ts';
import { uid } from '../../../shared/util.ts';
import { Dialog, Field, Icon, Segmented, useApp } from '../../ui.tsx';
import type { Do } from './parts.tsx';

export const START = (): Favor[] => [
  {
    id: uid(),
    name: 'Healing crate',
    text: 'A crate lands on a square of your choice. Whoever opens it regains 20 hit points.',
    on: 'square',
    thing: { name: 'Healing crate', color: '#3c8d4f', heals: '20' },
  },
  {
    id: uid(),
    name: 'Gust',
    text: 'A sudden wind pushes one creature 10 feet, unless it holds its ground.',
    on: 'who',
  },
  {
    id: uid(),
    name: 'Spotlight',
    text: 'The next attack against one creature has advantage.',
    on: 'who',
    tag: 'In the spotlight',
  },
];

/** What the audience wants right now, the most wanted first, each with a button that does it. */
export function AudienceBar({
  e,
  people,
  act,
  manage,
}: {
  e: Encounter;
  people: Record<string, Person>;
  act: Do;
  manage: () => void;
}) {
  const { profiles } = useApp();
  const [no, setNo] = useState('');
  const a = e.audience;
  if (!e.running) return null;
  const who = watchers(e, people);
  if (!who.length)
    return a ? (
      <section class="audience" aria-label="The audience">
        <button class="quiet" data-tip="What they can choose from" onClick={manage}>
          <Icon n="eye" />
          <b>Audience</b>
        </button>
        <span class="soft">Nobody is out yet. When someone is, their phone asks them to take part.</span>
      </section>
    ) : null;
  if (!a)
    return no === e.id ? null : (
      <section class="audience" aria-label="The audience">
        <span>
          <Icon n="eye" /> {who.length === 1 ? '1 player is' : `${who.length} players are`} out with nothing to do.
        </span>
        <button
          class="primary"
          data-tip="Once a round they choose together: a healing crate, a gust or a spotlight. You press a button to make it happen."
          onClick={() => void act({ do: 'audience', put: { favors: START(), fresh: true } })}
        >
          Let them take part
        </button>
        <button onClick={manage}>Choose what they can do…</button>
        <button class="quiet" onClick={() => setNo(e.id)}>
          No
        </button>
      </section>
    );
  const groups = new Map<string, { v: Vote; by: string[] }>();
  for (const id of who) {
    const v = a.votes[id];
    if (!v) continue;
    const k = JSON.stringify([v.favor, v.who, v.at]);
    const g = groups.get(k) ?? { v, by: [] };
    g.by.push(profiles.find((p) => p.id === id)?.name ?? 'Someone');
    groups.set(k, g);
  }
  const list = [...groups.values()].sort((x, y) => y.by.length - x.by.length);
  const done = a.last?.round === e.round;
  const words = (v: Vote) => {
    const c = v.who && e.combatants.find((x) => x.id === v.who);
    return `${a.favors.find((f) => f.id === v.favor)?.name ?? ''}${c ? `: ${nameOf(c, people)}` : ''}`;
  };
  return (
    <section class="audience" aria-label="The audience">
      <button class="quiet" data-tip="What they can choose from" onClick={manage}>
        <Icon n="eye" />
        <b>Audience</b>{' '}
        {list.length ? `${list.reduce((n, g) => n + g.by.length, 0)} of ${who.length}` : `${who.length} watching`}
      </button>
      {done && (
        <span class="soft">
          {a.last!.name} done this round{list.length > 0 && '. For the next:'}
        </span>
      )}
      {list.map((g) => (
        <button
          key={g.by.join()}
          class={!done && g.by.length > (list.find((x) => x !== g)?.by.length ?? 0) ? 'primary' : ''}
          data-tip={`Wanted by ${g.by.join(', ')}. Press to do it.`}
          onClick={() => void act({ do: 'favor', vote: g.v })}
        >
          {words(g.v)} <small>×{g.by.length}</small>
        </button>
      ))}
      {!list.length && !done && <span class="soft">Nobody has chosen yet.</span>}
    </section>
  );
}

const ON = [
  { id: 'who', name: 'A creature' },
  { id: 'square', name: 'A square' },
  { id: 'none', name: 'Nothing' },
] as const;

export function AudienceDialog({ e, act, onClose }: { e: Encounter; act: Do; onClose: () => void }) {
  const a = e.audience;
  const [v, set] = useState<{ favors: Favor[]; fresh: boolean }>({
    favors: a?.favors ?? START(),
    fresh: a?.fresh ?? true,
  });
  const put = (id: string, p: Partial<Favor>) =>
    set({ ...v, favors: v.favors.map((f) => (f.id === id ? { ...f, ...p } : f)) });
  const ok = v.favors.length > 0 && v.favors.every((f) => f.name.trim());
  const save = async () => {
    const favors = v.favors.map((f) => ({
      ...f,
      name: f.name.trim(),
      text: f.text.trim(),
      tag: f.on === 'who' ? f.tag?.trim() || undefined : undefined,
      thing:
        f.on === 'square' && f.thing?.name.trim()
          ? { ...f.thing, heals: f.thing.heals?.trim() || undefined }
          : undefined,
    }));
    if (await act({ do: 'audience', put: { favors, fresh: v.fresh || undefined } })) onClose();
  };
  return (
    <Dialog wide title="The audience" onClose={onClose}>
      <div class="stack">
        <p>
          Players whose characters are out can still take part: once a round they choose one of these together, on their
          own phones. You see what they want and press a button to make it happen.
        </p>
        {v.favors.map((f, i) => (
          <section class="tallyset stack tight" key={f.id} aria-label={f.name || 'New choice'}>
            <div class="row between">
              <h3>{f.name || 'New choice'}</h3>
              <button class="quiet" onClick={() => set({ ...v, favors: v.favors.filter((x) => x !== f) })}>
                Delete
              </button>
            </div>
            <Field label="Name">
              <input maxLength={60} value={f.name} onInput={(x) => put(f.id, { name: x.currentTarget.value })} />
            </Field>
            <Field label="What it does, as players read it">
              <textarea
                rows={2}
                maxLength={500}
                value={f.text}
                onInput={(x) => put(f.id, { text: x.currentTarget.value })}
              />
            </Field>
            <div>
              <b class="block">They also choose</b>
              <Segmented
                label={`Choice ${i + 1}: they also choose`}
                value={f.on}
                onSet={(on) => put(f.id, { on })}
                options={[...ON]}
              />
            </div>
            {f.on === 'who' && (
              <Field
                label="Puts this on them (optional)"
                hint="A condition or a few words. It goes away by itself after their next turn. Without it, you carry it out by hand."
              >
                <input maxLength={120} value={f.tag ?? ''} onInput={(x) => put(f.id, { tag: x.currentTarget.value })} />
              </Field>
            )}
            {f.on === 'square' && (
              <div class="row two_">
                <Field label="Puts this down there (optional)">
                  <input
                    maxLength={60}
                    value={f.thing?.name ?? ''}
                    onInput={(x) => put(f.id, { thing: { color: '#3c8d4f', ...f.thing, name: x.currentTarget.value } })}
                  />
                </Field>
                <Field label="It heals (optional)" tip="A number or dice, such as 20 or 2d4 + 2. It is used up.">
                  <input
                    maxLength={40}
                    value={f.thing?.heals ?? ''}
                    onInput={(x) =>
                      put(f.id, {
                        thing: { name: f.name, color: '#3c8d4f', ...f.thing, heals: x.currentTarget.value },
                      })
                    }
                  />
                </Field>
              </div>
            )}
          </section>
        ))}
        <div>
          <button
            disabled={v.favors.length >= 12}
            onClick={() => set({ ...v, favors: [...v.favors, { id: uid(), name: '', text: '', on: 'none' }] })}
          >
            <Icon n="plus" />
            Another choice
          </button>
        </div>
        <label class="check">
          <input type="checkbox" checked={v.fresh} onChange={() => set({ ...v, fresh: !v.fresh })} />
          Not the same choice, or the same creature, twice in a row
        </label>
        <div class="row end">
          {a && (
            <button
              onClick={() => {
                void act({ do: 'audience', put: null });
                onClose();
              }}
            >
              Turn it off
            </button>
          )}
          <button class="primary" disabled={!ok} onClick={() => void save()}>
            {a ? 'Save' : 'Let the audience take part'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
