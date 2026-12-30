/** The character sheet: numbers on the left, what you do with them on the right. */
import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { signed } from '../../shared/engine.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability, type Character, type Sheet } from '../../shared/types.ts';
import { AlwaysReady, ChoiceBox, SpellPicker, tidy, todo, type Editing } from '../choices.tsx';
import {
  Dialog,
  Edition_,
  Field,
  Icon,
  Note,
  Prose,
  RollRow,
  StatButton,
  useApp,
  useChar,
  useMedia,
  useTitle,
  Breakdown,
} from '../ui.tsx';
import { explain, Term } from '../tips.tsx';
import { Inventory } from './items/index.tsx';
import { misfits } from '../../shared/picked.ts';
import { Fold } from '../fold.tsx';
import { dots, Pop } from '../menu.tsx';
import { SpellRows, useSpells } from './play/actions.tsx';
import { useDoing } from './play/doing.tsx';
import { Play } from './play/index.tsx';
import { Rest } from './play/rest.tsx';
import { PactPips, SlotPips } from './play/status.tsx';
import { MorePage, QuickView } from './quick.tsx';
import { CheckPicks } from '../check.tsx';
import { useHelp } from '../help.tsx';

export const TABS = ['quick', 'play', 'abilities', 'spells', 'items', 'features', 'about', 'more'] as const;
export type Tab = (typeof TABS)[number];
const NAMES: Record<Tab, string> = {
  quick: 'Quick view',
  play: 'Play',
  abilities: 'Skills',
  spells: 'Spells',
  items: 'Items',
  features: 'Features',
  about: 'About',
  more: 'More',
};

