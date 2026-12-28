/** Hit points, spell slots, uses, conditions, effects and rests. */
import { useState } from 'preact/hooks';
import * as K from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import { describeEffect } from '../../../shared/import/effects.ts';

import { EX14 } from './index.tsx';
import { useFightFor } from '../table.tsx';
import { Term } from '../../tips.tsx';
import { CONDITION } from '../../../shared/terms.ts';
import { Dialog, Icon, Note, useApp, useChar } from '../../ui.tsx';

const Pips = ({
  max,
  used,
  label,
  onSet,
}: {
  max: number;
  used: number;
  label: string;
  onSet: (used: number) => void;
}) =>
  max > 10 ? (
    <div class="stepper">
      <button aria-label={`Use one: ${label}`} disabled={used >= max} onClick={() => onSet(used + 1)}>
        −
      </button>
      <b>
        {max - used}
        <small> / {max}</small>
      </b>
      <button aria-label={`Regain one: ${label}`} disabled={!used} onClick={() => onSet(used - 1)}>
        +
      </button>
    </div>
  ) : (
    <div class="pips" role="group" aria-label={`${label}: ${max - used} of ${max} left`}>
      {Array.from({ length: max }, (_, i) => {
        const left = i < max - used;
        return (
          <button
            key={i}
            class={left ? 'left' : ''}
            aria-label={left ? `Use one ${label}` : `Regain one ${label}`}
            onClick={() => onSet(used + (left ? 1 : -1))}
          >
            <i />
          </button>
        );
      })}
    </div>
  );

// ---------------------------------------------------------------- the bar on top

export function Status({ onSave, onRest }: { onSave: (dc: number) => void; onRest: () => void }) {
  const { c, sheet, update } = useChar();
  const t = c.play.turn;
  const { led, other } = useFightFor(c.id);
  const flip = (k: 'action' | 'bonus' | 'reaction') =>
    update((x) => (x.play.turn ? { ...x, play: { ...x.play, turn: { ...x.play.turn, [k]: !x.play.turn[k] } } } : x));
  return (
    <div class="status">
      <Hp onSave={onSave} />
      <section class="panel stack tight">
        <div class="row between">
          <h2>{t ? `Round ${t.round}` : 'Your turn'}</h2>
          <div class="row">
            <button class="quiet" onClick={onRest}>
              Rest
            </button>
            {t && !led && (
              <button class="quiet" onClick={() => update(K.endTurns)}>
                Stop tracking
              </button>
            )}
          </div>
        </div>
        {t ? (
          <>
            <div class="turn">
              {(
                [
                  ['action', 'Action'],
                  ['bonus', 'Bonus action'],
                  ['reaction', 'Reaction'],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  class={t[k] ? 'used' : ''}
                  aria-pressed={!t[k]}
                  data-tip={l}
                  data-tip-more
                  onClick={() => flip(k)}
                >
                  <Icon n={t[k] ? 'close' : 'check'} />
                  <span>
                    {l}
                    <small>{t[k] ? 'used' : 'ready'}</small>
                  </span>
                </button>
              ))}
            </div>
            {led ? (
              <small>The DM keeps the turns. These reset when yours begins.</small>
            ) : (
              <button class="primary" onClick={() => update((x) => K.nextTurn(x, sheet.buffs))}>
                Start my next turn
              </button>
            )}
          </>
        ) : led ? (
          <small>The DM keeps the turns. Yours begins by itself.</small>
        ) : other ? (
          <Note>The DM is running a fight, and {c.name || 'this character'} isn’t in it yet. Ask them to add you.</Note>
        ) : (
          <>
            <p class="soft">
              Playing without the DM’s screen? Count your own rounds, and see at a glance what you’ve used this turn. It
              only changes this sheet. When the DM starts a fight, this happens by itself.
            </p>
            <div>
              <button onClick={() => update(K.startTurns)}>Track my own turns</button>
            </div>
          </>
        )}
        {c.play.concentration && (
          <div class="conc">
            <span class="grow">
              <Term>Concentration</Term>: <b>{c.play.concentration.name}</b>
            </span>
            <button onClick={() => update((x) => K.dropConcentration(x))}>End</button>
          </div>
        )}
      </section>
    </div>
  );
}

