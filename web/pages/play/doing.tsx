/** Doing things: attacking, using, casting, resting, with the questions each of them asks. Shared by every page that offers it. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { type PlayAction, type Standard, TIME_NAMES } from '../../../shared/actions.ts';
import * as K from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import { ABILITY_NAMES, type Attack, SKILLS } from '../../../shared/types.ts';
import { type Castable, CastDialog, useWord } from './actions.tsx';
import { Rest } from './rest.tsx';
import { Star } from './star.tsx';
import { aimOfAttack, aimOfText } from '../../../shared/map/index.ts';
import { OnMap } from '../mapaim.tsx';
import { Breakdown, Dialog, Icon, Prose, RollRow, useApp, useChar } from '../../ui.tsx';

/** Whether something can be used now, or ended. */
export const left = (a: PlayAction) => !a.uses || a.uses.max >= 99 || a.uses.left >= a.uses.cost || !!a.on;

export interface Doing {
  strike: (a: Attack) => void;
  act: (a: PlayAction) => void;
  cast: (x: Castable) => void;
  basic: (b: Standard) => void;
  rest: () => void;
  /** a save to keep concentrating */ save: (dc: number) => void;
  /** how an attack is worked out */ explain: (a: Attack) => void;
  read: (a: PlayAction) => void;
  dialogs: ComponentChildren;
}
export function useDoing(): Doing {
  const { c, sheet, content, update } = useChar();
  const { say, roll, dice } = useApp();
  const p = c.play;
  const [casting, setCasting] = useState<Castable | null>(null);
  const [save, setSave] = useState<number | null>(null);
  const [resting, setResting] = useState(false);
  const [atk, setAtk] = useState<string | null>(null);
  const [info, setInfo] = useState<PlayAction | null>(null);
  const [std, setStd] = useState<Standard | null>(null);
  const attack = sheet.attacks.find((a) => a.id === atk);
  const strike = (a: Attack) => {
    roll({ ...a.toHit, adv: a.adv, dis: a.dis }, a.name, a.crit);
    const r = K.attack(c, a);
    update(() => r.c);
    if (r.note) say(r.note, /no ammunition/.test(r.note));
  };
  const act = (a: PlayAction) => {
    if (a.spell) {
      const spell = content.spells[a.spell];
      if (!spell) {
        say('That spell isn’t in the library.', true);
        return;
      }
      setCasting({ spell, ability: sheet.casters[0]?.ability ?? 'int', from: a });
      return;
    }
    if (!left(a)) {
      say(K.doAction(c, sheet, content, a).note ?? '', true);
      return;
    }
    const total = a.roll && !a.on ? dice(a.roll, a.name).total : undefined;
    const r = K.doAction(c, sheet, content, a, total);
    if (r.note) {
      say(r.note, true);
      return;
    }
    update(() => r.c);
    if (!a.roll) say(a.on ? `${a.name} ended.` : a.buff ? `${a.name} is on.` : `Used ${a.name}.`);
    setInfo(null);
  };
  return {
    strike,
    act,
    cast: setCasting,
    basic: setStd,
    rest: () => setResting(true),
    save: setSave,
    explain: (a) => setAtk(a.id),
    read: setInfo,
    dialogs: (
      <>
        {casting && <CastDialog {...casting} onClose={() => setCasting(null)} />}
        {info && (
          <Dialog title={info.name} onClose={() => setInfo(null)}>
            <p class="soft">
              {TIME_NAMES[info.time]}, from {info.source}
              {info.uses &&
                info.uses.max < 99 &&
                `. ${info.uses.left} of ${info.uses.max} ${info.uses.name} left${info.uses.cost > 1 ? `, costs ${info.uses.cost}` : ''}`}
            </p>
            <div class="row">
              <button class="primary" disabled={!left(info)} onClick={() => act(info)}>
                {useWord(info)}
              </button>
              {info.save && (
                <b>
                  {ABILITY_NAMES[info.save]} save{info.dc ? `, DC ${info.dc}` : ''}
                </b>
              )}
            </div>
            <Prose text={info.full} />
            {info.uses && info.uses.max < 99 && info.uses.left < info.uses.max && (
              <div>
                <button
                  onClick={() => {
                    update((x) => K.resetUses(x, sheet, [info.uses!.id]));
                    say(`${info.uses!.name} is back to full.`);
                    setInfo(null);
                  }}
                >
                  <Icon n="undo" />
                  Reset its uses
                </button>
              </div>
            )}
            <div class="row">
              <Star k={`act:${info.key}`} name={info.name} word />
              <OnMap aim={aimOfText(info.name, info.full)} />
            </div>
          </Dialog>
        )}
        {std && (
          <Dialog title={std.name} onClose={() => setStd(null)}>
            <p>{std.text}</p>
            {std.check && <RollRow title={SKILLS[std.check].name} stat={sheet.skills[std.check]} mark />}
            {std.attack && sheet.attacksPerAction > 1 && (
              <p class="soft">
                It takes the place of one of your {sheet.attacksPerAction} attacks. Your other attacks are still yours.
              </p>
            )}
            <div class="row">
              <Star k={`std:${std.name}`} name={std.name} word />
              <button
                class="primary"
                onClick={() => {
                  update((x) => K.spendTurn(K.log(x, `Took ${std.name}.`), std.time));
                  setStd(null);
                }}
              >
                Do this
              </button>
            </div>
          </Dialog>
        )}
        {save !== null && p.concentration && (
          <Dialog title="Keep concentrating?" onClose={() => setSave(null)}>
            <p>
              You took damage while concentrating on <b>{p.concentration.name}</b>. Make a Constitution save against{' '}
              <b>DC {save}</b>.
            </p>
            <RollRow title="Constitution save" stat={sheet.saves.con} />
            <div class="row end">
              <button
                onClick={() => {
                  update((x) => K.dropConcentration(x, 'Lost'));
                  setSave(null);
                }}
              >
                Failed: it ends
              </button>
              <button onClick={() => setSave(null)}>Made it</button>
              <button
                class="primary"
                onClick={() => {
                  const r = roll(sheet.saves.con, 'Concentration save');
                  if (r.total < save) update((x) => K.dropConcentration(x, 'Lost'));
                  say(
                    r.total < save
                      ? `${r.total} against DC ${save}: concentration lost.`
                      : `${r.total} against DC ${save}: you hold on.`,
                    r.total < save,
                  );
                  setSave(null);
                }}
              >
                Roll it for me
              </button>
            </div>
          </Dialog>
        )}
        {resting && <Rest onClose={() => setResting(false)} />}
        {attack && (
          <Breakdown
            title={`${attack.name}: to hit`}
            stat={{ ...attack.toHit, adv: attack.adv, dis: attack.dis }}
            id={`attack.${attack.id}`}
            sign
            onClose={() => setAtk(null)}
            notes={
              <>
                <h3>
                  Damage: {attack.damage} {attack.damageType}
                </h3>
                <table class="parts">
                  <tbody>
                    {attack.damageParts.map((x, i) => (
                      <tr key={i}>
                        <th scope="row">{x.label}</th>
                        <td>{typeof x.value === 'number' ? signed(x.value) : x.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {attack.text && <p>{attack.text}</p>}
                <Star k={`atk:${attack.id}`} name={attack.name} word />
                <OnMap aim={aimOfAttack(attack)} />
                <button
                  onClick={() => {
                    dice(attack.damage, `${attack.name} critical damage`, true);
                    setAtk(null);
                  }}
                >
                  <Icon n="d20" />
                  Roll critical damage
                </button>
                {attack.second && (
                  <button
                    onClick={() => {
                      dice(attack.second!, `${attack.name}, off hand`);
                      setAtk(null);
                    }}
                  >
                    Roll off-hand damage ({attack.second})
                  </button>
                )}
                {attack.versatile && (
                  <button
                    onClick={() => {
                      dice(attack.versatile!, `${attack.name}, two-handed`);
                      setAtk(null);
                    }}
                  >
                    Roll two-handed damage
                  </button>
                )}
              </>
            }
          />
        )}
      </>
    ),
  };
}
