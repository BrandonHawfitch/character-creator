/** What a player who is out can still do: choose something for the round, together with the others who are out. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { SeenAudience, Vote } from '../shared/fight/index.ts';
import { useTable } from './live.ts';
import { useTell } from './pages/table.tsx';
import { Dialog, Icon, useApp } from './ui.tsx';

/** What someone set out to choose a square for before they opened the map. */
let aim: { favor: string; name: string } | undefined;
const aimAt = (favor: string, name: string) => {
  aim = { favor, name };
};
export const takeAim = () => {
  const x = aim;
  aim = undefined;
  return x;
};

/** A round's choice, sliding in wherever a player who is out happens to be. It comes back each round until they choose. */
export function useAudienceCall(page?: string): ComponentChildren {
  const { me } = useApp();
  const t = useTable(me.role !== 'dm' || page !== 'dm');
  const send = useTell(t.again);
  const [away, setAway] = useState('');
  const v = t.v;
  const a = v?.audience;
  const mine = v?.fallen.filter((f) => f.mine) ?? [];
  if (!v?.out || !v.running || !a || !mine.length || page === 'map') return null;
  const key = `${mine.map((f) => f.id).join()} ${a.later ? 'later' : ''}${v.round ?? v.favor?.round ?? ''}`;
  if (a.mine || away === key) return null;
  return (
    <section class="postcard" key={key} role="region" aria-label="You can still take part">
      <header>
        <h2>
          <Icon n="eye" />
          You can still take part
        </h2>
      </header>
      <div class="postcardin stack tight">
        <p role="status">
          {mine.length > 1 ? 'Your characters are' : `${mine[0].name} is`} out of the fight, but you’re in the audience
          now. Each round, the audience chooses something that happens.
        </p>
        <AudiencePick a={a} creatures={v.combatants.filter((c) => !c.mine)} tell={send} map={v.map} />
      </div>
      <div class="row end">
        <button onClick={() => setAway(key)}>Not this round</button>
      </div>
    </section>
  );
}

export function AudiencePick({
  a,
  creatures,
  tell,
  onSquare,
  map,
}: {
  a: SeenAudience;
  creatures: { id: string; name: string }[];
  tell: (b: object) => Promise<boolean>;
  /** on the map: the next tap picks the square. Elsewhere there is no map to tap */
  onSquare?: (favor: string, name: string) => void;
  /** there is a map to choose a square on */ map?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState('');
  const mine = a.favors.find((f) => f.id === a.mine?.favor);
  const vote = async (v: Vote | null) => {
    if (await tell({ do: 'vote', vote: v })) {
      setOpen(false);
      setOn('');
    }
  };
  const mineOn = a.votes.find((v) => v.mine)?.on;
  return (
    <div class="audpick">
      <span class="grow">
        {mine ? (
          <>
            You chose <b>{mine.name}</b>
            {mineOn && ` for ${mineOn}`}
            {a.later && ', for next round'}
          </>
        ) : (
          <>{a.later ? 'Choose something for next round.' : 'Choose what happens this round.'}</>
        )}
      </span>
      <button class={mine ? '' : 'primary'} onClick={() => setOpen(true)}>
        {mine ? 'Change' : 'Take part'}
      </button>
      {open && (
        <Dialog title="From the audience" onClose={() => setOpen(false)}>
          <div class="stack">
            <p>Everyone who is out chooses, and the most wanted happens. Talk it over.</p>
            <ul class="favors">
              {a.favors.map((f) => (
                <li key={f.id} class={f.id === mine?.id ? 'on' : ''}>
                  <div class="row between nowrap">
                    <b class="grow">{f.name}</b>
                    {f.on === 'square' && !onSquare && !f.no && map ? (
                      <a class="btn" href="#/map" onClick={() => aimAt(f.id, f.name)}>
                        On the map
                      </a>
                    ) : (
                      on !== f.id && (
                        <button
                          disabled={!!f.no || (f.on === 'square' && !onSquare)}
                          aria-label={`Choose ${f.name}`}
                          onClick={() => {
                            if (f.on === 'who') setOn(f.id);
                            else if (f.on === 'square') {
                              setOpen(false);
                              onSquare!(f.id, f.name);
                            } else void vote({ favor: f.id });
                          }}
                        >
                          Choose
                        </button>
                      )
                    )}
                  </div>
                  {f.text && <p>{f.text}</p>}
                  {f.no ? (
                    <p class="soft">{f.no}</p>
                  ) : (
                    f.on === 'square' && !onSquare && !map && <p class="soft">The DM isn’t showing a map right now.</p>
                  )}
                  {on === f.id && (
                    <div class="row" role="group" aria-label="For whom?">
                      <span>For whom?</span>
                      {creatures.map((c) => (
                        <button key={c.id} onClick={() => void vote({ favor: f.id, who: c.id })}>
                          {c.name}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {a.votes.length > 0 && (
              <section>
                <h3>So far</h3>
                <ul class="plainlist">
                  {a.votes.map((v) => (
                    <li key={v.name}>
                      <Icon n="eye" /> <b>{v.mine ? 'You' : v.name}</b>: {v.favor}
                      {v.on && ` for ${v.on}`}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {mine && (
              <div>
                <button onClick={() => void vote(null)}>Take my choice back</button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
