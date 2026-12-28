/** What is on the table, as phones and the big screen show it. */
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { api, ApiError } from '../api.ts';
import { asThem } from '../as.ts';
import { Board, type BoardApi } from '../board.tsx';
import { connect, type SeenTable, useFresh, usePings } from '../live.ts';
import { StatsView } from './fight/parts.tsx';
import { type MapAnswer, MapButtons, sceneOf, useMap, useTiles } from './map.tsx';
import { Order, PartyBoard } from './table.tsx';
import { TourneyBoard } from './tourney.tsx';
import { ScreenPosts } from '../posts.tsx';
import { Effects, SceneView, useStage, Weather } from '../stage.tsx';
import { errorText, Note } from '../ui.tsx';

/** The table filling a whole screen: on a TV by its link, or in the DM's preview. */
export function ScreenPage({ token }: { token?: string }) {
  useEffect(() => connect(token ? `/api/screen/${token}/live` : '/api/live', true), [token]);
  return <Shown big from={token ? `screen/${token}` : 'shown'} />;
}

/** What the DM has put on the table. One and the same everywhere; only the layout differs between a big screen and a page of the app. */
export function Shown({ from, big }: { from: string; big?: boolean }) {
  const t = useFresh<SeenTable>(
    () => api('GET', from),
    (w) => w === 'table',
    from,
  );
  const m = useMap(from);
  const st = useStage(`${from}/stage`);
  if (big) document.title = 'Table';
  const pic = (id: string) => asThem(`/api/${from}/scene/${id}`);
  if (t.error instanceof ApiError && t.error.status === 404)
    return (
      <main class="gate">
        <Note bad>{t.error.message}</Note>
      </main>
    );
  const g = st.v;
  const v = t.v;
  const map = v?.map && m.v?.map ? m.v : undefined;
  const mode = g?.mode ?? 'auto';
  // the map alone when that was asked for, and while exploring, when there is no turn order
  const on =
    !g || (v === undefined && mode !== 'scene' && mode !== 'party' && mode !== 'tourney' && mode !== 'blank')
      ? 'loading'
      : mode === 'blank'
        ? 'blank'
        : g.scene
          ? 'scene'
          : mode === 'party'
            ? 'party'
            : mode === 'tourney'
              ? 'tourney'
              : !v
                ? 'nothing'
                : mode === 'map'
                  ? map
                    ? 'map'
                    : 'nomap'
                  : map && mode !== 'order'
                    ? v.exploring
                      ? 'map'
                      : 'both'
                    : 'order';
  const words = {
    loading: t.error ? errorText(t.error) : 'Loading…',
    nothing: 'Nothing is on the table right now.',
    nomap: 'The map appears here when the DM opens one.',
  } as Record<string, string>;
  const extra = (
    <>
      <ScreenPosts from={from} app={!big} />
      {g && <Weather mood={g.mood} />}
      <Effects />
    </>
  );
  const stats = v?.stats && !v.running && (
    <section class="panel stack tight">
      <StatsView s={v.stats} />
    </section>
  );
  if (!big)
    return (
      <div class="stack">
        {extra}
        {words[on] ? (
          <div class="panel">
            <p>{words[on]}</p>
          </div>
        ) : on === 'blank' ? (
          <div class="panel dark_">
            <p>The table is dark right now.</p>
          </div>
        ) : on === 'scene' ? (
          <div class="panel">
            <SceneView s={g!.scene!} pic={pic} />
          </div>
        ) : on === 'tourney' ? (
          <div class="panel">
            <TourneyBoard from={from} />
          </div>
        ) : on === 'party' ? (
          <>
            <h2>The party</h2>
            <PartyBoard list={g!.party ?? []} />
          </>
        ) : (
          <>
            {on !== 'order' && (
              <div class="tablemap">
                <ScreenMap r={map!} from={from} />
              </div>
            )}
            {on !== 'map' && (
              <>
                <Order v={v!} plain={v!.exploring} />
                {stats}
              </>
            )}
          </>
        )}
      </div>
    );
  if (words[on])
    return (
      <main class="gate">
        {extra}
        <h1>Loreforge</h1>
        <p>{on === 'nothing' ? 'Waiting for the DM.' : words[on]}</p>
      </main>
    );
  if (on === 'blank')
    return (
      <main class="blankscreen" aria-label="Nothing on the screen">
        {extra}
      </main>
    );
  if (on === 'scene')
    return (
      <main class="stagescreen">
        {extra}
        <SceneView big s={g!.scene!} pic={pic} />
      </main>
    );
  if (on === 'tourney')
    return (
      <main class="screen">
        {extra}
        <div>
          <TourneyBoard big from={from} />
        </div>
      </main>
    );
  if (on === 'party')
    return (
      <main class="screen">
        {extra}
        <div>
          <h1>The party</h1>
          <PartyBoard big list={g!.party ?? []} />
        </div>
      </main>
    );
  if (on === 'map')
    return (
      <main class="screen maponly">
        {extra}
        <ScreenMap r={map!} from={from} />
      </main>
    );
  if (on === 'both')
    return (
      <main class="screen withmap">
        {extra}
        <ScreenMap r={map!} from={from} />
        <div>
          <Order v={v!} />
        </div>
      </main>
    );
  const now = v!.running && !v!.between ? v!.combatants.find((c) => c.active) : undefined;
  return (
    <main class="screen">
      {extra}
      {now?.image && (
        <div class="portrait" key={now.id}>
          <img src={now.image} alt="" />
        </div>
      )}
      <div>
        {!v!.running && <h1>{v!.name}</h1>}
        <Order v={v!} big plain={v!.exploring} />
        {stats}
      </div>
    </main>
  );
}

function ScreenMap({ r, from }: { r: MapAnswer; from: string }) {
  const v = r.map!;
  const board = useRef<BoardApi>(null);
  const { tiles, tick } = useTiles(v, from);
  const scene = useMemo(() => sceneOf(v), [v]);
  const pings = usePings();
  useEffect(() => {
    board.current?.fit();
  }, [v.cols, v.rows]);
  return (
    <Board
      ref={board}
      scene={scene}
      marks={{ pings }}
      tiles={tiles}
      tick={tick}
      faces={`${from}/pic`}
      label={`Battle map. In view: ${v.tokens.map((k) => k.name).join(', ') || 'nobody'}.`}
    >
      <MapButtons board={board} />
      {/^0*$/.test(v.squares) && (
        <p class="mapsays">
          <span class="says_">The table shows only what everybody can see, and right now that’s nothing.</span>
        </p>
      )}
    </Board>
  );
}
