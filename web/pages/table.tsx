/** The fight as players may see it: on their own device, and on a screen for the whole table. */
import { PlayerPage, TourneyBoard, useTourney } from './tourney.tsx';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CONDITIONS } from '../../shared/combat.ts';
import type { Check, Health, Seen } from '../../shared/encounter.ts';
import { ScreenPosts } from '../posts.tsx';
import { Effects, SceneView, useStage, Weather } from '../stage.tsx';
import { api, ApiError } from '../api.ts';
import { asThem } from '../as.ts';
import { clock, connect, useFresh, useLeft, usePings, useSeconds, useTable, type SeenTable } from '../live.ts';
import { CONDITION } from '../tips.tsx';
import { errorText, Dialog, Field, Icon, Note, Segmented, useApp, useTitle } from '../ui.tsx';
import { Board, type BoardApi } from '../board.tsx';
import { StatsView } from './fight.tsx';
import { MapButtons, sceneOf, useMap, useTiles, type MapAnswer } from './map.tsx';

const HEALTH: Record<Health, string> = { healthy: 'Healthy', hurt: 'Hurt', bloodied: 'Bloodied', critical: 'Critical', down: 'Down' };
type View = NonNullable<SeenTable>;
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** Counts down a turn that may only take so long. It never ends the turn by itself. */
export function TimeLeft({ v, mine, plain }: { v: { limit?: number; turnAt?: number; now?: number }; /** buzzes the phone near the end */ mine?: boolean; plain?: boolean }) {
  const n = useLeft(v);
  const was = useRef(n);
  useEffect(() => { const a = was.current; was.current = n; if (!mine || a === undefined || n === undefined) return; if ((a > 10 && n <= 10) || (a > 0 && n <= 0)) try { navigator.vibrate?.(n <= 0 ? [120, 80, 120] : 60); } catch { /* not on this device */ } }, [n]);
  if (n === undefined) return null;
  return <span class={`timeleft${n <= 0 ? ' over' : n <= 10 ? ' soon' : ''}`}><Icon n="clock" />{n <= 0 ? 'Time’s up' : plain ? clock(n) : `${clock(n)} left`}<span class="sr" role="status">{n === 10 && '10 seconds left'}</span></span>;
}
/** Who is out, the best place first. */
export const Fallen = ({ v }: { v: Pick<View, 'fallen'> }) => (v.fallen.length ? <section class="fallen"><h3>Out</h3><ol>{v.fallen.map((f) => <li key={f.id} class={f.mine ? 'mine' : ''}><b>{nth(f.place)}</b> {f.name}{f.mine && ' (you)'}</li>)}</ol></section> : null);
export function OutNote({ v }: { v: Pick<View, 'fallen' | 'out' | 'running' | 'map'> }) {
  const mine = v.fallen.filter((f) => f.mine);
  if (!v.out || !v.running || !mine.length) return null;
  return <div class="panel row between" role="status"><b>{mine.length > 1 ? 'Your characters are out' : `${mine[0].name} is out, in ${nth(mine[0].place)} place`}. You can still watch.</b>{v.map && <a class="btn" href="#/map"><Icon n="map" />Watch the map</a>}</div>;
}

