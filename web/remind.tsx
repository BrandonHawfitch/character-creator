/** Reminders on screen: one small card at a time, on the pages people play from. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { around } from '../shared/assist/quick.ts';
import { choose, rank, remind, type Said, settle, still, type Tip, type Was, wasOf } from '../shared/assist/remind.ts';
import { AS } from './as.ts';
import { useCharacter } from './character.ts';
import { useHelp } from './help.tsx';
import { useTable } from './live.ts';
import { useMap } from './pages/map.tsx';
import { type Doing, useDoing } from './pages/play/doing.tsx';
import { DoIt } from './pages/play/idea.tsx';
import { CharContext, Icon, useApp } from './ui.tsx';

const read = <T,>(s: Storage, k: string, or: T): T => {
  try {
    return (JSON.parse(s.getItem(k) ?? 'null') as T) ?? or;
  } catch {
    return or;
  }
};
/** Kinds someone never wants to see again, on this device. */
export const hushed = (who: string) => read<string[]>(localStorage, `hush ${who}`, []);
export const unhush = (who: string) => localStorage.removeItem(`hush ${who}`);

type Do = Pick<Doing, 'cast' | 'act' | 'strike' | 'rest'>;

function Card({ x, d, id, here, put }: { x: Tip; d: Do; id: string; here: boolean; put: (never?: boolean) => void }) {
  return (
    <section class="postcard tipcard" role="region" aria-label="Reminder">
      <header class="row between">
        <h2>
          <Icon n="info" />
          {x.title}
        </h2>
        <button class="iconbtn quiet" aria-label="Close the reminder" onClick={() => put()}>
          <Icon n="close" />
        </button>
      </header>
      <p role="status">{x.text}</p>
      <div class="row between">
        <button class="quiet small" onClick={() => put(true)}>
          Don’t remind me again
        </button>
        {x.rest ? (
          <button class="primary" onClick={() => (put(), d.rest())}>
            Rest
          </button>
        ) : x.can ? (
          <span onClick={() => put()}>
            <DoIt x={x.can} d={d} main name />
          </span>
        ) : (
          !here && (
            <a class="btn" href={`#/c/${id}`} onClick={() => put()}>
              Open my sheet
            </a>
          )
        )}
      </div>
    </section>
  );
}
/** Carries out what the card offers, and stays to ask its questions after the card is gone. */
function Doer({ hold }: { hold: { current?: Doing } }) {
  const d = useDoing();
  hold.current = d;
  return <>{d.dialogs}</>;
}

/** What to remind this player of on the page they are on: a card, if any, and whatever it opens. */
export function useReminder(
  page?: string,
  view?: string,
  sub?: string,
): { card?: ComponentChildren; more?: ComponentChildren } {
  const { me } = useApp();
  const on = useHelp('remind') && !AS;
  const sheetPage = page === 'c' && sub !== 'build' && sub !== 'level';
  const wanted = on && (sheetPage || page === 'map' || page === 'table');
  const t = useTable(on).v;
  const m = useMap('table', on).v;
  const mine = t?.combatants.filter((x) => x.mine && x.character) ?? [];
  const id = !wanted ? undefined : sheetPage ? view : (mine.find((x) => x.active) ?? mine[0])?.character;
  const { live, c, content, sheet } = useCharacter(id);
  const ok = !!c && c.id === id && !!content && !!sheet && c.ownerId === me.id;
  const a = ok ? around(c.id, t, m?.map) : undefined;
  const [tip, setTip] = useState<Tip>();
  const hold = useRef<Doing>();
  const was = useRef<{ id: string; was: Was }>();
  const fight = !!a?.fight || !!c?.play.turn;
  const turn = `${a?.round ?? c?.play.turn?.round ?? 0} ${t?.combatants.find((x) => x.active)?.id ?? ''}`;
  const key = `said ${id}`;
  const said = () => read<Said>(sessionStorage, key, { keys: [] });
  const keep = (s: Said) => sessionStorage.setItem(key, JSON.stringify(s));
  useEffect(() => {
    if (!ok) {
      if (tip) setTip(undefined);
      return;
    }
    // the turn order is still on its way: what looks new now may have been there all along
    if (t === undefined) return;
    const before = was.current?.id === c.id ? was.current.was : undefined;
    was.current = { id: c.id, was: wasOf(c, sheet, a, before) };
    const s = settle(said(), c, sheet, fight);
    keep(s);
    const now = tip && still(tip, c, sheet, a) ? tip : undefined;
    const next = choose(remind(c, sheet, content, a, before), s, hushed(me.id), turn);
    // something urgent may take the place of a hint; a hint waits its turn
    const show = now && !(next && rank(next) < rank(now)) ? now : next;
    // whatever had to make room may come back later
    if (show && show !== now) keep({ ...s, keys: [...s.keys.filter((k) => k !== now?.key), show.key] });
    if (show !== tip) setTip(show);
  }, [ok, c, sheet, content, t, m]);
  if (!ok || !live) return {};
  const put = (never?: boolean) => {
    if (!tip) return;
    keep({ ...said(), quiet: turn });
    if (never) localStorage.setItem(`hush ${me.id}`, JSON.stringify([...new Set([...hushed(me.id), tip.kind])]));
    setTip(undefined);
  };
  const d: Do = {
    cast: (x) => hold.current?.cast(x),
    act: (x) => hold.current?.act(x),
    strike: (x) => hold.current?.strike(x),
    rest: () => hold.current?.rest(),
  };
  return {
    card: tip && <Card key={tip.key} x={tip} d={d} id={c!.id} here={sheetPage} put={put} />,
    more: (
      <CharContext.Provider value={{ c: c!, live, sheet: sheet!, content: content!, update: live.update.bind(live) }}>
        <Doer hold={hold} />
      </CharContext.Provider>
    ),
  };
}
