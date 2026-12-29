/** What an entry does: effects, uses, states, actions and choices. */
import { useState } from 'preact/hooks';
import { describeEffect, describeFormula } from '../../shared/import/effects.ts';
import { readRules, RULE_KEYS } from '../../shared/import/reread.ts';
import type { Buff, Choice, Content, Effect, Option, Resource } from '../../shared/types.ts';
import { SCHOOLS, slug } from '../../shared/util.ts';
import {
  abil,
  type Any,
  Area,
  byName,
  Calc,
  idFor,
  Num,
  orNone,
  Pickers,
  Rows,
  Sel,
  type Set_,
  skills,
  Tick,
  Txt,
  Words,
} from './fields.tsx';
import { SpellNames } from './index.tsx';

// ---------------------------------------------------------------- effects

const TYPES: [Effect['type'], string, Any][] = [
  ['bonus', 'Bonus or penalty to a number', { target: 'ac', value: '1' }],
  ['set', 'Set a number (if higher)', { target: 'speed.fly', value: '30' }],
  ['ac', 'Another way to work out AC', { formula: '13 + dex' }],
  ['ability', 'Raise an ability score', { ability: 'str', value: 1 }],
  ['proficiency', 'Proficiency', { kind: 'skill', value: 'perception' }],
  ['spell', 'A spell that’s always ready', { spell: '' }],
  ['spell-list', 'More spells to pick from', { spells: [] }],
  ['sense', 'Sense', { name: 'Darkvision', range: 60 }],
  ['defense', 'Resistance or immunity', { kind: 'resistance', value: 'fire' }],
  ['advantage', 'Advantage or disadvantage', { on: 'save' }],
  ['attacks', 'Extra attacks', { count: '2' }],
  ['crit', 'Wider critical range', { range: 19 }],
  ['unarmed', 'Unarmed strike', { die: '4' }],
  ['weapon', 'A weapon of its own, like a bite', { id: 'bite', name: 'Bite', die: '6', damage: 'piercing' }],
];

const TARGETS: [string, string][] = [
  ['ac', 'Armor Class'],
  ['hp', 'Maximum HP'],
  ['speed', 'Speed'],
  ['initiative', 'Initiative'],
  ['attack', 'All attack rolls'],
  ['attack.melee', 'Melee attack rolls'],
  ['attack.ranged', 'Ranged attack rolls'],
  ['attack.this', 'Attacks with this weapon'],
  ['damage', 'Damage of every attack'],
  ['damage.weapon', 'Weapon damage'],
  ['damage.melee', 'Melee damage'],
  ['damage.ranged', 'Ranged damage'],
  ['damage.onehanded', 'One-handed melee damage'],
  ['damage.unarmed', 'Unarmed damage'],
  ['damage.this', 'Damage with this weapon'],
  ['spell-attack', 'Spell attacks'],
  ['spell-dc', 'Spell save DC'],
  ['save', 'All saving throws'],
  ...abil.map(([k, n]): [string, string] => [`save.${k}`, `${n} saves`]),
  ['check', 'All ability checks'],
  ...abil.map(([k, n]): [string, string] => [`check.${k}`, `${n} checks`]),
  ...skills.map(([k, n]): [string, string] => [`skill.${k}`, n]),
  ['passive-perception', 'Passive Perception'],
  ['attunement', 'Magic items attuned at once'],
];

const SETS: [string, string][] = [
  ['speed', 'Walking speed'],
  ['speed.fly', 'Flying speed'],
  ['speed.swim', 'Swimming speed'],
  ['speed.climb', 'Climbing speed'],
  ['speed.burrow', 'Burrowing speed'],
  ...abil.map(([k, n]): [string, string] => [`score.${k}`, `${n} score`]),
  ['ac', 'Armor Class'],
];

const ONS: [string, string][] = [
  ...TARGETS.filter(([k]) => /^(save|check|skill|attack|initiative)/.test(k) && k !== 'attack.this'),
  ['death', 'Death saves'],
];

export const PROF: Record<string, [string, string][] | undefined> = {
  skill: skills,
  save: abil,
  armor: [
    ['light', 'Light armor'],
    ['medium', 'Medium armor'],
    ['heavy', 'Heavy armor'],
    ['shield', 'Shields'],
  ],
};

