/** The controls for making decisions: one ChoiceBox per open choice, plus ability scores and spells. */
import { useMemo, useState } from 'preact/hooks';
import { featPicks, hpForLevel, mod, picksFor, prune, signed, type Pick } from '../shared/engine.ts';
import {
  abilityOrder,
  arrange,
  classInMind,
  spellsFor,
  STANDARD,
  suggest as suggestFor,
} from '../shared/assist/suggest.ts';
import { allow, barred, inSchool, isAllowed, isFree, misfits, schoolsOf, tally } from '../shared/picked.ts';
import { learnable, spellTitle } from '../shared/spells.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  type Ability,
  type Caster,
  type Character,
  type Content,
  type Sheet,
  type Slot,
  type Spell,
} from '../shared/types.ts';
import { Fold } from './fold.tsx';
import { useHelp } from './help.tsx';
import { Chips, Dialog, Icon, Note, NumberInput, PickList, Prose, Segmented, Suggested, useApp } from './ui.tsx';

export interface Editing {
  c: Character;
  content: Content;
  sheet: Sheet;
  /** change the build; choices that no longer apply are dropped */ set: (f: (c: Character) => Character) => void;
}
export const setBuild = (c: Character, b: Partial<Character['build']>): Character => ({
  ...c,
  build: { ...c.build, ...b },
});
export const tidy = (content: Content, f: (c: Character) => Character) => (c: Character) => prune(f(c), content);

