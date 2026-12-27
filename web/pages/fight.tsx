/** One encounter: preparing it and running it. Every change goes to the server, which applies it and tells the other screens. */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CONDITIONS } from '../../shared/combat.ts';
import { signed } from '../../shared/engine.ts';
import { countsOf, fallen, healthOf, isDown, limitOf, nameOf, tagsOf, type Check, type Combatant, type Encounter, type HpKind, type Op, type Person, type Stats, type Suggestion, type TableSettings, type Tag } from '../../shared/encounter.ts';
import { crText, initOf, saveOf, type Difficulty } from '../../shared/monsters.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Content, type Monster } from '../../shared/types.ts';
import { api, loadContent } from '../api.ts';
import { EntryForm, unfinished } from '../editor.tsx';
import { unfloored, type BattleMap, type MapOp } from '../../shared/map.ts';
import { clock, useFresh, useNews, useSeconds } from '../live.ts';
import { nth, TimeLeft } from './table.tsx';
import { DmMap, Invite } from './dmmap.tsx';
import { CountFor, TallyBar, TallyDialog } from './tallies.tsx';
import { backTo, PickBack, PutBack } from './startpoint.tsx';
import { PicturePick, StatBlock } from '../statblock.tsx';
import { CONDITION } from '../tips.tsx';
import { Confirm, Dialog, Edition_, errorText, Field, go, Icon, keepInView, Note, NumberInput, Segmented, typing, useApp, useMedia, useTitle } from '../ui.tsx';

interface Full { e: Encounter; people: Record<string, Person>; hard: Difficulty; suggestions: Suggestion[]; undo: string | null; shown: boolean; settings: TableSettings; notes: string[]; now: number }
type Do = (op: Op) => Promise<boolean>;
type Ask = 'add' | 'tag' | 'start' | 'keys' | 'notes' | 'rename' | 'init' | 'block' | 'clear' | 'end' | 'stats' | 'log' | 'reset' | 'back' | 'invite' | 'counters' | null;
const vital = (c: Combatant, p?: Person) => (p ? { hp: p.hp, max: p.max, temp: p.temp, ac: p.ac } : { hp: c.hp, max: c.max, temp: c.temp, ac: c.block?.ac ?? 0 });
const HEALTH = { healthy: 'Healthy', hurt: 'Hurt', bloodied: 'Bloodied', critical: 'Critical', down: 'Down' };
const COLORS = [['', 'None'], ['#c0392b', 'Red'], ['#d98324', 'Orange'], ['#b59a1c', 'Yellow'], ['#3c8d4f', 'Green'], ['#2f7fb5', 'Blue'], ['#7d56b3', 'Purple'], ['#6d7a80', 'Gray']] as const;
export const statsText = (s: Stats) => { const all = Math.max(1, s.rounds); return [['The DM', s.dm, all] as const, ...s.people.map((p) => [p.name, p.ms, Math.max(1, p.rounds)] as const)]; };
export const StatsView = ({ s }: { s: Stats }) => <><p>{s.rounds} round{s.rounds === 1 ? '' : 's'} in {clock(s.ms / 1000)}.</p><table class="data"><thead><tr><th>Who</th><th>Total time</th><th>Each round</th></tr></thead><tbody>{statsText(s).map(([n, ms, r], i) => <tr key={i}><th scope="row">{n}</th><td>{clock(ms / 1000)}</td><td>{clock(ms / 1000 / r)}</td></tr>)}</tbody></table></>;

export const KEYS: [string, string][] = [['N', 'Next turn'], ['Alt N', 'Previous turn'], ['J, K', 'Select the next or previous combatant (with Shift: add to the selection)'], ['T', 'Damage'], ['L', 'Heal'], ['Alt T', 'Temporary hit points'], ['G', 'Add a condition or note'], ['R', 'Reaction used or ready'], ['H', 'Hide from players, or show'], ['Alt H', 'Show or hide AC for players'], ['Y', 'Notes'], ['F2', 'Rename'], ['E', 'Edit this one’s stat block'], ['Alt I', 'Change initiative'], ['Alt L', 'Link or unlink initiative'], ['Alt J, Alt K', 'Move down or up'], ['Alt D', 'Duplicate'], ['Delete', 'Remove'], ['A', 'Add combatants'], ['D', 'Roll dice'], ['Ctrl Z', 'Undo'], ['Alt R', 'Start the fight'], ['Alt Shift R', 'End the fight'], ['Alt Shift I', 'Roll everyone’s initiative again'], ['Alt Delete', 'Clear away the fallen'], ['?', 'This list']];

