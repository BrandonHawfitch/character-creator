/** Forms for every kind of library entry. Used by the DM workshop and to correct an import before saving it. */
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { INSTRUMENTS, LANGUAGES, signed, TOOLS } from '../shared/engine.ts';
import { checkFormula } from '../shared/formula.ts';
import { unfinished } from '../shared/unfinished.ts';
import { DAMAGE, describeEffect, describeFormula } from '../shared/import/effects.ts';
import { parseGear } from '../shared/import/gear.ts';
import { readRules, RULE_KEYS } from '../shared/import/reread.ts';
import { ABILITIES, ABILITY_NAMES, POWER_LISTS, SKILLS, type Action, type Buff, type Choice, type Content, type Effect, type Feature, type GearChoice, type Option, type PackList, type Power, type Resource, type Spellcasting } from '../shared/types.ts';
import { slug } from '../shared/util.ts';
import { crText, readPower } from '../shared/monsters.ts';
import { PicturePick } from './statblock.tsx';
import { errorText, Icon, Note } from './ui.tsx';

type Any = Record<string, any>;
type Set_ = (p: Any) => void;
/** What one entry of each list is called. */
export const ONE: Record<PackList, string> = { classes: 'Class', subclasses: 'Subclass', species: 'Species or race', subspecies: 'Subspecies or subrace', backgrounds: 'Background', feats: 'Feat', spells: 'Spell', items: 'Item', optionSets: 'Option list', buffs: 'Effect', monsters: 'Monster' };
export const blank = (list: PackList): Any => ({
  classes: { hitDie: 8, saves: [], armor: [], weapons: ['simple'], skills: { count: 2, from: [] }, subclassLevel: 3, features: [], text: '' },
  subclasses: { classId: '', features: [], text: '' }, species: { size: 'Medium', speed: 30, features: [], languages: ['Common'], text: '' }, subspecies: { speciesId: '', features: [], text: '' },
  backgrounds: { skills: [], features: [], text: '' }, feats: { text: '' }, spells: { level: 1, school: 'Evocation', classes: [], time: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', text: '' },
  items: { kind: 'magic', text: '' }, optionSets: { options: [] }, buffs: { effects: [], text: '' }, monsters: { size: 'Medium', type: 'humanoid', ac: 12, hp: 10, hpDice: '3d6', speed: '30 ft.', scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, cr: 0.25 },
} as Record<PackList, Any>)[list];

// ---------------------------------------------------------------- fields

const F = ({ label, hint, bad, children }: { label: string; hint?: ComponentChildren; bad?: string | null; children: ComponentChildren }) => <label class="field"><span>{label}</span>{children}{bad ? <small class="danger">{bad}</small> : hint && <small>{hint}</small>}</label>;
const Txt = ({ label, v, set, hint, ph, list }: { label: string; v?: string; set: (s: string) => void; hint?: string; ph?: string; list?: string }) => <F label={label} hint={hint}><input value={v ?? ''} placeholder={ph} list={list} onInput={(e) => set(e.currentTarget.value)} /></F>;
const Area = ({ label, v, set, hint, rows = 5 }: { label: string; v?: string; set: (s: string) => void; hint?: string; rows?: number }) => <F label={label} hint={hint}><textarea rows={rows} value={v ?? ''} onInput={(e) => set(e.currentTarget.value)} /></F>;
/** A number that may be left empty. */
const Num = ({ label, v, set, hint, min = -999 }: { label: string; v?: number; set: (n: number | undefined) => void; hint?: string; min?: number }) => <F label={label} hint={hint}><input type="number" min={min} value={v ?? ''} onInput={(e) => { const t = e.currentTarget.value; set(t === '' || !Number.isFinite(Number(t)) ? undefined : Number(t)); }} /></F>;
const Sel = ({ label, v, set, options, empty, hint }: { label: string; v?: string; set: (s: string) => void; options: [string, string][]; empty?: string; hint?: string }) => <F label={label} hint={hint}><select value={v ?? ''} onChange={(e) => set(e.currentTarget.value)}>{empty !== undefined && <option value="">{empty}</option>}{v && !options.some(([k]) => k === v) && <option value={v}>{v.replace(/-/g, ' ')}</option>}{options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></F>;
const Tick = ({ label, v, set }: { label: string; v?: boolean; set: (b: boolean) => void }) => <label class="check"><input type="checkbox" checked={!!v} onChange={() => set(!v)} />{label}</label>;
/** Several values, comma separated. Kept as typed until you leave the box. */
function Words({ label, v = [], set, hint, list }: { label: string; v?: string[]; set: (s: string[]) => void; hint?: string; list?: string }) {
  const [t, setT] = useState<string | null>(null);
  return <F label={label} hint={hint}><input value={t ?? v.join(', ')} list={list} onInput={(e) => { const x = e.currentTarget.value; setT(x); set(x.split(',').map((s) => s.trim()).filter(Boolean)); }} onBlur={() => setT(null)} /></F>;
}
const Pickers = ({ label, v = [], set, options }: { label: string; v?: string[]; set: (s: string[]) => void; options: [string, string][] }) => <fieldset class="field"><legend>{label}</legend><div class="chips">{options.map(([k, n]) => <button type="button" key={k} class="chip" aria-pressed={v.includes(k)} onClick={() => set(v.includes(k) ? v.filter((x) => x !== k) : [...v, k])}>{v.includes(k) && <Icon n="check" />}{n}</button>)}</div></fieldset>;
const Calc = ({ label, v, set, hint, ph, optional }: { label: string; v?: string; set: (s: string) => void; hint?: string; ph?: string; optional?: boolean }) => {
  const bad = v?.trim() ? checkFormula(v) : optional ? null : 'Needed';
  return <F label={label} bad={bad} hint={v && /[a-z(]/i.test(v) ? describeFormula(v) : hint}><input spellcheck={false} class="mono" value={v ?? ''} placeholder={ph} onInput={(e) => set(e.currentTarget.value)} /></F>;
};
const orNone = (s: string) => s || undefined;
const abil: [string, string][] = ABILITIES.map((a) => [a, ABILITY_NAMES[a]]);
const skills: [string, string][] = Object.entries(SKILLS).map(([k, s]) => [k, s.name]);
const damage = DAMAGE.split('|');
const byName = (l: Record<string, { id: string; name: string }>): [string, string][] => Object.values(l).map((x): [string, string] => [x.id, x.name]).sort((a, b) => a[1].localeCompare(b[1]));

/** A list of things that each open to a small form. */
function Rows({ title, one, rows = [], set, name, sub, make, children, open: start }: { title?: string; one: string; rows?: Any[]; set: (l: any[]) => void; name: (x: Any) => ComponentChildren; sub?: (x: Any) => ComponentChildren; make: () => Any; children: (x: Any, put: Set_, i: number) => ComponentChildren; open?: number }) {
  const [open, setOpen] = useState<number | null>(start ?? null);
  const put = (i: number) => (p: Any) => set(rows.map((r, j) => (j === i ? clean({ ...r, ...p }) : r)));
  const move = (i: number, d: number) => { const l = [...rows]; [l[i], l[i + d]] = [l[i + d], l[i]]; set(l); setOpen(i + d); };
  return <div class="edrows">{title && <h4>{title}</h4>}
    {rows.map((r, i) => <div class={`edrow${open === i ? ' open' : ''}`} key={i}><div class="row edhead"><button type="button" class="rowname grow" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><Icon n={open === i ? 'down' : 'right'} /><span>{name(r) || <i>Unnamed</i>}{sub && <small> {sub(r)}</small>}</span></button>
      {open === i && rows.length > 1 && <><button type="button" class="iconbtn" disabled={!i} aria-label="Move up" onClick={() => move(i, -1)}><Icon n="up" /></button><button type="button" class="iconbtn" disabled={i === rows.length - 1} aria-label="Move down" onClick={() => move(i, 1)}><Icon n="dn" /></button></>}
      <button type="button" class="iconbtn" aria-label={`Remove this ${one}`} onClick={() => { set(rows.filter((_, j) => j !== i)); setOpen(null); }}><Icon n="close" /></button></div>
      {open === i && <div class="edbody">{children(r, put(i), i)}</div>}</div>)}
    <div><button type="button" class="quiet" onClick={() => { set([...rows, make()]); setOpen(rows.length); }}><Icon n="plus" />Add {/^[aeiou]/i.test(one) ? 'an' : 'a'} {one}</button></div></div>;
}
/** Empty optional fields are left out of the file; these the format needs. */
const KEEP = new Set(['name', 'text', 'label', 'target', 'on', 'value', 'effects', 'formula', 'max', 'count', 'spell', 'properties', 'dice', 'type']);
const clean = (o: Any): Any => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && (KEEP.has(k) || (v !== '' && !(Array.isArray(v) && !v.length)))));
/** The same, but fields the format needs stay even when empty. */
const NEED: Record<string, unknown> = { text: '', name: '', effects: [], features: [], options: [], label: '', saves: [], armor: [], weapons: [], skills: [], classes: [], target: '', on: '', value: '', spell: '', size: '', type: '', speed: '' };
const merge = (e: Any, p: Any, need: string[]) => { const o = clean({ ...e, ...p }); for (const k of need) if (o[k] === undefined) o[k] = NEED[k]; return o; };

// ---------------------------------------------------------------- effects

const TYPES: [Effect['type'], string, Any][] = [
  ['bonus', 'Bonus or penalty to a number', { target: 'ac', value: '1' }], ['set', 'Set a number (if higher)', { target: 'speed.fly', value: '30' }], ['ac', 'Another way to work out AC', { formula: '13 + dex' }],
  ['ability', 'Raise an ability score', { ability: 'str', value: 1 }], ['proficiency', 'Proficiency', { kind: 'skill', value: 'perception' }], ['spell', 'A spell that’s always ready', { spell: '' }], ['sense', 'Sense', { name: 'Darkvision', range: 60 }],
  ['defense', 'Resistance or immunity', { kind: 'resistance', value: 'fire' }], ['advantage', 'Advantage or disadvantage', { on: 'save' }], ['attacks', 'Extra attacks', { count: '2' }], ['crit', 'Wider critical range', { range: 19 }], ['unarmed', 'Unarmed strike', { die: '4' }],
];
const TARGETS: [string, string][] = [['ac', 'Armor Class'], ['hp', 'Maximum HP'], ['speed', 'Speed'], ['initiative', 'Initiative'], ['attack', 'All attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'], ['attack.this', 'Attacks with this weapon'], ['damage', 'All weapon damage'], ['damage.melee', 'Melee damage'], ['damage.ranged', 'Ranged damage'], ['damage.onehanded', 'One-handed melee damage'], ['damage.unarmed', 'Unarmed damage'], ['damage.this', 'Damage with this weapon'], ['spell-attack', 'Spell attacks'], ['spell-dc', 'Spell save DC'], ['save', 'All saving throws'], ...abil.map(([k, n]): [string, string] => [`save.${k}`, `${n} saves`]), ['check', 'All ability checks'], ...abil.map(([k, n]): [string, string] => [`check.${k}`, `${n} checks`]), ...skills.map(([k, n]): [string, string] => [`skill.${k}`, n]), ['passive-perception', 'Passive Perception']];
const SETS: [string, string][] = [['speed', 'Walking speed'], ['speed.fly', 'Flying speed'], ['speed.swim', 'Swimming speed'], ['speed.climb', 'Climbing speed'], ['speed.burrow', 'Burrowing speed'], ...abil.map(([k, n]): [string, string] => [`score.${k}`, `${n} score`]), ['ac', 'Armor Class']];
const ONS: [string, string][] = [...TARGETS.filter(([k]) => /^(save|check|skill|attack|initiative)/.test(k) && k !== 'attack.this'), ['death', 'Death saves']];
const PROF: Record<string, [string, string][] | undefined> = { skill: skills, save: abil, armor: [['light', 'Light armor'], ['medium', 'Medium armor'], ['heavy', 'Heavy armor'], ['shield', 'Shields']] };
const WHENS: [string, string][] = [["armor == 'none'", 'Wearing no armor'], ["armor == 'none' and not shield", 'No armor and no shield'], ["armor != 'none'", 'Wearing armor'], ["armor != 'heavy'", 'Not in heavy armor'], ['shield', 'Holding a shield']];

function EffectForm({ e, put, content, forms }: { e: Any; put: Set_; content: Content; forms: [string, string][] }) {
  const type = e.type as Effect['type'];
  const whens = [...WHENS, ...forms.map(([id, n]): [string, string] => [`active('${id}')`, `While ${n} is on`])];
  const when = <Sel label="Only when" v={e.when} set={(v) => put({ when: orNone(v) })} empty="Always" options={whens} />;
  return <><Sel label="What it does" v={type} set={(t) => { const d = TYPES.find((x) => x[0] === t)![2]; put({ ...Object.fromEntries(Object.keys(e).map((k) => [k, undefined])), type: t, ...d }); }} options={TYPES.map(([k, n]) => [k, n])} />
    <div class="edgrid">
      {type === 'bonus' && <><Sel label="To" v={e.target} set={(target) => put({ target })} options={TARGETS} /><Calc label="How much" v={e.value} set={(value) => put({ value })} hint="A number or a formula, such as prof or max(1, cha). Dice in quotes: '1d4 fire'" /></>}
      {type === 'set' && <><Sel label="Set" v={e.target} set={(target) => put({ target })} options={SETS} /><Calc label="To" v={e.value} set={(value) => put({ value })} /></>}
      {type === 'ac' && <><Calc label="AC is" v={e.formula} set={(formula) => put({ formula })} /><Tick label="A shield can be added" v={e.shield !== false} set={(b) => put({ shield: b ? undefined : false })} /></>}
      {type === 'ability' && <><Sel label="Ability" v={e.ability} set={(ability) => put({ ability })} options={abil} /><Num label="By" v={e.value} set={(value) => put({ value: value ?? 0 })} /><Num label="Up to" v={e.max} set={(max) => put({ max })} hint="Empty: 20" /></>}
      {type === 'proficiency' && <><Sel label="Kind" v={e.kind} set={(kind) => put({ kind, value: ({ skill: 'perception', save: 'con', armor: 'light', weapon: 'martial', tool: "Thieves' tools", language: 'Elvish' } as Any)[kind] })} options={[['skill', 'Skill'], ['save', 'Saving throw'], ['armor', 'Armor'], ['weapon', 'Weapon'], ['tool', 'Tool'], ['language', 'Language']]} />
        {PROF[e.kind] ? <Sel label="In" v={e.value} set={(value) => put({ value })} options={PROF[e.kind]!} /> : e.kind === 'weapon' ? <Sel label="With" v={e.value} set={(value) => put({ value })} options={[['simple', 'Simple weapons'], ['martial', 'Martial weapons'], ...byName(content.items).filter(([id]) => content.items[id].kind === 'weapon')]} /> : <Txt label="Which" v={e.value} set={(value) => put({ value })} list={e.kind === 'tool' ? 'ed-tools' : 'ed-langs'} />}
        <Sel label="How well" v={e.level ?? 'full'} set={(v) => put({ level: v === 'full' ? undefined : v })} options={[['half', 'Half'], ['full', 'Proficient'], ['expertise', 'Expertise']]} /></>}
      {type === 'spell' && <><Sel label="Spell" v={e.spell} set={(spell) => put({ spell })} empty="Choose…" options={byName(content.spells)} /><Sel label="Cast with" v={e.ability} set={(v) => put({ ability: orNone(v) })} empty="The class’s ability" options={abil} /><Txt label="Note" v={e.note} set={(note) => put({ note })} ph="once per long rest" /></>}
      {type === 'sense' && <><Txt label="Sense" v={e.name} set={(name) => put({ name })} /><Num label="Range in feet" v={e.range} set={(range) => put({ range: range ?? 0 })} min={0} /></>}
      {type === 'defense' && <><Sel label="Kind" v={e.kind} set={(kind) => put({ kind })} options={[['resistance', 'Resistance to'], ['immunity', 'Immunity to'], ['vulnerability', 'Vulnerability to'], ['condition', 'Can’t be (condition)']]} /><Txt label="What" v={e.value} set={(value) => put({ value })} list={e.kind === 'condition' ? 'ed-conds' : 'ed-damage'} /></>}
      {type === 'advantage' && <><Sel label="Which" v={e.dis ? 'dis' : 'adv'} set={(v) => put({ dis: v === 'dis' || undefined })} options={[['adv', 'Advantage'], ['dis', 'Disadvantage']]} /><Sel label="On" v={e.on} set={(on) => put({ on })} options={ONS} /><Txt label="Only for (shown as a reminder)" v={e.note} set={(note) => put({ note })} ph="against poison" /></>}
      {type === 'attacks' && <Calc label="Attacks per action" v={e.count} set={(count) => put({ count })} />}
      {type === 'crit' && <Num label="Critical hits from" v={e.range} set={(range) => put({ range: range ?? 20 })} />}
      {type === 'unarmed' && <><Calc label="Die size" v={e.die} set={(die) => put({ die })} hint="6 means a d6" /><Tick label="Can use Dexterity" v={e.dex} set={(b) => put({ dex: b || undefined })} /></>}
      {'sense ability proficiency attacks crit'.split(' ').includes(type) ? null : when}
    </div></>;
}
const Effects = ({ rows, set, content, forms, title = 'Always on' }: { rows?: Effect[]; set: (l: Effect[]) => void; content: Content; forms: [string, string][]; title?: string }) => <Rows title={title} one="effect" rows={rows as Any[]} set={set} make={() => ({ type: 'bonus', target: 'ac', value: '1' })} name={(e) => { try { return describeEffect(e as Effect); } catch { return 'Not finished'; } }}>{(e, put) => <EffectForm {...{ e, put, content, forms }} />}</Rows>;

// ---------------------------------------------------------------- everything a feature can hold

/** Ids inside an entry are made from names, and stay put once something refers to them. */
const idFor = (name: string, taken: string[], first: string) => { const b = slug(name) || first; let id = b; for (let n = 2; taken.includes(id); n++) id = `${b}-${n}`; return id; };
interface Mx { x: Any; set: Set_; content: Content; kind?: 'feature' | 'item'; classId?: string; choices?: boolean; outer?: [string, string][]; depth?: number }
export function Rules({ x, set, content, kind = 'feature', classId, choices = true, outer = [], depth = 0 }: Mx) {
  const [said, setSaid] = useState('');
  const uses: [string, string][] = [...(x.resources ?? []).map((r: Resource): [string, string] => [r.id, r.name]), ...outer.filter(([k]) => k.startsWith('use:')).map(([k, n]): [string, string] => [k.slice(4), n])];
  const forms: [string, string][] = [...(x.buffs ?? []).map((b: Buff): [string, string] => [b.id, b.name]), ...outer.filter(([k]) => !k.startsWith('use:'))];
  const has = RULE_KEYS.some((k) => x[k]?.length);
  const read = () => {
    const r = readRules(kind, { id: x.id || slug(x.name ?? '') || 'x', name: x.name ?? '', text: x.text ?? '', level: x.level }, content, classId) as Any;
    const n = RULE_KEYS.reduce((a, k) => a + (r[k]?.length ?? 0), 0) + (r.bonus ? 1 : 0);
    if (n) set({ ...Object.fromEntries(RULE_KEYS.map((k) => [k, undefined])), ...r });
    setSaid(n ? `Found ${n} ${n === 1 ? 'rule' : 'rules'}. Check them below.` : 'Nothing in the wording was recognized. Add what it does below.');
  };
  return <div class="edrules"><div class="row"><button type="button" onClick={read} disabled={!x.text?.trim()}>{has ? 'Read the rules from the text again' : 'Read the rules from the text'}</button>{said && <small role="status">{said}</small>}</div>
    <Effects rows={x.effects} set={(effects) => set({ effects })} content={content} forms={forms} />
    <Rows title={kind === 'item' ? 'Charges' : 'Limited uses'} one={kind === 'item' ? 'set of charges' : 'limited use'} rows={x.resources} set={(resources) => set({ resources })} make={() => ({ id: idFor(x.name ?? '', (x.resources ?? []).map((r: Any) => r.id), 'uses'), name: x.name || 'Uses', max: '1', reset: 'long' })} name={(r) => r.name} sub={(r) => `${describeFormula(r.max)}, back on a ${r.reset === 'none' ? 'roll or by hand' : `${r.reset} rest`}`}>{(r, put) => <div class="edgrid"><Txt label="Name" v={r.name} set={(name) => put({ name })} /><Calc label="How many" v={r.max} set={(max) => put({ max })} hint="A number, or prof, or max(1, cha)" /><Sel label="Comes back" v={r.reset} set={(reset) => put({ reset })} options={[['short', 'After a short or long rest'], ['long', 'After a long rest'], ['none', 'Not by itself']]} /><Calc label="Die size" optional v={r.die} set={(die) => put({ die })} hint="If it’s a pool of dice: 8 means d8" />{kind === 'item' ? <Txt label="Regains at dawn" v={r.regain} set={(regain) => put({ regain })} ph="1d6 + 1" /> : <Calc label="Regains on a short rest" optional v={r.shortRegain} set={(shortRegain) => put({ shortRegain })} hint="For long-rest uses that partly recover" />}</div>}</Rows>
    <Rows title="Switched on during play" one="switch" rows={x.buffs} set={(buffs) => set({ buffs })} make={() => ({ id: idFor(x.name ?? '', (x.buffs ?? []).map((b: Any) => b.id), 'on'), name: x.name || 'Effect', effects: [] })} name={(b) => b.name} sub={(b) => (b.effects as Effect[]).map((e) => { try { return describeEffect(e); } catch { return '…'; } }).join('; ')}>{(b, put) => <><div class="edgrid"><Txt label="Name" v={b.name} set={(name) => put({ name })} /><Sel label="Spends" v={b.uses} set={(v) => put({ uses: orNone(v) })} empty="Nothing" options={uses} /><Tick label="Needs concentration" v={b.concentration} set={(c) => put({ concentration: c || undefined })} /></div><Txt label="Reminder" v={b.text} set={(text) => put({ text })} /><Effects title="While it’s on" rows={b.effects} set={(effects) => put({ effects })} content={content} forms={[]} /></>}</Rows>
    <Rows title="Actions" one="action" rows={x.actions} set={(actions) => set({ actions })} make={() => ({ id: idFor(x.name ?? '', (x.actions ?? []).map((a: Any) => a.id), 'action'), name: x.name || 'Action', time: 'action' })} name={(a) => a.name} sub={(a) => ({ action: 'action', bonus: 'bonus action', reaction: 'reaction', free: 'no action', special: 'special' } as Any)[a.time]}>{(a, put) => <><div class="edgrid"><Txt label="Name" v={a.name} set={(name) => put({ name })} /><Sel label="Takes" v={a.time} set={(time) => put({ time })} options={[['action', 'An action'], ['bonus', 'A bonus action'], ['reaction', 'A reaction'], ['free', 'No action'], ['special', 'Something else']]} />
      <Txt label="Rolls" v={a.roll} set={(roll) => put({ roll })} ph="2d6 + {wis}" hint="Formulas go in braces" /><Sel label="The roll is" v={a.effect} set={(v) => put({ effect: orNone(v) })} empty="Just a roll" options={[['damage', 'Damage'], ['heal', 'Healing for you'], ['temp', 'Temporary HP for you']]} />{a.effect === 'damage' && <Txt label="Damage type" v={a.damageType} set={(damageType) => put({ damageType })} list="ed-damage" />}
      <Sel label="Target saves with" v={a.save} set={(v) => put({ save: orNone(v) })} empty="No save" options={abil} />{a.save && <Calc label="Save DC" optional v={a.dc} set={(dc) => put({ dc })} ph="8 + prof + wis" hint="Empty: the class’s save DC" />}
      <Sel label="Spends" v={a.uses} set={(v) => put({ uses: orNone(v) })} empty="Nothing" options={uses} />{a.uses && <Calc label="How many" optional v={a.cost} set={(cost) => put({ cost })} ph="1" />}<Sel label="Switches on" v={a.buff} set={(v) => put({ buff: orNone(v) })} empty="Nothing" options={[...forms, ...byName(content.buffs)]} /><Sel label="Casts" v={a.spell} set={(v) => put({ spell: orNone(v) })} empty="No spell" options={byName(content.spells)} />{kind === 'item' && <Tick label="Uses up the item" v={a.consume} set={(b) => put({ consume: b || undefined })} />}</div><Area rows={2} label="Reminder" v={a.text} set={(text) => put({ text })} /></>}</Rows>
    {!x.actions?.length && <small>Left empty, actions are worked out from the text: “as a bonus action, you…”.</small>}
    {choices && depth < 3 && <Rows title="Choices to make" one="choice" rows={x.choices} set={(v) => set({ choices: v })} make={() => ({ id: idFor(x.name ?? '', (x.choices ?? []).map((c: Any) => c.id), 'choice'), label: x.name || 'Choose', kind: 'option', count: '1', options: [] })} name={(c) => c.label} sub={(c) => `${describeFormula(c.count)}${c.options?.length ? ` of ${c.options.length}` : ''}`}>{(c, put) => <ChoiceForm {...{ c, put, content, depth }} outer={[...uses.map(([k, n]): [string, string] => [`use:${k}`, n]), ...forms]} />}</Rows>}
    <Rows title="Numbers to show while playing" one="number" rows={x.values} set={(values) => set({ values })} make={() => ({ name: 'Save DC', value: '8 + prof + wis' })} name={(v) => v.name} sub={(v) => v.value}>{(v, put) => <div class="edgrid"><Txt label="Name" v={v.name} set={(name) => put({ name })} /><Calc label="Value" v={v.value} set={(value) => put({ value })} /></div>}</Rows>
  </div>;
}
const KINDS: [Choice['kind'], string][] = [['option', 'From a list of options'], ['skill', 'Skills'], ['expertise', 'Expertise in skills'], ['ability', 'Ability score increases'], ['asi', 'Ability score improvement or feat'], ['feat', 'Feat'], ['language', 'Languages'], ['tool', 'Tools'], ['spell', 'Spells'], ['mastery', 'Weapon masteries'], ['subclass', 'Subclass']];
function ChoiceForm({ c, put, content, depth, outer }: { c: Any; put: Set_; content: Content; depth: number; outer: [string, string][] }) {
  const own = c.kind === 'option' && typeof c.from !== 'string';
  const only = Array.isArray(c.from) ? c.from as string[] : [];
  return <><div class="edgrid"><Txt label="Label" v={c.label} set={(label) => put({ label })} /><Sel label="Pick from" v={c.kind} set={(kind) => put({ kind, from: undefined, options: undefined, spellLevel: undefined, maxSpellLevel: undefined })} options={KINDS} /><Calc label="How many" v={c.count} set={(count) => put({ count })} hint="Growing with level: step(classLevel, 1,2, 5,3)" />
    {c.kind === 'option' && <Sel label="List" v={typeof c.from === 'string' ? c.from : ''} set={(v) => put({ from: orNone(v), options: v ? undefined : c.options })} empty="Its own, below" options={byName(content.optionSets)} />}
    {c.kind === 'feat' && <Txt label="Category" v={typeof c.from === 'string' ? c.from : ''} set={(v) => put({ from: orNone(v) })} hint="Empty: any feat" />}
    {c.kind === 'ability' && <><Num label="Each adds" v={c.amount ?? 1} set={(amount) => put({ amount })} /><Tick label="The same one can be picked twice" v={c.repeat} set={(b) => put({ repeat: b || undefined })} /></>}
    {c.kind === 'skill' && <Sel label="Gives" v={c.grant ?? 'full'} set={(v) => put({ grant: v === 'full' ? undefined : v })} options={[['full', 'Proficiency'], ['expertise', 'Expertise']]} />}
    {c.kind === 'spell' && <><Num label="Exact spell level" v={c.spellLevel} set={(spellLevel) => put({ spellLevel })} hint="0 for cantrips" /><Calc label="Up to level" optional v={c.maxSpellLevel} set={(maxSpellLevel) => put({ maxSpellLevel })} /></>}</div>
    {c.kind === 'skill' && <Pickers label="Allowed (none ticked: any)" v={only} set={(from) => put({ from })} options={skills} />}
    {c.kind === 'ability' && <Pickers label="Allowed (none ticked: any)" v={only} set={(from) => put({ from })} options={abil} />}
    {c.kind === 'spell' && <Pickers label="From which spell lists (none ticked: any)" v={only} set={(from) => put({ from })} options={byName(content.classes).filter(([id]) => content.classes[id].spellcasting)} />}
    {(c.kind === 'tool' || c.kind === 'language') && <Words label="Allowed, separated by commas (empty: any)" v={only} set={(from) => put({ from })} />}
    {own && <Options rows={c.options} set={(options) => put({ options })} content={content} depth={depth + 1} outer={outer} />}
    <Txt label="Note for the player" v={c.text} set={(text) => put({ text })} /></>;
}
const Options = ({ rows, set, content, depth = 0, outer = [] }: { rows?: Option[]; set: (l: Option[]) => void; content: Content; depth?: number; outer?: [string, string][] }) => <Rows title="Options" one="option" rows={rows as Any[]} set={set} make={() => ({ id: idFor('option', (rows ?? []).map((o) => o.id), 'option'), name: '', text: '' })} name={(o) => o.name} sub={(o) => o.prereqText && `needs ${o.prereqText}`}>{(o, put) => <><OptionBasics x={o} put={(p) => put(named(o, p, (rows ?? []).map((y) => y.id)))} /><Rules x={o} set={(p) => put({ text: o.text, ...p })} content={content} depth={depth} outer={outer} /></>}</Rows>;
/** Something new takes its id from its name; the placeholder id shows it hasn't been named yet. */
const named = (o: Any, p: Any, ids: string[]) => ({ text: o.text ?? '', ...p, ...(p.name !== undefined && (!o.name || /^(option|feature)(-\d+)?$/.test(o.id) || o.id === slug(o.name)) ? { id: idFor(p.name, ids.filter((i) => i !== o.id), o.id) } : {}) });
const OptionBasics = ({ x, put }: { x: Any; put: Set_ }) => <><div class="edgrid"><Txt label="Name" v={x.name} set={(name) => put({ name })} /><Calc label="Requires" optional v={x.prereq} set={(prereq) => put({ prereq })} ph="classLevel >= 5" hint="A test, checked by the app" /><Txt label="Requires, in words" v={x.prereqText} set={(prereqText) => put({ prereqText })} ph="5th level" /></div><Area label="Text" v={x.text} set={(text) => put({ text })} /></>;

function Features({ rows, set, content, classId, levels = true }: { rows: Feature[]; set: (l: Feature[]) => void; content: Content; classId?: string; levels?: boolean }) {
  return <Rows title={levels ? 'Features' : 'Traits'} one={levels ? 'feature' : 'trait'} rows={rows as Any[]} set={(l) => set((levels ? [...l] : l) as Feature[])} make={() => ({ id: idFor('feature', rows.map((f) => f.id), 'feature'), name: '', level: rows.at(-1)?.level ?? 1, text: '' })} name={(f) => <>{levels && <b class="lv">{f.level}</b>} {f.name}</>} sub={(f) => { const n = RULE_KEYS.reduce((a, k) => a + (f[k]?.length ?? 0), 0); return n ? `${n} ${n === 1 ? 'rule' : 'rules'}` : 'text only'; }}>{(f, put) => <>
    <div class="edgrid"><Txt label="Name" v={f.name} set={(name) => put(named(f, { name }, rows.map((x) => x.id)))} />{levels && <Num label="Level" min={1} v={f.level} set={(level) => put({ level: Math.min(20, Math.max(1, level ?? 1)) })} />}<Txt label="Shown beside the name" v={f.note} set={(note) => put({ note })} ph="{ceil(classLevel / 2)}d6" /></div>
    <Area label="Text" v={f.text} set={(text) => put({ text })} /><Rules x={f} set={(p) => put({ text: f.text, ...p })} content={content} classId={classId} /></>}</Rows>;
}

// ---------------------------------------------------------------- the entries

function Casting({ v, set, content, self }: { v?: Spellcasting; set: (s: Spellcasting | undefined) => void; content: Content; self: string }) {
  const put = (p: Partial<Spellcasting>) => set({ ...v!, ...p });
  return <div class="edrows"><Tick label="Casts spells" v={!!v} set={(b) => set(b ? { ability: 'int', progression: 'full', mode: 'prepared', cantrips: '3', count: 'max(1, classLevel + int)', list: self } : undefined)} />
    {v && <div class="edgrid"><Sel label="Ability" v={v.ability} set={(a) => put({ ability: a as 'int' })} options={abil} /><Sel label="Spell slots" v={v.progression} set={(p) => put({ progression: p as 'full' })} options={[['full', 'Full caster (wizard)'], ['half', 'Half caster (paladin)'], ['half-up', 'Half caster from level 1 (artificer)'], ['third', 'Third caster (eldritch knight)'], ['pact', 'Pact magic (warlock)']]} /><Sel label="Method" v={v.mode} set={(m) => put({ mode: m as 'known' })} options={[['known', 'Knows a fixed set'], ['prepared', 'Prepares from the whole list'], ['spellbook', 'Prepares from a spellbook']]} /><Calc label="Cantrips known" v={v.cantrips} set={(cantrips) => put({ cantrips })} /><Calc label={v.mode === 'known' ? 'Spells known' : 'Spells prepared'} v={v.count} set={(count) => put({ count })} /><Sel label="Uses the spell list of" v={v.list} set={(list) => put({ list })} options={[[self, 'This class'], ...byName(content.classes).filter(([id]) => id !== self && content.classes[id].spellcasting)]} /></div>}</div>;
}
function Gear({ rows = [], set, content }: { rows?: GearChoice[]; set: (g: GearChoice[]) => void; content: Content }) {
  const [t, setT] = useState('');
  const got = t.trim() ? parseGear(t.split('\n'), Object.values(content.items)) : null;
  return <div class="edrows"><h4>Starting equipment</h4>{rows.map((g, i) => <div class="edrow" key={i}><div class="row edhead"><span class="grow">{g.options.map((o) => o.label).join('  or  ')}</span><button type="button" class="iconbtn" aria-label="Remove this line" onClick={() => set(rows.filter((_, j) => j !== i))}><Icon n="close" /></button></div></div>)}
    <Area rows={3} label="Add lines" v={t} set={setT} hint="One line for each choice, as the books write it: (a) a longsword or (b) any simple weapon" />
    {got && <><ul class="log">{got.gear.map((g, i) => <li key={i}>{g.options.map((o) => [...o.items.map((x) => `${x.qty > 1 ? `${x.qty} × ` : ''}${content.items[x.item]?.name ?? x.item.replace(/^text:/, '')}`), ...(o.picks ?? []).map((p) => `${p.count} of ${p.from.length} (${p.label})`), ...(o.gold ? [`${o.gold} gp`] : [])].join(', ')).join('  or  ')}</li>)}</ul>{got.unknown.length > 0 && <small>Not in the item list, so added by name only: {got.unknown.join(', ')}</small>}<div><button type="button" onClick={() => { set([...rows, ...got.gear]); setT(''); }}>Add {got.gear.length === 1 ? 'this line' : 'these lines'}</button></div></>}</div>;
}
const Bonuses = ({ v = {}, set }: { v?: Any; set: (a: Any | undefined) => void }) => <fieldset class="field"><legend>Ability score increases</legend><div class="edgrid six">{abil.map(([k, n]) => <Num key={k} label={n} v={v[k]} set={(x) => { const o = clean({ ...v, [k]: x || undefined }); set(Object.keys(o).length ? o : undefined); }} />)}</div></fieldset>;
const dieText = (d?: Any) => Object.entries(d ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ');
function Dice({ v, set }: { v?: Any; set: (d: Any | undefined) => void }) {
  const [t, setT] = useState<string | null>(null);
  return <F label="Dice by slot level" hint="3: 8d6, 4: 9d6. For cantrips, by character level: 1: 1d10, 5: 2d10. + MOD adds the casting ability"><input value={t ?? dieText(v)} onInput={(e) => { const s = e.currentTarget.value; setT(s); const o = Object.fromEntries([...s.matchAll(/(\d+)\s*:\s*([^,]+)/g)].map((m) => [m[1], m[2].trim()])); set(Object.keys(o).length ? o : undefined); }} onBlur={() => setT(null)} /></F>;
}

/** What still has to be filled in before an entry can be saved. */
export function unfinished(list: PackList, e: Any, content?: Content, also: (l: PackList, id: string) => boolean = () => false): string {
  if (!e.name?.trim() || !e.id) return 'give it a name';
  const has = (l: 'classes' | 'species', id: string) => !content || !!content[l][id] || also(l, id);
  if (list === 'subclasses' && !(e.classId && has('classes', e.classId))) return 'choose its class';
  if (list === 'subspecies' && !(e.speciesId && has('species', e.speciesId))) return 'choose its species';
  if (list === 'classes' && e.saves?.length !== 2) return 'choose two saving throws';
  const unnamed = POWER_LISTS.some((l) => Array.isArray(e[l]) && list === 'monsters' && e[l].some((p: Power) => !p.name?.trim()));
  if (unnamed) return 'name every trait and action';
  const noName = e.features?.find((f: Feature) => !f.name?.trim()) ?? e.options?.find((o: Option) => !o.name?.trim());
  if (noName) return `name every ${e.features ? 'feature' : 'option'}`;
  const bad = findBad(e);
  return bad === null ? '' : bad ? `fix “${bad}”` : 'fill in the empty number or formula';
}
const FORMULAS = new Set(['value', 'formula', 'when', 'max', 'die', 'count', 'prereq', 'cantrips', 'cost', 'dc', 'shortRegain', 'maxSpellLevel', 'attuneIf']);
/** The first formula that can't be worked out. */
function findBad(x: unknown): string | null {
  if (!x || typeof x !== 'object') return null;
  if (!Array.isArray(x)) for (const [k, v] of Object.entries(x as Any)) if (typeof v === 'string' && FORMULAS.has(k) && !(k === 'value' && ['proficiency', 'defense'].includes((x as Any).type)) && !(k === 'cost' && !(x as Any).time) && checkFormula(v)) return v;
  for (const v of Object.values(x as Any)) { const b = findBad(v); if (b !== null) return b; }
  return null;
}

export function EntryForm({ list, e, onChange, content, also = [], lockId }: { list: PackList; e: Any; onChange: (e: Any) => void; content: Content; /** entries being imported alongside, that this one may belong to */ also?: { list: PackList; id: string; name: string }[]; lockId?: boolean }) {
  const [json, setJson] = useState<string | null>(null);
  const [bad, setBad] = useState('');
  const need: Record<PackList, string[]> = { classes: ['saves', 'armor', 'weapons', 'features', 'name'], subclasses: ['features', 'name'], species: ['features', 'name'], subspecies: ['features', 'name'], backgrounds: ['skills', 'features', 'name'], feats: ['text', 'name'], spells: ['classes', 'text', 'name'], items: ['name'], optionSets: ['options', 'name'], buffs: ['effects', 'name'], monsters: ['name', 'size', 'type', 'speed'] };
  const set: Set_ = (p) => onChange(merge(e, p, need[list]));
  const with_ = (l: 'classes' | 'species'): [string, string][] => { const m = new Map([...byName(content[l]), ...also.filter((a) => a.list === l).map((a): [string, string] => [a.id, a.name])]); return [...m].sort((a, b) => a[1].localeCompare(b[1])); };
  const casters = byName(content.classes).filter(([id]) => content.classes[id].spellcasting);
  if (json !== null) return <div class="stack tight"><F label="JSON" hint="The exact file format, described in docs/CONTENT-FORMAT.md"><textarea spellcheck={false} class="mono" style={{ minHeight: '26rem' }} value={json} onInput={(ev) => setJson(ev.currentTarget.value)} /></F>{bad && <Note bad>{bad}</Note>}<div class="row"><button type="button" class="primary" onClick={() => { try { const v = JSON.parse(json); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('It has to be one entry in { }.'); onChange(lockId ? { ...v, id: e.id } : v); setJson(null); setBad(''); } catch (x) { setBad(errorText(x)); } }}>Use this</button><button type="button" onClick={() => { setJson(null); setBad(''); }}>Cancel</button></div></div>;
  return <div class="stack editor">
    <datalist id="ed-damage">{damage.map((d) => <option key={d} value={d} />)}</datalist><datalist id="ed-conds">{['blinded', 'charmed', 'deafened', 'exhausted', 'frightened', 'grappled', 'incapacitated', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'put to sleep'].map((d) => <option key={d} value={d} />)}</datalist><datalist id="ed-tools">{[...TOOLS, ...INSTRUMENTS].map((d) => <option key={d} value={d} />)}</datalist><datalist id="ed-langs">{LANGUAGES.map((d) => <option key={d} value={d} />)}</datalist>
    <div class="edgrid"><Txt label="Name" v={e.name} set={(name) => set({ name, ...(lockId ? {} : { id: slug(name) }) })} />
      {list === 'subclasses' && <Sel label="Class" v={e.classId} set={(classId) => set({ classId })} empty="Choose…" options={with_('classes')} />}
      {list === 'subspecies' && <Sel label="Species" v={e.speciesId} set={(speciesId) => set({ speciesId })} empty="Choose…" options={with_('species')} />}
      {list !== 'buffs' && <Txt label="Source" v={e.source} set={(source) => set({ source })} ph="Homebrew, or a book’s name" />}</div>
    {list !== 'spells' && <Area label="Description" v={e.text} set={(text) => set({ text })} rows={list === 'feats' || list === 'items' ? 6 : 3} />}

    {list === 'classes' && <><div class="edgrid"><Sel label="Hit die" v={String(e.hitDie)} set={(v) => set({ hitDie: Number(v) })} options={['6', '8', '10', '12'].map((d) => [d, `d${d}`])} /><Num label="Subclass at level" min={1} v={e.subclassLevel} set={(n) => set({ subclassLevel: Math.min(20, Math.max(1, n ?? 3)) })} /><Txt label="Subclasses are called" v={e.subclassLabel} set={(subclassLabel) => set({ subclassLabel })} ph="Martial Archetype" /><Num label="Skills to choose" min={0} v={e.skills?.count} set={(n) => set({ skills: { ...e.skills, count: n ?? 0 } })} /></div>
      <Pickers label="Saving throws (two)" v={e.saves} set={(saves) => set({ saves })} options={abil} />
      <Pickers label="Skills to choose from" v={e.skills?.from} set={(from) => set({ skills: { count: e.skills?.count ?? 2, from } })} options={skills} />
      <Pickers label="Armor" v={e.armor} set={(armor) => set({ armor })} options={PROF.armor!} />
      <div class="edgrid"><Words label="Weapons" v={e.weapons} set={(weapons) => set({ weapons: weapons.map((w) => slug(w)) })} hint="simple, martial, or names such as longsword" /><Words label="Tools" v={e.tools} set={(tools) => set({ tools })} list="ed-tools" /><Calc label="Multiclassing requires" optional v={e.multiclass?.prereq} set={(prereq) => set({ multiclass: { ...e.multiclass, prereq: orNone(prereq) } })} ph="strScore >= 13" /><Txt label="Multiclassing requires, in words" v={e.multiclass?.prereqText} set={(prereqText) => set({ multiclass: { ...e.multiclass, prereqText: orNone(prereqText) } })} ph="Strength 13" /></div></>}
    {(list === 'classes' || list === 'subclasses') && <Casting v={e.spellcasting} set={(spellcasting) => set({ spellcasting })} content={content} self={list === 'classes' ? e.id : e.classId} />}
    {(list === 'species' || list === 'subspecies') && <><div class="edgrid">{list === 'species' && <Sel label="Size" v={e.size} set={(size) => set({ size })} options={['Tiny', 'Small', 'Medium', 'Small or Medium', 'Large'].map((s) => [s, s])} />}<Num label="Speed" min={0} v={e.speed} set={(speed) => set({ speed: speed ?? (list === 'species' ? 30 : undefined) })} hint={list === 'subspecies' ? 'Only if it differs' : undefined} /><Words label="Languages" v={e.languages} set={(languages) => set({ languages })} list="ed-langs" />{list === 'species' && <Txt label="Subspecies are called" v={e.subspeciesLabel} set={(subspeciesLabel) => set({ subspeciesLabel })} ph={content.edition === '2014' ? 'Subrace' : 'Lineage'} />}</div><Bonuses v={e.abilities} set={(abilities) => set({ abilities })} /></>}
    {list === 'backgrounds' && <><Pickers label="Skills" v={e.skills} set={(s) => set({ skills: s })} options={skills} /><div class="edgrid"><Words label="Tools" v={e.tools} set={(tools) => set({ tools })} list="ed-tools" /><Words label="Languages" v={e.languages} set={(languages) => set({ languages })} list="ed-langs" /><Sel label="Feat" v={e.feat} set={(v) => set({ feat: orNone(v) })} empty="None" options={byName(content.feats)} /></div>{content.edition === '2024' && <Pickers label="Can raise (three abilities)" v={e.abilityOptions} set={(abilityOptions) => set({ abilityOptions })} options={abil} />}</>}
    {(list === 'classes' || list === 'backgrounds') && <Gear rows={e.equipment} set={(equipment) => set({ equipment })} content={content} />}
    {e.features && list !== 'feats' && <Features rows={e.features} set={(features) => set({ features })} content={content} classId={list === 'subclasses' ? e.classId : e.id} levels={list === 'classes' || list === 'subclasses'} />}
    {list === 'feats' && <><div class="edgrid"><Txt label="Category" v={e.category} set={(category) => set({ category: category.toLowerCase() })} hint={content.edition === '2024' ? 'origin, general, fighting-style or epic-boon' : 'Usually empty'} /><Num label="From level" v={e.level} set={(level) => set({ level })} /><Calc label="Requires" optional v={e.prereq} set={(prereq) => set({ prereq })} ph="strScore >= 13" /><Txt label="Requires, in words" v={e.prereqText} set={(prereqText) => set({ prereqText })} /><Tick label="Can be taken more than once" v={e.repeatable} set={(b) => set({ repeatable: b || undefined })} /></div><Rules x={e} set={set} content={content} /></>}
    {list === 'spells' && <><div class="edgrid"><Sel label="Level" v={String(e.level)} set={(v) => set({ level: Number(v) })} options={Array.from({ length: 10 }, (_, i) => [String(i), i ? `Level ${i}` : 'Cantrip'])} /><Sel label="School" v={e.school} set={(school) => set({ school })} options={['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'].map((s) => [s, s])} /><Txt label="Casting time" v={e.time} set={(time) => set({ time })} /><Txt label="Range" v={e.range} set={(range) => set({ range })} /><Txt label="Components" v={e.components} set={(components) => set({ components })} /><Txt label="Material" v={e.material} set={(material) => set({ material })} /><Txt label="Duration" v={e.duration} set={(duration) => set({ duration })} /><Tick label="Concentration" v={e.concentration} set={(b) => set({ concentration: b || undefined })} /><Tick label="Ritual" v={e.ritual} set={(b) => set({ ritual: b || undefined })} /></div>
      <Pickers label="On whose spell list" v={e.classes} set={(classes) => set({ classes })} options={casters} />
      <Area label="Text" v={e.text} set={(text) => set({ text })} rows={8} /><Area label="At higher levels" v={e.higher} set={(higher) => set({ higher })} rows={2} />
      <div class="edgrid"><Sel label="Attack roll" v={e.attack} set={(v) => set({ attack: orNone(v) })} empty="None" options={[['melee', 'Melee'], ['ranged', 'Ranged']]} /><Sel label="Saving throw" v={e.save} set={(v) => set({ save: orNone(v) })} empty="None" options={abil} /><Txt label="Damage type" v={e.damageType} set={(damageType) => set({ damageType })} list="ed-damage" /><Tick label="Heals instead" v={e.heals} set={(b) => set({ heals: b || undefined })} /><Sel label="Switches on for the target" v={e.buff} set={(v) => set({ buff: orNone(v) })} empty="Nothing" options={byName(content.buffs)} /></div><Dice v={e.dice} set={(dice) => set({ dice })} /></>}
    {list === 'items' && <ItemFields e={e} set={set} content={content} />}
    {list === 'optionSets' && <Options rows={e.options} set={(options) => set({ options })} content={content} />}
    {list === 'buffs' && <><Tick label="Needs concentration" v={e.concentration} set={(b) => set({ concentration: b || undefined })} /><Effects title="While it’s on" rows={e.effects} set={(effects) => set({ effects })} content={content} forms={[]} /></>}
    {list === 'monsters' && <MonsterFields e={e} set={set} />}
    <div><button type="button" class="quiet" onClick={() => setJson(JSON.stringify(e, null, 2))}>Edit as JSON</button></div>
  </div>;
}

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map((s): [string, string] => [s, s]);
const CRS = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)].map((n): [string, string] => [String(n), crText(n)]);
function MonsterFields({ e, set }: { e: Any; set: Set_ }) {
  const number = (s: string) => Math.trunc(Number(s.replace(/[−–]/g, '-').replace(/[^\d-]/g, ''))) || 0;
  const skillText = Object.entries(e.skills ?? {}).map(([k, v]) => `${SKILLS[k]?.name ?? k} ${v}`).join(', ');
  const [sk, setSk] = useState<string | null>(null);
  const powers = (k: string, title: string, one: string) => <Rows title={title} one={one} rows={e[k]} set={(l) => set({ [k]: l })} name={(p) => p.name} sub={(p) => { const r = readPower(p as Power); return [r.attack !== undefined && `${signed(r.attack)} to hit`, r.damage.map((d) => d.dice).join(' + '), r.save && `DC ${r.dc} ${ABILITY_NAMES[r.save]}`, r.uses && (r.uses.per === 'day' ? `${r.uses.max} a day` : r.uses.per === 'recharge' ? `recharges on ${r.uses.on}+` : 'once per rest')].filter(Boolean).join(', '); }} make={() => ({ name: '', text: '' })}>{(p, put) => <><Txt label="Name" v={p.name} set={(name) => put({ name })} hint="Limits go in the name: Fire Breath (Recharge 5–6), Web (3/Day)" /><Area label="Text" v={p.text} set={(text) => put({ text })} hint="Rolls are read from the words, such as “+5 to hit … Hit: 7 (1d8 + 3) slashing damage” or “DC 13 Dexterity saving throw”." /></>}</Rows>;
  return <><div class="edgrid"><Sel label="Size" v={e.size} set={(size) => set({ size })} options={SIZES} /><Txt label="Type" v={e.type} set={(type) => set({ type })} ph="humanoid (goblinoid)" /><Txt label="Alignment" v={e.alignment} set={(alignment) => set({ alignment })} /><Sel label="Challenge" v={String(e.cr)} set={(v) => set({ cr: Number(v), xp: undefined, prof: undefined })} options={CRS} hint="Sets the XP and proficiency bonus" />
      <Num label="Armor Class" min={0} v={e.ac} set={(ac) => set({ ac: Math.max(0, Math.trunc(ac ?? 10)) })} /><Txt label="Armor, in words" v={e.acNote} set={(acNote) => set({ acNote })} ph="natural armor" /><Num label="Hit points" min={1} v={e.hp} set={(hp) => set({ hp: Math.max(1, Math.trunc(hp ?? 1)) })} /><Txt label="Hit dice" v={e.hpDice} set={(hpDice) => set({ hpDice })} ph="2d8 + 2" hint="For rolling its hit points" /><Txt label="Speed" v={e.speed} set={(speed) => set({ speed })} ph="30 ft., fly 60 ft." /><Num label="Initiative bonus" v={e.initiative} set={(n) => set({ initiative: n === undefined ? undefined : Math.trunc(n) })} hint="Empty: its Dexterity modifier" /></div>
    <fieldset class="field"><legend>Ability scores</legend><div class="edgrid six">{abil.map(([k, n]) => <Num key={k} label={n} min={0} v={e.scores?.[k]} set={(x) => set({ scores: { ...e.scores, [k]: Math.min(60, Math.trunc(x ?? 10)) } })} />)}</div></fieldset>
    <fieldset class="field"><legend>Saving throws, where they differ from the plain modifier</legend><div class="edgrid six">{abil.map(([k, n]) => <Num key={k} label={n} v={e.saves?.[k]} set={(x) => { const o = clean({ ...e.saves, [k]: x === undefined ? undefined : Math.trunc(x) }); set({ saves: Object.keys(o).length ? o : undefined }); }} />)}</div></fieldset>
    <div class="edgrid"><F label="Skills" hint="Stealth 6, Perception 3"><input value={sk ?? skillText} onInput={(ev) => { const t = ev.currentTarget.value; setSk(t); const o = Object.fromEntries(t.split(',').flatMap((x) => { const m = /^\s*([a-z ]+?)\s*([+−–-]?\s*\d+)\s*$/i.exec(x); const id = m && Object.keys(SKILLS).find((s) => SKILLS[s].name.toLowerCase() === m[1].toLowerCase()); return id ? [[id, number(m![2])]] : []; })); set({ skills: Object.keys(o).length ? o : undefined }); }} onBlur={() => setSk(null)} /></F>
      {([['vulnerable', 'Vulnerable to'], ['resist', 'Resists'], ['immune', 'Immune to'], ['conditionImmune', 'Conditions it can’t have'], ['senses', 'Senses'], ['languages', 'Languages'], ['gear', 'Gear']] as const).map(([k, n]) => <Txt key={k} label={n} v={e[k]} set={(v) => set({ [k]: v })} />)}</div>
    {powers('traits', 'Traits', 'trait')}{powers('actions', 'Actions', 'action')}{powers('bonus', 'Bonus actions', 'bonus action')}{powers('reactions', 'Reactions', 'reaction')}{powers('legendary', 'Legendary actions', 'legendary action')}
    {e.legendary?.length > 0 && <Num label="Legendary actions each round" min={0} v={e.legendaryCount ?? 3} set={(n) => set({ legendaryCount: Math.min(20, Math.trunc(n ?? 3)) })} />}
    <PicturePick v={e.image} set={(image) => set({ image })} /></>;
}

