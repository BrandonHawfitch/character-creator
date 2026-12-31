// in this order: later ones may change earlier ones
import './styles/base.css';
import './styles/home.css';
import './styles/builder.css';
import './styles/sheet.css';
import './styles/items.css';
import './styles/play.css';
import './styles/library.css';
import './styles/dm.css';
import './styles/table.css';
import './styles/map.css';
import './styles/posts.css';
import './styles/stage.css';
import './styles/contest.css';
import './styles/handbook.css';
import { Component, render, type ComponentChildren, type ComponentType } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { api, contentChanged, flushAll, forget, heard, type AppState } from './api.ts';
import { useAudienceCall } from './audience.tsx';
import { AS, campaign, PLAYING, playUrl, setCampaign } from './as.ts';
import { connect, useFresh, useNews } from './live.ts';
import { DmPage } from './pages/dm.tsx';
import { ScreenPage } from './pages/screen.tsx';
import { TablePage } from './pages/table.tsx';
import { ShowingBar } from './stage.tsx';
import { useCall } from './pages/tourney.tsx';
import { InboxButton, InboxPage, PostBar, PostsProvider } from './posts.tsx';
import { HandbookPage, isNew } from './pages/handbook.tsx';
import { JoinPage } from './pages/join.tsx';
import { MapPage } from './pages/map.tsx';
import { freshMarks } from '../shared/craft.ts';
import type { Step } from './choices.tsx';
import {
  AppContext,
  CharContext,
  Dialog,
  errorText,
  hue,
  Icon,
  modeFor,
  Note,
  rollD20,
  rollDice,
  useApp,
  type AppCtx,
  type Roll,
} from './ui.tsx';
import { Builder } from './pages/build.tsx';
import { CampaignsPage, CampaignSwitch } from './pages/campaigns.tsx';
import { Gate } from './pages/gate.tsx';
import { Home } from './pages/home.tsx';
import { LevelPage } from './pages/level.tsx';
import { Library } from './pages/library/index.tsx';
import { Workshop } from './pages/workshop.tsx';
import { CreaturePage } from './pages/creature.tsx';
import { useCharacter } from './character.ts';
import { useReminder } from './remind.tsx';
import { setTipRules, TipLayer } from './tips.tsx';
import { Settings } from './pages/settings.tsx';
import { noteSlip } from './about.tsx';
import { Pop } from './menu.tsx';
import { Tour, type TourName, tourOf } from './tour.tsx';
import { SheetPage, TABS, type Tab } from './pages/sheet.tsx';

const theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
document.documentElement.dataset.theme = theme;