/** What is counted for everyone together. */
export const Tallies = ({ list }: { list?: { name: string; value: number; max?: number }[] }) => (list?.length ? <ul class="tallies" aria-label="Counters">{list.map((t) => <li key={t.name}>{t.name} <b>{t.value}</b>{t.max !== undefined && <small>of {t.max}</small>}</li>)}</ul> : null);
export function Order({ v, big, plain, picked, onPick }: { v: View; big?: boolean; /** no initiative: nobody is fighting */ plain?: boolean; picked?: string[]; onPick?: (id: string) => void }) {
  const at = v.combatants.findIndex((c) => c.active);
  const list = v.activeFirst && at > 0 ? [...v.combatants.slice(at), ...v.combatants.slice(0, at)] : v.combatants;
  const seconds = useSeconds(v.timer ? v.turnAt : undefined, v.now);
  const row = (c: Seen) => <>{c.image && <img src={c.image} alt="" />}<span class="grow"><span class="nm"><b>{c.name}</b>{c.active && v.running && <span class="st here">{v.between ? 'Just went' : 'Now'}</span>}{c.reaction && <span class="flag_">Reaction used</span>}</span>{(c.tags.length > 0 || c.counts) && <span class="tags_">{c.counts?.map((t) => <span class="tag_ count_" key={t.name}>{t.name} <b>{t.value}</b>{t.max !== undefined && `/${t.max}`}</span>)}{c.tags.map((t) => <span class="tag_" key={t.text} data-tip={CONDITION[t.text]}>{t.text}{t.left !== undefined && t.left > 1 && <small> {t.left} rounds</small>}</span>)}</span>}</span>
    <span class="seenhp">{c.hp !== undefined ? <b>{c.hp}{/^(−|0$)/.test(c.hp) ? '' : ' HP'}</b> : c.health && <b class={`h_${c.health}`}>{HEALTH[c.health]}</b>}{c.ac !== undefined && <small>AC {c.ac}</small>}</span></>;
  return <div class={`order${big ? ' big' : ''}${plain ? ' plain_' : ''}`}><Tallies list={v.tallies} />{v.running && <div class="row between orderhead">{v.round !== undefined && <h2>Round {v.round}</h2>}{v.limit ? <TimeLeft v={v} /> : v.timer && <span class="soft"><Icon n="clock" />{clock(seconds)}</span>}</div>}{v.between && <Note>Something you can’t see is taking its turn.</Note>}
    <ol>{list.map((c, i) => <li key={c.id} class={`seen${c.active && v.running ? ' now' : ''}${c.mine ? ' mine' : ''}${c.health === 'down' ? ' down' : ''}${v.activeFirst && at > 0 && i === v.combatants.length - at ? ' wrap' : ''}`} style={c.color ? { '--mark': c.color } as any : undefined}>{!plain && <span class="ini">{c.initiative ?? '–'}</span>}{onPick ? <button class="body" aria-pressed={picked?.includes(c.id)} onClick={() => onPick(c.id)}>{row(c)}</button> : <div class="body">{row(c)}</div>}</li>)}</ol><Fallen v={v} /></div>;
}

export function useTell(after: () => void) {
  const { say } = useApp();
  return async (b: object) => { try { const r = await api('POST', 'table', b); if (r.said) say(r.said); after(); return true; } catch (e) { say(errorText(e), true); after(); return false; } };
}
export const Checks = ({ list, tell }: { list: Check[]; tell: (b: object) => unknown }) => <>{list.map((k) => <div class="note bad stack tight" role="alert" key={k.id}><p>You took damage. Make a <b>DC {k.dc} Constitution save</b> to keep <b>{k.spell}</b>.</p><div class="row"><button class="primary" onClick={() => tell({ do: 'check', check: k.id, roll: true })}><Icon n="d20" />Roll it for me</button><button onClick={() => tell({ do: 'check', check: k.id, kept: true })}>I made it</button><button onClick={() => tell({ do: 'check', check: k.id, kept: false })}>I failed</button></div></div>)}</>;

