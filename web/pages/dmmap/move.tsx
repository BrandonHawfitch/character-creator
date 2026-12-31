/** Who is where, and what they have with them. */
import type { ComponentChildren } from 'preact';
import { type Combatant, type Encounter, inReserve, isDown, type Person } from '../../../shared/fight/index.ts';
import {
  allowance,
  type BattleMap,
  feetLeft,
  hasTag,
  type MapOp,
  type sights,
  sizeOf,
  speedOf,
  teamName,
  teamOf,
} from '../../../shared/map/index.ts';

import type { Do } from '../fight/parts.tsx';
import { Reserve } from '../fight/runs.tsx';
import { type Aim, LIGHTS } from './tools.ts';

import { whyOf } from '../../seen.ts';
import { Field, Icon, NumberInput } from '../../ui.tsx';

export function MovePanel({
  e,
  m,
  op,
  name,
  person,
  detail,
  onAdd,
  picked,
  setPicked,
  off,
  sel,
  placing,
  setPlacing,
  aim,
  setAim,
  fold,
  setFold,
  limits,
  setAs,
  show,
  see,
  ears,
  pointOut,
  act,
}: {
  act: Do;
  e: Encounter;
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  name: (c: Combatant) => string;
  person: (c: Combatant) => Person | undefined;
  detail: ComponentChildren;
  onAdd: () => void;
  picked: string[];
  setPicked: (ids: string[]) => void;
  /** not on the map yet */ off: Combatant[];
  /** those selected who are on the map */ sel: Combatant[];
  placing: string[];
  setPlacing: (ids: string[]) => void;
  aim: Aim;
  setAim: (a: Aim) => void;
  fold: boolean;
  setFold: (on: boolean) => void;
  limits: (c: Combatant) => string;
  setAs: (k: string) => void;
  show: (id: string) => void;
  see: ReturnType<typeof sights>;
  ears: number;
  pointOut: (to: Combatant, c: Combatant) => Promise<void>;
}) {
  const tipFor = (c: Combatant) => {
    const l = see.noticing(c.id, ears);
    const n = (how: string) => l.filter((x) => x.how === how).length;
    return `Hidden from others. ${n('sees')} can see them, and ${n('hears')} would hear them. Select them for the details.`;
  };
  const one = sel[0];
  const tok = one && m.tokens[one.id];
  const unseen = (c: Combatant) =>
    !!m.tokens[c.id] && (!!m.tokens[c.id].stealth || c.hidden || hasTag(c, person(c), 'Invisible'));
  return (
    <>
      {!e.combatants.length && <p>Nobody is here yet. Showing the map to players brings their characters in.</p>}
      <div class="row">
        <button onClick={onAdd}>
          <Icon n="plus" />
          Add
        </button>
        {off.length > 1 && (
          <button
            data-tip="Then click the map. They are put down close together around that spot."
            aria-pressed={placing.length === off.length}
            onClick={() => setPlacing(placing.length ? [] : off.map((c) => c.id))}
          >
            Place all {off.length}
          </button>
        )}
        {off.some((c) => c.character) && off.some((c) => !c.character) && (
          <button onClick={() => setPlacing(off.filter((c) => c.character).map((c) => c.id))}>
            Place the characters
          </button>
        )}
      </div>
      <ol class="slim">
        {e.combatants
          .filter((c) => !inReserve(e, c))
          .map((c) => {
            const v = person(c) ?? c;
            const t = m.tokens[c.id];
            return (
              <li
                key={c.id}
                class={`${c.id === e.active ? 'now' : ''}${picked.includes(c.id) ? ' on' : ''}${isDown(c, person(c)) ? ' down' : ''}`}
              >
                <button
                  aria-pressed={picked.includes(c.id)}
                  onClick={(x) => {
                    if (x.ctrlKey || x.shiftKey || x.metaKey)
                      setPicked(picked.includes(c.id) ? picked.filter((i) => i !== c.id) : [...picked, c.id]);
                    else setPicked([c.id]);
                    show(c.id);
                  }}
                >
                  {e.running && (
                    <span
                      class="ini_"
                      data-tip={
                        c.ko
                          ? 'Knocked out. “More” at the bottom brings them back.'
                          : c.out
                            ? 'Not in this fight. “More” at the bottom lets them join.'
                            : undefined
                      }
                    >
                      {c.out ? 'out' : (c.initiative ?? '–')}
                    </span>
                  )}
                  <b class="grow">{name(c)}</b>
                  {unseen(c) && (
                    <span class="unseen_" data-tip={tipFor(c)}>
                      <Icon n="hide" />
                      {see.noticing(c.id, ears).filter((x) => x.how !== 'no').length || ''}
                    </span>
                  )}
                  {c.hidden && !t && <Icon n="hide" />}
                  <span>
                    {v.hp}/{v.max}
                  </span>
                </button>
                {!t && (
                  <button
                    class={placing.includes(c.id) ? 'primary' : ''}
                    onClick={() =>
                      setPlacing(placing.includes(c.id) ? placing.filter((i) => i !== c.id) : [...placing, c.id])
                    }
                  >
                    Place
                  </button>
                )}
              </li>
            );
          })}
      </ol>
      <Reserve
        {...{ e, act, picked }}
        onPick={(id) => setPicked([id])}
        brought={(id) => {
          setPicked([id]);
          if (!m.tokens[id]) setPlacing([id]);
        }}
      />
      {one && tok && sel.length === 1 && unseen(one) && (
        <Noticing {...{ e, m, c: one, see, ears, name, person, op, pointOut }} />
      )}
      {one && tok && (
        <details class="fold" open={fold} onToggle={(x) => setFold(x.currentTarget.open)}>
          <summary>On the map: light, size{e.running ? ', movement' : ''}</summary>
          <div class="stack tight">
            <div class="row between">
              <b>{sel.length > 1 ? `${sel.length} selected` : name(one)}</b>
              <button
                class="quiet"
                data-tip="They stay in the list and can be placed again."
                onClick={() => void op({ m: 'lift', ids: sel.map((c) => c.id) })}
              >
                Take off the map
              </button>
            </div>
            {sel.length === 1 && (
              <p>
                {e.running && (
                  <>
                    {feetLeft(tok, speedOf(one, person(one)))} of {allowance(tok, speedOf(one, person(one)))} ft left
                    {tok.dash ? ', dashed' : ''}.{' '}
                  </>
                )}
                {teamOf(m, one) ? `In ${teamName(teamOf(m, one))}.` : 'On their own.'} {limits(one)}
              </p>
            )}
            <div class="row">
              <button
                data-tip="Look at the map through their eyes. Nothing changes for the players."
                onClick={() => setAs(`c:${one.id}`)}
              >
                <Icon n="eye" />
                See as {name(one)}
              </button>
              {sel.length === 1 && !tok.stealth && (
                <button
                  data-tip="Rolls their Stealth. In dim light, only those whose passive Perception matches it see them. In plain bright view everyone does, unless they are invisible."
                  onClick={() => void op({ m: 'hide', id: one.id })}
                >
                  <Icon n="hide" />
                  Roll to hide
                </button>
              )}
            </div>
            {e.running && (
              <div class="row">
                <button
                  data-tip="As if their turn had just begun. Dashes are cleared too."
                  onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id) })}
                >
                  Full movement back
                </button>
                <button
                  onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: 10 })}
                  data-tip="More movement for this turn only"
                >
                  +10 ft
                </button>
                <button
                  onClick={() => void op({ m: 'feet', ids: sel.map((c) => c.id), extra: -10 })}
                  data-tip="Less movement for this turn only"
                >
                  −10 ft
                </button>
              </div>
            )}
            <Field
              label="Height in feet"
              tip="How far above the ground they are. It counts for distances, and someone high enough passes over others and rough ground. Players see it on the map."
            >
              <NumberInput
                value={tok.height ?? 0}
                min={0}
                max={m.ceiling ?? 1000}
                onSet={(height) => void op({ m: 'token', ids: sel.map((c) => c.id), put: { height } })}
              />
            </Field>
            <div class="row two_">
              <Field
                label="Carried light"
                tip="Moves with them, and matters when the map is dim or dark. Others see by it too."
              >
                <select
                  value={tok.lamp?.join() ?? ''}
                  onChange={(x) =>
                    void op({
                      m: 'token',
                      ids: sel.map((c) => c.id),
                      put: { lamp: LIGHTS.find((l) => l[0] === x.currentTarget.value)?.[2] ?? null },
                    })
                  }
                >
                  {LIGHTS.map(([k, n]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Size" tip="How many squares they take up. Automatic follows the creature’s size.">
                <select
                  value={tok.size ?? ''}
                  onChange={(x) =>
                    void op({
                      m: 'token',
                      ids: sel.map((c) => c.id),
                      put: { size: Number(x.currentTarget.value) || null },
                    })
                  }
                >
                  <option value="">
                    Automatic ({sizeOf(one)}×{sizeOf(one)})
                  </option>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}×{n}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
        </details>
      )}
      {detail}
      {!one && <p class="soft">Drag to move anyone. Click a door to open or close it. Shift-drag measures.</p>}
      <label class="row" data-tip="A ring appears on that square for a few seconds. Good for a sound or a noise.">
        <span>Point at a square</span>
        <select
          aria-label="Point at a square"
          style={{ width: 'auto' }}
          value={aim}
          onChange={(x) => {
            setPlacing([]);
            setAim(x.currentTarget.value as 'all');
          }}
        >
          <option value="">Off</option>
          <option value="all">For everyone</option>
          <option value="picked">For those selected</option>
          <option value="30">Within 30 ft of it</option>
          <option value="60">Within 60 ft of it</option>
        </select>
      </label>
    </>
  );
}