const isCompact = (s: Slot) => ['skill', 'expertise', 'language', 'tool'].includes(s.choice.kind);
/** A pick that doesn't fit: take it out, or keep it because the DM says so. */
function Again({ name, why, drop, keep }: { name: string; why: string; drop: () => void; keep: () => void }) {
  return (
    <div class="again">
      <span>
        <b>{name}</b> <small class="danger">{why}</small>
      </span>
      <button class="chip" aria-label={`Remove ${name}`} onClick={drop}>
        Remove
      </button>
      <button
        class="chip"
        aria-label={`DM allows it: ${name}`}
        data-tip="Keeps this spell as a house rule. It’s marked, so your DM can see it."
        onClick={keep}
      >
        DM allows it
      </button>
    </div>
  );
}
export function ChoiceBox({
  slot,
  e,
  heading = 'h3',
  open,
}: {
  slot: Slot;
  e: Editing;
  heading?: 'h3' | 'h4';
  /** show every option, also when it is already decided */
  open?: boolean;
}) {
  const H = heading;
  const { choice, count, chosen } = slot;
  const nameOf = (id: string) => e.content.spells[id]?.name ?? spellTitle(id);
  const { picks, stray } = useMemo(() => {
    const list = picksFor(slot, e.c, e.content, e.sheet);
    if (choice.kind !== 'spell') return { picks: list, stray: [] };
    // one that doesn't fit (any more) stays in sight, so it can be swapped
    const out = chosen.filter((id) => !list.some((p) => p.id === id));
    const shown = out.map((id): Pick => ({
      id,
      name: nameOf(id),
      source: isAllowed(e.c, slot.key, id) ? 'House rule: your DM allows it' : 'Doesn’t fit here. Choose another.',
    }));
    return { picks: [...shown, ...list], stray: out.filter((id) => !isAllowed(e.c, slot.key, id)) };
  }, [e.c, e.content]);
  const set = (ids: string[]) =>
    e.set((c) => {
      const choices = { ...c.build.choices };
      if (ids.length) choices[slot.key] = ids;
      else delete choices[slot.key];
      return setBuild(c, { choices });
    });
  const help = useHelp('picks');
  const sug = useMemo(
    () => (help && !slot.complete ? suggestFor(slot, e.c, e.content, e.sheet) : null),
    [help, e.c, e.content],
  );
  const why = sug?.why ?? {};
  const left = choice.kind === 'asi' ? (slot.complete ? 0 : 1) : Math.max(0, count - chosen.length);
  return (
    <section class="choice" id={`choice-${slot.key}`}>
      <header>
        <H>{choice.label}</H>
        <small>{slot.source}</small>
        <span class={`state${slot.complete ? ' ok' : ''}`}>
          {slot.complete ? 'Done' : choice.kind === 'asi' ? 'Choose' : `${left} left to choose`}
        </span>
        {sug && sug.ids.length > chosen.length && (
          <button class="forme" aria-label={`Pick for me: ${choice.label}`} onClick={() => set(sug.ids)}>
            Pick for me
          </button>
        )}
      </header>
      {choice.text && <p class="soft">{choice.text}</p>}
      {choice.kind === 'asi' ? (
        <Asi {...{ slot, e, set, why }} />
      ) : choice.kind === 'ability' ? (
        <Points {...{ slot, picks, set, e, why }} />
      ) : isCompact(slot) ? (
        <Chips picks={picks} chosen={chosen} count={count} onChange={set} label={choice.label} why={why} />
      ) : (
        <PickList
          picks={picks}
          chosen={chosen}
          count={count}
          onChange={set}
          label={choice.label}
          why={why}
          open={open}
          empty={
            choice.book
              ? `Your spellbook has no spell for this yet. Add ${choice.spellLevel ? `level ${choice.spellLevel} ` : ''}spells to it under Spells first.`
              : undefined
          }
        />
      )}
      {stray.map((id) => (
        <Again
          key={id}
          name={nameOf(id)}
          why="can’t be picked here"
          drop={() => set(chosen.filter((x) => x !== id))}
          keep={() => e.set((x) => allow(x, slot.key, id))}
        />
      ))}
    </section>
  );
}
/** Raise scores with + and −, always showing what a score is and what it becomes. */
function Raise({
  e,
  chosen,
  count,
  amount,
  each,
  allowed,
  set,
  why,
}: {
  e: Editing;
  chosen: string[];
  count: number;
  amount: number;
  each: number;
  allowed: Ability[];
  set: (ids: string[]) => void;
  why: Record<string, string>;
}) {
  const left = count - chosen.length;
  return (
    <div class="stack tight">
      <p class="left" aria-live="polite">
        {left ? (
          <>
            <b>{left}</b> {left === 1 ? 'increase' : 'increases'} left to place
          </>
        ) : (
          <b>All placed</b>
        )}
      </p>
      <ul class="raise">
        {allowed.map((a) => {
          const n = chosen.filter((x) => x === a).length;
          const after = e.sheet.scores[a].value;
          const before = Math.max(after - n * amount, 0);
          const cap = after >= 20;
          const less = () => {
            const i = chosen.lastIndexOf(a);
            set(chosen.filter((_, j) => j !== i));
          };
          return (
            <li key={a} class={n ? 'on' : ''}>
              <span class="grow">
                <b data-tip={ABILITY_NAMES[a]} data-tip-more>
                  {ABILITY_NAMES[a]}
                </b>
                <small>
                  {n ? (
                    <>
                      {before} → <b>{after}</b>
                      {mod(after) !== mod(before)
                        ? `, modifier ${signed(mod(before))} → ${signed(mod(after))}`
                        : `, modifier stays ${signed(mod(after))}`}
                    </>
                  ) : (
                    <>
                      {after}, modifier {signed(mod(after))}
                      {cap && ' (at the limit)'}
                    </>
                  )}
                </small>
                {left > 0 && a in why && <Suggested why={why[a]} />}
              </span>
              <div class="stepper">
                <button aria-label={`Lower ${ABILITY_NAMES[a]}`} disabled={!n} onClick={less}>
                  −
                </button>
                <b>{n ? `+${n * amount}` : '0'}</b>
                <button
                  aria-label={`Raise ${ABILITY_NAMES[a]}`}
                  disabled={!left || n >= each || cap}
                  onClick={() => set([...chosen, a])}
                >
                  +
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
type Whys = { why: Record<string, string> };
function Points({
  slot,
  picks,
  set,
  e,
  why,
}: { slot: Slot; picks: Pick[]; set: (ids: string[]) => void; e: Editing } & Whys) {
  return (
    <Raise
      e={e}
      chosen={slot.chosen}
      count={slot.count}
      amount={slot.choice.amount ?? 1}
      each={slot.choice.repeat ? 2 : 1}
      allowed={picks.map((p) => p.id as Ability)}
      set={set}
      why={why}
    />
  );
}
function Asi({ slot, e, set, why }: { slot: Slot; e: Editing; set: (ids: string[]) => void } & Whys) {
  const isFeat = !!slot.chosen[0]?.startsWith('feat:');
  const [mode, setMode] = useState<'raise' | 'feat'>(isFeat ? 'feat' : 'raise');
  const feats = useMemo(() => {
    // the same prerequisite checks as an ordinary feat choice
    const as: Slot = {
      ...slot,
      choice: { ...slot.choice, kind: 'feat', from: 'general' },
      chosen: isFeat ? [slot.chosen[0].slice(5)] : [],
    };
    const general = picksFor(as, e.c, e.content, e.sheet);
    const rest = featPicks(e.content, undefined, e.sheet.level, () => undefined).filter(
      (f) => !general.some((g) => g.id === f.id) && !e.content.feats[f.id].category,
    );
    return [...general, ...rest].filter((f) => !/^ability-score-improvement/.test(f.id));
  }, [e.c, e.content]);
  const a = slot.chosen.filter((x) => !x.startsWith('feat:'));
  const feat = Object.keys(why).find((x) => x.startsWith('feat:'));
  return (
    <div class="stack tight">
      <Segmented
        label="Improve abilities or take a feat"
        value={mode}
        onSet={(m) => {
          setMode(m);
          if ((m === 'feat') !== isFeat && slot.chosen.length) set([]);
        }}
        options={[
          { id: 'raise', name: 'Improve abilities' },
          { id: 'feat', name: 'Take a feat' },
        ]}
      />
      {feat && mode === 'raise' && (
        <p class="soft">
          Your main ability is as high as it goes, so a feat helps more now:{' '}
          <b>{e.content.feats[feat.slice(5)]?.name}</b>. {why[feat]}.
        </p>
      )}
      {mode === 'raise' ? (
        <>
          <p class="soft">Raise two abilities by 1, or one by 2. Scores stop at 20.</p>
          <Raise e={e} chosen={a} count={2} amount={1} each={2} allowed={[...ABILITIES]} set={set} why={why} />
        </>
      ) : (
        <PickList
          picks={feats}
          chosen={isFeat ? [slot.chosen[0].slice(5)] : []}
          count={1}
          onChange={(ids) => set(ids.map((x) => `feat:${x}`))}
          label="Feats"
          why={feat ? { [feat.slice(5)]: why[feat] } : {}}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ability scores

const COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
const pointsSpent = (b: Partial<Record<Ability, number>>) => ABILITIES.reduce((n, a) => n + (COST[b[a] ?? 8] ?? 0), 0);
export function AbilityEditor({ e }: { e: Editing }) {
  const { method, base, rolls } = e.c.build.abilities;
  const cls = classInMind(e.c);
  const main = cls && e.content.classes[cls] ? abilityOrder(e.c, e.content)[0] : undefined;
  const save = (x: Partial<Character['build']['abilities']>) =>
    e.set((c) => setBuild(c, { abilities: { ...c.build.abilities, ...x } }));
  const pool = method === 'array' ? STANDARD : method === 'roll' ? (rolls ?? []) : [];
  const assign = (a: Ability, v: number | null) => {
    const next = { ...base };
    if (v === null) delete next[a];
    else {
      const have = pool.filter((x) => x === v).length;
      const users = ABILITIES.filter((x) => x !== a && base[x] === v);
      // taken: swap with whoever has it
      if (users.length >= have) {
        const other = users[0];
        if (base[a] === undefined) delete next[other];
        else next[other] = base[a];
      }
      next[a] = v;
    }
    save({ base: next });
  };
  const rollAll = () => {
    const got = ABILITIES.map(() => {
      const r = [1, 2, 3, 4]
        .map(() => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 6) + 1)
        .sort((x, y) => y - x);
      return r[0] + r[1] + r[2];
    }).sort((x, y) => y - x);
    save({ rolls: got, base: {} });
  };
  const suggest = () => save({ base: arrange(e.c, e.content, pool) });
  const spent = pointsSpent(base);
  return (
    <div class="stack">
      <Segmented
        label="How to set scores"
        value={method}
        onSet={(m) =>
          save({
            method: m,
            base:
              m === 'points'
                ? Object.fromEntries(ABILITIES.map((a) => [a, Math.min(15, Math.max(8, base[a] ?? 8))]))
                : m === 'manual'
                  ? Object.fromEntries(ABILITIES.map((a) => [a, base[a] ?? 10]))
                  : {},
          })
        }
        options={[
          { id: 'array', name: 'Standard array' },
          { id: 'points', name: 'Point buy' },
          { id: 'roll', name: 'Roll' },
          { id: 'manual', name: 'Type them in' },
        ]}
      />
      <div class="row">
        {method === 'array' && <p class="soft grow">Give each ability one of 15, 14, 13, 12, 10 and 8.</p>}
        {method === 'points' && (
          <p class="grow">
            {27 - spent < 0 ? (
              <b class="danger">{spent - 27} points over</b>
            ) : (
              <>
                <b>{27 - spent}</b> of 27 points left
              </>
            )}
          </p>
        )}
        {method === 'roll' && (
          <>
            <button onClick={rollAll}>
              <Icon n="d20" />
              {rolls ? 'Roll again' : 'Roll 4d6, drop the lowest, six times'}
            </button>
            {rolls && (
              <p class="grow">
                You rolled <b>{rolls.join(', ')}</b>
              </p>
            )}
          </>
        )}
        {pool.length > 0 && main && <button onClick={suggest}>Suggest for {e.content.classes[cls!]?.name}</button>}
      </div>
      <div class="scroll">
        <table class="data abilitygrid">
          <thead>
            <tr>
              <th>Ability</th>
              <th>{pool.length ? 'Tap a number to assign it' : method === 'roll' ? '' : 'Base score'}</th>
              <th class="mid">{e.c.edition === '2014' ? 'Race and other' : 'Background and other'}</th>
              <th class="mid">Score</th>
              <th class="mid" data-tip="modifier">
                Modifier
              </th>
            </tr>
          </thead>
          <tbody>
            {ABILITIES.map((a) => {
              const total = e.sheet.scores[a].value;
              const v = base[a];
              const extra = total - (v ?? 10);
              // each number in the pool is one button; a repeated number is taken by one ability at a time
              const mineAt =
                v === undefined
                  ? -1
                  : pool.findIndex(
                      (x, i) =>
                        x === v &&
                        ABILITIES.filter((o) => base[o] === v).indexOf(a) ===
                          pool.slice(0, i).filter((y) => y === v).length,
                    );
              return (
                <tr key={a}>
                  <th scope="row">
                    <span data-tip={ABILITY_NAMES[a]}>{ABILITY_NAMES[a]}</span>
                    {main === a && <small class="block">main ability</small>}
                  </th>
                  <td>
                    {pool.length ? (
                      <div class="nums" role="group" aria-label={`${ABILITY_NAMES[a]} base score`}>
                        {pool.map((x, i) => {
                          const on = i === mineAt;
                          const owner = on
                            ? undefined
                            : ABILITIES.find(
                                (o) =>
                                  o !== a &&
                                  base[o] === x &&
                                  ABILITIES.filter((q) => base[q] === x).indexOf(o) ===
                                    pool.slice(0, i).filter((y) => y === x).length,
                              );
                          return (
                            <button
                              key={i}
                              aria-pressed={on}
                              class={owner ? 'taken' : ''}
                              aria-label={`${x}${owner ? `, now ${ABILITY_NAMES[owner]}. Swap` : ''}`}
                              data-tip={owner ? `Now on ${ABILITY_NAMES[owner]}. Tap to swap.` : undefined}
                              onClick={() => assign(a, on ? null : x)}
                            >
                              {x}
                            </button>
                          );
                        })}
                      </div>
                    ) : method === 'points' ? (
                      <div class="stepper">
                        <button
                          aria-label={`Lower ${ABILITY_NAMES[a]}`}
                          disabled={(v ?? 8) <= 8}
                          onClick={() => save({ base: { ...base, [a]: (v ?? 8) - 1 } })}
                        >
                          −
                        </button>
                        <b>{v ?? 8}</b>
                        <button
                          aria-label={`Raise ${ABILITY_NAMES[a]}`}
                          disabled={(v ?? 8) >= 15 || spent - COST[v ?? 8] + COST[(v ?? 8) + 1] > 27}
                          onClick={() => save({ base: { ...base, [a]: (v ?? 8) + 1 } })}
                        >
                          +
                        </button>
                        <small>{(v ?? 8) < 15 ? `next costs ${COST[(v ?? 8) + 1] - COST[v ?? 8]}` : 'highest'}</small>
                      </div>
                    ) : method === 'manual' ? (
                      <NumberInput
                        value={v ?? 10}
                        min={1}
                        max={30}
                        label={`${ABILITY_NAMES[a]} base score`}
                        onSet={(n) => save({ base: { ...base, [a]: n } })}
                      />
                    ) : (
                      <span class="soft">Roll first</span>
                    )}
                  </td>
                  <td
                    class="mid"
                    data-l="other"
                    data-tip={
                      e.sheet.scores[a].parts
                        .slice(1)
                        .map((p) => `${p.label} ${typeof p.value === 'number' ? signed(p.value) : p.value}`)
                        .join(', ') || undefined
                    }
                  >
                    {extra ? signed(extra) : '–'}
                  </td>
                  <td class="mid" data-l="score">
                    <b>{v === undefined ? '–' : total}</b>
                  </td>
                  <td class="mid" data-l="modifier">
                    <output class="bigmod">{v === undefined ? '–' : signed(mod(total))}</output>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- hit points by level

export function HpEditor({ e }: { e: Editing }) {
  const levels = e.c.build.levels;
  if (levels.length < 2) return null;
  const set = (i: number, hp: 'avg' | number) =>
    e.set((c) => setBuild(c, { levels: c.build.levels.map((l, j) => (j === i ? { ...l, hp } : l)) }));
  return (
    <details>
      <summary>Hit points at each level</summary>
      <div class="stack tight">
        <p class="soft">
          Level 1 gives the full die. After that, take the average or type what you rolled. Constitution is added on
          top.
        </p>
        {levels.map((l, i) => {
          const d = e.content.classes[l.class]?.hitDie ?? 8;
          return (
            <div class="row" key={i}>
              <b style={{ width: '10rem' }}>
                {i + 1}. {e.content.classes[l.class]?.name ?? l.class}
              </b>
              {i === 0 ? (
                <span>{hpForLevel('max', d)}</span>
              ) : (
                <>
                  <NumberInput
                    label={`Hit points at level ${i + 1}`}
                    min={1}
                    max={d}
                    value={hpForLevel(l.hp, d)}
                    onSet={(n) => set(i, n)}
                  />
                  <button class="quiet" disabled={l.hp === 'avg'} onClick={() => set(i, 'avg')}>
                    {l.hp === 'avg' ? 'Average' : 'Use average'}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- spells

export const levelName = (n: number) => (n ? `Level ${n}` : 'Cantrips');
const spellLine = (s: Spell) =>
  [
    s.level ? `Level ${s.level} ${s.school.toLowerCase()}` : `${s.school} cantrip`,
    s.time,
    s.range,
    s.concentration && 'concentration',
    s.ritual && 'ritual',
  ]
    .filter(Boolean)
    .join(' · ');
export function SpellText({ s }: { s: Spell }) {
  return (
    <div class="stack tight">
      <p class="soft">{spellLine(s)}</p>
      <table class="parts aside">
        <tbody>
          <tr>
            <th scope="row">Components</th>
            <td>
              {s.components}
              {s.material && ` (${s.material.replace(/\.$/, '')})`}
            </td>
          </tr>
          <tr>
            <th scope="row">Duration</th>
            <td>{s.duration}</td>
          </tr>
        </tbody>
      </table>
      <Prose text={s.text} />
      {s.higher && (
        <>
          <h4>At higher levels</h4>
          <Prose text={s.higher} />
        </>
      )}
      {s.source && <small>{s.source}</small>}
    </div>
  );
}
/** Spells a character has without choosing them: read one by its name, as in the lists they pick from. */
export function AlwaysReady({ sheet, content }: { sheet: Sheet; content: Content }) {
  const [open, setOpen] = useState<Spell>();
  const rows = sheet.granted
    .map((g) => ({ ...g, s: content.spells[g.spell] as Spell | undefined }))
    .sort((a, b) => (a.s?.level ?? 99) - (b.s?.level ?? 99) || a.spell.localeCompare(b.spell));
  return (
    <div class="spells">
      {rows.map(({ spell, s, source, note }) => {
        const from = `From ${source}${note ? `, ${note}` : ''}`;
        return (
          <div class="spell" key={spell}>
            {s ? (
              <button class="rowname" onClick={() => setOpen(s)}>
                <b>{s.name}</b>
                <small>{spellLine(s)}</small>
                <small>{from}</small>
              </button>
            ) : (
              <span class="rowname">
                <b>{spellTitle(spell)}</b>
                <small>{from}. Its text isn’t in the library.</small>
              </span>
            )}
          </div>
        );
      })}
      {open && (
        <Dialog title={open.name} onClose={() => setOpen(undefined)}>
          <SpellText s={open} />
        </Dialog>
      )}
    </div>
  );
}
const bookSize = (k: Caster) => 4 + 2 * k.classLevel;

/** Learn and prepare spells for one class, by that class's own method. */
export function SpellPicker({ k, e, start = 'all' }: { k: Caster; e: Editing; start?: 'all' | 'mine' }) {
  const { content, c, sheet } = e;
  const mine = c.spells[k.id] ?? { known: [], prepared: [] };
  const n = tally(c, k, sheet, content);
  const free = k.limit?.free ?? 0;
  // once the picks from any school are used, only the class's own schools are left to choose from
  const spent = !!k.limit && n.others.length >= free;
  const wrong = new Set(
    misfits(c, sheet, content)
      .filter((m) => m.where === k.id)
      .flatMap((m) => m.spells),
  );
  const dm = useApp().me.role === 'dm';
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [only, setOnly] = useState<string>(start);
  const [open, setOpen] = useState<Spell | null>(null);
  const granted = new Set(sheet.granted.map((g) => g.spell));
  const list = useMemo(
    () =>
      Object.values(content.spells)
        .filter(
          (s) =>
            (only === 'any'
              ? s.level <= k.maxSpellLevel && (s.level > 0 || k.cantrips > 0)
              : !barred(s, k) && (!spent || inSchool(s, k))) ||
            mine.known.includes(s.id) ||
            mine.prepared.includes(s.id),
        )
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
    [content, sheet, k.maxSpellLevel, k.cantrips, only, spent],
  );
  const help = useHelp('picks');
  const sug = useMemo(() => (help ? spellsFor(k, c, content, sheet) : null), [help, c, content, sheet, k]);
  const has = (s: Spell) => mine.known.includes(s.id) || mine.prepared.includes(s.id);
  const shown = list.filter(
    (s) =>
      (!q || s.name.toLowerCase().includes(q.toLowerCase())) &&
      (level === '' || s.level === Number(level)) &&
      (only === 'all' ||
        only === 'any' ||
        (only === 'mine'
          ? has(s) || granted.has(s.id)
          : only === 'added'
            ? !!learnable(s, k)
            : only === 'school'
              ? s.level > 0 && inSchool(s, k)
              : only === 'ritual'
                ? s.ritual
                : only === 'conc'
                  ? s.concentration
                  : !s.concentration)),
  );
  const put = (f: (s: { known: string[]; prepared: string[] }) => { known: string[]; prepared: string[] }) =>
    e.set((x) => ({ ...x, spells: { ...x.spells, [k.id]: f(x.spells[k.id] ?? { known: [], prepared: [] }) } }));
  const flip = (l: string[], id: string) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  /** outside the rules, so it needs the DM's word */
  const beyond = (id: string) => {
    const s = content.spells[id];
    return !!s && (!!barred(s, k) || (spent && !inSchool(s, k)));
  };
  /** Changes a pick. One the DM allows is noted as such, and forgotten together with the spell. */
  const change = (id: string, f: (s: { known: string[]; prepared: string[] }) => typeof s) =>
    e.set((x) => {
      const was = x.spells[k.id] ?? { known: [], prepared: [] };
      const now = f(was);
      const had = was.known.includes(id) || was.prepared.includes(id);
      const holds = now.known.includes(id) || now.prepared.includes(id);
      const next = { ...x, spells: { ...x.spells, [k.id]: now } };
      if (had && !holds) return x.allowed ? allow(next, k.id, id, false) : next;
      return !had && holds && beyond(id) ? allow(next, k.id, id) : next;
    });
  const known = (id: string) =>
    change(id, (s) => {
      const on = s.known.includes(id);
      return { known: flip(s.known, id), prepared: on ? s.prepared.filter((x) => x !== id) : s.prepared };
    });
  const prepare = (id: string) => change(id, (s) => ({ ...s, prepared: flip(s.prepared, id) }));
  const drop = (id: string) =>
    change(id, (s) => ({ known: s.known.filter((x) => x !== id), prepared: s.prepared.filter((x) => x !== id) }));
  const count = (label: string, now: number, max: number) => (
    <span class={now > max ? 'danger' : ''}>
      <b>{now}</b> of {max} {label}
    </span>
  );
  const top = shown.slice(0, 400);
  // the first level there is still something to choose from
  const firstOpen = k.cantrips > n.cantrips ? 0 : n.spells < k.count ? 1 : -1;
  const row = (s: Spell, because?: string) => {
    const auto = granted.has(s.id) && !has(s);
    const on = mine.known.includes(s.id);
    const ready = mine.prepared.includes(s.id);
    const full = isFree(s.id, k, sheet, content)
      ? false
      : s.level === 0
        ? n.cantrips >= k.cantrips
        : n.spells >= k.count;
    const ruled = isAllowed(c, k.id, s.id);
    const outside = !!k.limit && s.level > 0 && !inSchool(s, k);
    const why = learnable(s, k);
    return (
      <div class="spell">
        <button class="rowname" onClick={() => setOpen(s)}>
          <b>{s.name}</b>
          <small>
            {spellLine(s)}
            {why === undefined
              ? ' · not on your list'
              : why && (
                  <>
                    {' '}
                    · <span class="added">added by {why}</span>
                  </>
                )}
          </small>
          {because && <small class="sug">{because}</small>}
          {outside && !ruled && !wrong.has(s.id) && (
            <small class="added">{has(s) ? 'Your pick from any school' : 'Uses a pick from any school'}</small>
          )}
          {ruled && <small class="added">House rule: your DM allows it</small>}
          {wrong.has(s.id) && <small class="danger">{barred(s, k) ? 'Doesn’t fit' : 'From another school'}</small>}
        </button>
        <div class="row tight">
          {auto ? (
            <small>Always ready</small>
          ) : s.level === 0 || k.mode === 'known' ? (
            <button
              class="chip"
              aria-pressed={on}
              aria-label={`${on ? 'Forget' : 'Learn'} ${s.name}`}
              disabled={!on && full}
              onClick={() => known(s.id)}
            >
              {on ? (
                <>
                  <Icon n="check" />
                  Known
                </>
              ) : (
                'Learn'
              )}
            </button>
          ) : (
            <>
              {k.mode === 'spellbook' && (
                <button
                  class="chip"
                  aria-pressed={on}
                  aria-label={`${on ? 'Remove from' : 'Add to'} spellbook: ${s.name}`}
                  onClick={() => known(s.id)}
                >
                  {on ? 'In book' : 'Add'}
                </button>
              )}
              {(k.mode === 'prepared' || on) && (
                <button
                  class="chip"
                  aria-pressed={ready}
                  aria-label={`${ready ? 'Unprepare' : 'Prepare'} ${s.name}`}
                  disabled={!ready && full}
                  onClick={() => prepare(s.id)}
                >
                  {ready ? (
                    <>
                      <Icon n="check" />
                      Ready
                    </>
                  ) : (
                    'Prepare'
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };
  return (
    <section class="stack tight">
      <div class="row" aria-live="polite" style={{ gap: '.3rem 1.4rem' }}>
        {k.cantrips > 0 && count('cantrips', n.cantrips, k.cantrips)}
        {k.mode === 'spellbook' && (
          <span>
            <b>{n.book}</b> in spellbook ({bookSize(k)} from levels, plus any you copy)
          </span>
        )}
        {count(k.mode === 'known' ? 'spells known' : 'prepared', n.spells, k.count)}
        {k.limit && count('from any school', n.others.length, free)}
      </div>
      {k.limit && (
        <p class="soft">
          Your spells must be {schoolsOf(k)}
          {free > 0 && `, except ${free} from any school`}.{' '}
          {spent && only !== 'any' && 'The list now shows only those schools. '}
          Cantrips can be any on your list.
        </p>
      )}
      {wrong.size > 0 && (
        <section class="stack tight" aria-label="Spells to look at again">
          <h3>Look at these again</h3>
          {k.limit && n.others.length > free && (
            <p class="soft">
              {free > 0 ? `You can keep ${free} of the ones from other schools.` : 'None may be from another school.'}
            </p>
          )}
          <ul>
            {[...wrong].map((id) => (
              <li key={id}>
                <Again
                  name={content.spells[id]?.name ?? spellTitle(id)}
                  why={
                    content.spells[id]
                      ? barred(content.spells[id], k) || `${content.spells[id].school.toLowerCase()} spell`
                      : 'no longer in the library'
                  }
                  drop={() => drop(id)}
                  keep={() => e.set((x) => allow(x, k.id, id))}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {sug && sug.ids.length > 0 && (
        <section class="sugs stack tight" aria-label="Suggested spells">
          <div class="row between">
            <h3>Suggested for you</h3>
            <button
              onClick={() => put(() => ({ known: sug.known, prepared: sug.prepared }))}
              aria-label={`Pick all ${sug.ids.length} suggested spells for me`}
            >
              {sug.ids.length === 1 ? 'Pick it for me' : `Pick all ${sug.ids.length} for me`}
            </button>
          </div>
          <ul>
            {sug.ids.slice(0, 6).map((id) => (
              <li key={id}>{row(content.spells[id], sug.why[id])}</li>
            ))}
          </ul>
          {sug.ids.length > 6 && (
            <p class="soft">
              Then{' '}
              {sug.ids
                .slice(6)
                .map((id) => content.spells[id].name)
                .join(', ')}
              .
            </p>
          )}
        </section>
      )}
      <div class="filters">
        <input
          type="search"
          placeholder="Search spells"
          aria-label="Search spells"
          value={q}
          onInput={(ev) => setQ(ev.currentTarget.value)}
        />
        <select aria-label="Spell level" value={level} onChange={(ev) => setLevel(ev.currentTarget.value)}>
          <option value="">All levels</option>
          {Array.from({ length: k.maxSpellLevel + 1 }, (_, i) =>
            i || k.cantrips ? (
              <option key={i} value={i}>
                {levelName(i)}
              </option>
            ) : null,
          )}
        </select>
        <select aria-label="Show" value={only} onChange={(ev) => setOnly(ev.currentTarget.value)}>
          <option value="all">All spells</option>
          {(Object.keys(k.extra).length > 0 || k.lists.length > 0) && <option value="added">Added by features</option>}
          {k.limit && <option value="school">Only {schoolsOf(k)}</option>}
          <option value="mine">Mine</option>
          <option value="ritual">Rituals</option>
          <option value="conc">Concentration</option>
          <option value="free">No concentration</option>
          <option value="any">Beyond the rules</option>
        </select>
      </div>
      {only === 'any' && (
        <Note>
          This also shows spells the rules don’t give you. Pick one only if your DM agrees: it’s marked as a house rule.
        </Note>
      )}
      {k.missing.length > 0 && (
        <Note>
          <b>{k.missing.map((m) => spellTitle(m.id)).join(', ')}</b> {k.missing.length === 1 ? 'is' : 'are'} also on
          your list ({[...new Set(k.missing.map((m) => m.source))].join(', ')}), but not in the library yet.{' '}
          {dm ? (
            <a href="#/workshop/import">Import {k.missing.length === 1 ? 'it' : 'them'}</a>
          ) : (
            `Ask your DM to import ${k.missing.length === 1 ? 'it' : 'them'}.`
          )}
        </Note>
      )}
      {!list.length && (
        <Note>
          The library has no spells marked for this class. Choose “Beyond the rules” above to pick by hand, or import
          some.
        </Note>
      )}
      {[...new Set(top.map((s) => s.level))].map((l) => {
        const here = top.filter((s) => s.level === l);
        const got = here.filter(has).length;
        const ul = (
          <ul>
            {here.map((s) => (
              <li key={s.id}>{row(s)}</li>
            ))}
          </ul>
        );
        // someone who searches wants to see what was found; a long list starts folded
        return q || level !== '' || top.length <= 30 ? (
          <section key={l}>
            <h4 style={{ margin: '1rem 0 .3rem' }}>{levelName(l)}</h4>
            {ul}
          </section>
        ) : (
          <Fold
            key={`${l} ${only}`}
            id={`learn ${k.id} ${l}`}
            class="spellfold"
            open={l === firstOpen}
            title={<h4>{levelName(l)}</h4>}
            note={
              <small>
                {got > 0 && <b>{got} chosen, </b>}
                {here.length} to choose from
              </small>
            }
          >
            {ul}
          </Fold>
        );
      })}
      {list.length > 0 && !shown.length && <Note>No spells match those filters.</Note>}
      {open && (
        <Dialog title={open.name} onClose={() => setOpen(null)}>
          <SpellText s={open} />
        </Dialog>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- what is still undecided

export type Step = 'class' | 'species' | 'background' | 'abilities' | 'spells' | 'equipment' | 'review';
export function todo(c: Character, sheet: Sheet, content: Content): { step: Step; text: string }[] {
  const out: { step: Step; text: string }[] = [];
  const b = c.build;
  if (!b.species) out.push({ step: 'species', text: c.edition === '2014' ? 'Choose a race' : 'Choose a species' });
  else {
    const s = content.species[b.species];
    const subs = Object.values(content.subspecies).filter((x) => x.speciesId === b.species);
    if (subs.length && !b.subspecies && !s?.subspeciesOptional)
      out.push({ step: 'species', text: `Choose a ${(s?.subspeciesLabel ?? 'subrace').toLowerCase()}` });
  }
  const unset = ABILITIES.filter((a) => b.abilities.base[a] === undefined);
  if (unset.length)
    out.push({
      step: 'abilities',
      text: unset.length === 6 ? 'Set your ability scores' : `Set ${unset.map((a) => ABILITY_NAMES[a]).join(', ')}`,
    });
  if (!b.background) out.push({ step: 'background', text: 'Choose a background' });
  if (!b.levels.length) out.push({ step: 'class', text: 'Choose a class' });
  for (const g of ['species', 'background', 'class'] as const)
    for (const s of sheet.slotsToFill)
      if (s.group === g) out.push({ step: g, text: `${s.choice.label} (${s.source})` });
  for (const k of sheet.casters) {
    const n = tally(c, k, sheet, content);
    const some = (l: (s: Spell) => boolean) =>
      Object.values(content.spells).some((s) => learnable(s, k) !== undefined && l(s));
    const need = (now: number, max: number, what: string) => {
      if (now < max) out.push({ step: 'spells', text: `${k.name}: ${max - now} more ${what}` });
    };
    if (some((s) => s.level === 0))
      need(n.cantrips, k.cantrips, k.cantrips - n.cantrips === 1 ? 'cantrip' : 'cantrips');
    if (!some((s) => s.level > 0)) continue;
    if (k.mode === 'spellbook') need(n.book, bookSize(k), 'spells in the book');
    need(n.spells, k.count, k.mode === 'known' ? 'spells to learn' : 'spells to prepare');
  }
  return out;
}