export function FightPage({ id, view }: { id: string; view?: string }) {
  const { say } = useApp();
  const onMap = view === 'map';
  const f = useFresh<Full>(() => api('GET', `fights/${id}`), (w, d) => (w === 'fight' && (!d.id || d.id === id)) || (w === 'character' && !!d.id && !!now.current?.people[d.id]), id);
  const now = useRef<Full>();
  now.current = f.v;
  // moves on the map arrive often, so only the map is fetched for them
  const place = (r: { map: BattleMap | null; undo: string | null }) => { const was = now.current; if (was) { const { map: _, ...e } = was.e; f.set({ ...was, undo: r.undo, e: r.map ? { ...e, map: r.map } : e }); } };
  const asked = useRef(0);
  useNews((w, d) => { if (w !== 'map' || d.id !== id) return; const n = ++asked.current; setTimeout(() => { if (n === asked.current) api('GET', `fights/${id}/map`).then((r) => { if (n === asked.current) place(r); }, () => undefined); }, 30); });
  const [picked, setPicked] = useState<string[]>([]);
  const [ask, setAsk] = useState<Ask>(null);
  const [amount, setAmount] = useState('');
  const [half, setHalf] = useState<string[]>([]);
  const amountBox = useRef<HTMLInputElement>(null);
  const wide = useMedia('(min-width: 1000px)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const full = f.v;
  useTitle(full?.e.name ?? 'Encounter');
  const seconds = useSeconds(full?.e.running ? full.e.turnAt : undefined, full?.now);
  const active = full?.e.active;
  // the selection follows the turn, so the right stat block is always open
  useEffect(() => { if (active && onMap && !wide) setPicked([]); // a phone needs the room for the map
    else if (active) { setPicked([active]); setHalf([]); setTimeout(() => document.querySelector('.fighter.now')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60); } }, [active]);
  const send = async (url: string, body: unknown) => { try { const r = await api<Full>('POST', `fights/${id}/${url}`, body); f.set(r); r.notes.forEach((n) => say(n)); return true; } catch (e) { say(errorText(e), true); return false; } };
  const act: Do = async (op) => { if (op.do !== 'map') return send('do', op); try { asked.current++; const r = await api('POST', `fights/${id}/do`, op); asked.current++; place(r); return true; } catch (e) { say(errorText(e), true); return false; } };
  const undo = () => send('undo', {});

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => { const g = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', g); return () => removeEventListener('keydown', g); }, []);
  if (f.error && !full) return <div class="stack"><Note bad>{errorText(f.error)}</Note><a href="#/dm">Back to the encounters</a></div>;
  if (!full) return <p>Loading…</p>;

  const { e, people } = full;
  const sel = e.combatants.filter((c) => picked.includes(c.id));
  const main = sel[0];
  const ids = sel.map((c) => c.id);
  const who = (c: Combatant) => nameOf(c, people);
  const many = sel.length > 1 ? `${sel.length} selected` : main ? who(main) : 'Nobody selected';
  const pick = (cid: string, add: boolean) => { setHalf([]); setPicked(add ? (picked.includes(cid) ? picked.filter((x) => x !== cid) : [...picked, cid]) : [cid]); };
  const hurt = async (kind: HpKind) => {
    const n = Math.floor(Number(amount) || 0);
    if (n < 1 || !ids.length) { amountBox.current?.focus(); return; }
    if (await act({ do: 'hp', ids, kind, amount: n, ...(kind === 'damage' && half.length ? { half: half.filter((x) => ids.includes(x)) } : {}) })) { setAmount(''); setHalf([]); }
  };
  const put = (p: Extract<Op, { do: 'set' }>['put']) => ids.length && void act({ do: 'set', ids, put: p });
  const link = () => { if (!main) return; if (sel.length > 1) void act({ do: 'link', ids }); else if (main.group) void act({ do: 'unlink', ids }); else say('Select two or more to link their initiative.'); };
  const map_ = !!full.e.map;
  const begin = () => (e.combatants.length ? setAsk('start') : say('Add someone first.', true));
  const step = (by: number, add: boolean) => { const i = e.combatants.findIndex((c) => c.id === (by > 0 ? picked.at(-1) : picked[0])); const c = e.combatants[Math.max(0, Math.min(e.combatants.length - 1, i < 0 ? 0 : i + by))]; if (c) { if (add) setPicked([...new Set(by > 0 ? [...picked, c.id] : [c.id, ...picked])]); else pick(c.id, false); } };
  keys.current = (ev) => {
    if (typing(ev) || ev.metaKey) return;
    const k = ev.code.startsWith('Key') ? ev.code.slice(3).toLowerCase() : ev.key;
    const combo = `${ev.ctrlKey ? 'ctrl+' : ''}${ev.altKey ? 'alt+' : ''}${ev.shiftKey && k !== '?' ? 'shift+' : ''}${k}`;
    const one = (g: () => void) => () => (main ? g() : say('Select someone first.'));
    const todo: Record<string, () => unknown> = {
      n: () => (e.running ? act({ do: 'next' }) : begin()), 'alt+n': () => act({ do: 'previous' }), j: () => step(1, false), k: () => step(-1, false), 'shift+j': () => step(1, true), 'shift+k': () => step(-1, true),
      t: one(() => amountBox.current?.focus()), l: one(() => (Number(amount) ? void hurt('heal') : amountBox.current?.focus())), 'alt+t': one(() => (Number(amount) ? void hurt('temp') : amountBox.current?.focus())), g: one(() => setAsk('tag')), r: one(() => put({ reaction: !main.reaction })), h: one(() => put({ hidden: !main.hidden })), 'alt+h': one(() => put({ showAc: !main.showAc })),
      y: one(() => { setSheetOpen(true); setTimeout(() => document.getElementById('fighter-notes')?.focus(), 50); }), F2: one(() => setAsk('rename')), e: one(() => (main.block ? setAsk('block') : go(`#/c/${main.character}`))), 'shift+e': one(() => (main.block ? setAsk('block') : go(`#/c/${main.character}`))), 'alt+i': one(() => setAsk('init')), 'alt+l': link, 'alt+j': one(() => act({ do: 'move', id: main.id, by: 1 })), 'alt+k': one(() => act({ do: 'move', id: main.id, by: -1 })),
      'alt+d': one(() => act({ do: 'duplicate', ids })), Delete: one(() => act({ do: 'remove', ids })), a: () => setAsk('add'), 'alt+q': () => setAsk('add'), d: () => document.getElementById('dice-box')?.focus(), 'ctrl+z': undo, 'alt+r': begin, 'alt+shift+r': () => e.running && setAsk('end'), 'alt+shift+i': () => act({ do: 'roll-initiative' }), 'alt+Delete': () => act({ do: 'clean' }), 'alt+shift+Delete': () => setAsk('clear'), 'alt+shift+t': () => act({ do: 'restore-party' }), '?': () => setAsk('keys'),
    };
    const go_ = todo[combo];
    if (go_) { ev.preventDefault(); void go_(); }
  };
  const detail = main && <Detail key={main.id} {...{ c: main, full, act, setAmount: (n) => setAmount(String(n)) }} onEdit={() => setAsk('block')} />;

  /** on the map of a wide screen the turn has no bar of its own */
  const oneRow = onMap && wide && e.running;
  const limit = limitOf(e, full.settings);
  const turns = <><div class="grow"><b>Round {e.round}</b>{limit ? <TimeLeft v={{ limit, turnAt: e.turnAt, now: full.now }} /> : <span class="soft"><Icon n="clock" />{clock(seconds)}</span>}</div>{limit > 0 && <button data-tip="More time for this turn" onClick={() => void act({ do: 'more-time', seconds: 30 })}>+30 s</button>}<button onClick={() => void act({ do: 'previous' })} aria-label="Previous turn"><Icon n="back" /></button><button class="primary" onClick={() => void act({ do: 'next' })}>Next turn<Icon n="right" /></button></>;
  return <div class={`fight${onMap ? ' onmap' : ''}`}>
    <div class="pagehead"><div><p><a href={e.place ? '#/dm/maps' : '#/dm'}>{e.place ? 'Maps' : 'Encounters'}</a></p><h1>{e.name}</h1><p class="row" style={{ gap: '.3rem .8rem' }}><Edition_ e={e.edition} />{(!e.place || e.combatants.some((c) => c.block)) && <Hard d={full.hard} />}</p></div>
      <div class="row"><nav class="seg" aria-label="View"><a href={`#/dm/fight/${id}`} class={onMap ? '' : 'on'} aria-current={onMap ? undefined : 'page'}>List</a><a href={`#/dm/fight/${id}/map`} class={onMap ? 'on' : ''} aria-current={onMap ? 'page' : undefined}><Icon n="map" />Map</a></nav>{onMap && e.map ? <Players {...{ full, act }} again={f.again} invite={() => setAsk('invite')} /> : <button onClick={() => setAsk('invite')}><Icon n="qr" />Invite</button>}<button class={onMap ? 'iconbtn' : ''} disabled={!full.undo} onClick={() => void undo()} aria-label="Undo" data-tip={full.undo ? `Undo: ${full.undo}` : undefined}><Icon n="undo" />{!onMap && 'Undo'}</button>{!onMap && <button onClick={() => setAsk('add')}><Icon n="plus" />Add</button>}
        <More items={[
          ...(onMap ? [['Add monsters or characters…', () => setAsk('add')]] as [string, () => void][] : []), ...(oneRow ? [['End the fight…', () => setAsk('end')]] as [string, () => void][] : []),
          [e.running ? 'Roll initiative again' : 'Roll everyone’s initiative', () => void act({ do: 'roll-initiative' })], ['Clear away the fallen', () => void act({ do: 'clean' })], [e.ffa ? 'End the free-for-all' : 'Free-for-all', () => void act({ do: 'ffa', on: !e.ffa })], ['Party to full hit points', () => void act({ do: 'restore-party' })], ['Reset the encounter…', () => setAsk('reset')], ...(e.map ? [['Put the map back…', () => setAsk('back')] as [string, () => void]] : []), ['Counters…', () => setAsk('counters')], ['Name, folder and notes', () => setAsk('notes')], ['Log', () => setAsk('log')], ...(e.stats ? [[fallen(e).length ? 'How the last fight ended' : 'Last fight’s times', () => setAsk('stats')] as [string, () => void]] : []),
          ...(map_ ? [] : [[full.shown ? 'Stop showing to players' : 'Show to players', async () => { try { await api('POST', 'table/show', { id: full.shown ? null : id }); f.again(); say(full.shown ? 'Players no longer see this encounter.' : 'This is the encounter players see now.'); } catch (x) { say(errorText(x), true); } }] as [string, () => void]]), ['Keyboard shortcuts', () => setAsk('keys')], ['Remove everyone', () => setAsk('clear')],
        ]} />{!e.running && <button class="primary" onClick={begin}><Icon n="play" />Start combat</button>}{oneRow && <div class="turns_">{turns}</div>}</div></div>

    {e.running && !oneRow && <div class="turnbar">{turns}<button class="quiet" onClick={() => setAsk('end')}>End fight</button></div>}
    {!onMap && <TallyBar {...{ e, act }} manage={() => setAsk('counters')} />}
    <Pending {...{ full, act, answer: (s, a) => void send(`suggestions/${s.id}`, { answer: a }) }} />

    {!e.combatants.length && !onMap ? <div class="panel stack tight" style={{ justifyItems: 'start' }}><h2>Nobody here yet</h2><p>Add monsters from the library and the characters who are playing. You can prepare a fight days before you run it.</p><button class="primary" onClick={() => setAsk('add')}>Add combatants</button></div>
      : onMap ? <DmMap {...{ e, people, act, picked, setPicked }} onAdd={() => setAsk('add')} top={<TallyBar {...{ e, act }} manage={() => setAsk('counters')} />} detail={main && <details class="mapdetail"><summary>{who(main)}: details and stat block</summary>{detail}</details>} />
      : <div class="fightcols"><section aria-label="Combatants" class="stack tight">
        <ol class="fighters">{e.combatants.map((c) => <Fighter key={c.id} {...{ c, counts: countsOf(e, c), p: c.character ? people[c.character] : undefined, name: who(c), now: c.id === active, on: picked.includes(c.id), all: e.combatants, people }} onPick={(add) => { pick(c.id, add); if (!add && !wide) setSheetOpen(true); }} onInit={() => { setPicked([c.id]); setAsk('init'); }} />)}</ol>
        <DiceBox />
      </section>
        {wide && <aside class="stack tight" aria-label="Selected combatant">{detail ?? <div class="panel"><p class="soft">Select someone to see their stat block.</p></div>}</aside>}</div>}

    {(onMap ? sel.length > 0 : e.combatants.length > 0) && <div class="actbar" role="group" aria-label="Change the selected combatants"><div class="who_"><b>{many}</b>{sel.length > 1 && <small>{sel.map(who).join(', ')}</small>}</div>
      <input ref={amountBox} class="num" inputMode="numeric" aria-label="Amount" placeholder="0" value={amount} onInput={(x) => setAmount(x.currentTarget.value.replace(/\D/g, '').slice(0, 5))} onKeyDown={(x) => { if (x.key === 'Enter') void hurt('damage'); if (x.key === 'Escape') x.currentTarget.blur(); }} />
      <button class="hurt" disabled={!ids.length} onClick={() => void hurt('damage')}>Damage</button><button class="mend" disabled={!ids.length} onClick={() => void hurt('heal')}>Heal</button><button disabled={!ids.length} onClick={() => void hurt('temp')}>Temp HP</button><button disabled={!ids.length} onClick={() => setAsk('tag')}>Condition</button>{e.ffa && e.running && sel.some((c) => c.character && !c.out) && <button class="kobtn" data-tip="They leave the fight and the map with at least 1 hit point, and their place is noted. They can go on watching." onClick={() => void act({ do: 'knock-out', ids })}>Knock out</button>}
      {e.tallies?.some((t) => t.each) && <Pop label="Count" disabled={!ids.length}>{() => <CountFor {...{ e, sel, act }} />}</Pop>}
      <More label="More" items={main ? [[main.reaction ? 'Reaction is ready again' : 'Reaction used', () => put({ reaction: !main.reaction })], [main.hidden ? 'Show to players' : 'Hide from players', () => put({ hidden: !main.hidden })], [main.showAc ? 'Hide AC from players' : 'Show AC to players', () => put({ showAc: !main.showAc })], [sel.length > 1 ? 'Link initiative' : 'Unlink initiative', link], ['Rename', () => setAsk('rename')], ['Change initiative', () => setAsk('init')], ['Move up', () => void act({ do: 'move', id: main.id, by: -1 })], ['Move down', () => void act({ do: 'move', id: main.id, by: 1 })], [main.side === 'foe' ? 'Make an ally' : 'Make an enemy', () => put({ side: main.side === 'foe' ? 'ally' : 'foe' })], ...(e.running ? [['Give them the turn', () => void act({ do: 'turn', id: main.id })], main.out ? [main.ko ? 'Bring back into the fight' : 'Join the fight', () => void act({ do: 'fight', ids, on: true })] : ['Leave the fight, stay on the map', () => void act({ do: 'fight', ids, on: false })], ...(main.out ? [] : [['Knock out: leave the fight and the map', () => void act({ do: 'knock-out', ids })]])] as [string, () => void][] : []), ['Duplicate', () => void act({ do: 'duplicate', ids })], ['Remove', () => void act({ do: 'remove', ids })]] : []} />{onMap && <button class="iconbtn quiet" aria-label="Select nobody" onClick={() => setPicked([])}><Icon n="close" /></button>}
      {sel.length > 1 && Number(amount) > 0 && <fieldset class="halves"><legend>Made the save (half damage)</legend>{sel.map((c) => <label class="check" key={c.id}><input type="checkbox" checked={half.includes(c.id)} onChange={() => setHalf(half.includes(c.id) ? half.filter((x) => x !== c.id) : [...half, c.id])} />{who(c)}</label>)}</fieldset>}</div>}

    {!wide && !onMap && sheetOpen && main && !ask && <Dialog wide title={who(main)} onClose={() => setSheetOpen(false)}>{detail}</Dialog>}
    {ask === 'add' && <Add full={full} act={act} onClose={() => setAsk(null)} />}
    {ask === 'tag' && main && <TagDialog {...{ full, sel, act }} onClose={() => setAsk(null)} />}
    {ask === 'start' && <Start {...{ full, act }} onAdd={() => setAsk('add')} onClose={() => setAsk(null)} />}
    {ask === 'rename' && main && <OneLine title={`Rename ${who(main)}`} label="Name" v={main.alias ?? ''} ph={who({ ...main, alias: undefined })} hint="Only for this encounter. Leave it empty to use the usual name." onClose={() => setAsk(null)} save={(alias) => act({ do: 'set', ids: [main.id], put: { alias } })} />}
    {ask === 'init' && main && <OneLine title={`Initiative: ${main.group ? 'linked group' : who(main)}`} label="Initiative" number v={String(main.initiative ?? '')} hint={`Their bonus is ${signed(main.character ? people[main.character]?.init ?? 0 : main.block ? initOf(main.block) : 0)}.`} extra={<button type="button" onClick={() => { void act({ do: 'roll-initiative', ids: [main.id] }); setAsk(null); }}><Icon n="d20" />Roll it</button>} onClose={() => setAsk(null)} save={(v) => act({ do: 'initiative', set: { [main.id]: v === '' ? null : Number(v) } })} />}
    {ask === 'block' && main?.block && <EditBlock c={main} name={who(main)} edition={e.edition} act={act} onClose={() => setAsk(null)} />}
    {ask === 'invite' && <Invite fight={{ id, shown: full.shown, map: map_ }} onShown={f.again} onClose={() => setAsk(null)} />}
    {ask === 'counters' && <TallyDialog {...{ e, act }} onClose={() => setAsk(null)} />}
    {ask === 'notes' && <About e={e} act={act} onClose={() => setAsk(null)} />}
    {ask === 'log' && <Dialog title="Log" onClose={() => setAsk(null)}><ul class="log">{e.log.map((l, i) => <li key={i}>{l.text} <small>{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></li>)}{!e.log.length && <li class="soft">Nothing yet.</li>}</ul></Dialog>}
    {ask === 'stats' && e.stats && <Dialog title={fallen(e).length ? 'How it ended' : 'How long everyone took'} onClose={() => setAsk(null)}>{fallen(e).length > 0 && <Ending e={e} people={people} />}<StatsView s={e.stats} /></Dialog>}
    {ask === 'keys' && <Dialog title="Keyboard shortcuts" onClose={() => setAsk(null)}><dl class="keys">{KEYS.map(([k, t]) => <div key={k}><dt>{k.split(', ').map((x, i) => <>{i > 0 && ' '}<kbd>{x}</kbd></>)}</dt><dd>{t}</dd></div>)}</dl><p class="soft">These work while you aren’t typing in a box.</p></Dialog>}
    {ask === 'end' && <Confirm title="End the fight?" yes="End the fight" onClose={() => setAsk(null)} onYes={async () => { if (await act({ do: 'end' }) && (full.settings.stats !== 'none' || fallen(e).length)) setAsk('stats'); }}><p>Initiative and timed conditions are cleared. Hit points stay as they are.{e.map && !e.map.off && ' The map stays open, and players can move freely on it again.'}</p></Confirm>}
    {ask === 'reset' && <Reset {...{ full, act }} onClose={() => setAsk(null)} />}
    {ask === 'back' && <PutBack e={e} op={(map) => act({ do: 'map', map })} onClose={() => setAsk(null)} />}
    {ask === 'clear' && <Confirm title="Remove everyone?" yes="Remove everyone" onClose={() => setAsk(null)} onYes={() => void act({ do: 'clear' })}><p>The encounter stays, but empty. You can undo this.</p></Confirm>}
  </div>;
}

/** Everyone's place. Those still standing share the best one. */
function Ending({ e, people }: { e: Encounter; people: Record<string, Person> }) {
  const out = fallen(e);
  const up = e.combatants.filter((c) => c.character && !c.ko && !c.out);
  return <ol class="ending">{up.length > 0 && <li><b>{up.length > 1 ? 'Still standing' : '1st'}</b> {up.map((c) => nameOf(c, people)).join(', ')}</li>}{out.map((c) => <li key={c.id}><b>{nth(c.ko!)}</b> {nameOf(c, people)}</li>)}</ol>;
}
/** A menu for what isn't needed every turn. */
/** A button whose panel opens beside it and stays on the screen. */
export function Pop({ label, children, disabled, class: cls = '', tip }: { label: ComponentChildren; children: (close: () => void) => ComponentChildren; disabled?: boolean; class?: string; tip?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (open && menu.current && ref.current ? keepInView(menu.current, ref.current) : undefined), [open]);
  useEffect(() => { if (!open) return; const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus(); } }; addEventListener('pointerdown', away); addEventListener('keydown', esc); return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc); }; }, [open]);
  return <div class="more_" ref={ref}><button aria-expanded={open} disabled={disabled} data-tip={open ? undefined : tip} onClick={() => setOpen(!open)}>{label}<Icon n="down" /></button>{open && <div class={`menu ${cls}`} ref={menu} popover="manual">{children(() => setOpen(false))}</div>}</div>;
}
export const More = ({ items, label = 'More' }: { items: [string, () => void][]; label?: string }) => <Pop label={label} disabled={!items.length}>{(close) => items.map(([t, g]) => <button key={t} class="quiet" onClick={() => { close(); g(); }}>{t}</button>)}</Pop>;