const WHENS: [string, string][] = [
  ["armor == 'none'", 'Wearing no armor'],
  ["armor == 'none' and not shield", 'No armor and no shield'],
  ["armor != 'none'", 'Wearing armor'],
  ["armor != 'heavy'", 'Not in heavy armor'],
  ['shield', 'Holding a shield'],
];

function EffectForm({ e, put, content, forms }: { e: Any; put: Set_; content: Content; forms: [string, string][] }) {
  const type = e.type as Effect['type'];
  const whens = [...WHENS, ...forms.map(([id, n]): [string, string] => [`active('${id}')`, `While ${n} is on`])];
  const when = (
    <Sel label="Only when" v={e.when} set={(v) => put({ when: orNone(v) })} empty="Always" options={whens} />
  );
  return (
    <>
      <Sel
        label="What it does"
        v={type}
        set={(t) => {
          const d = TYPES.find((x) => x[0] === t)![2];
          put({ ...Object.fromEntries(Object.keys(e).map((k) => [k, undefined])), type: t, ...d });
        }}
        options={TYPES.map(([k, n]) => [k, n])}
      />
      <div class="edgrid">
        {type === 'bonus' && (
          <>
            <Sel label="To" v={e.target} set={(target) => put({ target })} options={TARGETS} />
            <Calc
              label="How much"
              v={e.value}
              set={(value) => put({ value })}
              hint="A number or a formula, such as prof or max(1, cha). Dice in quotes: '1d4 fire'"
            />
          </>
        )}
        {type === 'set' && (
          <>
            <Sel label="Set" v={e.target} set={(target) => put({ target })} options={SETS} />
            <Calc label="To" v={e.value} set={(value) => put({ value })} />
          </>
        )}
        {type === 'ac' && (
          <>
            <Calc label="AC is" v={e.formula} set={(formula) => put({ formula })} />
            <Tick
              label="A shield can be added"
              v={e.shield !== false}
              set={(b) => put({ shield: b ? undefined : false })}
            />
          </>
        )}
        {type === 'ability' && (
          <>
            <Sel label="Ability" v={e.ability} set={(ability) => put({ ability })} options={abil} />
            <Num label="By" v={e.value} set={(value) => put({ value: value ?? 0 })} />
            <Num label="Up to" v={e.max} set={(max) => put({ max })} hint="Empty: 20" />
          </>
        )}
        {type === 'proficiency' && (
          <>
            <Sel
              label="Kind"
              v={e.kind}
              set={(kind) =>
                put({
                  kind,
                  value: (
                    {
                      skill: 'perception',
                      save: 'con',
                      armor: 'light',
                      weapon: 'martial',
                      tool: "Thieves' tools",
                      language: 'Elvish',
                    } as Any
                  )[kind],
                })
              }
              options={[
                ['skill', 'Skill'],
                ['save', 'Saving throw'],
                ['armor', 'Armor'],
                ['weapon', 'Weapon'],
                ['tool', 'Tool'],
                ['language', 'Language'],
              ]}
            />
            {PROF[e.kind] ? (
              <Sel label="In" v={e.value} set={(value) => put({ value })} options={PROF[e.kind]!} />
            ) : e.kind === 'weapon' ? (
              <Sel
                label="With"
                v={e.value}
                set={(value) => put({ value })}
                options={[
                  ['simple', 'Simple weapons'],
                  ['martial', 'Martial weapons'],
                  ...byName(content.items).filter(([id]) => content.items[id].kind === 'weapon'),
                ]}
              />
            ) : (
              <Txt
                label="Which"
                v={e.value}
                set={(value) => put({ value })}
                list={e.kind === 'tool' ? 'ed-tools' : 'ed-langs'}
              />
            )}
            <Sel
              label="How well"
              v={e.level ?? 'full'}
              set={(v) => put({ level: v === 'full' ? undefined : v })}
              options={[
                ['half', 'Half'],
                ['full', 'Proficient'],
                ['expertise', 'Expertise'],
              ]}
            />
          </>
        )}
        {type === 'spell' && (
          <>
            <Sel
              label="Spell"
              v={e.spell}
              set={(spell) => put({ spell })}
              empty="Choose…"
              options={byName(content.spells)}
            />
            <Sel
              label="Cast with"
              v={e.ability}
              set={(v) => put({ ability: orNone(v) })}
              empty="The class’s ability"
              options={abil}
            />
            <Txt label="Note" v={e.note} set={(note) => put({ note })} ph="once per long rest" />
          </>
        )}
        {type === 'spell-list' && (
          <>
            <SpellNames v={e.spells} set={(spells) => put({ spells })} content={content} />
            <Pickers
              label="Every spell of"
              v={e.lists}
              set={(lists) => put({ lists })}
              options={byName(content.classes).filter(([id]) => content.classes[id].spellcasting)}
            />
          </>
        )}
        {type === 'sense' && (
          <>
            <Txt label="Sense" v={e.name} set={(name) => put({ name })} />
            <Num label="Range in feet" v={e.range} set={(range) => put({ range: range ?? 0 })} min={0} />
          </>
        )}
        {type === 'defense' && (
          <>
            <Sel
              label="Kind"
              v={e.kind}
              set={(kind) => put({ kind })}
              options={[
                ['resistance', 'Resistance to'],
                ['immunity', 'Immunity to'],
                ['vulnerability', 'Vulnerability to'],
                ['condition', 'Can’t be (condition)'],
              ]}
            />
            <Txt
              label="What"
              v={e.value}
              set={(value) => put({ value })}
              list={e.kind === 'condition' ? 'ed-conds' : 'ed-damage'}
            />
          </>
        )}
        {type === 'advantage' && (
          <>
            <Sel
              label="Which"
              v={e.dis ? 'dis' : 'adv'}
              set={(v) => put({ dis: v === 'dis' || undefined })}
              options={[
                ['adv', 'Advantage'],
                ['dis', 'Disadvantage'],
              ]}
            />
            <Sel label="On" v={e.on} set={(on) => put({ on })} options={ONS} />
            <Txt label="Only for (shown as a reminder)" v={e.note} set={(note) => put({ note })} ph="against poison" />
          </>
        )}
        {type === 'attacks' && <Calc label="Attacks per action" v={e.count} set={(count) => put({ count })} />}
        {type === 'crit' && <Num label="Critical hits from" v={e.range} set={(range) => put({ range: range ?? 20 })} />}
        {type === 'unarmed' && (
          <>
            <Calc label="Die size" v={e.die} set={(die) => put({ die })} hint="6 means a d6" />
            <Tick label="Can use Dexterity" v={e.dex} set={(b) => put({ dex: b || undefined })} />
          </>
        )}
        {type === 'weapon' && (
          <>
            <Txt label="Name" v={e.name} set={(name) => put({ name: name ?? '', id: slug(name ?? '') || 'weapon' })} />
            <Calc label="Die size" v={e.die} set={(die) => put({ die })} hint="6 means a d6" />
            <Txt label="Damage type" v={e.damage} set={(damage) => put({ damage: damage ?? '' })} ph="piercing" />
            <Sel
              label="Uses"
              v={e.ability?.[0]}
              set={(a) => put({ ability: a ? [a] : undefined })}
              empty="Strength, or Dexterity at range"
              options={abil}
            />
            <Txt label="Range" v={e.range} set={(range) => put({ range })} ph="20/60 ft" />
            <Tick label="Ranged" v={e.ranged} set={(b) => put({ ranged: b || undefined })} />
            <Txt label="What else a hit does" v={e.text} set={(text) => put({ text })} />
          </>
        )}
        {'sense ability proficiency attacks crit'.split(' ').includes(type) ? null : when}
      </div>
    </>
  );
}

