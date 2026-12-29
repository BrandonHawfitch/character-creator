/** One level at a time: class, hit points, only what's new, then before and after. */
import { useMemo, useState } from 'preact/hooks';
import { fillChoices, fillSpells } from '../../shared/assist/suggest.ts';
import { compute, hpForLevel, levelDown, levelUp, prune, signed } from '../../shared/engine.ts';
import { evalBool } from '../../shared/formula.ts';
import { tally } from '../../shared/picked.ts';
import { ABILITIES, ABILITY_NAMES, type Character, type Sheet } from '../../shared/types.ts';
import { ChoiceBox, SpellPicker, type Editing } from '../choices.tsx';
import { useHelp } from '../help.tsx';
import {
  Confirm,
  Field,
  go,
  hue,
  Icon,
  Note,
  NumberInput,
  Prose,
  Segmented,
  useApp,
  useChar,
  useTitle,
} from '../ui.tsx';

export function LevelPage() {
  const { c, content, sheet, update } = useChar();
  const { say } = useApp();
  const help = useHelp('picks');
  const [cls, setCls] = useState(c.build.levels.at(-1)?.class ?? '');
  const [adding, setAdding] = useState(false);
  const [hpMode, setHpMode] = useState<'avg' | 'roll'>('avg');
  const [hp, setHp] = useState<number | null>(null);
  const [draft, setDraft] = useState<Character>(c);
  const [undoing, setUndoing] = useState(false);
  useTitle(`Level up: ${c.name}`);
  const die = content.classes[cls]?.hitDie ?? 8;
  const rolled = hpMode === 'avg' ? ('avg' as const) : (hp ?? hpForLevel('avg', die));
  // the draft keeps the choices made on this page; the level itself is always the one shown above
  const next = useMemo(
    () =>
      cls && c.build.levels.length < 20
        ? prune(levelUp({ ...draft, build: { ...draft.build, levels: c.build.levels } }, cls, rolled), content)
        : c,
    [draft, cls, rolled, c, content],
  );
  const after = useMemo(() => compute(next, content), [next, content]);
  const e: Editing = { c: next, content, sheet: after, set: (f) => setDraft(prune(f(next), content)) };
  const isNew = (s: Sheet['allSlots'][number]) => {
    const old = sheet.allSlots.find((x) => x.key === s.key);
    return !old || s.count > old.count || !old.complete;
  };
  const slots = after.allSlots.filter(isNew);
  const had = new Set(sheet.features.map((f) => f.key));
  const gained = after.features.filter((f) => !had.has(f.key));
  const caster = after.casters.find((k) => k.id === cls);
  const before = sheet.casters.find((k) => k.id === cls);
  const spellsChanged =
    caster &&
    (!before ||
      caster.count !== before.count ||
      caster.cantrips !== before.cantrips ||
      caster.maxSpellLevel !== before.maxSpellLevel ||
      caster.mode === 'spellbook');
  const env = {
    vars: {
      ...Object.fromEntries(
        ABILITIES.flatMap((a) => [
          [a, sheet.mods[a]],
          [`${a}Score`, sheet.scores[a].value],
        ]),
      ),
      prof: sheet.prof,
      level: sheet.level,
      classLevel: 0,
      armor: 'none',
      shield: false,
      speed: 30,
      class: '',
    },
    fns: { level: () => 0, has: () => false, active: () => false },
  };
  const meets = (id: string) => {
    const p = content.classes[id]?.multiclass?.prereq;
    try {
      return !p || evalBool(p, env);
    } catch {
      return true;
    }
  };
  const others = Object.values(content.classes)
    .filter((k) => !sheet.classes.some((x) => x.id === k.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  // multiclassing out needs the current classes' minimums too
  const leaving = sheet.classes.filter((k) => !meets(k.id));
  const rows: [string, string | number, string | number][] = (
    [
      ['Level', sheet.level, after.level],
      ['Hit points', sheet.hp.value, after.hp.value],
      ['Armor Class', sheet.ac.value, after.ac.value],
      ['Proficiency', signed(sheet.prof), signed(after.prof)],
      ['Attacks per action', sheet.attacksPerAction, after.attacksPerAction],
      ['Speed', sheet.speed.value, after.speed.value],
      ...ABILITIES.map(
        (a) => [ABILITY_NAMES[a], sheet.scores[a].value, after.scores[a].value] as [string, number, number],
      ),
      ...after.casters.flatMap((k) => {
        const o = sheet.casters.find((x) => x.id === k.id);
        return [
          [`${k.name} save DC`, o?.dc.value ?? '–', k.dc.value],
          [`${k.name} cantrips`, o?.cantrips ?? 0, k.cantrips],
          [`${k.name} spells ${k.mode === 'known' ? 'known' : 'prepared'}`, o?.count ?? 0, k.count],
        ] as [string, string | number, number][];
      }),
      ...after.slots.map((n, i) => [`Level ${i + 1} slots`, sheet.slots[i], n] as [string, number, number]),
      [
        'Pact slots',
        sheet.pact ? `${sheet.pact.count} × level ${sheet.pact.level}` : 0,
        after.pact ? `${after.pact.count} × level ${after.pact.level}` : 0,
      ],
      ...after.resources.map(
        (r) => [r.name, sheet.resources.find((x) => x.id === r.id)?.max ?? 0, r.max] as [string, number, number],
      ),
    ] as [string, string | number, string | number][]
  ).filter(([, a, b]) => a !== b);
  const left = slots.filter((s) => !s.complete);
  const n = caster ? tally(next, caster, after, content) : null;
  const spellsLeft = caster && n ? Math.max(0, caster.cantrips - n.cantrips) + Math.max(0, caster.count - n.spells) : 0;
  const apply = () => {
    update((x) => ({ ...x, build: next.build, spells: next.spells }));
    say(`${c.name || 'Your character'} is now level ${after.level}.`);
    go(`#/c/${c.id}/play`);
  };
  const last = c.build.levels.at(-1);
  if (!c.build.levels.length)
    return (
      <Note>
        {c.name || 'This character'} has no class yet. <a href={`#/c/${c.id}/build/class`}>Choose a class first</a>, and
        a level with it.
      </Note>
    );
  return (
    <div class="stack" style={{ maxWidth: '54rem' }}>
      <div class="row between">
        <h1>{sheet.level < 20 ? `Level ${sheet.level + 1}` : 'Level 20'}</h1>
        <a class="btn quiet" href={`#/c/${c.id}/play`}>
          Back to the sheet
        </a>
      </div>
      {sheet.level < 20 ? (
        <>
          <section class="panel stack">
            <h2>Class</h2>
            <div class="classgrid">
              {sheet.classes.map((k) => (
                <button
                  key={k.id}
                  class="classcard"
                  style={hue(k.id)}
                  aria-pressed={cls === k.id}
                  onClick={() => {
                    setCls(k.id);
                    setHp(null);
                  }}
                >
                  <b>{k.name}</b>
                  <small>
                    {k.level} to {k.level + 1}
                  </small>
                </button>
              ))}
              {cls && !sheet.classes.some((k) => k.id === cls) && (
                <button class="classcard" style={hue(cls)} aria-pressed>
                  <b>{content.classes[cls].name}</b>
                  <small>new, level 1</small>
                </button>
              )}
            </div>
            {!adding ? (
              <button class="quiet" style={{ justifySelf: 'start' }} onClick={() => setAdding(true)}>
                <Icon n="plus" />
                Take a level in another class
              </button>
            ) : (
              <>
                {leaving.length > 0 && (
                  <Note bad>
                    By the rules, leaving {leaving.map((k) => k.name).join(' and ')} needs{' '}
                    {leaving.map((k) => content.classes[k.id].multiclass?.prereqText).join(' and ')}.
                  </Note>
                )}
                <div class="chips" role="group" aria-label="New class">
                  {others.map((k) => {
                    const ok = meets(k.id);
                    return (
                      <button
                        key={k.id}
                        class="chip"
                        aria-pressed={cls === k.id}
                        onClick={() => {
                          setCls(k.id);
                          setHp(null);
                        }}
                      >
                        {k.name}
                        {!ok && <small> needs {k.multiclass?.prereqText}</small>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            {cls && !sheet.classes.some((k) => k.id === cls) && !meets(cls) && (
              <Note bad>
                {content.classes[cls].name} needs {content.classes[cls].multiclass?.prereqText}. You can still take it
                if your DM agrees.
              </Note>
            )}
          </section>
          <section class="panel stack">
            <h2>Hit points</h2>
            <Segmented
              label="How to gain hit points"
              value={hpMode}
              onSet={setHpMode}
              options={[
                { id: 'avg', name: `Average (${hpForLevel('avg', die)})` },
                { id: 'roll', name: `Roll a d${die}` },
              ]}
            />
            {hpMode === 'roll' && (
              <div class="row">
                <RollHp die={die} onRoll={setHp} />
                <Field label="Result">
                  <NumberInput value={hp ?? hpForLevel('avg', die)} min={1} max={die} onSet={setHp} />
                </Field>
              </div>
            )}
            <p class="soft">Constitution adds {signed(after.mods.con)}.</p>
          </section>
          {gained.length > 0 && (
            <section class="panel">
              <h2>You gain</h2>
              {gained.map((f, i) => (
                <details class="feature" key={`${f.key}${i}`} open={gained.length < 3}>
                  <summary>
                    {f.feature.name}
                    {f.note && <b> {f.note}</b>}
                    <small>{f.source}</small>
                  </summary>
                  <Prose text={f.feature.text || 'No description.'} />
                </details>
              ))}
            </section>
          )}
          {help && left.length + spellsLeft > 0 && (
            <div class="fillin">
              <span class="grow">
                Not sure? Everything new can be filled in with good picks. You see them all before you level up.
              </span>
              <button
                class="primary"
                onClick={() => {
                  const keys = new Set(sheet.slotsToFill.map((s) => s.key));
                  const filled = fillChoices(
                    next,
                    content,
                    (s) => !keys.has(s.key) || slots.some((x) => x.key === s.key),
                  );
                  setDraft(caster ? fillSpells(filled, content, cls) : filled);
                }}
              >
                Fill in for me
              </button>
            </div>
          )}
          {slots.length > 0 && (
            <section class="panel stack">
              <h2>Choose</h2>
              {slots.map((s) => (
                <ChoiceBox key={s.key} slot={s} e={e} />
              ))}
            </section>
          )}
          {spellsChanged && (
            <section class="panel stack">
              <h2>{caster!.name} spells</h2>
              <SpellPicker k={caster!} e={e} />
            </section>
          )}
          <section class="panel">
            <h2>Before and after</h2>
            <table class="parts">
              <thead>
                <tr>
                  <th scope="col">
                    <span class="sr">Value</span>
                  </th>
                  <td>Now</td>
                  <td>Level {after.level}</td>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, a, b]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td style={{ fontWeight: 400 }}>{a}</td>
                    <td>{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <div class="row">
            <button class="primary" onClick={apply}>
              <Icon n="up" />
              Reach level {after.level}
            </button>
            {left.length + spellsLeft > 0 && (
              <small>{left.length + spellsLeft} still to choose. You can also decide later from the sheet.</small>
            )}
          </div>
        </>
      ) : (
        <Note>Level 20 is as high as it goes.</Note>
      )}
      {sheet.level > 1 && last && (
        <section class="panel row between">
          <p>Your last level was {content.classes[last.class]?.name ?? last.class}.</p>
          <button class="danger" onClick={() => setUndoing(true)}>
            Remove level {sheet.level}
          </button>
        </section>
      )}
      {undoing && (
        <Confirm
          title={`Remove level ${sheet.level}?`}
          yes="Remove level"
          onClose={() => setUndoing(false)}
          onYes={() => {
            update((x) => levelDown(x, content));
            say(`Back to level ${sheet.level - 1}.`);
            go(`#/c/${c.id}/play`);
          }}
        >
          <p>
            This also forgets the choices that came with it. Undo on the sheet brings it back until you close the page.
          </p>
        </Confirm>
      )}
    </div>
  );
}
function RollHp({ die, onRoll }: { die: number; onRoll: (n: number) => void }) {
  const { dice } = useApp();
  return (
    <button onClick={() => onRoll(dice(`1d${die}`, 'Hit points').total)}>
      <Icon n="d20" />
      Roll d{die}
    </button>
  );
}
