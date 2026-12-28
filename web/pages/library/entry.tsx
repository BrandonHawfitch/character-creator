/** One entry, written out. */
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { deriveActions, TIME_NAMES } from '../../../shared/actions.ts';
import { signed } from '../../../shared/engine.ts';
import { describeEffect, describeFormula } from '../../../shared/import/effects.ts';
import { faults } from '../../../shared/quality.ts';
import { itemTerms, type ItemTerm } from '../../../shared/terms.ts';
import {
  ABILITY_NAMES,
  type Choice,
  type ClassDef,
  type Content,
  type Edition,
  type Feature,
  type Item,
  type Monster,
  type Option,
  type PackList,
  SKILLS,
  type Spell,
  type Subclass,
} from '../../../shared/types.ts';
import { SpellText } from '../../choices.tsx';
import { ClassTable } from '../../classtable.tsx';
import { listName } from './index.tsx';
import { type Any, type P, sorted } from './lists.tsx';
import { StatBlock } from '../../statblock.tsx';
import { Edition_, hue, Icon, Note, Prose, useApp } from '../../ui.tsx';

export const does = (i: Item) =>
  !!(i.effects?.length || i.bonus || i.actions?.length || i.buffs?.length || i.resources?.length);

// ---------------------------------------------------------------- one entry

/** What a DM may want to put right, seen while reading the entry. */
function ToCheck({ list, e, content }: { list: PackList; e: Any; content: Content }) {
  const bad = useMemo(() => faults(list, e, content), [e, content]);
  return bad.length ? <Note>To check: {bad.join('. ')}. Choose Edit to add what’s missing.</Note> : null;
}

/** What a feature, option or item does in the app, in words. */
function DoesList({ x, content }: { x: Partial<Feature & Option & Item>; content: Content }) {
  const out: ComponentChildren[] = [
    ...(x.bonus ? [`+${x.bonus} magic bonus`] : []),
    ...(x.effects ?? []).map(describeEffect),
    ...(x.buffs ?? []).map((b) => `Can be switched on: ${b.effects.map(describeEffect).join('; ') || b.name}`),
    ...(x.resources ?? []).map(
      (r) =>
        `${r.name}: ${describeFormula(r.max)}${r.regain ? `, regains ${r.regain} at dawn` : r.reset === 'none' ? '' : ` per ${r.reset} rest`}`,
    ),
    ...deriveActions({
      id: x.id ?? '',
      name: x.name ?? '',
      text: x.text ?? '',
      resources: x.resources,
      buffs: x.buffs,
      actions: x.actions,
    })
      .filter((a) => a.time !== 'special')
      .map(
        (a) =>
          `${TIME_NAMES[a.time]}${a.name !== x.name ? `: ${a.name}` : ''}${a.spell ? ` (casts ${content.spells[a.spell]?.name ?? a.spell})` : ''}${a.roll ? `, ${a.roll.replace(/[{}]/g, '')}` : ''}`,
      ),
  ];
  return out.length ? (
    <div class="doesbox">
      <b>In the app</b>
      <ul>
        {out.map((o, i) => (
          <li key={i}>{o}</li>
        ))}
      </ul>
    </div>
  ) : null;
}

function ChoiceView({ c, content, at }: { c: Choice } & P) {
  const set = typeof c.from === 'string' ? content.optionSets[c.from] : undefined;
  const options = [...(c.options ?? []), ...(set?.options ?? [])];
  const what =
    c.kind === 'skill' || c.kind === 'expertise'
      ? Array.isArray(c.from)
        ? c.from.map((s) => SKILLS[s]?.name ?? s).join(', ')
        : 'any skill'
      : c.kind === 'subclass' || c.kind === 'asi'
        ? ''
        : Array.isArray(c.from)
          ? c.from.map((x) => x.replace(/-/g, ' ')).join(', ')
          : '';
  return (
    <div class="choicebox">
      <p>
        <b>
          Choose {describeFormula(c.count)}
          {c.label ? `: ${c.label}` : ''}
        </b>
        {what && <small> {what}</small>}
        {set && (
          <>
            {' '}
            <a href={at('optionSets', set.id)}>Full list</a>
          </>
        )}
      </p>
      {options.length > 0 && options.length <= 40 && <OptionList options={options} content={content} />}
      {c.kind === 'option' && !options.length && (
        <Note>This list isn’t in the library yet, so there’s nothing to pick.</Note>
      )}
    </div>
  );
}

