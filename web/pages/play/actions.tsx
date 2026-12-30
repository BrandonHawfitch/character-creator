/** Rows for attacks, features and spells, and casting one. */
import { spotsFor } from '../../../shared/worn.ts';
import { useWear } from '../items/worn.tsx';
import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import type { PlayAction, Standard } from '../../../shared/actions.ts';
import { type Castable, readySpells } from '../../../shared/ready.ts';
import * as K from '../../../shared/combat.ts';
import { mod, resolveItem, signed } from '../../../shared/engine.ts';
import { type Ability, ABILITY_NAMES, type Attack, type Stat } from '../../../shared/types.ts';
import { levelName, SpellText } from '../../choices.tsx';
import { weaponTerm } from '../../../shared/terms.ts';
import { plainText, Term } from '../../tips.tsx';
import { called, summonsOf } from '../../../shared/summon.ts';
import { uid } from '../../../shared/util.ts';
import { type Choice, WhichOne } from './called.tsx';
import { Star } from './star.tsx';
import { aimOfSpell } from '../../../shared/map/index.ts';
import { OnMap } from '../mapaim.tsx';
import { SlotPips } from './status.tsx';
import { Fold } from '../../fold.tsx';
import { Dialog, Field, Icon, Note, useApp, useChar } from '../../ui.tsx';

export type { Castable };
export function useSpells(): Castable[] {
  const { c, sheet, content } = useChar();
  return readySpells(c, sheet, content);
}

export const useWord = (a: PlayAction) =>
  a.on
    ? 'End'
    : a.spell
      ? 'Cast'
      : a.consume
        ? 'Use up'
        : a.buff
          ? 'Start'
          : a.roll
            ? a.effect === 'heal'
              ? `Heal ${a.roll}`
              : `Use, roll ${a.roll}`
            : 'Use';

export function AttackRow({
  a,
  onInfo,
  onHit,
  star,
}: {
  a: Attack;
  onInfo: () => void;
  onHit: () => void;
  /** with a star to keep it at hand */ star?: boolean;
}) {
  const { dice } = useApp();
  const { c, content } = useChar();
  const { put } = useWear();
  const entry = c.inventory.find((e) => e.id === a.id);
  const always = (l?: string[]) => !!l?.some((x) => !x.includes(': '));
  const m = always(a.adv) === always(a.dis) ? '' : always(a.adv) ? 'ADV' : 'DIS';
  return (
    <div class="act">
      <div class="actname">
        <button class="rowname" onClick={onInfo} aria-label={`${a.name}. Show details`}>
          <b>{a.name}</b>
        </button>
        <small>
          {a.damageType}
          {a.range && <>, {a.range}</>}
          {a.properties.length > 0 && (
            <>
              ,{' '}
              {a.properties.map((x, i) => (
                <Fragment key={x}>
                  {i > 0 && ', '}
                  <Term tip={weaponTerm(x, content.edition)}>{x.toLowerCase()}</Term>
                </Fragment>
              ))}
            </>
          )}
          {a.mastery && (
            <>
              . Mastery: <Term tip={weaponTerm(a.mastery, content.edition)}>{a.mastery}</Term>
            </>
          )}
          {a.at === 'off' && ', off hand'}
          {a.at === 'both' && !a.properties.some((p) => /two-handed/i.test(p)) && ', in both hands'}
          {a.at === 'belt' && entry && (
            <>
              , not in hand{' '}
              <button class="link" onClick={() => put(entry, spotsFor(resolveItem(entry, content))[0])}>
                Draw it
              </button>
            </>
          )}
          {!a.proficient && <b class="danger"> Not proficient</b>}
          {a.ammo !== undefined && (
            <>
              {' '}
              ·{' '}
              {a.ammo ? (
                <>
                  {a.ammo.qty} {a.ammo.name.toLowerCase()}
                </>
              ) : (
                <b class="danger">no ammunition</b>
              )}
            </>
          )}
        </small>
      </div>
      <div class="actbtns">
        {star && <Star k={`atk:${a.id}`} name={a.name} />}
        {(m || a.adv || a.dis) && (
          <span
            class="flag"
            data-tip={[
              ...(a.adv ?? []).map((x) => `Advantage: ${x}`),
              ...(a.dis ?? []).map((x) => `Disadvantage: ${x}`),
            ].join('. ')}
          >
            {m || '*'}
          </span>
        )}
        <button class="rollbtn hit" aria-label={`Attack with ${a.name}, ${signed(a.toHit.value)}`} onClick={onHit}>
          <small>Hit</small>
          {signed(a.toHit.value)}
        </button>
        <button
          class="rollbtn dmg"
          aria-label={`Damage for ${a.name}, ${a.damage}`}
          onClick={() => dice(a.damage, `${a.name} damage`)}
        >
          <small>Damage</small>
          {a.damage}
        </button>
      </div>
    </div>
  );
}