export function Hard({ d }: { d: Difficulty }) {
  if (!d.xp) return null;
  return <span data-tip={d.word ? `${d.names.map((n, i) => `${n}: ${d.budget[i].toLocaleString('en')} XP`).join('. ')}.${d.adjusted && d.adjusted !== d.xp ? ' Compared with the adjusted XP, which counts how many enemies there are.' : ''}` : 'Add the characters who are playing to see how hard this is.'} data-tip-title="Difficulty"><b>{d.word || 'Add characters to rate it'}</b> · {d.xp.toLocaleString('en')} XP{d.adjusted && d.adjusted !== d.xp ? `, counts as ${d.adjusted.toLocaleString('en')}` : ''}</span>;
}

export const HpBar = ({ hp, max }: { hp: number; max: number }) => <div class={`bar${hp * 2 <= max ? ' low' : ''}`}><i style={{ width: `${Math.max(0, Math.min(100, (hp / Math.max(1, max)) * 100))}%` }} /></div>;

function Fighter({ c, counts, p, name, now, on, onPick, onInit, all, people }: { c: Combatant; counts: ReturnType<typeof countsOf>; p?: Person; name: string; now: boolean; on: boolean; onPick: (add: boolean) => void; onInit: () => void; all: Combatant[]; people: Record<string, Person> }) {
  const v = vital(c, p);
  const down = isDown(c, p);
  return <li class={`fighter${now ? ' now' : ''}${on ? ' on' : ''}${down ? ' down' : ''} ${c.side}`} style={c.color ? { '--mark': c.color } as any : undefined}>
    <button class="ini" onClick={onInit} aria-label={`Initiative of ${name}: ${c.initiative ?? 'not rolled'}. Change it`}>{c.initiative ?? '–'}{c.group && <Icon n="link" />}</button>
    <button class="body" aria-pressed={on} onClick={(e) => onPick(e.ctrlKey || e.metaKey || e.shiftKey)}>
      <span class="nm">{c.image && <img src={c.image} alt="" />}<b>{name}</b>{now && <span class="st here">Now</span>}{down && !c.ko && <span class="st manual">{p ? `Down${p.death.fail || p.death.success ? `, saves ${p.death.success}–${p.death.fail}` : ''}` : 'Down'}</span>}{c.ko && <span class="st fail">Out, {nth(c.ko)}</span>}{c.fixed && <span class="flag_">Always on {c.initiative ?? '–'}</span>}{c.hidden && <span class="flag_"><Icon n="hide" />Hidden</span>}{c.reaction && <span class="flag_">Reaction used</span>}{c.side === 'ally' && !p && <span class="flag_">Ally</span>}</span>
      <span class="hp_"><span><b>{v.hp}</b>/{v.max}{v.temp > 0 && ` +${v.temp}`}</span><HpBar hp={v.hp} max={v.max} /></span><span class="ac_">AC <b>{v.ac}</b></span>
      {counts.length > 0 && <span class="tags_">{counts.map((t) => <span key={t.name} class="tag_ count_">{t.show !== 'all' && <Icon n="hide" />}{t.name} <b>{t.value}</b>{t.max !== undefined && `/${t.max}`}</span>)}</span>}
      <Tags {...{ c, p, all, people }} />
    </button>
    <label class="tickbox" data-tip="Select several to damage or change them together"><input type="checkbox" checked={on} onChange={() => onPick(true)} aria-label={`Select ${name}`} /></label></li>;
}
const lasts = (t: Tag, all: Combatant[], people: Record<string, Person>) => { if (t.left === undefined) return ''; const of = all.find((x) => x.id === t.of); return `${t.left === 1 ? '' : `${t.left} × `}${t.until} of ${of ? nameOf(of, people) : '?'}`; };
function Tags({ c, p, all, people }: { c: Combatant; p?: Person; all: Combatant[]; people: Record<string, Person> }) {
  const conc = p ? p.concentration : c.concentration;
  const tags = tagsOf(c, p);
  if (!tags.length && !conc && !(p && p.exhaustion)) return null;
  return <span class="tags_">{conc && <span class="tag_ conc_">Concentrating: {conc}</span>}{p && p.exhaustion > 0 && <span class="tag_">Exhaustion {p.exhaustion}</span>}{tags.map((t) => <span key={t.id} class="tag_" data-tip={CONDITION[t.text]}>{t.hidden && <Icon n="hide" />}{t.text}{t.left !== undefined && <small> {t.left > 1 ? `${t.left} rounds` : lasts(t, all, people)}</small>}</span>)}</span>;
}

