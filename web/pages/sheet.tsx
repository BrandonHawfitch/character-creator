/** The character sheet: numbers on the left, what you do with them on the right. */
import { useState } from 'preact/hooks';
import { signed } from '../../shared/engine.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability, type Character, type Sheet } from '../../shared/types.ts';
import { ChoiceBox, SpellPicker, tidy, todo, type Editing } from '../choices.tsx';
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
import { Play } from './play/index.tsx';
import { MorePage, QuickView } from './quick.tsx';
import { CheckPicks } from '../check.tsx';
import { useHelp } from '../help.tsx';

export const TABS = ['quick', 'play', 'abilities', 'spells', 'items', 'features', 'about', 'more'] as const;
export type Tab = (typeof TABS)[number];
const NAMES: Record<Tab, string> = {
  quick: 'Quick view',
  play: 'Play',
  abilities: 'Abilities',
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
    <div class="has-tabs">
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
        {!(now === 'quick' && c.play.turn) && (
          <>
            <a class="btn" href={`#/c/${c.id}/build/species`}>
              Edit choices
            </a>
            {sheet.level < 20 ? (
              <a class="btn primary" href={`#/c/${c.id}/level`}>
                <Icon n="up" />
                Level up
              </a>
            ) : (
              <a class="btn" href={`#/c/${c.id}/level`}>
                Levels
              </a>
            )}
          </>
        )}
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
            <StatButton title="Passive Perception" stat={sheet.passive} id="passive" />
            <StatButton
              title="Proficiency"
              stat={{ value: sheet.prof, parts: [{ label: `Level ${sheet.level}`, value: sheet.prof }] }}
              sign
            />
          </>
        )}
      </div>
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

function Abilities() {
  const { sheet } = useChar();
  const [open, setOpen] = useState<Ability | null>(null);
  const { roll } = useApp();
  const list = (l: string[], fix = (x: string) => x) => l.map(fix).join(', ') || 'None';
  return (
    <>
      <section class="panel">
        <h2 class="sr">Ability scores</h2>
        <div class="abil">
          {ABILITIES.map((a) => (
            <button
              class={`stat${sheet.scores[a].calculated !== undefined ? ' byhand' : ''}`}
              key={a}
              data-tip={ABILITY_NAMES[a]}
              data-tip-more
              onClick={() => setOpen(a)}
              aria-label={`${ABILITY_NAMES[a]} ${sheet.scores[a].value}, modifier ${signed(sheet.mods[a])}`}
            >
              <span class="stat-l">{ABILITY_NAMES[a]}</span>
              <span class="stat-v">{signed(sheet.mods[a])}</span>
              <span class="val">{sheet.scores[a].value}</span>
            </button>
          ))}
        </div>
      </section>
      <section class="panel">
        <h3>Saving throws</h3>
        {ABILITIES.map((a) => (
          <RollRow key={a} title={`${ABILITY_NAMES[a]}`} stat={sheet.saves[a]} id={`save.${a}`} mark />
        ))}
      </section>
      <section class="panel">
        <h3>Skills</h3>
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
      </section>
      <section class="panel stack tight">
        <h3>Senses and defenses</h3>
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
      </section>
      <section class="panel stack tight">
        <h3>Proficiencies</h3>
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
      </section>
      {open && (
        <Breakdown
          title={ABILITY_NAMES[open]}
          stat={sheet.scores[open]}
          id={`score.${open}`}
          onClose={() => setOpen(null)}
          notes={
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
          }
        />
      )}
    </>
  );
}
function Spells() {
  const { c, content, sheet, update } = useChar();
  const e: Editing = { c, content, sheet, set: (f) => update(tidy(content, f)) };
  return (
    <div class="stack">
      {sheet.casters.map((k) => (
        <section class="panel stack" key={k.id}>
          <div class="row between">
            <h2>{k.name} spells</h2>
            <div class="row">
              <StatButton title="Save DC" stat={k.dc} id={`dc.${k.id}`} />
              <StatButton title="Spell attack" stat={k.attack} id={`spell-attack.${k.id}`} sign />
            </div>
          </div>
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
        </section>
      ))}
      {sheet.granted.length > 0 && (
        <section class="panel">
          <h2>Always ready</h2>
          <ul>
            {sheet.granted.map((g) => (
              <li class="line" key={g.spell}>
                <b class="grow">
                  {content.spells[g.spell]?.name ?? g.spell.replace(/-/g, ' ')}
                  {!content.spells[g.spell] && <small> (details aren’t in the library)</small>}
                </b>
                <small>
                  {g.source}
                  {g.note && `, ${g.note}`}
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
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
          <section class="panel" key={n}>
            <h2>{n}</h2>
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
          </section>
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
  const { c, update } = useChar();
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