export const Effects = ({
  rows,
  set,
  content,
  forms,
  title = 'Always on',
}: {
  rows?: Effect[];
  set: (l: Effect[]) => void;
  content: Content;
  forms: [string, string][];
  title?: string;
}) => (
  <Rows
    title={title}
    one="effect"
    rows={rows as Any[]}
    set={set}
    make={() => ({ type: 'bonus', target: 'ac', value: '1' })}
    name={(e) => {
      try {
        return describeEffect(e as Effect);
      } catch {
        return 'Not finished';
      }
    }}
  >
    {(e, put) => <EffectForm {...{ e, put, content, forms }} />}
  </Rows>
);

interface Mx {
  x: Any;
  set: Set_;
  content: Content;
  kind?: 'feature' | 'item';
  classId?: string;
  choices?: boolean;
  outer?: [string, string][];
  depth?: number;
}

export function Rules({ x, set, content, kind = 'feature', classId, choices = true, outer = [], depth = 0 }: Mx) {
  const [said, setSaid] = useState('');
  const uses: [string, string][] = [
    ...(x.resources ?? []).map((r: Resource): [string, string] => [r.id, r.name]),
    ...outer.filter(([k]) => k.startsWith('use:')).map(([k, n]): [string, string] => [k.slice(4), n]),
  ];
  const forms: [string, string][] = [
    ...(x.buffs ?? []).map((b: Buff): [string, string] => [b.id, b.name]),
    ...outer.filter(([k]) => !k.startsWith('use:')),
  ];
  const has = RULE_KEYS.some((k) => x[k]?.length);
  const read = () => {
    const r = readRules(
      kind,
      { id: x.id || slug(x.name ?? '') || 'x', name: x.name ?? '', text: x.text ?? '', level: x.level },
      content,
      classId,
    ) as Any;
    const n = RULE_KEYS.reduce((a, k) => a + (r[k]?.length ?? 0), 0) + (r.bonus ? 1 : 0);
    if (n) set({ ...Object.fromEntries(RULE_KEYS.map((k) => [k, undefined])), ...r });
    setSaid(
      n
        ? `Found ${n} ${n === 1 ? 'rule' : 'rules'}. Check them below.`
        : 'Nothing in the wording was recognized. Add what it does below.',
    );
  };
  return (
    <div class="edrules">
      <div class="row">
        <button type="button" onClick={read} disabled={!x.text?.trim()}>
          {has ? 'Read the rules from the text again' : 'Read the rules from the text'}
        </button>
        {said && <small role="status">{said}</small>}
      </div>
      <Effects rows={x.effects} set={(effects) => set({ effects })} content={content} forms={forms} />
      <Rows
        title={kind === 'item' ? 'Charges' : 'Limited uses'}
        one={kind === 'item' ? 'set of charges' : 'limited use'}
        rows={x.resources}
        set={(resources) => set({ resources })}
        make={() => ({
          id: idFor(
            x.name ?? '',
            (x.resources ?? []).map((r: Any) => r.id),
            'uses',
          ),
          name: x.name || 'Uses',
          max: '1',
          reset: 'long',
        })}
        name={(r) => r.name}
        sub={(r) =>
          `${describeFormula(r.max)}, back on ${r.reset === 'none' ? 'a roll or by hand' : r.reset === 'event' ? 'each new event' : `a ${r.reset} rest`}`
        }
      >
        {(r, put) => (
          <div class="edgrid">
            <Txt label="Name" v={r.name} set={(name) => put({ name })} />
            <Calc label="How many" v={r.max} set={(max) => put({ max })} hint="A number, or prof, or max(1, cha)" />
            <Sel
              label="Comes back"
              v={r.reset}
              set={(reset) => put({ reset })}
              options={[
                ['short', 'After a short or long rest'],
                ['long', 'After a long rest'],
                ['event', 'When the DM begins a new event'],
                ['none', 'Not by itself'],
              ]}
            />
            <Calc
              label="Die size"
              optional
              v={r.die}
              set={(die) => put({ die })}
              hint="If it’s a pool of dice: 8 means d8"
            />
            {kind === 'item' ? (
              <Txt label="Regains at dawn" v={r.regain} set={(regain) => put({ regain })} ph="1d6 + 1" />
            ) : (
              <Calc
                label="Regains on a short rest"
                optional
                v={r.shortRegain}
                set={(shortRegain) => put({ shortRegain })}
                hint="For long-rest uses that partly recover"
              />
            )}
            {kind !== 'item' && (
              <Tick
                label="Added to another resource with this id"
                v={r.adds}
                set={(b) => put({ adds: b || undefined })}
              />
            )}
          </div>
        )}
      </Rows>
      <Rows
        title="Switched on during play"
        one="switch"
        rows={x.buffs}
        set={(buffs) => set({ buffs })}
        make={() => ({
          id: idFor(
            x.name ?? '',
            (x.buffs ?? []).map((b: Any) => b.id),
            'on',
          ),
          name: x.name || 'Effect',
          effects: [],
        })}
        name={(b) => b.name}
        sub={(b) =>
          (b.effects as Effect[])
            .map((e) => {
              try {
                return describeEffect(e);
              } catch {
                return '…';
              }
            })
            .join('; ')
        }
      >
        {(b, put) => (
          <>
            <div class="edgrid">
              <Txt label="Name" v={b.name} set={(name) => put({ name })} />
              <Sel label="Spends" v={b.uses} set={(v) => put({ uses: orNone(v) })} empty="Nothing" options={uses} />
              <Tick
                label="Needs concentration"
                v={b.concentration}
                set={(c) => put({ concentration: c || undefined })}
              />
              <Tick label="Ends when your next turn starts" v={b.brief} set={(x) => put({ brief: x || undefined })} />
            </div>
            <Txt label="Reminder" v={b.text} set={(text) => put({ text })} />
            <Effects
              title="While it’s on"
              rows={b.effects}
              set={(effects) => put({ effects })}
              content={content}
              forms={[]}
            />
          </>
        )}
      </Rows>
      <Rows
        title="Actions"
        one="action"
        rows={x.actions}
        set={(actions) => set({ actions })}
        make={() => ({
          id: idFor(
            x.name ?? '',
            (x.actions ?? []).map((a: Any) => a.id),
            'action',
          ),
          name: x.name || 'Action',
          time: 'action',
        })}
        name={(a) => a.name}
        sub={(a) =>
          (
            ({
              action: 'action',
              bonus: 'bonus action',
              reaction: 'reaction',
              free: 'no action',
              special: 'special',
            }) as Any
          )[a.time]
        }
      >
        {(a, put) => (
          <>
            <div class="edgrid">
              <Txt label="Name" v={a.name} set={(name) => put({ name })} />
              <Sel
                label="Takes"
                v={a.time}
                set={(time) => put({ time })}
                options={[
                  ['action', 'An action'],
                  ['bonus', 'A bonus action'],
                  ['reaction', 'A reaction'],
                  ['free', 'No action'],
                  ['special', 'Something else'],
                ]}
              />
              <Calc
                label="Bonus to hit"
                optional
                v={a.attack}
                set={(attack) => put({ attack })}
                ph="spellAttack"
                hint="Only for an attack roll"
              />
              <Txt
                label="Rolls"
                v={a.roll}
                set={(roll) => put({ roll })}
                ph="2d6 + {wis}"
                hint="Formulas go in braces"
              />
              <Sel
                label="The roll is"
                v={a.effect}
                set={(v) => put({ effect: orNone(v) })}
                empty="Just a roll"
                options={[
                  ['damage', 'Damage'],
                  ['heal', 'Healing for you'],
                  ['temp', 'Temporary HP for you'],
                ]}
              />
              {a.effect === 'damage' && (
                <Txt label="Damage type" v={a.damageType} set={(damageType) => put({ damageType })} list="ed-damage" />
              )}
              <Sel
                label="Target saves with"
                v={a.save}
                set={(v) => put({ save: orNone(v) })}
                empty="No save"
                options={abil}
              />
              {a.save && (
                <Calc
                  label="Save DC"
                  optional
                  v={a.dc}
                  set={(dc) => put({ dc })}
                  ph="8 + prof + wis"
                  hint="Empty: the class’s save DC"
                />
              )}
              <Sel label="Spends" v={a.uses} set={(v) => put({ uses: orNone(v) })} empty="Nothing" options={uses} />
              {a.uses && <Calc label="How many" optional v={a.cost} set={(cost) => put({ cost })} ph="1" />}
              <Sel
                label="Switches on"
                v={a.buff}
                set={(v) => put({ buff: orNone(v) })}
                empty="Nothing"
                options={[...forms, ...byName(content.buffs)]}
              />
              <Txt
                label="Condition on you"
                v={a.condition}
                set={(condition) => put({ condition })}
                list="ed-conds"
                ph="Invisible"
              />
              <Sel
                label="Casts"
                v={a.spell}
                set={(v) => put({ spell: orNone(v) })}
                empty="No spell"
                options={byName(content.spells)}
              />
              {kind === 'item' && (
                <Tick label="Uses up the item" v={a.consume} set={(b) => put({ consume: b || undefined })} />
              )}
            </div>
            <Area rows={2} label="Reminder" v={a.text} set={(text) => put({ text })} />
          </>
        )}
      </Rows>
      {!x.actions?.length && (
        <small>Left empty, actions are worked out from the text: “as a bonus action, you…”.</small>
      )}
      {choices && depth < 3 && (
        <Rows
          title="Choices to make"
          one="choice"
          rows={x.choices}
          set={(v) => set({ choices: v })}
          make={() => ({
            id: idFor(
              x.name ?? '',
              (x.choices ?? []).map((c: Any) => c.id),
              'choice',
            ),
            label: x.name || 'Choose',
            kind: 'option',
            count: '1',
            options: [],
          })}
          name={(c) => c.label}
          sub={(c) => `${describeFormula(c.count)}${c.options?.length ? ` of ${c.options.length}` : ''}`}
        >
          {(c, put) => (
            <ChoiceForm
              {...{ c, put, content, depth }}
              outer={[...uses.map(([k, n]): [string, string] => [`use:${k}`, n]), ...forms]}
            />
          )}
        </Rows>
      )}
      <Rows
        title="Numbers to show while playing"
        one="number"
        rows={x.values}
        set={(values) => set({ values })}
        make={() => ({ name: 'Save DC', value: '8 + prof + wis' })}
        name={(v) => v.name}
        sub={(v) => v.value}
      >
        {(v, put) => (
          <div class="edgrid">
            <Txt label="Name" v={v.name} set={(name) => put({ name })} />
            <Calc label="Value" v={v.value} set={(value) => put({ value })} />
          </div>
        )}
      </Rows>
    </div>
  );
}

