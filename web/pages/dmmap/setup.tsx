/** The map’s size, light and rules. */
import { type BattleMap, type MapOp, MAX_SIDE } from '../../../shared/map/index.ts';
import { Field, Icon, NumberInput, Segmented } from '../../ui.tsx';

export function Setup({
  m,
  op,
  picture,
  drop,
}: {
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  picture: () => void;
  drop: () => void;
}) {
  const check = (on: boolean, text: string, hint: string, set: (v: boolean) => MapOp) => (
    <label class="check set_">
      <input type="checkbox" checked={on} onChange={() => void op(set(!on))} />
      <span>
        <b>{text}</b>
        <small class="block">{hint}</small>
      </span>
    </label>
  );
  return (
    <>
      <div>
        <b>Light</b>
        <Segmented
          label="Light"
          value={m.light}
          onSet={(light) => void op({ m: 'set', put: { light } })}
          options={[
            { id: 'bright', name: 'Bright', tip: 'Daylight. Lamps and darkvision change nothing.' },
            {
              id: 'dim',
              name: 'Dim',
              tip: 'Twilight or moonlight. Everything in line of sight shows, a little darker.',
            },
            { id: 'dark', name: 'Dark', tip: 'Only darkvision and lights show anything' },
          ]}
        />
        <small>In the dark, characters see only by darkvision, carried light and lights you place.</small>
      </div>
      <details class="fold">
        <summary>Picture and size</summary>
        <div class="stack tight">
          <div class="row">
            <button data-tip="Choose a picture and line it up with the grid" onClick={picture}>
              <Icon n="map" />
              {m.image ? 'Change or realign the picture' : 'Add a picture'}
            </button>
            {m.image && <button onClick={() => void op({ m: 'set', put: { image: null } })}>Remove the picture</button>}
          </div>
          <div class="row">
            <Field label="Squares across">
              <NumberInput
                value={m.cols}
                min={3}
                max={MAX_SIDE}
                onSet={(cols) => void op({ m: 'size', cols, rows: m.rows })}
              />
            </Field>
            <Field label="Squares down">
              <NumberInput
                value={m.rows}
                min={3}
                max={MAX_SIDE}
                onSet={(rows) => void op({ m: 'size', cols: m.cols, rows })}
              />
            </Field>
          </div>
          {m.image && <p class="soft">Changing the size removes the picture, because it no longer fits the squares.</p>}
          <div>
            <button class="danger" data-tip="Asks first. You can undo it." onClick={drop}>
              Remove the map
            </button>
          </div>
        </div>
      </details>
      <details class="fold">
        <summary>Rules on this map</summary>
        <div class="stack tight">
          <div>
            <b>Diagonals</b>
            <Segmented
              label="Diagonals"
              value={m.diagonals}
              onSet={(diagonals) => void op({ m: 'set', put: { diagonals } })}
              options={[
                {
                  id: 'simple',
                  name: 'Always 5 ft',
                  tip: 'The usual rule: a diagonal step costs the same as any other',
                },
                {
                  id: 'alternate',
                  name: '5, then 10 ft',
                  tip: 'The optional rule: every second diagonal step costs double',
                },
              ]}
            />
          </div>
          <Field
            label="Highest anyone can fly, in feet"
            hint={m.ceiling ? 'Heights above this are lowered to it.' : '0 means no limit.'}
          >
            <NumberInput
              value={m.ceiling ?? 0}
              min={0}
              max={1000}
              onSet={(n) => void op({ m: 'set', put: { ceiling: n || null } })}
            />
          </Field>
          {check(
            !!m.strict,
            'Only you teleport people or let them through walls',
            'Off: players do it themselves, for a spell or a feature. The log says who did.',
            (strict) => ({ m: 'set', put: { strict } }),
          )}
          {check(
            m.memory,
            'Explored places stay on the map',
            'Dimmed, and without anyone who is there now.',
            (memory) => ({ m: 'set', put: { memory } }),
          )}
          {check(
            m.order,
            'Turn order lists only who a player can see',
            'Off: everyone in the fight is listed, except those you hide.',
            (order) => ({ m: 'set', put: { order } }),
          )}
        </div>
      </details>
    </>
  );
}