/** What is waiting for the DM: players' suggestions and concentration saves. */
function Pending({ full, act, answer }: { full: Full; act: Do; answer: (s: Suggestion, a: 'full' | 'half' | 'no') => void }) {
  const { roll, say } = useApp();
  const { e, people, suggestions } = full;
  const over = e.ffa && e.running ? e.combatants.filter((c) => c.character && !c.out && isDown(c, people[c.character])) : [];
  const fell = e.running && e.map ? unfloored(e.map, e.combatants).filter((c) => !c.out && !over.includes(c)) : [];
  if (!suggestions.length && !e.checks.length && !over.length && !fell.length) return null;
  const nm = (id: string) => { const c = e.combatants.find((x) => x.id === id); return c ? nameOf(c, people) : 'someone who left'; };
  const con = (k: Check) => { const c = e.combatants.find((x) => x.id === k.who); return c?.character ? people[c.character]?.saves.con ?? 0 : c?.block ? saveOf(c.block, 'con') : 0; };
  return <section class="panel pending" aria-label="Waiting for you" aria-live="polite">
    {over.map((c) => <div class="line" key={`ko${c.id}`}><span class="grow"><b>{nm(c.id)}</b> is at 0 hit points</span><button class="primary" data-tip="They leave the fight and the map with 1 hit point, and their place is noted" onClick={() => void act({ do: 'knock-out', ids: [c.id] })}>Knock out</button></div>)}
    {fell.length > 0 && <div class="line"><span class="grow"><b>{fell.map((c) => nm(c.id)).join(', ')}</b> {fell.length > 1 ? 'have' : 'has'} no floor left to stand on</span><button class="primary" data-tip="They leave the fight and the map, and their place is noted" onClick={() => void act({ do: 'knock-out', ids: fell.map((c) => c.id) })}>Knock out{fell.length > 1 && ` all ${fell.length}`}</button></div>}
    {e.checks.map((k) => <div class="line" key={k.id}><span class="grow"><b>{nm(k.who)}</b> needs a <b>DC {k.dc}</b> Constitution save to keep <b>{k.spell}</b></span><button onClick={() => { const r = roll({ value: con(k), parts: [] }, `${nm(k.who)}: concentration`); say(r.total >= k.dc ? 'Concentration held.' : 'Concentration lost.', r.total < k.dc); void act({ do: 'check', id: k.id, kept: r.total >= k.dc }); }}><Icon n="d20" />Roll {signed(con(k))}</button><button onClick={() => void act({ do: 'check', id: k.id, kept: true })}>Kept</button><button onClick={() => void act({ do: 'check', id: k.id, kept: false })}>Lost</button></div>)}
    {suggestions.map((s) => <div class="line" key={s.id}><span class="grow"><b>{s.from}</b> suggests {s.kind === 'tag' ? <b>{s.text}</b> : <><b>{s.amount}</b> {s.kind === 'damage' ? 'damage' : 'healing'}</>} {s.kind === 'damage' ? 'to' : 'for'} <b>{s.targets.map(nm).join(', ')}</b></span><button class="primary" onClick={() => answer(s, 'full')}>Accept</button>{s.kind !== 'tag' && <button onClick={() => answer(s, 'half')}>Half</button>}<button onClick={() => answer(s, 'no')}>Reject</button></div>)}
  </section>;
}