function ItemFields({ e, set, content }: { e: Any; set: Set_; content: Content }) {
  const ordinary = Object.values(content.items).filter((i) => i.weapon || i.armor || i.kind === 'shield').filter((i) => i.kind !== 'magic').sort((a, b) => a.name.localeCompare(b.name));
  const w = e.weapon as Any | undefined;
  const a = e.armor as Any | undefined;
  const kind = (k: string) => set({ kind: k, weapon: k === 'weapon' ? w ?? { dice: '1d8', type: 'slashing', properties: [], martial: true } : undefined, armor: k === 'armor' ? a ?? { kind: 'light', base: 11 } : undefined });
  const magic = e.kind === 'magic';
  return <><div class="edgrid"><Sel label="Kind" v={e.kind} set={kind} options={[['weapon', 'Weapon'], ['armor', 'Armor'], ['shield', 'Shield'], ['magic', 'Magic item'], ['gear', 'Other gear']]} /><Txt label="Category" v={e.category} set={(category) => set({ category })} ph={magic ? 'Wondrous item' : 'Adventuring gear'} /><Txt label="Rarity" v={e.rarity} set={(rarity) => set({ rarity })} ph={magic ? 'Rare' : ''} /><Txt label="Cost" v={e.cost} set={(cost) => set({ cost })} ph="50 gp" /><Num label="Weight in pounds" min={0} v={e.weight} set={(weight) => set({ weight })} /><Num label="Magic bonus" v={e.bonus} set={(bonus) => set({ bonus: bonus || undefined })} hint="Attack and damage for a weapon, AC for armor or a shield" /></div>
    {w && <div class="edgrid"><Txt label="Damage" v={w.dice} set={(dice) => set({ weapon: { ...w, dice } })} /><Txt label="Damage type" v={w.type} set={(type) => set({ weapon: { ...w, type } })} list="ed-damage" /><Txt label="Two-handed damage" v={w.versatile} set={(versatile) => set({ weapon: { ...w, versatile: orNone(versatile) } })} /><Txt label="Range" v={w.range} set={(range) => set({ weapon: { ...w, range: orNone(range) } })} ph="80/320 ft" /><Words label="Properties" v={w.properties} set={(properties) => set({ weapon: { ...w, properties } })} hint="Finesse, Light, Heavy, Reach, Thrown, Two-Handed, Versatile…" /><Txt label="Mastery" v={w.mastery} set={(mastery) => set({ weapon: { ...w, mastery: orNone(mastery) } })} hint="2024 rules" /><Tick label="Martial weapon" v={w.martial} set={(b) => set({ weapon: { ...w, martial: b || undefined } })} /><Tick label="Ranged weapon" v={w.ranged} set={(b) => set({ weapon: { ...w, ranged: b || undefined } })} /></div>}
    {a && <div class="edgrid"><Sel label="Armor kind" v={a.kind} set={(k) => set({ armor: { ...a, kind: k } })} options={[['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']]} /><Num label="Armor Class" v={a.base} set={(base) => set({ armor: { ...a, base: base ?? 10 } })} /><Num label="Most Dexterity it allows" v={a.dexMax} set={(dexMax) => set({ armor: clean({ ...a, dexMax }) })} hint="Empty: no limit" /><Num label="Needs Strength" v={a.strength} set={(strength) => set({ armor: clean({ ...a, strength }) })} /><Tick label="Disadvantage on Stealth" v={a.stealthDis} set={(b) => set({ armor: clean({ ...a, stealthDis: b || undefined }) })} /></div>}
    {magic && <details class="edbase"><summary>Made from an ordinary weapon or armor{e.base?.length ? `: ${e.base.length} allowed` : ''}</summary><p class="soft">For a magic sword or armor, tick what it can be. The player picks one, and it gives the damage or AC.</p><Pickers label="Allowed" v={e.base} set={(base) => set({ base })} options={ordinary.map((i) => [i.id, i.name])} /></details>}
    <Tick label="Requires attunement" v={e.attunement} set={(b) => set({ attunement: b || undefined, ...(b ? {} : { attuneIf: undefined, attuneText: undefined }) })} />
    {e.attunement && <div class="edgrid"><Txt label="Only by" v={e.attuneText} set={(attuneText) => set({ attuneText })} ph="a wizard" /><Calc label="Checked as" optional v={e.attuneIf} set={(attuneIf) => set({ attuneIf })} ph="level('wizard') >= 1" /></div>}
    <Rules x={e} set={set} content={content} kind="item" choices={false} /></>;
}
