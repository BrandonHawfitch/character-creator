/** Hears from the server when something changed, so open screens stay in step. The news is only "this changed"; the page then asks for it. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlayerView } from '../shared/fight/index.ts';
import { api, contentChanged } from './api.ts';
import { asThem } from './as.ts';

type News =
  | 'hello'
  | 'content'
  | 'table'
  | 'fight'
  | 'party'
  | 'character'
  | 'map'
  | 'posts'
  | 'stage'
  | 'fx'
  | 'ping'
  | 'tourney'
  | 'handbook'
  | 'supplies'
  | 'creature'
  | 'summon'
  | 'rest'
  | 'people';
type Hear = (
  what: News,
  data: {
    id?: string;
    name?: string;
    rev?: number;
    x?: number;
    y?: number;
    spell?: string;
    what?: string;
    n?: number;
    loose?: boolean;
    long?: boolean;
  },
) => void;
const ears = new Set<Hear>();
/** A page left open since before an update fetches the new one: at once at the table, elsewhere on the way there, so nobody loses what they're typing. */
const build = /assets\/(index-[\w-]+)\.js/.exec(import.meta.url)?.[1];
let newer = '';
const renew = () => {
  if (!newer || !/^#\/(map|table|join|screen|shown)/.test(location.hash) || sessionStorage.getItem('renewed') === newer)
    return;
  sessionStorage.setItem('renewed', newer);
  location.reload();
};
addEventListener('hashchange', () => setTimeout(renew, 1500));
let source: EventSource | null = null;
let from = '';
let always = false;
const open = () => {
  source?.close();
  source = new EventSource(from);
  for (const n of [
    'hello',
    'content',
    'table',
    'fight',
    'party',
    'character',
    'map',
    'posts',
    'stage',
    'fx',
    'ping',
    'tourney',
    'handbook',
    'supplies',
    'creature',
    'summon',
    'rest',
    'people',
  ] as News[])
    source.addEventListener(n, (e) => {
      const d = JSON.parse((e as MessageEvent).data || '{}');
      if (n === 'hello' && build && d.build && d.build !== build) {
        newer = d.build;
        renew();
      }
      // hello also comes after a gap, in which the library may have changed
      if (n === 'content' || n === 'hello') contentChanged();
      ears.forEach((f) => f(n, d));
    });
};
/** keep: stay connected while hidden, for a screen that nobody touches. */
let turn = 0;
/** Listens to one address at a time. Returns what stops it, unless something else has connected since. */
export function connect(url: string, keep = false) {
  const mine = ++turn;
  from = asThem(url);
  always = keep;
  open();
  return () => {
    if (mine === turn) disconnect();
  };
}
function disconnect() {
  source?.close();
  source = null;
  from = '';
}
// a hidden tab lets go of its connection (browsers allow only a few), and catches up with "hello" when it's back
document.addEventListener('visibilitychange', () => {
  if (!from || always) return;
  if (document.visibilityState === 'hidden') {
    source?.close();
    source = null;
  } else open();
});

export function useNews(f: Hear) {
  const now = useRef(f);
  now.current = f;
  useEffect(() => {
    const g: Hear = (a, b) => now.current(a, b);
    ears.add(g);
    return () => {
      ears.delete(g);
    };
  }, []);
}

/** Loads something now and whenever the news concerns it. The newest answer wins, whatever order they arrive in. */
export function useFresh<T>(
  load: () => Promise<T>,
  concerns: (what: News, data: { id?: string }) => boolean,
  key = '',
): { v: T | undefined; error: unknown; set: (v: T) => void; again: () => void } {
  const [v, setV] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const n = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const again = () => {
    const mine = ++n.current;
    load().then(
      (x) => {
        if (mine === n.current) {
          setV(x);
          setError(null);
        }
      },
      (e) => {
        if (mine === n.current) setError(e);
      },
    );
  };
  useEffect(() => {
    setV(undefined);
    setError(null);
    again();
    return () => {
      n.current++;
      clearTimeout(timer.current);
    };
  }, [key]);
  useNews((what, data) => {
    if (what === 'hello' || concerns(what, data)) {
      clearTimeout(timer.current);
      timer.current = setTimeout(again, 40);
    }
  });
  return {
    v,
    error,
    set: (x) => {
      n.current++;
      setV(x);
    },
    again,
  };
}
export type SeenTable =
  | (PlayerView & {
      now: number;
      map: boolean;
      /** a map is open and no fight is on */ exploring: boolean;
      next: boolean;
    })
  | null;
/** When several parts of a page want the same thing at the same moment, it is fetched once. */
const going = new Map<string, { at: number; p: Promise<any> }>();
export function together<T>(url: string): Promise<T> {
  const g = going.get(url);
  if (g && performance.now() - g.at < 25) return g.p;
  const p = api<T>('GET', url);
  going.set(url, { at: performance.now(), p });
  return p;
}
/** The fight or map as this player sees it. Off, it asks for nothing. */
export const useTable = (on = true) =>
  useFresh<SeenTable>(
    () => (on ? together('table') : Promise.resolve(null)),
    (w) => on && w === 'table',
    on ? '' : 'off',
  );
/** Seconds since a moment on the server's clock. */
export function useSeconds(since: number | undefined, serverNow: number | undefined) {
  const [, tick] = useState(0);
  const skew = useRef(0);
  useEffect(() => {
    if (serverNow) skew.current = Date.now() - serverNow;
  }, [serverNow]);
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.floor((Date.now() - skew.current - since) / 1000)) : 0;
}
/** Squares the DM is pointing at, each for a few seconds. */
export function usePings(heard?: () => void) {
  const [list, set] = useState<{ x: number; y: number; id: string; t: number }[]>([]);
  useNews((w, d) => {
    if (w !== 'ping') return;
    const p = { x: d.x!, y: d.y!, id: d.id!, t: performance.now() };
    set((l) => [...l.slice(-9), p]);
    setTimeout(() => set((l) => l.filter((q) => q.id !== p.id)), PING);
    heard?.();
  });
  return list;
}
const PING = 6000;
/** Seconds left of a turn; undefined when nobody is counting. Below zero it is over time. */
export function useLeft(v: { limit?: number; turnAt?: number; now?: number } | null | undefined) {
  const s = useSeconds(v?.limit ? v.turnAt : undefined, v?.now);
  return v?.limit ? v.limit - s : undefined;
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