/** Something anyone can do with one of their attacks. */
export function BasicRow({ b, onOpen }: { b: Standard; onOpen: () => void }) {
  const { roll } = useApp();
  const { sheet } = useChar();
  const stat = b.check ? sheet.skills[b.check] : undefined;
  return (
    <div class="act">
      <div class="actname">
        <button class="rowname" onClick={onOpen} data-tip={b.text} data-tip-more aria-label={`${b.name}. Read it`}>
          <b>{b.name}</b>
        </button>
        <small>
          Instead of an attack.{' '}
          {b.dc ? `Strength or Dexterity save DC ${b.dc}` : 'Your Athletics against its Athletics or Acrobatics'}
        </small>
      </div>
      <div class="actbtns">
        <Star k={`std:${b.name}`} name={b.name} />
        {stat ? (
          <button
            class="rollbtn hit"
            aria-label={`${b.name}: roll Athletics, ${signed(stat.value)}`}
            onClick={() => roll(stat, `${b.name}: Athletics`)}
          >
            <small>Roll</small>
            {signed(stat.value)}
          </button>
        ) : (
          <button class="use" aria-label={`${b.name}. Read it`} onClick={onOpen}>
            Use
          </button>
        )}
      </div>
    </div>
  );
}

const Dots = ({ u }: { u: NonNullable<PlayAction['uses']> }) =>
  u.max >= 99 ? (
    <span>unlimited</span>
  ) : u.max <= 6 ? (
    <span class="dots" role="img" aria-label={`${u.left} of ${u.max} left`}>
      {Array.from({ length: u.max }, (_, i) => (
        <i key={i} class={i < u.left ? 'on' : ''} />
      ))}
    </span>
  ) : (
    <span>
      <b>{u.left}</b> of {u.max}
    </span>
  );

