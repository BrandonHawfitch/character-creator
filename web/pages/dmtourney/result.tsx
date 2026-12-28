/** Entering who came where. */
import { useEffect, useState } from 'preact/hooks';
import type { Encounter, Person } from '../../../shared/fight/index.ts';
import { byTeams, placeOf, pointsFor, type Tourney, type Trial } from '../../../shared/tourney.ts';
import { api } from '../../api.ts';

import { plus, type Send } from '../tourney.tsx';
import { errorText, Field, useApp } from '../../ui.tsx';
import { ordinal } from '../../../shared/util.ts';

interface FightRow {
  id: string;
  name: string;
}

export function ResultForm({ s, t, act }: { s: Tourney; t: Trial; act: Send }) {
  const { say } = useApp();
  const teams = byTeams(t);
  const list: { id: string; name: string }[] = teams ? (t.sides ?? []) : s.folk;
  const [at, setAt] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      list.flatMap((x) => {
        const p = placeOf(t, x.id);
        return Number.isFinite(p) ? [[x.id, p]] : [];
      }),
    ),
  );
  const [mvp, setMvp] = useState<string[]>(t.result?.mvp ?? []);
  const [crowd, setCrowd] = useState<string[]>(t.result?.crowd ?? []);
  const usual = (teams ? [s.rules.team] : s.rules.places).join(', ');
  const [points, setPoints] = useState(t.result?.points?.join(', ') ?? '');
  const [fights, setFights] = useState<FightRow[]>([]);
  const [open, setOpen] = useState(!t.result);
  const [full, setFull] = useState<{ e: Encounter; people: Record<string, Person> } | null>(null);
  useEffect(() => {
    if (open && !teams)
      api<FightRow[]>('GET', 'fights').then(
        (l) => setFights(l),
        () => undefined,
      );
  }, [open]);
  const places = [...new Set(Object.values(at))]
    .sort((a, b) => a - b)
    .map((p) => list.filter((x) => at[x.id] === p).map((x) => x.id));
  /** Highest first; equal numbers share a place. */
  const rank = (l: { id: string; n: number }[]) =>
    setAt(Object.fromEntries(l.map((x) => [x.id, 1 + l.filter((y) => y.n > x.n).length])));
  const pick = async (id: string) => {
    setFull(null);
    if (!id) return;
    try {
      setFull(await api('GET', `fights/${id}`));
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const from = (by: string) => {
    const c = full!.e.combatants.filter((x) => x.character && s.folk.some((y) => y.id === x.character));
    if (!c.length) {
      say('Nobody from the tournament is in that fight.', true);
      return;
    }
    // whoever finished comes first, then whoever is still standing, then whoever fell last
    rank(
      c.map((x) => ({
        id: x.character!,
        n:
          by === 'out'
            ? x.ko
              ? (x.won ? 1000 : 0) - x.ko
              : 0
            : (x.counts?.[by] ?? full!.e.tallies?.find((y) => y.id === by)?.from ?? 0),
      })),
    );
  };
  if (!open && t.result)
    return (
      <>
        <ol class="places">
          {t.result.places.map((g, i) => (
            <li key={i}>
              <b>{ordinal(placeOf(t, g[0]))}</b>
              <span class="grow">{g.map((x) => list.find((y) => y.id === x)?.name ?? 'someone').join(', ')}</span>
              <span>{plus(pointsFor(t, s.rules)[placeOf(t, g[0]) - 1] ?? 0)}</span>
            </li>
          ))}
        </ol>
        <div class="row">
          <button onClick={() => setOpen(true)}>Correct it</button>
          <button
            data-tip="Bets are open to change again, and the points are taken back"
            onClick={() => void act({ do: 'result-off', trial: t.id })}
          >
            Take it back
          </button>
        </div>
      </>
    );
  const toggle = (l: string[], set: (x: string[]) => void, id: string) =>
    set(l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  const custom = points.trim()
    ? points
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number)
    : undefined;
  const bad = !!custom?.some((x) => !Number.isInteger(x) || x < 0 || x > 1000);
  return (
    <div class="stack tight">
      {!teams && fights.length > 0 && (
        <div class="row">
          <select
            class="grow"
            style={{ width: 'auto' }}
            aria-label="Fill in from a fight"
            onChange={(e) => void pick(e.currentTarget.value)}
          >
            <option value="">Fill in from a fight…</option>
            {fights.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {full && (
            <>
              <button onClick={() => from('out')}>Last one standing</button>
              {full.e.tallies
                ?.filter((x) => x.each)
                .map((x) => (
                  <button key={x.id} onClick={() => from(x.id)}>
                    Most {x.name}
                  </button>
                ))}
              {full.e.map?.things?.some((x) => x.by && x.worth) && (
                <button
                  onClick={() =>
                    rank(
                      full.e.combatants
                        .filter((c) => c.character && s.folk.some((y) => y.id === c.character))
                        .map((c) => ({
                          id: c.character!,
                          n: full.e.map!.things!.reduce((n, x) => n + (x.by === c.id ? (x.worth ?? 0) : 0), 0),
                        })),
                    )
                  }
                >
                  Most carried
                </button>
              )}
            </>
          )}
        </div>
      )}
      {[...list]
        .sort((a, b) => (at[a.id] ?? 99) - (at[b.id] ?? 99) || a.name.localeCompare(b.name))
        .map((x) => (
          <div class="row between nowrap" key={x.id}>
            <span>{x.name}</span>
            <select
              style={{ width: 'auto' }}
              aria-label={`Place of ${x.name}`}
              value={at[x.id] ?? ''}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                setAt((was) => {
                  const { [x.id]: _, ...rest } = was;
                  return v ? { ...rest, [x.id]: v } : rest;
                });
              }}
            >
              <option value="">No place</option>
              {list.map((_, i) => (
                <option key={i} value={i + 1}>
                  {ordinal(i + 1)}
                </option>
              ))}
            </select>
          </div>
        ))}
      <small>
        Give two the same place for a tie. {teams ? '' : 'Wagers between two players need both of their places.'}
      </small>
      <Field
        label="Points by place"
        hint={
          bad
            ? 'Whole numbers, such as 5, 3, 1'
            : `Leave empty for the usual ${usual}${teams ? ' for each member of the winning team' : ''}`
        }
      >
        <input value={points} placeholder={usual} onInput={(e) => setPoints(e.currentTarget.value)} />
      </Field>
      <details class="fold">
        <summary>MVP and crowd favorite{mvp.length + crowd.length > 0 && ` (${mvp.length + crowd.length})`}</summary>
        {(
          [
            ['Most valuable player', s.rules.mvp, mvp, setMvp],
            ['Crowd favorite', s.rules.crowd, crowd, setCrowd],
          ] as const
        ).map(([n, p, l, set]) => (
          <div key={n} class="stack tight">
            <b>
              {n}: {plus(p)}
            </b>
            <div class="row">
              {s.folk.map((x) => (
                <button key={x.id} aria-pressed={l.includes(x.id)} onClick={() => toggle(l, set, x.id)}>
                  {x.name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </details>
      <div class="row">
        <button
          class="primary"
          disabled={!places.length || bad}
          onClick={() =>
            void act({
              do: 'result',
              trial: t.id,
              result: { places, mvp, crowd, ...(custom ? { points: custom } : {}) },
            }).then((ok) => {
              if (ok) say('Points are given, and all bets are settled.');
            })
          }
        >
          {t.result ? 'Save the correction' : 'Save, and settle all bets'}
        </button>
        {t.result && <button onClick={() => setOpen(false)}>Cancel</button>}
      </div>
    </div>
  );
}
