/** Showing and hiding squares by hand. */
import type { ComponentChildren } from 'preact';
import { type BattleMap, type MapOp, shareOf } from '../../../shared/map/index.ts';
import type { Paint } from './tools.ts';

import { Field, Icon, Segmented } from '../../ui.tsx';

export function FogPanel({
  m,
  op,
  who,
  setLayer,
  paint,
  setPaint,
  eye,
  setAs,
  nameOfKey,
  someone,
  sizes,
}: {
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  /** whose fog the brush changes */ who: string;
  setLayer: (k: string) => void;
  paint: Paint;
  setPaint: (p: Paint) => void;
  /** whose eyes the DM looks through */ eye: string;
  setAs: (k: string) => void;
  nameOfKey: (k: string) => string;
  /** every group and person, as options */ someone: ComponentChildren;
  /** the brush sizes */ sizes: ComponentChildren;
}) {
  return (
    <>
      <Field
        label="Fog for"
        hint="Whose fog your brush changes. One person’s fog wins over their group’s, and that over everyone’s."
      >
        <select value={who} onChange={(x) => setLayer(x.currentTarget.value)}>
          <option value="all">Everyone</option>
          {someone}
        </select>
      </Field>
      <Segmented
        label="Paint"
        value={paint}
        onSet={setPaint}
        options={[
          { id: '+', name: 'Show', tip: 'Always seen, through walls and in the dark' },
          { id: '-', name: 'Hide', tip: 'Never seen, even from right beside it' },
          { id: '.', name: 'Automatic', tip: 'Rub out what you painted, so sight decides again' },
        ]}
      />
      <p class="soft">
        {
          {
            '+': `Always seen by ${nameOfKey(who)}, with whoever stands there.${shareOf(m) === 'sight' && who !== 'all' ? ' Allies who share sight see it too.' : ''}`,
            '-': `Never seen by ${nameOfKey(who)}, even right beside it.`,
            '.': 'Rubs out what you painted. Sight decides again.',
          }[paint]
        }{' '}
        On your map, green + is always shown and red − always hidden.
      </p>
      {sizes}
      <details class="fold">
        <summary>The whole map at once</summary>
        <div class="stack tight">
          <div class="row">
            <button
              data-tip={`Every square, for ${nameOfKey(who)}`}
              onClick={() => void op({ m: 'brush', who, at: 'all', to: '+' })}
            >
              Show everything
            </button>
            <button
              data-tip={`Every square, for ${nameOfKey(who)}. Nobody’s own sight counts while it is hidden.`}
              onClick={() => void op({ m: 'brush', who, at: 'all', to: '-' })}
            >
              Hide everything
            </button>
          </div>
          <div class="row">
            <button
              data-tip="Explored squares go dark again until someone sees them. What is in sight now stays."
              onClick={() => void op({ m: 'forget', who, at: 'all' })}
            >
              Forget explored places
            </button>
            {who !== 'all' && eye !== who && (
              <button
                data-tip="Look at the map through their eyes. Nothing changes for the players."
                onClick={() => setAs(who)}
              >
                <Icon n="eye" />
                See as {nameOfKey(who)}
              </button>
            )}
          </div>
        </div>
      </details>
      <section>
        <h3>Painted now</h3>
        {Object.keys(m.brush).length ? (
          <ul class="painted">
            {Object.entries(m.brush).map(([k, v]) => {
              const [a, b] = ['+', '-'].map((z) => v.split(z).length - 1);
              return (
                <li key={k}>
                  <button
                    class={`quiet grow${k === who ? ' on' : ''}`}
                    data-tip="Work on this fog"
                    onClick={() => setLayer(k)}
                  >
                    <b>{k === 'all' ? 'Everyone' : nameOfKey(k)}</b>
                    <small class="block">{[a && `${a} shown`, b && `${b} hidden`].filter(Boolean).join(', ')}</small>
                  </button>
                  <button
                    data-tip="Rub all of it out"
                    onClick={() => void op({ m: 'brush', who: k, at: 'all', to: '.' })}
                  >
                    Clear
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="soft">Nothing. Everyone sees what their character can.</p>
        )}
      </section>
      {eye && (
        <p class="legend_">
          <span>
            <i style={{ background: '#d8d0bd' }} />
            Seen now
          </span>
          <span>
            <i style={{ background: '#5d5b55' }} />
            Remembered
          </span>
          <span>
            <i style={{ background: '#141a1c' }} />
            Unknown
          </span>
        </p>
      )}
    </>
  );
}
