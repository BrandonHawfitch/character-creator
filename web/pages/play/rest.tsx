/** Taking a rest: what it would bring back, what it did bring back, and what may be changed now. */
import { useState } from 'preact/hooks';
import * as K from '../../../shared/combat.ts';
import { picksFor, signed } from '../../../shared/engine.ts';
import {
  levelsOf,
  nothingToChange,
  type Recovery,
  recoverable,
  type RestChanges,
  restChanges,
  type RestKind,
  restSays,
  restSeen,
} from '../../../shared/rest.ts';
import type { Play, Slot } from '../../../shared/types.ts';
import { ChoiceBox, type Editing, SpellPicker, tidy } from '../../choices.tsx';
import { Term } from '../../tips.tsx';
import { Dialog, Icon, useApp, useChar } from '../../ui.tsx';

type Report = NonNullable<Play['rest']>;

const listOf = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
const some = (l: string[], n = 6) => listOf(l.length > n ? [...l.slice(0, n - 1), `${l.length - n + 1} more`] : l);
/** "hit points, spell slots and Second Wind": what came back, in a few words. */
const names = (r: Report) => [
  ...new Set(
    r.back
      .filter((b) => b.name !== 'Exhaustion')
      .map((b) =>
        b.name === 'Hit points'
          ? 'hit points'
          : /^Level \d spell slots$/.test(b.name)
            ? 'spell slots'
            : b.name.replace(/^Hit Dice .*/, 'Hit Dice').replace(/^Pact slots .*/, 'pact slots'),
      ),
  ),
];
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** "your prepared spells and Armor model" */
const changeable = (x: RestChanges) => [
  ...x.prepare.map((p) => `your ${x.prepare.length > 1 ? `${p.name} ` : ''}prepared spells`),
  ...x.slots.map((s) => s.choice.label),
  ...(x.makes.length ? ['what you make'] : []),
];

function HitDice() {
  const { c, sheet, update } = useChar();
  const { dice } = useApp();
  const pools = [...new Set(sheet.classes.map((x) => x.hitDie))].map((d) => {
    const max = sheet.classes.filter((x) => x.hitDie === d).reduce((n, x) => n + x.level, 0);
    return { d, max, left: max - (c.play.hitDiceUsed[`d${d}`] ?? 0) };
  });
  const hp = K.currentHp(c, sheet);
  return (
    <>
      {pools.map((p) => (
        <div class="row between" key={p.d}>
          <span>
            <b>{p.left}</b> of {p.max} d{p.d} left
          </span>
          <button
            disabled={!p.left || hp >= sheet.hp.value}
            onClick={() => {
              const r = dice(`1d${p.d}`, 'Hit Die');
              update((x) => K.spendHitDie(x, sheet, p.d, r.total));
            }}
          >
            Roll d{p.d} {signed(sheet.mods.con)}
          </button>
        </div>
      ))}
    </>
  );
}

/** Which spent slots come back, within the levels allowed. */
function Recover({ r }: { r: Recovery }) {
  const { c, sheet, update } = useChar();
  const [picks, setPicks] = useState<Record<number, number>>({});
  const list = recoverable(c, sheet, r);
  const used = levelsOf(picks);
  if (!list.length) return null;
  const set = (l: number, by: number) => setPicks({ ...picks, [l]: (picks[l] ?? 0) + by });
  return (
    <section class="restitem" aria-label={r.name}>
      <h4>{r.name}</h4>
      <p class="soft">
        Choose spent slots worth up to {r.levels} level{r.levels > 1 ? 's' : ''} in all, once per long rest. {used} of{' '}
        {r.levels} chosen.
      </p>
      {list.map(({ level, spent }) => (
        <div class="row between" key={level}>
          <span>
            Level {level} <small>({spent} spent)</small>
          </span>
          <div class="stepper">
            <button aria-label={`One level ${level} slot less`} disabled={!picks[level]} onClick={() => set(level, -1)}>
              −
            </button>
            <b>{picks[level] ?? 0}</b>
            <button
              aria-label={`One level ${level} slot more`}
              disabled={(picks[level] ?? 0) >= spent || used + level > r.levels}
              onClick={() => set(level, 1)}
            >
              +
            </button>
          </div>
        </div>
      ))}
      <button disabled={!used} onClick={() => update((x) => K.recover(x, sheet, r, picks))}>
        Bring these back
      </button>
    </section>
  );
}

