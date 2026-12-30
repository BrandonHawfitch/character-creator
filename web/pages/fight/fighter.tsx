/** One line of the turn order, and what is waiting for an answer. */
import { signed } from '../../../shared/engine.ts';
import {
  type Check,
  type Combatant,
  countsOf,
  isDown,
  nameOf,
  type Person,
  type Suggestion,
  type Tag,
  tagsOf,
} from '../../../shared/fight/index.ts';
import { unfloored } from '../../../shared/map/index.ts';
import { saveOf } from '../../../shared/monsters.ts';
import { type Answer, Calls } from './calls.tsx';
import { type Do, type Full, HpBar, vital } from './parts.tsx';

import { useRunners } from './runs.tsx';
import { CONDITION } from '../../../shared/terms.ts';
import { Icon, useApp } from '../../ui.tsx';
import { ordinal } from '../../../shared/util.ts';

export function Fighter({
  c,
  counts,
  p,
  name,
  now,
  on,
  onPick,
  onInit,
  all,
  people,
}: {
  c: Combatant;
  counts: ReturnType<typeof countsOf>;
  p?: Person;
  name: string;
  now: boolean;
  on: boolean;
  onPick: (add: boolean) => void;
  onInit: () => void;
  all: Combatant[];
  people: Record<string, Person>;
}) {
  const v = vital(c, p);
  const down = isDown(c, p);
  const by = useRunners();
  return (
    <li
      class={`fighter${now ? ' now' : ''}${on ? ' on' : ''}${down ? ' down' : ''} ${c.side}`}
      style={c.color ? ({ '--mark': c.color } as any) : undefined}
    >
      <button
        class="ini"
        onClick={onInit}
        aria-label={`Initiative of ${name}: ${c.initiative ?? 'not rolled'}. Change it`}
      >
        {c.initiative ?? '–'}
        {c.group && <Icon n="link" />}
      </button>
      <button class="body" aria-pressed={on} onClick={(e) => onPick(e.ctrlKey || e.metaKey || e.shiftKey)}>
        <span class="nm">
          {c.image && <img src={c.image} alt="" />}
          <b>{name}</b>
          {now && <span class="st here">Now</span>}
          {down && !c.ko && (
            <span class="st manual">
              {p
                ? `Down${p.death.fail || p.death.success ? `, saves ${p.death.success}–${p.death.fail}` : ''}`
                : 'Down'}
            </span>
          )}
          {c.ko && (
            <span class={`st ${c.won ? 'here' : 'fail'}`}>
              {c.won ? 'Finished' : 'Out'}, {ordinal(c.ko)}
            </span>
          )}
          {c.fixed && <span class="flag_">Always on {c.initiative ?? '–'}</span>}
          {c.hidden && (
            <span class="flag_">
              <Icon n="hide" />
              Hidden
            </span>
          )}
          {c.reaction && <span class="flag_">Reaction used</span>}
          {c.side === 'ally' && !p && <span class="flag_">Ally</span>}
          {by(c).length > 0 && <span class="flag_">Played by {by(c).join(' and ')}</span>}
        </span>
        <span class="hp_">
          <span>
            <b>{v.hp}</b>/{v.max}
            {v.temp > 0 && ` +${v.temp}`}
          </span>
          <HpBar hp={v.hp} max={v.max} />
        </span>
        <span class="ac_">
          AC <b>{v.ac}</b>
        </span>
        {counts.length > 0 && (
          <span class="tags_">
            {counts.map((t) => (
              <span key={t.name} class="tag_ count_">
                {t.show !== 'all' && <Icon n="hide" />}
                {t.name} <b>{t.value}</b>
                {t.max !== undefined && `/${t.max}`}
              </span>
            ))}
          </span>
        )}
        <Tags {...{ c, p, all, people }} />
      </button>
      <label class="tickbox" data-tip="Select several to damage or change them together">
        <input type="checkbox" checked={on} onChange={() => onPick(true)} aria-label={`Select ${name}`} />
      </label>
    </li>
  );
}

export const lasts = (t: Tag, all: Combatant[], people: Record<string, Person>) => {
  if (t.left === undefined) return '';
  const of = all.find((x) => x.id === t.of);
  return `${t.left === 1 ? '' : `${t.left} × `}${t.until} of ${of ? nameOf(of, people) : '?'}`;
};