export function ActRow({
  a,
  ok,
  onInfo,
  onUse,
}: {
  a: PlayAction;
  ok: boolean;
  onInfo: () => void;
  onUse: () => void;
}) {
  const { roll } = useApp();
  return (
    <div class={`act${ok ? '' : ' out'}${a.on ? ' running' : ''}`}>
      <div class="actname">
        <button
          class="rowname"
          onClick={onInfo}
          data-tip={plainText(a.text ?? a.full)}
          data-tip-title={a.name}
          data-tip-more
          aria-label={`${a.name}. Read it`}
        >
          <b>{a.name}</b>
          {a.on && <span class="st auto">On</span>}
        </button>
        <small>
          {[
            a.attack !== undefined && `${signed(a.attack)} to hit`,
            a.roll && `${a.roll}${a.damageType ? ` ${a.damageType}` : a.effect === 'heal' ? ' healing' : ''}`,
            a.save && `${ABILITY_NAMES[a.save]} save${a.dc ? ` DC ${a.dc}` : ''}`,
            a.source !== a.name && a.source,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {a.uses && (
          <small class="usesline">
            {a.uses.cost > 1 && `costs ${a.uses.cost}, `}
            <Dots u={a.uses} /> {a.uses.name !== a.name && a.uses.name}
          </small>
        )}
      </div>
      <div class="actbtns">
        <Star k={`act:${a.key}`} name={a.name} />
        {a.attack !== undefined && !a.on && (
          <button
            class="rollbtn hit"
            aria-label={`Attack with ${a.name}, ${signed(a.attack)}`}
            onClick={() => roll({ value: a.attack!, parts: [{ label: a.name, value: a.attack! }] }, a.name)}
          >
            <small>Hit</small>
            {signed(a.attack)}
          </button>
        )}
        <button class={a.on ? '' : 'use'} disabled={!ok} onClick={onUse} aria-label={`${useWord(a)}: ${a.name}`}>
          {a.on ? 'End' : a.spell ? 'Cast' : a.buff ? 'Start' : 'Use'}
        </button>
      </div>
    </div>
  );
}

export function SpellRows({
  list,
  onCast,
  folds,
}: {
  list: Castable[];
  onCast: (x: Castable) => void;
  /** each level folds away, with its slots beside it */ folds?: boolean;
}) {
  const { c, sheet } = useChar();
  return (
    <>
      {[...new Set(list.map((x) => x.spell.level))].map((l) => {
        const free = l ? (sheet.slots[l - 1] ?? 0) - (c.play.slotsUsed[l] ?? 0) : 0;
        const here = list.filter((x) => x.spell.level === l);
        const grid = (
          <div class="spellgrid">
            {here.map((x) => {
              const s = x.spell;
              const k = sheet.casters.find((y) => y.id === x.classId);
              const d = K.spellDice(s, Math.max(1, s.level), sheet.level, k ? sheet.mods[k.ability] : 0);
              return (
                <div class="spellcell" key={s.id}>
                  <button
                    class="spellbtn"
                    onClick={() => onCast(x)}
                    data-tip={plainText(s.text)}
                    data-tip-title={s.name}
                    data-tip-more
                    aria-label={`Cast ${s.name}`}
                  >
                    <b>{s.name}</b>
                    <small>
                      {[
                        s.range,
                        d && `${d}${s.damageType ? ` ${s.damageType.toLowerCase()}` : s.heals ? ' healing' : ''}`,
                        s.save && `${s.save.slice(0, 3)} save`,
                        s.concentration && 'conc.',
                        x.ritualOnly ? 'ritual only' : s.ritual && 'ritual',
                        x.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </button>
                  <Star k={`spell:${s.id}`} name={s.name} />
                </div>
              );
            })}
          </div>
        );
        return folds ? (
          <Fold
            key={l}
            id={`spells ${l}`}
            class="spellfold"
            title={
              <h4>
                {levelName(l)} <small>{here.length}</small>
              </h4>
            }
            note={
              l > 0 && (
                <span class="slots_" onClick={(e) => e.preventDefault()}>
                  <SlotPips level={l} />
                </span>
              )
            }
          >
            {grid}
          </Fold>
        ) : (
          <div class="spelllv" key={l}>
            <h5>
              {levelName(l)}
              {l > 0 && (sheet.slots[l - 1] ?? 0) > 0 && (
                <small>
                  {' '}
                  {Math.max(0, free)} {free === 1 ? 'slot' : 'slots'} left
                </small>
              )}
            </h5>
            {grid}
          </div>
        );
      })}
    </>
  );
}

export function CastDialog({
  spell: s,
  ability,
  classId,
  ritualOnly,
  from,
  onClose,
}: Castable & { onClose: () => void }) {
  const { c, sheet, content, update } = useChar();
  const { roll, dice, say } = useApp();
  const k = sheet.casters.find((x) => x.id === classId) ?? sheet.casters.find((x) => x.ability === ability);
  const m = mod(sheet.scores[ability].value);
  const atk: Stat = k?.attack ?? {
    value: m + sheet.prof,
    parts: [
      { label: ABILITY_NAMES[ability], value: m },
      { label: 'Proficiency', value: sheet.prof },
    ],
  };
  const dc = k?.dc.value ?? 8 + m + sheet.prof;
  const [opts] = useState(() => K.castingOptions(c, sheet, s));
  const first = ritualOnly
    ? 'free'
    : opts.findIndex((o) => o.left > 0) >= 0
      ? String(opts.findIndex((o) => o.left > 0))
      : 'free';
  const [pick, setPick] = useState(s.level && !from ? first : 'free');
  const [self, setSelf] = useState(true);
  const [cast, setCast] = useState(false);
  const brings = summonsOf(s);
  const [which, setWhich] = useState<Choice>({});
  const o = pick === 'free' ? undefined : opts[Number(pick)];
  const slot = o?.slot ?? s.level;
  const amount = K.spellDice(s, slot, sheet.level, m);
  const buff = s.buff ? content.buffs[s.buff] : undefined;
  const replaces = s.concentration && c.play.concentration && !cast && c.play.concentration.name;
  const stop = !from && sheet.noCasting;
  const doCast = () => {
    if (from) {
      const r = K.doAction(c, sheet, content, { ...from, time: 'free' });
      if (r.note) {
        say(r.note, true);
        return;
      }
      update(() => r.c);
    }
    const by = { attack: atk.value, dc, mod: m, prof: sheet.prof, hp: sheet.hp.value };
    const summon = brings && called(s, { id: uid(), slot, ...which }, by);
    update((x) => K.cast(x, sheet, s, { slot, pact: o?.pact, free: !o && s.level > 0, self: self && !!buff, summon }));
    setCast(true);
    say(`Cast ${s.name}.`);
  };
  return (
    <Dialog title={s.name} onClose={onClose}>
      {stop && <Note bad>{stop}</Note>}
      {from && !cast && (
        <p>
          Cast through {from.source}
          {from.uses ? `, spending ${from.uses.cost} of ${from.uses.left} ${from.uses.name}` : ''}. No slot needed.
        </p>
      )}
      {s.level > 0 && !cast && !from && (
        <Field label="Cast with">
          <select value={pick} onChange={(e) => setPick(e.currentTarget.value)}>
            {!ritualOnly &&
              opts.map((x, i) => (
                <option key={i} value={i} disabled={!x.left}>
                  Level {x.slot} {x.pact ? 'pact ' : ''}slot ({x.left} left)
                </option>
              ))}
            <option value="free">
              {s.ritual ? 'No slot (as a ritual, 10 minutes longer)' : 'No slot (an item or a free use)'}
            </option>
          </select>
        </Field>
      )}
      {!cast && buff && (
        <label class="check">
          <input type="checkbox" checked={self} onChange={() => setSelf(!self)} />
          I’m a target (turns on {buff.name})
        </label>
      )}
      {brings && !cast && <WhichOne sp={s} slot={slot} v={which} set={setWhich} />}
      {replaces && <Note bad>You’re concentrating on {replaces}. Casting this ends it.</Note>}
      {cast ? (
        <Note>
          Cast{o ? ` with a level ${slot} slot` : ''}.{s.concentration && ' You are now concentrating on it.'}
          {brings && ' The DM has been asked to add what you called. You find it on your Play page.'}
        </Note>
      ) : (
        <button class="primary" disabled={!!stop} onClick={doCast}>
          Cast {s.name}
        </button>
      )}
      {(s.attack || s.save || amount) && (
        <div class="row">
          {s.attack && (
            <button onClick={() => roll(atk, `${s.name} attack`)}>
              <Icon n="d20" />
              Attack {signed(atk.value)}
            </button>
          )}
          {s.save && (
            <b>
              {ABILITY_NAMES[s.save as Ability] ?? s.save} save, DC {dc}
            </b>
          )}
          {amount && (
            <button onClick={() => dice(amount, `${s.name} ${s.heals ? 'healing' : 'damage'}`)}>
              {s.heals ? 'Healing' : 'Damage'} {amount}
              {s.damageType && ` ${s.damageType.toLowerCase()}`}
            </button>
          )}
          {amount && s.attack && (
            <button onClick={() => dice(amount, `${s.name} critical damage`, true)}>Critical</button>
          )}
        </div>
      )}
      <div class="row">
        <OnMap aim={aimOfSpell(s)} />
        <Star k={from ? `act:${from.key}` : `spell:${s.id}`} name={s.name} word />
      </div>
      <SpellText s={s} />
    </Dialog>
  );
}
