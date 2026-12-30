/** Short introductions: what is where on a page, pointed out one thing at a time. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { api } from './api.ts';
import { AS } from './as.ts';
import { Icon, useApp } from './ui.tsx';

interface Stop {
  /** what it points at. Left out when it isn't on the page; without one the card stands in the middle */ at?: string;
  title: string;
  text: string;
}
const TOURS = {
  start: [
    {
      title: 'Welcome to Loreforge',
      text: 'Characters, fights and maps for Dungeons & Dragons, on everyone’s own device. This takes about a minute.',
    },
    {
      at: '.top nav',
      title: 'The pages',
      text: 'Characters are your sheets. The library has every class, spell and item. The rest is for playing together.',
    },
    {
      at: '.cswitch button',
      title: 'Campaigns',
      text: 'Each campaign has its own characters, encounters, maps and handbook. Switch between them, or start another, here.',
    },
    {
      at: '.pagehead .primary',
      title: 'Your first character',
      text: 'You’re led through it step by step, and can stop and come back at any time. The sheet works out all the numbers.',
    },
    {
      at: '.helpbtn button',
      title: 'Help on any page',
      text: 'Open this wherever you are, to be shown around that page or to look something up in the guide.',
    },
  ],
  sheet: [
    {
      at: '.vitals',
      title: 'The numbers',
      text: 'All worked out for you. Click one to see where it comes from, or to change it.',
    },
    {
      at: '.tabs',
      title: 'One tab for each job',
      text: 'Play has what you need in a fight: actions, spells and what is left of each. The others are for gear, reading up and your story.',
    },
    { at: '.hpnow', title: 'Hit points', text: 'Type a number, then press Damage or Heal. The DM sees it at once.' },
    {
      at: '.hands',
      title: 'In your hands',
      text: 'What you hold and wear, and what it does for you. Press a place to put something else there.',
    },
    {
      at: '[data-tour="made"]',
      title: 'What you make',
      text: 'Infusions and other things of yours: make one, see how many you have, or end it, whoever carries it.',
    },
    {
      at: '.who .more_ > button',
      title: 'Levelling up',
      text: 'It is in here, and asks only for what is new at that level. Rest is right beside it.',
    },
  ],
  build: [
    {
      at: '.steps',
      title: 'Step by step',
      text: 'Go in this order or jump around. A mark shows what is finished, and nothing is lost when you leave.',
    },
    {
      title: 'Not sure what to pick?',
      text: 'Turn on Suggested choices in your settings, and good options are marked with a short reason.',
    },
  ],
  library: [
    { at: '.libnav', title: 'What there is', text: 'Classes with their subclasses, races, spells, items and more.' },
    { at: 'main input[type=search]', title: 'Search', text: 'It looks through names and texts.' },
  ],
  dm: [
    {
      at: 'main .row .primary',
      title: 'Encounters',
      text: 'Prepare a fight here: pick monsters, add the party, and run it when the time comes.',
    },
    {
      at: '.tabs a[href="#/dm/maps"]',
      title: 'Maps',
      text: 'Draw a place or use a picture. Players walk around on their own devices and see only what their characters see.',
    },
    {
      at: '.tabs a[href="#/dm/supplies"]',
      title: 'Shops and supplies',
      text: 'Things for players to buy, or to take for free. They can also stand on a map.',
    },
    {
      at: '.tabs a[href="#/dm/screen"]',
      title: 'The table',
      text: 'What everyone sees together, on their phones or on a big screen: the turn order, the map, or a scene of yours.',
    },
    {
      at: '.tabs a[href="#/dm/tools"]',
      title: 'Table tools',
      text: 'Votes, private messages, handouts, roll requests, timers and treasure. The envelope at the top sends them from any page.',
    },
    { at: '.pagehead .btn', title: 'What players see', text: 'Look at any player’s screen exactly as they do.' },
  ],
  fight: [
    {
      at: '.fighters',
      title: 'The turn order',
      text: 'Everyone in the fight. Click someone to choose them; hold Shift or Ctrl for several.',
    },
    {
      at: '.actbar',
      title: 'What happens to them',
      text: 'Enter a number and press Damage or Heal, or add a condition. Players’ own sheets follow.',
    },
    { at: '.fight .pagehead .seg', title: 'The map', text: 'Every fight can have one. It opens here.' },
  ],
  map: [
    { at: '.pad', title: 'Moving', text: 'One press is one square. How many feet you have left is shown beside it.' },
    {
      at: '.board',
      title: 'Looking around',
      text: 'Drag to look around and pinch to zoom. That never moves your character. Tap anything to read about it.',
    },
    {
      at: '.maprange',
      title: 'Ranges',
      text: 'See how far a spell or attack reaches and who it would catch, before you use it.',
    },
    {
      at: '.feet .foldmap',
      title: 'Only the map',
      text: 'This puts the controls away. They come back when it is your turn.',
    },
  ],
  dmmap: [
    {
      at: '.maptabs',
      title: 'Tools',
      text: 'Build draws walls and doors, Fog decides what players see, and Move places everyone.',
    },
    { at: '.maptop', title: 'See as', text: 'Look at the map through someone’s eyes. It changes only your own view.' },
    {
      at: '.board',
      title: 'The map',
      text: 'Drag someone to move them. Drag the background to look around, and scroll to zoom.',
    },
  ],
  workshop: [
    {
      at: '.tabs a[href="#/workshop"]',
      title: 'Your own content',
      text: 'Make or change any class, spell, item or monster with a form.',
    },
    {
      at: '.tabs a[href="#/workshop/import"]',
      title: 'Import',
      text: 'From a web page, pasted text or a file. You check what was understood before anything is saved.',
    },
    {
      at: '.tabs a[href="#/workshop/packs"]',
      title: 'Packs',
      text: 'All campaigns share the library. Here you choose which packs this one uses.',
    },
    {
      at: '.tabs a[href="#/workshop/game"]',
      title: 'Game files',
      text: 'A whole game in one file, to move it to another computer or to keep as a backup.',
    },
  ],
} satisfies Record<string, Stop[]>;
export type TourName = keyof typeof TOURS;