function Detail({ c, full, act, setAmount, onEdit }: { c: Combatant; full: Full; act: Do; setAmount: (n: number) => void; onEdit: () => void }) {
  const { mode, setMode, say } = useApp();
  const { e, people } = full;
  const p = c.character ? people[c.character] : undefined;
  const v = vital(c, p);
  const name = nameOf(c, people);
  const tags = tagsOf(c, p);
  const conc = p ? p.concentration : c.concentration;
  const [notes, setNotes] = useState(c.notes ?? '');
  const [spell, setSpell] = useState('');
  const set = (x: Extract<Op, { do: 'set' }>['put']) => void act({ do: 'set', ids: [c.id], put: x });
  const keep = useRef(notes); keep.current = notes;
  const had = useRef(c.notes ?? ''); had.current = c.notes ?? '';
  // typed notes are kept even when the turn moves on before the box loses focus
  useEffect(() => () => { if (keep.current !== had.current) void act({ do: 'set', ids: [c.id], put: { notes: keep.current } }); }, []);
  return <section class="panel stack tight fdetail">
    <div class="row between"><h2>{name}</h2><div class="row">{c.block && <button class="quiet" onClick={onEdit}><Icon n="edit" />Edit</button>}{p && <a class="btn quiet" href={`#/c/${p.id}/play`}>Open sheet</a>}</div></div>
    <div class="hpline"><b>{HEALTH[healthOf(v.hp, v.max)]}</b><label>HP <NumberInput value={v.hp} min={full.settings.negative && !p ? -9999 : 0} onSet={(hp) => void act({ do: 'set-hp', id: c.id, hp })} label={`${name}: hit points`} /></label><span>of</span>{p ? <b>{v.max}</b> : <NumberInput value={v.max} min={1} onSet={(max) => void act({ do: 'set-hp', id: c.id, max })} label={`${name}: maximum hit points`} />}{v.temp > 0 && <span>+{v.temp} temporary</span>}<span>AC <b>{v.ac}</b></span></div>
    <div class="chips">
      {tags.map((t) => <button class="chip" key={t.id} data-tip={`${CONDITION[t.text] ?? ''} ${t.left !== undefined ? `Ends ${lasts(t, e.combatants, people)}.` : ''}`.trim() || undefined} onClick={() => void act(CONDITIONS.includes(t.text) ? { do: 'uncondition', id: c.id, text: t.text } : { do: 'untag', id: c.id, tag: t.id })} aria-label={`End ${t.text}`}>{t.hidden && <Icon n="hide" />}{t.text}<Icon n="close" /></button>)}
      {conc && <button class="chip" onClick={() => void act({ do: 'concentrate', id: c.id, on: '' })} aria-label={`End concentration on ${conc}`}>Concentrating: {conc}<Icon n="close" /></button>}
    </div>
    <Segmented label="Next d20 roll" value={mode} onSet={setMode} options={[{ id: 'normal', name: 'Normal' }, { id: 'adv', name: 'Advantage' }, { id: 'dis', name: 'Disadvantage' }]} />
    {p ? <PersonView p={p} name={name} act={act} id={c.id} /> : c.block && <StatBlock m={c.block} name={name} plain used={c.used} onUse={(key, by) => void act({ do: 'use', id: c.id, key, by })} onDamage={(n) => { setAmount(n); say(`${n} is ready in the amount box. Select the target, then Damage.`); }} />}
    <details class="fmore" open={!!c.notes}><summary>Notes, color and picture</summary><div class="stack tight">
      <Field label="Notes" hint="Only you see these."><textarea id="fighter-notes" rows={3} value={notes} onInput={(x) => setNotes(x.currentTarget.value)} onBlur={() => { if (notes !== (c.notes ?? '')) set({ notes }); }} /></Field>
      {!p && !conc && <form class="row" onSubmit={(x) => { x.preventDefault(); if (spell.trim()) { void act({ do: 'concentrate', id: c.id, on: spell }); setSpell(''); } }}><input class="grow" style={{ width: 'auto' }} aria-label="Concentrating on" placeholder="Concentrating on…" value={spell} onInput={(x) => setSpell(x.currentTarget.value)} /><button>Set</button></form>}
      <Field label="Color"><select value={c.color ?? ''} onChange={(x) => set({ color: x.currentTarget.value })}>{COLORS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      <PicturePick v={c.image} set={(image) => set({ image: image ?? '' })} /></div></details>
  </section>;
}

function PersonView({ p, name, act, id }: { p: Person; name: string; act: Do; id: string }) {
  const { roll } = useApp();
  const r = (n: number, what: string) => roll({ value: n, parts: [] }, `${name}: ${what}`);
  return <div class="statblock"><p class="facts"><span>{p.line}</span><span>Speed <b>{p.speed} ft</b></span>{p.inspiration && <span>Has inspiration</span>}</p>
    <p class="facts"><span>Passive Perception <b>{p.passive.perception}</b></span><span>Insight <b>{p.passive.insight}</b></span><span>Investigation <b>{p.passive.investigation}</b></span>{p.dcs.map((d) => <span key={d.name}>{d.name} save DC <b>{d.dc}</b></span>)}</p>
    <h4>Saves</h4><div class="chips">{ABILITIES.map((a) => <button class="rollbtn" key={a} onClick={() => r(p.saves[a], `${ABILITY_NAMES[a]} save`)}>{ABILITY_NAMES[a].slice(0, 3)} {signed(p.saves[a])}</button>)}</div>
    <details><summary>Skills</summary><div class="chips">{Object.entries(p.skills).map(([k, n]) => <button class="rollbtn" key={k} onClick={() => r(n, SKILLS[k].name)}>{SKILLS[k].name} {signed(n)}</button>)}</div></details>
    {(p.slots.length > 0 || p.resources.length > 0) && <><h4>What they have left</h4><p class="facts">{p.slots.map((s) => <span key={s.level}>{s.level === 'pact' ? 'Pact slots' : `Level ${s.level}`} <b>{s.left}</b>/{s.max}</span>)}{p.resources.map((s) => <span key={s.name}>{s.name} <b>{s.left}</b>/{s.max}</span>)}</p></>}
    {p.senses && <p><b>Senses</b> {p.senses}</p>}{p.defenses && <p><b>Defenses</b> {p.defenses}</p>}{p.languages && <p><b>Languages</b> {p.languages}</p>}
    <div class="res"><span class="grow">Exhaustion</span><div class="stepper"><button aria-label="Less exhaustion" disabled={!p.exhaustion} onClick={() => void act({ do: 'exhaustion', id, by: -1 })}>−</button><b>{p.exhaustion}</b><button aria-label="More exhaustion" disabled={p.exhaustion >= 6} onClick={() => void act({ do: 'exhaustion', id, by: 1 })}>+</button></div></div></div>;
}

function DiceBox() {
  const { dice, say } = useApp();
  const [t, setT] = useState('');
  return <form class="row dicebox" onSubmit={(e) => { e.preventDefault(); const x = t.trim().replace(/(^|[^\d])d/gi, '$11d'); if (!/^\s*\d+(d\d+)?(\s*[+-]\s*\d+(d\d+)?)*\s*$/i.test(x)) { say('Write dice like 2d6 + 3.', true); return; } if ([...x.matchAll(/(\d+)d(\d+)/gi)].some((m) => Number(m[1]) > 200 || !Number(m[2]) || Number(m[2]) > 1000)) { say('That’s too many dice.', true); return; } dice(x.toLowerCase(), t.trim()); }}><input id="dice-box" class="grow" style={{ width: 'auto' }} aria-label="Dice to roll" placeholder="Roll dice, such as 2d6 + 3" value={t} onInput={(e) => setT(e.currentTarget.value)} /><button><Icon n="d20" />Roll</button></form>;
}

function OneLine({ title, label, v, ph, hint, number, extra, save, onClose }: { title: string; label: string; v: string; ph?: string; hint?: string; number?: boolean; extra?: ComponentChildren; save: (v: string) => Promise<boolean>; onClose: () => void }) {
  const [t, setT] = useState(v);
  const [bad, setBad] = useState(false);
  return <Dialog title={title} onClose={onClose}><form class="stack tight" onSubmit={async (e) => { e.preventDefault(); if (number && t.trim() && !/^-?\d{1,3}$/.test(t.trim())) { setBad(true); return; } if (await save(t.trim())) onClose(); }}><Field label={label} hint={bad ? 'Enter a whole number.' : hint}><input autoFocus value={t} placeholder={ph} maxLength={120} inputMode={number ? 'text' : undefined} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setT(e.currentTarget.value)} /></Field><div class="row end">{extra}<button class="primary">Save</button></div></form></Dialog>;
}
function About({ e, act, onClose }: { e: Encounter; act: Do; onClose: () => void }) {
  const [v, set] = useState({ name: e.name, folder: e.folder ?? '', notes: e.notes ?? '' });
  return <Dialog title="Name and notes" onClose={onClose}><form class="stack tight" onSubmit={async (x) => { x.preventDefault(); if (await act({ do: 'about', ...v })) onClose(); }}><Field label="Name"><input required maxLength={120} value={v.name} onInput={(x) => set({ ...v, name: x.currentTarget.value })} /></Field><Field label="Folder" hint="Encounters in the same folder are listed together, such as a chapter or a place."><input maxLength={120} value={v.folder} onInput={(x) => set({ ...v, folder: x.currentTarget.value })} /></Field><Field label="Notes" hint="Only you see these."><textarea rows={6} value={v.notes} onInput={(x) => set({ ...v, notes: x.currentTarget.value })} /></Field><div class="row end"><button class="primary">Save</button></div></form></Dialog>;
}
function EditBlock({ c, name, edition, act, onClose }: { c: Combatant; name: string; edition: Encounter['edition']; act: Do; onClose: () => void }) {
  const [m, setM] = useState<Record<string, any>>(structuredClone(c.block!));
  const [content, setContent] = useState<Content | null>(null);
  useEffect(() => { void loadContent(edition).then((x) => setContent(x.content)); }, []);
  const trouble = unfinished('monsters', m, content ?? undefined);
  return <Dialog wide title={`Edit ${name}`} onClose={onClose}><Note>This changes only this one, in this encounter. The library keeps the original.</Note>{content && <EntryForm list="monsters" e={m} onChange={setM} content={content} lockId />}<div class="row end">{trouble && <span class="soft">To save, {trouble}.</span>}<button onClick={onClose}>Cancel</button><button class="primary" disabled={!!trouble} onClick={async () => { if (await act({ do: 'block', id: c.id, block: m as Monster })) onClose(); }}>Save</button></div></Dialog>;
}

