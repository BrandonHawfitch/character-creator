/** Everything about whoever is selected. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CONDITIONS } from '../../../shared/combat.ts';
import { signed } from '../../../shared/engine.ts';
import {
  type Combatant,
  type Encounter,
  HEALTH,
  healthOf,
  nameOf,
  type Op,
  type Person,
  tagsOf,
} from '../../../shared/fight/index.ts';
import { ABILITIES, ABILITY_NAMES, type Content, type Monster, SKILLS } from '../../../shared/types.ts';
import { loadContent } from '../../api.ts';
import { unfinished } from '../../../shared/unfinished.ts';
import { EntryForm } from '../../editor/index.tsx';
import { lasts } from './fighter.tsx';
import { type Do, type Full, vital } from './parts.tsx';
import { PicturePick, StatBlock } from '../../statblock.tsx';
import { CONDITION } from '../../tips.tsx';
import { Dialog, Field, Icon, Note, NumberInput, Segmented, useApp } from '../../ui.tsx';

const COLORS = [
  ['', 'None'],
  ['#c0392b', 'Red'],
  ['#d98324', 'Orange'],
  ['#b59a1c', 'Yellow'],
  ['#3c8d4f', 'Green'],
  ['#2f7fb5', 'Blue'],
  ['#7d56b3', 'Purple'],
  ['#6d7a80', 'Gray'],
] as const;

export function Detail({
  c,
  full,
  act,
  setAmount,
  onEdit,
}: {
  c: Combatant;
  full: Full;
  act: Do;
  setAmount: (n: number) => void;
  onEdit: () => void;
}) {
  const { mode, setMode, say, profiles } = useApp();
  const players = profiles.filter((x) => x.role !== 'dm');
  const { e, people } = full;
  const p = c.character ? people[c.character] : undefined;
  const v = vital(c, p);
  const name = nameOf(c, people);
  const tags = tagsOf(c, p);
  const conc = p ? p.concentration : c.concentration;
  const [notes, setNotes] = useState(c.notes ?? '');
  const [spell, setSpell] = useState('');
  const set = (x: Extract<Op, { do: 'set' }>['put']) => void act({ do: 'set', ids: [c.id], put: x });
  const keep = useRef(notes);
  keep.current = notes;
  const had = useRef(c.notes ?? '');
  had.current = c.notes ?? '';
  // typed notes are kept even when the turn moves on before the box loses focus
  useEffect(
    () => () => {
      if (keep.current !== had.current) void act({ do: 'set', ids: [c.id], put: { notes: keep.current } });
    },
    [],
  );
  return (
    <section class="panel stack tight fdetail">
      <div class="row between">
        <h2>{name}</h2>
        <div class="row">
          {c.block && (
            <button class="quiet" onClick={onEdit}>
              <Icon n="edit" />
              Edit
            </button>
          )}
          {p && (
            <a class="btn quiet" href={`#/c/${p.id}/play`}>
              Open sheet
            </a>
          )}
        </div>
      </div>
      <div class="hpline">
        <b>{HEALTH[healthOf(v.hp, v.max)]}</b>
        <label>
          HP{' '}
          <NumberInput
            value={v.hp}
            min={full.settings.negative && !p ? -9999 : 0}
            onSet={(hp) => void act({ do: 'set-hp', id: c.id, hp })}
            label={`${name}: hit points`}
          />
        </label>
        <span>of</span>
        {p ? (
          <b>{v.max}</b>
        ) : (
          <NumberInput
            value={v.max}
            min={1}
            onSet={(max) => void act({ do: 'set-hp', id: c.id, max })}
            label={`${name}: maximum hit points`}
          />
        )}
        {v.temp > 0 && <span>+{v.temp} temporary</span>}
        <span>
          AC <b>{v.ac}</b>
        </span>
      </div>
      <div class="chips">
        {tags.map((t) => (
          <button
            class="chip"
            key={t.id}
            data-tip={
              `${CONDITION[t.text] ?? ''} ${t.left !== undefined ? `Ends ${lasts(t, e.combatants, people)}.` : ''}`.trim() ||
              undefined
            }
            onClick={() =>
              void act(
                CONDITIONS.includes(t.text)
                  ? { do: 'uncondition', id: c.id, text: t.text }
                  : { do: 'untag', id: c.id, tag: t.id },
              )
            }
            aria-label={`End ${t.text}`}
          >
            {t.hidden && <Icon n="hide" />}
            {t.text}
            <Icon n="close" />
          </button>
        ))}
        {conc && (
          <button
            class="chip"
            onClick={() => void act({ do: 'concentrate', id: c.id, on: '' })}
            aria-label={`End concentration on ${conc}`}
          >
            Concentrating: {conc}
            <Icon n="close" />
          </button>
        )}
      </div>
      {c.block && players.length > 0 && (
        <label
          class="row"
          data-tip="That player moves it on their own map, sees its stat block and hit points, and ends its turns."
        >
          <span>Played by</span>
          <select
            style={{ width: 'auto' }}
            value={players.some((x) => x.id === c.player) ? c.player : ''}
            onChange={(x) => set({ player: x.currentTarget.value })}
          >
            <option value="">You</option>
            {players.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Segmented
        label="Next d20 roll"
        value={mode}
        onSet={setMode}
        options={[
          { id: 'normal', name: 'Normal' },
          { id: 'adv', name: 'Advantage' },
          { id: 'dis', name: 'Disadvantage' },
        ]}
      />
      {p ? (
        <PersonView p={p} name={name} act={act} id={c.id} />
      ) : (
        c.block && (
          <StatBlock
            m={c.block}
            name={name}
            plain
            used={c.used}
            onUse={(key, by) => void act({ do: 'use', id: c.id, key, by })}
            onDamage={(n) => {
              setAmount(n);
              say(`${n} is ready in the amount box. Select the target, then Damage.`);
            }}
          />
        )
      )}
      <details class="fmore" open={!!c.notes}>
        <summary>Notes, color and picture</summary>
        <div class="stack tight">
          <Field label="Notes" hint="Only you see these.">
            <textarea
              id="fighter-notes"
              rows={3}
              value={notes}
              onInput={(x) => setNotes(x.currentTarget.value)}
              onBlur={() => {
                if (notes !== (c.notes ?? '')) set({ notes });
              }}
            />
          </Field>
          {!p && !conc && (
            <form
              class="row"
              onSubmit={(x) => {
                x.preventDefault();
                if (spell.trim()) {
                  void act({ do: 'concentrate', id: c.id, on: spell });
                  setSpell('');
                }
              }}
            >
              <input
                class="grow"
                style={{ width: 'auto' }}
                aria-label="Concentrating on"
                placeholder="Concentrating on…"
                value={spell}
                onInput={(x) => setSpell(x.currentTarget.value)}
              />
              <button>Set</button>
            </form>
          )}
          <Field label="Color">
            <select value={c.color ?? ''} onChange={(x) => set({ color: x.currentTarget.value })}>
              {COLORS.map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <PicturePick v={c.image} set={(image) => set({ image: image ?? '' })} />
        </div>
      </details>
    </section>
  );
}

function PersonView({ p, name, act, id }: { p: Person; name: string; act: Do; id: string }) {
  const { roll } = useApp();
  const r = (n: number, what: string) => roll({ value: n, parts: [] }, `${name}: ${what}`);
  return (
    <div class="statblock">
      <p class="facts">
        <span>{p.line}</span>
        <span>
          Speed <b>{p.speed} ft</b>
        </span>
        {p.inspiration && <span>Has inspiration</span>}
      </p>
      <p class="facts">
        <span>
          Passive Perception <b>{p.passive.perception}</b>
        </span>
        <span>
          Insight <b>{p.passive.insight}</b>
        </span>
        <span>
          Investigation <b>{p.passive.investigation}</b>
        </span>
        {p.dcs.map((d) => (
          <span key={d.name}>
            {d.name} save DC <b>{d.dc}</b>
          </span>
        ))}
      </p>
      <h4>Saves</h4>
      <div class="chips">
        {ABILITIES.map((a) => (
          <button class="rollbtn" key={a} onClick={() => r(p.saves[a], `${ABILITY_NAMES[a]} save`)}>
            {ABILITY_NAMES[a].slice(0, 3)} {signed(p.saves[a])}
          </button>
        ))}
      </div>
      <details>
        <summary>Skills</summary>
        <div class="chips">
          {Object.entries(p.skills).map(([k, n]) => (
            <button class="rollbtn" key={k} onClick={() => r(n, SKILLS[k].name)}>
              {SKILLS[k].name} {signed(n)}
            </button>
          ))}
        </div>
      </details>
      {(p.slots.length > 0 || p.resources.length > 0) && (
        <>
          <h4>What they have left</h4>
          <p class="facts">
            {p.slots.map((s) => (
              <span key={s.level}>
                {s.level === 'pact' ? 'Pact slots' : `Level ${s.level}`} <b>{s.left}</b>/{s.max}
              </span>
            ))}
            {p.resources.map((s) => (
              <span key={s.name}>
                {s.name} <b>{s.left}</b>/{s.max}
              </span>
            ))}
          </p>
        </>
      )}
      {p.senses && (
        <p>
          <b>Senses</b> {p.senses}
        </p>
      )}
      {p.defenses && (
        <p>
          <b>Defenses</b> {p.defenses}
        </p>
      )}
      {p.languages && (
        <p>
          <b>Languages</b> {p.languages}
        </p>
      )}
      <div class="res">
        <span class="grow">Exhaustion</span>
        <div class="stepper">
          <button
            aria-label="Less exhaustion"
            disabled={!p.exhaustion}
            onClick={() => void act({ do: 'exhaustion', id, by: -1 })}
          >
            −
          </button>
          <b>{p.exhaustion}</b>
          <button
            aria-label="More exhaustion"
            disabled={p.exhaustion >= 6}
            onClick={() => void act({ do: 'exhaustion', id, by: 1 })}
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

export function DiceBox() {
  const { dice, say } = useApp();
  const [t, setT] = useState('');
  return (
    <form
      class="row"
      onSubmit={(e) => {
        e.preventDefault();
        const x = t.trim().replace(/(^|[^\d])d/gi, '$11d');
        if (!/^\s*\d+(d\d+)?(\s*[+-]\s*\d+(d\d+)?)*\s*$/i.test(x)) {
          say('Write dice like 2d6 + 3.', true);
          return;
        }
        if ([...x.matchAll(/(\d+)d(\d+)/gi)].some((m) => Number(m[1]) > 200 || !Number(m[2]) || Number(m[2]) > 1000)) {
          say('That’s too many dice.', true);
          return;
        }
        dice(x.toLowerCase(), t.trim());
      }}
    >
      <input
        id="dice-box"
        class="grow"
        style={{ width: 'auto' }}
        aria-label="Dice to roll"
        placeholder="Roll dice, such as 2d6 + 3"
        value={t}
        onInput={(e) => setT(e.currentTarget.value)}
      />
      <button>
        <Icon n="d20" />
        Roll
      </button>
    </form>
  );
}

export function OneLine({
  title,
  label,
  v,
  ph,
  hint,
  number,
  extra,
  save,
  onClose,
}: {
  title: string;
  label: string;
  v: string;
  ph?: string;
  hint?: string;
  number?: boolean;
  extra?: ComponentChildren;
  save: (v: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [t, setT] = useState(v);
  const [bad, setBad] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        class="stack tight"
        onSubmit={async (e) => {
          e.preventDefault();
          if (number && t.trim() && !/^-?\d{1,3}$/.test(t.trim())) {
            setBad(true);
            return;
          }
          if (await save(t.trim())) onClose();
        }}
      >
        <Field label={label} hint={bad ? 'Enter a whole number.' : hint}>
          <input
            autoFocus
            value={t}
            placeholder={ph}
            maxLength={120}
            inputMode={number ? 'text' : undefined}
            onFocus={(e) => e.currentTarget.select()}
            onInput={(e) => setT(e.currentTarget.value)}
          />
        </Field>
        <div class="row end">
          {extra}
          <button class="primary">Save</button>
        </div>
      </form>
    </Dialog>
  );
}

export function EditBlock({
  c,
  name,
  edition,
  act,
  onClose,
}: {
  c: Combatant;
  name: string;
  edition: Encounter['edition'];
  act: Do;
  onClose: () => void;
}) {
  const [m, setM] = useState<Record<string, any>>(structuredClone(c.block!));
  const [content, setContent] = useState<Content | null>(null);
  useEffect(() => {
    void loadContent(edition).then((x) => setContent(x.content));
  }, []);
  const trouble = unfinished('monsters', m, content ?? undefined);
  return (
    <Dialog wide title={`Edit ${name}`} onClose={onClose}>
      <Note>This changes only this one, in this encounter. The library keeps the original.</Note>
      {content && <EntryForm list="monsters" e={m} onChange={setM} content={content} lockId />}
      <div class="row end">
        {trouble && <span class="soft">To save, {trouble}.</span>}
        <button onClick={onClose}>Cancel</button>
        <button
          class="primary"
          disabled={!!trouble}
          onClick={async () => {
            if (await act({ do: 'block', id: c.id, block: m as Monster })) onClose();
          }}
        >
          Save
        </button>
      </div>
    </Dialog>
  );
}
