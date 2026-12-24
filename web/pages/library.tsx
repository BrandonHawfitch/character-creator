/** Everything in the rules, to read: categories, then a list or table, then one entry. DMs can edit from here. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { signed } from '../../shared/engine.ts';
import { deriveActions, TIME_NAMES } from '../../shared/actions.ts';
import { describeEffect, describeFormula } from '../../shared/import/effects.ts';
import { ABILITY_NAMES, SKILLS, type Choice, type ClassDef, type Content, type Edition, type Feature, type Item, type Monster, type Option, type Pack, type PackList, type Spell, type Subclass } from '../../shared/types.ts';
import { loadContent } from '../api.ts';
import { crText } from '../../shared/monsters.ts';
import { SpellText, levelName } from '../choices.tsx';
import { StatBlock } from '../statblock.tsx';
import { Edition_, errorText, hue, Icon, Note, Prose, Segmented, useApp, useTitle } from '../ui.tsx';

export const LISTS: Record<PackList, string> = { classes: 'Classes', subclasses: 'Subclasses', species: 'Species', subspecies: 'Subspecies', backgrounds: 'Backgrounds', feats: 'Feats', spells: 'Spells', items: 'Equipment', optionSets: 'Option lists', buffs: 'Effects', monsters: 'Monsters' };
const listName = (l: PackList, e: Edition) => (e === '2014' && l === 'species' ? 'Races' : e === '2014' && l === 'subspecies' ? 'Subraces' : LISTS[l]);
const HINT: Record<PackList, string> = { classes: 'with their subclasses', subclasses: 'all in one list', species: 'and their variants', subspecies: 'all in one list', backgrounds: '', feats: '', spells: 'search and filter', items: 'weapons, armor, magic items', optionSets: 'invocations, styles…', buffs: 'switches used in play', monsters: 'only DMs see these' };
const ORDER: PackList[] = ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'feats', 'spells', 'items', 'optionSets', 'buffs', 'monsters'];
type Any = Record<string, any>;
const sorted = <T extends { name: string }>(l: Record<string, T>) => Object.values(l).sort((a, b) => a.name.localeCompare(b.name));

export function Library({ path }: { path: string[] }) {
  const [year, l, raw] = path;
  const edition: Edition = year === '2024' || (year !== '2014' && localStorage.getItem('edition') === '2024') ? '2024' : '2014';
  const list = ORDER.includes(l as PackList) ? l as PackList : undefined;
  const id = raw ? decodeURIComponent(raw) : undefined;
  const { me } = useApp();
  const [content, setContent] = useState<Content | null>(null);
  const [books, setBooks] = useState<Pack[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { setContent(null); loadContent(edition).then((x) => { setContent(x.content); setBooks(x.packs.filter((p) => p.synced && p.license)); }, (e) => setError(errorText(e))); }, [edition]);
  const e = list && id && content ? (content[list] as Any)[id] : undefined;
  useTitle(e?.name ?? (list ? listName(list, edition) : 'Library'));
  const at = (...p: string[]) => `#/library/${[edition, ...p.map(encodeURIComponent)].join('/')}`;
  const pick = (y: Edition) => { localStorage.setItem('edition', y); location.hash = `#/library/${y}${list ? `/${list}` : ''}`; };
  const dm = me.role === 'dm';
  return <div class="stack"><div class="pagehead" style={{ marginBottom: 0 }}><h1>Library</h1><div class="row"><Segmented label="Edition" value={edition} onSet={pick} options={[{ id: '2014', name: '2014 rules' }, { id: '2024', name: '2024 rules' }]} />{dm && <a class="btn" href="#/workshop"><Icon n="edit" />DM workshop</a>}</div></div>
    {error && <Note bad>{error}</Note>}
    {!content ? !error && <p>Loading…</p> : <div class="lib">
      <nav class={`libnav${list ? ' picked' : ''}`} aria-label="Library sections">{ORDER.filter((x) => dm || x !== 'monsters').map((x) => <a key={x} href={at(x)} aria-current={x === list ? 'page' : undefined}><span>{listName(x, edition)}<small>{HINT[x]}</small></span><small class="n">{Object.keys(content[x]).length}</small></a>)}</nav>
      <div class="libmain">{!list ? <Front content={content} at={at} /> : id ? e ? <Entry {...{ list, e, content, at, dm, edition }} /> : <Note>That entry isn’t in the {edition} library.</Note> : <List {...{ list, content, at, edition, dm }} />}</div>
    </div>}
    <details class="panel"><summary>Sources and license</summary><div class="stack tight"><p>This work includes material from the System Reference Document 5.1 and the System Reference Document 5.2.1 by Wizards of the Coast LLC, both available at dndbeyond.com/srd and licensed under the Creative Commons Attribution 4.0 International License (creativecommons.org/licenses/by/4.0/legalcode). The text was reformatted and mechanics were added.</p><p>Structured SRD data comes from the 5e-bits project (MIT License). Loreforge is not affiliated with Wizards of the Coast.</p>{books.map((p) => <p key={p.id}>{p.license}</p>)}</div></details>
  </div>;
}
type At = (...p: string[]) => string;
interface P { content: Content; at: At }

/** Classes with their subclasses, right on the first page: what people look for most. */
const Front = (p: P) => <div class="stack"><h2>Classes</h2><ClassTree {...p} /></div>;
function ClassTree({ content, at }: P) {
  const subs = sorted(content.subclasses);
  const lost = subs.filter((s) => !content.classes[s.classId]);
  return <><div class="tree">{sorted(content.classes).map((k) => { const mine = subs.filter((s) => s.classId === k.id); return <section key={k.id} style={hue(k.id)} class="treecard"><h3><a href={at('classes', k.id)}>{k.name}</a></h3><small>d{k.hitDie} hit die{k.spellcasting ? `, casts with ${ABILITY_NAMES[k.spellcasting.ability]}` : ''}</small>{mine.length ? <ul>{mine.map((s) => <li key={s.id}><a href={at('subclasses', s.id)}>{s.name}</a></li>)}</ul> : <p class="soft">No subclasses yet</p>}</section>; })}</div>
    {lost.length > 0 && <Note>These subclasses belong to a class that isn’t in the library: {lost.map((s) => s.name).join(', ')}.</Note>}</>;
}

