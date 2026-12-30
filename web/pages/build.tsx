/** Guided creation: any step, any order. Everything saves as you go. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ClassTable } from '../classtable.tsx';
import { backgroundsFor, classesFor, gearFor, ideaOf, speciesFor, subspeciesFor } from '../../shared/assist/suggest.ts';
import { lacks, signed } from '../../shared/engine.ts';
import { gearComplete, gearGroups, gearTaken, returnGear, takeGear, takenAt, type Taken } from '../../shared/gear.ts';
import { ABILITY_NAMES, type GearOption, type Item, SKILLS } from '../../shared/types.ts';
import {
  AbilityEditor,
  ChoiceBox,
  HpEditor,
  setBuild,
  SpellPicker,
  tidy,
  todo,
  type Editing,
  type Step,
} from '../choices.tsx';
import {
  Confirm,
  Dialog,
  Edition_,
  Field,
  go,
  hue,
  Icon,
  Note,
  PickList,
  Prose,
  Suggested,
  useApp,
  useChar,
  useTitle,
} from '../ui.tsx';
import { CheckPicks } from '../check.tsx';
import { useHelp } from '../help.tsx';
import { SheetCheck } from '../sheetfile.tsx';
import { FillIn, Idea, Rearrange } from '../suggest.tsx';
import { AboutItem, ItemBrowser, ItemFacts } from '../gear.tsx';
import { Inventory } from './items/index.tsx';

export const STEPS: Step[] = ['species', 'abilities', 'background', 'class', 'spells', 'equipment', 'review'];

export function Builder({ step }: { step: Step }) {
  const { c, content, sheet, update } = useChar();
  const set: Editing['set'] = (f) => update(tidy(content, f));
  const e: Editing = { c, content, sheet, set };
  const left = todo(c, sheet, content);
  const race = c.edition === '2014' ? 'Race' : 'Species';
  const names: Record<Step, string> = {
    class: 'Class',
    species: race,
    background: 'Background',
    abilities: 'Abilities',
    spells: 'Spells',
    equipment: 'Equipment',
    review: 'Review',
  };
  const steps = STEPS.filter((s) => s !== 'spells' || sheet.casters.length || !c.build.levels.length);
  const i = Math.max(0, steps.indexOf(step));
  const now = steps[i];
  useTitle(`${names[now]}: ${c.name || 'New character'}`);
  const to = (s: Step) => {
    go(`#/c/${c.id}/build/${s}`);
    scrollTo(0, 0);
  };
  const count = (s: Step) => left.filter((x) => x.step === s).length;
  const gearDone = gearTaken(c);
  const bar = useRef<HTMLElement>(null);
  // on a phone the steps scroll sideways: keep the current one in view
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>('[aria-current]');
    if (el)
      bar.current!.scrollLeft =
        el.offsetLeft - bar.current!.offsetLeft - (bar.current!.clientWidth - el.offsetWidth) / 2;
  }, [now]);
  return (
    <div class="builder">
      <div class="who">
        <h1>{c.name || 'Unnamed'}</h1>
        <Edition_ e={c.edition} />
      </div>
      <nav class="steps" aria-label="Steps" ref={bar}>
        {steps.map((s) => {
          const n = count(s);
          const ok = s === 'review' ? !left.length : s === 'equipment' ? gearDone : !n;
          return (
            <a key={s} href={`#/c/${c.id}/build/${s}`} aria-current={s === now ? 'step' : undefined}>
              {ok && <Icon n="check" />}
              {names[s]}
              {n > 0 && (
                <span class="left" aria-label={`${n} to decide`}>
                  {n}
                </span>
              )}
            </a>
          );
        })}
      </nav>
      <CheckPicks c={c} sheet={sheet} content={content} here={now} />
      {now !== 'review' &&
        sheet.warnings.map((w) => (
          <Note bad key={w}>
            {w}
          </Note>
        ))}
      <div class="stack">
        {now === 'species' && <Idea e={e} />}
        {now !== 'review' && now !== 'spells' && <FillIn key={now} part={now} name={names[now].toLowerCase()} />}
        {now === 'class' && <ClassStep e={e} />}
        {now === 'species' && <SpeciesStep e={e} />}
        {now === 'background' && <BackgroundStep e={e} />}
        {now === 'abilities' && (
          <>
            <AbilityEditor e={e} />
            {c.edition === '2014' ? (
              <p class="soft">Bonuses from your race are included in the totals.</p>
            ) : (
              <p class="soft">
                Bonuses from your background are included in the totals. You place them in the next step.
              </p>
            )}
          </>
        )}
        {now === 'spells' &&
          (sheet.casters.length ? (
            sheet.casters.map((k) => (
              <div class="panel" key={k.id}>
                <h2>{k.name} spells</h2>
                <SpellPicker k={k} e={e} />
              </div>
            ))
          ) : (
            <Note>Choose a class first.</Note>
          ))}
        {now === 'equipment' && <EquipmentStep />}
        {now === 'review' && <Review e={e} left={left} names={names} />}
      </div>
      <div class="row between">
        {i > 0 ? (
          <button onClick={() => to(steps[i - 1])}>Back to {names[steps[i - 1]].toLowerCase()}</button>
        ) : (
          <span />
        )}
        {i < steps.length - 1 && (
          <button class="primary" onClick={() => to(steps[i + 1])}>
            Next: {names[steps[i + 1]].toLowerCase()}
          </button>
        )}
      </div>
    </div>
  );
}
const Choices = ({ e, group }: { e: Editing; group: 'class' | 'species' | 'background' }) => (
  <>
    {e.sheet.allSlots
      .filter((s) => s.group === group && !s.choice.given)
      .map((s) => (
        <ChoiceBox key={s.key} slot={s} e={e} />
      ))}
  </>
);
/** What comes with a choice, as its own list: grouped by level where that matters, each line opening to its text. */
function Traits({
  title,
  features,
}: {
  title: string;
  features: { id: string; name: string; text: string; level?: number }[];
}) {
  const levels = [...new Set(features.map((f) => f.level ?? 0))].sort((a, b) => a - b);
  if (!features.length) return null;
  return (
    <section class="gains">
      <h3>{title}</h3>
      {levels.map((l) => (
        <div class="gainlv" key={l}>
          {l > 0 && (
            <span class="lvbadge" aria-label={`Level ${l}`}>
              {l}
            </span>
          )}
          <div class="optlist">
            {features
              .filter((f) => (f.level ?? 0) === l)
              .map((f, i) => (
                <details key={`${f.id}${i}`}>
                  <summary>{f.name}</summary>
                  <Prose text={f.text || 'No description.'} />
                </details>
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function ClassStep({ e }: { e: Editing }) {
  const { c, content, sheet, set } = e;
  const ids = [...new Set(c.build.levels.map((l) => l.class))];
  const cls = content.classes[ids[0]];
  const help = useHelp('picks');
  const why = useMemo(() => (help && !cls ? classesFor(c, content) : {}), [help, cls, c, content]);
  const choose = (id: string) =>
    set((x) =>
      setBuild(x, {
        levels: Array.from({ length: Math.max(1, x.build.levels.length) }, (_, i) => ({
          class: id,
          hp: i ? ('avg' as const) : ('max' as const),
        })),
      }),
    );
  const setLevel = (n: number) =>
    set((x) =>
      setBuild(x, {
        levels: Array.from({ length: n }, (_, i) => x.build.levels[i] ?? { class: ids[0], hp: 'avg' as const }),
      }),
    );
  // all of them until one is chosen; after that they are out of the way of what the class asks
  const [picked] = useState(!!cls);
  const grid = (
    <div class="classgrid">
      {Object.values(content.classes)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((k) => (
          <button
            key={k.id}
            class="classcard"
            style={hue(k.id)}
            aria-pressed={ids[0] === k.id}
            onClick={() => ids[0] !== k.id && choose(k.id)}
          >
            <b>{k.name}</b>
            <small>
              {help ? ideaOf(k.id, content) : `d${k.hitDie} hit die${k.spellcasting ? ' · casts spells' : ''}`}
            </small>
            {k.id in why && <Suggested why={why[k.id]} />}
          </button>
        ))}
    </div>
  );
  return (
    <>
      <h2>What do they do?</h2>
      <Rearrange e={e} />
      {picked ? (
        <details class="otherclass">
          <summary>Choose another class</summary>
          {grid}
        </details>
      ) : (
        grid
      )}
      {cls && (
        <div class="panel stack">
          <h2>{cls.name}</h2>
          {cls.text && <Prose text={cls.text} />}
          <p>
            Saves: {cls.saves.map((a) => ABILITY_NAMES[a]).join(', ')}. Armor: {cls.armor.join(', ') || 'none'}.
            Weapons: {cls.weapons.map((w) => w.replace(/-/g, ' ')).join(', ')}.
          </p>
          {ids.length === 1 ? (
            <div style={{ maxWidth: '22rem' }}>
              <Field label="Starting level" hint="Ask your DM. Most new characters start at 1.">
                <select value={c.build.levels.length} onChange={(ev) => setLevel(Number(ev.currentTarget.value))}>
                  {Array.from({ length: 20 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : (
            <Note>
              This character has more than one class ({sheet.classes.map((k) => `${k.name} ${k.level}`).join(', ')}).
              Use Level up on the sheet to add or remove levels.
            </Note>
          )}
          <HpEditor e={e} />
          <Choices e={e} group="class" />
        </div>
      )}
      {cls && (
        <Traits
          title={`What your ${cls.name} has at level ${c.build.levels.length}`}
          features={sheet.features.filter((f) => f.group === 'class').map((f) => ({ ...f.feature, level: f.level }))}
        />
      )}
      {cls && (
        <details class="panel">
          <summary>The {cls.name} table, levels 1 to 20</summary>
          <ClassTable k={cls} level={c.build.levels.filter((l) => l.class === cls.id).length} />
        </details>
      )}
    </>
  );
}
function SpeciesStep({ e }: { e: Editing }) {
  const { c, content, set } = e;
  const help = useHelp('picks');
  const why = useMemo(() => (help ? speciesFor(c, content) : {}), [help, c, content]);
  const s = content.species[c.build.species ?? ''];
  const whySub = useMemo(() => (help && !s?.subspeciesOptional ? subspeciesFor(c, content) : {}), [help, c, content]);
  const subs = Object.values(content.subspecies)
    .filter((x) => x.speciesId === c.build.species)
    .sort((a, b) => a.name.localeCompare(b.name));
  const sub = content.subspecies[c.build.subspecies ?? ''];
  const race = c.edition === '2014' ? 'race' : 'species';
  const bonus = (a?: object) =>
    Object.entries(a ?? {})
      .map(([k, v]) => `${ABILITY_NAMES[k as 'str']} ${signed(v as number)}`)
      .join(', ');
  const about = (x: { text?: string; abilities?: object; features: { name: string }[] }) =>
    [bonus(x.abilities), x.text, x.features.length ? `Traits: ${x.features.map((f) => f.name).join(', ')}` : '']
      .filter(Boolean)
      .join('\n\n');
  return (
    <>
      <h2>Where do they come from?</h2>
      <PickList
        label={race}
        why={why}
        picks={Object.values(content.species)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((x) => ({ id: x.id, name: x.name, source: x.source, text: about(x) }))}
        chosen={s ? [s.id] : []}
        count={1}
        onChange={([id]) => set((x) => setBuild(x, { species: id, subspecies: undefined }))}
      />
      {s && (
        <div class="panel stack">
          <h2>{s.name}</h2>
          <p>
            {s.size}, {s.speed} feet
            {bonus(sub?.replacesAbilities ? undefined : s.abilities) && `. ${bonus(s.abilities)}`}
            {s.languages?.length ? `. Speaks ${s.languages.join(', ')}` : ''}.
          </p>
          {subs.length > 0 && (
            <section class="choice">
              <header>
                <h3>{s.subspeciesLabel ?? 'Subrace'}</h3>
                <span class={`state${sub || s.subspeciesOptional ? ' ok' : ''}`}>
                  {sub ? 'Done' : s.subspeciesOptional ? 'Optional' : 'Choose one'}
                </span>
              </header>
              <PickList
                label={s.subspeciesLabel ?? 'Subrace'}
                why={whySub}
                picks={subs.map((x) => ({ id: x.id, name: x.name, source: x.source, text: about(x) }))}
                chosen={sub ? [sub.id] : []}
                count={1}
                onChange={([id]) => set((x) => setBuild(x, { subspecies: id }))}
              />
            </section>
          )}
          <Choices e={e} group="species" />
        </div>
      )}
      {s && (
        <Traits
          title={`What being ${/^[aeiou]/i.test(s.name) ? 'an' : 'a'} ${sub?.name ?? s.name} gives you`}
          features={e.sheet.features.filter((f) => f.group === 'species').map((f) => f.feature)}
        />
      )}
    </>
  );
}
function BackgroundStep({ e }: { e: Editing }) {
  const { c, content, set } = e;
  const help = useHelp('picks');
  const why = useMemo(() => (help ? backgroundsFor(c, content, e.sheet) : {}), [help, c, content]);
  const b = content.backgrounds[c.build.background ?? ''];
  const about = (x: typeof b) =>
    [
      `Skills: ${x.skills.map((s) => SKILLS[s]?.name).join(', ') || 'your choice'}`,
      x.tools?.length ? `Tools: ${x.tools.join(', ')}` : '',
      x.abilityOptions ? `Raises: ${x.abilityOptions.map((a) => ABILITY_NAMES[a]).join(', ')}` : '',
      x.feat ? `Feat: ${content.feats[x.feat]?.name ?? x.feat}` : '',
      x.text,
    ]
      .filter(Boolean)
      .join('\n\n');
  return (
    <>
      <h2>What did they do before?</h2>
      <PickList
        label="Background"
        why={why}
        picks={Object.values(content.backgrounds)
          .sort((a, z) => a.name.localeCompare(z.name))
          .map((x) => ({ id: x.id, name: x.name, source: x.source, text: about(x) }))}
        chosen={b ? [b.id] : []}
        count={1}
        onChange={([id]) => set((x) => setBuild(x, { background: id }))}
      />
      {c.edition === '2014' && Object.keys(content.backgrounds).length < 2 && (
        <Note>The free 2014 rules include only one background. A DM can import or create more in the Workshop.</Note>
      )}
      {b && (
        <div class="panel stack">
          <h2>{b.name}</h2>
          <Prose text={about(b)} />
          <Choices e={e} group="background" />
        </div>
      )}
      {b && (
        <Traits
          title="What it gives you"
          features={e.sheet.features.filter((f) => f.group === 'background').map((f) => f.feature)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- equipment

function EquipmentStep() {
  const { c, content, update } = useChar();
  const { say } = useApp();
  const groups = gearGroups(c, content);
  const [taken, setTaken] = useState<Record<number, Taken>>({});
  const [ask, setAsk] = useState(false);
  const help = useHelp('picks');
  const good = useMemo(() => (help && !gearTaken(c) ? gearFor(c, content) : null), [help, c, content]);
  const g0 = c.build.gear;
  const names = (ids: string[]) =>
    ids
      .map((id) => c.inventory.find((e) => e.id === id))
      .filter(Boolean)
      .map((e) => `${e!.name ?? content.items[e!.item!]?.name ?? e!.item}${e!.qty > 1 ? ` × ${e!.qty}` : ''}`)
      .join(', ');
  const moved = g0 && (g0.class !== c.build.levels[0]?.class || g0.background !== c.build.background);
  const redo = () => {
    update((x) => returnGear(x, content));
    setTaken({});
    say('Starting equipment handed back. Choose again.');
  };
  if (gearTaken(c))
    return (
      <>
        {groups.length > 0 && (
          <section class="panel done stack tight">
            <div class="row between">
              <h2>
                <Icon n="check" />
                {g0 ? 'Starting equipment added' : 'This character already has equipment'}
              </h2>
              <button onClick={() => (g0 ? redo() : setAsk(true))}>
                {g0 ? 'Undo and choose again' : 'Choose starting equipment'}
              </button>
            </div>
            {g0 && (
              <p class="soft">
                {names(g0.ids) || 'No items'}
                {g0.gold ? `, ${g0.gold} gp` : ''}
              </p>
            )}
            {moved && (
              <Note bad>You’ve changed class or background since. Choose again to get the right equipment.</Note>
            )}
          </section>
        )}
        <Inventory />
        {ask && (
          <Confirm
            title="Choose starting equipment again?"
            yes="Hand it back"
            onClose={() => setAsk(false)}
            onYes={redo}
          >
            <p>
              The app has no record of which items were starting equipment, so everything that could have been is
              removed, including doubles. Other items stay. Coins stay too, so correct those by hand if they were
              doubled.
            </p>
          </Confirm>
        )}
      </>
    );
  if (!groups.length)
    return (
      <>
        {!c.build.levels.length ? (
          <Note>Choose a class first to see its starting equipment.</Note>
        ) : (
          <Note>This class and background list no starting equipment. Add items below.</Note>
        )}
        <Inventory />
      </>
    );
  const left = groups.filter((_, i) => !gearComplete([groups[i]], { 0: taken[i] })).length;
  return (
    <>
      <section class="panel stack">
        <div>
          <h2>Starting equipment</h2>
          <p class="soft">Pick one from each row, then add it all at once. You can undo it later.</p>
        </div>
        {groups.map((g, i) => {
          const t = takenAt(g, taken[i]);
          const one = g.choice.options.length === 1;
          return (
            <fieldset class="gearrow" key={i}>
              <legend>
                {one ? 'You get' : `Choice ${groups.slice(0, i + 1).filter((x) => x.choice.options.length > 1).length}`}{' '}
                <small>from {g.from}</small>
              </legend>
              <div class="gearopts">
                {g.choice.options.map((x, j) => (
                  <GearCard
                    key={j}
                    o={x}
                    name={`gear${i}`}
                    on={one || t.option === j}
                    why={!one && good?.taken[i]?.option === j ? good.why[i] : undefined}
                    onChoose={one ? undefined : () => setTaken({ ...taken, [i]: { option: j, picks: [] } })}
                    picks={t.option === j ? t.picks : []}
                    onPick={(at, n, id) => {
                      const picks = [...t.picks];
                      const row = [...(picks[at] ?? [])];
                      row[n] = id;
                      picks[at] = row;
                      setTaken({ ...taken, [i]: { option: j, picks } });
                    }}
                  />
                ))}
              </div>
            </fieldset>
          );
        })}
        <div class="row">
          <button
            class="primary"
            disabled={left > 0}
            onClick={() => {
              update((x) => takeGear(x, content, taken));
              setTaken({});
              scrollTo(0, 0);
            }}
          >
            Add this equipment
          </button>
          <small>{left ? `${left} ${left === 1 ? 'choice' : 'choices'} left` : 'Ready to add'}</small>
        </div>
      </section>
      <details class="panel">
        <summary>Skip this and pick items yourself</summary>
        <Inventory />
      </details>
    </>
  );
}

/** One of the things to start with: what's in it, and what each item does. */
function GearCard({
  o,
  name,
  on,
  onChoose,
  picks,
  onPick,
  why,
}: {
  why?: string;
  o: GearOption;
  name: string;
  on: boolean;
  onChoose?: () => void;
  picks: string[][];
  onPick: (at: number, n: number, id: string) => void;
}) {
  const { content, sheet } = useChar();
  const [asking, setAsking] = useState<[number, number] | null>(null);
  const known = o.items.map((x) => content.items[x.item]).filter(Boolean);
  const card = (i: Item) => (
    <div class="gearitem" key={i.id}>
      <div class="grow">
        {o.items.length + (o.picks?.length ?? 0) > 1 && <b class="name">{i.name}</b>}
        <ItemFacts i={i} untrained={lacks({ id: '', qty: 1 }, i, sheet)} />
      </div>
      <AboutItem i={i} />
    </div>
  );
  return (
    <div class={`gearopt${on && onChoose ? ' on' : ''}`}>
      {onChoose ? (
        <label>
          <input type="radio" name={name} checked={on} onChange={onChoose} />
          <b>{o.label}</b>
        </label>
      ) : (
        <b>{o.label}</b>
      )}
      {why && <Suggested why={why} />}
      {known.map(card)}
      {(o.picks ?? []).flatMap((p, at) =>
        Array.from({ length: p.count }, (_, n) => {
          const i = content.items[picks[at]?.[n] ?? ''];
          const what = `${p.label.replace(/^(an?|any|one|two) /i, '')}${p.count > 1 ? ` ${n + 1} of ${p.count}` : ''}`;
          return (
            <div class="gearitem" key={`${at}-${n}`}>
              <div class="grow">
                {i ? (
                  <>
                    <b class="name">{i.name}</b>
                    <ItemFacts i={i} untrained={lacks({ id: '', qty: 1 }, i, sheet)} />
                  </>
                ) : (
                  <span class="soft">{p.from.length} to choose from</span>
                )}
              </div>
              <button
                type="button"
                class={on && !i ? 'primary' : ''}
                aria-label={i ? `Change ${i.name}` : `Choose: ${what}`}
                onClick={() => setAsking([at, n])}
              >
                {i ? 'Change' : 'Choose…'}
              </button>
            </div>
          );
        }),
      )}
      {asking && (
        <Dialog wide title={`Choose: ${o.picks![asking[0]].label}`} onClose={() => setAsking(null)}>
          <ItemBrowser
            items={o.picks![asking[0]].from.map((id) => content.items[id]).filter(Boolean)}
            verb="Choose"
            onPick={(i) => {
              onPick(asking[0], asking[1], i.id);
              setAsking(null);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- review

function Review({ e, left, names }: { e: Editing; left: { step: Step; text: string }[]; names: Record<Step, string> }) {
  const { c, sheet, content } = e;
  const { update } = useChar();
  const [name, setName] = useState(c.name);
  const facts: [string, string | number][] = [
    [
      'Class',
      sheet.classes.map((k) => `${k.name} ${k.level}${k.subclass ? ` (${k.subclass})` : ''}`).join(', ') ||
        'not chosen',
    ],
    [
      names.species,
      content.subspecies[c.build.subspecies ?? '']?.name ??
        content.species[c.build.species ?? '']?.name ??
        'not chosen',
    ],
    ['Background', content.backgrounds[c.build.background ?? '']?.name ?? 'not chosen'],
    ['Hit points', sheet.hp.value],
    ['Armor Class', sheet.ac.value],
    ['Speed', `${sheet.speed.value} ft`],
  ];
  return (
    <>
      <div style={{ maxWidth: '26rem' }}>
        <Field label="Character name">
          <input
            value={name}
            maxLength={80}
            onInput={(ev) => {
              const v = ev.currentTarget.value;
              setName(v);
              update((x) => ({ ...x, name: v }), 'name');
            }}
          />
        </Field>
      </div>
      <SheetCheck c={c} sheet={sheet} />
      <FillIn part="all" />
      {left.length > 0 && (
        <div class="panel">
          <h2>Still to decide</h2>
          <ul>
            {left.map((l, i) => (
              <li class="line" key={i}>
                <span class="grow">{l.text}</span>
                <a class="btn" href={`#/c/${c.id}/build/${l.step}`}>
                  {names[l.step]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div class="panel">
        <h2>{left.length ? 'So far' : 'Ready to play'}</h2>
        <table class="parts">
          <tbody>
            {facts.map(([k, v]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!c.inventory.length && <p class="soft">No equipment yet, so the Armor Class is unarmored.</p>}
      </div>
      {sheet.warnings.map((w) => (
        <Note bad key={w}>
          {w}
        </Note>
      ))}
      <div class="row">
        <button
          class="primary"
          disabled={!c.build.levels.length}
          onClick={() => {
            update((x) => setBuild(x, { done: true }));
            go(`#/c/${c.id}`);
          }}
        >
          {left.length ? 'Finish later, open the sheet' : 'Open the character sheet'}
        </button>
      </div>
    </>
  );
}
