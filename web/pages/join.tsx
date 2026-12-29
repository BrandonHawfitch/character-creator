/** Joining the game from the DM’s QR code. */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Character } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { type MapAnswer, useMap } from './map.tsx';
import { errorText, Field, go, hue, Note, useApp, useTitle } from '../ui.tsx';

// ---------------------------------------------------------------- joining

/** Where a scanned QR code leads. */
export function JoinPage({ code }: { code: string }) {
  const { me, campaign, enter } = useApp();
  const [at, setAt] = useState<{ id: string } | { error: string } | null>(null);
  const f = useMap();
  useTitle('Join the game');
  useEffect(() => {
    sessionStorage.setItem('join', code);
    // the code says which campaign
    api<{ id: string }>('POST', 'campaigns/join', { code }).then(
      async (r) => {
        if (r.id !== campaign) await enter(r.id);
        setAt(r);
      },
      (e) => setAt({ error: errorText(e) }),
    );
  }, [code]);
  const r = f.v;
  const inside = !!r && r.fight && r.here.length > 0;
  useEffect(() => {
    if (inside) go('#/map');
  }, [inside]);
  if (at && 'error' in at)
    return (
      <div class="stack">
        <h1>Join the game</h1>
        <Note bad>{at.error}</Note>
      </div>
    );
  if (!at || at.id !== campaign) return <p>Loading…</p>;
  if (me.role === 'dm')
    return (
      <div class="stack">
        <h1>Join the game</h1>
        <Note>
          This link is for your players. You’re signed in as a DM, so you already see everything on the{' '}
          <a href="#/dm">DM screen</a>.
        </Note>
      </div>
    );
  if (!r) return f.error ? <Note bad>{errorText(f.error)}</Note> : <p>Loading…</p>;
  if (!r.fight)
    return (
      <div class="stack">
        <h1>Join the game</h1>
        <div class="panel stack tight">
          <h2>You’re early</h2>
          <p>The DM hasn’t opened the game yet. Keep this page open: it moves on by itself.</p>
        </div>
      </div>
    );
  return (
    <Join
      code={code}
      r={r}
      done={(x) => {
        f.set(x);
        go('#/map');
      }}
    />
  );
}

export function Join({ code, r, done }: { code: string; r: MapAnswer; done: (r: MapAnswer) => void }) {
  const { me, campaign, enter } = useApp();
  const [list, setList] = useState<Character[] | null>(null);
  const [typed, setTyped] = useState(code);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Character[]>('GET', 'characters').then(
      (l) => setList(l.filter((c) => c.ownerId === me.id)),
      (e) => setError(errorText(e)),
    );
  }, []);
  const ready = list?.filter((c) => c.edition === r.edition && c.build.done) ?? [];
  const join = async (c: Character) => {
    setBusy(true);
    setError('');
    try {
      if (!code) {
        const { id } = await api('POST', 'campaigns/join', { code: typed.trim() });
        if (id !== campaign) {
          await enter(id);
          return go(`#/join/${typed.trim()}`);
        }
      }
      const got = await api<MapAnswer>('POST', 'table', { do: 'join', code: typed.trim(), character: c.id });
      sessionStorage.setItem('join', typed.trim());
      done(got);
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 403) {
        sessionStorage.removeItem('join');
        setTyped('');
      }
    }
    setBusy(false);
  };
  let body: ComponentChildren;
  if (!list) body = !error && <p>Loading…</p>;
  else if (!ready.length)
    body = (
      <>
        <p>
          This game uses the <b>{r.edition} rules</b>, and you don’t have a finished {r.edition} character yet.
          {list.some((c) => c.edition !== r.edition) && ' Characters made for the other rules can’t join.'}
        </p>
        {me.rules && me.rules !== r.edition && (
          <Note>
            You chose to see only the {me.rules} rules. Switch to both in your <a href="#/profile">settings</a> first.
          </Note>
        )}
        <a class="btn primary" href="#/">
          Make a character
        </a>
        <p class="soft">Then come back with the Map tab at the top.</p>
      </>
    );
  else
    body = (
      <>
        {!code && (
          <Field label="Code from the DM" hint="Six letters and numbers under the QR code.">
            <input
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={6}
              value={typed}
              onInput={(e) => setTyped(e.currentTarget.value.toUpperCase())}
            />
          </Field>
        )}
        <h2>Who are you playing?</h2>
        <div class="joinlist">
          {ready.map((c) => (
            <button
              key={c.id}
              style={hue(c.build.levels[0]?.class)}
              disabled={busy || typed.trim().length < 6}
              onClick={() => void join(c)}
            >
              <b>{c.name || 'Unnamed'}</b>
              <small>Level {c.build.levels.length}</small>
            </button>
          ))}
        </div>
      </>
    );
  return (
    <div class="stack">
      <h1>Join the game</h1>
      <div class="panel stack tight" style={{ justifyItems: 'start' }}>
        {error && <Note bad>{error}</Note>}
        {body}
      </div>
    </div>
  );
}
