/** The small windows of a fight: starting, resetting, conditions, notes and shortcuts. */
import { useEffect, useState } from 'preact/hooks';
import { CONDITIONS } from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import { type Combatant, type Encounter, nameOf } from '../../../shared/fight/index.ts';
import { initOf } from '../../../shared/monsters.ts';
import { api } from '../../api.ts';

import type { Do, Full } from './parts.tsx';

import { backTo, PickBack } from '../dmmap/startpoint.tsx';
import { CONDITION } from '../../../shared/terms.ts';
import { Dialog, errorText, Field, go, Icon, NumberInput, Segmented, useApp } from '../../ui.tsx';

export type Ask =
  | 'add'
  | 'tag'
  | 'start'
  | 'keys'
  | 'notes'
  | 'rename'
  | 'init'
  | 'block'
  | 'clear'
  | 'end'
  | 'stats'
  | 'log'
  | 'reset'
  | 'back'
  | 'invite'
  | 'counters'
  | 'time'
  | 'audience'
  | null;

export const KEYS: [string, string][] = [
  ['N', 'Next turn'],
  ['Alt N', 'Previous turn'],
  ['J, K', 'Select the next or previous combatant (with Shift: add to the selection)'],
  ['T', 'Damage'],
  ['L', 'Heal'],
  ['Alt T', 'Temporary hit points'],
  ['G', 'Add a condition or note'],
  ['R', 'Reaction used or ready'],
  ['H', 'Hide from players, or show'],
  ['Alt H', 'Show or hide AC for players'],
  ['Y', 'Notes'],
  ['F2', 'Rename'],
  ['E', 'Edit this one’s stat block'],
  ['Alt I', 'Change initiative'],
  ['Alt L', 'Link or unlink initiative'],
  ['Alt J, Alt K', 'Move down or up'],
  ['Alt D', 'Duplicate'],
  ['Delete', 'Remove'],
  ['A', 'Add combatants'],
  ['D', 'Roll dice'],
  ['Ctrl Z', 'Undo'],
  ['Alt R', 'Start the fight'],
  ['Alt Shift R', 'End the fight'],
  ['Alt Shift I', 'Roll everyone’s initiative again'],
  ['Alt Delete', 'Clear away the fallen'],
  ['?', 'This list'],
];

export function About({ e, act, onClose }: { e: Encounter; act: Do; onClose: () => void }) {
  const [v, set] = useState({ name: e.name, folder: e.folder ?? '', notes: e.notes ?? '' });
  return (
    <Dialog title="Name and notes" onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={async (x) => {
          x.preventDefault();
          if (await act({ do: 'about', ...v })) onClose();
        }}
      >
        <Field label="Name">
          <input required maxLength={120} value={v.name} onInput={(x) => set({ ...v, name: x.currentTarget.value })} />
        </Field>
        <Field label="Folder" hint="Encounters in the same folder are listed together, such as a chapter or a place.">
          <input maxLength={120} value={v.folder} onInput={(x) => set({ ...v, folder: x.currentTarget.value })} />
        </Field>
        <Field label="Notes" hint="Only you see these.">
          <textarea rows={6} value={v.notes} onInput={(x) => set({ ...v, notes: x.currentTarget.value })} />
        </Field>
        <div class="row end">
          <button class="primary">Save</button>
        </div>
      </form>
    </Dialog>
  );
}