/** The introduction that belongs to a page, if it has one. */
export function tourOf(route: string[], dm: boolean): TourName | undefined {
  const [a, , c, d] = route;
  if (!a) return 'start';
  if (a === 'c') return c === 'build' || c === 'level' ? 'build' : 'sheet';
  if (a === 'dm' && route[1] === 'fight') return d === 'map' ? 'dmmap' : 'fight';
  if (a === 'dm') return dm ? 'dm' : undefined;
  if (a === 'library' || a === 'workshop' || a === 'map') return a === 'workshop' && !dm ? undefined : a;
  return undefined;
}
const spot = (s: Stop) =>
  s.at
    ? [...document.querySelectorAll<HTMLElement>(s.at)].find((e) => e.checkVisibility() && e.getClientRects().length)
    : undefined;
/** Only what can be pointed at right now. */
export const stopsOf = (name: TourName): Stop[] => (TOURS[name] as Stop[]).filter((s) => !s.at || spot(s));

export const markSeen = (seen: string[] | undefined, name: string, me: string) =>
  seen?.includes(name) || AS ? Promise.resolve() : api('PATCH', `profiles/${me}`, { toured: [...(seen ?? []), name] });

export function Tour({ name, onClose }: { name: TourName; onClose: () => void }) {
  const { me, reload } = useApp();
  const [stops] = useState(() => stopsOf(name));
  const [i, setI] = useState(0);
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const back = useRef(document.activeElement as HTMLElement | null);
  const s = stops[i];
  const done = () => {
    onClose();
    void markSeen(me.toured, name, me.id).then(reload, () => {});
    back.current?.focus?.();
  };
  useLayoutEffect(() => {
    // above everything else, dialogs too
    layer.current?.showPopover?.();
  }, []);
  useLayoutEffect(() => {
    if (!s) return done();
    const el = spot(s);
    el?.scrollIntoView({ block: 'center', behavior: 'instant' });
    const put = () => {
      const c = card.current;
      const r = ring.current;
      if (!c || !r) return;
      const b = el?.getBoundingClientRect();
      const [w, h] = [c.offsetWidth, c.offsetHeight];
      if (!b) {
        r.style.cssText = `left:50%;top:40%;width:0;height:0`;
        c.style.cssText = `left:${(innerWidth - w) / 2}px;top:${Math.max(12, (innerHeight - h) / 2.4)}px`;
        return;
      }
      const [top, bottom] = [Math.max(4, b.top - 6), Math.min(innerHeight - 4, b.bottom + 6)];
      r.style.cssText = `left:${b.left - 6}px;top:${top}px;width:${b.width + 12}px;height:${bottom - top}px`;
      // below it, else above it, else inside its lower edge
      const y = bottom + 12 + h < innerHeight ? bottom + 12 : top - 12 - h > 0 ? top - 12 - h : innerHeight - h - 12;
      c.style.cssText = `left:${Math.max(12, Math.min(innerWidth - w - 12, b.left + b.width / 2 - w / 2))}px;top:${y}px`;
    };
    put();
    card.current?.focus();
    addEventListener('resize', put);
    addEventListener('scroll', put, true);
    return () => {
      removeEventListener('resize', put);
      removeEventListener('scroll', put, true);
    };
  }, [i]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
      else if (e.key === 'ArrowRight' && i < stops.length - 1) setI(i + 1);
      else if (e.key === 'ArrowLeft' && i) setI(i - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    addEventListener('keydown', key, true);
    addEventListener('hashchange', done);
    return () => {
      removeEventListener('keydown', key, true);
      removeEventListener('hashchange', done);
    };
  }, [i]);
  if (!s) return null;
  const last = i === stops.length - 1;
  return (
    <div class="tour" popover="manual" ref={layer}>
      <div class="tourring" ref={ring} />
      <div class="tourcard" ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" tabIndex={-1}>
        <h2 id="tour-title">{s.title}</h2>
        <p>{s.text}</p>
        <div class="row between">
          <small aria-label={`Step ${i + 1} of ${stops.length}`}>
            {i + 1} / {stops.length}
          </small>
          <div class="row">
            {i > 0 && (
              <button class="iconbtn" aria-label="Back" onClick={() => setI(i - 1)}>
                <Icon n="back" />
              </button>
            )}
            {!last && (
              <button class="quiet" onClick={done}>
                Skip
              </button>
            )}
            <button class="primary" onClick={() => (last ? done() : setI(i + 1))}>
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