function Tags({ c, p, all, people }: { c: Combatant; p?: Person; all: Combatant[]; people: Record<string, Person> }) {
  const conc = p ? p.concentration : c.concentration;
  const tags = tagsOf(c, p);
  if (!tags.length && !conc && !(p && p.exhaustion)) return null;
  return (
    <span class="tags_">
      {conc && <span class="tag_ conc_">Concentrating: {conc}</span>}
      {p && p.exhaustion > 0 && <span class="tag_">Exhaustion {p.exhaustion}</span>}
      {tags.map((t) => (
        <span key={t.id} class="tag_" data-tip={CONDITION[t.text]}>
          {t.hidden && <Icon n="hide" />}
          {t.text}
          {t.left !== undefined && <small> {t.left > 1 ? `${t.left} rounds` : lasts(t, all, people)}</small>}
        </span>
      ))}
    </span>
  );
}

/** What is waiting for the DM: players' suggestions and concentration saves. */
export function Pending({
  full,
  act,
  answer,
  called,
}: {
  full: Full;
  act: Do;
  answer: (s: Suggestion, a: 'full' | 'half' | 'no') => void;
  called: Answer;
}) {
  const { roll, say } = useApp();
  const { e, people, suggestions } = full;
  const over =
    (e.ffa || e.audience) && e.running
      ? e.combatants.filter((c) => c.character && !c.out && isDown(c, people[c.character]))
      : [];
  const fell = e.running && e.map ? unfloored(e.map, e.combatants).filter((c) => !c.out && !over.includes(c)) : [];
  if (!suggestions.length && !e.checks.length && !over.length && !fell.length && !full.calls.length) return null;
  const nm = (id: string) => {
    const c = e.combatants.find((x) => x.id === id);
    return c ? nameOf(c, people) : 'someone who left';
  };
  const con = (k: Check) => {
    const c = e.combatants.find((x) => x.id === k.who);
    return c?.character ? (people[c.character]?.saves.con ?? 0) : c?.block ? saveOf(c.block, 'con') : 0;
  };
  return (
    <section class="panel pending" aria-label="Waiting for you" aria-live="polite">
      <Calls list={full.calls} answer={called} map={!!e.map} />
      {over.map((c) => (
        <div class="line" key={`ko${c.id}`}>
          <span class="grow">
            <b>{nm(c.id)}</b> is at 0 hit points
          </span>
          <button
            class="primary"
            data-tip="They leave the fight and the map with 1 hit point, and their place is noted"
            onClick={() => void act({ do: 'knock-out', ids: [c.id] })}
          >
            Knock out
          </button>
        </div>
      ))}
      {fell.length > 0 && (
        <div class="line">
          <span class="grow">
            <b>{fell.map((c) => nm(c.id)).join(', ')}</b> {fell.length > 1 ? 'have' : 'has'} no floor left to stand on
          </span>
          <button
            class="primary"
            data-tip="They leave the fight and the map, and their place is noted"
            onClick={() => void act({ do: 'knock-out', ids: fell.map((c) => c.id) })}
          >
            Knock out{fell.length > 1 && ` all ${fell.length}`}
          </button>
        </div>
      )}
      {e.checks.map((k) => (
        <div class="line" key={k.id}>
          <span class="grow">
            <b>{nm(k.who)}</b> needs a <b>DC {k.dc}</b> Constitution save to keep <b>{k.spell}</b>
          </span>
          <button
            onClick={() => {
              const r = roll({ value: con(k), parts: [] }, `${nm(k.who)}: concentration`);
              say(r.total >= k.dc ? 'Concentration held.' : 'Concentration lost.', r.total < k.dc);
              void act({ do: 'check', id: k.id, kept: r.total >= k.dc });
            }}
          >
            <Icon n="d20" />
            Roll {signed(con(k))}
          </button>
          <button onClick={() => void act({ do: 'check', id: k.id, kept: true })}>Kept</button>
          <button onClick={() => void act({ do: 'check', id: k.id, kept: false })}>Lost</button>
        </div>
      ))}
      {suggestions.map((s) => (
        <div class="line" key={s.id}>
          <span class="grow">
            <b>{s.from}</b> suggests{' '}
            {s.kind === 'tag' ? (
              <b>{s.text}</b>
            ) : (
              <>
                <b>{s.amount}</b> {s.kind === 'damage' ? 'damage' : 'healing'}
              </>
            )}{' '}
            {s.kind === 'damage' ? 'to' : 'for'} <b>{s.targets.map(nm).join(', ')}</b>
          </span>
          <button class="primary" onClick={() => answer(s, 'full')}>
            Accept
          </button>
          {s.kind !== 'tag' && <button onClick={() => answer(s, 'half')}>Half</button>}
          <button onClick={() => answer(s, 'no')}>Reject</button>
        </div>
      ))}
    </section>
  );
}