/** The table and, beside it, what a player can look up for themselves. */
function TableNav({ at }: { at: string }) {
  const t = useTourney().v;
  return <nav class="tabs plain" aria-label="Table">{[['', 'The table', '#/table'], ...(t?.seen || at === 'contest' ? [['contest', 'Tournament', '#/table/contest']] : []), ['order', 'Turn order', '#/table/order'], ['party', 'Party', '#/table/party'], ['map', 'My map', '#/map']].map(([k, n, h]) => <a key={k} href={h} aria-current={at === k ? 'page' : undefined}>{n}</a>)}</nav>;
}
export function TablePage({ view }: { view?: string }) {
  return <div class="stack"><TableNav at={view === 'order' || view === 'party' || view === 'contest' ? view : ''} />{view === 'contest' ? <PlayerPage /> : view === 'order' ? <Fight /> : view === 'party' ? <PartyPage /> : <OnTable />}</div>;
}
function OnTable() {
  const { me } = useApp();
  const v = useTable().v;
  useTitle('Table');
  // what the game wants from this player stays in reach, whatever the table shows
  const mine = me.role === 'dm' ? [] : v?.combatants.filter((c) => c.mine && c.character) ?? [];
  const now = mine.filter((c) => c.active || c.initiative === null || v!.checks.some((k) => k.who === c.id));
  const tell = v?.exploring ? mine.slice(0, 1) : now.length ? now : mine.slice(0, 1);
  return <><h1 class="sr">The table</h1>{me.role === 'dm' && <p class="soft">This is the table as every player sees it. You choose what is on it under <a href="#/dm/screen">DM screen &gt; Table</a>.</p>}{tell.map((c) => <AtTable key={c.id} id={c.character!} />)}{v && me.role !== 'dm' && <OutNote v={v} />}<Shown from="shown" /></>;
}
function PartyPage() {
  const f = useFresh<Seen[]>(() => api('GET', 'table/party'), (w) => w === 'stage' || w === 'party');
  useTitle('Party');
  return <><h1>The party</h1>{f.v ? f.v.length ? <PartyBoard list={f.v} /> : <p>No characters are at the table yet.</p> : f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>}</>;
}
const PartyBoard = ({ list, big }: { list: Seen[]; big?: boolean }) => <Order big={big} plain v={{ name: '', running: false, fallen: [], combatants: list, suggest: false, timer: false, activeFirst: false, checks: [], waiting: 0, now: 0, map: false, exploring: false, next: false }} />;
/** The fight as this player's characters know it, and what they can do in it. */
function Fight() {
  const { me, say } = useApp();
  const t = useTable();
  const tell = useTell(t.again);
  const [on, setOn] = useState<string[]>([]);
  const [n, setN] = useState(''); const [kind, setKind] = useState<'damage' | 'heal' | 'tag'>('damage'); const [cond, setCond] = useState('');
  const [ini, setIni] = useState<Seen | null>(null);
  useTitle('Turn order');
  const v = t.v;
  if (v === undefined) return t.error ? <Note bad>{errorText(t.error)}</Note> : <p>Loading…</p>;
  if (!v) return <div class="stack"><h1>Turn order</h1><div class="panel stack tight"><h2>Nothing is open right now</h2><p>When the DM opens a map or starts a fight, it appears here by itself.{me.role === 'dm' && ' You do both on the DM screen.'}</p></div></div>;
  if (v.exploring) return <div class="stack tablepage"><div class="pagehead" style={{ marginBottom: 0 }}><h1>Exploring</h1>{me.role === 'dm' && <a class="btn" href="#/dm">DM screen</a>}</div><Checks list={v.checks} tell={tell} /><div class="panel stack tight" style={{ justifyItems: 'start' }}><h2>A map is open</h2><p>No fight is on, so there are no turns. Move around together, as far as the DM allows.</p><a class="btn primary" href="#/map"><Icon n="map" />Open the map</a></div>{v.combatants.length > 0 && <section class="stack tight"><h2>In view</h2><Order v={v} plain /></section>}{v.stats && <section class="panel stack tight"><h2>How long everyone took last fight</h2><StatsView s={v.stats} /></section>}</div>;
  const mine = v.combatants.filter((c) => c.mine);
  const turn = v.running && !v.between ? mine.find((c) => c.active) : undefined;
  const targets = v.combatants.filter((c) => on.includes(c.id));
  const suggest = async () => { if (await tell({ do: 'suggest', targets: targets.map((c) => c.id), kind, ...(kind === 'tag' ? { text: cond } : { amount: Number(n) }) })) { say('Sent to the DM.'); setOn([]); setN(''); setCond(''); } };
  return <div class="stack tablepage"><div class="pagehead" style={{ marginBottom: 0 }}><h1>{v.running ? 'The fight' : v.name || 'Table'}</h1><div class="row">{v.map && <a class="btn" href="#/map"><Icon n="map" />Open the map</a>}{me.role === 'dm' && <a class="btn" href="#/dm">DM screen</a>}</div></div>
    <Checks list={v.checks} tell={tell} /><OutNote v={v} />
    {turn && <div class="panel yourturn"><h2>{mine.length > 1 ? `${turn.name}’s turn` : 'It’s your turn'}</h2><TimeLeft v={v} mine /><div class="row"><a class="btn" href={`#/c/${turn.character}/play`}>Open my sheet</a><button class="primary" onClick={() => tell({ do: 'end-turn', id: turn.id })}>End my turn</button></div></div>}
    {mine.filter((c) => c.initiative === null || !v.running).map((c) => <div class="panel row between" key={c.id}><b>{c.name}: {c.initiative === null ? 'no initiative yet' : `initiative ${c.initiative}`}</b><div class="row"><button onClick={() => tell({ do: 'initiative', id: c.id, roll: true })}><Icon n="d20" />Roll it for me</button><button onClick={() => setIni(c)}>Enter my roll</button></div></div>)}
    <Order v={v} picked={on} onPick={v.suggest && !v.out ? (id) => setOn(on.includes(id) ? on.filter((x) => x !== id) : [...on, id]) : undefined} />
    {v.running && mine.some((c) => c.initiative !== null) && <div class="row">{mine.map((c) => <button class="quiet" key={c.id} onClick={() => setIni(c)}>Change {c.name}’s initiative</button>)}</div>}
    {v.suggest && !v.out && <section class="panel stack tight"><h2>Suggest to the DM</h2>{targets.length ? <><p>For <b>{targets.map((c) => c.name).join(', ')}</b></p><Segmented label="Kind" value={kind} onSet={setKind} options={[{ id: 'damage', name: 'Damage' }, { id: 'heal', name: 'Healing' }, { id: 'tag', name: 'Condition' }]} />
      <form class="row" onSubmit={(e) => { e.preventDefault(); void suggest(); }}>{kind === 'tag' ? <><input class="grow" style={{ width: 'auto' }} list="conds" aria-label="Condition" placeholder="Prone, on fire…" maxLength={120} value={cond} onInput={(e) => setCond(e.currentTarget.value)} /><datalist id="conds">{CONDITIONS.map((x) => <option key={x} value={x} />)}</datalist></> : <input class="num" inputMode="numeric" aria-label="Amount" placeholder="0" value={n} onInput={(e) => setN(e.currentTarget.value.replace(/\D/g, '').slice(0, 4))} />}<button class="primary" disabled={kind === 'tag' ? !cond.trim() : !Number(n)}>Send</button></form></> : <p class="soft">Tap someone in the list first.</p>}{v.waiting > 0 && <p class="soft">{v.waiting} waiting for the DM.</p>}</section>}
    {v.stats && !v.running && <section class="panel stack tight"><h2>How long everyone took</h2><StatsView s={v.stats} /></section>}
    {ini && <Initiative c={ini} onClose={() => setIni(null)} send={(value) => tell({ do: 'initiative', id: ini.id, value })} />}
  </div>;
}
function Initiative({ c, onClose, send }: { c: Seen; onClose: () => void; send: (n: number) => Promise<boolean> }) {
  const [t, setT] = useState(c.initiative === null ? '' : String(c.initiative));
  return <Dialog title={`${c.name}’s initiative`} onClose={onClose}><form class="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await send(Number(t))) onClose(); }}><Field label="Total" hint="What you rolled, with your bonus added."><input autoFocus inputMode="text" value={t} onInput={(e) => setT(e.currentTarget.value.replace(/[^\d-]/g, '').slice(0, 3))} /></Field><div class="row end"><button class="primary" disabled={!/^-?\d+$/.test(t)}>Save</button></div></form></Dialog>;
}

