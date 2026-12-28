/** A form for every kind of library entry. */
import { useMemo, useState } from 'preact/hooks';
import { INSTRUMENTS, LANGUAGES, TOOLS } from '../../shared/engine.ts';
import { spellFinder, spellTitle } from '../../shared/spells.ts';
import type { Content, PackList } from '../../shared/types.ts';
import { SCHOOLS, slug } from '../../shared/util.ts';
import { Bonuses, Casting, Features, Gear } from './classes.tsx';
import {
  abil,
  type Any,
  Area,
  byName,
  Calc,
  damage,
  F,
  Num,
  orNone,
  Pickers,
  Sel,
  type Set_,
  skills,
  Tick,
  Txt,
  Words,
} from './fields.tsx';
import { Dice, ItemFields, MonsterFields } from './items.tsx';
import { Effects, Options, PROF, Rules } from './rules.tsx';
import { errorText, Note } from '../ui.tsx';

/** What one entry of each list is called. */
export const ONE: Record<PackList, string> = {
  classes: 'Class',
  subclasses: 'Subclass',
  species: 'Species or race',
  subspecies: 'Subspecies or subrace',
  backgrounds: 'Background',
  feats: 'Feat',
  spells: 'Spell',
  items: 'Item',
  optionSets: 'Option list',
  buffs: 'Effect',
  monsters: 'Monster',
};

export const blank = (list: PackList): Any =>
  (
    ({
      classes: {
        hitDie: 8,
        saves: [],
        armor: [],
        weapons: ['simple'],
        skills: { count: 2, from: [] },
        subclassLevel: 3,
        features: [],
        text: '',
      },
      subclasses: { classId: '', features: [], text: '' },
      species: { size: 'Medium', speed: 30, features: [], languages: ['Common'], text: '' },
      subspecies: { speciesId: '', features: [], text: '' },
      backgrounds: { skills: [], features: [], text: '' },
      feats: { text: '' },
      spells: {
        level: 1,
        school: 'Evocation',
        classes: [],
        time: '1 action',
        range: '60 feet',
        components: 'V, S',
        duration: 'Instantaneous',
        text: '',
      },
      items: { kind: 'magic', text: '' },
      optionSets: { options: [] },
      buffs: { effects: [], text: '' },
      monsters: {
        size: 'Medium',
        type: 'humanoid',
        ac: 12,
        hp: 10,
        hpDice: '3d6',
        speed: '30 ft.',
        scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        cr: 0.25,
      },
    }) as Record<PackList, Any>
  )[list];

/** Empty optional fields are left out of the file; these the format needs. */
const KEEP = new Set([
  'name',
  'text',
  'label',
  'target',
  'on',
  'value',
  'effects',
  'formula',
  'max',
  'count',
  'spell',
  'properties',
  'dice',
  'type',
]);

export const clean = (o: Any): Any =>
  Object.fromEntries(
    Object.entries(o).filter(
      ([k, v]) => v !== undefined && (KEEP.has(k) || (v !== '' && !(Array.isArray(v) && !v.length))),
    ),
  );

/** The same, but fields the format needs stay even when empty. */
const NEED: Record<string, unknown> = {
  text: '',
  name: '',
  effects: [],
  features: [],
  options: [],
  label: '',
  saves: [],
  armor: [],
  weapons: [],
  skills: [],
  classes: [],
  target: '',
  on: '',
  value: '',
  spell: '',
  size: '',
  type: '',
  speed: '',
};

const merge = (e: Any, p: Any, need: string[]) => {
  const o = clean({ ...e, ...p });
  for (const k of need) if (o[k] === undefined) o[k] = NEED[k];
  return o;
};

/** Spells by name, comma separated. Any name the spell goes by will do; one that isn't here yet is kept for later. */
export function SpellNames({ v = [], set, content }: { v?: string[]; set: (s: string[]) => void; content: Content }) {
  const [t, setT] = useState<string | null>(null);
  const find = useMemo(() => spellFinder(content.spells), [content]);
  const lacking = v.filter((s) => !content.spells[s]);
  return (
    <F
      label="These spells"
      hint={
        lacking.length
          ? `Not in the library yet: ${lacking.map(spellTitle).join(', ')}`
          : 'Names, separated by commas. They still have to be learned or prepared.'
      }
    >
      <textarea
        rows={3}
        value={t ?? v.map((s) => content.spells[s]?.name ?? spellTitle(s)).join(', ')}
        onInput={(e) => {
          const x = e.currentTarget.value;
          setT(x);
          set([
            ...new Set(
              x
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .map((s) => find(s) ?? slug(s))
                .filter(Boolean),
            ),
          ]);
        }}
        onBlur={() => setT(null)}
      />
    </F>
  );
}

