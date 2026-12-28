/** What a player who is out can still do: choose something for the round, together with the others who are out. */
import { useState } from 'preact/hooks';
import type { SeenAudience, Vote } from '../shared/fight/index.ts';
import { Dialog, Icon } from './ui.tsx';

export function AudiencePick({
  a,
  creatures,
  tell,
  onSquare,
}: {
  a: SeenAudience;
  creatures: { id: string; name: string }[];
  tell: (b: object) => Promise<boolean>;
  /** on the map: the next tap picks the square. Elsewhere there is no map to tap */
  onSquare?: (favor: string, name: string) => void;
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
                    {on !== f.id && (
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
                    )}
                  </div>
                  {f.text && <p>{f.text}</p>}
                  {f.no ? (
                    <p class="soft">{f.no}</p>
                  ) : (
                    f.on === 'square' && !onSquare && <p class="soft">Choose the square on your map.</p>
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