export function Hp({
  onSave,
  small,
}: {
  onSave: (dc: number) => void;
  /** the boxes to change it folded away */ small?: boolean;
}) {
  const { c, sheet, update } = useChar();
  const { say, roll } = useApp();
  const [n, setN] = useState('');
  const hp = K.currentHp(c, sheet);
  const v = Math.max(0, Math.round(Number(n)) || 0);
  const d = c.play.death;
  const hit = () => {
    const r = K.damage(c, sheet, v);
    update(() => r.c);
    if (r.note) say(r.note, true);
    if (r.concentration) onSave(r.concentration);
    setN('');
  };
  const mark = (k: 'success' | 'fail') =>
    update((x) => ({ ...x, play: { ...x.play, death: { ...x.play.death, [k]: (x.play.death[k] + 1) % 4 } } }));
  const form = (
    <div class="row hpform">
      <input
        class="num"
        type="text"
        inputMode="numeric"
        placeholder="0"
        aria-label="Amount"
        value={n}
        onInput={(e) => setN(e.currentTarget.value.replace(/\D/g, '').slice(0, 4))}
      />
      <button disabled={!v} onClick={hit}>
        Damage
      </button>
      <button
        disabled={!v}
        onClick={() => {
          update((x) => K.heal(x, sheet, v));
          setN('');
        }}
      >
        Heal
      </button>
      <button
        disabled={!v}
        onClick={() => {
          if (v <= c.play.temp) say('You already have as many temporary HP. They don’t add up.');
          update((x) => K.gainTemp(x, v));
          setN('');
        }}
      >
        Temporary
      </button>
    </div>
  );
  return (
    <section class="panel stack tight">
      <div class="row between">
        <h2 class="sr">Hit points</h2>
        <p class="hpnow" aria-live="polite">
          {hp}
          <small> / {sheet.hp.value} HP</small>
        </p>
        {c.play.temp > 0 && (
          <p>
            <b>+{c.play.temp}</b> <Term tip="A buffer lost before your real hit points.">temporary</Term>{' '}
            <button class="quiet" onClick={() => update((x) => ({ ...x, play: { ...x.play, temp: 0 } }))}>
              Clear
            </button>
          </p>
        )}
      </div>
      <div class={`bar${hp <= sheet.hp.value / 4 ? ' low' : ''}`}>
        <i style={{ width: `${(hp / Math.max(1, sheet.hp.value)) * 100}%` }} />
      </div>
      {small ? (
        <details>
          <summary>Damage or heal</summary>
          {form}
        </details>
      ) : (
        form
      )}
      {hp === 0 && sheet.hp.value > 0 && (
        <div class="stack tight">
          <h3>
            <Term tip="At 0 HP, roll a d20 on your turn. 10 or more is a success. Three successes and you’re stable; three failures and you die.">
              Death saves
            </Term>
          </h3>
          <div class="row">
            <button onClick={() => mark('success')} aria-label={`Successes: ${d.success} of 3. Add one`}>
              Successes {'●'.repeat(d.success)}
              {'○'.repeat(3 - d.success)}
            </button>
            <button onClick={() => mark('fail')} aria-label={`Failures: ${d.fail} of 3. Add one`}>
              Failures {'●'.repeat(d.fail)}
              {'○'.repeat(3 - d.fail)}
            </button>
            {d.fail < 3 && d.success < 3 && (
              <button
                class="primary"
                onClick={() => {
                  const r = roll({ value: 0, parts: [] }, 'Death save');
                  const x = K.deathSave(c, Number(/\[(\d+)/.exec(r.detail)?.[1] ?? r.total));
                  update(() => x.c);
                  say(x.note);
                }}
              >
                <Icon n="d20" />
                Roll
              </button>
            )}
          </div>
          {d.fail >= 3 && <Note bad>Three failed saves. Your character dies unless something intervenes.</Note>}
          {d.success >= 3 && <Note>Stable at 0 HP.</Note>}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- what's left to spend, and what's affecting you

export function Spend({ onNoSpells }: { onNoSpells: boolean }) {
  const { c, sheet, update } = useChar();
  const { dice } = useApp();
  const p = c.play;
  const setSlot = (l: number, used: number) =>
    update((x) => ({ ...x, play: { ...x.play, slotsUsed: { ...x.play.slotsUsed, [l]: used } } }));
  const res = sheet.resources.filter((r) => r.max < 99);
  const back = (r: (typeof res)[number]) =>
    r.regain
      ? `Regains ${r.regain} at dawn`
      : r.reset === 'short'
        ? 'Short rest'
        : r.reset === 'long'
          ? `Long rest${r.shortRegain ? `, ${r.shortRegain} on a short rest` : ''}`
          : r.reset === 'event'
            ? 'Once per event'
            : 'Doesn’t come back by itself';
  if (!res.length && !sheet.slots.some(Boolean) && !sheet.pact && !onNoSpells) return null;
  return (
    <section class="panel">
      <h2>What you have left</h2>
      {(sheet.slots.some(Boolean) || sheet.pact) && (
        <>
          <h4 data-tip="spell slot">Spell slots</h4>
          {sheet.slots.map((max, i) =>
            max ? (
              <div class="res" key={i}>
                <span class="grow">Level {i + 1}</span>
                <Pips
                  max={max}
                  used={Math.min(max, p.slotsUsed[i + 1] ?? 0)}
                  label={`level ${i + 1} slot`}
                  onSet={(n) => setSlot(i + 1, n)}
                />
              </div>
            ) : null,
          )}
          {sheet.pact && (
            <div class="res">
              <span class="grow">
                <Term>Pact slot</Term>s, level {sheet.pact.level}
              </span>
              <Pips
                max={sheet.pact.count}
                used={Math.min(sheet.pact.count, p.pactUsed)}
                label="pact slot"
                onSet={(n) => update((x) => ({ ...x, play: { ...x.play, pactUsed: n } }))}
              />
            </div>
          )}
        </>
      )}
      {onNoSpells && (
        <p class="soft">
          No spells ready. <a href={`#/c/${c.id}/spells`}>Choose spells</a>
        </p>
      )}
      {res.length > 0 && (
        <>
          <h4>Features and items</h4>
          {res.map((r) => {
            const used = p.resourcesUsed[r.id] ?? 0;
            return (
              <div class="res" key={r.id}>
                <span class="grow">
                  {r.name}
                  {r.die ? ` d${r.die}` : ''}
                  <small>
                    {back(r)}
                    {r.source !== r.name && `, ${r.source}`}
                  </small>
                </span>
                {r.die ? (
                  <button
                    class="rollbtn"
                    onClick={() => dice(`1d${r.die}`, r.name)}
                    aria-label={`Roll 1d${r.die} for ${r.name}`}
                  >
                    d{r.die}
                  </button>
                ) : null}
                {r.regain && used > 0 && (
                  <button
                    class="rollbtn"
                    onClick={() => {
                      const n = dice(r.regain!, `${r.name} regained`).total;
                      update((x) => K.useResource(x, sheet, r.id, -n));
                    }}
                    aria-label={`Dawn: ${r.name} regains ${r.regain}`}
                  >
                    Dawn
                  </button>
                )}
                <Pips
                  max={r.max}
                  used={used}
                  label={r.name}
                  onSet={(n) => update((x) => K.useResource(x, sheet, r.id, n - used))}
                />
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

export function Effects() {
  const { c, sheet, content, update } = useChar();
  const { say } = useApp();
  const p = c.play;
  const on = p.buffs.map((b) => sheet.buffs.find((x) => x.id === b) ?? content.buffs[b]).filter(Boolean);
  const mine = sheet.buffs.filter((b) => !p.buffs.includes(b.id));
  const others = Object.values(content.buffs)
    .filter((b) => !p.buffs.includes(b.id) && !sheet.buffs.some((x) => x.id === b.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const flip = (id: string) => {
    const r = K.toggleBuff(c, sheet, content, id);
    if (r.note) say(r.note, true);
    else update(() => r.c);
  };
  return (
    <section class="panel stack tight">
      <h2>Effects on you</h2>
      {on.map((b) => (
        <div class="line" key={b.id}>
          <span class="grow">
            <b>{b.name}</b>
            <small class="block">{b.effects.map(describeEffect).join('; ') || b.text}</small>
          </span>
          <button onClick={() => flip(b.id)} aria-label={`End ${b.name}`}>
            End
          </button>
        </div>
      ))}
      {!on.length && <p class="soft">Nothing is changing your numbers right now.</p>}
      <select
        aria-label="Add an effect"
        value=""
        onChange={(e) => {
          const id = e.currentTarget.value;
          e.currentTarget.value = '';
          if (id) flip(id);
        }}
      >
        <option value="">Add an effect…</option>
        {mine.length > 0 && (
          <optgroup label="Yours">
            {mine.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="From spells and allies">
          {others.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </optgroup>
      </select>
    </section>
  );
}

export function Conditions() {
  const { c, update } = useChar();
  const p = c.play;
  const ex = (d: number) => update((x) => ({ ...x, play: { ...x.play, exhaustion: x.play.exhaustion + d } }));
  return (
    <section class="panel stack tight">
      <h2>Conditions</h2>
      {p.conditions.map((x) => (
        <div class="line" key={x}>
          <span class="grow">
            <b>{x}</b>
            <small class="block">{CONDITION[x]}</small>
          </span>
          <button onClick={() => update((y) => K.toggleCondition(y, x))} aria-label={`End ${x}`}>
            End
          </button>
        </div>
      ))}
      <select
        aria-label="Add a condition"
        value=""
        onChange={(e) => {
          const v = e.currentTarget.value;
          e.currentTarget.value = '';
          if (v) update((x) => K.toggleCondition(x, v));
        }}
      >
        <option value="">Add a condition…</option>
        {K.CONDITIONS.filter((x) => !p.conditions.includes(x)).map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <div class="res">
        <span class="grow">
          <Term>Exhaustion</Term>
          {p.exhaustion > 0 && (
            <small>
              {c.edition === '2024'
                ? p.exhaustion >= 6
                  ? 'Death'
                  : `−${p.exhaustion * 2} to d20 rolls, −${p.exhaustion * 5} ft speed`
                : EX14.slice(1, p.exhaustion + 1).join('; ')}
            </small>
          )}
        </span>
        <div class="stepper">
          <button aria-label="Less exhaustion" disabled={!p.exhaustion} onClick={() => ex(-1)}>
            −
          </button>
          <b>{p.exhaustion}</b>
          <button aria-label="More exhaustion" disabled={p.exhaustion >= 6} onClick={() => ex(1)}>
            +
          </button>
        </div>
      </div>
      <label class="check">
        <input
          type="checkbox"
          checked={p.inspiration}
          onChange={() => update((x) => ({ ...x, play: { ...x.play, inspiration: !x.play.inspiration } }))}
        />
        <span data-tip="inspiration">{c.edition === '2024' ? 'Heroic Inspiration' : 'Inspiration'}</span>
      </label>
    </section>
  );
}

export function Rest({ onClose }: { onClose: () => void }) {
  const { c, sheet, update } = useChar();
  const { dice, say } = useApp();
  const pools = [...new Set(sheet.classes.map((x) => x.hitDie))].map((d) => {
    const max = sheet.classes.filter((x) => x.hitDie === d).reduce((n, x) => n + x.level, 0);
    return { d, max, left: max - (c.play.hitDiceUsed[`d${d}`] ?? 0) };
  });
  const hp = K.currentHp(c, sheet);
  return (
    <Dialog title="Rest" onClose={onClose}>
      <h3>
        <Term>Short rest</Term>
      </h3>
      <p>
        Spend Hit Dice to heal, then finish. HP: <b>{hp}</b> of {sheet.hp.value}
      </p>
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
      <button
        onClick={() => {
          update((x) => K.shortRest(x, sheet));
          say('Short rest finished.');
          onClose();
        }}
      >
        Finish short rest
      </button>
      <h3>
        <Term>Long rest</Term>
      </h3>
      <p>
        Restores all HP, spell slots and long-rest resources, {c.edition === '2024' ? 'all' : 'half'} your Hit Dice, and
        one level of exhaustion.
      </p>
      <button
        class="primary"
        onClick={() => {
          update((x) => K.longRest(x, sheet));
          say('Long rest finished.');
          onClose();
        }}
      >
        Take a long rest
      </button>
    </Dialog>
  );
}
