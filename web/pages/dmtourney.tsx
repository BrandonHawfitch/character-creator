/** The DM's side of a tournament: the program, one trial at a time from the vote to the result, and everyone's points and Chips. */
import { useEffect, useState } from 'preact/hooks';
import { nameOf, type Encounter, type Person } from '../../shared/encounter.ts';
import { byTeams, gameOf, isOpen, ledger, NEW, ordinal, placeOf, pointsFor, pool, RULES, standings, type Game, type Rules, type Side, type Tourney, type Trial } from '../../shared/tourney.ts';
import { api } from '../api.ts';
import { Left } from '../posts.tsx';
import { useStage } from '../stage.tsx';
import { Confirm, Dialog, errorText, Field, Icon, Note, NumberInput, useApp, useTitle } from '../ui.tsx';
import { newId } from './areas.tsx';
import { More } from './fight.tsx';
import { chips, History, plus, Pool, pts, useTourney, type Send, type TourneyAnswer } from './tourney.tsx';

type Ask = 'folk' | 'rules' | 'give' | 'paste' | 'over' | { edit: Trial } | { gone: Trial } | { fresh: Trial } | { who: string } | null;
const blank = (): Trial => ({ id: newId(), name: '', games: [] });
/** What to do next with a trial, in a word. */
const stateOf = (t: Trial) => (t.result ? 'Finished' : t.bets?.open ? 'Bets open' : t.chosen ? `Next: ${gameOf(t)?.name}` : t.vote?.open ? 'Voting' : t.vote ? 'Vote closed' : '');