function List({ list, content, at, edition, dm }: P & { list: PackList; edition: Edition; dm: boolean }) {
  const [q, setQ] = useState('');
  const all = sorted(content[list] as Record<string, any>) as Any[];
  const hit = (x: Any) => x.name.toLowerCase().includes(q.trim().toLowerCase());
  const head = <div class="row between"><h2>{listName(list, edition)}</h2>{dm && <a class="btn" href={`#/workshop/edit/${edition}/${list}/new`}><Icon n="plus" />New</a>}</div>;
  if (list === 'classes') return <div class="stack">{head}<ClassTree {...{ content, at }} /></div>;
  if (list === 'spells') return <div class="stack">{head}<Spells {...{ content, at }} /></div>;
  if (list === 'monsters') return <div class="stack">{head}{dm ? <Monsters {...{ content, at }} /> : <Note>Only DMs can look up monsters.</Note>}</div>;
  if (list === 'items') return <div class="stack">{head}<Items {...{ content, at }} /></div>;
  if (list === 'species') { const subs = sorted(content.subspecies); return <div class="stack">{head}<div class="tree">{all.map((s) => <section class="treecard" key={s.id}><h3><a href={at('species', s.id)}>{s.name}</a></h3><small>{s.size}, {s.speed} ft</small><ul>{subs.filter((x) => x.speciesId === s.id).map((x) => <li key={x.id}><a href={at('subspecies', x.id)}>{x.name}</a></li>)}</ul></section>)}</div></div>; }
  const col: Record<string, [string, (x: Any) => ComponentChildren][]> = {
    subclasses: [['Class', (x) => content.classes[x.classId]?.name ?? x.classId], ['Features', (x) => x.features.map((f: Feature) => f.name).join(', ')], ['Source', (x) => x.source]],
    subspecies: [['Belongs to', (x) => content.species[x.speciesId]?.name ?? x.speciesId], ['Traits', (x) => x.features.map((f: Feature) => f.name).join(', ')]],
    backgrounds: [['Skills', (x) => x.skills.map((s: string) => SKILLS[s]?.name ?? s).join(', ')], ['Source', (x) => x.source]],
    feats: [['Kind', (x) => (x.category ?? '').replace(/-/g, ' ')], ['Requires', (x) => x.prereqText ?? '–'], ['Source', (x) => x.source]],
    optionSets: [['Options', (x) => x.options.length], ['Includes', (x) => `${x.options.slice(0, 5).map((o: Option) => o.name).join(', ')}${x.options.length > 5 ? '…' : ''}`]],
    buffs: [['Does', (x) => x.effects.map(describeEffect).join('; ')]],
  };
  const rows = all.filter(hit);
  return <div class="stack">{head}{all.length > 10 && <input type="search" placeholder={`Search ${all.length}`} aria-label={`Search ${LISTS[list]}`} value={q} onInput={(e) => setQ(e.currentTarget.value)} />}
    <div class="scroll"><table class="data wide1"><thead><tr><th>Name</th>{col[list].map(([n]) => <th key={n}>{n}</th>)}</tr></thead><tbody>{rows.map((x) => <tr key={x.id}><th scope="row"><a href={at(list, x.id)}>{x.name}</a></th>{col[list].map(([n, f]) => <td key={n}>{f(x)}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Note>{q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}</Note>}</div>;
}
const Pick_ = ({ label, v, set, options, all }: { label: string; v: string; set: (s: string) => void; options: [string, string][]; all: string }) => <select aria-label={label} value={v} onChange={(e) => set(e.currentTarget.value)}><option value="">{all}</option>{options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>;
function More({ rows, children, step = 100 }: { rows: number; step?: number; children: (n: number) => ComponentChildren }) { const [n, set] = useState(step); useEffect(() => set(step), [rows]); return <>{children(n)}{rows > n && <div><button onClick={() => set(n + 200)}>Show more ({rows - n} left)</button></div>}{!rows && <Note>Nothing matches those filters.</Note>}</>; }

function Spells({ content, at }: P) {
  const [q, setQ] = useState(''); const [lv, setLv] = useState(''); const [cl, setCl] = useState(''); const [sc, setSc] = useState(''); const [tag, setTag] = useState('');
  const all = useMemo(() => Object.values(content.spells).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), [content]);
  const rows = all.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()) && (!lv || s.level === Number(lv)) && (!cl || s.classes.includes(cl)) && (!sc || s.school === sc) && (!tag || (tag === 'ritual' ? s.ritual : tag === 'conc' ? s.concentration : !s.concentration)));
  return <><div class="filterbar"><input type="search" placeholder={`Search ${all.length} spells`} aria-label="Search spells" value={q} onInput={(e) => setQ(e.currentTarget.value)} /><Pick_ label="Level" all="Any level" v={lv} set={setLv} options={Array.from({ length: 10 }, (_, i) => [String(i), levelName(i)])} /><Pick_ label="Class" all="Any class" v={cl} set={setCl} options={sorted(content.classes).filter((k) => k.spellcasting).map((k) => [k.id, k.name])} /><Pick_ label="School" all="Any school" v={sc} set={setSc} options={[...new Set(all.map((s) => s.school))].sort().map((x) => [x, x])} /><Pick_ label="Kind" all="Any kind" v={tag} set={setTag} options={[['ritual', 'Rituals'], ['conc', 'Concentration'], ['free', 'No concentration']]} /></div>
    <More rows={rows.length}>{(n) => <div class="scroll"><table class="data"><thead><tr><th>Spell</th><th>Level</th><th>School</th><th>Time</th><th>Range</th><th>Duration</th></tr></thead><tbody>{rows.slice(0, n).map((s) => <tr key={s.id}><th scope="row"><a href={at('spells', s.id)}>{s.name}</a>{s.concentration && <abbr data-tip="concentration">C</abbr>}{s.ritual && <abbr data-tip="ritual">R</abbr>}</th><td>{s.level || 'Cantrip'}</td><td>{s.school}</td><td>{s.time.replace(/,.*/, '')}</td><td>{s.range}</td><td>{s.duration.replace(/^Concentration, /i, '')}</td></tr>)}</tbody></table></div>}</More></>;
}
function Monsters({ content, at }: P) {
  const [q, setQ] = useState(''); const [cr, setCr] = useState(''); const [ty, setTy] = useState('');
  const all = useMemo(() => sorted(content.monsters), [content]);
  const kind = (m: Monster) => m.type.replace(/ \(.*/, '');
  const rows = all.filter((m) => `${m.name} ${m.type}`.toLowerCase().includes(q.trim().toLowerCase()) && (!cr || m.cr === Number(cr)) && (!ty || kind(m) === ty));
  return <><div class="filterbar"><input type="search" placeholder={`Search ${all.length} monsters`} aria-label="Search monsters" value={q} onInput={(e) => setQ(e.currentTarget.value)} /><Pick_ label="Challenge" all="Any challenge" v={cr} set={setCr} options={[...new Set(all.map((m) => m.cr))].sort((a, b) => a - b).map((c) => [String(c), `CR ${crText(c)}`])} /><Pick_ label="Type" all="Any type" v={ty} set={setTy} options={[...new Set(all.map(kind))].filter(Boolean).sort().map((x) => [x, x])} /></div>
    <More rows={rows.length}>{(n) => <div class="scroll"><table class="data"><thead><tr><th>Monster</th><th>CR</th><th>Type</th><th>Size</th><th>AC</th><th>HP</th><th>Source</th></tr></thead><tbody>{rows.slice(0, n).map((m) => <tr key={m.id}><th scope="row"><a href={at('monsters', m.id)}>{m.name}</a></th><td>{crText(m.cr)}</td><td>{m.type}</td><td>{m.size}</td><td>{m.ac}</td><td>{m.hp}</td><td>{m.source}</td></tr>)}</tbody></table></div>}</More></>;
}
const sortOf = (i: Item) => (i.kind === 'magic' ? 'magic' : i.kind === 'shield' ? 'armor' : i.kind);
function Items({ content, at }: P) {
  const [q, setQ] = useState(''); const [kind, setKind] = useState<'weapon' | 'armor' | 'magic' | 'gear'>('weapon'); const [ra, setRa] = useState(''); const [cat, setCat] = useState('');
  const all = useMemo(() => sorted(content.items), [content]);
  // a search looks everywhere, so nobody has to know which tab a thing is under
  const here = q.trim() ? all.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())) : all.filter((i) => sortOf(i) === kind && (!ra || kind !== 'magic' || (i.rarity ?? '').toLowerCase().includes(ra)) && (!cat || i.category === cat));
  const cats = [...new Set(all.filter((i) => sortOf(i) === kind).map((i) => i.category).filter(Boolean))].sort() as string[];
  const w = kind === 'weapon' && !q.trim(); const a = kind === 'armor' && !q.trim(); const m = kind === 'magic' && !q.trim();
  return <><div class="row"><Segmented label="Kind" value={kind} onSet={(k) => { setKind(k); setCat(''); setQ(''); }} options={[{ id: 'weapon', name: 'Weapons' }, { id: 'armor', name: 'Armor' }, { id: 'magic', name: 'Magic items' }, { id: 'gear', name: 'Other gear' }]} /></div>
    <div class="filterbar"><input type="search" placeholder={`Search all ${all.length} items`} aria-label="Search items" value={q} onInput={(e) => setQ(e.currentTarget.value)} />{!q.trim() && cats.length > 1 && <Pick_ label="Category" all="Any category" v={cat} set={setCat} options={cats.map((c) => [c, c])} />}{m && <Pick_ label="Rarity" all="Any rarity" v={ra} set={setRa} options={['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].map((r) => [r, r[0].toUpperCase() + r.slice(1)])} />}</div>
    <More rows={here.length}>{(n) => <div class="scroll"><table class="data"><thead><tr><th>Item</th>{w ? <><th>Damage</th><th>Properties</th><th>Kind</th><th>Cost</th></> : a ? <><th>AC</th><th>Kind</th><th>Strength</th><th>Stealth</th><th>Cost</th></> : m ? <><th>Rarity</th><th>Kind</th><th>Attunement</th><th>In play</th></> : <><th>Kind</th><th>Cost</th><th>Weight</th></>}</tr></thead><tbody>{here.slice(0, n).map((i) => <tr key={i.id}><th scope="row"><a href={at('items', i.id)}>{i.name}</a></th>
      {w ? <><td>{i.weapon?.dice} {i.weapon?.type}</td><td>{[...(i.weapon?.properties ?? []), i.weapon?.mastery && `Mastery: ${i.weapon.mastery}`].filter(Boolean).join(', ') || '–'}</td><td>{i.weapon?.martial ? 'Martial' : 'Simple'} {i.weapon?.ranged ? 'ranged' : 'melee'}</td><td>{i.cost ?? '–'}</td></>
        : a ? <><td>{i.armor ? `${i.armor.base}${i.armor.kind === 'heavy' ? '' : i.armor.dexMax !== undefined ? ` + Dex (max ${i.armor.dexMax})` : ' + Dex'}` : '+2'}</td><td>{i.armor ? i.armor.kind[0].toUpperCase() + i.armor.kind.slice(1) : 'Shield'}</td><td>{i.armor?.strength ?? '–'}</td><td>{i.armor?.stealthDis ? 'Disadvantage' : '–'}</td><td>{i.cost ?? '–'}</td></>
          : m ? <><td>{i.rarity}</td><td>{i.category}</td><td>{i.attunement ? i.attuneText ? `by ${i.attuneText}` : 'Yes' : '–'}</td><td>{does(i) ? 'Applied' : 'Text'}</td></> : <><td>{i.kind === 'magic' ? `Magic, ${i.rarity ?? ''}` : i.category}</td><td>{i.cost ?? '–'}</td><td>{i.weight ? `${i.weight} lb` : '–'}</td></>}</tr>)}</tbody></table></div>}</More></>;
}
const does = (i: Item) => !!(i.effects?.length || i.bonus || i.actions?.length || i.buffs?.length || i.resources?.length);

// ---------------------------------------------------------------- one entry

/** What a feature, option or item does in the app, in words. */
export function DoesList({ x, content }: { x: Partial<Feature & Option & Item>; content: Content }) {
  const out: ComponentChildren[] = [...(x.bonus ? [`+${x.bonus} magic bonus`] : []), ...(x.effects ?? []).map(describeEffect), ...(x.buffs ?? []).map((b) => `Can be switched on: ${b.effects.map(describeEffect).join('; ') || b.name}`), ...(x.resources ?? []).map((r) => `${r.name}: ${describeFormula(r.max)}${r.regain ? `, regains ${r.regain} at dawn` : r.reset === 'none' ? '' : ` per ${r.reset} rest`}`),
    ...deriveActions({ id: x.id ?? '', name: x.name ?? '', text: x.text ?? '', resources: x.resources, buffs: x.buffs, actions: x.actions }).filter((a) => a.time !== 'special').map((a) => `${TIME_NAMES[a.time]}${a.name !== x.name ? `: ${a.name}` : ''}${a.spell ? ` (casts ${content.spells[a.spell]?.name ?? a.spell})` : ''}${a.roll ? `, ${a.roll.replace(/[{}]/g, '')}` : ''}`)];
  return out.length ? <div class="doesbox"><b>In the app</b><ul>{out.map((o, i) => <li key={i}>{o}</li>)}</ul></div> : null;
}
function ChoiceView({ c, content, at }: { c: Choice } & P) {
  const set = typeof c.from === 'string' ? content.optionSets[c.from] : undefined;
  const options = [...(c.options ?? []), ...(set?.options ?? [])];
  const what = c.kind === 'skill' || c.kind === 'expertise' ? (Array.isArray(c.from) ? c.from.map((s) => SKILLS[s]?.name ?? s).join(', ') : 'any skill') : c.kind === 'subclass' || c.kind === 'asi' ? '' : Array.isArray(c.from) ? c.from.map((x) => x.replace(/-/g, ' ')).join(', ') : '';
  return <div class="choicebox"><p><b>Choose {describeFormula(c.count)}{c.label ? `: ${c.label}` : ''}</b>{what && <small> {what}</small>}{set && <> <a href={at('optionSets', set.id)}>Full list</a></>}</p>
    {options.length > 0 && options.length <= 40 && <OptionList options={options} content={content} />}{c.kind === 'option' && !options.length && <Note>This list isn’t in the library yet, so there’s nothing to pick.</Note>}</div>;
}
const OptionList = ({ options, content }: { options: Option[]; content: Content }) => <div class="optlist">{options.map((o) => <details key={o.id}><summary>{o.name}{o.prereqText && <small>needs {o.prereqText}</small>}</summary><div class="stack tight"><Prose text={o.text} /><DoesList x={o} content={content} /></div></details>)}</div>;
function FeatureView({ f, content, at, level }: { f: Feature; level?: boolean } & P) {
  return <article class="feat"><h4>{f.name}{level && <small> level {f.level}</small>}</h4><Prose text={f.text} />{f.choices?.map((c) => <ChoiceView key={c.id} {...{ c, content, at }} />)}<DoesList x={f} content={content} /></article>;
}
const Facts = ({ rows }: { rows: [string, ComponentChildren][] }) => <dl class="factlist">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
const bonus = (a?: object) => Object.entries(a ?? {}).map(([k, v]) => `${ABILITY_NAMES[k as 'str']} ${signed(v as number)}`).join(', ');
const words = (l?: string[]) => l?.map((x) => x.replace(/-/g, ' ')).join(', ');

function Entry({ list, e, content, at, dm, edition }: P & { list: PackList; e: Any; dm: boolean; edition: Edition }) {
  const { say } = useApp();
  const parent = list === 'subclasses' ? content.classes[e.classId] : list === 'subspecies' ? content.species[e.speciesId] : undefined;
  const cls = list === 'classes' ? e.id : list === 'subclasses' ? e.classId : undefined;
  return <article class="stack entry" style={cls ? hue(cls) : undefined}>
    <p class="crumbs"><a href={at(list)}>{listName(list, edition)}</a>{parent && <> › <a href={at(list === 'subclasses' ? 'classes' : 'species', parent.id)}>{parent.name}</a></>}</p>
    <div class="row between"><div><h2 class="big">{e.name}</h2><p>{e.source && <span class="soft">{e.source} </span>}<Edition_ e={edition} /></p></div>
      {dm && <div class="row"><a class="btn" href={`#/workshop/edit/${edition}/${list}/${encodeURIComponent(e.id)}`}><Icon n="edit" />Edit</a><a class="btn quiet" href={`#/workshop/edit/${edition}/${list}/copy:${encodeURIComponent(e.id)}`} onClick={() => say('Working on a copy.')}>Copy</a></div>}</div>
    {list === 'classes' && <ClassView {...{ k: e as ClassDef, content, at, dm, edition }} />}
    {list === 'subclasses' && <><Prose text={e.text} />{(e as Subclass).features.map((f) => <FeatureView key={f.id + f.level} {...{ f, content, at }} level />)}</>}
    {(list === 'species' || list === 'subspecies') && <><Facts rows={[['Ability scores', bonus(e.abilities)], ['Size', e.size], ['Speed', e.speed && `${e.speed} ft`], ['Languages', words(e.languages)]]} /><Prose text={e.text} />{e.features.map((f: Feature) => <FeatureView key={f.id} {...{ f, content, at }} />)}
      {list === 'species' && sorted(content.subspecies).filter((s) => s.speciesId === e.id).map((s) => <details class="nest" key={s.id}><summary>{s.name}<small>{bonus(s.abilities)}</small></summary><div class="stack"><Prose text={s.text} />{s.features.map((f) => <FeatureView key={f.id} {...{ f, content, at }} />)}<a href={at('subspecies', s.id)}>Open on its own page</a></div></details>)}</>}
    {list === 'backgrounds' && <><Facts rows={[['Skills', e.skills.map((s: string) => SKILLS[s]?.name ?? s).join(', ')], ['Tools', words(e.tools)], ['Languages', words(e.languages)], ['Raises', e.abilityOptions?.map((a: 'str') => ABILITY_NAMES[a]).join(', ')], ['Feat', e.feat && <a href={at('feats', e.feat)}>{content.feats[e.feat]?.name ?? e.feat}</a>], ['Equipment', gearText(e.equipment)]]} /><Prose text={e.text} />{e.features.map((f: Feature) => <FeatureView key={f.id} {...{ f, content, at }} />)}</>}
    {list === 'feats' && <><Facts rows={[['Kind', e.category?.replace(/-/g, ' ')], ['Requires', e.prereqText]]} /><Prose text={e.text} />{e.choices?.map((c: Choice) => <ChoiceView key={c.id} {...{ c, content, at }} />)}<DoesList x={e} content={content} /></>}
    {list === 'spells' && <><Facts rows={[['Spell lists', (e as Spell).classes.map((x) => content.classes[x]?.name ?? x).join(', ')]]} /><SpellText s={e as Spell} /></>}
    {list === 'items' && <ItemView i={e as Item} content={content} />}
    {list === 'optionSets' && <><Prose text={e.text} /><OptionList options={e.options} content={content} /></>}
    {list === 'monsters' && <>{(e as Monster).image && <img class="monpic" src={e.image} alt="" />}<StatBlock m={e as Monster} /></>}
    {list === 'buffs' && <><Prose text={e.text} /><DoesList x={{ effects: e.effects }} content={content} /></>}
    {e.url && /^https?:/.test(e.url) && <p><a href={e.url} target="_blank" rel="noreferrer">Where this was imported from</a></p>}
  </article>;
}
const gearText = (g?: ClassDef['equipment']) => (g?.length ? <ul>{g.map((c, i) => <li key={i}>{c.options.map((o) => o.label).join('  or  ')}</li>)}</ul> : undefined);
export function ItemView({ i, content }: { i: Item; content: Content }) {
  return <><Facts rows={[['Kind', [i.rarity, i.category].filter(Boolean).join(', ')], ['Damage', i.weapon && `${i.weapon.dice} ${i.weapon.type}${i.weapon.versatile ? ` (${i.weapon.versatile} two-handed)` : ''}`], ['Properties', i.weapon?.properties.join(', ')], ['Range', i.weapon?.range], ['Mastery', i.weapon?.mastery], ['Armor Class', i.armor && `${i.armor.base}${i.armor.kind === 'heavy' ? '' : i.armor.dexMax !== undefined ? ` + Dexterity (max ${i.armor.dexMax})` : ' + Dexterity'}`], ['Needs', i.armor?.strength && `Strength ${i.armor.strength}`], ['Stealth', i.armor?.stealthDis && 'Disadvantage'], ['Attunement', i.attunement && (i.attuneText ? `Required, by ${i.attuneText}` : 'Required')], ['Can be', i.base?.length ? i.base.length > 8 ? `Any of ${i.base.length} weapons or armors` : i.base.map((b) => content.items[b]?.name ?? b).join(', ') : ''], ['Cost', i.cost], ['Weight', i.weight ? `${i.weight} lb` : '']]} /><Prose text={i.text} /><DoesList x={i} content={content} /></>;
}
function ClassView({ k, content, at, dm, edition }: P & { k: ClassDef; dm: boolean; edition: Edition }) {
  const subs = sorted(content.subclasses).filter((s) => s.classId === k.id);
  const levels = [...new Set(k.features.map((f) => f.level))].sort((a, b) => a - b);
  // several improvements in a row say the same thing: read it once
  const seen = new Set<string>();
  return <>
    <Facts rows={[['Hit die', `d${k.hitDie}`], ['Saving throws', k.saves.map((a) => ABILITY_NAMES[a]).join(', ')], ['Armor', words(k.armor) || 'None'], ['Weapons', words(k.weapons)], ['Tools', words(k.tools)], ['Skills', k.skills.from.length ? `Choose ${k.skills.count} from ${k.skills.from.map((s) => SKILLS[s]?.name ?? s).join(', ')}` : ''], ['Spellcasting', k.spellcasting && ABILITY_NAMES[k.spellcasting.ability]], ['Multiclassing needs', k.multiclass?.prereqText], ['Equipment', gearText(k.equipment)]]} />
    <Prose text={k.text} />
    <section class="subs"><div class="row between"><h3>{k.subclassLabel ?? 'Subclasses'} <small>chosen at level {k.subclassLevel}</small></h3>{dm && <a class="btn quiet" href={`#/workshop/edit/${edition}/subclasses/new:${encodeURIComponent(k.id)}`}><Icon n="plus" />New subclass</a>}</div>
      {subs.map((s) => <details class="nest" key={s.id}><summary>{s.name}<small>{s.source}</small></summary><div class="stack"><Prose text={s.text} />{s.features.map((f) => <FeatureView key={f.id + f.level} {...{ f, content, at }} level />)}<a href={at('subclasses', s.id)}>Open on its own page</a></div></details>)}{!subs.length && <p class="soft">None in the library yet.</p>}</section>
    <section><h3>Features by level</h3><ol class="levels">{levels.map((l) => <li key={l}><span class="lvbadge" aria-label={`Level ${l}`}>{l}</span><div>{k.features.filter((f) => f.level === l).map((f) => { const again = seen.has(f.name + f.text); seen.add(f.name + f.text); return again ? <p key={f.id}><b>{f.name}</b> <small>again</small></p> : <FeatureView key={f.id + l} {...{ f, content, at }} />; })}</div></li>)}</ol></section></>;
}