/** On the character's own sheet: what the fight wants from them. */
export function AtTable({ id }: { id: string }) {
  const t = useTable();
  const tell = useTell(t.again);
  const v = t.v;
  const me = v?.combatants.find((c) => c.character === id);
  if (v?.out && !me) return <OutNote v={v} />;
  if (!v || !me?.mine) return null;
  const checks = v.checks.filter((k) => k.who === me.id);
  if (v.exploring) return <><Checks list={checks} tell={tell} /><div class="panel row between attable"><b>The DM opened a map to explore</b><a class="btn primary" href="#/map"><Icon n="map" />Open the map</a></div></>;
  if (!v.running) return me.initiative === null ? <div class="panel row between attable"><b>The DM is setting up a fight</b><div class="row"><button class="primary" onClick={() => tell({ do: 'initiative', id: me.id, roll: true })}><Icon n="d20" />Roll initiative</button><a class="btn" href="#/table/order">Enter my roll</a></div></div> : null;
  const now = v.combatants.find((c) => c.active);
  const next = !me.active && v.next;
  const turn = me.active && !v.between;
  return <><Checks list={checks} tell={tell} /><div class={`panel row between attable${turn ? ' yourturn' : ''}`} role="status"><b>{v.round !== undefined && `Round ${v.round}: `}{turn ? 'it’s your turn' : v.between || !now ? 'someone you can’t see is acting' : `${now.name} is acting${next ? ', and you’re next' : ''}`}</b><div class="row">{turn && <TimeLeft v={v} mine />}{v.map ? <a class="btn" href="#/map"><Icon n="map" />Map</a> : <a class="btn" href="#/table/order">Turn order</a>}{turn && <button class="primary" onClick={() => tell({ do: 'end-turn', id: me.id })}>End my turn</button>}</div></div></>;
}
/** Whether the DM is running turns for this character, so the sheet doesn't offer its own. */
export function useFightFor(id: string) { const t = useTable(); const here = !!t.v?.combatants.some((c) => c.character === id); const out = !!t.v?.out; return { led: !!t.v?.running && (here || out), /** a fight is on, without this character */ other: !!t.v?.running && !here && !out }; }

