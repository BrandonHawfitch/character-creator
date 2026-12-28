/** The quick view: a first page on the sheet with only what matters right now, in plain words. */
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { standardActions } from '../../shared/actions.ts';
import { around, type Can, quick } from '../../shared/assist/quick.ts';
import * as K from '../../shared/combat.ts';
import { signed } from '../../shared/engine.ts';
import { CONDITION } from '../../shared/terms.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS } from '../../shared/types.ts';
import { Icon, Note, useApp, useChar } from '../ui.tsx';
import { useTable } from '../live.ts';
import { useMap } from './map.tsx';
import { AttackRow } from './play/actions.tsx';
import { type Doing, useDoing } from './play/doing.tsx';
import { Hp } from './play/status.tsx';
import { AtTable } from './table.tsx';

/** One button for whatever it is. */
export function DoIt({
  x,
  d,
  main,
  name,
}: {
  x: Can;
  d: Pick<Doing, 'cast' | 'act' | 'strike'>;
  main?: boolean;
  name?: boolean;
}) {
  const [word, go] = x.spell
    ? ['Cast', () => d.cast(x.spell!)]
    : x.act
      ? [x.act.spell ? 'Cast' : x.act.buff ? 'Start' : 'Use', () => d.act(x.act!)]
      : ['Attack', () => d.strike(x.attack!)];
  return (
    <button class={main ? 'primary' : 'use'} aria-label={`${word} ${x.name}`} onClick={go}>
      {word}
      {name && ` ${x.name}`}
    </button>
  );
}

function Row({ x, d }: { x: Can; d: Doing }) {
  const { c, sheet } = useChar();
  if (x.attack)
    return (
      <div class="qrow atk_">
        <AttackRow a={x.attack} onInfo={() => d.explain(x.attack!)} onHit={() => d.strike(x.attack!)} />
        <small>{x.why}</small>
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
          onClick={() => (x.spell ? d.cast(x.spell) : d.read(x.act!))}
        >
          <b>{x.name}</b>
        </button>
        <span class="why">{x.why}</span>
        {cost && <small>{cost}</small>}
      </span>
      <DoIt x={x} d={d} />
    </div>
  );
}