export function TagDialog({ full, sel, act, onClose }: { full: Full; sel: Combatant[]; act: Do; onClose: () => void }) {
  const { e, people } = full;
  const [text, setText] = useState('');
  const [timed, setTimed] = useState(false);
  const [left, setLeft] = useState(1);
  const [until, setUntil] = useState<'start' | 'end'>('end');
  const [of, setOf] = useState(e.active ?? sel[0].id);
  const [hidden, setHidden] = useState(false);
  const save = async (t = text) => {
    if (
      t.trim() &&
      (await act({
        do: 'tag',
        ids: sel.map((c) => c.id),
        text: t,
        ...(hidden ? { hidden } : {}),
        ...(timed && e.running ? { left, until, of } : {}),
      }))
    )
      onClose();
  };
  return (
    <Dialog title={`Add to ${sel.length > 1 ? `${sel.length} combatants` : nameOf(sel[0], people)}`} onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={(x) => {
          x.preventDefault();
          void save();
        }}
      >
        <div class="chips" role="group" aria-label="Conditions">
          {CONDITIONS.map((x) => (
            <button
              type="button"
              class="chip"
              key={x}
              aria-pressed={text === x}
              data-tip={CONDITION[x]}
              onClick={() => setText(text === x ? '' : x)}
            >
              {x}
            </button>
          ))}
        </div>
        <Field label="Or anything else">
          <input
            value={text}
            maxLength={120}
            placeholder="Hunter’s Mark, on fire, …"
            onInput={(x) => setText(x.currentTarget.value)}
          />
        </Field>
        {e.running ? (
          <label class="check">
            <input type="checkbox" checked={timed} onChange={() => setTimed(!timed)} />
            Ends by itself
          </label>
        ) : (
          <p class="soft">Once the fight has started, conditions can end by themselves.</p>
        )}
        {timed && e.running && (
          <div class="row timed">
            <span>After</span>
            <NumberInput value={left} min={1} max={999} onSet={setLeft} label="Number of rounds" />
            <span>round{left === 1 ? '' : 's'}, at the</span>
            <select
              aria-label="Start or end"
              value={until}
              onChange={(x) => setUntil(x.currentTarget.value as 'start')}
            >
              <option value="end">end</option>
              <option value="start">start</option>
            </select>
            <span>of the turn of</span>
            <select aria-label="Whose turn" value={of} onChange={(x) => setOf(x.currentTarget.value)}>
              {e.combatants.map((c) => (
                <option key={c.id} value={c.id}>
                  {nameOf(c, people)}
                </option>
              ))}
            </select>
          </div>
        )}
        <label class="check">
          <input type="checkbox" checked={hidden} onChange={() => setHidden(!hidden)} />
          Hide it from the players’ turn order
        </label>
        <div class="row end">
          <button class="primary" disabled={!text.trim()}>
            Add
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Start({ full, act, onAdd, onClose }: { full: Full; act: Do; onAdd: () => void; onClose: () => void }) {
  const { say } = useApp();
  const { e, people } = full;
  const [out, setOut] = useState<string[]>(e.combatants.filter((c) => c.reserve).map((c) => c.id));
  const [ffa, setFfa] = useState(!!e.ffa);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  // players may already be standing on another map
  useEffect(() => {
    if (!e.map)
      void api('GET', 'fights').then(
        (l: { id: string; name: string; edition: string; open?: boolean; running: boolean }[]) =>
          setOpen(l.find((x) => x.open && !x.running && x.id !== e.id && x.edition === e.edition) ?? null),
        () => undefined,
      );
  }, []);
  const there = async () => {
    try {
      await api('POST', `fights/${open!.id}/do`, { do: 'add-from', combatants: e.combatants });
      say(`Everyone from ${e.name} is at ${open!.name}. Place them on the map, then start combat.`);
      onClose();
      go(`#/dm/fight/${open!.id}/map`);
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const seen = new Set<string>();
  const rows = e.combatants.filter((c) => {
    if (!c.group) return true;
    if (seen.has(c.group)) return false;
    seen.add(c.group);
    return true;
  });
  const [v, set] = useState<Record<string, string>>(
    Object.fromEntries(rows.filter((c) => c.initiative !== null).map((c) => [c.id, String(c.initiative)])),
  );
  const bonus = (c: Combatant) => (c.character ? (people[c.character]?.init ?? 0) : c.block ? initOf(c.block) : 0);
  const row = (c: Combatant) => {
    const g = c.group ? e.combatants.filter((x) => x.group === c.group) : [c];
    const n = g.map((x) => nameOf(x, people)).join(', ');
    const off = out.includes(c.id);
    return (
      <div class="line" key={c.id}>
        <label
          class="check grow"
          data-tip="Untick anyone who isn’t part of this fight. They stay where they are and can join later."
        >
          <input
            type="checkbox"
            checked={!off}
            aria-label={`${n} takes part`}
            onChange={() => setOut(off ? out.filter((x) => x !== c.id) : [...out, c.id])}
          />
          <span>
            <b>{n}</b>{' '}
            <small>
              {c.fixed ? 'always on this number' : signed(bonus(c))}
              {c.character && people[c.character]?.adv && ', advantage'}
            </small>
          </span>
        </label>
        <input
          class="num"
          inputMode="text"
          disabled={off}
          value={off ? '' : (v[c.id] ?? '')}
          placeholder="Roll"
          aria-label={`Initiative for ${n}`}
          onInput={(x) => set({ ...v, [c.id]: x.currentTarget.value.replace(/[^\d-]/g, '').slice(0, 3) })}
        />
      </div>
    );
  };
  const gone = e.combatants
    .filter((c) =>
      out.some((i) => i === c.id || (!!c.group && e.combatants.find((x) => x.id === i)?.group === c.group)),
    )
    .map((c) => c.id);
  const chars = rows.filter((c) => c.character);
  const others = rows.filter((c) => !c.character && !c.reserve);
  const kept = rows.filter((c) => c.reserve);
  return (
    <Dialog title="Roll for initiative" onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={async (x) => {
          x.preventDefault();
          if (ffa !== !!e.ffa && !(await act({ do: 'ffa', on: ffa }))) return;
          if (
            await act({
              do: 'start',
              ...(gone.length ? { out: gone } : {}),
              rolls: Object.fromEntries(
                Object.entries(v)
                  .filter(([, n]) => /^-?\d+$/.test(n))
                  .map(([k, n]) => [k, Number(n)]),
              ),
            })
          )
            onClose();
        }}
      >
        <p>
          Type the totals your players call out. Everyone left empty is rolled for.
          {!full.shown && ' Players see this fight once it starts.'}
          {e.map && ' From then on, players move only on their own turn.'}
        </p>
        {open && (
          <div class="note stack tight">
            <p>
              Players are on <b>{open.name}</b> now. This encounter has no map of its own.
            </p>
            <button type="button" onClick={() => void there()}>
              <Icon n="map" />
              Fight there instead
            </button>
          </div>
        )}
        {chars.length > 1 && (
          <label class="check set_">
            <input type="checkbox" checked={ffa} onChange={() => setFfa(!ffa)} />
            <span>
              <b>Free-for-all</b>
              <small class="block">
                Every character for themselves: nobody shares sight, rivals block each other’s way, and they see each
                other’s health only in words.
              </small>
            </span>
          </label>
        )}
        {!ffa && !e.combatants.some((c) => c.block) && (
          <div class="note stack tight">
            <p>There are no monsters here yet.</p>
            <button type="button" onClick={onAdd}>
              <Icon n="plus" />
              Add monsters or a prepared encounter
            </button>
          </div>
        )}
        {chars.length > 0 && (
          <section>
            <h3>Characters</h3>
            {chars.map(row)}
          </section>
        )}
        {others.length > 0 && (
          <section>
            <h3>Monsters and others</h3>
            {others.map(row)}
          </section>
        )}
        {kept.length > 0 && (
          <details>
            <summary>In reserve ({kept.length})</summary>
            {kept.map(row)}
          </details>
        )}
        <div class="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button class="primary" disabled={gone.length === e.combatants.length}>
            Start combat
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Everything a reset does is said, and the map only changes when asked. */
export function Reset({ full, act, onClose }: { full: Full; act: Do; onClose: () => void }) {
  const { e } = full;
  const m = e.map;
  const [v, setV] = useState(() => backTo(e));
  const [map, setMap] = useState(!!m?.start);
  const seen = !!m && full.shown && (e.running ? !m.off : !!m.open);
  const [close, setClose] = useState(seen);
  return (
    <Dialog title="Reset the encounter?" onClose={onClose}>
      <p>
        Monsters go back to full hit points without conditions, and initiative, rounds and the log are cleared.
        Characters keep their hit points and conditions.
      </p>
      {m && (
        <section class="stack tight">
          <h3>The map</h3>
          {m.start || m.home ? (
            <>
              <Segmented
                label="The map"
                value={map ? 'back' : 'stay'}
                onSet={(x) => setMap(x === 'back')}
                options={[
                  { id: 'stay', name: 'Leave it as it is' },
                  { id: 'back', name: 'Put it back' },
                ]}
              />
              {map && <PickBack {...{ e, v }} onSet={setV} />}
            </>
          ) : (
            <p>
              It stays as it is. To be able to put it back, save a starting point under <b>Setup</b> on the map.
            </p>
          )}
          {seen && (
            <label class="check">
              <input type="checkbox" checked={close} onChange={() => setClose(!close)} />
              Stop showing it to players
            </label>
          )}
        </section>
      )}
      <div class="row end">
        <button onClick={onClose}>Cancel</button>
        <button
          class="primary"
          onClick={async () => {
            if (await act({ do: 'reset', ...(map && v.what.length ? { map: v } : {}), ...(close ? { close } : {}) }))
              onClose();
          }}
        >
          Reset
        </button>
      </div>
    </Dialog>
  );
}