const KINDS: [Choice['kind'], string][] = [
  ['option', 'From a list of options'],
  ['skill', 'Skills'],
  ['expertise', 'Expertise in skills'],
  ['ability', 'Ability score increases'],
  ['asi', 'Ability score improvement or feat'],
  ['feat', 'Feat'],
  ['language', 'Languages'],
  ['tool', 'Tools'],
  ['spell', 'Spells'],
  ['mastery', 'Weapon masteries'],
  ['subclass', 'Subclass'],
];

function ChoiceForm({
  c,
  put,
  content,
  depth,
  outer,
}: {
  c: Any;
  put: Set_;
  content: Content;
  depth: number;
  outer: [string, string][];
}) {
  const own = c.kind === 'option' && typeof c.from !== 'string';
  const only = Array.isArray(c.from) ? (c.from as string[]) : [];
  return (
    <>
      <div class="edgrid">
        <Txt label="Label" v={c.label} set={(label) => put({ label })} />
        <Sel
          label="Pick from"
          v={c.kind}
          set={(kind) =>
            put({ kind, from: undefined, options: undefined, spellLevel: undefined, maxSpellLevel: undefined })
          }
          options={KINDS}
        />
        <Calc
          label="How many"
          v={c.count}
          set={(count) => put({ count })}
          hint="Growing with level: step(classLevel, 1,2, 5,3)"
        />
        {c.kind === 'option' && (
          <Sel
            label="List"
            v={typeof c.from === 'string' ? c.from : ''}
            set={(v) => put({ from: orNone(v), options: v ? undefined : c.options })}
            empty="Its own, below"
            options={byName(content.optionSets)}
          />
        )}
        {c.kind === 'feat' && (
          <Txt
            label="Category"
            v={typeof c.from === 'string' ? c.from : ''}
            set={(v) => put({ from: orNone(v) })}
            hint="Empty: any feat"
          />
        )}
        {c.kind === 'ability' && (
          <>
            <Num label="Each adds" v={c.amount ?? 1} set={(amount) => put({ amount })} />
            <Tick label="The same one can be picked twice" v={c.repeat} set={(b) => put({ repeat: b || undefined })} />
          </>
        )}
        {c.kind === 'skill' && (
          <Sel
            label="Gives"
            v={c.grant ?? 'full'}
            set={(v) => put({ grant: v === 'full' ? undefined : v })}
            options={[
              ['full', 'Proficiency'],
              ['expertise', 'Expertise'],
            ]}
          />
        )}
        {c.kind === 'spell' && (
          <>
            <Num
              label="Exact spell level"
              v={c.spellLevel}
              set={(spellLevel) => put({ spellLevel })}
              hint="0 for cantrips"
            />
            <Calc label="Up to level" optional v={c.maxSpellLevel} set={(maxSpellLevel) => put({ maxSpellLevel })} />
          </>
        )}
      </div>
      {c.kind === 'skill' && (
        <Pickers label="Allowed (none ticked: any)" v={only} set={(from) => put({ from })} options={skills} />
      )}
      {c.kind === 'ability' && (
        <Pickers label="Allowed (none ticked: any)" v={only} set={(from) => put({ from })} options={abil} />
      )}
      {c.kind === 'spell' && (
        <Pickers
          label="From which spell lists (none ticked: any)"
          v={only}
          set={(from) => put({ from })}
          options={byName(content.classes).filter(([id]) => content.classes[id].spellcasting)}
        />
      )}
      {c.kind === 'spell' && (
        <Pickers
          label="From which schools (none ticked: any)"
          v={c.schools}
          set={(schools) => put({ schools: schools.length ? schools : undefined })}
          options={SCHOOLS.map((s): [string, string] => [s, s])}
        />
      )}
      {c.kind === 'spell' && (
        <Pickers
          label="Only these (none ticked: any)"
          v={c.only}
          set={(l) => put({ only: l.length ? (l as Choice['only']) : undefined })}
          options={[
            ['ritual', 'Rituals'],
            ['attack', 'With an attack roll'],
            ['action', 'That take an action'],
          ]}
        />
      )}
      {c.kind === 'spell' && (
        <div class="row">
          <Tick label="A cantrip will do as well" v={!!c.orCantrip} set={(b) => put({ orCantrip: b || undefined })} />
          <Tick
            label="Must be in the spellbook"
            v={!!c.book}
            set={(b) => put({ book: b ? (c.book ?? 'ready') : undefined })}
          />
          {c.book && (
            <Tick label="Always prepared" v={c.book === 'ready'} set={(b) => put({ book: b ? 'ready' : 'marked' })} />
          )}
        </div>
      )}
      {(c.kind === 'tool' || c.kind === 'language') && (
        <Words label="Allowed, separated by commas (empty: any)" v={only} set={(from) => put({ from })} />
      )}
      {own && (
        <Options
          rows={c.options}
          set={(options) => put({ options })}
          content={content}
          depth={depth + 1}
          outer={outer}
        />
      )}
      <Txt label="Note for the player" v={c.text} set={(text) => put({ text })} />
    </>
  );
}

