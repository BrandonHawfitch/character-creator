/** What a character holds and wears: two hands, what is within reach, and a place for every part of the body. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { itemName } from '../../../shared/craft.ts';
import { lacks, resolveItem, signed } from '../../../shared/engine.ts';
import { wearable } from '../../../shared/gear.ts';
import { describeEffect } from '../../../shared/import/effects.ts';
import { itemFact } from '../../../shared/terms.ts';
import type { Content, InventoryEntry, Item, Place, Sheet, Spot } from '../../../shared/types.ts';
import { uid } from '../../../shared/util.ts';
import {
  BODY,
  HAND_SPOTS,
  isShield,
  needsHand,
  placeOf,
  putAway,
  spotName,
  spotsFor,
  wear,
} from '../../../shared/worn.ts';
import { Term } from '../../tips.tsx';
import { Dialog, Icon, Note, useApp, useChar } from '../../ui.tsx';

/** What stops an item from working, in a few words. */
export function trouble(e: InventoryEntry, content: Content, sheet: Sheet): string {
  const i = resolveItem(e, content);
  const need = lacks(e, i, sheet);
  const at = sheet.spots.get(e.id);
  return [
    need && `not trained with ${need}`,
    i?.base?.length && !i.weapon && !i.armor && i.kind !== 'shield' && 'choose which kind it is',
    e.equipped && i?.attunement && !e.attuned && 'its magic does nothing until you attune',
    at === 'belt' && isShield(i) && 'no AC until it’s in a hand',
    at === 'belt' && !isShield(i) && needsHand(i) && 'its magic works only in your hand',
  ]
    .filter(Boolean)
    .join('; ');
}
/** The difference it makes: numbers first. */
export function doesNow(e: InventoryEntry, i: Item | undefined, sheet: Sheet): string[] {
  const a = i?.weapon && sheet.attacks.find((x) => x.id === e.id);
  const plus = e.bonus ?? i?.bonus ?? 0;
  const shield = isShield(i);
  return [
    ...(a
      ? [`${signed(a.toHit.value)} to hit, ${a.damage} ${a.damageType}`]
      : i && !i.weapon
        ? [shield ? `${signed(2 + plus)} AC` : itemFact(i)]
        : []),
    ...(plus && i?.armor ? [`${signed(plus)} AC`] : []),
    ...(i?.effects ?? []).map(describeEffect),
    ...(i?.actions?.length
      ? [
          i.actions
            .map((x) => x.name.replace(/^.*?: /, ''))
            .slice(0, 3)
            .join(', '),
        ]
      : []),
  ].filter(Boolean);
}
/** Puts things on and takes them off, and says what had to make room. */
export function useWear() {
  const { c, content, sheet, update } = useChar();
  const { say } = useApp();
  const isHeld = (e: InventoryEntry) => ['main', 'off'].includes(sheet.spots.get(e.id) ?? '');
  return {
    put(e: InventoryEntry, spot?: Spot) {
      // one of a pair stays where it is
      const two = !!spot && e.qty > 1 && isHeld(e) && HAND_SPOTS.includes(spot) && sheet.spots.get(e.id) !== spot;
      const { equipped: _, at: __, attuned: ___, ...bare } = e;
      const other = { ...bare, id: uid(), qty: 1 };
      const from = two
        ? { ...c, inventory: c.inventory.flatMap((x) => (x.id === e.id ? [{ ...x, qty: x.qty - 1 }, other] : [x])) }
        : c;
      const r = wear(from, content, two ? other.id : e.id, spot);
      update(() => r.c);
      const i = resolveItem(e, content);
      const need = lacks(e, i, sheet);
      const names = (belt: boolean) =>
        r.aside
          .filter((x) => x.belt === belt)
          .map((x) => itemName(x.entry, content))
          .join(' and ');
      const moved = [
        names(true) && `${names(true)}: now within reach.`,
        names(false) && `${names(false)}: put away.`,
      ].filter(Boolean);
      if (need && !e.equipped)
        say(
          `You aren’t trained with ${need}. ${i?.weapon ? 'Attacks with it don’t add your proficiency bonus.' : 'You’ll have disadvantage on Strength and Dexterity rolls and can’t cast spells.'}`,
          true,
        );
      else if (moved.length) say(moved.join(' '));
    },
    away: (e: InventoryEntry) => update((x) => putAway(x, content, e.id)),
  };
}

