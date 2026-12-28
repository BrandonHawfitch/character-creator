/** Everything a character can do right now, next to what they have left. */
import { useState } from 'preact/hooks';
import { type PlayAction, playActions, type Standard, standardActions, TIME_NAMES } from '../../../shared/actions.ts';
import * as K from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import { ABILITY_NAMES, type ActionTime, type Attack, type Spell } from '../../../shared/types.ts';
import { ActRow, AttackRow, type Castable, CastDialog, SpellRows, useSpells, useWord } from './actions.tsx';
import { Conditions, Effects, Rest, Spend, Status } from './status.tsx';
import { AtTable } from '../table.tsx';
import { Breakdown, Dialog, Icon, Note, Prose, RollRow, Segmented, useApp, useChar } from '../../ui.tsx';

export const EX14 = [
  '',
  'Disadvantage on ability checks',
  'Speed halved',
  'Disadvantage on attacks and saves',
  'Maximum HP halved',
  'Speed 0',
  'Death',
];

const spellTime = (s: Spell): ActionTime =>
  /bonus/i.test(s.time)
    ? 'bonus'
    : /reaction/i.test(s.time)
      ? 'reaction'
      : /^(?:1 )?(?:action|magic action)/i.test(s.time)
        ? 'action'
        : 'special';

const TIMES: ActionTime[] = ['action', 'bonus', 'reaction', 'free', 'special'];

const HEAD: Record<ActionTime, string> = {
  action: 'Actions',
  bonus: 'Bonus actions',
  reaction: 'Reactions',
  free: 'No action needed',
  special: 'Other',
};

export type Show = 'all' | 'action' | 'bonus' | 'reaction' | 'other';