export function EntryForm({
  list,
  e,
  onChange,
  content,
  also = [],
  lockId,
}: {
  list: PackList;
  e: Any;
  onChange: (e: Any) => void;
  content: Content;
  /** entries being imported alongside, that this one may belong to */ also?: {
    list: PackList;
    id: string;
    name: string;
  }[];
  lockId?: boolean;
}) {
  const [json, setJson] = useState<string | null>(null);
  const [bad, setBad] = useState('');
  const need: Record<PackList, string[]> = {
    classes: ['saves', 'armor', 'weapons', 'features', 'name'],
    subclasses: ['features', 'name'],
    species: ['features', 'name'],
    subspecies: ['features', 'name'],
    backgrounds: ['skills', 'features', 'name'],
    feats: ['text', 'name'],
    spells: ['classes', 'text', 'name'],
    items: ['name'],
    optionSets: ['options', 'name'],
    buffs: ['effects', 'name'],
    monsters: ['name', 'size', 'type', 'speed'],
  };
  const set: Set_ = (p) => onChange(merge(e, p, need[list]));
  const with_ = (l: 'classes' | 'species'): [string, string][] => {
    const m = new Map([
      ...byName(content[l]),
      ...also.filter((a) => a.list === l).map((a): [string, string] => [a.id, a.name]),
    ]);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  };
  const casters = byName(content.classes).filter(([id]) => content.classes[id].spellcasting);
  if (json !== null)
    return (
      <div class="stack tight">
        <F label="JSON" hint="The exact file format, described in docs/CONTENT-FORMAT.md">
          <textarea
            spellcheck={false}
            class="mono"
            style={{ minHeight: '26rem' }}
            value={json}
            onInput={(ev) => setJson(ev.currentTarget.value)}
          />
        </F>
        {bad && <Note bad>{bad}</Note>}
        <div class="row">
          <button
            type="button"
            class="primary"
            onClick={() => {
              try {
                const v = JSON.parse(json);
                if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('It has to be one entry in { }.');
                onChange(lockId ? { ...v, id: e.id } : v);
                setJson(null);
                setBad('');
              } catch (x) {
                setBad(errorText(x));
              }
            }}
          >
            Use this
          </button>
          <button
            type="button"
            onClick={() => {
              setJson(null);
              setBad('');
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  return (
    <div class="stack editor">
      <datalist id="ed-damage">
        {damage.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id="ed-conds">
        {[
          'blinded',
          'charmed',
          'deafened',
          'exhausted',
          'frightened',
          'grappled',
          'incapacitated',
          'paralyzed',
          'petrified',
          'poisoned',
          'prone',
          'restrained',
          'stunned',
          'put to sleep',
        ].map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id="ed-tools">
        {[...TOOLS, ...INSTRUMENTS].map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id="ed-langs">
        {LANGUAGES.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <div class="edgrid">
        <Txt label="Name" v={e.name} set={(name) => set({ name, ...(lockId ? {} : { id: slug(name) }) })} />
        {list === 'subclasses' && (
          <Sel
            label="Class"
            v={e.classId}
            set={(classId) => set({ classId })}
            empty="Choose…"
            options={with_('classes')}
          />
        )}
        {list === 'subspecies' && (
          <Sel
            label="Species"
            v={e.speciesId}
            set={(speciesId) => set({ speciesId })}
            empty="Choose…"
            options={with_('species')}
          />
        )}
        {list !== 'buffs' && (
          <Txt label="Source" v={e.source} set={(source) => set({ source })} ph="Homebrew, or a book’s name" />
        )}
      </div>
      {list !== 'spells' && (
        <Area
          label="Description"
          v={e.text}
          set={(text) => set({ text })}
          rows={list === 'feats' || list === 'items' ? 6 : 3}
        />
      )}

      {list === 'classes' && (
        <>
          <div class="edgrid">
            <Sel
              label="Hit die"
              v={String(e.hitDie)}
              set={(v) => set({ hitDie: Number(v) })}
              options={['6', '8', '10', '12'].map((d) => [d, `d${d}`])}
            />
            <Num
              label="Subclass at level"
              min={1}
              v={e.subclassLevel}
              set={(n) => set({ subclassLevel: Math.min(20, Math.max(1, n ?? 3)) })}
            />
            <Txt
              label="Subclasses are called"
              v={e.subclassLabel}
              set={(subclassLabel) => set({ subclassLabel })}
              ph="Martial Archetype"
            />
            <Num
              label="Skills to choose"
              min={0}
              v={e.skills?.count}
              set={(n) => set({ skills: { ...e.skills, count: n ?? 0 } })}
            />
          </div>
          <Pickers label="Saving throws (two)" v={e.saves} set={(saves) => set({ saves })} options={abil} />
          <Pickers
            label="Skills to choose from"
            v={e.skills?.from}
            set={(from) => set({ skills: { count: e.skills?.count ?? 2, from } })}
            options={skills}
          />
          <Pickers label="Armor" v={e.armor} set={(armor) => set({ armor })} options={PROF.armor!} />
          <div class="edgrid">
            <Words
              label="Weapons"
              v={e.weapons}
              set={(weapons) => set({ weapons: weapons.map((w) => slug(w)) })}
              hint="simple, martial, or names such as longsword"
            />
            <Words label="Tools" v={e.tools} set={(tools) => set({ tools })} list="ed-tools" />
            <Calc
              label="Multiclassing requires"
              optional
              v={e.multiclass?.prereq}
              set={(prereq) => set({ multiclass: { ...e.multiclass, prereq: orNone(prereq) } })}
              ph="strScore >= 13"
            />
            <Txt
              label="Multiclassing requires, in words"
              v={e.multiclass?.prereqText}
              set={(prereqText) => set({ multiclass: { ...e.multiclass, prereqText: orNone(prereqText) } })}
              ph="Strength 13"
            />
          </div>
        </>
      )}
      {(list === 'classes' || list === 'subclasses') && (
        <Casting
          v={e.spellcasting}
          set={(spellcasting) => set({ spellcasting })}
          content={content}
          self={list === 'classes' ? e.id : e.classId}
        />
      )}
      {(list === 'species' || list === 'subspecies') && (
        <>
          <div class="edgrid">
            {list === 'species' && (
              <Sel
                label="Size"
                v={e.size}
                set={(size) => set({ size })}
                options={['Tiny', 'Small', 'Medium', 'Small or Medium', 'Large'].map((s) => [s, s])}
              />
            )}
            <Num
              label="Speed"
              min={0}
              v={e.speed}
              set={(speed) => set({ speed: speed ?? (list === 'species' ? 30 : undefined) })}
              hint={list === 'subspecies' ? 'Only if it differs' : undefined}
            />
            <Words label="Languages" v={e.languages} set={(languages) => set({ languages })} list="ed-langs" />
            {list === 'species' && (
              <Txt
                label="Subspecies are called"
                v={e.subspeciesLabel}
                set={(subspeciesLabel) => set({ subspeciesLabel })}
                ph={content.edition === '2014' ? 'Subrace' : 'Lineage'}
              />
            )}
          </div>
          <Bonuses v={e.abilities} set={(abilities) => set({ abilities })} />
          {list === 'subspecies' && !!content.species[e.speciesId]?.features.length && (
            <Pickers
              label={`Traits of the ${content.species[e.speciesId].name} it doesn’t have`}
              v={e.replaces}
              set={(replaces) => set({ replaces: replaces.length ? replaces : undefined })}
              options={content.species[e.speciesId].features.map((f): [string, string] => [f.id, f.name])}
            />
          )}
        </>
      )}
      {list === 'backgrounds' && (
        <>
          <Pickers label="Skills" v={e.skills} set={(s) => set({ skills: s })} options={skills} />
          <div class="edgrid">
            <Words label="Tools" v={e.tools} set={(tools) => set({ tools })} list="ed-tools" />
            <Words label="Languages" v={e.languages} set={(languages) => set({ languages })} list="ed-langs" />
            <Sel
              label="Feat"
              v={e.feat}
              set={(v) => set({ feat: orNone(v) })}
              empty="None"
              options={byName(content.feats)}
            />
          </div>
          {content.edition === '2024' && (
            <Pickers
              label="Can raise (three abilities)"
              v={e.abilityOptions}
              set={(abilityOptions) => set({ abilityOptions })}
              options={abil}
            />
          )}
        </>
      )}
      {(list === 'classes' || list === 'backgrounds') && (
        <Gear rows={e.equipment} set={(equipment) => set({ equipment })} content={content} />
      )}
      {e.features && list !== 'feats' && (
        <Features
          rows={e.features}
          set={(features) => set({ features })}
          content={content}
          classId={list === 'subclasses' ? e.classId : e.id}
          levels={list === 'classes' || list === 'subclasses'}
        />
      )}
      {list === 'feats' && (
        <>
          <div class="edgrid">
            <Txt
              label="Category"
              v={e.category}
              set={(category) => set({ category: category.toLowerCase() })}
              hint={content.edition === '2024' ? 'origin, general, fighting-style or epic-boon' : 'Usually empty'}
            />
            <Num label="From level" v={e.level} set={(level) => set({ level })} />
            <Calc label="Requires" optional v={e.prereq} set={(prereq) => set({ prereq })} ph="strScore >= 13" />
            <Txt label="Requires, in words" v={e.prereqText} set={(prereqText) => set({ prereqText })} />
            <Tick
              label="Can be taken more than once"
              v={e.repeatable}
              set={(b) => set({ repeatable: b || undefined })}
            />
          </div>
          <Rules x={e} set={set} content={content} />
        </>
      )}
      {list === 'spells' && (
        <>
          <div class="edgrid">
            <Sel
              label="Level"
              v={String(e.level)}
              set={(v) => set({ level: Number(v) })}
              options={Array.from({ length: 10 }, (_, i) => [String(i), i ? `Level ${i}` : 'Cantrip'])}
            />
            <Sel label="School" v={e.school} set={(school) => set({ school })} options={SCHOOLS.map((s) => [s, s])} />
            <Txt label="Casting time" v={e.time} set={(time) => set({ time })} />
            <Txt label="Range" v={e.range} set={(range) => set({ range })} />
            <Txt label="Components" v={e.components} set={(components) => set({ components })} />
            <Txt label="Material" v={e.material} set={(material) => set({ material })} />
            <Txt label="Duration" v={e.duration} set={(duration) => set({ duration })} />
            <Tick label="Concentration" v={e.concentration} set={(b) => set({ concentration: b || undefined })} />
            <Tick label="Ritual" v={e.ritual} set={(b) => set({ ritual: b || undefined })} />
          </div>
          <Pickers label="On whose spell list" v={e.classes} set={(classes) => set({ classes })} options={casters} />
          <Area label="Text" v={e.text} set={(text) => set({ text })} rows={8} />
          <Area label="At higher levels" v={e.higher} set={(higher) => set({ higher })} rows={2} />
          <div class="edgrid">
            <Sel
              label="Attack roll"
              v={e.attack}
              set={(v) => set({ attack: orNone(v) })}
              empty="None"
              options={[
                ['melee', 'Melee'],
                ['ranged', 'Ranged'],
              ]}
            />
            <Sel label="Saving throw" v={e.save} set={(v) => set({ save: orNone(v) })} empty="None" options={abil} />
            <Txt label="Damage type" v={e.damageType} set={(damageType) => set({ damageType })} list="ed-damage" />
            <Tick label="Heals instead" v={e.heals} set={(b) => set({ heals: b || undefined })} />
            <Sel
              label="Switches on for the target"
              v={e.buff}
              set={(v) => set({ buff: orNone(v) })}
              empty="Nothing"
              options={byName(content.buffs)}
            />
          </div>
          <Dice v={e.dice} set={(dice) => set({ dice })} />
        </>
      )}
      {list === 'items' && <ItemFields e={e} set={set} content={content} />}
      {list === 'optionSets' && <Options rows={e.options} set={(options) => set({ options })} content={content} />}
      {list === 'buffs' && (
        <>
          <Tick label="Needs concentration" v={e.concentration} set={(b) => set({ concentration: b || undefined })} />
          <Effects
            title="While it’s on"
            rows={e.effects}
            set={(effects) => set({ effects })}
            content={content}
            forms={[]}
          />
        </>
      )}
      {list === 'monsters' && <MonsterFields e={e} set={set} />}
      <div>
        <button type="button" class="quiet" onClick={() => setJson(JSON.stringify(e, null, 2))}>
          Edit as JSON
        </button>
      </div>
    </div>
  );
}
