/** Running a fight: the turn order, everyone’s hit points, and whoever is selected. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { signed } from '../../../shared/engine.ts';
import {
  type Combatant,
  countsOf,
  type Encounter,
  fallen,
  type HpKind,
  inReserve,
  limitOf,
  nameOf,
  type Op,
  type Person,
} from '../../../shared/fight/index.ts';
import type { BattleMap } from '../../../shared/map/index.ts';
import { initOf } from '../../../shared/monsters.ts';
import { api } from '../../api.ts';
import { clock, useFresh, useNews, useSeconds } from '../../live.ts';
import { DmMap } from '../dmmap/index.tsx';
import { Invite } from '../dmmap/invite.tsx';
import { Add } from './add.tsx';
import { Detail, DiceBox, EditBlock, OneLine } from './detail.tsx';
import { About, type Ask, KEYS, Reset, Start, TagDialog } from './dialogs.tsx';
import { Fighter, Pending } from './fighter.tsx';
import { Reserve } from './runs.tsx';
import { type Do, type Full, Hard, StatsView } from './parts.tsx';
import { More, Pop } from '../../menu.tsx';
import { Players } from './players.tsx';
import { PutBack } from '../dmmap/startpoint.tsx';
import { TimeLeft } from '../table.tsx';
import { AudienceBar, AudienceDialog } from './audience.tsx';
import { CountFor, TallyBar, TallyDialog } from './tallies.tsx';
import { TurnTime } from './turntime.tsx';
import { Confirm, Dialog, Edition_, errorText, go, Icon, Note, typing, useApp, useMedia, useTitle } from '../../ui.tsx';
import { ordinal } from '../../../shared/util.ts';

export function FightPage({ id, view }: { id: string; view?: string }) {
  const { say } = useApp();
  const onMap = view === 'map';
  const f = useFresh<Full>(
    () => api('GET', `fights/${id}`),
    (w, d) => (w === 'fight' && (!d.id || d.id === id)) || (w === 'character' && !!d.id && !!now.current?.people[d.id]),
    id,
  );
  const now = useRef<Full>();
  now.current = f.v;
  // moves on the map arrive often, so only the map is fetched for them
  const place = (r: { map: BattleMap | null; undo: string | null }) => {
    const was = now.current;
    if (was) {
      const { map: _, ...e } = was.e;
      f.set({ ...was, undo: r.undo, e: r.map ? { ...e, map: r.map } : e });
    }
  };
  const asked = useRef(0);
  useNews((w, d) => {
    if (w !== 'map' || d.id !== id) return;
    const n = ++asked.current;
    setTimeout(() => {
      if (n === asked.current)
        api('GET', `fights/${id}/map`).then(
          (r) => {
            if (n === asked.current) place(r);
          },
          () => undefined,
        );
    }, 30);
  });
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
  useEffect(() => {
    if (active && onMap && !wide)
      setPicked([]); // a phone needs the room for the map
    else if (active) {
      setPicked([active]);
      setHalf([]);
      setTimeout(
        () =>
          document.querySelector('.fighter.now')?.scrollIntoView({
            block: 'nearest',
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          }),
        60,
      );
    }
  }, [active]);
  const send = async (url: string, body: unknown) => {
    try {
      const r = await api<Full>('POST', `fights/${id}/${url}`, body);
      f.set(r);
      r.notes.forEach((n) => say(n));
      return true;
    } catch (e) {
      say(errorText(e), true);
      return false;
    }
  };
  const act: Do = async (op) => {
    if (op.do !== 'map') return send('do', op);
    try {
      asked.current++;
      const r = await api('POST', `fights/${id}/do`, op);
      asked.current++;
      place(r);
      return true;
    } catch (e) {
      say(errorText(e), true);
      return false;
    }
  };
  // what players use on their own sheets is worth a word as it happens
  const lastDeed = useRef<string | null>(null);
  useEffect(() => {
    if (!full) return;
    const before = lastDeed.current;
    lastDeed.current = full.deeds[0]?.at ?? '';
    if (before !== null)
      full.deeds
        .filter((x) => x.at > before)
        .slice(0, 3)
        .reverse()
        .forEach((x) => say(x.text));
  }, [full?.deeds[0]?.at]);
  const undo = () => send('undo', {});

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const g = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', g);
    return () => removeEventListener('keydown', g);
  }, []);
  if (f.error && !full)
    return (
      <div class="stack">
        <Note bad>{errorText(f.error)}</Note>
        <a href="#/dm">Back to the encounters</a>
      </div>
    );
  if (!full) return <p>Loading…</p>;

  const { e, people } = full;
  const sel = e.combatants.filter((c) => picked.includes(c.id));
  const main = sel[0];
  const ids = sel.map((c) => c.id);
  const who = (c: Combatant) => nameOf(c, people);
  const many = sel.length > 1 ? `${sel.length} selected` : main ? who(main) : 'Nobody selected';
  const pick = (cid: string, add: boolean) => {
    setHalf([]);
    setPicked(add ? (picked.includes(cid) ? picked.filter((x) => x !== cid) : [...picked, cid]) : [cid]);
  };
  const hurt = async (kind: HpKind) => {
    const n = Math.floor(Number(amount) || 0);
    if (n < 1 || !ids.length) {
      amountBox.current?.focus();
      return;
    }
    if (
      await act({
        do: 'hp',
        ids,
        kind,
        amount: n,
        ...(kind === 'damage' && half.length ? { half: half.filter((x) => ids.includes(x)) } : {}),
      })
    ) {
      setAmount('');
      setHalf([]);
    }
  };
  const put = (p: Extract<Op, { do: 'set' }>['put']) => ids.length && void act({ do: 'set', ids, put: p });
  const link = () => {
    if (!main) return;
    if (sel.length > 1) void act({ do: 'link', ids });
    else if (main.group) void act({ do: 'unlink', ids });
    else say('Select two or more to link their initiative.');
  };
  const map_ = !!full.e.map;
  const begin = () => (e.combatants.length ? setAsk('start') : say('Add someone first.', true));
  const step = (by: number, add: boolean) => {
    const i = e.combatants.findIndex((c) => c.id === (by > 0 ? picked.at(-1) : picked[0]));
    const c = e.combatants[Math.max(0, Math.min(e.combatants.length - 1, i < 0 ? 0 : i + by))];
    if (c) {
      if (add) setPicked([...new Set(by > 0 ? [...picked, c.id] : [c.id, ...picked])]);
      else pick(c.id, false);
    }
  };
  keys.current = (ev) => {
    if (typing(ev) || ev.metaKey) return;
    const k = ev.code.startsWith('Key') ? ev.code.slice(3).toLowerCase() : ev.key;
    const combo = `${ev.ctrlKey ? 'ctrl+' : ''}${ev.altKey ? 'alt+' : ''}${ev.shiftKey && k !== '?' ? 'shift+' : ''}${k}`;
    const one = (g: () => void) => () => (main ? g() : say('Select someone first.'));
    const todo: Record<string, () => unknown> = {
      n: () => (e.running ? act({ do: 'next' }) : begin()),
      'alt+n': () => act({ do: 'previous' }),
      j: () => step(1, false),
      k: () => step(-1, false),
      'shift+j': () => step(1, true),
      'shift+k': () => step(-1, true),
      t: one(() => amountBox.current?.focus()),
      l: one(() => (Number(amount) ? void hurt('heal') : amountBox.current?.focus())),
      'alt+t': one(() => (Number(amount) ? void hurt('temp') : amountBox.current?.focus())),
      g: one(() => setAsk('tag')),
      r: one(() => put({ reaction: !main.reaction })),
      h: one(() => put({ hidden: !main.hidden })),
      'alt+h': one(() => put({ showAc: !main.showAc })),
      y: one(() => {
        setSheetOpen(true);
        setTimeout(() => document.getElementById('fighter-notes')?.focus(), 50);
      }),
      F2: one(() => setAsk('rename')),
      e: one(() => (main.block ? setAsk('block') : go(`#/c/${main.character}`))),
      'shift+e': one(() => (main.block ? setAsk('block') : go(`#/c/${main.character}`))),
      'alt+i': one(() => setAsk('init')),
      'alt+l': link,
      'alt+j': one(() => act({ do: 'move', id: main.id, by: 1 })),
      'alt+k': one(() => act({ do: 'move', id: main.id, by: -1 })),
      'alt+d': one(() => act({ do: 'duplicate', ids })),
      Delete: one(() => act({ do: 'remove', ids })),
      a: () => setAsk('add'),
      'alt+q': () => setAsk('add'),
      d: () => document.getElementById('dice-box')?.focus(),
      'ctrl+z': undo,
      'alt+r': begin,
      'alt+shift+r': () => e.running && setAsk('end'),
      'alt+shift+i': () => act({ do: 'roll-initiative' }),
      'alt+Delete': () => act({ do: 'clean' }),
      'alt+shift+Delete': () => setAsk('clear'),
      'alt+shift+t': () => act({ do: 'restore-party' }),
      '?': () => setAsk('keys'),
    };
    const go_ = todo[combo];
    if (go_) {
      ev.preventDefault();
      void go_();
    }
  };
  const detail = main && (
    <Detail
      key={main.id}
      {...{ c: main, full, act, setAmount: (n) => setAmount(String(n)) }}
      onEdit={() => setAsk('block')}
    />
  );

  /** on the map of a wide screen the turn has no bar of its own */
  const oneRow = onMap && wide && e.running;
  const limit = limitOf(e, full.settings);
  const turns = (
    <>
      <div class="grow">
        <b>Round {e.round}</b>
        <button
          class="clock_"
          data-tip="How long this turn has left, or has taken. Press to change how long a turn may take."
          onClick={() => setAsk('time')}
        >
          {limit ? (
            <TimeLeft v={{ limit, turnAt: e.turnAt, now: full.now }} />
          ) : (
            <span class="soft">
              <Icon n="clock" />
              {clock(seconds)}
            </span>
          )}
        </button>
      </div>
      {limit > 0 && (
        <button data-tip="More time for this turn" onClick={() => void act({ do: 'more-time', seconds: 30 })}>
          +30 s
        </button>
      )}
      <button onClick={() => void act({ do: 'previous' })} aria-label="Previous turn">
        <Icon n="back" />
      </button>
      <button class="primary" onClick={() => void act({ do: 'next' })}>
        Next turn
        <Icon n="right" />
      </button>
    </>
  );
  return (
    <div class={`fight${onMap ? ' onmap' : ''}`}>
      <div class="pagehead">
        <div>
          <p>
            <a href={e.place ? '#/dm/maps' : '#/dm'}>{e.place ? 'Maps' : 'Encounters'}</a>
          </p>
          <h1>{e.name}</h1>
          <p class="row" style={{ gap: '.3rem .8rem' }}>
            <Edition_ e={e.edition} />
            {(!e.place || e.combatants.some((c) => c.block)) && <Hard d={full.hard} />}
          </p>
        </div>
        <div class="row">
          <nav class="seg" aria-label="View">
            <a href={`#/dm/fight/${id}`} class={onMap ? '' : 'on'} aria-current={onMap ? undefined : 'page'}>
              List
            </a>
            <a href={`#/dm/fight/${id}/map`} class={onMap ? 'on' : ''} aria-current={onMap ? 'page' : undefined}>
              <Icon n="map" />
              Map
            </a>
          </nav>
          {onMap && e.map ? (
            <Players {...{ full, act }} again={f.again} invite={() => setAsk('invite')} />
          ) : (
            <button onClick={() => setAsk('invite')}>
              <Icon n="qr" />
              Invite
            </button>
          )}
          <button
            class={onMap ? 'iconbtn' : ''}
            disabled={!full.undo}
            onClick={() => void undo()}
            aria-label="Undo"
            data-tip={full.undo ? `Undo: ${full.undo}` : undefined}
          >
            <Icon n="undo" />
            {!onMap && 'Undo'}
          </button>
          {!onMap && (
            <button onClick={() => setAsk('add')}>
              <Icon n="plus" />
              Add
            </button>
          )}
          <More
            items={[
              ...(onMap ? ([['Add monsters or characters…', () => setAsk('add')]] as [string, () => void][]) : []),
              ...(oneRow ? ([['End the fight…', () => setAsk('end')]] as [string, () => void][]) : []),
              [
                e.running ? 'Roll initiative again' : 'Roll everyone’s initiative',
                () => void act({ do: 'roll-initiative' }),
              ],
              ['Clear away the fallen', () => void act({ do: 'clean' })],
              [e.ffa ? 'End the free-for-all' : 'Free-for-all', () => void act({ do: 'ffa', on: !e.ffa })],
              ['Party to full hit points', () => void act({ do: 'restore-party' })],
              ['Reset the encounter…', () => setAsk('reset')],
              ...(e.map ? [['Put the map back…', () => setAsk('back')] as [string, () => void]] : []),
              ['Counters…', () => setAsk('counters')],
              ['Time for a turn…', () => setAsk('time')],
              ['The audience…', () => setAsk('audience')],
              ['Name, folder and notes', () => setAsk('notes')],
              ['Log', () => setAsk('log')],
              ...(e.stats
                ? [
                    [fallen(e).length ? 'How the last fight ended' : 'Last fight’s times', () => setAsk('stats')] as [
                      string,
                      () => void,
                    ],
                  ]
                : []),
              ...(map_
                ? []
                : [
                    [
                      full.shown ? 'Stop showing to players' : 'Show to players',
                      async () => {
                        try {
                          await api('POST', 'table/show', { id: full.shown ? null : id });
                          f.again();
                          say(
                            full.shown
                              ? 'Players no longer see this encounter.'
                              : 'This is the encounter players see now.',
                          );
                        } catch (x) {
                          say(errorText(x), true);
                        }
                      },
                    ] as [string, () => void],
                  ]),
              ['Keyboard shortcuts', () => setAsk('keys')],
              ['Remove everyone', () => setAsk('clear')],
            ]}
          />
          {!e.running && (
            <button class="primary" onClick={begin}>
              <Icon n="play" />
              Start combat
            </button>
          )}
          {oneRow && <div class="turns_">{turns}</div>}
        </div>
      </div>

      {e.running && !oneRow && (
        <div class="turnbar">
          {turns}
          <button class="quiet" onClick={() => setAsk('end')}>
            End fight
          </button>
        </div>
      )}
      {!onMap && <TallyBar {...{ e, act }} manage={() => setAsk('counters')} />}
      {!onMap && <AudienceBar {...{ e, people, act }} manage={() => setAsk('audience')} />}
      <Pending
        {...{
          full,
          act,
          answer: (s, a) => void send(`suggestions/${s.id}`, { answer: a }),
          called: (b) => send('call', b),
        }}
      />

      {!e.combatants.length && !onMap ? (
        <div class="panel stack tight" style={{ justifyItems: 'start' }}>
          <h2>Nobody here yet</h2>
          <p>
            Add monsters from the library and the characters who are playing. You can prepare a fight days before you
            run it.
          </p>
          <button class="primary" onClick={() => setAsk('add')}>
            Add combatants
          </button>
        </div>
      ) : onMap ? (
        <DmMap
          {...{ e, people, act, picked, setPicked }}
          onAdd={() => setAsk('add')}
          ears={full.settings.ears}
          top={
            <>
              <TallyBar {...{ e, act }} manage={() => setAsk('counters')} />
              <AudienceBar {...{ e, people, act }} manage={() => setAsk('audience')} />
            </>
          }
          detail={
            main && (
              <details class="mapdetail">
                <summary>{who(main)}: details and stat block</summary>
                {detail}
              </details>
            )
          }
        />
      ) : (
        <div class="fightcols">
          <section aria-label="Combatants" class="stack tight">
            <ol class="fighters">
              {e.combatants
                .filter((c) => !inReserve(e, c))
                .map((c) => (
                  <Fighter
                    key={c.id}
                    {...{
                      c,
                      counts: countsOf(e, c),
                      p: c.character ? people[c.character] : undefined,
                      name: who(c),
                      now: c.id === active,
                      on: picked.includes(c.id),
                      all: e.combatants,
                      people,
                    }}
                    onPick={(add) => {
                      pick(c.id, add);
                      if (!add && !wide) setSheetOpen(true);
                    }}
                    onInit={() => {
                      setPicked([c.id]);
                      setAsk('init');
                    }}
                  />
                ))}
            </ol>
            <Reserve
              {...{ e, act, picked }}
              onPick={(id) => {
                pick(id, false);
                if (!wide) setSheetOpen(true);
              }}
            />
            <DiceBox />
          </section>
          {wide && (
            <aside class="stack tight" aria-label="Selected combatant">
              {detail ?? (
                <div class="panel">
                  <p class="soft">Select someone to see their stat block.</p>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {(onMap ? sel.length > 0 : e.combatants.length > 0) && (
        <div class="actbar" role="group" aria-label="Change the selected combatants">
          <div class="who_">
            <b>{many}</b>
            {sel.length > 1 && <small>{sel.map(who).join(', ')}</small>}
          </div>
          <input
            ref={amountBox}
            class="num"
            inputMode="numeric"
            aria-label="Amount"
            placeholder="0"
            value={amount}
            onInput={(x) => setAmount(x.currentTarget.value.replace(/\D/g, '').slice(0, 5))}
            onKeyDown={(x) => {
              if (x.key === 'Enter') void hurt('damage');
              if (x.key === 'Escape') x.currentTarget.blur();
            }}
          />
          <button class="hurt" disabled={!ids.length} onClick={() => void hurt('damage')}>
            Damage
          </button>
          <button class="mend" disabled={!ids.length} onClick={() => void hurt('heal')}>
            Heal
          </button>
          <button disabled={!ids.length} onClick={() => void hurt('temp')}>
            Temp HP
          </button>
          <button disabled={!ids.length} onClick={() => setAsk('tag')}>
            Condition
          </button>
          {e.ffa && e.running && sel.some((c) => c.character && !c.out) && (
            <button
              class="kobtn"
              data-tip="They leave the fight and the map with at least 1 hit point, and their place is noted. They can go on watching."
              onClick={() => void act({ do: 'knock-out', ids })}
            >
              Knock out
            </button>
          )}
          {e.tallies?.some((t) => t.each) && (
            <Pop label="Count" disabled={!ids.length}>
              {() => <CountFor {...{ e, sel, act }} />}
            </Pop>
          )}
          <More
            label="More"
            items={
              main
                ? [
                    [
                      main.reaction ? 'Reaction is ready again' : 'Reaction used',
                      () => put({ reaction: !main.reaction }),
                    ],
                    [main.hidden ? 'Show to players' : 'Hide from players', () => put({ hidden: !main.hidden })],
                    [main.showAc ? 'Hide AC from players' : 'Show AC to players', () => put({ showAc: !main.showAc })],
                    [sel.length > 1 ? 'Link initiative' : 'Unlink initiative', link],
                    ['Rename', () => setAsk('rename')],
                    ['Change initiative', () => setAsk('init')],
                    ['Move up', () => void act({ do: 'move', id: main.id, by: -1 })],
                    ['Move down', () => void act({ do: 'move', id: main.id, by: 1 })],
                    [
                      main.side === 'foe' ? 'Make an ally' : 'Make an enemy',
                      () => put({ side: main.side === 'foe' ? 'ally' : 'foe' }),
                    ],
                    ...(e.running
                      ? ([
                          ['Give them the turn', () => void act({ do: 'turn', id: main.id })],
                          main.out && !inReserve(e, main)
                            ? [
                                main.ko ? 'Bring back into the fight' : 'Join the fight',
                                () => void act({ do: 'fight', ids, on: true }),
                              ]
                            : ['Leave the fight, stay on the map', () => void act({ do: 'fight', ids, on: false })],
                          ...(main.out
                            ? []
                            : [
                                ['Knock out: leave the fight and the map', () => void act({ do: 'knock-out', ids })],
                                ['Finished: got there, best place left', () => void act({ do: 'finish', ids })],
                              ]),
                        ] as [string, () => void][])
                      : []),
                    ...(main.block && !main.fixed
                      ? ([
                          [
                            'Ready for another fight: full hit points, powers back',
                            () => void act({ do: 'restore', ids }),
                          ],
                          inReserve(e, main)
                            ? ['Bring in from the reserve', () => void act({ do: 'fight', ids, on: true })]
                            : ['Keep in reserve', () => void act({ do: 'fight', ids, on: false, reserve: true })],
                        ] as [string, () => void][])
                      : []),
                    ['Duplicate', () => void act({ do: 'duplicate', ids })],
                    ['Remove', () => void act({ do: 'remove', ids })],
                  ]
                : []
            }
          />
          {onMap && (
            <button class="iconbtn quiet" aria-label="Select nobody" onClick={() => setPicked([])}>
              <Icon n="close" />
            </button>
          )}
          {sel.length > 1 && Number(amount) > 0 && (
            <fieldset class="halves">
              <legend>Made the save (half damage)</legend>
              {sel.map((c) => (
                <label class="check" key={c.id}>
                  <input
                    type="checkbox"
                    checked={half.includes(c.id)}
                    onChange={() => setHalf(half.includes(c.id) ? half.filter((x) => x !== c.id) : [...half, c.id])}
                  />
                  {who(c)}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      )}

      {!wide && !onMap && sheetOpen && main && !ask && (
        <Dialog wide title={who(main)} onClose={() => setSheetOpen(false)}>
          {detail}
        </Dialog>
      )}
      {ask === 'add' && <Add full={full} act={act} onClose={() => setAsk(null)} />}
      {ask === 'tag' && main && <TagDialog {...{ full, sel, act }} onClose={() => setAsk(null)} />}
      {ask === 'start' && <Start {...{ full, act }} onAdd={() => setAsk('add')} onClose={() => setAsk(null)} />}
      {ask === 'rename' && main && (
        <OneLine
          title={`Rename ${who(main)}`}
          label="Name"
          v={main.alias ?? ''}
          ph={who({ ...main, alias: undefined })}
          hint="Only for this encounter. Leave it empty to use the usual name."
          onClose={() => setAsk(null)}
          save={(alias) => act({ do: 'set', ids: [main.id], put: { alias } })}
        />
      )}
      {ask === 'init' && main && (
        <OneLine
          title={`Initiative: ${main.group ? 'linked group' : who(main)}`}
          label="Initiative"
          number
          v={String(main.initiative ?? '')}
          hint={`Their bonus is ${signed(main.character ? (people[main.character]?.init ?? 0) : main.block ? initOf(main.block) : 0)}.`}
          extra={
            <button
              type="button"
              onClick={() => {
                void act({ do: 'roll-initiative', ids: [main.id] });
                setAsk(null);
              }}
            >
              <Icon n="d20" />
              Roll it
            </button>
          }
          onClose={() => setAsk(null)}
          save={(v) => act({ do: 'initiative', set: { [main.id]: v === '' ? null : Number(v) } })}
        />
      )}
      {ask === 'block' && main?.block && (
        <EditBlock c={main} name={who(main)} edition={e.edition} act={act} onClose={() => setAsk(null)} />
      )}
      {ask === 'invite' && (
        <Invite fight={{ id, shown: full.shown, map: map_ }} onShown={f.again} onClose={() => setAsk(null)} />
      )}
      {ask === 'time' && <TurnTime {...{ full, act }} again={f.again} onClose={() => setAsk(null)} />}
      {ask === 'audience' && <AudienceDialog {...{ e, act }} onClose={() => setAsk(null)} />}
      {ask === 'counters' && <TallyDialog {...{ e, act }} onClose={() => setAsk(null)} />}
      {ask === 'notes' && <About e={e} act={act} onClose={() => setAsk(null)} />}
      {ask === 'log' && (
        <Dialog title="Log" onClose={() => setAsk(null)}>
          <ul class="log">
            {[...e.log, ...full.deeds]
              .sort((a, b) => (a.at < b.at ? 1 : -1))
              .map((l, i) => (
                <li key={i}>
                  {l.text}{' '}
                  <small>{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>
                </li>
              ))}
            {!e.log.length && <li class="soft">Nothing yet.</li>}
          </ul>
        </Dialog>
      )}
      {ask === 'stats' && e.stats && (
        <Dialog title={fallen(e).length ? 'How it ended' : 'How long everyone took'} onClose={() => setAsk(null)}>
          {fallen(e).length > 0 && <Ending e={e} people={people} />}
          <StatsView s={e.stats} />
        </Dialog>
      )}
      {ask === 'keys' && (
        <Dialog title="Keyboard shortcuts" onClose={() => setAsk(null)}>
          <dl class="keys">
            {KEYS.map(([k, t]) => (
              <div key={k}>
                <dt>
                  {k.split(', ').map((x, i) => (
                    <>
                      {i > 0 && ' '}
                      <kbd>{x}</kbd>
                    </>
                  ))}
                </dt>
                <dd>{t}</dd>
              </div>
            ))}
          </dl>
          <p class="soft">These work while you aren’t typing in a box.</p>
        </Dialog>
      )}
      {ask === 'end' && (
        <Confirm
          title="End the fight?"
          yes="End the fight"
          onClose={() => setAsk(null)}
          onYes={async () => {
            if ((await act({ do: 'end' })) && (full.settings.stats !== 'none' || fallen(e).length)) setAsk('stats');
          }}
        >
          <p>
            Initiative and timed conditions are cleared. Hit points stay as they are.
            {e.map && !e.map.off && ' The map stays open, and players can move freely on it again.'}
          </p>
        </Confirm>
      )}
      {ask === 'reset' && <Reset {...{ full, act }} onClose={() => setAsk(null)} />}
      {ask === 'back' && <PutBack e={e} op={(map) => act({ do: 'map', map })} onClose={() => setAsk(null)} />}
      {ask === 'clear' && (
        <Confirm
          title="Remove everyone?"
          yes="Remove everyone"
          onClose={() => setAsk(null)}
          onYes={() => void act({ do: 'clear' })}
        >
          <p>The encounter stays, but empty. You can undo this.</p>
        </Confirm>
      )}
    </div>
  );
}

/** Everyone's place. Those still standing share the best one. */
function Ending({ e, people }: { e: Encounter; people: Record<string, Person> }) {
  const all = fallen(e);
  const [won, out] = [all.filter((c) => c.won), all.filter((c) => !c.won)];
  const row = (c: Combatant) => (
    <li key={c.id}>
      <b>{ordinal(c.ko!)}</b> {nameOf(c, people)}
    </li>
  );
  const up = e.combatants.filter((c) => c.character && !c.ko && !c.out);
  return (
    <ol class="ending">
      {won.map(row)}
      {up.length > 0 && (
        <li>
          <b>{up.length > 1 ? (won.length ? 'Still in it' : 'Still standing') : ordinal(won.length + 1)}</b>{' '}
          {up.map((c) => nameOf(c, people)).join(', ')}
        </li>
      )}
      {out.map(row)}
    </ol>
  );
}
