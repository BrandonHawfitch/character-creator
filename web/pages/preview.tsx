/** What players see, for the DM: the table itself, or any player's own device. Only to look at. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { campaign, playUrl } from '../as.ts';
import { usePosts } from '../posts.tsx';
import { Icon, Segmented, useApp } from '../ui.tsx';

const PAGES = { map: 'Map', table: 'Table', 'table/order': 'Turn order', '': 'Characters' } as const;
type Page = keyof typeof PAGES;

/** The table exactly as a big screen shows it, at any size. */
export function TablePreview() {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    const el = box.current!;
    const o = new ResizeObserver(() => setK(el.clientWidth / 1280));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div class="mirror" ref={box}>
      {k > 0 && (
        <iframe
          title="The table, as everyone sees it"
          src={`/?look&in=${encodeURIComponent(campaign())}#/shown`}
          style={{ transform: `scale(${k})` }}
        />
      )}
    </div>
  );
}
export function PlayersSee() {
  const { v } = usePosts();
  const { me } = useApp();
  const [who, setWho] = useState('');
  const [page, setPage] = useState<Page>('map');
  const [size, setSize] = useState<'phone' | 'laptop'>('phone');
  const players = v?.players ?? [];
  const p = players.find((x) => x.id === who);
  const at = p ? `/?as=${encodeURIComponent(p.id)}&in=${encodeURIComponent(campaign())}#/${page}` : '';
  return (
    <section class="stack tight">
      <div class="chips towho" role="group" aria-label="Whose view">
        <button class="chip" aria-pressed={!p} onClick={() => setWho('')}>
          The table
        </button>
        {players.map((x) => (
          <button class="chip" key={x.id} aria-pressed={who === x.id} onClick={() => setWho(x.id)}>
            <i class={`dot${x.online ? ' on' : ''}`} />
            {x.name}’s phone
          </button>
        ))}
      </div>
      <div class="panel row between">
        <p class="grow">
          <b>Playing a character yourself?</b> Open your own player’s view in a second tab. You see and do what a player
          can there, and stay the DM here.
        </p>
        <a class="btn" href={playUrl(me.id, '#/map')} target="loreforge-play">
          <Icon n="d20" />
          Play my character
        </a>
      </div>
      {p ? (
        <>
          <p>The app as {p.name} sees it. Look around as you like: nothing you do here changes anything.</p>
          <div class="row">
            <Segmented
              label="Page"
              value={page}
              onSet={setPage}
              options={(Object.keys(PAGES) as Page[]).map((id) => ({ id, name: PAGES[id] }))}
            />
            <Segmented
              label="Size"
              value={size}
              onSet={setSize}
              options={[
                { id: 'phone', name: 'Phone' },
                { id: 'laptop', name: 'Full width' },
              ]}
            />
            <a class="btn" target={`loreforge-${p.id}`} href={at}>
              Open in its own tab
            </a>
          </div>
          <iframe
            key={at}
            class={`phoneframe${size === 'laptop' ? ' full' : ''}`}
            title={`${p.name}’s phone`}
            src={at}
          />
        </>
      ) : (
        <>
          <p>
            Everyone sees this: on the big screen, and on the Table page of their own device.{' '}
            <a href="#/dm/screen">Change what it shows</a>.
          </p>
          <TablePreview />
        </>
      )}
      {!players.length && <p class="soft">Players appear here once they have a profile.</p>}
    </section>
  );
}