export function DmTourney() {
  const { say } = useApp();
  const f = useTourney();
  const stage = useStage();
  const [ask, setAsk] = useState<Ask>(null);
  const [sel, setSel] = useState('');
  const [aces, setAces] = useState(false);
  useTitle('Tournament');
  const s = f.v?.all;
  const act: Send = async (b) => { try { f.set(await api<TourneyAnswer>('POST', 'tourney', b)); return true; } catch (e) { say(errorText(e), true); f.again(); return false; } };
  if (!s) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  const people = f.v!.people ?? [];
  const onTable = stage.v?.mode === 'tourney';
  const show = async () => { try { stage.set(await api('POST', 'stage', { do: 'show', mode: onTable ? 'auto' : 'tourney' })); say(onTable ? 'The table follows the game again.' : 'The tournament is on the table.'); } catch (e) { say(errorText(e), true); } };
  const t = s.trials.find((x) => x.id === (sel || s.now)) ?? s.trials.find((x) => !x.result) ?? s.trials.at(-1);
  const l = ledger(s); const rank = standings(s, l);
  if (!s.folk.length && !s.trials.length) return <section class="panel stack tight"><h2>Run a tournament</h2><p>Players vote on the next game, bet Chips on who wins, and earn points by place. The app keeps the count, and everyone sees their own points and Chips on their phone.</p><p>First choose who takes part. Characters have to be finished to be listed.</p><div class="row"><button class="primary" onClick={() => setAsk('folk')}>Choose who takes part</button></div>{ask === 'folk' && <Who s={s} people={people} act={act} onClose={() => setAsk(null)} />}</section>;
  return <><section class="panel stack tight"><div class="row between"><h2>{s.name}</h2><div class="row"><button aria-pressed={onTable} data-tip="The vote, the draw and the standings, on the big screen and every player’s Table page" onClick={() => void show()}><Icon n="eye" />{onTable ? 'On the table' : 'Show on the table'}</button><More label="More" items={[['Who takes part…', () => setAsk('folk')], ['Rules and payouts…', () => setAsk('rules')], [s.finished ? 'Go on with the tournament' : 'Finish: turn Chips into points', () => void act({ do: 'set', finished: !s.finished })], ['Start over…', () => setAsk('over')]]} /></div></div>
    <div class="toggles"><label class="check set_"><input type="checkbox" checked={s.on} onChange={() => void act({ do: 'set', on: !s.on })} /><span><b>Open for players</b><small class="block">{s.on ? 'It’s on their Table page, under Tournament.' : 'Players see nothing of it yet. Prepare it in peace.'}</small></span></label>
    {s.folk.length > 0 && <label class="check set_"><input type="checkbox" checked={s.aceOpen} onChange={() => void act({ do: 'set', aceOpen: !s.aceOpen })} /><span><b>Players can choose their Ace</b><small class="block">{Object.keys(s.aces).length} of {s.folk.length} have. It locks by itself when a vote opens.</small></span></label>}</div></section>
    <div class={`tdesk${t ? '' : ' one'}`}>{t && <TrialDesk key={t.id} {...{ s, t, act, setAsk }} ago={f.ago} />}
      <div class="stack"><section class="panel stack tight"><div class="row between"><h2>Program</h2><div class="row"><button onClick={() => setAsk('paste')}>Paste</button><button class={s.trials.length ? '' : 'primary'} onClick={() => setAsk({ edit: blank() })}><Icon n="plus" />Add a trial</button></div></div>
        {!s.trials.length && <p>A trial is one round of the evening: a few games to vote on, or a single one.</p>}
        <ul class="painted">{s.trials.map((x) => <li key={x.id}><button class={x === t ? 'on' : ''} aria-pressed={x === t} onClick={() => setSel(x.id)}><b>{x.name}</b>{x.secret && !x.shown && ' '}{x.secret && !x.shown && <span class="flag_"><Icon n="hide" />Secret</span>}<small class="block">{[x.id === s.now && 'on now', stateOf(x) || `${x.games.length} game${x.games.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</small></button></li>)}</ul></section>
      <section class="panel stack tight"><div class="row between"><h2>{s.finished ? 'Final standings' : 'Standings'}</h2><button disabled={!s.folk.length} onClick={() => setAsk('give')}><Icon n="plus" />Give or take</button></div>
        {!s.folk.length && <p>Nobody takes part yet. <button class="quiet" onClick={() => setAsk('folk')}>Choose who does</button></p>}
        <ol class="ranks" aria-label="Standings">{rank.map((r) => <li key={r.id}><button onClick={() => setAsk({ who: r.id })}><b class="rank_">{r.rank}</b><span class="grow">{r.name}{aces && <small class="block">Ace: {s.trials.find((x) => x.id === s.aces[r.id])?.name ?? 'none yet'}</small>}</span><small>{chips(r.chips)}</small><b>{r.points}</b></button></li>)}</ol>
        {rank.length > 0 && <label class="check"><input type="checkbox" checked={aces} onChange={() => setAces(!aces)} />Show Aces to me</label>}</section></div></div>
    {ask === 'folk' && <Who s={s} people={people} act={act} onClose={() => setAsk(null)} />}
    {ask === 'rules' && <RulesForm s={s} act={act} onClose={() => setAsk(null)} />}
    {ask === 'give' && <Give s={s} act={act} onClose={() => setAsk(null)} />}
    {ask === 'paste' && <Paste act={act} onClose={() => setAsk(null)} />}
    {ask === 'over' && <Confirm title="Start the tournament over?" yes="Start over" onClose={() => setAsk(null)} onYes={() => void act({ do: 'over' })}><p>All votes, bets, results, points, Chips and Aces are deleted. The program, the people and the rules stay. This can’t be undone.</p></Confirm>}
    {ask && typeof ask === 'object' && 'edit' in ask && <EditTrial t={ask.edit} act={act} onClose={() => setAsk(null)} />}
    {ask && typeof ask === 'object' && 'gone' in ask && <Confirm title={`Delete ${ask.gone.name}?`} yes="Delete" onClose={() => setAsk(null)} onYes={() => { setSel(''); void act({ do: 'trial-off', trial: ask.gone.id }); }}><p>Its votes, bets and points go with it. This can’t be undone.</p></Confirm>}
    {ask && typeof ask === 'object' && 'fresh' in ask && <Confirm title={`Clear ${ask.fresh.name}?`} yes="Clear it" onClose={() => setAsk(null)} onYes={() => void act({ do: 'fresh', trial: ask.fresh.id })}><p>Its votes, bets, result and points are deleted, as if it was never played. This can’t be undone.</p></Confirm>}
    {ask && typeof ask === 'object' && 'who' in ask && <Dialog title={s.folk.find((x) => x.id === ask.who)?.name ?? ''} onClose={() => setAsk(null)}><div class="stack tight"><p><b>{pts(rank.find((r) => r.id === ask.who)?.points ?? 0)}</b>, <b>{chips(rank.find((r) => r.id === ask.who)?.chips ?? 0)}</b></p><History list={l.filter((e) => e.who === ask.who)} />{l.some((e) => e.who === ask.who && e.extra) && <><h3>Given by hand</h3>{l.filter((e) => e.who === ask.who && e.extra).map((e) => <div class="line" key={e.extra}><span class="grow">{e.why}</span><button onClick={() => void act({ do: 'give-off', id: e.extra })}>Take back</button></div>)}</>}</div></Dialog>}</>;
}

const TIMES: [string, string][] = [['0', 'No time limit'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes'], ['300', '5 minutes']];
const Time = ({ v, set }: { v: string; set: (x: string) => void }) => <select style={{ width: 'auto' }} aria-label="Time limit" value={v} onChange={(e) => set(e.currentTarget.value)}>{TIMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>;

/** One trial, top to bottom in the order it is played. */
function TrialDesk({ s, t, act, setAsk, ago }: { s: Tourney; t: Trial; act: Send; setAsk: (a: Ask) => void; ago: () => number }) {
  const [vt, setVt] = useState('0'); const [bt, setBt] = useState('120');
  const nm = (id: string) => s.folk.find((x) => x.id === id)?.name ?? t.sides?.find((x) => x.id === id)?.name ?? 'someone';
  const voting = isOpen(t.vote, ago()); const betting = isOpen(t.bets, ago());
  const votes = t.vote?.for ?? {}; const p = pool(t); const game = gameOf(t); const teams = byTeams(t);
  const missing = s.folk.filter((x) => !votes[x.id]);
  const bets = Object.entries(t.bets?.list ?? {});
  const go = (b: object) => void act({ trial: t.id, ...b });
  return <section class="panel stack tight" aria-label={t.name}><div class="row between"><h2>{t.name}</h2><More label="More" items={[['Edit name and games…', () => setAsk({ edit: t })], ['Move up', () => go({ do: 'move', by: -1 })], ['Move down', () => go({ do: 'move', by: 1 })], ['Clear it, to play again…', () => setAsk({ fresh: t })], ['Delete…', () => setAsk({ gone: t })]]} /></div>
    {t.secret && !t.shown && <Note>Players don’t know this trial exists. <button onClick={() => go({ do: 'go' })}>Reveal it</button></Note>}
    {!t.secret && !t.shown && <p class="soft">Players see its name but not its games until the vote opens.</p>}
    <h3>1. The game</h3>
    {t.vote && !t.chosen ? <>
      <p class="row between"><b>{Object.keys(votes).length} of {s.folk.length} voted{voting ? '' : ', closed'}</b>{voting && t.vote.ends && <Left p={t.vote} now={ago} />}</p>
      <Pool games={t.games} pool={p.list} now={ago} />{p.sure && p.of > 1 && <p>Everyone agrees so far, so this one is certain.</p>}
      {voting && missing.length > 0 && <p class="soft">Waiting for {missing.map((x) => x.name).join(', ')}</p>}
      <div class="row"><button class="primary" disabled={!p.of} data-tip="Closes the vote and draws one ticket. Everyone watching the table sees it run." onClick={() => go({ do: 'draw' })}><Icon n="d20" />Draw{p.of > 0 && ` 1 of ${p.of}`}</button>{voting ? <button onClick={() => go({ do: 'vote-close' })}>Close the vote</button> : <button onClick={() => go({ do: 'vote-open' })}>Open it again</button>}</div>
      <details class="fold"><summary>Who voted for what, and voting for someone</summary><div class="stack tight">{s.folk.map((x) => <label class="row between nowrap" key={x.id}><span>{x.name}{(t.vote!.more[x.id]?.length ?? 0) > 0 && <small> +{t.vote!.more[x.id].length} ticket</small>}</span><select style={{ width: '60%' }} disabled={!voting} value={votes[x.id] ?? ''} onChange={(e) => e.currentTarget.value && go({ do: 'vote', who: x.id, game: e.currentTarget.value })}><option value="">Not yet</option>{t.games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>)}</div></details></>
      : t.chosen ? <>{t.drawn ? <Pool games={t.games} pool={t.drawn.list} chosen={t.chosen} drawn={t.drawn} now={ago} /> : <p class="drawn"><b>{game?.name}</b></p>}{!t.result && t.games.length > 1 && <div><button class="quiet" onClick={() => go({ do: 'choose', game: null })}>Choose again</button></div>}</>
        : <><div class="row">{t.games.length > 1 && <><button class="primary" onClick={() => go({ do: 'vote-open', seconds: Number(vt) })}>Open the vote</button><Time v={vt} set={setVt} /></>}</div>
          {t.games.length > 0 ? <div class="row"><span>{t.games.length > 1 ? 'Or without a vote:' : ''}</span>{t.games.map((g) => <button key={g.id} onClick={() => { void act({ do: 'choose', trial: t.id, game: g.id }).then((ok) => { if (ok && !t.secret) go({ do: 'go' }); }); }}>{t.games.length > 1 ? g.name : `Play ${g.name}`}</button>)}</div> : <p>No games yet. <button onClick={() => setAsk({ edit: t })}>Add games</button></p>}</>}
    {t.chosen && teams && <Teams {...{ s, t, act }} />}
    {t.chosen && <><h3>{teams ? 3 : 2}. Bets</h3>
      {t.result ? null : betting ? <><p class="row between"><b>{bets.length} of {s.folk.length} have bet</b>{t.bets!.ends && <Left p={t.bets!} now={ago} />}</p><div class="row"><button class="primary" onClick={() => go({ do: 'bets-close' })}>Close the bets</button></div></>
        : t.secret && !t.shown ? <p class="soft">Reveal the trial first. Opening bets would give it away.</p>
          : <div class="row"><button class={t.bets ? '' : 'primary'} disabled={teams && (t.sides?.length ?? 0) < 2} onClick={() => go({ do: 'bets-open', seconds: Number(bt) })}>{t.bets ? 'Open bets again' : 'Open the bets'}</button><Time v={bt} set={setBt} />{t.bets && <button data-tip="For latecomers and those already out: a win pays half the profit, and bets already in can’t be changed" onClick={() => go({ do: 'bets-open', seconds: Number(bt), half: true })}>Late bets at half</button>}</div>}
      {(bets.length > 0 || !!t.duels?.length) && <details class="fold"><summary>{bets.length} bet{bets.length === 1 ? '' : 's'}{t.duels?.length ? `, ${t.duels.length} wager${t.duels.length === 1 ? '' : 's'}` : ''}. Only you see them.</summary><ul class="history">{bets.map(([w, b]) => <li key={w}><span class="grow"><b>{nm(w)}</b>: {b.on === w ? 'themselves' : nm(b.on)} {b.kind === 'top' ? `in the top ${s.rules.top}` : 'to win'}{b.half && ', late'}</span><b>{b.n}</b></li>)}{t.duels?.map((d) => <li key={d.id}><span class="grow"><b>{nm(d.from)}</b> against <b>{nm(d.to)}</b>{!d.yes && ', not accepted yet'}</span><b>{d.n} each</b></li>)}</ul>{!t.result && <div><button onClick={() => go({ do: 'bets-back' })}>Give all bets back</button></div>}</details>}
      <h3>{teams ? 4 : 3}. The result</h3><ResultForm key={JSON.stringify([t.chosen, t.result, t.sides])} {...{ s, t, act }} /></>}
  </section>;
}

function Teams({ s, t, act }: { s: Tourney; t: Trial; act: Send }) {
  const sides = t.sides ?? [];
  const save = (l: Side[]) => act({ do: 'sides', trial: t.id, sides: l });
  const NAMES = ['Red', 'Blue', 'Green', 'Gold', 'Violet', 'Silver'];
  const deal = (n: number) => { const l = [...s.folk]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } void save(Array.from({ length: n }, (_, i) => ({ id: sides[i]?.id ?? newId(), name: sides[i]?.name ?? `${NAMES[i] ?? i + 1} team`, who: l.filter((_, k) => k % n === i).map((x) => x.id) }))); };
  const most = Math.max(2, Math.min(6, Math.floor(s.folk.length / 2)));
  return <><h3>2. Teams</h3><div class="row"><span>Deal at random into</span>{Array.from({ length: most - 1 }, (_, i) => i + 2).map((n) => <button key={n} disabled={!!t.result} onClick={() => deal(n)}>{n} teams</button>)}</div>
    {sides.length > 0 && <details class="fold"><summary>{sides.map((x) => `${x.name} (${x.who.length})`).join(', ')}</summary><div class="stack tight">{sides.map((x) => <Field key={x.id} label="Team name"><input defaultValue={x.name} maxLength={200} onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== x.name) void save(sides.map((y) => (y.id === x.id ? { ...y, name: v } : y))); }} /></Field>)}
      {s.folk.map((f) => <label class="row between nowrap" key={f.id}><span>{f.name}</span><select style={{ width: '60%' }} disabled={!!t.result} value={sides.find((x) => x.who.includes(f.id))?.id ?? ''} onChange={(e) => { const to = e.currentTarget.value; void save(sides.map((y) => ({ ...y, who: [...y.who.filter((w) => w !== f.id), ...(y.id === to ? [f.id] : [])] }))); }}><option value="">No team</option>{sides.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>)}</div></details>}</>;
}

interface FightRow { id: string; name: string }
function ResultForm({ s, t, act }: { s: Tourney; t: Trial; act: Send }) {
  const { say } = useApp();
  const teams = byTeams(t);
  const list: { id: string; name: string }[] = teams ? t.sides ?? [] : s.folk;
  const [at, setAt] = useState<Record<string, number>>(() => Object.fromEntries(list.flatMap((x) => { const p = placeOf(t, x.id); return Number.isFinite(p) ? [[x.id, p]] : []; })));
  const [mvp, setMvp] = useState<string[]>(t.result?.mvp ?? []); const [crowd, setCrowd] = useState<string[]>(t.result?.crowd ?? []);
  const usual = (teams ? [s.rules.team] : s.rules.places).join(', ');
  const [points, setPoints] = useState(t.result?.points?.join(', ') ?? '');
  const [fights, setFights] = useState<FightRow[]>([]);
  const [open, setOpen] = useState(!t.result);
  const [full, setFull] = useState<{ e: Encounter; people: Record<string, Person> } | null>(null);
  useEffect(() => { if (open && !teams) api<FightRow[]>('GET', 'fights').then((l) => setFights(l), () => undefined); }, [open]);
  const places = [...new Set(Object.values(at))].sort((a, b) => a - b).map((p) => list.filter((x) => at[x.id] === p).map((x) => x.id));
  /** Highest first; equal numbers share a place. */
  const rank = (l: { id: string; n: number }[]) => setAt(Object.fromEntries(l.map((x) => [x.id, 1 + l.filter((y) => y.n > x.n).length])));
  const pick = async (id: string) => { setFull(null); if (!id) return; try { setFull(await api('GET', `fights/${id}`)); } catch (e) { say(errorText(e), true); } };
  const from = (by: string) => {
    const c = full!.e.combatants.filter((x) => x.character && s.folk.some((y) => y.id === x.character));
    if (!c.length) { say('Nobody from the tournament is in that fight.', true); return; }
    // still standing comes first, then whoever fell last
    rank(c.map((x) => ({ id: x.character!, n: by === 'out' ? (x.ko ? -x.ko : 0) : x.counts?.[by] ?? full!.e.tallies?.find((y) => y.id === by)?.from ?? 0 })));
  };
  if (!open && t.result) return <><ol class="places">{t.result.places.map((g, i) => <li key={i}><b>{ordinal(placeOf(t, g[0]))}</b><span class="grow">{g.map((x) => list.find((y) => y.id === x)?.name ?? 'someone').join(', ')}</span><span>{plus(pointsFor(t, s.rules)[placeOf(t, g[0]) - 1] ?? 0)}</span></li>)}</ol><div class="row"><button onClick={() => setOpen(true)}>Correct it</button><button data-tip="Bets are open to change again, and the points are taken back" onClick={() => void act({ do: 'result-off', trial: t.id })}>Take it back</button></div></>;
  const toggle = (l: string[], set: (x: string[]) => void, id: string) => set(l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  const custom = points.trim() ? points.split(/[\s,/]+/).filter(Boolean).map(Number) : undefined;
  const bad = !!custom?.some((x) => !Number.isInteger(x) || x < 0 || x > 1000);
  return <div class="stack tight">
    {!teams && fights.length > 0 && <div class="row"><select class="grow" style={{ width: 'auto' }} aria-label="Fill in from a fight" onChange={(e) => void pick(e.currentTarget.value)}><option value="">Fill in from a fight…</option>{fights.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{full && <><button onClick={() => from('out')}>Last one standing</button>{full.e.tallies?.filter((x) => x.each).map((x) => <button key={x.id} onClick={() => from(x.id)}>Most {x.name}</button>)}{full.e.map?.things?.some((x) => x.by && x.worth) && <button onClick={() => rank(full.e.combatants.filter((c) => c.character && s.folk.some((y) => y.id === c.character)).map((c) => ({ id: c.character!, n: full.e.map!.things!.reduce((n, x) => n + (x.by === c.id ? x.worth ?? 0 : 0), 0) })))}>Most carried</button>}</>}</div>}
    {[...list].sort((a, b) => (at[a.id] ?? 99) - (at[b.id] ?? 99) || a.name.localeCompare(b.name)).map((x) => <div class="row between nowrap" key={x.id}><span>{x.name}</span><select style={{ width: 'auto' }} aria-label={`Place of ${x.name}`} value={at[x.id] ?? ''} onChange={(e) => { const v = Number(e.currentTarget.value); setAt((was) => { const { [x.id]: _, ...rest } = was; return v ? { ...rest, [x.id]: v } : rest; }); }}><option value="">No place</option>{list.map((_, i) => <option key={i} value={i + 1}>{ordinal(i + 1)}</option>)}</select></div>)}
    <small>Give two the same place for a tie. {teams ? '' : 'Wagers between two players need both of their places.'}</small>
    <Field label="Points by place" hint={bad ? 'Whole numbers, such as 5, 3, 1' : `Leave empty for the usual ${usual}${teams ? ' for each member of the winning team' : ''}`}><input value={points} placeholder={usual} onInput={(e) => setPoints(e.currentTarget.value)} /></Field>
    <details class="fold"><summary>MVP and crowd favorite{mvp.length + crowd.length > 0 && ` (${mvp.length + crowd.length})`}</summary>{([['Most valuable player', s.rules.mvp, mvp, setMvp], ['Crowd favorite', s.rules.crowd, crowd, setCrowd]] as const).map(([n, p, l, set]) => <div key={n} class="stack tight"><b>{n}: {plus(p)}</b><div class="row">{s.folk.map((x) => <button key={x.id} aria-pressed={l.includes(x.id)} onClick={() => toggle(l, set, x.id)}>{x.name}</button>)}</div></div>)}</details>
    <div class="row"><button class="primary" disabled={!places.length || bad} onClick={() => void act({ do: 'result', trial: t.id, result: { places, mvp, crowd, ...(custom ? { points: custom } : {}) } }).then((ok) => { if (ok) say('Points are given, and all bets are settled.'); })}>{t.result ? 'Save the correction' : 'Save, and settle all bets'}</button>{t.result && <button onClick={() => setOpen(false)}>Cancel</button>}</div></div>;
}

function Who({ s, people, act, onClose }: { s: Tourney; people: NonNullable<TourneyAnswer['people']>; act: Send; onClose: () => void }) {
  const all = [...people, ...s.folk.filter((x) => !people.some((p) => p.id === x.id)).map((x) => ({ ...x, player: 'not at the table' }))];
  const [on, setOn] = useState<string[]>(s.folk.length ? s.folk.map((x) => x.id) : people.filter((p) => p.player).map((p) => p.id));
  return <Dialog title="Who takes part" onClose={onClose}><div class="stack tight">{!all.length && <p>No finished characters yet. They appear here once a player has completed one.</p>}
    {all.map((p) => <label class="check" key={p.id}><input type="checkbox" checked={on.includes(p.id)} onChange={() => setOn(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])} /><span><b>{p.name}</b>{p.player && <small class="block">{p.player}</small>}</span></label>)}
    <div class="row end"><button onClick={onClose}>Cancel</button><button class="primary" onClick={() => void act({ do: 'folk', ids: on }).then((ok) => ok && onClose())}>Save ({on.length})</button></div></div></Dialog>;
}

function EditTrial({ t, act, onClose }: { t: Trial; act: Send; onClose: () => void }) {
  const [name, setName] = useState(t.name); const [text, setText] = useState(t.text ?? ''); const [secret, setSecret] = useState(!!t.secret);
  const [games, setGames] = useState<Game[]>(t.games.length ? t.games : [{ id: newId(), name: '' }]);
  const put = (id: string, p: Partial<Game>) => setGames(games.map((g) => (g.id === id ? { ...g, ...p } : g)));
  const save = async () => { const ok = await act({ do: 'trial', trial: { id: t.id, name: name.trim(), ...(text.trim() ? { text: text.trim() } : {}), ...(secret ? { secret: true } : {}), games: games.filter((g) => g.name.trim()).map((g) => ({ id: g.id, name: g.name.trim(), ...(g.text?.trim() ? { text: g.text.trim() } : {}), ...(g.team ? { team: true } : {}) })) } }); if (ok) onClose(); };
  return <Dialog wide title={t.name ? `Edit ${t.name}` : 'New trial'} onClose={onClose}><div class="stack tight">
    <Field label="Name" hint="Players see it from the start, unless the trial is a secret."><input autoFocus maxLength={200} value={name} placeholder="Trial 1: Arena" onInput={(e) => setName(e.currentTarget.value)} /></Field>
    <Field label="A line about it (optional)" hint="Helps players choose their Ace."><input maxLength={2000} value={text} onInput={(e) => setText(e.currentTarget.value)} /></Field>
    <label class="check set_"><input type="checkbox" checked={secret} onChange={() => setSecret(!secret)} /><span><b>Secret</b><small class="block">Players aren’t told that it exists until you reveal it, and nobody can make it their Ace.</small></span></label>
    <h3>Games</h3>{games.map((g, i) => <div class="tallyset stack tight" key={g.id}><div class="row nowrap"><input class="grow" aria-label={`Game ${i + 1}`} placeholder={`Game ${i + 1}`} maxLength={200} value={g.name} onInput={(e) => put(g.id, { name: e.currentTarget.value })} /><button class="iconbtn" aria-label={`Remove game ${i + 1}`} onClick={() => setGames(games.filter((x) => x.id !== g.id))}><Icon n="close" /></button></div><input aria-label={`About game ${i + 1}`} placeholder="What players read when they vote (optional)" maxLength={2000} value={g.text ?? ''} onInput={(e) => put(g.id, { text: e.currentTarget.value })} /><label class="check"><input type="checkbox" checked={!!g.team} onChange={() => put(g.id, { team: !g.team })} />Played in teams</label></div>)}
    <div><button disabled={games.length >= 12} onClick={() => setGames([...games, { id: newId(), name: '' }])}><Icon n="plus" />Add a game</button></div>
    <div class="row end"><button onClick={onClose}>Cancel</button><button class="primary" disabled={!name.trim()} onClick={() => void save()}>Save</button></div></div></Dialog>;
}

/** A whole program from plain text: "# Trial", then "- Game: what it is". */
export function readProgram(text: string): Trial[] {
  const out: Trial[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); let m;
    const mark = (s: string, w: string) => { const r = new RegExp(`\\s*\\(${w}\\)\\s*`, 'i'); return r.test(s) ? { on: true, s: s.replace(r, ' ').trim() } : { on: false, s }; };
    if ((m = /^#+\s*(.+)$/.exec(line))) { const x = mark(m[1], 'secret'); out.push({ id: newId(), name: x.s.slice(0, 200), games: [], ...(x.on ? { secret: true } : {}) }); } else if (!line || !out.length) continue;
    else if ((m = /^[-*•]\s*(.+)$/.exec(line))) { const x = mark(m[1], 'teams?'); const i = x.s.indexOf(': '); const t = out.at(-1)!; if (t.games.length < 12) t.games.push({ id: newId(), name: (i > 0 ? x.s.slice(0, i) : x.s).slice(0, 200), ...(i > 0 ? { text: x.s.slice(i + 2).trim().slice(0, 2000) } : {}), ...(x.on ? { team: true } : {}) }); } else { const t = out.at(-1)!; t.text = `${t.text ? `${t.text} ` : ''}${line}`.slice(0, 2000); }
  }
  return out;
}
function Paste({ act, onClose }: { act: Send; onClose: () => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const l = readProgram(text);
  const add = async () => { setBusy(true); for (const t of l) if (!await act({ do: 'trial', trial: t })) { setBusy(false); return; } onClose(); };
  return <Dialog wide title="Paste a program" onClose={onClose}><div class="stack tight"><p>One line for each trial, starting with <b>#</b>. Under it, one line for each game, starting with <b>-</b>. Add <b>(secret)</b> or <b>(teams)</b> where it applies.</p>
    <textarea rows={12} class="mono" aria-label="Program" placeholder={'# Trial 1: Arena\nFight each other\n- The Pit: no magic\n- King of the Hill: hold the moving hill\n# Trial 2: Teams\n- Capture the Flag (teams)\n# The finale (secret)\n- One last game'} value={text} onInput={(e) => setText(e.currentTarget.value)} />
    {l.length > 0 && <p>{l.map((t) => `${t.name}${t.secret ? ' (secret)' : ''}: ${t.games.length} game${t.games.length === 1 ? '' : 's'}`).join('. ')}.</p>}<div class="row end"><button onClick={onClose}>Cancel</button><button class="primary" disabled={!l.length || busy} onClick={() => void add()}>Add {l.length || ''} trial{l.length === 1 ? '' : 's'}</button></div></div></Dialog>;
}

function Give({ s, act, onClose }: { s: Tourney; act: Send; onClose: () => void }) {
  const { say } = useApp();
  const [on, setOn] = useState<string[]>([]); const [p, setP] = useState(0); const [c, setC] = useState(0); const [why, setWhy] = useState('');
  return <Dialog title="Give or take" onClose={onClose}><div class="stack tight"><div class="row">{s.folk.map((x) => <button key={x.id} aria-pressed={on.includes(x.id)} onClick={() => setOn(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])}>{x.name}</button>)}</div>
    <div class="row"><Field label="Points" hint="Below 0 to take"><NumberInput value={p} min={-1000} max={1000} onSet={setP} /></Field><Field label="Chips" hint="Below 0 to take"><NumberInput value={c} min={-1000} max={1000} onSet={setC} /></Field></div>
    <Field label="Why" hint="They read it in their history."><input maxLength={300} value={why} onInput={(e) => setWhy(e.currentTarget.value)} /></Field>
    <div class="row end"><button onClick={onClose}>Cancel</button><button class="primary" disabled={!on.length || (!p && !c)} onClick={() => void act({ do: 'give', ids: on, points: p, chips: c, why }).then((ok) => { if (ok) { say('Done.'); onClose(); } })}>Save</button></div></div></Dialog>;
}

function RulesForm({ s, act, onClose }: { s: Tourney; act: Send; onClose: () => void }) {
  const [r, setR] = useState<Rules>(s.rules); const [name, setName] = useState(s.name); const [places, setPlaces] = useState(s.rules.places.join(', '));
  const list = places.split(/[\s,/]+/).filter(Boolean).map(Number); const bad = !list.length || list.some((x) => !Number.isInteger(x) || x < 0);
  const num = (k: Exclude<keyof Rules, 'places'>, label: string, tip?: string, min = 0) => <Field label={label} tip={tip} key={k}><NumberInput value={r[k]} min={min} max={1000} onSet={(v) => setR((x) => ({ ...x, [k]: v }))} /></Field>;
  return <Dialog wide title="Rules and payouts" onClose={onClose}><div class="stack tight"><p>Changes count for trials already played too: every total is worked out again.</p>
    <Field label="Name of the tournament"><input value={name} maxLength={200} onInput={(e) => setName(e.currentTarget.value)} /></Field>
    <h3>Points</h3><div class="rulegrid"><Field label="By place" hint={bad ? 'Whole numbers, such as 5, 3, 1' : undefined}><input value={places} onInput={(e) => setPlaces(e.currentTarget.value)} /></Field>{num('team', 'Winning team', 'For each member')}{num('mvp', 'MVP')}{num('crowd', 'Crowd favorite')}</div>
    <h3>Chips</h3><div class="rulegrid">{num('start', 'To begin with')}{num('maxBet', 'Most in one bet', undefined, 1)}{num('ticket', 'Extra ticket costs')}{num('ticketMax', 'Extra tickets a vote', '0 to sell none')}{num('reroll', 'Reroll costs')}{num('rerollMax', 'Rerolls a trial', '0 to sell none')}</div>
    <h3>Profit for each Chip bet</h3><div class="rulegrid">{num('payRival', 'A rival comes 1st')}{num('paySelf', 'You come 1st yourself')}{num('payTop', `Someone in the top ${r.top}`)}{num('top', 'How many are the top', undefined, 1)}{num('payTeam', 'A team wins')}</div>
    <h3>At the end</h3><div class="rulegrid">{num('swap', 'Chips for 1 point', '0 for no exchange')}{num('swapAbove', 'Counting only Chips above', `Set it to ${r.start} so that only profit counts. Otherwise someone who never bets still earns points for it.`)}{num('swapCap', 'Most points this way')}</div>
    <div class="row end"><button class="quiet" onClick={() => { setR(NEW.rules); setPlaces(RULES.places.join(', ')); }}>Back to the usual</button><button onClick={onClose}>Cancel</button><button class="primary" disabled={bad} onClick={() => void act({ do: 'set', name, rules: { ...r, places: list } }).then((ok) => ok && onClose())}>Save</button></div></div></Dialog>;
}