function Again({ slot, e }: { slot: Slot; e: Editing }) {
  const names = picksFor(slot, e.c, e.content, e.sheet)
    .filter((p) => slot.chosen.includes(p.id))
    .map((p) => p.name);
  const text = e.sheet.features.find((f) => f.feature.id === slot.feature)?.feature.text;
  const said = restSays(text)[0]?.text;
  return (
    <details class="restitem">
      <summary>
        <b>{slot.choice.label}</b>
        <small>{names.length ? some(names, 4) : 'Not chosen yet'}</small>
      </summary>
      {said && <p class="soft">{said}</p>}
      <ChoiceBox slot={slot} e={e} heading="h4" open />
    </details>
  );
}

function Changes({ x, onLeave }: { x: RestChanges; onLeave: () => void }) {
  const { c, sheet, content, update } = useChar();
  const e: Editing = { c, content, sheet, set: (f) => update(tidy(content, f)) };
  const [spells, setSpells] = useState<string>();
  const k = sheet.casters.find((y) => y.id === spells);
  return (
    <>
      {x.recover.map((r) => (
        <Recover key={r.uses} r={r} />
      ))}
      {x.prepare.map((p) => (
        <div class="restitem row between" key={p.caster}>
          <span class="grow">
            <b>{x.prepare.length > 1 ? `${p.name}: prepared spells` : 'Prepared spells'}</b>
            <small class="block">
              {p.many === 'one' ? 'You can replace one of them' : 'You can change any of them'}
              {p.cantrip && ', and one cantrip'}.
            </small>
          </span>
          <button onClick={() => setSpells(p.caster)} aria-label={`Change ${p.name} spells`}>
            Change spells
          </button>
        </div>
      ))}
      {x.slots.map((s) => (
        <Again key={s.key} slot={s} e={e} />
      ))}
      {x.makes.length > 0 && (
        <div class="restitem row between">
          <span class="grow">
            <b>What you make</b>
            <small class="block">{some(x.makes, 4)}</small>
          </span>
          <a class="btn" href={`#/c/${c.id}/items`} onClick={onLeave}>
            Open Items
          </a>
        </div>
      )}
      {x.says.map((s) => (
        <div class="restitem" key={s.text}>
          <b>{s.name}</b>
          <p class="soft">{s.text}</p>
        </div>
      ))}
      {k && (
        <Dialog wide title={`${k.name} spells`} onClose={() => setSpells(undefined)}>
          <SpellPicker k={k} e={e} start={k.mode === 'spellbook' ? 'mine' : 'all'} />
          <div class="row end">
            <button class="primary" onClick={() => setSpells(undefined)}>
              Done
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

const Came = ({ r }: { r: Report }) => (
  <>
    <h3>What came back</h3>
    {r.back.length ? (
      <ul class="cameback">
        {r.back.map((b) => (
          <li key={b.name}>
            <span>{b.name}</span>
            <span>
              <span class="sr">from </span>
              {b.from} <span aria-hidden="true">→</span>
              <span class="sr"> to </span> <b>{b.to}</b>
            </span>
          </li>
        ))}
      </ul>
    ) : (
      <p>Nothing that a {r.kind} rest brings back was used up.</p>
    )}
    {r.gone.length > 0 && (
      <p>
        <b>Ended:</b> {listOf(r.gone)}.
      </p>
    )}
  </>
);

/** What a rest would do, before it is taken. */
function Before({ kind }: { kind: RestKind }) {
  const { c, sheet } = useChar();
  const r = (kind === 'short' ? K.shortRest : K.longRest)(c, sheet).play.rest!;
  const x = restChanges(c, sheet, kind);
  // nothing to recover while no slot is spent
  x.recover = x.recover.filter((y) => recoverable(c, sheet, y).length);
  const can = changeable(x);
  return (
    <p class="soft">
      {names(r).length ? `Brings back ${some(names(r))}.` : 'Nothing that it would bring back is used up.'}
      {r.back.some((b) => b.name === 'Exhaustion') && ' Lowers your exhaustion by one.'}
      {r.gone.length > 0 && ` Ends ${some(r.gone, 4)}.`}
      {x.recover.map((y) => ` ${y.name} then brings back some spell slots.`)}
      {can.length > 0 && ` You can then change ${some(can, 4)}.`}
    </p>
  );
}

/** `done`: straight to the report of a rest already taken. */
export function Rest({ onClose, done }: { onClose: () => void; done?: boolean }) {
  const { c, sheet, update } = useChar();
  const [over, setOver] = useState(!!done);
  // Hit Dice rolled here are part of this rest
  const [from] = useState(() => K.currentHp(c, sheet));
  const r = c.play.rest;
  if (over && r) {
    const x = restChanges(c, sheet, r.kind);
    x.recover = x.recover.filter((y) => recoverable(c, sheet, y).length);
    const hurt = r.kind === 'short' && K.currentHp(c, sheet) < sheet.hp.value;
    const read = () => {
      update(restSeen);
      onClose();
    };
    return (
      <Dialog title={r.kind === 'long' ? 'Long rest finished' : 'Short rest finished'} onClose={read}>
        <Came r={r} />
        {hurt && (
          <details class="restitem" open={!!done}>
            <summary>
              <b>Hit Dice</b>
              <small>
                {K.currentHp(c, sheet)} of {sheet.hp.value} HP
              </small>
            </summary>
            <HitDice />
          </details>
        )}
        {!nothingToChange(x) && (
          <>
            <h3>What you can change now</h3>
            <Changes x={x} onLeave={onClose} />
          </>
        )}
        <div class="row end">
          <button class="primary" onClick={read}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Rest" onClose={onClose}>
      <h3>
        <Term>Short rest</Term>
      </h3>
      <p>
        Spend Hit Dice to heal, then finish. HP: <b>{K.currentHp(c, sheet)}</b> of {sheet.hp.value}
      </p>
      <HitDice />
      <Before kind="short" />
      <button
        onClick={() => {
          update((y) => K.shortRest(y, sheet, from));
          setOver(true);
        }}
      >
        Finish short rest
      </button>
      <h3>
        <Term>Long rest</Term>
      </h3>
      <Before kind="long" />
      <button
        class="primary"
        onClick={() => {
          update((y) => K.longRest(y, sheet));
          setOver(true);
        }}
      >
        Take a long rest
      </button>
    </Dialog>
  );
}

/** A rest that was taken while nobody looked, such as one the DM gave everybody. */
export function RestNote() {
  const { c, sheet, update } = useChar();
  const [open, setOpen] = useState(false);
  const r = c.play.rest;
  if (!r) return null;
  const x = restChanges(c, sheet, r.kind);
  const can = changeable(x);
  return (
    <section class="panel row between restnote" aria-label="Rest">
      <span class="grow">
        <b>{r.kind === 'long' ? 'You finished a long rest' : 'You finished a short rest'}</b>
        <small class="block">
          {names(r).length > 0 && `${upper(some(names(r), 4))} came back.`}
          {x.recover.some((y) => recoverable(c, sheet, y).length) &&
            ` You can use ${some(x.recover.map((y) => y.name))}.`}
          {can.length > 0 && ` You can change ${some(can, 3)}.`}
        </small>
      </span>
      <button class="primary" onClick={() => setOpen(true)}>
        See it
      </button>
      <button class="iconbtn quiet" aria-label="Put the rest away" onClick={() => update(restSeen)}>
        <Icon n="close" />
      </button>
      {open && <Rest done onClose={() => setOpen(false)} />}
    </section>
  );
}