function TagDialog({ full, sel, act, onClose }: { full: Full; sel: Combatant[]; act: Do; onClose: () => void }) {
  const { e, people } = full;
  const [text, setText] = useState('');
  const [timed, setTimed] = useState(false);
  const [left, setLeft] = useState(1);
  const [until, setUntil] = useState<'start' | 'end'>('end');
  const [of, setOf] = useState(e.active ?? sel[0].id);
  const [hidden, setHidden] = useState(false);
  const save = async (t = text) => { if (t.trim() && await act({ do: 'tag', ids: sel.map((c) => c.id), text: t, ...(hidden ? { hidden } : {}), ...(timed && e.running ? { left, until, of } : {}) })) onClose(); };
  return <Dialog title={`Add to ${sel.length > 1 ? `${sel.length} combatants` : nameOf(sel[0], people)}`} onClose={onClose}><form class="stack tight" onSubmit={(x) => { x.preventDefault(); void save(); }}>
    <div class="chips" role="group" aria-label="Conditions">{CONDITIONS.map((x) => <button type="button" class="chip" key={x} aria-pressed={text === x} data-tip={CONDITION[x]} onClick={() => setText(text === x ? '' : x)}>{x}</button>)}</div>
    <Field label="Or anything else"><input value={text} maxLength={120} placeholder="Hunter’s Mark, on fire, …" onInput={(x) => setText(x.currentTarget.value)} /></Field>
    {e.running ? <label class="check"><input type="checkbox" checked={timed} onChange={() => setTimed(!timed)} />Ends by itself</label> : <p class="soft">Once the fight has started, conditions can end by themselves.</p>}
    {timed && e.running && <div class="row timed"><span>After</span><NumberInput value={left} min={1} max={999} onSet={setLeft} label="Number of rounds" /><span>round{left === 1 ? '' : 's'}, at the</span><select aria-label="Start or end" value={until} onChange={(x) => setUntil(x.currentTarget.value as 'start')}><option value="end">end</option><option value="start">start</option></select><span>of the turn of</span><select aria-label="Whose turn" value={of} onChange={(x) => setOf(x.currentTarget.value)}>{e.combatants.map((c) => <option key={c.id} value={c.id}>{nameOf(c, people)}</option>)}</select></div>}
    <label class="check"><input type="checkbox" checked={hidden} onChange={() => setHidden(!hidden)} />Hide it from the players’ turn order</label>
    <div class="row end"><button class="primary" disabled={!text.trim()}>Add</button></div></form></Dialog>;
}