const useRoute = () => {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [r, set] = useState(read);
  useEffect(() => {
    const f = () => set(read());
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return r;
};
type Toast = { id: number; text?: string; bad?: boolean; roll?: Roll; href?: string; link?: string };

/** Whatever slides in from the DM or the tournament. */
function Calls({ page, view, sub }: { page?: string; view?: string; sub?: string }) {
  const call = useCall(page, view);
  const aud = useAudienceCall(page);
  const tip = useReminder(page, view, sub);
  return (
    <>
      <PostBar page={page} other={aud ?? call ?? tip.card} />
      {tip.more}
    </>
  );
}
/** Players see the way to the handbook once there is something in it for them. */
function HandbookLink({ on, dm }: { on: boolean; dm: boolean }) {
  const f = useFresh<{ id: string; at: number }[]>(
    () => api('GET', 'handbook/titles'),
    (w) => w === 'handbook',
  );
  if (!dm && !f.v?.length && !on) return null;
  const fresh = !dm && !on && f.v?.some(isNew);
  return (
    <a href="#/handbook" aria-current={on ? 'page' : undefined}>
      Handbook
      {fresh && <i class="dot_" role="img" aria-label="something new" />}
    </a>
  );
}
/** A page that is only fetched when someone opens it. */
function Later({
  load,
  path,
}: {
  load: () => Promise<{ default: ComponentType<{ path: string[] }> }>;
  path: string[];
}) {
  const [Page, setPage] = useState<ComponentType<{ path: string[] }>>();
  const [error, setError] = useState('');
  useEffect(() => {
    load().then(
      (m) => setPage(() => m.default),
      () => setError('This page couldn’t be loaded. Refresh to try again.'),
    );
  }, []);
  return error ? <Note bad>{error}</Note> : Page ? <Page path={path} /> : <p>Loading…</p>;
}
function HelpMenu({ tour, start }: { tour?: TourName; start: (t: TourName) => void }) {
  return (
    <div class="helpbtn">
      <Pop label={<Icon n="ask" />} name="Help" tip="Help with this page" class="cmenu">
        {(close) => (
          <>
            {tour && (
              <button
                class="quiet"
                onClick={() => {
                  close();
                  start(tour);
                }}
              >
                Show me around
              </button>
            )}
            <a class="btn quiet" href="#/guide" onClick={close}>
              Guide
            </a>
            <a class="btn quiet" href="#/profile/about" onClick={close}>
              About and version
            </a>
          </>
        )}
      </Pop>
    </div>
  );
}
function UserMenu({ dark, flip, here }: { dark: boolean; flip: () => void; here: boolean }) {
  const { me, reload } = useApp();
  return (
    <div class="userbtn">
      <Pop
        name={`${me.name}: settings and profile`}
        label={
          <>
            <span class="sigil tiny" style={{ '--c': me.color } as any} aria-hidden="true">
              {me.name[0].toUpperCase()}
            </span>
            <span class="cname">{me.name}</span>
          </>
        }
        class="cmenu"
      >
        {(close) => (
          <>
            <a class="btn quiet" href="#/profile" aria-current={here ? 'page' : undefined} onClick={close}>
              <Icon n="gear" />
              Settings
            </a>
            {me.role === 'dm' && (
              <a
                class="btn quiet"
                href={playUrl(me.id, '#/map')}
                target="loreforge-play"
                onClick={close}
                data-tip="Opens a second tab that works like a player's device, for your own characters"
              >
                <Icon n="d20" />
                Play my character
              </a>
            )}
            <a class="btn quiet" href="#/campaigns" onClick={close}>
              <Icon n="book" />
              Campaigns
            </a>
            <button
              class="quiet"
              onClick={() => {
                close();
                flip();
              }}
            >
              <Icon n="theme" />
              {dark ? 'Light theme' : 'Dark theme'}
            </button>
            <button
              class="quiet"
              onClick={async () => {
                await flushAll();
                await api('POST', 'logout', {});
                forget();
                location.hash = '#/';
                await reload();
              }}
            >
              <Icon n="abilities" />
              Switch profile
            </button>
          </>
        )}
      </Pop>
    </div>
  );
}
/** In the tab where a DM plays a character. */
const BackToDm = () => (
  <a
    class="btn todm"
    href="/#/dm"
    data-tip="This tab is your own player's view: what a player sees and may do. Your DM screen is still open in its own tab."
  >
    <Icon n="undo" />
    DM screen
  </a>
);
function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mode, setMode] = useState<AppCtx['mode']>('normal');
  const [dark, setDark] = useState(theme === 'dark');
  const [tour, setTour] = useState<TourName | null>(null);
  const n = useRef(0);
  const route = useRoute();
  // a new page starts at the top; switching tabs beside the fixed column on a wide screen doesn't jump
  const place = `${route[0] ?? ''}/${route[1] ?? ''}/${route[0] === 'handbook' || route[0] === 'guide' ? '' : TABS.includes((route[2] ?? 'play') as Tab) && matchMedia('(min-width: 960px)').matches ? '' : (route[2] ?? '')}`;
  useEffect(() => {
    scrollTo(0, 0);
  }, [place]);
  const reload = useCallback(async () => {
    try {
      const next = await api<AppState>('GET', 'state');
      // the server says which campaign it is, when the one asked for is gone or none was named
      // someone in no campaign at all leaves it open, so the first one a DM adds them to opens by itself
      const at = next.campaign ?? (next.campaigns.some((c) => c.role) ? 'none' : '');
      if (next.me && at !== campaign()) {
        setCampaign(at);
        forget();
      }
      setState((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, []);
  const toast = (t: Omit<Toast, 'id'>, ms: number) => {
    const id = ++n.current;
    setToasts((l) => [...l.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), ms);
  };
  // what a message leads to is open now, so the message can go
  useEffect(() => {
    const here = (t: Toast) => !!t.href && (t.href === location.hash || location.hash.startsWith(`${t.href}/`));
    setToasts((l) => (l.some(here) ? l.filter((t) => !here(t)) : l));
  }, [route]);
  const flip = () => {
    const t = dark ? 'light' : 'dark';
    setDark(!dark);
    localStorage.setItem('theme', t);
    document.documentElement.dataset.theme = t;
  };
  const meId = state?.me?.id;
  const screen = (route[0] === 'screen' && !!route[1]) || route[0] === 'shown';
  // what the server sends depends on who is asking, so a change of profile starts afresh
  useEffect(() => {
    if (screen || !meId) return;
    contentChanged();
    return connect('/api/live');
  }, [meId, state?.me?.role, state?.campaign, screen]);
  useNews((what, d) => {
    // someone joined, left or was renamed; hello also comes after a gap
    if (what === 'people' || what === 'hello') void reload();
    if (what === 'character') heard(d.id, d.rev);
    else if (what === 'hello') heard(undefined);
    else if (what === 'creature')
      toast(
        d.n
          ? { text: `You play ${d.name} and ${d.n} more now.`, href: '#/table', link: 'See them' }
          : { text: `You play ${d.name} now.`, href: `#/creature/${d.id}`, link: 'Open it' },
        15000,
      );
    else if (what === 'rest' && !location.hash.startsWith(`#/c/${d.id}`))
      toast(
        {
          text: `${d.name} finished a ${d.long ? 'long' : 'short'} rest.`,
          href: `#/c/${d.id}`,
          link: 'See what came back',
        },
        15000,
      );
    else if (what === 'summon' && !(d.id && location.hash.startsWith(`#/dm/fight/${d.id}`))) {
      const all = `${d.what}${(d.n ?? 1) > 1 ? ` × ${d.n}` : ''}`;
      toast(
        {
          text: d.loose
            ? `${d.what} turned on ${d.name}. It is yours to play now.`
            : `${d.name} cast ${d.spell}${d.what === d.spell ? '' : `: ${all}`}.${d.id ? '' : ' You can add it once they’re in an encounter.'}`,
          ...(d.id ? { href: `#/dm/fight/${d.id}`, link: d.loose ? 'Open it' : 'Add it' } : {}),
        },
        20000,
      );
    }
  });
  if (screen) return <ScreenPage token={route[0] === 'shown' ? undefined : route[1]} />;
  if (!state)
    return (
      <main class="gate">
        {error ? (
          <>
            <Note bad>{error}</Note>
            <button onClick={() => void reload()}>Try again</button>
          </>
        ) : (
          <p>Loading…</p>
        )}
      </main>
    );
  setTipRules(state.me?.rules);
  if (!state.me)
    return (
      <Gate state={state} reload={reload} code={route[0] === 'join' ? (route[1] ?? '').toUpperCase() : undefined} />
    );
  const ctx: AppCtx = {
    me: state.me,
    profiles: state.profiles,
    reload,
    campaigns: state.campaigns,
    campaign: state.campaign,
    mayRun: state.mayRun,
    enter: async (id, home) => {
      await flushAll();
      setCampaign(id);
      forget();
      await reload();
      if (home) location.hash = '#/';
    },
    mode,
    setMode,
    say: (text, bad) => toast({ text, bad }, bad ? 7000 : 4000),
    roll: (stat, label, crit) => {
      const r = rollD20(stat.value, label, modeFor(mode, stat), stat.dice, crit);
      setMode('normal');
      toast({ roll: r }, 9000);
      return r;
    },
    dice: (expr, label, crit) => {
      const r = rollDice(expr, label, crit);
      toast({ roll: r }, 9000);
      return r;
    },
  };
  const [a, id, sub, step] = route;
  const page =
    a === 'c' && id ? (
      <CharacterPage key={id} id={id} view={sub} step={step} />
    ) : a === 'library' ? (
      <Library path={route.slice(1)} />
    ) : a === 'import' ? (
      <Workshop path={['import']} />
    ) : a === 'workshop' ? (
      <Workshop path={route.slice(1)} />
    ) : a === 'dm' ? (
      <DmPage path={route.slice(1)} />
    ) : a === 'table' ? (
      <TablePage view={id} />
    ) : a === 'creature' && id ? (
      <CreaturePage key={id} id={id} />
    ) : a === 'map' ? (
      <MapPage />
    ) : a === 'handbook' ? (
      <HandbookPage path={route.slice(1)} />
    ) : a === 'inbox' && state.me.role !== 'dm' ? (
      <InboxPage />
    ) : a === 'join' && id ? (
      <JoinPage code={id.toUpperCase()} />
    ) : a === 'campaigns' ? (
      <CampaignsPage path={route.slice(1)} />
    ) : a === 'guide' ? (
      <Later load={() => import('./pages/guide.tsx')} path={route.slice(1)} />
    ) : a === 'profile' ? (
      <Settings dark={dark} flip={flip} about={id === 'about'} />
    ) : (
      <Home tour={() => setTour('start')} />
    );
  const nav = (h: string, t: string, on: boolean) => (
    <a href={h} aria-current={on ? 'page' : undefined}>
      {t}
    </a>
  );
  return (
    <AppContext.Provider value={ctx}>
      <PostsProvider key={`${state.me.id} ${state.me.role} ${state.campaign}`}>
        <header class="top">
          <a class="brand" href="#/">
            <Icon n="d20" />
            Loreforge
          </a>
          {!AS && !PLAYING && <CampaignSwitch />}
          <nav aria-label="Main">
            {nav('#/', 'Characters', !a || a === 'c')}
            {state.me.role === 'dm' ? (
              <>
                {nav('#/dm', 'DM screen', a === 'dm' || a === 'table')}
                {nav('#/workshop', 'Workshop', a === 'workshop' || a === 'import')}
              </>
            ) : (
              state.campaign && (
                <>
                  {nav('#/table', 'Table', a === 'table')}
                  {nav('#/map', 'Map', a === 'map' || a === 'join')}
                </>
              )
            )}
            {state.campaign && <HandbookLink on={a === 'handbook'} dm={state.me.role === 'dm'} />}
            {nav('#/library', 'Library', a === 'library')}
          </nav>
          <InboxButton />
          <HelpMenu tour={tourOf(route, state.me.role === 'dm')} start={setTour} />
          {AS ? (
            <b>{state.me.name}</b>
          ) : PLAYING ? (
            <BackToDm />
          ) : (
            <UserMenu dark={dark} flip={flip} here={a === 'profile'} />
          )}
        </header>
        <Calls page={a} view={id} sub={sub} />
        <ShowingBar page={a} />
        <main>
          <Catch
            key={`${state.campaign} ${a === 'library' || a === 'handbook' || a === 'guide' ? a : a === 'dm' ? route.slice(0, 3).join('/') : route.join('/')}`}
          >
            {state.problems.map((p) => (
              <Note bad key={p}>
                {p}
              </Note>
            ))}
            {page}
          </Catch>
        </main>
        {tour && <Tour key={tour} name={tour} onClose={() => setTour(null)} />}
        <Toasts list={toasts} />
        <TipLayer />
      </PostsProvider>
    </AppContext.Provider>
  );
}
function Toasts({ list }: { list: Toast[] }) {
  // a popover sits above open dialogs, which ordinary elements can't
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      if (list.length) el.showPopover();
    } catch {
      /* older browsers: shown in place */
    }
  }, [list]);
  return (
    <div class="toasts" ref={ref} popover="manual" role="status" aria-live="polite">
      {list.map((t) =>
        t.roll ? (
          <div class="toast rolled" key={t.id}>
            <b>{t.roll.total}</b>
            <span>
              {t.roll.label}
              {t.roll.crit && <strong> · Critical!</strong>}
              {t.roll.fumble && <strong> · Natural 1</strong>}
            </span>
            <small>{t.roll.detail}</small>
          </div>
        ) : (
          <div class={`toast${t.bad ? ' bad' : ''}`} key={t.id}>
            {t.text}
            {t.href && <a href={t.href}>{t.link}</a>}
          </div>
        ),
      )}
    </div>
  );
}
class Catch extends Component<{ children: ComponentChildren }, { e?: Error }> {
  state: { e?: Error } = {};
  componentDidCatch(e: Error) {
    console.error(e);
    noteSlip(e);
    this.setState({ e });
  }
  render() {
    return this.state.e ? (
      <div class="stack">
        <Note bad>This page hit a problem: {this.state.e.message}</Note>
        <p>Your character is saved. Imported content with a mistake in it can cause this; check the Library.</p>
        <a href="#/">Back to characters</a>
      </div>
    ) : (
      this.props.children
    );
  }
}

function CharacterPage({ id, view, step }: { id: string; view?: string; step?: string }) {
  const { enter } = useApp();
  const { live, c, content, sheet, error, elsewhere } = useCharacter(id);
  // a link to someone in another campaign opens that one
  useEffect(() => {
    if (elsewhere) void enter(elsewhere);
  }, [elsewhere]);
  // magic they made gets better as they do
  useEffect(() => {
    if (!live || !c || !sheet) return;
    const next = freshMarks(c, c.id, sheet);
    if (next !== c) live.update(() => next, 'marks');
  }, [sheet]);
  if (error && !elsewhere)
    return (
      <div class="stack">
        <Note bad>{error}</Note>
        <a href="#/">Back to characters</a>
      </div>
    );
  if (!live || !c || !content || !sheet) return <p>Loading…</p>;
  const says = {
    saved: 'Saved',
    saving: 'Saving…',
    offline: 'Not saved: can’t reach the server. Trying again.',
    conflict: 'Changed elsewhere',
    error: `Not saved: ${live.error}`,
  }[live.state];
  return (
    <CharContext.Provider value={{ c, live, sheet, content, update: live.update.bind(live) }}>
      <div style={hue(c.build.levels[0]?.class)}>
        <p class={`save${['offline', 'error'].includes(live.state) ? ' bad' : ''}`} role="status">
          {says}
        </p>
        {view === 'build' ? (
          <Builder step={(step ?? 'species') as Step} />
        ) : view === 'level' ? (
          <LevelPage />
        ) : (
          <SheetPage tab={TABS.includes(view as Tab) ? (view as Tab) : undefined} />
        )}
        {live.state === 'conflict' && (
          <Dialog title="Changed on another device" onClose={() => live.resolve('theirs')}>
            <p>
              {c.name || 'This character'} was changed somewhere else while you were editing. Which version should be
              kept?
            </p>
            <div class="row end">
              <button onClick={() => live.resolve('mine')}>Keep what’s on this screen</button>
              <button class="primary" onClick={() => live.resolve('theirs')}>
                Use the other version
              </button>
            </div>
          </Dialog>
        )}
      </div>
    </CharContext.Provider>
  );
}
render(<App />, document.getElementById('app')!);
