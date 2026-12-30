/** One thing a character can do, as a row with its button: in the quick view and among the favorites. */
import { type Can, whenOf } from '../../../shared/assist/quick.ts';
import * as K from '../../../shared/combat.ts';
import { useChar } from '../../ui.tsx';
import { AttackRow } from './actions.tsx';
import type { Doing } from './doing.tsx';
import { Star } from './star.tsx';

/** One button for whatever it is. */
export function DoIt({
  x,
  d,
  main,
  name,
}: {
  x: Can;
  d: Pick<Doing, 'cast' | 'act' | 'strike'> & Partial<Pick<Doing, 'basic'>>;
  main?: boolean;
  name?: boolean;
}) {
  const [word, go] = x.std
    ? ['Do it', () => d.basic?.(x.std!)]
    : x.spell
      ? ['Cast', () => d.cast(x.spell!)]
      : x.act
        ? [x.act.on ? 'End' : x.act.spell ? 'Cast' : x.act.buff ? 'Start' : 'Use', () => d.act(x.act!)]
        : ['Attack', () => d.strike(x.attack!)];
  return (
    <button class={main ? 'primary' : 'use'} aria-label={`${word} ${x.name}`} disabled={!!x.off} onClick={go}>
      {word}
      {name && ` ${x.name}`}
    </button>
  );
}

/** One thing to do: what it is, why or what it costs, and its button. pin: with a star to keep it at hand. */
export function Row({
  x,
  d,
  pin,
  plain,
}: {
  x: Can;
  d: Doing;
  pin?: boolean;
  /** as a favorite: when, not why */ plain?: boolean;
}) {
  const { c, sheet } = useChar();
  const star = pin && <Star k={x.key} name={x.name} />;
  if (x.attack)
    return (
      <div class="qrow atk_">
        <AttackRow a={x.attack} onInfo={() => d.explain(x.attack!)} onHit={() => d.strike(x.attack!)} />
        {!plain && (
          <div class="row between">
            <small>{x.why}</small>
            {star}
          </div>
        )}
      </div>
    );
  const u = (x.act ?? x.spell?.from)?.uses;
  const slot = x.spell?.spell.level ? K.castingOptions(c, sheet, x.spell.spell).find((o) => o.left > 0) : undefined;
  const cost =
    u && u.max < 99
      ? `${u.left} of ${u.max} left`
      : slot
        ? `Uses a level ${slot.slot} slot, ${slot.left} left`
        : x.spell?.spell.level
          ? x.spell.note
          : '';
  return (
    <div class="qrow">
      <span class="grow">
        <button
          class="rowname"
          aria-label={`${x.name}. Read it`}
          onClick={() => (x.std ? d.basic(x.std) : x.spell ? d.cast(x.spell) : d.read(x.act!))}
        >
          <b>{x.name}</b>
        </button>
        {!plain && <span class="why">{x.why}</span>}
        {plain ? (
          <small class={x.off ? 'danger' : ''}>{[whenOf(x), x.off ?? cost].filter(Boolean).join(' · ')}</small>
        ) : (
          cost && <small>{cost}</small>
        )}
      </span>
      {star}
      <DoIt x={x} d={d} />
    </div>
  );
}