export function QuickView() {
  const { c, sheet, content, update } = useChar();
  const { roll } = useApp();
  const d = useDoing();
  const t = useTable().v;
  const m = useMap().v;
  const a = useMemo(() => around(c.id, t, m?.map), [c.id, t, m]);
  const q = useMemo(() => quick(c, sheet, content, a), [c, sheet, content, a]);
  const turn = c.play.turn;
  const now = q.state;
  const flip = (k: 'action' | 'bonus' | 'reaction') =>
    update((x) => (x.play.turn ? { ...x, play: { ...x.play, turn: { ...x.play.turn, [k]: !x.play.turn[k] } } } : x));

  const step = (
    k: 'action' | 'bonus' | 'reaction',
    name: string,
    about: string,
    list: Can[],
    more?: ComponentChildren,
  ) => {
    const used = !!turn?.[k];
    // several attacks are one action: the rest of them stay at hand
    const keep = used && k === 'action' && sheet.attacksPerAction > 1 ? list.filter((x) => x.attack) : [];
    if (!list.length && !more) return null;
    return (
      <section class={`qstep${used ? ' used' : ''}`} aria-label={name}>
        <header class="row between">
          <h3>{name}</h3>
          {turn && now !== 'free' && (
            <button class="quiet" aria-pressed={used} onClick={() => flip(k)}>
              <Icon n={used ? 'undo' : 'check'} />
              {used ? 'Not used after all' : 'Mark as used'}
            </button>
          )}
        </header>
        {used ? (
          <p class="soft">
            Used.
            {keep.length > 0 &&
              ` One Attack action gives you ${sheet.attacksPerAction} attacks, so finish those first.`}
          </p>
        ) : (
          <p class="soft">{about}</p>
        )}
        {(used ? keep : list).map((x) => (
          <Row key={x.key} x={x} d={d} />
        ))}
        {!used && more}
      </section>
    );
  };
  const attacks = sheet.attacksPerAction > 1 ? ` The Attack action gives you ${sheet.attacksPerAction} attacks.` : '';
  const basics = standardActions(c.edition, sheet).filter((x) => /^(?:Dash|Disengage|Dodge|Help|Hide)$/.test(x.name));
  const actions = (fight: boolean) => (
    <>
      {step(
        'action',
        'Your action',
        `One of these.${attacks}`,
        q.action,
        fight && (
          <div class="row chips">
            <span class="soft">Or:</span>
            {basics.map((b) => (
              <button class="chip" key={b.name} data-tip={b.text} onClick={() => d.basic(b)}>
                {b.name}
              </button>
            ))}
          </div>
        ),
      )}
      {step('bonus', 'Bonus action', 'One more thing, if you like.', q.bonus)}
      {q.extra.length > 0 && (
        <section class="qstep">
          <h3>Costs no action</h3>
          {q.extra.map((x) => (
            <Row key={x.key} x={x} d={d} />
          ))}
        </section>
      )}
    </>
  );
  const reactions = step('reaction', 'Reaction', 'Once a round, also when it isn’t your turn.', q.reaction);
  const remember = q.remember.length > 0 && (
    <section class="panel stack tight">
      <h2>Easy to forget</h2>
      <ul class="qlist">
        {q.remember.map((r) => (
          <li key={r.name}>
            <b>{r.name}.</b> {r.text}
          </li>
        ))}
      </ul>
    </section>
  );
  const heal = q.heal.length > 0 && (
    <section class="panel stack tight">
      <h2>{q.hp < q.max ? 'Get healed' : 'Help a friend up'}</h2>
      {q.heal.map((x) => (
        <Row key={x.key} x={x} d={d} />
      ))}
    </section>
  );
  const troubles = (q.conditions.length > 0 || c.play.concentration || q.on.length > 0) && (
    <section class="panel stack tight">
      <h2>Affecting you</h2>
      {q.conditions.map((x) => (
        <div class="qcond" key={x.name}>
          <h3>{x.name}</h3>
          <p>{CONDITION[x.name]}</p>
          {x.ways.map((w) => (
            <div class="row between way" key={w.text}>
              <span>{w.text}</span>
              {w.can && <DoIt x={w.can} d={d} />}
            </div>
          ))}
          <button class="quiet" onClick={() => update((y) => K.toggleCondition(y, x.name))}>
            It’s over
          </button>
        </div>
      ))}
      {c.play.concentration && (
        <div class="row between">
          <span>
            Concentrating on <b>{c.play.concentration.name}</b>. Damage can break it.
          </span>
          <button onClick={() => update((x) => K.dropConcentration(x))}>End</button>
        </div>
      )}
      {q.on.map((x) => (
        <div class="row between" key={x.key}>
          <span>
            <b>{x.name}</b> is on.
          </span>
          <button aria-label={`End ${x.name}`} onClick={() => d.act(x)}>
            End
          </button>
        </div>
      ))}
    </section>
  );
  const skills = Object.entries(SKILLS)
    .map(([id, s]) => ({ id, name: s.name, stat: sheet.skills[id] }))
    .sort((x, y) => y.stat.value - x.stat.value);
  const top = skills.slice(0, 5);
  const rolls = (
    <section class="panel stack tight">
      <h2>When the DM asks for a roll</h2>
      <h3>What you’re best at</h3>
      <div class="qrolls">
        {[...top, ...skills.slice(5).filter((s) => s.id === 'perception' || s.id === 'stealth')].map((s) => (
          <button
            key={s.id}
            onClick={() => roll(s.stat, s.name)}
            aria-label={`Roll ${s.name}, ${signed(s.stat.value)}`}
          >
            {s.name} <b>{signed(s.stat.value)}</b>
          </button>
        ))}
      </div>
      <h3>Saves</h3>
      <div class="qrolls">
        {ABILITIES.map((k) => (
          <button
            key={k}
            onClick={() => roll(sheet.saves[k], `${ABILITY_NAMES[k]} save`)}
            aria-label={`Roll a ${ABILITY_NAMES[k]} save, ${signed(sheet.saves[k].value)}`}
          >
            {ABILITY_NAMES[k]} <b>{signed(sheet.saves[k].value)}</b>
          </button>
        ))}
      </div>
    </section>
  );
  const slots = sheet.slots.flatMap((n, i) =>
    n ? [[`Level ${i + 1} slots`, K.slotsLeft(c, sheet, i + 1), n] as const] : [],
  );
  const have = [
    ...slots,
    ...(sheet.pact ? [[`Level ${sheet.pact.level} pact slots`, K.pactLeft(c, sheet), sheet.pact.count] as const] : []),
    ...sheet.resources
      .filter((r) => r.max < 99)
      .map((r) => [r.name, Math.max(0, r.max - (c.play.resourcesUsed[r.id] ?? 0)), r.max] as const),
  ];
  const left = have.length > 0 && (
    <section class="panel stack tight">
      <div class="row between">
        <h2>What you have left</h2>
        <button onClick={d.rest}>Rest</button>
      </div>
      <ul class="qleft">
        {have.map(([n, l, max], i) => (
          <li key={i} class={l ? '' : 'none'}>
            {n} <b>{l}</b> of {max}
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div class="stack quick">
      <AtTable id={c.id} />
      <Hp onSave={d.save} small />
      {now === 'down' && (
        <Note>
          You’re out of the fight for now. Roll a death save on each of your turns, or wait for a friend to heal you.
          Any healing gets you up again.
        </Note>
      )}
      {now === 'stuck' && <Note bad>You can’t act right now. Tell your friends, so they can help you.</Note>}
      {troubles}
      {q.low && now !== 'down' && heal}
      {now === 'turn' && (
        <section class="panel stack">
          <h2>{a?.fight ? 'Your turn' : 'This turn'}</h2>
          <section class="qstep" aria-label="Move">
            <header class="row between">
              <h3>Move</h3>
              {a?.map && (
                <a class="btn" href="#/map">
                  <Icon n="map" />
                  Move on the map
                </a>
              )}
            </header>
            <p class="soft">
              {a?.left !== undefined
                ? a.left
                  ? `You have ${a.left} feet left.`
                  : 'You’ve used all of your movement.'
                : `Up to ${sheet.speed.value} feet, before, between or after the rest.`}
              {q.near && ` Nearby: ${q.near}.`}
            </p>
          </section>
          {actions(true)}
          {reactions}
        </section>
      )}
      {now === 'wait' && (
        <>
          {reactions && <section class="panel stack">{reactions}</section>}
          <section class="panel stack">
            <div>
              <h2>{a?.next ? 'You’re next' : 'Plan your turn'}</h2>
              {q.near && <p class="soft">Nearby: {q.near}.</p>}
            </div>
            {actions(false)}
          </section>
        </>
      )}
      {now === 'free' && rolls}
      {now !== 'down' && !q.low && heal}
      {left}
      {now === 'free' && (
        <section class="panel stack">
          <h2>When a fight starts</h2>
          {actions(false)}
          {reactions}
        </section>
      )}
      {remember}
      {now !== 'free' && rolls}
      <p class="soft">
        Only the best ideas are here. <a href={`#/c/${c.id}/play`}>Play</a> has everything you can do.
      </p>
      {d.dialogs}
    </div>
  );
}

/** The pages someone needs less often, behind one tab. */
export function MorePage({ abilities }: { abilities: boolean }) {
  const { c } = useChar();
  return (
    <nav class="stack tight" aria-label="More">
      {[
        ...(abilities ? [['abilities', 'Abilities', 'Your six scores, all skills and all saves.']] : []),
        ['features', 'Features', 'What your class, species, background and feats give you, in full.'],
        ['about', 'About', 'Looks, story and notes.'],
      ].map(([k, n, x]) => (
        <a class="panel morelink" key={k} href={`#/c/${c.id}/${k}`}>
          <Icon n={k} />
          <span>
            <b>{n}</b>
            <small class="block">{x}</small>
          </span>
        </a>
      ))}
    </nav>
  );
}