export function SheetPage({ tab }: { tab?: Tab }) {
  const { c, sheet, content, live } = useChar();
  const { me, profiles } = useApp();
  const wide = useMedia('(min-width: 960px)');
  useTitle(c.name);
  const [rest, setRest] = useState(false);
  const left = todo(c, sheet, content);
  const simple = useHelp('quick');
  const first = simple ? 'quick' : 'play';
  const now = !tab || (wide && tab === 'abilities') || (!simple && (tab === 'quick' || tab === 'more')) ? first : tab;
  const tabs = TABS.filter(
    (t) =>
      (simple ? !['abilities', 'features', 'about'].includes(t) : t !== 'quick' && t !== 'more') &&
      (t !== 'abilities' || !wide) &&
      (t !== 'spells' || sheet.casters.length || sheet.granted.length),
  );
  const lit = tabs.includes(now) ? now : 'more';
  const owner = profiles.find((p) => p.id === c.ownerId);
  return (
    <div class={`has-tabs at-${now}`}>
      <div class="who">
        <div class="grow">
          <h1>{c.name || 'Unnamed'}</h1>
          <p>
            {sheet.classes.map((k) => `${k.name} ${k.level}${k.subclass ? ` (${k.subclass})` : ''}`).join(', ') ||
              'No class yet'}{' '}
            ·{' '}
            {content.subspecies[c.build.subspecies ?? '']?.name ??
              content.species[c.build.species ?? '']?.name ??
              'no species'}{' '}
            <Edition_ e={c.edition} />
            {me.role === 'dm' && owner && owner.id !== me.id && <small> played by {owner.name}</small>}
          </p>
        </div>
        <button
          class="iconbtn"
          disabled={!live.canUndo}
          onClick={() => live.undo()}
          aria-label="Undo the last change"
          data-tip="Undo the last change"
        >
          <Icon n="undo" />
        </button>
        <button
          onClick={() => setRest(true)}
          data-tip="A short or a long rest: what comes back, and what you can change"
        >
          <Icon n="theme" />
          Rest
        </button>
        <Pop label={dots} name={`More for ${c.name || 'this character'}`} tip="Level up, or change earlier choices">
          {() => (
            <>
              <a class="btn quiet" href={`#/c/${c.id}/level`}>
                {sheet.level < 20 ? 'Level up' : 'Levels'}
              </a>
              <a class="btn quiet" href={`#/c/${c.id}/build/species`}>
                Edit choices
              </a>
            </>
          )}
        </Pop>
        {rest && <Rest onClose={() => setRest(false)} />}
      </div>
      {left.length > 0 && (
        <Note>
          {left.length === 1 ? 'One thing is' : `${left.length} things are`} still undecided:{' '}
          {left
            .slice(0, 3)
            .map((x) => x.text)
            .join('; ')}
          {left.length > 3 && '…'} <a href={`#/c/${c.id}/build/${left[0].step}`}>Decide now</a>
        </Note>
      )}
      {now !== 'quick' && (c.play.conditions.length > 0 || c.play.exhaustion > 0 || c.play.concentration) && (
        <p class="facts affecting">
          <span>Right now:</span>
          {c.play.conditions.map((x) => (
            <Term key={x}>{x}</Term>
          ))}
          {c.play.exhaustion > 0 && <Term tip={explain('exhaustion')}>{`Exhaustion ${c.play.exhaustion}`}</Term>}
          {c.play.concentration && (
            <Term tip={explain('concentration')}>{`Concentrating on ${c.play.concentration.name}`}</Term>
          )}
        </p>
      )}
      <CheckPicks c={c} sheet={sheet} content={content} />
      {sheet.warnings.map((w) => (
        <Note bad key={w}>
          {w}
        </Note>
      ))}
      <div class="vitals" style={{ marginTop: '1rem' }}>
        <div style={{ display: 'grid' }}>
          <AcButton />
        </div>
        {now !== 'quick' && <StatButton title="Max HP" stat={sheet.hp} id="hp" />}
        <StatButton
          title="Speed"
          stat={sheet.speed}
          id="speed"
          unit="ft"
          notes={Object.entries(sheet.speeds).map(([k, v]) => (
            <p key={k}>
              {k[0].toUpperCase() + k.slice(1)}: {v} ft
            </p>
          ))}
        />
        <StatButton title="Initiative" stat={sheet.initiative} id="initiative" sign />
        {now !== 'quick' && (
          <>
            <StatButton title="Passive Perception" short="Passive" stat={sheet.passive} id="passive" />
            <StatButton
              title="Proficiency"
              short="Prof."
              stat={{ value: sheet.prof, parts: [{ label: `Level ${sheet.level}`, value: sheet.prof }] }}
              sign
            />
          </>
        )}
      </div>
      <Scores />
      <div class="sheet">
        {wide && (
          <div class="stack">
            <Abilities />
          </div>
        )}
        <div>
          <nav class="tabs" aria-label="Sheet sections">
            {tabs.map((t) => (
              <a key={t} href={`#/c/${c.id}/${t}`} aria-current={t === lit ? 'page' : undefined}>
                <Icon n={t} />
                {NAMES[t]}
              </a>
            ))}
          </nav>
          {now === 'quick' && <QuickView />}
          {now === 'more' && <MorePage abilities={!wide} />}
          {now === 'play' && <Play />}
          {now === 'abilities' && (
            <div class="stack">
              <Abilities />
            </div>
          )}
          {now === 'spells' && <Spells />}
          {now === 'items' && <Inventory />}
          {now === 'features' && <Features />}
          {now === 'about' && <About />}
        </div>
      </div>
    </div>
  );
}
function AcButton() {
  const { sheet } = useChar();
  const [open, setOpen] = useState(false);
  const by = sheet.ac.calculated !== undefined;
  return (
    <>
      <button
        class="stat shield"
        data-tip="ac"
        data-tip-more
        onClick={() => setOpen(true)}
        aria-label={`Armor Class: ${sheet.ac.value}${by ? ', set by hand' : ''}. Show how it’s worked out`}
      >
        <span class="stat-v">
          {sheet.ac.value}
          {by && <sup aria-hidden="true">✎</sup>}
        </span>
        <span class="stat-l">AC</span>
      </button>
      {open && <Breakdown title="Armor Class" stat={sheet.ac} id="ac" onClose={() => setOpen(false)} />}
    </>
  );
}

/** The six abilities and their saves, on every page of the sheet. */
function Scores() {
  const { sheet } = useChar();
  const { roll } = useApp();
  const [open, setOpen] = useState<Ability | null>(null);
  return (
    <section class="scores" aria-label="Ability scores and saving throws">
      {ABILITIES.map((a) => {
        const s = sheet.saves[a];
        const byHand = sheet.scores[a].calculated !== undefined;
        return (
          <div class="score" key={a}>
            <button
              class={`scoretop${byHand ? ' byhand' : ''}`}
              data-tip={ABILITY_NAMES[a]}
              data-tip-more
              onClick={() => setOpen(a)}
              aria-label={`${ABILITY_NAMES[a]} ${sheet.scores[a].value}, modifier ${signed(sheet.mods[a])}. Roll a check, or see how it’s worked out`}
            >
              <span class="abbr_">{ABILITY_NAMES[a].slice(0, 3)}</span>
              <b>{signed(sheet.mods[a])}</b>
              <small>{sheet.scores[a].value}</small>
            </button>
            <button
              class={`savebtn${s.prof ? ' prof' : ''}`}
              data-tip={`Roll a ${ABILITY_NAMES[a]} save${s.prof ? '. You’re proficient in it' : ''}`}
              onClick={() => roll(s, `${ABILITY_NAMES[a]} save`)}
              aria-label={`${ABILITY_NAMES[a]} save ${signed(s.value)}${s.prof ? ', proficient' : ''}. Roll it`}
            >
              <small>Save</small> <b>{signed(s.value)}</b>
            </button>
          </div>
        );
      })}
      {open && (
        <Breakdown
          title={ABILITY_NAMES[open]}
          stat={sheet.scores[open]}
          id={`score.${open}`}
          onClose={() => setOpen(null)}
          notes={
            <>
              <button
                class="primary"
                onClick={() => {
                  roll({ value: sheet.mods[open], parts: [] }, `${ABILITY_NAMES[open]} check`);
                  setOpen(null);
                }}
              >
                <Icon n="d20" />
                Roll a {ABILITY_NAMES[open]} check ({signed(sheet.mods[open])})
              </button>
              <RollRow title={`${ABILITY_NAMES[open]} save`} stat={sheet.saves[open]} id={`save.${open}`} mark />
            </>
          }
        />
      )}
    </section>
  );
}