function Start({ full, act, onAdd, onClose }: { full: Full; act: Do; onAdd: () => void; onClose: () => void }) {
  const { say } = useApp();
  const { e, people } = full;
  const [out, setOut] = useState<string[]>([]);
  const [ffa, setFfa] = useState(!!e.ffa);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  // players may already be standing on another map
  useEffect(() => { if (!e.map) void api('GET', 'fights').then((l: { id: string; name: string; edition: string; open?: boolean; running: boolean }[]) => setOpen(l.find((x) => x.open && !x.running && x.id !== e.id && x.edition === e.edition) ?? null), () => undefined); }, []);
  const there = async () => { try { await api('POST', `fights/${open!.id}/do`, { do: 'add-from', combatants: e.combatants }); say(`Everyone from ${e.name} is at ${open!.name}. Place them on the map, then start combat.`); onClose(); go(`#/dm/fight/${open!.id}/map`); } catch (x) { say(errorText(x), true); } };
  const seen = new Set<string>();
  const rows = e.combatants.filter((c) => { if (!c.group) return true; if (seen.has(c.group)) return false; seen.add(c.group); return true; });
  const [v, set] = useState<Record<string, string>>(Object.fromEntries(rows.filter((c) => c.initiative !== null).map((c) => [c.id, String(c.initiative)])));
  const bonus = (c: Combatant) => (c.character ? people[c.character]?.init ?? 0 : c.block ? initOf(c.block) : 0);
  const row = (c: Combatant) => { const g = c.group ? e.combatants.filter((x) => x.group === c.group) : [c]; const n = g.map((x) => nameOf(x, people)).join(', '); const off = out.includes(c.id); return <div class="line" key={c.id}><label class="check grow" data-tip="Untick anyone who isn’t part of this fight. They stay where they are and can join later."><input type="checkbox" checked={!off} aria-label={`${n} takes part`} onChange={() => setOut(off ? out.filter((x) => x !== c.id) : [...out, c.id])} /><span><b>{n}</b> <small>{c.fixed ? 'always on this number' : signed(bonus(c))}{c.character && people[c.character]?.adv && ', advantage'}</small></span></label><input class="num" inputMode="text" disabled={off} value={off ? '' : v[c.id] ?? ''} placeholder="Roll" aria-label={`Initiative for ${n}`} onInput={(x) => set({ ...v, [c.id]: x.currentTarget.value.replace(/[^\d-]/g, '').slice(0, 3) })} /></div>; };
  const gone = e.combatants.filter((c) => out.some((i) => i === c.id || (!!c.group && e.combatants.find((x) => x.id === i)?.group === c.group))).map((c) => c.id);
  const chars = rows.filter((c) => c.character); const others = rows.filter((c) => !c.character);
  return <Dialog title="Roll for initiative" onClose={onClose}><form class="stack tight" onSubmit={async (x) => { x.preventDefault(); if (ffa !== !!e.ffa && !await act({ do: 'ffa', on: ffa })) return; if (await act({ do: 'start', ...(gone.length ? { out: gone } : {}), rolls: Object.fromEntries(Object.entries(v).filter(([, n]) => /^-?\d+$/.test(n)).map(([k, n]) => [k, Number(n)])) })) onClose(); }}>
    <p>Type the totals your players call out. Everyone left empty is rolled for.{!full.shown && ' Players see this fight once it starts.'}{e.map && ' From then on, players move only on their own turn.'}</p>
    {open && <div class="note stack tight"><p>Players are on <b>{open.name}</b> now. This encounter has no map of its own.</p><button type="button" onClick={() => void there()}><Icon n="map" />Fight there instead</button></div>}
    {chars.length > 1 && <label class="check set_"><input type="checkbox" checked={ffa} onChange={() => setFfa(!ffa)} /><span><b>Free-for-all</b><small class="block">Every character for themselves: nobody shares sight, rivals block each other’s way, and they see each other’s health only in words.</small></span></label>}
    {!ffa && !e.combatants.some((c) => c.block) && <div class="note stack tight"><p>There are no monsters here yet.</p><button type="button" onClick={onAdd}><Icon n="plus" />Add monsters or a prepared encounter</button></div>}{chars.length > 0 && <section><h3>Characters</h3>{chars.map(row)}</section>}{others.length > 0 && <section><h3>Monsters and others</h3>{others.map(row)}</section>}<div class="row end"><button type="button" onClick={onClose}>Cancel</button><button class="primary" disabled={gone.length === e.combatants.length}>Start combat</button></div></form></Dialog>;
}
/** Everything a reset does is said, and the map only changes when asked. */
function Reset({ full, act, onClose }: { full: Full; act: Do; onClose: () => void }) {
  const { e } = full;
  const m = e.map;
  const [v, setV] = useState(() => backTo(e));
  const [map, setMap] = useState(!!m?.start);
  const seen = !!m && full.shown && (e.running ? !m.off : !!m.open);
  const [close, setClose] = useState(seen);
  return <Dialog title="Reset the encounter?" onClose={onClose}><p>Monsters go back to full hit points without conditions, and initiative, rounds and the log are cleared. Characters keep their hit points and conditions.</p>
    {m && <section class="stack tight"><h3>The map</h3>{m.start || m.home ? <><Segmented label="The map" value={map ? 'back' : 'stay'} onSet={(x) => setMap(x === 'back')} options={[{ id: 'stay', name: 'Leave it as it is' }, { id: 'back', name: 'Put it back' }]} />{map && <PickBack {...{ e, v }} onSet={setV} />}</> : <p>It stays as it is. To be able to put it back, save a starting point under <b>Setup</b> on the map.</p>}
      {seen && <label class="check"><input type="checkbox" checked={close} onChange={() => setClose(!close)} />Stop showing it to players</label>}</section>}
    <div class="row end"><button onClick={onClose}>Cancel</button><button class="primary" onClick={async () => { if (await act({ do: 'reset', ...(map && v.what.length ? { map: v } : {}), ...(close ? { close } : {}) })) onClose(); }}>Reset</button></div></Dialog>;
}
/** Everything about what players see of this map and may do on it, behind one button that says how it is now. */
function Players({ full, act, again, invite }: { full: Full; act: Do; again: () => void; invite: () => void }) {
  const { say } = useApp();
  const { e, people } = full;
  const m = e.map!;
  const run = e.running;
  const open = full.shown && (run ? !m.off : !!m.open);
  const plain = e.combatants.filter((c) => !c.character && c.side === 'foe' && !c.hidden && m.tokens[c.id]);
  const off = e.combatants.filter((c) => c.character && !m.tokens[c.id]);
  const set = (put: Extract<MapOp, { m: 'set' }>['put']) => void act({ do: 'map', map: { m: 'set', put } });
  const show = async (on: boolean) => { if (run) { set({ off: !on }); return; } try { await api('POST', 'table/show', on ? { id: e.id, open: true } : { id: null }); again(); say(on ? 'Players see this map now.' : 'Players no longer see this map.'); } catch (x) { say(errorText(x), true); } };
  const list = (l: Combatant[]) => (l.length > 3 ? `${l.slice(0, 2).map((c) => nameOf(c, people)).join(', ')} and ${l.length - 2} more` : l.map((c) => nameOf(c, people)).join(', '));
  const moves = run ? m.moves : m.roam ?? 'free';
  const now = !open ? 'Only you see this' : moves === 'locked' ? 'Players: paused' : run ? (moves === 'turns' ? 'Players: by turns' : 'Players: moving freely') : 'Players: exploring';
  return <Pop class="players_" tip="What players see of this map, whether they may move, and inviting them" label={<><Icon n={open ? 'eye' : 'hide'} />{now}</>}>{(close) => <div class="stack tight">
    <p>{open ? (run ? 'Players see this map in the fight.' : 'Players are exploring this map. Starting combat switches to turns by itself.') : run ? 'The map is hidden. Players get the plain turn order.' : 'Show it, and players can walk around on it without a fight.'}</p>
    {!run && plain.length > 0 && <p>{open ? 'Players notice' : 'They will notice'} <b>{list(plain)}</b> on coming into view. <button class="aslink" onClick={() => void act({ do: 'set', ids: plain.map((c) => c.id), put: { hidden: true } })}>Hide {plain.length > 1 ? 'them all' : 'them'}</button></p>}
    {off.length > 0 && <p>Not on the map yet: <b>{list(off)}</b>. Place them on the Move tab.</p>}
    {open && <div><b class="block">Players may move</b><Segmented<'turns' | 'free' | 'locked'> label="Players may move" value={moves} onSet={(v) => set(run ? { moves: v } : { roam: v === 'locked' ? 'locked' : 'free' })} options={[...(run ? [{ id: 'turns' as const, name: 'On their turn', tip: 'Each player moves on their own turn, up to their speed' }] : []), { id: 'free', name: 'Freely', tip: 'Everyone can move at any time. Walls and closed doors still stop them.' }, { id: 'locked', name: 'Not now', tip: 'Nobody can move until you change this. You still can.' }]} /></div>}
    <div class="row">{open ? <button onClick={() => void show(false)}><Icon n="hide" />{run ? 'Hide the map' : 'Stop showing'}</button> : <button class="primary" onClick={() => void show(true)}><Icon n="eye" />Show to players</button>}<button onClick={() => { close(); invite(); }}><Icon n="qr" />Invite</button></div></div>}</Pop>;
}

