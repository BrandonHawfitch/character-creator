/** The table view: your state on top, everything you can do on the left, what you have left to spend on the right. */
import { useState } from 'preact/hooks';
import { playActions, standardActions, TIME_NAMES, type PlayAction, type Standard } from '../../shared/actions.ts';
import { describeEffect } from '../../shared/import/effects.ts';
import * as K from '../../shared/combat.ts';
import { mod, signed } from '../../shared/engine.ts';
import { ABILITY_NAMES, type Ability, type ActionTime, type Attack, type Spell, type Stat } from '../../shared/types.ts';
import { levelName, SpellText } from '../choices.tsx';
import { CONDITION, plainText, Term, Terms } from '../tips.tsx';
import { AtTable, useFightFor } from './table.tsx';
import { Breakdown, Dialog, Field, Icon, Note, Prose, RollRow, Segmented, useApp, useChar } from '../ui.tsx';

const EX14 = ['', 'Disadvantage on ability checks', 'Speed halved', 'Disadvantage on attacks and saves', 'Maximum HP halved', 'Speed 0', 'Death'];

const Pips = ({ max, used, label, onSet }: { max: number; used: number; label: string; onSet: (used: number) => void }) => max > 10
  ? <div class="stepper"><button aria-label={`Use one: ${label}`} disabled={used >= max} onClick={() => onSet(used + 1)}>−</button><b>{max - used}<small> / {max}</small></b><button aria-label={`Regain one: ${label}`} disabled={!used} onClick={() => onSet(used - 1)}>+</button></div>
  : <div class="pips" role="group" aria-label={`${label}: ${max - used} of ${max} left`}>{Array.from({ length: max }, (_, i) => { const left = i < max - used; return <button key={i} class={left ? 'left' : ''} aria-label={left ? `Use one ${label}` : `Regain one ${label}`} onClick={() => onSet(used + (left ? 1 : -1))}><i /></button>; })}</div>;

interface Castable { spell: Spell; ability: Ability; classId?: string; ritualOnly?: boolean; granted?: boolean; note?: string; /** cast from an item or feature: its uses, not a slot */ from?: PlayAction }
function useSpells(): Castable[] {
  const { c, sheet, content } = useChar();
  const rows = new Map<string, Castable>();
  for (const k of sheet.casters) {
    const s = c.spells[k.id] ?? { known: [], prepared: [] };
    for (const id of [...s.known, ...s.prepared]) {
      const sp = content.spells[id];
      if (!sp || rows.get(id)?.ritualOnly === undefined && rows.has(id)) continue;
      const ready = sp.level === 0 || k.mode === 'known' || s.prepared.includes(id);
      if (ready) rows.set(id, { spell: sp, ability: k.ability, classId: k.id });
      else if (sp.ritual && k.mode === 'spellbook') rows.set(id, { spell: sp, ability: k.ability, classId: k.id, ritualOnly: true });
    }
  }
  for (const g of sheet.granted) { const sp = content.spells[g.spell]; if (sp && (!rows.has(g.spell) || rows.get(g.spell)!.ritualOnly)) rows.set(g.spell, { spell: sp, ability: g.ability, granted: true, note: g.note ?? g.source }); }
  return [...rows.values()].sort((a, b) => a.spell.level - b.spell.level || a.spell.name.localeCompare(b.spell.name));
}
const spellTime = (s: Spell): ActionTime => (/bonus/i.test(s.time) ? 'bonus' : /reaction/i.test(s.time) ? 'reaction' : /^(?:1 )?(?:action|magic action)/i.test(s.time) ? 'action' : 'special');
const TIMES: ActionTime[] = ['action', 'bonus', 'reaction', 'free', 'special'];
const HEAD: Record<ActionTime, string> = { action: 'Actions', bonus: 'Bonus actions', reaction: 'Reactions', free: 'No action needed', special: 'Other' };
type Show = 'all' | 'action' | 'bonus' | 'reaction' | 'other';