function Abilities() {
  const { sheet } = useChar();
  const list = (l: string[], fix = (x: string) => x) => l.map(fix).join(', ') || 'None';
  return (
    <>
      <Fold id="skills" class="panel" title={<h3>Skills</h3>}>
        {Object.entries(sheet.skills).map(([id, s]) => (
          <RollRow
            key={id}
            title={SKILLS[id].name}
            sub={ABILITY_NAMES[s.ability].slice(0, 3)}
            stat={s}
            id={`skill.${id}`}
            mark
          />
        ))}
        <p>
          <small>A filled dot means proficient; a ring around it means expertise.</small>
        </p>
      </Fold>
      <Fold id="senses" class="panel" title={<h3>Senses and defenses</h3>}>
        {sheet.senses.map((s) => (
          <p key={s.name}>
            {s.name} {s.range} ft
          </p>
        ))}
        {sheet.defenses.map((d, i) => (
          <p key={i}>
            {d.kind === 'condition'
              ? 'Can’t be'
              : d.kind === 'immunity'
                ? 'Immune to'
                : d.kind === 'resistance'
                  ? 'Resists'
                  : 'Vulnerable to'}{' '}
            {d.value} <small>{d.source}</small>
          </p>
        ))}
        {sheet.advantages.map((a, i) => (
          <p key={i}>
            {a.dis ? 'Disadvantage' : 'Advantage'} on{' '}
            {a.on
              .replace(/^(save|check|skill)\.?/, (_, k) => (k === 'save' ? 'saves ' : k === 'check' ? 'checks ' : ''))
              .replace(/-/g, ' ')
              .trim()}{' '}
            <small>{a.note}</small>
          </p>
        ))}
        {!sheet.senses.length && !sheet.defenses.length && !sheet.advantages.length && <p class="soft">None.</p>}
      </Fold>
      <Fold id="profs" class="panel" title={<h3>Proficiencies</h3>}>
        <p>
          <b>Armor</b> {list(sheet.proficiencies.armor)}
        </p>
        <p>
          <b>Weapons</b> {list(sheet.proficiencies.weapon, (x) => x.replace(/-/g, ' '))}
        </p>
        <p>
          <b>Tools</b> {list(sheet.proficiencies.tool)}
        </p>
        <p>
          <b>Languages</b> {list(sheet.proficiencies.language)}
        </p>
      </Fold>
    </>
  );
}
function Spells() {
  const { c, content, sheet, update } = useChar();
  const e: Editing = { c, content, sheet, set: (f) => update(tidy(content, f)) };
  const d = useDoing();
  const ready = useSpells();
  const waiting = todo(c, sheet, content).some((x) => x.step === 'spells');
  const wrong = new Set(misfits(c, sheet, content).map((m) => m.where));
  // slots of a level without any spell of its own can still be spent on lower ones
  const bare = sheet.slots.flatMap((n, i) => (n && !ready.some((x) => x.spell.level === i + 1) ? [i + 1] : []));
  return (
    <div class="stack">
      <section class="panel stack tight">
        <div class="row between">
          <h2>Ready to cast</h2>
          <div class="row">
            {sheet.casters.map((k) => (
              <Fragment key={k.id}>
                {sheet.casters.length > 1 && <b>{k.name}</b>}
                <StatButton title="Save DC" stat={k.dc} id={`dc.${k.id}`} />
                <StatButton title="Spell attack" stat={k.attack} id={`spell-attack.${k.id}`} sign />
              </Fragment>
            ))}
          </div>
        </div>
        <PactPips />
        {ready.length ? (
          <SpellRows list={ready} onCast={d.cast} folds />
        ) : (
          <p class="soft">Nothing is ready yet. Choose spells below.</p>
        )}
        {bare.map((l) => (
          <div class="res" key={l}>
            <span class="grow">Level {l} slots</span>
            <SlotPips level={l} />
          </div>
        ))}
      </section>
      {sheet.casters.map((k) => (
        <Fold
          key={k.id}
          id={`pick ${k.id}`}
          class="panel"
          open={waiting || wrong.has(k.id)}
          title={<h2>{sheet.casters.length > 1 ? `Change your ${k.name} spells` : 'Change your spells'}</h2>}
        >
          <p class="soft">
            {k.mode === 'known'
              ? `You know a fixed set of spells and can change them when you gain a ${k.name} level.`
              : k.mode === 'spellbook'
                ? 'Copy spells into your book, then prepare some of them after a long rest.'
                : c.edition === '2024' && ['bard', 'sorcerer', 'warlock'].includes(k.id)
                  ? `You can swap one prepared spell when you gain a ${k.name} level.`
                  : 'Change your prepared spells after a long rest.'}
          </p>
          <SpellPicker k={k} e={e} />
        </Fold>
      ))}
      {sheet.granted.length > 0 && (
        <Fold
          id="granted"
          class="panel"
          open={!sheet.casters.length}
          title={<h2>Always ready</h2>}
          note={<small>{sheet.granted.length}</small>}
        >
          <p class="soft">These don’t count towards your limits, and you can’t swap them.</p>
          <AlwaysReady sheet={sheet} content={content} />
        </Fold>
      )}
      {d.dialogs}
    </div>
  );
}
function Features() {
  const { sheet, c, content, update } = useChar();
  const [open, setOpen] = useState(false);
  const e: Editing = { c, content, sheet, set: (f) => update(tidy(content, f)) };
  const groups: [string, Sheet['features']][] = [
    ['Class', sheet.features.filter((f) => f.group === 'class')],
    [c.edition === '2014' ? 'Race' : 'Species', sheet.features.filter((f) => f.group === 'species')],
    ['Background', sheet.features.filter((f) => f.group === 'background')],
  ];
  return (
    <div class="stack">
      {sheet.allSlots.length > 0 && (
        <div>
          <button onClick={() => setOpen(true)}>Change choices ({sheet.allSlots.length})</button>
        </div>
      )}
      {groups
        .filter(([, l]) => l.length)
        .map(([n, l]) => (
          <Fold key={n} id={`features ${n}`} class="panel" title={<h2>{n}</h2>} note={<small>{l.length}</small>}>
            {l.map((f, i) => (
              <details class="feature" key={`${f.key}${i}`}>
                <summary>
                  {f.feature.name}
                  {f.note && <b> {f.note}</b>}
                  <small>{f.source}</small>
                </summary>
                <Prose text={f.feature.text || 'No description.'} />
              </details>
            ))}
          </Fold>
        ))}
      {open && (
        <Dialog wide title="Change choices" onClose={() => setOpen(false)}>
          {sheet.allSlots
            .filter((s) => !s.choice.given)
            .map((s) => (
              <ChoiceBox key={s.key} slot={s} e={e} />
            ))}
        </Dialog>
      )}
    </div>
  );
}
function About() {
  const { c, sheet, update } = useChar();
  const { me, profiles } = useApp();
  const d = (k: keyof Character['details'], label: string, area = true) => (
    <Field label={label}>
      {area ? (
        <textarea
          value={c.details[k] ?? ''}
          onInput={(e) => {
            const v = e.currentTarget.value;
            update((x) => ({ ...x, details: { ...x.details, [k]: v } }), k);
          }}
        />
      ) : (
        <input
          value={c.details[k] ?? ''}
          maxLength={200}
          onInput={(e) => {
            const v = e.currentTarget.value;
            update((x) => ({ ...x, details: { ...x.details, [k]: v } }), k);
          }}
        />
      )}
    </Field>
  );
  return (
    <section class="panel stack">
      <div class="row between">
        <span>
          <b>Level {sheet.level}</b>
          <small class="block">{sheet.classes.map((k) => `${k.name} ${k.level}`).join(', ')}</small>
        </span>
        <a class="btn" href={`#/c/${c.id}/level`}>
          {sheet.level < 20 ? 'Level up' : 'Levels'}
        </a>
      </div>
      <Field label="Name">
        <input
          value={c.name}
          maxLength={80}
          onInput={(e) => {
            const v = e.currentTarget.value;
            update((x) => ({ ...x, name: v }), 'name');
          }}
        />
      </Field>
      {d('alignment', 'Alignment', false)}
      {d('notes', 'Notes')}
      {d('appearance', 'Appearance')}
      {d('personality', 'Personality')}
      {d('backstory', 'Backstory')}
      {me.role === 'dm' && (
        <Field label="Played by">
          <select
            value={c.ownerId}
            onChange={(e) => {
              const v = e.currentTarget.value;
              update((x) => ({ ...x, ownerId: v }));
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </section>
  );
}