function Add({ full, act, onClose }: { full: Full; act: Do; onClose: () => void }) {
  const { say } = useApp();
  const { e, settings } = full;
  const [tab, setTab] = useState<'monsters' | 'party' | 'quick' | 'saved'>('monsters');
  const [content, setContent] = useState<Content | null>(null);
  const [q, setQ] = useState(''); const [cr, setCr] = useState(''); const [type, setType] = useState('');
  const [n, setN] = useState(40);
  const [qty, setQty] = useState(1); const [hp, setHp] = useState<'average' | 'rolled' | 'max' | 'minion'>(settings.hpFrom); const [hidden, setHidden] = useState(false); const [ally, setAlly] = useState(false);
  const [look, setLook] = useState<Monster | null>(null);
  const [party, setParty] = useState<{ people: Person[]; away: string[] } | null>(null);
  const [on, setOn] = useState<string[]>([]);
  const [saved, setSaved] = useState<{ id: string; name: string; edition: string; who: string[] }[] | null>(null);
  const [quick, setQuick] = useState({ name: '', hp: '10', ac: '10', init: '0', side: 'foe' as 'foe' | 'ally', exact: false });
  useEffect(() => {
    void loadContent(e.edition).then((x) => setContent(x.content), (x) => say(errorText(x), true));
    void api('GET', 'party').then((x) => { setParty(x); setOn(x.people.filter((p: Person) => p.edition === e.edition && !x.away.includes(p.id) && !e.combatants.some((c) => c.character === p.id)).map((p: Person) => p.id)); }, (x) => say(errorText(x), true));
    void api('GET', 'fights').then(setSaved, () => setSaved([]));
  }, []);
  const all = useMemo(() => Object.values(content?.monsters ?? {}).sort((a, b) => a.name.localeCompare(b.name)), [content]);
  const crs = [...new Set(all.map((m) => m.cr))].sort((a, b) => a - b);
  const types = [...new Set(all.map((m) => m.type.replace(/ \(.*/, '')))].filter(Boolean).sort();
  const s = q.trim().toLowerCase();
  const rows = all.filter((m) => (!s || m.name.toLowerCase().includes(s) || m.type.toLowerCase().includes(s)) && (!cr || m.cr === Number(cr)) && (!type || m.type.startsWith(type))).sort((a, b) => Number(b.name.toLowerCase().startsWith(s)) - Number(a.name.toLowerCase().startsWith(s)));
  useEffect(() => setN(40), [q, cr, type]);
  const add = async (m: Monster) => { if (await act({ do: 'add-monsters', block: m, qty, hp, ...(hidden ? { hidden } : {}), side: ally ? 'ally' : 'foe' })) say(`Added ${qty > 1 ? `${qty} × ` : ''}${m.name}.`); };
  const people = party?.people.filter((p) => p.edition === e.edition) ?? [];
  return <Dialog wide title="Add combatants" onClose={onClose}>
    <Segmented label="From" value={tab} onSet={setTab} options={[{ id: 'monsters', name: 'Monsters' }, { id: 'party', name: 'Characters' }, { id: 'quick', name: 'Quick' }, { id: 'saved', name: 'Another encounter' }]} />
    {tab === 'monsters' && (look ? <div class="stack tight"><div class="row between"><button onClick={() => setLook(null)}><Icon n="back" />Back to the list</button><button class="primary" onClick={() => { void add(look); setLook(null); }}>Add {qty > 1 && `${qty} × `}{look.name}</button></div><h3>{look.name}</h3><StatBlock m={look} /></div> : <>
      <div class="filterbar"><input type="search" autoFocus placeholder={`Search ${all.length} monsters`} aria-label="Search monsters" value={q} onInput={(x) => setQ(x.currentTarget.value)} /><select aria-label="Challenge" value={cr} onChange={(x) => setCr(x.currentTarget.value)}><option value="">Any challenge</option>{crs.map((c) => <option key={c} value={c}>CR {crText(c)}</option>)}</select><select aria-label="Type" value={type} onChange={(x) => setType(x.currentTarget.value)}><option value="">Any type</option>{types.map((t) => <option key={t}>{t}</option>)}</select></div>
      <div class="row addopts"><label class="row">How many <NumberInput value={qty} min={1} max={50} onSet={setQty} label="How many" /></label><label class="row">Hit points <select value={hp} onChange={(x) => setHp(x.currentTarget.value as 'average')}><option value="average">Average</option><option value="rolled">Rolled</option><option value="max">Maximum (boss)</option><option value="minion">1 (minion)</option></select></label><label class="check"><input type="checkbox" checked={hidden} onChange={() => setHidden(!hidden)} />Hidden</label><label class="check"><input type="checkbox" checked={ally} onChange={() => setAlly(!ally)} />Ally</label></div>
      {!content ? <p>Loading…</p> : <div class="scroll pickmon"><table class="data"><thead><tr><th>Monster</th><th>CR</th><th>Type</th><th>AC</th><th>HP</th><td /></tr></thead><tbody>{rows.slice(0, n).map((m) => <tr key={m.id}><th scope="row"><button class="aslink" onClick={() => setLook(m)}>{m.name}</button>{m.source && !m.source.startsWith('SRD') && <small> {m.source}</small>}</th><td>{crText(m.cr)}</td><td>{m.type}</td><td>{m.ac}</td><td>{m.hp}</td><td><button class="small" onClick={() => void add(m)} aria-label={`Add ${m.name}`}>Add</button></td></tr>)}</tbody></table>{rows.length > n && <button class="quiet" onClick={() => setN(n + 100)}>Show more ({rows.length - n} left)</button>}{!rows.length && <Note>Nothing matches. You can <a href={`#/workshop/edit/${e.edition}/monsters/new`}>make a monster</a> or <a href="#/workshop/import">import one</a>.</Note>}</div>}</>)}
    {tab === 'party' && (!party ? <p>Loading…</p> : !people.length ? <Note>There are no finished characters for the {e.edition} rules.</Note> : <form class="stack tight" onSubmit={async (x) => { x.preventDefault(); if (await act({ do: 'add-characters', ids: on })) onClose(); }}>{people.map((p) => { const here = e.combatants.some((c) => c.character === p.id); return <label class="check line" key={p.id}><input type="checkbox" disabled={here} checked={here || on.includes(p.id)} onChange={() => setOn(on.includes(p.id) ? on.filter((y) => y !== p.id) : [...on, p.id])} /><span class="grow"><b>{p.name}</b> <small>{p.line}{here && ', already here'}</small></span></label>; })}<p class="soft">Their hit points and conditions stay in step with their own sheets.</p><div class="row end"><button class="primary" disabled={!on.length}>Add {on.length || ''}</button></div></form>)}
    {tab === 'quick' && <form class="stack tight" onSubmit={async (x) => { x.preventDefault(); if (quick.name.trim() && await act({ do: 'add-quick', name: quick.name.trim(), hp: Math.max(1, Number(quick.hp) || 1), ac: Math.max(0, Number(quick.ac) || 10), init: Number(quick.init) || 0, side: quick.side, ...(quick.exact ? { exact: true } : {}) })) { say(`Added ${quick.name}.`); setQuick({ ...quick, name: '' }); } }}><p class="soft">Just a name and three numbers, for when somebody unexpected joins in.</p><Field label="Name"><input required maxLength={120} value={quick.name} onInput={(x) => setQuick({ ...quick, name: x.currentTarget.value })} /></Field><div class="edgrid">{([['hp', 'Hit points'], ['ac', 'Armor Class'], ['init', quick.exact ? 'Initiative' : 'Initiative bonus']] as const).map(([k, l]) => <Field key={k} label={l}><input inputMode="text" value={quick[k]} onInput={(x) => setQuick({ ...quick, [k]: x.currentTarget.value.replace(/[^\d-]/g, '') })} /></Field>)}</div><Segmented label="Side" value={quick.side} onSet={(side) => setQuick({ ...quick, side })} options={[{ id: 'foe', name: 'Enemy' }, { id: 'ally', name: 'Ally' }]} /><label class="check set_"><input type="checkbox" checked={quick.exact} onChange={() => setQuick({ ...quick, exact: !quick.exact, init: quick.exact ? '0' : '20' })} /><span>Always acts on this initiative<small class="block">For the arena itself, a trap or a lair, such as 20. It is never rolled and goes last in a tie. Players see its name unless you hide it.</small></span></label><div class="row end">{!e.combatants.some((c) => c.name === 'Arena') && <button type="button" data-tip="Adds someone called Arena, for what the place itself does each round" onClick={async () => { if (await act({ do: 'add-quick', name: 'Arena', hp: 1, ac: 10, init: 20, side: 'foe', exact: true })) say('Added Arena, always on 20.'); }}>Add an Arena turn on 20</button>}<button class="primary">Add</button></div></form>}
    {tab === 'saved' && (!saved ? <p>Loading…</p> : (() => { const l = saved.filter((x) => x.id !== e.id && x.edition === e.edition && x.who.length); return l.length ? <>{l.map((x) => <div class="line" key={x.id}><span class="grow"><b>{x.name}</b><small class="block">{x.who.join(', ')}</small></span><button onClick={async () => { try { const other = await api<Full>('GET', `fights/${x.id}`); if (await act({ do: 'add-from', combatants: other.e.combatants.filter((c) => c.block).map((c) => ({ ...c, hp: c.max, temp: 0, used: {} })) })) { say(`Added everyone from ${x.name}.`); onClose(); } } catch (y) { say(errorText(y), true); } }}>Add its monsters</button></div>)}</> : <Note>No other {e.edition} encounters have anyone in them yet.</Note>; })())}
  </Dialog>;
}