export function Play() {
  const { c, sheet, content, update } = useChar();
  const { say, roll, mode, setMode, dice } = useApp();
  const [casting, setCasting] = useState<Castable | null>(null);
  const [save, setSave] = useState<number | null>(null);
  const [resting, setResting] = useState(false);
  const [atk, setAtk] = useState<string | null>(null);
  const [info, setInfo] = useState<PlayAction | null>(null);
  const [std, setStd] = useState<Standard | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [ready, setReady] = useState(false);
  const p = c.play;
  const attack = sheet.attacks.find((a) => a.id === atk);
  const acts = playActions(c, sheet);
  const spells = useSpells();
  const basics = standardActions(c.edition, sheet).filter((s) => s.name !== 'Attack');
  const left = (a: PlayAction) => !a.uses || a.uses.max >= 99 || a.uses.left >= a.uses.cost || !!a.on;
  const strike = (a: Attack) => { roll({ ...a.toHit, adv: a.adv, dis: a.dis }, a.name, a.crit); const r = K.attack(c, a); update(() => r.c); if (r.note) say(r.note, /no ammunition/.test(r.note)); };
  const act = (a: PlayAction) => {
    if (a.spell) { const spell = content.spells[a.spell]; if (!spell) { say('That spell isn’t in the library.', true); return; } setCasting({ spell, ability: sheet.casters[0]?.ability ?? 'int', from: a }); return; }
    if (!left(a)) { say(K.doAction(c, sheet, content, a).note ?? '', true); return; }
    const total = a.roll && !a.on ? dice(a.roll, a.name).total : undefined;
    const r = K.doAction(c, sheet, content, a, total);
    if (r.note) { say(r.note, true); return; }
    update(() => r.c);
    if (!a.roll) say(a.on ? `${a.name} ended.` : a.buff ? `${a.name} is on.` : `Used ${a.name}.`);
    setInfo(null);
  };
  const shownTimes = TIMES.filter((t) => show === 'all' || show === t || (show === 'other' && (t === 'free' || t === 'special')));
  const inTime = (t: ActionTime) => ({ acts: acts.filter((a) => a.time === t && (!ready || left(a))), spells: spells.filter((x) => spellTime(x.spell) === t && (!ready || x.spell.level === 0 || x.granted || x.ritualOnly || K.castingOptions(c, sheet, x.spell).some((o) => o.left > 0))), basics: basics.filter((b) => b.time === t) });
  const count = (t: ActionTime[]) => t.reduce((n, x) => { const g = inTime(x); return n + g.acts.length + g.spells.length + (x === 'action' ? sheet.attacks.length : 0); }, 0);
  const tab = (id: Show, name: string, t: ActionTime[]) => ({ id, name: <>{name} <small>{count(t)}</small></> });
  const turnUsed = (t: ActionTime) => !!p.turn && (t === 'action' || t === 'bonus' || t === 'reaction') && p.turn[t];
  return <div class="stack">
    <AtTable id={c.id} />
    <Status onSave={setSave} onRest={() => setResting(true)} />
    {sheet.noCasting && spells.length > 0 && <Note bad>{sheet.noCasting}</Note>}
    <div class="playcols">
      <section class="stack can" aria-label="What you can do">
        <div class="row between"><h2>What you can do</h2><label class="check"><input type="checkbox" checked={ready} onChange={() => setReady(!ready)} />Hide what’s used up</label></div>
        <Segmented label="Show" value={show} onSet={setShow} options={[tab('all', 'All', TIMES), tab('action', 'Actions', ['action']), tab('bonus', 'Bonus', ['bonus']), tab('reaction', 'Reactions', ['reaction']), tab('other', 'Other', ['free', 'special'])]} />
        {sheet.values.length > 0 && <p class="facts">{sheet.values.map((v) => <span key={v.name} data-tip={`From ${v.source}`} data-tip-more>{v.name} <b>{v.value}</b></span>)}</p>}
        {shownTimes.map((t) => {
          const g = inTime(t);
          if (!g.acts.length && !g.spells.length && !(t === 'action') && !g.basics.length) return show === 'all' || t === 'special' || t === 'free' ? null : <Note key={t}>Nothing here takes a {TIME_NAMES[t].toLowerCase()}.</Note>;
          return <section key={t} class={`panel when ${t}${turnUsed(t) ? ' spent' : ''}`}><header class="row between"><h3 data-tip={t === 'action' ? 'action' : t === 'bonus' ? 'bonus action' : t === 'reaction' ? 'reaction' : undefined}>{HEAD[t]}</h3>{turnUsed(t) && <span class="st manual">Used this round</span>}</header>
            {t === 'action' && <div class="grp"><h4>Attacks{sheet.attacksPerAction > 1 && <small> {sheet.attacksPerAction} each time you take the Attack action</small>}</h4>{sheet.attacks.map((a) => <AttackRow key={a.id} a={a} onInfo={() => setAtk(a.id)} onHit={() => strike(a)} />)}{!c.inventory.some((i) => i.equipped && sheet.attacks.some((a) => a.id === i.id)) && <p class="soft">Weapons you hold appear here. <a href={`#/c/${c.id}/items`}>Choose them under Items</a>.</p>}</div>}
            {g.acts.length > 0 && <div class="grp"><h4>{t === 'special' ? 'Features that act on their own terms' : 'Features and items'}</h4>{g.acts.map((a) => <ActRow key={a.key} a={a} ok={left(a)} onInfo={() => setInfo(a)} onUse={() => act(a)} />)}</div>}
            {g.spells.length > 0 && <div class="grp"><h4>Spells{sheet.casters.map((k) => <small key={k.id}> {sheet.casters.length > 1 ? `${k.name}: ` : ''}<span data-tip="save dc">save DC <b>{k.dc.value}</b></span>, <span data-tip="spell attack">attack <b>{signed(k.attack.value)}</b></span></small>)}</h4><SpellRows list={g.spells} onCast={setCasting} /></div>}
            {g.basics.length > 0 && <div class="grp"><h4>Anyone can</h4><div class="chips">{g.basics.map((b) => <button class="chip" key={b.name} data-tip={b.text} onClick={() => setStd(b)}>{b.name}</button>)}</div></div>}
          </section>;
        })}
      </section>
      <aside class="stack have" aria-label="What you have left">
        <Spend onNoSpells={!spells.length && sheet.casters.length > 0} />
        <Effects />
        <Conditions />
        <section class="panel stack tight"><h3>Next d20 roll</h3><Segmented label="Next d20 roll" value={mode} onSet={setMode} options={[{ id: 'normal', name: 'Normal' }, { id: 'adv', name: <span data-tip="advantage">Advantage</span> }, { id: 'dis', name: <span data-tip="disadvantage">Disadvantage</span> }]} /><small>Advantage you always have is added by itself.</small></section>
        <section class="panel"><details><summary>Log</summary><ul class="log">{p.log.slice(0, 40).map((l, i) => <li key={i}>{l.text} <small>{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></li>)}{!p.log.length && <li class="soft">Nothing yet.</li>}</ul></details></section>
      </aside>
    </div>
    {casting && <CastDialog {...casting} onClose={() => setCasting(null)} />}
    {info && <Dialog title={info.name} onClose={() => setInfo(null)}><p class="soft">{TIME_NAMES[info.time]}, from {info.source}{info.uses && info.uses.max < 99 && `. ${info.uses.left} of ${info.uses.max} ${info.uses.name} left${info.uses.cost > 1 ? `, costs ${info.uses.cost}` : ''}`}</p><div class="row"><button class="primary" disabled={!left(info)} onClick={() => act(info)}>{useWord(info)}</button>{info.save && <b>{ABILITY_NAMES[info.save]} save{info.dc ? `, DC ${info.dc}` : ''}</b>}</div><Prose text={info.full} /></Dialog>}
    {std && <Dialog title={std.name} onClose={() => setStd(null)}><p>{std.text}</p><div><button class="primary" onClick={() => { update((x) => K.spendTurn(K.log(x, `Took ${std.name}.`), std.time)); setStd(null); }}>Do this</button></div></Dialog>}
    {save !== null && p.concentration && <Dialog title="Keep concentrating?" onClose={() => setSave(null)}><p>You took damage while concentrating on <b>{p.concentration.name}</b>. Make a Constitution save against <b>DC {save}</b>.</p>
      <RollRow title="Constitution save" stat={sheet.saves.con} />
      <div class="row end"><button onClick={() => { update((x) => K.dropConcentration(x, 'Lost')); setSave(null); }}>Failed: it ends</button><button onClick={() => setSave(null)}>Made it</button><button class="primary" onClick={() => { const r = roll(sheet.saves.con, 'Concentration save'); if (r.total < save) update((x) => K.dropConcentration(x, 'Lost')); say(r.total < save ? `${r.total} against DC ${save}: concentration lost.` : `${r.total} against DC ${save}: you hold on.`, r.total < save); setSave(null); }}>Roll it for me</button></div></Dialog>}
    {resting && <Rest onClose={() => setResting(false)} />}
    {attack && <Breakdown title={`${attack.name}: to hit`} stat={{ ...attack.toHit, adv: attack.adv, dis: attack.dis }} id={`attack.${attack.id}`} sign onClose={() => setAtk(null)} notes={<><h3>Damage: {attack.damage} {attack.damageType}</h3><table class="parts"><tbody>{attack.damageParts.map((x, i) => <tr key={i}><th scope="row">{x.label}</th><td>{typeof x.value === 'number' ? signed(x.value) : x.value}</td></tr>)}</tbody></table><button onClick={() => { dice(attack.damage, `${attack.name} critical damage`, true); setAtk(null); }}><Icon n="d20" />Roll critical damage</button>{attack.versatile && <button onClick={() => { dice(attack.versatile!, `${attack.name}, two-handed`); setAtk(null); }}>Roll two-handed damage</button>}</>} />}
  </div>;
}
const useWord = (a: PlayAction) => (a.on ? 'End' : a.spell ? 'Cast' : a.consume ? 'Use up' : a.buff ? 'Start' : a.roll ? a.effect === 'heal' ? `Heal ${a.roll}` : `Use, roll ${a.roll}` : 'Use');

function AttackRow({ a, onInfo, onHit }: { a: Attack; onInfo: () => void; onHit: () => void }) {
  const { dice } = useApp();
  const always = (l?: string[]) => !!l?.some((x) => !x.includes(': '));
  const m = always(a.adv) === always(a.dis) ? '' : always(a.adv) ? 'ADV' : 'DIS';
  return <div class="act"><div class="actname"><button class="rowname" onClick={onInfo} aria-label={`${a.name}. Show details`}><b>{a.name}</b></button>
    <small>{a.damageType}{a.range && <>, {a.range}</>}{a.properties.length > 0 && <>, <Terms list={a.properties.map((x) => x.toLowerCase())} /></>}{a.mastery && <>. Mastery: <Term>{a.mastery}</Term></>}{!a.proficient && <b class="danger"> Not proficient</b>}{a.ammo !== undefined && <> · {a.ammo ? <>{a.ammo.qty} {a.ammo.name.toLowerCase()}</> : <b class="danger">no ammunition</b>}</>}</small></div>
    <div class="actbtns">{(m || a.adv || a.dis) && <span class="flag" data-tip={[...(a.adv ?? []).map((x) => `Advantage: ${x}`), ...(a.dis ?? []).map((x) => `Disadvantage: ${x}`)].join('. ')}>{m || '*'}</span>}<button class="rollbtn hit" aria-label={`Attack with ${a.name}, ${signed(a.toHit.value)}`} onClick={onHit}><small>Hit</small>{signed(a.toHit.value)}</button><button class="rollbtn dmg" aria-label={`Damage for ${a.name}, ${a.damage}`} onClick={() => dice(a.damage, `${a.name} damage`)}><small>Damage</small>{a.damage}</button></div></div>;
}
const Dots = ({ u }: { u: NonNullable<PlayAction['uses']> }) => (u.max >= 99 ? <span>unlimited</span> : u.max <= 6 ? <span class="dots" role="img" aria-label={`${u.left} of ${u.max} left`}>{Array.from({ length: u.max }, (_, i) => <i key={i} class={i < u.left ? 'on' : ''} />)}</span> : <span><b>{u.left}</b> of {u.max}</span>);
function ActRow({ a, ok, onInfo, onUse }: { a: PlayAction; ok: boolean; onInfo: () => void; onUse: () => void }) {
  return <div class={`act${ok ? '' : ' out'}${a.on ? ' running' : ''}`}><div class="actname"><button class="rowname" onClick={onInfo} data-tip={plainText(a.text ?? a.full)} data-tip-title={a.name} data-tip-more aria-label={`${a.name}. Read it`}><b>{a.name}</b>{a.on && <span class="st auto">On</span>}</button>
    <small>{[a.roll && `${a.roll}${a.damageType ? ` ${a.damageType}` : a.effect === 'heal' ? ' healing' : ''}`, a.save && `${ABILITY_NAMES[a.save]} save${a.dc ? ` DC ${a.dc}` : ''}`, a.source !== a.name && a.source].filter(Boolean).join(' · ')}</small>
    {a.uses && <small class="usesline">{a.uses.cost > 1 && `costs ${a.uses.cost}, `}<Dots u={a.uses} /> {a.uses.name !== a.name && a.uses.name}</small>}</div>
    <div class="actbtns"><button class={a.on ? '' : 'use'} disabled={!ok} onClick={onUse} aria-label={`${useWord(a)}: ${a.name}`}>{a.on ? 'End' : a.spell ? 'Cast' : a.buff ? 'Start' : 'Use'}</button></div></div>;
}
function SpellRows({ list, onCast }: { list: Castable[]; onCast: (x: Castable) => void }) {
  const { c, sheet } = useChar();
  return <>{[...new Set(list.map((x) => x.spell.level))].map((l) => { const free = l ? (sheet.slots[l - 1] ?? 0) - (c.play.slotsUsed[l] ?? 0) : 0; return <div class="spelllv" key={l}><h5>{levelName(l)}{l > 0 && (sheet.slots[l - 1] ?? 0) > 0 && <small> {Math.max(0, free)} {free === 1 ? 'slot' : 'slots'} left</small>}</h5><div class="spellgrid">{list.filter((x) => x.spell.level === l).map((x) => { const s = x.spell; const k = sheet.casters.find((y) => y.id === x.classId); const d = K.spellDice(s, Math.max(1, s.level), sheet.level, k ? sheet.mods[k.ability] : 0); return <button class="spellbtn" key={s.id} onClick={() => onCast(x)} data-tip={plainText(s.text)} data-tip-title={s.name} data-tip-more aria-label={`Cast ${s.name}`}><b>{s.name}</b><small>{[s.range, d && `${d}${s.damageType ? ` ${s.damageType.toLowerCase()}` : s.heals ? ' healing' : ''}`, s.save && `${s.save.slice(0, 3)} save`, s.concentration && 'conc.', x.ritualOnly ? 'ritual only' : s.ritual && 'ritual', x.note].filter(Boolean).join(' · ')}</small></button>; })}</div></div>; })}</>;
}

// ---------------------------------------------------------------- the bar on top

function Status({ onSave, onRest }: { onSave: (dc: number) => void; onRest: () => void }) {
  const { c, update } = useChar();
  const t = c.play.turn;
  const { led, other } = useFightFor(c.id);
  const flip = (k: 'action' | 'bonus' | 'reaction') => update((x) => (x.play.turn ? { ...x, play: { ...x.play, turn: { ...x.play.turn, [k]: !x.play.turn[k] } } } : x));
  return <div class="status"><Hp onSave={onSave} />
    <section class="panel stack tight"><div class="row between"><h2>{t ? `Round ${t.round}` : 'Your turn'}</h2><div class="row"><button class="quiet" onClick={onRest}>Rest</button>{t && !led && <button class="quiet" onClick={() => update(K.endTurns)}>Stop tracking</button>}</div></div>
      {t ? <><div class="turn">{([['action', 'Action'], ['bonus', 'Bonus action'], ['reaction', 'Reaction']] as const).map(([k, l]) => <button key={k} class={t[k] ? 'used' : ''} aria-pressed={!t[k]} data-tip={l} data-tip-more onClick={() => flip(k)}><Icon n={t[k] ? 'close' : 'check'} /><span>{l}<small>{t[k] ? 'used' : 'ready'}</small></span></button>)}</div>{led ? <small>The DM keeps the turns. These reset when yours begins.</small> : <button class="primary" onClick={() => update(K.nextTurn)}>Start my next turn</button>}</>
        : led ? <small>The DM keeps the turns. Yours begins by itself.</small>
          : other ? <Note>The DM is running a fight, and {c.name || 'this character'} isn’t in it yet. Ask them to add you.</Note>
            : <><p class="soft">Playing without the DM’s screen? Count your own rounds, and see at a glance what you’ve used this turn. It only changes this sheet. When the DM starts a fight, this happens by itself.</p><div><button onClick={() => update(K.startTurns)}>Track my own turns</button></div></>}
      {c.play.concentration && <div class="conc"><span class="grow"><Term>Concentration</Term>: <b>{c.play.concentration.name}</b></span><button onClick={() => update((x) => K.dropConcentration(x))}>End</button></div>}
    </section></div>;
}

function Hp({ onSave }: { onSave: (dc: number) => void }) {
  const { c, sheet, update } = useChar();
  const { say, roll } = useApp();
  const [n, setN] = useState('');
  const hp = K.currentHp(c, sheet);
  const v = Math.max(0, Math.round(Number(n)) || 0);
  const d = c.play.death;
  const hit = () => { const r = K.damage(c, sheet, v); update(() => r.c); if (r.note) say(r.note, true); if (r.concentration) onSave(r.concentration); setN(''); };
  const mark = (k: 'success' | 'fail') => update((x) => ({ ...x, play: { ...x.play, death: { ...x.play.death, [k]: (x.play.death[k] + 1) % 4 } } }));
  return <section class="panel stack tight">
    <div class="row between"><h2 class="sr">Hit points</h2><p class="hpnow" aria-live="polite">{hp}<small> / {sheet.hp.value} HP</small></p>{c.play.temp > 0 && <p><b>+{c.play.temp}</b> <Term tip="A buffer lost before your real hit points.">temporary</Term> <button class="quiet" onClick={() => update((x) => ({ ...x, play: { ...x.play, temp: 0 } }))}>Clear</button></p>}</div>
    <div class={`bar${hp <= sheet.hp.value / 4 ? ' low' : ''}`}><i style={{ width: `${(hp / Math.max(1, sheet.hp.value)) * 100}%` }} /></div>
    <div class="row hpform"><input class="num" type="text" inputMode="numeric" placeholder="0" aria-label="Amount" value={n} onInput={(e) => setN(e.currentTarget.value.replace(/\D/g, '').slice(0, 4))} /><button disabled={!v} onClick={hit}>Damage</button><button disabled={!v} onClick={() => { update((x) => K.heal(x, sheet, v)); setN(''); }}>Heal</button><button disabled={!v} onClick={() => { if (v <= c.play.temp) say('You already have as many temporary HP. They don’t add up.'); update((x) => K.gainTemp(x, v)); setN(''); }}>Temporary</button></div>
    {hp === 0 && <div class="stack tight"><h3><Term tip="At 0 HP, roll a d20 on your turn. 10 or more is a success. Three successes and you’re stable; three failures and you die.">Death saves</Term></h3><div class="row"><button onClick={() => mark('success')} aria-label={`Successes: ${d.success} of 3. Add one`}>Successes {'●'.repeat(d.success)}{'○'.repeat(3 - d.success)}</button><button onClick={() => mark('fail')} aria-label={`Failures: ${d.fail} of 3. Add one`}>Failures {'●'.repeat(d.fail)}{'○'.repeat(3 - d.fail)}</button>
      {d.fail < 3 && d.success < 3 && <button class="primary" onClick={() => { const r = roll({ value: 0, parts: [] }, 'Death save'); const x = K.deathSave(c, Number(/\[(\d+)/.exec(r.detail)?.[1] ?? r.total)); update(() => x.c); say(x.note); }}><Icon n="d20" />Roll</button>}</div>{d.fail >= 3 && <Note bad>Three failed saves. Your character dies unless something intervenes.</Note>}{d.success >= 3 && <Note>Stable at 0 HP.</Note>}</div>}
  </section>;
}

// ---------------------------------------------------------------- what's left to spend, and what's affecting you

function Spend({ onNoSpells }: { onNoSpells: boolean }) {
  const { c, sheet, update } = useChar();
  const { dice } = useApp();
  const p = c.play;
  const setSlot = (l: number, used: number) => update((x) => ({ ...x, play: { ...x.play, slotsUsed: { ...x.play.slotsUsed, [l]: used } } }));
  const res = sheet.resources.filter((r) => r.max < 99);
  const back = (r: (typeof res)[number]) => (r.regain ? `Regains ${r.regain} at dawn` : r.reset === 'short' ? 'Short rest' : r.reset === 'long' ? `Long rest${r.shortRegain ? `, ${r.shortRegain} on a short rest` : ''}` : r.reset === 'event' ? 'Once per event' : 'Doesn’t come back by itself');
  if (!res.length && !sheet.slots.some(Boolean) && !sheet.pact && !onNoSpells) return null;
  return <section class="panel"><h2>What you have left</h2>
    {(sheet.slots.some(Boolean) || sheet.pact) && <><h4 data-tip="spell slot">Spell slots</h4>{sheet.slots.map((max, i) => max ? <div class="res" key={i}><span class="grow">Level {i + 1}</span><Pips max={max} used={Math.min(max, p.slotsUsed[i + 1] ?? 0)} label={`level ${i + 1} slot`} onSet={(n) => setSlot(i + 1, n)} /></div> : null)}
      {sheet.pact && <div class="res"><span class="grow"><Term>Pact slot</Term>s, level {sheet.pact.level}</span><Pips max={sheet.pact.count} used={Math.min(sheet.pact.count, p.pactUsed)} label="pact slot" onSet={(n) => update((x) => ({ ...x, play: { ...x.play, pactUsed: n } }))} /></div>}</>}
    {onNoSpells && <p class="soft">No spells ready. <a href={`#/c/${c.id}/spells`}>Choose spells</a></p>}
    {res.length > 0 && <><h4>Features and items</h4>{res.map((r) => { const used = p.resourcesUsed[r.id] ?? 0; return <div class="res" key={r.id}><span class="grow">{r.name}{r.die ? ` d${r.die}` : ''}<small>{back(r)}{r.source !== r.name && `, ${r.source}`}</small></span>{r.die ? <button class="rollbtn" onClick={() => dice(`1d${r.die}`, r.name)} aria-label={`Roll 1d${r.die} for ${r.name}`}>d{r.die}</button> : null}{r.regain && used > 0 && <button class="rollbtn" onClick={() => { const n = dice(r.regain!, `${r.name} regained`).total; update((x) => K.useResource(x, sheet, r.id, -n)); }} aria-label={`Dawn: ${r.name} regains ${r.regain}`}>Dawn</button>}<Pips max={r.max} used={used} label={r.name} onSet={(n) => update((x) => K.useResource(x, sheet, r.id, n - used))} /></div>; })}</>}
  </section>;
}
function Effects() {
  const { c, sheet, content, update } = useChar();
  const { say } = useApp();
  const p = c.play;
  const on = p.buffs.map((b) => sheet.buffs.find((x) => x.id === b) ?? content.buffs[b]).filter(Boolean);
  const mine = sheet.buffs.filter((b) => !p.buffs.includes(b.id));
  const others = Object.values(content.buffs).filter((b) => !p.buffs.includes(b.id) && !sheet.buffs.some((x) => x.id === b.id)).sort((a, b) => a.name.localeCompare(b.name));
  const flip = (id: string) => { const r = K.toggleBuff(c, sheet, content, id); if (r.note) say(r.note, true); else update(() => r.c); };
  return <section class="panel stack tight"><h2>Effects on you</h2>
    {on.map((b) => <div class="line" key={b.id}><span class="grow"><b>{b.name}</b><small class="block">{b.effects.map(describeEffect).join('; ') || b.text}</small></span><button onClick={() => flip(b.id)} aria-label={`End ${b.name}`}>End</button></div>)}{!on.length && <p class="soft">Nothing is changing your numbers right now.</p>}
    <select aria-label="Add an effect" value="" onChange={(e) => { const id = e.currentTarget.value; e.currentTarget.value = ''; if (id) flip(id); }}><option value="">Add an effect…</option>{mine.length > 0 && <optgroup label="Yours">{mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>}<optgroup label="From spells and allies">{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup></select></section>;
}
function Conditions() {
  const { c, update } = useChar();
  const p = c.play;
  const ex = (d: number) => update((x) => ({ ...x, play: { ...x.play, exhaustion: x.play.exhaustion + d } }));
  return <section class="panel stack tight"><h2>Conditions</h2>
    {p.conditions.map((x) => <div class="line" key={x}><span class="grow"><b>{x}</b><small class="block">{CONDITION[x]}</small></span><button onClick={() => update((y) => K.toggleCondition(y, x))} aria-label={`End ${x}`}>End</button></div>)}
    <select aria-label="Add a condition" value="" onChange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = ''; if (v) update((x) => K.toggleCondition(x, v)); }}><option value="">Add a condition…</option>{K.CONDITIONS.filter((x) => !p.conditions.includes(x)).map((x) => <option key={x}>{x}</option>)}</select>
    <div class="res"><span class="grow"><Term>Exhaustion</Term>{p.exhaustion > 0 && <small>{c.edition === '2024' ? (p.exhaustion >= 6 ? 'Death' : `−${p.exhaustion * 2} to d20 rolls, −${p.exhaustion * 5} ft speed`) : EX14.slice(1, p.exhaustion + 1).join('; ')}</small>}</span><div class="stepper"><button aria-label="Less exhaustion" disabled={!p.exhaustion} onClick={() => ex(-1)}>−</button><b>{p.exhaustion}</b><button aria-label="More exhaustion" disabled={p.exhaustion >= 6} onClick={() => ex(1)}>+</button></div></div>
    <label class="check"><input type="checkbox" checked={p.inspiration} onChange={() => update((x) => ({ ...x, play: { ...x.play, inspiration: !x.play.inspiration } }))} /><span data-tip="inspiration">{c.edition === '2024' ? 'Heroic Inspiration' : 'Inspiration'}</span></label></section>;
}

function CastDialog({ spell: s, ability, classId, ritualOnly, from, onClose }: Castable & { onClose: () => void }) {
  const { c, sheet, content, update } = useChar();
  const { roll, dice, say } = useApp();
  const k = sheet.casters.find((x) => x.id === classId) ?? sheet.casters.find((x) => x.ability === ability);
  const m = mod(sheet.scores[ability].value);
  const atk: Stat = k?.attack ?? { value: m + sheet.prof, parts: [{ label: ABILITY_NAMES[ability], value: m }, { label: 'Proficiency', value: sheet.prof }] };
  const dc = k?.dc.value ?? 8 + m + sheet.prof;
  const [opts] = useState(() => K.castingOptions(c, sheet, s));
  const first = ritualOnly ? 'free' : opts.findIndex((o) => o.left > 0) >= 0 ? String(opts.findIndex((o) => o.left > 0)) : 'free';
  const [pick, setPick] = useState(s.level && !from ? first : 'free');
  const [self, setSelf] = useState(true);
  const [cast, setCast] = useState(false);
  const o = pick === 'free' ? undefined : opts[Number(pick)];
  const slot = o?.slot ?? s.level;
  const amount = K.spellDice(s, slot, sheet.level, m);
  const buff = s.buff ? content.buffs[s.buff] : undefined;
  const replaces = s.concentration && c.play.concentration && !cast && c.play.concentration.name;
  const stop = !from && sheet.noCasting;
  const doCast = () => { if (from) { const r = K.doAction(c, sheet, content, { ...from, time: 'free' }); if (r.note) { say(r.note, true); return; } update(() => r.c); } update((x) => K.cast(x, sheet, s, { slot, pact: o?.pact, free: !o && s.level > 0, self: self && !!buff })); setCast(true); say(`Cast ${s.name}.`); };
  return <Dialog title={s.name} onClose={onClose}>
    {stop && <Note bad>{stop}</Note>}
    {from && !cast && <p>Cast through {from.source}{from.uses ? `, spending ${from.uses.cost} of ${from.uses.left} ${from.uses.name}` : ''}. No slot needed.</p>}
    {s.level > 0 && !cast && !from && <Field label="Cast with"><select value={pick} onChange={(e) => setPick(e.currentTarget.value)}>{!ritualOnly && opts.map((x, i) => <option key={i} value={i} disabled={!x.left}>Level {x.slot} {x.pact ? 'pact ' : ''}slot ({x.left} left)</option>)}<option value="free">{s.ritual ? 'No slot (as a ritual, 10 minutes longer)' : 'No slot (an item or a free use)'}</option></select></Field>}
    {!cast && buff && <label class="check"><input type="checkbox" checked={self} onChange={() => setSelf(!self)} />I’m a target (turns on {buff.name})</label>}
    {replaces && <Note bad>You’re concentrating on {replaces}. Casting this ends it.</Note>}
    {cast ? <Note>Cast{o ? ` with a level ${slot} slot` : ''}.{s.concentration && ' You are now concentrating on it.'}</Note> : <button class="primary" disabled={!!stop} onClick={doCast}>Cast {s.name}</button>}
    {(s.attack || s.save || amount) && <div class="row">{s.attack && <button onClick={() => roll(atk, `${s.name} attack`)}><Icon n="d20" />Attack {signed(atk.value)}</button>}{s.save && <b>{ABILITY_NAMES[s.save as Ability] ?? s.save} save, DC {dc}</b>}{amount && <button onClick={() => dice(amount, `${s.name} ${s.heals ? 'healing' : 'damage'}`)}>{s.heals ? 'Healing' : 'Damage'} {amount}{s.damageType && ` ${s.damageType.toLowerCase()}`}</button>}{amount && s.attack && <button onClick={() => dice(amount, `${s.name} critical damage`, true)}>Critical</button>}</div>}
    <SpellText s={s} />
  </Dialog>;
}

function Rest({ onClose }: { onClose: () => void }) {
  const { c, sheet, update } = useChar();
  const { dice, say } = useApp();
  const pools = [...new Set(sheet.classes.map((x) => x.hitDie))].map((d) => { const max = sheet.classes.filter((x) => x.hitDie === d).reduce((n, x) => n + x.level, 0); return { d, max, left: max - (c.play.hitDiceUsed[`d${d}`] ?? 0) }; });
  const hp = K.currentHp(c, sheet);
  return <Dialog title="Rest" onClose={onClose}>
    <h3><Term>Short rest</Term></h3><p>Spend Hit Dice to heal, then finish. HP: <b>{hp}</b> of {sheet.hp.value}</p>
    {pools.map((p) => <div class="row between" key={p.d}><span><b>{p.left}</b> of {p.max} d{p.d} left</span><button disabled={!p.left || hp >= sheet.hp.value} onClick={() => { const r = dice(`1d${p.d}`, 'Hit Die'); update((x) => K.spendHitDie(x, sheet, p.d, r.total)); }}>Roll d{p.d} {signed(sheet.mods.con)}</button></div>)}
    <button onClick={() => { update((x) => K.shortRest(x, sheet)); say('Short rest finished.'); onClose(); }}>Finish short rest</button>
    <h3><Term>Long rest</Term></h3><p>Restores all HP, spell slots and long-rest resources, {c.edition === '2024' ? 'all' : 'half'} your Hit Dice, and one level of exhaustion.</p>
    <button class="primary" onClick={() => { update((x) => K.longRest(x, sheet)); say('Long rest finished.'); onClose(); }}>Take a long rest</button>
  </Dialog>;
}