/** The table filling a whole screen: on a TV by its link, or in the DM's preview. */
export function ScreenPage({ token }: { token?: string }) {
  useEffect(() => connect(token ? `/api/screen/${token}/live` : '/api/live', true), [token]);
  return <Shown big from={token ? `screen/${token}` : 'shown'} />;
}
/** What the DM has put on the table. One and the same everywhere; only the layout differs between a big screen and a page of the app. */
function Shown({ from, big }: { from: string; big?: boolean }) {
  const t = useFresh<SeenTable>(() => api('GET', from), (w) => w === 'table', from);
  const m = useMap(from);
  const st = useStage(`${from}/stage`);
  if (big) document.title = 'Table';
  const pic = (id: string) => asThem(`/api/${from}/scene/${id}`);
  if (t.error instanceof ApiError && t.error.status === 404) return <main class="gate"><Note bad>{t.error.message}</Note></main>;
  const g = st.v;
  const v = t.v;
  const map = v?.map && m.v?.map ? m.v : undefined;
  const mode = g?.mode ?? 'auto';
  // the map alone when that was asked for, and while exploring, when there is no turn order
  const on = !g || v === undefined && mode !== 'scene' && mode !== 'party' && mode !== 'tourney' && mode !== 'blank' ? 'loading' : mode === 'blank' ? 'blank' : g.scene ? 'scene' : mode === 'party' ? 'party' : mode === 'tourney' ? 'tourney' : !v ? 'nothing' : mode === 'map' ? (map ? 'map' : 'nomap') : map && mode !== 'order' ? (v.exploring ? 'map' : 'both') : 'order';
  const words = { loading: t.error ? errorText(t.error) : 'Loading…', nothing: 'Nothing is on the table right now.', nomap: 'The map appears here when the DM opens one.' } as Record<string, string>;
  const extra = <><ScreenPosts from={from} app={!big} />{g && <Weather mood={g.mood} />}<Effects /></>;
  const stats = v?.stats && !v.running && <section class="panel stack tight"><StatsView s={v.stats} /></section>;
  if (!big) return <div class="stack intable">{extra}{words[on] ? <div class="panel"><p>{words[on]}</p></div> : on === 'blank' ? <div class="panel dark_"><p>The table is dark right now.</p></div> : on === 'scene' ? <div class="panel"><SceneView s={g!.scene!} pic={pic} /></div> : on === 'tourney' ? <div class="panel"><TourneyBoard from={from} /></div> : on === 'party' ? <><h2>The party</h2><PartyBoard list={g!.party ?? []} /></> : <>{on !== 'order' && <div class="tablemap"><ScreenMap r={map!} from={from} /></div>}{on !== 'map' && <><Order v={v!} plain={v!.exploring} />{stats}</>}</>}</div>;
  if (words[on]) return <main class="gate">{extra}<h1>Loreforge</h1><p>{on === 'nothing' ? 'Waiting for the DM.' : words[on]}</p></main>;
  if (on === 'blank') return <main class="blankscreen" aria-label="Nothing on the screen">{extra}</main>;
  if (on === 'scene') return <main class="stagescreen">{extra}<SceneView big s={g!.scene!} pic={pic} /></main>;
  if (on === 'tourney') return <main class="screen">{extra}<div><TourneyBoard big from={from} /></div></main>;
  if (on === 'party') return <main class="screen">{extra}<div><h1>The party</h1><PartyBoard big list={g!.party ?? []} /></div></main>;
  if (on === 'map') return <main class="screen maponly">{extra}<ScreenMap r={map!} from={from} /></main>;
  if (on === 'both') return <main class="screen withmap">{extra}<ScreenMap r={map!} from={from} /><div><Order v={v!} /></div></main>;
  const now = v!.running && !v!.between ? v!.combatants.find((c) => c.active) : undefined;
  return <main class="screen">{extra}{now?.image && <div class="portrait" key={now.id}><img src={now.image} alt="" /></div>}<div>{!v!.running && <h1>{v!.name}</h1>}<Order v={v!} big plain={v!.exploring} />{stats}</div></main>;
}
function ScreenMap({ r, from }: { r: MapAnswer; from: string }) {
  const v = r.map!;
  const board = useRef<BoardApi>(null);
  const { tiles, tick } = useTiles(v, from);
  const scene = useMemo(() => sceneOf(v), [v]);
  const pings = usePings();
  useEffect(() => { board.current?.fit(); }, [v.cols, v.rows]);
  return <Board ref={board} scene={scene} marks={{ pings }} tiles={tiles} tick={tick} faces={`${from}/pic`} label={`Battle map. In view: ${v.tokens.map((k) => k.name).join(', ') || 'nobody'}.`}><MapButtons board={board} /></Board>;
}
