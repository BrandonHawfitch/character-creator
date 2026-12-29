/** Table settings: what players see and may do. */
import { type Combatant, nameOf } from '../../../shared/fight/index.ts';
import type { MapOp } from '../../../shared/map/index.ts';
import { api } from '../../api.ts';

import { type Do, type Full } from './parts.tsx';
import { Pop } from '../../menu.tsx';
import { errorText, Icon, Segmented, useApp } from '../../ui.tsx';

/** Everything about what players see of this map and may do on it, behind one button that says how it is now. */
export function Players({ full, act, again, invite }: { full: Full; act: Do; again: () => void; invite: () => void }) {
  const { say } = useApp();
  const { e, people } = full;
  const m = e.map!;
  const run = e.running;
  const open = full.shown && (run ? !m.off : !!m.open);
  const plain = e.combatants.filter((c) => !c.character && c.side === 'foe' && !c.hidden && m.tokens[c.id]);
  const off = e.combatants.filter((c) => c.character && !m.tokens[c.id]);
  const set = (put: Extract<MapOp, { m: 'set' }>['put']) => void act({ do: 'map', map: { m: 'set', put } });
  const show = async (on: boolean) => {
    if (run) {
      set({ off: !on });
      return;
    }
    try {
      await api('POST', 'table/show', on ? { id: e.id, open: true } : { id: null });
      again();
      say(on ? 'Players see this map now.' : 'Players no longer see this map.');
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const list = (l: Combatant[]) =>
    l.length > 3
      ? `${l
          .slice(0, 2)
          .map((c) => nameOf(c, people))
          .join(', ')} and ${l.length - 2} more`
      : l.map((c) => nameOf(c, people)).join(', ');
  const moves = run ? m.moves : (m.roam ?? 'free');
  const now = !open
    ? 'Only you see this'
    : moves === 'locked'
      ? 'Players: paused'
      : run
        ? moves === 'turns'
          ? 'Players: by turns'
          : 'Players: moving freely'
        : 'Players: exploring';
  return (
    <Pop
      class="players_"
      tip="What players see of this map, whether they may move, and inviting them"
      label={
        <>
          <Icon n={open ? 'eye' : 'hide'} />
          {now}
        </>
      }
    >
      {(close) => (
        <div class="stack tight">
          <p>
            {open
              ? run
                ? 'Players see this map in the fight.'
                : 'Players are exploring this map. Starting combat switches to turns by itself.'
              : run
                ? 'The map is hidden. Players get the plain turn order.'
                : 'Show it, and players can walk around on it without a fight.'}
          </p>
          {!run && plain.length > 0 && (
            <p>
              {open ? 'Players notice' : 'They will notice'} <b>{list(plain)}</b> on coming into view.{' '}
              <button
                class="aslink"
                onClick={() => void act({ do: 'set', ids: plain.map((c) => c.id), put: { hidden: true } })}
              >
                Hide {plain.length > 1 ? 'them all' : 'them'}
              </button>
            </p>
          )}
          {off.length > 0 && (
            <p>
              Not on the map yet: <b>{list(off)}</b>. Place them on the Move tab.
            </p>
          )}
          {open && (
            <div>
              <b class="block">Players may move</b>
              <Segmented<'turns' | 'free' | 'locked'>
                label="Players may move"
                value={moves}
                onSet={(v) => set(run ? { moves: v } : { roam: v === 'locked' ? 'locked' : 'free' })}
                options={[
                  ...(run
                    ? [
                        {
                          id: 'turns' as const,
                          name: 'On their turn',
                          tip: 'Each player moves on their own turn, up to their speed',
                        },
                      ]
                    : []),
                  {
                    id: 'free',
                    name: 'Freely',
                    tip: 'Everyone can move at any time. Walls and closed doors still stop them.',
                  },
                  { id: 'locked', name: 'Not now', tip: 'Nobody can move until you change this. You still can.' },
                ]}
              />
            </div>
          )}
          <div class="row">
            {open ? (
              <button onClick={() => void show(false)}>
                <Icon n="hide" />
                {run ? 'Hide the map' : 'Stop showing'}
              </button>
            ) : (
              <button class="primary" onClick={() => void show(true)}>
                <Icon n="eye" />
                Show to players
              </button>
            )}
            <button
              onClick={() => {
                close();
                invite();
              }}
            >
              <Icon n="qr" />
              Invite
            </button>
          </div>
        </div>
      )}
    </Pop>
  );
}
