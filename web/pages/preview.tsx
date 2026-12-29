/** What players see, for the DM: the table itself, or any player's own device. Only to look at. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { campaign } from '../as.ts';
import { usePosts } from '../posts.tsx';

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
  const [who, setWho] = useState('');
  const players = v?.players ?? [];
  const p = players.find((x) => x.id === who);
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
      {p ? (
        <>
          <p>The app as {p.name} sees it. Look around as you like: nothing you do here changes anything.</p>
          <iframe
            key={p.id}
            class="phoneframe"
            title={`${p.name}’s phone`}
            src={`/?as=${encodeURIComponent(p.id)}&in=${encodeURIComponent(campaign())}#/table`}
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