const LEFT: Spot[] = ['head', 'eyes', 'neck', 'back', 'armor', 'clothes'];
const RIGHT: Spot[] = ['wrists', 'hands', 'finger', 'finger2', 'waist', 'feet'];
const short = (s: Spot) => (s === 'finger' ? 'Ring' : s === 'finger2' ? 'Second ring' : spotName(s));

/** A figure whose parts light up where something is worn. */
function Figure({ on }: { on: Set<Spot> }) {
  const k = (...s: Spot[]) => (s.some((x) => on.has(x)) ? 'on' : '');
  return (
    <svg class="figure" viewBox="0 0 140 300" aria-hidden="true">
      <path class={k('back')} d="M46 62 26 236q44 18 88 0L94 62z" opacity=".55" />
      <path class={k('armor', 'clothes')} d="M50 62h40l14 12-6 34 2 48H40l2-48-6-34z" />
      <path d="M36 74 20 128l8 34 10-4-5-28 12-36zM104 74l16 54-8 34-10-4 5-28-12-36z" />
      <path class={k('wrists')} d="m22 140 4 14 11-4-2-12zM118 140l-4 14-11-4 2-12z" />
      <path
        class={k('hands', 'main', 'off', 'both')}
        d="M27 158q10-6 12 2l1 12q-7 8-13 0zM113 158q-10-6-12 2l-1 12q7 8 13 0z"
      />
      <circle class={k('finger')} cx="33" cy="172" r="3.500" />
      <circle class={k('finger2')} cx="107" cy="172" r="3.500" />
      <path d="M42 164h56l-6 92H76l-6-66-6 66H48z" />
      <path class={k('waist')} d="M39 152h62v12H39z" />
      <path class={k('feet')} d="M47 252h19v22H38q0-10 9-12zM74 252h19v10q9 2 9 12H74z" />
      <path class={k('neck')} d="M60 48h20v10q-10 14-20 0z" />
      <circle cx="70" cy="30" r="19" />
      <path class={k('head')} d="M50 27a20 20 0 0 1 40 0q-20-8-40 0z" />
      <path class={k('eyes')} d="M57 29h26v6H57z" />
    </svg>
  );
}

