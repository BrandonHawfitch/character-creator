/** Everything a character can do right now, next to what they have left. */
import { useState } from 'preact/hooks';
import { playActions, standardActions, TIME_NAMES } from '../../../shared/actions.ts';
import * as K from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import { spellTime } from '../../../shared/ready.ts';
import type { ActionTime } from '../../../shared/types.ts';
import { ActRow, AttackRow, BasicRow, SpellRows, useSpells } from './actions.tsx';
import { Called } from './called.tsx';
import { left, useDoing } from './doing.tsx';
import { FavoriteList } from './favorites.tsx';
import { RestNote } from './rest.tsx';
import { Conditions, Effects, Spend, Status } from './status.tsx';
import { AtTable } from '../table.tsx';
import { Fold } from '../../fold.tsx';
import { useHelp } from '../../help.tsx';
import { Note, Prose, Segmented, useApp, useChar } from '../../ui.tsx';

export const EX14 = [
  '',
  'Disadvantage on ability checks',
  'Speed halved',
  'Disadvantage on attacks and saves',
  'Maximum HP halved',
  'Speed 0',
  'Death',
];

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
  const { c, sheet } = useChar();
  const { mode, setMode } = useApp();
  const d = useDoing();
  const [show, setShow] = useState<Show>('all');
  const [ready, setReady] = useState(false);
  const p = c.play;
  const acts = playActions(c, sheet);
  const spells = useSpells();
  const basics = standardActions(c.edition, sheet).filter((s) => s.name !== 'Attack');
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
  // with a Quick view, that is where they are first chosen
  const quickView = useHelp('quick');
  const turnUsed = (t: ActionTime) => !!p.turn && (t === 'action' || t === 'bonus' || t === 'reaction') && p.turn[t];
  return (
    <div class="stack">
      <AtTable id={c.id} />
      <RestNote />
      <Status onSave={d.save} />
      <Called />
      <FavoriteList d={d} empty={!quickView} />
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
              <Fold
                key={t}
                id={`play ${t}`}
                class={`panel when ${t}${turnUsed(t) ? ' spent' : ''}`}
                title={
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
                }
                note={turnUsed(t) && <span class="st manual">Used this round</span>}
              >
                {t === 'action' && (
                  <Fold
                    id="play attacks"
                    class="grp"
                    title={
                      <h4>
                        Attacks
                        {sheet.attacksPerAction > 1 && (
                          <small> {sheet.attacksPerAction} each time you take the Attack action</small>
                        )}
                      </h4>
                    }
                  >
                    {sheet.attacks.map((a) => (
                      <AttackRow key={a.id} a={a} star onInfo={() => d.explain(a)} onHit={() => d.strike(a)} />
                    ))}
                    {basics
                      .filter((b) => b.attack)
                      .map((b) => (
                        <BasicRow key={b.name} b={b} onOpen={() => d.basic(b)} />
                      ))}
                    {!c.inventory.some((i) => i.equipped && sheet.attacks.some((a) => a.id === i.id)) && (
                      <p class="soft">
                        Weapons you hold appear here. <a href={`#/c/${c.id}/items`}>Choose them under Items</a>.
                      </p>
                    )}
                  </Fold>
                )}
                {g.acts.length > 0 && (
                  <Fold
                    id={`play ${t} features`}
                    class="grp"
                    title={
                      <h4>
                        {t === 'special' ? 'Features that act on their own terms' : 'Features and items'}{' '}
                        <small>{g.acts.length}</small>
                      </h4>
                    }
                  >
                    {g.acts.map((a) => (
                      <ActRow key={a.key} a={a} ok={left(a)} onInfo={() => d.read(a)} onUse={() => d.act(a)} />
                    ))}
                  </Fold>
                )}
                {g.spells.length > 0 && (
                  <Fold
                    id={`play ${t} spells`}
                    class="grp"
                    title={
                      <h4>
                        Spells <small>{g.spells.length}</small>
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
                    }
                  >
                    <SpellRows list={g.spells} onCast={d.cast} />
                  </Fold>
                )}
                {g.basics.length > 0 && (
                  <div class="grp">
                    <h4>Anyone can</h4>
                    <div class="chips">
                      {g.basics
                        .filter((b) => !b.attack)
                        .map((b) => (
                          <button class="chip" key={b.name} data-tip={b.text} onClick={() => d.basic(b)}>
                            {b.name}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </Fold>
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
      {d.dialogs}
    </div>
  );
}