export function Play() {
  const { c, sheet, content, update } = useChar();
  const { say, roll, mode, setMode, dice } = useApp();
  const [casting, setCasting] = useState<Castable | null>(null);
  const [save, setSave] = useState<number | null>(null);
  const [resting, setResting] = useState(false);
  const [atk, setAtk] = useState<string | null>(null);
  const [info, setInfo] = useState<PlayAction | null>(null);
  const [std, setStd] = useState<Standard | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [ready, setReady] = useState(false);
  const p = c.play;
  const attack = sheet.attacks.find((a) => a.id === atk);
  const acts = playActions(c, sheet);
  const spells = useSpells();
  const basics = standardActions(c.edition, sheet).filter((s) => s.name !== 'Attack');
  const left = (a: PlayAction) => !a.uses || a.uses.max >= 99 || a.uses.left >= a.uses.cost || !!a.on;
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
  const shownTimes = TIMES.filter(
    (t) => show === 'all' || show === t || (show === 'other' && (t === 'free' || t === 'special')),
  );
  const inTime = (t: ActionTime) => ({
    acts: acts.filter((a) => a.time === t && (!ready || left(a))),
    spells: spells.filter(
      (x) =>
        spellTime(x.spell) === t &&
        (!ready ||
          x.spell.level === 0 ||
          x.granted ||
          x.ritualOnly ||
          K.castingOptions(c, sheet, x.spell).some((o) => o.left > 0)),
    ),
    basics: basics.filter((b) => b.time === t),
  });
  const count = (t: ActionTime[]) =>
    t.reduce((n, x) => {
      const g = inTime(x);
      return n + g.acts.length + g.spells.length + (x === 'action' ? sheet.attacks.length : 0);
    }, 0);
  const tab = (id: Show, name: string, t: ActionTime[]) => ({
    id,
    name: (
      <>
        {name} <small>{count(t)}</small>
      </>
    ),
  });
  const turnUsed = (t: ActionTime) => !!p.turn && (t === 'action' || t === 'bonus' || t === 'reaction') && p.turn[t];
  return (
    <div class="stack">
      <AtTable id={c.id} />
      <Status onSave={setSave} onRest={() => setResting(true)} />
      {!c.build.levels.length && c.details.notes && (
        <section class="panel stack tight" aria-label="What it can do">
          <h2>{c.name}</h2>
          <Prose text={c.details.notes} />
        </section>
      )}
      {sheet.noCasting && spells.length > 0 && <Note bad>{sheet.noCasting}</Note>}
      <div class="playcols">
        <section class="stack can" aria-label="What you can do">
          <div class="row between">
            <h2>What you can do</h2>
            <label class="check">
              <input type="checkbox" checked={ready} onChange={() => setReady(!ready)} />
              Hide what’s used up
            </label>
          </div>
          <Segmented
            label="Show"
            value={show}
            onSet={setShow}
            options={[
              tab('all', 'All', TIMES),
              tab('action', 'Actions', ['action']),
              tab('bonus', 'Bonus', ['bonus']),
              tab('reaction', 'Reactions', ['reaction']),
              tab('other', 'Other', ['free', 'special']),
            ]}
          />
          {sheet.values.length > 0 && (
            <p class="facts">
              {sheet.values.map((v) => (
                <span key={v.name} data-tip={`From ${v.source}`} data-tip-more>
                  {v.name} <b>{v.value}</b>
                </span>
              ))}
            </p>
          )}
          {shownTimes.map((t) => {
            const g = inTime(t);
            if (!g.acts.length && !g.spells.length && !(t === 'action') && !g.basics.length)
              return show === 'all' || t === 'special' || t === 'free' ? null : (
                <Note key={t}>Nothing here takes a {TIME_NAMES[t].toLowerCase()}.</Note>
              );
            return (
              <section key={t} class={`panel when ${t}${turnUsed(t) ? ' spent' : ''}`}>
                <header class="row between">
                  <h3
                    data-tip={
                      t === 'action'
                        ? 'action'
                        : t === 'bonus'
                          ? 'bonus action'
                          : t === 'reaction'
                            ? 'reaction'
                            : undefined
                    }
                  >
                    {HEAD[t]}
                  </h3>
                  {turnUsed(t) && <span class="st manual">Used this round</span>}
                </header>
                {t === 'action' && (
                  <div class="grp">
                    <h4>
                      Attacks
                      {sheet.attacksPerAction > 1 && (
                        <small> {sheet.attacksPerAction} each time you take the Attack action</small>
                      )}
                    </h4>
                    {sheet.attacks.map((a) => (
                      <AttackRow key={a.id} a={a} onInfo={() => setAtk(a.id)} onHit={() => strike(a)} />
                    ))}
                    {!c.inventory.some((i) => i.equipped && sheet.attacks.some((a) => a.id === i.id)) && (
                      <p class="soft">
                        Weapons you hold appear here. <a href={`#/c/${c.id}/items`}>Choose them under Items</a>.
                      </p>
                    )}
                  </div>
                )}
                {g.acts.length > 0 && (
                  <div class="grp">
                    <h4>{t === 'special' ? 'Features that act on their own terms' : 'Features and items'}</h4>
                    {g.acts.map((a) => (
                      <ActRow key={a.key} a={a} ok={left(a)} onInfo={() => setInfo(a)} onUse={() => act(a)} />
                    ))}
                  </div>
                )}
                {g.spells.length > 0 && (
                  <div class="grp">
                    <h4>
                      Spells
                      {sheet.casters.map((k) => (
                        <small key={k.id}>
                          {' '}
                          {sheet.casters.length > 1 ? `${k.name}: ` : ''}
                          <span data-tip="save dc">
                            save DC <b>{k.dc.value}</b>
                          </span>
                          ,{' '}
                          <span data-tip="spell attack">
                            attack <b>{signed(k.attack.value)}</b>
                          </span>
                        </small>
                      ))}
                    </h4>
                    <SpellRows list={g.spells} onCast={setCasting} />
                  </div>
                )}
                {g.basics.length > 0 && (
                  <div class="grp">
                    <h4>Anyone can</h4>
                    <div class="chips">
                      {g.basics.map((b) => (
                        <button class="chip" key={b.name} data-tip={b.text} onClick={() => setStd(b)}>
                          {b.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </section>
        <aside class="stack have" aria-label="What you have left">
          <Spend onNoSpells={!spells.length && sheet.casters.length > 0} />
          <Effects />
          <Conditions />
          <section class="panel stack tight">
            <h3>Next d20 roll</h3>
            <Segmented
              label="Next d20 roll"
              value={mode}
              onSet={setMode}
              options={[
                { id: 'normal', name: 'Normal' },
                { id: 'adv', name: <span data-tip="advantage">Advantage</span> },
                { id: 'dis', name: <span data-tip="disadvantage">Disadvantage</span> },
              ]}
            />
            <small>Advantage you always have is added by itself.</small>
          </section>
          <section class="panel">
            <details>
              <summary>Log</summary>
              <ul class="log">
                {p.log.slice(0, 40).map((l, i) => (
                  <li key={i}>
                    {l.text}{' '}
                    <small>{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>
                  </li>
                ))}
                {!p.log.length && <li class="soft">Nothing yet.</li>}
              </ul>
            </details>
          </section>
        </aside>
      </div>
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
        </Dialog>
      )}
      {std && (
        <Dialog title={std.name} onClose={() => setStd(null)}>
          <p>{std.text}</p>
          <div>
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
              <button
                onClick={() => {
                  dice(attack.damage, `${attack.name} critical damage`, true);
                  setAtk(null);
                }}
              >
                <Icon n="d20" />
                Roll critical damage
              </button>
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
    </div>
  );
}
