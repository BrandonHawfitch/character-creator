/** The state a map goes back to: saved by the DM, never by itself. */
import { useState } from 'preact/hooks';
import type { Encounter } from '../../../shared/fight/index.ts';
import { changedSince, PARTS, type Kept, type MapOp, type Part } from '../../../shared/map/index.ts';
import { Confirm, Dialog, Icon, Segmented } from '../../ui.tsx';

export type To = 'start' | 'fight';
export interface Back {
  to: To;
  what: Part[];
}
const when = (k: Kept) =>
  k.at
    ? new Date(k.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';
const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const SAY: Record<Part, [string, (n: number) => string]> = {
  places: ['Positions', (n) => s(n, 'stands', 'stand') + ' somewhere else'],
  doors: ['Doors', (n) => s(n, 'door was', 'doors were') + ' opened, closed, locked or found'],
  layers: ['Areas, falling floor and objects', (n) => s(n, 'has', 'have') + ' changed'],
  seen: ['Explored places', (n) => `${s(n, 'has', 'have')} seen other parts since`],
  fog: ['Painted fog', () => 'painted differently'],
  groups: ['Alliances', (n) => s(n, 'is', 'are') + ' in another group'],
  build: ['Walls, terrain and lights', () => 'Anything you drew or erased since then is lost'],
};
/** What to go back for unless told otherwise. Your own drawing is only undone when asked. */
const usual = (e: Encounter, to: To): Part[] => {
  const k = kept(e, to);
  return k ? PARTS.filter((p) => p !== 'build' && changedSince(e, k)[p]) : [];
};
const kept = (e: Encounter, to: To) => (to === 'start' ? e.map?.start : e.map?.home);
export const backTo = (e: Encounter): Back => {
  const to: To = e.map?.start || !e.map?.home ? 'start' : 'fight';
  return { to, what: usual(e, to) };
};

/** Which state, and which parts of it. */
export function PickBack({ e, v, onSet }: { e: Encounter; v: Back; onSet: (v: Back) => void }) {
  const k = kept(e, v.to);
  if (!k) return null;
  const n = changedSince(e, k);
  const parts = PARTS.filter((p) => n[p]);
  return (
    <div class="stack tight">
      {e.map!.start && e.map!.home && (
        <Segmented
          label="Go back to"
          value={v.to}
          onSet={(to) => onSet({ to, what: usual(e, to) })}
          options={[
            { id: 'start', name: 'Your starting point' },
            { id: 'fight', name: 'When combat last started' },
          ]}
        />
      )}
      <p class="soft">
        {v.to === 'start'
          ? `The starting point you saved${when(k) && ` on ${when(k)}`}.`
          : `How the map stood when combat last started${when(k) && `, on ${when(k)}`}.`}
      </p>
      {parts.length ? (
        parts.map((p) => (
          <label class="check set_" key={p}>
            <input
              type="checkbox"
              checked={v.what.includes(p)}
              onChange={() =>
                onSet({ ...v, what: v.what.includes(p) ? v.what.filter((x) => x !== p) : [...v.what, p] })
              }
            />
            <span>
              <b>{SAY[p][0]}</b>
              <small class="block">{SAY[p][1](n[p]!)}</small>
            </span>
          </label>
        ))
      ) : (
        <p>
          <b>The map is already that way.</b>
        </p>
      )}
    </div>
  );
}
export function PutBack({ e, op, onClose }: { e: Encounter; op: (o: MapOp) => Promise<boolean>; onClose: () => void }) {
  const [v, set] = useState(() => backTo(e));
  const any = e.map?.start || e.map?.home;
  return (
    <Dialog title="Put the map back" onClose={onClose}>
      {any ? (
        <>
          <PickBack {...{ e, v }} onSet={set} />
          <p class="soft">Hit points, conditions and initiative stay as they are. You can undo this.</p>
        </>
      ) : (
        <p>
          There is nothing to go back to yet. Save a starting point under <b>Setup</b> when the map is the way you want
          it.
        </p>
      )}
      <div class="row end">
        <button onClick={onClose}>{any ? 'Cancel' : 'Close'}</button>
        {any && (
          <button
            class="primary"
            disabled={!v.what.length}
            onClick={async () => {
              if (await op({ m: 'return', ...v })) onClose();
            }}
          >
            Put back
          </button>
        )}
      </div>
    </Dialog>
  );
}
/** The first thing under Setup. */
export function StartPoint({ e, op }: { e: Encounter; op: (o: MapOp) => Promise<boolean> }) {
  const [ask, setAsk] = useState<'back' | 'save' | 'clear' | null>(null);
  const k = e.map!.start;
  const n = k ? changedSince(e, k) : {};
  const since = PARTS.filter((p) => n[p]).map((p) => SAY[p][0].toLowerCase());
  const save = () => void op({ m: 'keep' });
  return (
    <section class="startpoint stack tight">
      <h3>Starting point</h3>
      {k ? (
        <p>
          <b>Saved{when(k) && ` ${when(k)}`}.</b>{' '}
          {since.length ? `Changed since: ${since.join(', ')}.` : 'The map is that way now.'}
        </p>
      ) : (
        <p>
          <b>None saved yet.</b> Save one when the map is ready to play, and you can always put it back that way.
        </p>
      )}
      <div class="row">
        <button
          class={k ? '' : 'primary'}
          disabled={!!k && !since.length}
          data-tip="Remembers positions, doors, walls, terrain, lights, fog, alliances and explored places as they are now"
          onClick={() => (k ? setAsk('save') : save())}
        >
          <Icon n="check" />
          {k ? 'Replace with how it is now' : 'Save how it is now'}
        </button>
        {(k || e.map!.home) && (
          <button data-tip="Asks what to put back first" onClick={() => setAsk('back')}>
            <Icon n="undo" />
            Put the map back…
          </button>
        )}
        {k && (
          <button class="quiet" onClick={() => setAsk('clear')}>
            Forget it
          </button>
        )}
      </div>
      <p class="soft">Only you change it. Starting or ending combat doesn’t.</p>
      {ask === 'back' && <PutBack {...{ e, op }} onClose={() => setAsk(null)} />}
      {ask === 'save' && (
        <Confirm title="Replace the starting point?" yes="Replace" onClose={() => setAsk(null)} onYes={save}>
          <p>
            The map as it is now becomes the starting point, instead of the one saved{when(k!) && ` on ${when(k!)}`}.
            Different now: {since.join(', ')}.
          </p>
        </Confirm>
      )}
      {ask === 'clear' && (
        <Confirm
          title="Forget the starting point?"
          yes="Forget it"
          onClose={() => setAsk(null)}
          onYes={() => void op({ m: 'keep', clear: true })}
        >
          <p>The map itself doesn’t change.</p>
        </Confirm>
      )}
    </section>
  );
}