const OptionList = ({ options, content }: { options: Option[]; content: Content }) => (
  <div class="optlist">
    {options.map((o) => (
      <details key={o.id}>
        <summary>
          {o.name}
          {o.prereqText && <small>needs {o.prereqText}</small>}
        </summary>
        <div class="stack tight">
          <Prose text={o.text} />
          <DoesList x={o} content={content} />
        </div>
      </details>
    ))}
  </div>
);

function FeatureView({ f, content, at, level }: { f: Feature; level?: boolean } & P) {
  return (
    <article class="feat">
      <h4>
        {f.name}
        {level && <small> level {f.level}</small>}
      </h4>
      <Prose text={f.text} />
      {f.choices?.map((c) => (
        <ChoiceView key={c.id} {...{ c, content, at }} />
      ))}
      <DoesList x={f} content={content} />
    </article>
  );
}

const Facts = ({ rows }: { rows: [string, ComponentChildren][] }) => (
  <dl class="factlist">
    {rows
      .filter(([, v]) => v)
      .map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
  </dl>
);

const bonus = (a?: object) =>
  Object.entries(a ?? {})
    .map(([k, v]) => `${ABILITY_NAMES[k as 'str']} ${signed(v as number)}`)
    .join(', ');

const words = (l?: string[]) => l?.map((x) => x.replace(/-/g, ' ')).join(', ');

export function Entry({
  list,
  e,
  content,
  at,
  dm,
  edition,
}: P & { list: PackList; e: Any; dm: boolean; edition: Edition }) {
  const { say } = useApp();
  const parent =
    list === 'subclasses'
      ? content.classes[e.classId]
      : list === 'subspecies'
        ? content.species[e.speciesId]
        : undefined;
  const cls = list === 'classes' ? e.id : list === 'subclasses' ? e.classId : undefined;
  return (
    <article class="stack entry" style={cls ? hue(cls) : undefined}>
      <p class="crumbs">
        <a href={at(list)}>{listName(list, edition)}</a>
        {parent && (
          <>
            {' '}
            › <a href={at(list === 'subclasses' ? 'classes' : 'species', parent.id)}>{parent.name}</a>
          </>
        )}
      </p>
      <div class="row between">
        <div>
          <h2 class="big">{e.name}</h2>
          <p>
            {e.source && <span class="soft">{e.source} </span>}
            <Edition_ e={edition} />
          </p>
        </div>
        {dm && (
          <div class="row">
            <a class="btn" href={`#/workshop/edit/${edition}/${list}/${encodeURIComponent(e.id)}`}>
              <Icon n="edit" />
              Edit
            </a>
            <a
              class="btn quiet"
              href={`#/workshop/edit/${edition}/${list}/copy:${encodeURIComponent(e.id)}`}
              onClick={() => say('Working on a copy.')}
            >
              Copy
            </a>
          </div>
        )}
      </div>
      {dm && <ToCheck {...{ list, e, content }} />}
      {list === 'classes' && <ClassView {...{ k: e as ClassDef, content, at, dm, edition }} />}
      {list === 'subclasses' && (
        <>
          <Prose text={e.text} />
          <ClassTable k={e as Subclass} />
          {(e as Subclass).features.map((f) => (
            <FeatureView key={f.id + f.level} {...{ f, content, at }} level />
          ))}
        </>
      )}
      {(list === 'species' || list === 'subspecies') && (
        <>
          <Facts
            rows={[
              ['Ability scores', bonus(e.abilities)],
              ['Size', e.size],
              ['Speed', e.speed && `${e.speed} ft`],
              ['Languages', words(e.languages)],
            ]}
          />
          <Prose text={e.text} />
          {e.features.map((f: Feature) => (
            <FeatureView key={f.id} {...{ f, content, at }} />
          ))}
          {list === 'species' &&
            sorted(content.subspecies)
              .filter((s) => s.speciesId === e.id)
              .map((s) => (
                <details class="nest" key={s.id}>
                  <summary>
                    {s.name}
                    <small>{bonus(s.abilities)}</small>
                  </summary>
                  <div class="stack">
                    <Prose text={s.text} />
                    {s.features.map((f) => (
                      <FeatureView key={f.id} {...{ f, content, at }} />
                    ))}
                    <a href={at('subspecies', s.id)}>Open on its own page</a>
                  </div>
                </details>
              ))}
        </>
      )}
      {list === 'backgrounds' && (
        <>
          <Facts
            rows={[
              ['Skills', e.skills.map((s: string) => SKILLS[s]?.name ?? s).join(', ')],
              ['Tools', words(e.tools)],
              ['Languages', words(e.languages)],
              ['Raises', e.abilityOptions?.map((a: 'str') => ABILITY_NAMES[a]).join(', ')],
              ['Feat', e.feat && <a href={at('feats', e.feat)}>{content.feats[e.feat]?.name ?? e.feat}</a>],
              ['Equipment', gearText(e.equipment)],
            ]}
          />
          <Prose text={e.text} />
          {e.features.map((f: Feature) => (
            <FeatureView key={f.id} {...{ f, content, at }} />
          ))}
        </>
      )}
      {list === 'feats' && (
        <>
          <Facts
            rows={[
              ['Kind', e.category?.replace(/-/g, ' ')],
              ['Requires', e.prereqText],
            ]}
          />
          <Prose text={e.text} />
          {e.choices?.map((c: Choice) => (
            <ChoiceView key={c.id} {...{ c, content, at }} />
          ))}
          <DoesList x={e} content={content} />
        </>
      )}
      {list === 'spells' && (
        <>
          <Facts rows={[['Spell lists', (e as Spell).classes.map((x) => content.classes[x]?.name ?? x).join(', ')]]} />
          <SpellText s={e as Spell} />
        </>
      )}
      {list === 'items' && <ItemView i={e as Item} content={content} />}
      {list === 'optionSets' && (
        <>
          <Prose text={e.text} />
          <OptionList options={e.options} content={content} />
        </>
      )}
      {list === 'monsters' && (
        <>
          {(e as Monster).image && <img class="monpic" src={e.image} alt="" />}
          <StatBlock m={e as Monster} />
        </>
      )}
      {list === 'buffs' && (
        <>
          <Prose text={e.text} />
          <DoesList x={{ effects: e.effects }} content={content} />
        </>
      )}
      {e.url && /^https?:/.test(e.url) && (
        <p>
          <a href={e.url} target="_blank" rel="noreferrer">
            Where this was imported from
          </a>
        </p>
      )}
    </article>
  );
}

const gearText = (g?: ClassDef['equipment']) =>
  g?.length ? (
    <ul>
      {g.map((c, i) => (
        <li key={i}>{c.options.map((o) => o.label).join('  or  ')}</li>
      ))}
    </ul>
  ) : undefined;

export function ItemView({ i, content }: { i: Item; content: Content }) {
  return (
    <>
      <Facts
        rows={[
          ['Kind', [i.rarity, i.category].filter(Boolean).join(', ')],
          [
            'Damage',
            i.weapon &&
              `${i.weapon.dice} ${i.weapon.type}${i.weapon.versatile ? ` (${i.weapon.versatile} two-handed)` : ''}`,
          ],
          ['Range', i.weapon?.range],
          [
            'Armor Class',
            i.armor &&
              `${i.armor.base}${i.armor.kind === 'heavy' ? '' : i.armor.dexMax !== undefined ? ` + Dexterity (max ${i.armor.dexMax})` : ' + Dexterity'}`,
          ],
          ['Needs', i.armor?.strength && `Strength ${i.armor.strength}`],
          ['Stealth', i.armor?.stealthDis && 'Disadvantage'],
          ['Attunement', i.attunement && (i.attuneText ? `Required, by ${i.attuneText}` : 'Required')],
          [
            'Can be',
            i.base?.length
              ? i.base.length > 8
                ? `Any of ${i.base.length} weapons or armors`
                : i.base.map((b) => content.items[b]?.name ?? b).join(', ')
              : '',
          ],
          ['Cost', i.cost],
          ['Weight', i.weight ? `${i.weight} lb` : ''],
        ]}
      />
      <Prose text={i.text} />
      <Meaning terms={itemTerms(i, content.edition)} />
      <DoesList x={i} content={content} />
    </>
  );
}

/** Every word on a weapon or armor, spelled out. */
const Meaning = ({ terms }: { terms: ItemTerm[] }) =>
  terms.length ? (
    <dl class="meanings" aria-label="What its features mean">
      {terms.map((t) => (
        <div key={t.name}>
          <dt>{t.name}</dt>
          <dd>{t.text}</dd>
        </div>
      ))}
    </dl>
  ) : null;

function ClassView({ k, content, at, dm, edition }: P & { k: ClassDef; dm: boolean; edition: Edition }) {
  const subs = sorted(content.subclasses).filter((s) => s.classId === k.id);
  const levels = [...new Set(k.features.map((f) => f.level))].sort((a, b) => a - b);
  // several improvements in a row say the same thing: read it once
  const seen = new Set<string>();
  return (
    <>
      <Facts
        rows={[
          ['Hit die', `d${k.hitDie}`],
          ['Saving throws', k.saves.map((a) => ABILITY_NAMES[a]).join(', ')],
          ['Armor', words(k.armor) || 'None'],
          ['Weapons', words(k.weapons)],
          ['Tools', words(k.tools)],
          [
            'Skills',
            k.skills.from.length
              ? `Choose ${k.skills.count} from ${k.skills.from.map((s) => SKILLS[s]?.name ?? s).join(', ')}`
              : '',
          ],
          ['Spellcasting', k.spellcasting && ABILITY_NAMES[k.spellcasting.ability]],
          ['Multiclassing needs', k.multiclass?.prereqText],
          ['Equipment', gearText(k.equipment)],
        ]}
      />
      <Prose text={k.text} />
      <section class="stack">
        <h3>The {k.name} table</h3>
        <ClassTable k={k} />
      </section>
      <section class="subs">
        <div class="row between">
          <h3>
            {k.subclassLabel ?? 'Subclasses'} <small>chosen at level {k.subclassLevel}</small>
          </h3>
          {dm && (
            <a class="btn quiet" href={`#/workshop/edit/${edition}/subclasses/new:${encodeURIComponent(k.id)}`}>
              <Icon n="plus" />
              New subclass
            </a>
          )}
        </div>
        {subs.map((s) => (
          <details class="nest" key={s.id}>
            <summary>
              {s.name}
              <small>{s.source}</small>
            </summary>
            <div class="stack">
              <Prose text={s.text} />
              <ClassTable k={s} />
              {s.features.map((f) => (
                <FeatureView key={f.id + f.level} {...{ f, content, at }} level />
              ))}
              <a href={at('subclasses', s.id)}>Open on its own page</a>
            </div>
          </details>
        ))}
        {!subs.length && <p class="soft">None in the library yet.</p>}
      </section>
      <section>
        <h3>Features by level</h3>
        <ol class="levels">
          {levels.map((l) => (
            <li key={l}>
              <span class="lvbadge" aria-label={`Level ${l}`}>
                {l}
              </span>
              <div>
                {k.features
                  .filter((f) => f.level === l)
                  .map((f) => {
                    const again = seen.has(f.name + f.text);
                    seen.add(f.name + f.text);
                    return again ? (
                      <p key={f.id}>
                        <b>{f.name}</b> <small>again</small>
                      </p>
                    ) : (
                      <FeatureView key={f.id + l} {...{ f, content, at }} />
                    );
                  })}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