/** Who notices someone who is invisible, hiding, or hidden by the DM: passive Perception against their Stealth. */
function Noticing({
  e,
  m,
  c,
  see,
  ears,
  name,
  person,
  op,
  pointOut,
}: {
  e: Encounter;
  m: BattleMap;
  c: Combatant;
  see: ReturnType<typeof sights>;
  ears: number;
  name: (c: Combatant) => string;
  person: (c: Combatant) => Person | undefined;
  op: (o: MapOp) => Promise<boolean>;
  pointOut: (to: Combatant, c: Combatant) => Promise<void>;
}) {
  const t = m.tokens[c.id];
  const l = see.noticing(c.id, ears);
  const gone = hasTag(c, person(c), 'Invisible');
  return (
    <section class="noticing" aria-label={`Who notices ${name(c)}`}>
      <div class="row between">
        <b>
          Who notices {name(c)}{' '}
          <span class="soft">
            ({[c.hidden && 'hidden by you', gone && 'invisible', t.stealth && 'hiding'].filter(Boolean).join(', ')})
          </span>
        </b>
        {t.stealth && (
          <button class="quiet" onClick={() => void op({ m: 'reveal', id: c.id })}>
            Stop hiding
          </button>
        )}
      </div>
      {t.stealth ? (
        <label class="row" data-tip="Compared with everyone’s passive Perception.">
          <span>Stealth</span>
          <NumberInput
            value={t.stealth}
            min={1}
            max={99}
            onSet={(stealth) => void op({ m: 'token', ids: [c.id], put: { stealth } })}
          />
        </label>
      ) : (
        <div class="row between">
          <span>Not hiding, so anyone near enough hears them.</span>
          <button onClick={() => void op({ m: 'hide', id: c.id })}>Roll to hide</button>
        </div>
      )}
      <ul>
        {l.map((x) => {
          const v = e.combatants.find((z) => z.id === x.id)!;
          return (
            <li key={x.id} class={x.how}>
              <span class="grow">
                <b>{name(v)}</b> <small>{x.feet} ft</small>
              </span>
              <span data-tip={`Passive Perception ${x.passive}${x.needs ? ` against Stealth ${x.needs}` : ''}`}>
                {x.passive}
                {x.needs && ` vs ${x.needs}`}
              </span>
              <span class="how">{x.how === 'sees' ? 'Sees them' : x.how === 'hears' ? 'Would hear' : 'No'}</span>
              {x.how === 'hears' && v.character && (
                <button
                  data-tip="Shows a ring on that square to this player only. Their map doesn’t show who it is."
                  onClick={() => void pointOut(v, c)}
                >
                  Point out
                </button>
              )}
              <small class="why">{whyOf(x, x.via && name(e.combatants.find((z) => z.id === x.via)!))}</small>
            </li>
          );
        })}
        {!l.length && <li>Nobody else is on the map.</li>}
      </ul>
      {l.some((x) => x.how === 'hears') && (
        <p class="soft">
          {ears && gone && !c.hidden && e.running
            ? `Within ${ears} ft, those who hear them are shown the square when this turn ends.`
            : 'Only a hint for you: players aren’t told by themselves.'}
        </p>
      )}
    </section>
  );
}