/** Everything of yours that could go in one place, with what it would do there. */
function SpotDialog({
  spot,
  now,
  onClose,
  onDetails,
  onAdd,
}: {
  spot: Spot;
  now?: InventoryEntry;
  onClose: () => void;
  onDetails: (e: InventoryEntry) => void;
  onAdd: () => void;
}) {
  const { c, content, sheet } = useChar();
  const { put, away } = useWear();
  const item = (e: InventoryEntry) => resolveItem(e, content);
  const hand = HAND_SPOTS.includes(spot);
  const usual = (e: InventoryEntry) => {
    const i = item(e);
    return hand ? placeOf(i) === 'hand' : !!i && spotsFor(i).includes(spot);
  };
  const others = c.inventory.filter((e) => e.id !== now?.id);
  const fitting = others.filter(usual);
  // a torch, a lantern, a rope: anything can be held
  const rest = hand
    ? others.filter((e) => !usual(e) && !item(e)?.armor && (placeOf(item(e)) ?? 'none') === 'none')
    : [];
  const target = (e: InventoryEntry): Spot => {
    const can = spotsFor(item(e));
    return can.includes(spot) ? spot : hand && can.includes('both') ? 'both' : spot === 'both' ? can[0] : spot;
  };
  const row = (e: InventoryEntry) => {
    const at = sheet.spots.get(e.id);
    const i = item(e);
    const to = target(e);
    return (
      <li key={e.id}>
        <button
          class="pickrow"
          onClick={() => {
            put(e, to);
            onClose();
          }}
        >
          <b>{itemName(e, content)}</b>
          <small>
            {[
              i && itemFact(i),
              ...(i?.effects ?? []).slice(0, 2).map(describeEffect),
              to === 'both' && 'both hands',
              at &&
                (e.qty > 1 && (at === 'main' || at === 'off')
                  ? `another one: you have ${e.qty}`
                  : `now: ${spotName(at).toLowerCase()}`),
            ]
              .filter(Boolean)
              .join(' · ') || 'Hold it'}
          </small>
        </button>
      </li>
    );
  };
  const i = now && item(now);
  return (
    <Dialog title={short(spot)} onClose={onClose}>
      {now && (
        <div class="panel raised stack tight">
          <div class="row between">
            <b>{itemName(now, content)}</b>
            <span class="row">
              <button onClick={() => onDetails(now)}>Details</button>
              <button
                onClick={() => {
                  away(now);
                  onClose();
                }}
              >
                Put away
              </button>
            </span>
          </div>
          <Lines e={now} />
          {hand && (
            <div class="row">
              <button
                onClick={() => {
                  put(now, 'belt');
                  onClose();
                }}
              >
                Keep it within reach
              </button>
              {i?.weapon?.versatile && (
                <button
                  onClick={() => {
                    put(now, spot === 'both' ? 'main' : 'both');
                    onClose();
                  }}
                >
                  {spot === 'both' ? 'Hold it in one hand' : `Hold it in both hands (${i.weapon.versatile})`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {fitting.length > 0 && (
        <>
          <h3>{now ? 'Use this instead' : 'What you have'}</h3>
          <ul class="picks">{fitting.map(row)}</ul>
        </>
      )}
      {!fitting.length && (
        <p class="soft">
          {hand
            ? 'You have no other weapon, shield, wand or staff.'
            : `This is where you’d wear ${BODY[(spot === 'finger2' ? 'finger' : spot) as Place]?.holds ?? 'it'}. You have ${now ? 'nothing else' : 'nothing'} for it.`}
        </p>
      )}
      {rest.length > 0 && (
        <details>
          <summary>Hold something else</summary>
          <ul class="picks">{rest.map(row)}</ul>
        </details>
      )}
      <div>
        <button onClick={onAdd}>
          <Icon n="plus" />
          Add an item
        </button>
      </div>
    </Dialog>
  );
}

function Lines({ e, most = 9, from = 0 }: { e: InventoryEntry; most?: number; from?: number }) {
  const { content, sheet } = useChar();
  const bad = trouble(e, content, sheet);
  const l = doesNow(e, resolveItem(e, content), sheet).slice(from);
  return (
    <>
      {l.slice(0, most).map((x) => (
        <small key={x}>{x}</small>
      ))}
      {l.length > most && <small class="soft">and {l.length - most} more</small>}
      {bad && <small class="danger">{bad[0].toUpperCase() + bad.slice(1)}.</small>}
    </>
  );
}

export function InUse({
  onOpen,
  onAdd,
  children,
}: {
  onOpen: (id: string) => void;
  onAdd: () => void;
  children?: ComponentChildren;
}) {
  const { c, content, sheet } = useChar();
  const { put, away } = useWear();
  const [pick, setPick] = useState<Spot | null>(null);
  const at = (s: Spot) => c.inventory.find((e) => sheet.spots.get(e.id) === s);
  const all = (s: Spot) => c.inventory.filter((e) => sheet.spots.get(e.id) === s);
  const item = (e: InventoryEntry) => resolveItem(e, content);
  const [main, off, both] = [at('main'), at('off'), at('both')];
  const belt = all('belt');
  const extra = all('extra');
  const name = (e: InventoryEntry) => itemName(e, content);

  const hand = (s: Spot, e: InventoryEntry | undefined) => {
    const a = e && sheet.attacks.find((x) => x.id === e.id);
    const i = e && item(e);
    return (
      <button class={`hand${e ? '' : ' none'}${s === 'both' ? ' two' : ''}`} onClick={() => setPick(s)}>
        <span class="where">{spotName(s)}</span>
        <b>{e ? name(e) : 'Empty'}</b>
        {a ? (
          <span class="big">
            {signed(a.toHit.value)} · {a.damage}
          </span>
        ) : (
          i && isShield(i) && <span class="big">+{2 + (e.bonus ?? i.bonus ?? 0)} AC</span>
        )}
        {a?.second && <small>As a bonus action: {a.second}</small>}
        {a?.versatile && <small>In both hands: {a.versatile}</small>}
        {e && <Lines e={e} most={3} from={a || isShield(i) ? 1 : 0} />}
        {!e && <small>{s === 'main' ? 'Choose a weapon' : 'Free for a shield, a second weapon or casting'}</small>}
      </button>
    );
  };
  const place = (s: Spot) => {
    const e = at(s);
    return (
      <li key={s}>
        <button class={`bodyspot${e ? '' : ' none'}`} onClick={() => setPick(s)}>
          <span class="where">{short(s)}</span>
          {e ? <b>{name(e)}</b> : <span class="soft">Nothing</span>}
          {e && <Lines e={e} most={2} />}
        </button>
      </li>
    );
  };
  const casts = sheet.casters.length > 0;
  const full = !!both || (!!main && !!off);
  const focus = [main, off, both].some(
    (e) =>
      e &&
      /\b(?:rod|staff|wand|orb|focus|symbol|crystal|instrument|lute|totem)\b/i.test(
        `${name(e)} ${item(e)?.category ?? ''}`,
      ),
  );
  return (
    <section class="panel stack">
      <div class="row between">
        <h2>In use</h2>
        <span class="facts">
          <span data-tip="ac">
            AC <b>{sheet.ac.value}</b>
          </span>
          <span>
            Attuned <b>{sheet.attuned}</b> of {sheet.attunement}
          </span>
        </span>
      </div>
      <div class="hands" data-tour="hands">
        {both ? (
          hand('both', both)
        ) : (
          <>
            {hand('main', main)}
            {hand('off', off)}
          </>
        )}
      </div>
      {casts && full && !focus && !both && (
        <Note>
          Both hands are full. Many spells need a free hand, so keep one thing within reach before you cast. It costs
          nothing to do.
        </Note>
      )}
      {belt.length > 0 && (
        <div>
          <h4>
            <Term tip="Sheathed, slung or on your belt: you can draw one as part of an attack. A shield here gives no AC.">
              Within reach
            </Term>
          </h4>
          <ul class="belt">
            {belt.map((e) => (
              <li key={e.id}>
                <button class="rowname" onClick={() => onOpen(e.id)}>
                  <b>{name(e)}</b>
                  <Lines e={e} most={1} />
                </button>
                <button onClick={() => put(e, spotsFor(item(e))[0])} aria-label={`Take ${name(e)} in hand`}>
                  {isShield(item(e)) ? 'Raise' : 'Draw'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div class="body">
        <ul class="bodyspots">{LEFT.map(place)}</ul>
        <Figure on={new Set(sheet.spots.values())} />
        <ul class="bodyspots">{RIGHT.map(place)}</ul>
      </div>
      {extra.length > 0 && (
        <div>
          <h4>
            <Term tip="Magic items that have no place on the body, such as a stone or a bag. A second pair of boots or a third ring ends up here as well.">
              Also on you
            </Term>
          </h4>
          <ul class="belt">
            {extra.map((e) => (
              <li key={e.id}>
                <button class="rowname" onClick={() => onOpen(e.id)}>
                  <b>{name(e)}</b>
                  <Lines e={e} most={2} />
                </button>
                <button class="iconbtn" aria-label={`Put away ${name(e)}`} data-tip="Put away" onClick={() => away(e)}>
                  <Icon n="close" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
      {pick && (
        <SpotDialog
          spot={pick}
          now={at(pick)}
          onClose={() => setPick(null)}
          onDetails={(e) => {
            setPick(null);
            onOpen(e.id);
          }}
          onAdd={() => {
            setPick(null);
            onAdd();
          }}
        />
      )}
    </section>
  );
}
export const canUse = (e: InventoryEntry, content: Content) => {
  const i = resolveItem(e, content);
  return i ? wearable(i) || !!placeOf(i) : !!e.bonus;
};