export const Options = ({
  rows,
  set,
  content,
  depth = 0,
  outer = [],
}: {
  rows?: Option[];
  set: (l: Option[]) => void;
  content: Content;
  depth?: number;
  outer?: [string, string][];
}) => (
  <Rows
    title="Options"
    one="option"
    rows={rows as Any[]}
    set={set}
    make={() => ({
      id: idFor(
        'option',
        (rows ?? []).map((o) => o.id),
        'option',
      ),
      name: '',
      text: '',
    })}
    name={(o) => o.name}
    sub={(o) => o.prereqText && `needs ${o.prereqText}`}
  >
    {(o, put) => (
      <>
        <OptionBasics
          x={o}
          put={(p) =>
            put(
              named(
                o,
                p,
                (rows ?? []).map((y) => y.id),
              ),
            )
          }
        />
        <Rules x={o} set={(p) => put({ text: o.text, ...p })} content={content} depth={depth} outer={outer} />
      </>
    )}
  </Rows>
);

/** Something new takes its id from its name; the placeholder id shows it hasn't been named yet. */
export const named = (o: Any, p: Any, ids: string[]) => ({
  text: o.text ?? '',
  ...p,
  ...(p.name !== undefined && (!o.name || /^(option|feature)(-\d+)?$/.test(o.id) || o.id === slug(o.name))
    ? {
        id: idFor(
          p.name,
          ids.filter((i) => i !== o.id),
          o.id,
        ),
      }
    : {}),
});

const OptionBasics = ({ x, put }: { x: Any; put: Set_ }) => (
  <>
    <div class="edgrid">
      <Txt label="Name" v={x.name} set={(name) => put({ name })} />
      <Calc
        label="Requires"
        optional
        v={x.prereq}
        set={(prereq) => put({ prereq })}
        ph="classLevel >= 5"
        hint="A test, checked by the app"
      />
      <Txt label="Requires, in words" v={x.prereqText} set={(prereqText) => put({ prereqText })} ph="5th level" />
    </div>
    <Area label="Text" v={x.text} set={(text) => put({ text })} />
  </>
);
