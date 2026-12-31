/** Drawing walls, doors, terrain and lights. */
import type { ComponentChildren } from 'preact';
import { type BattleMap, GROUND, type Ground } from '../../../shared/map/index.ts';

import { LIGHTS, type Pen, type Tool } from './tools.ts';

import { Field, Note, Segmented } from '../../ui.tsx';

export function BuildPanel({
  m,
  pen,
  setPen,
  sizes,
}: {
  m: BattleMap;
  pen: Pen;
  setPen: (p: Partial<Pen>) => void;
  /** the brush sizes */ sizes: ComponentChildren;
}) {
  const { tool, wall, door, ground, lamp } = pen;
  return (
    <>
      <div class="toolgrid" role="group" aria-label="What to draw">
        {(
          [
            ['wall', 'Wall', 'Draw along the grid lines'],
            ['room', 'Room', 'Draw four walls at once'],
            ['door', 'Door', 'Put a door on a grid line'],
            ['erase', 'Erase', 'Remove walls and doors'],
            ['ground', 'Terrain', 'Paint difficult ground, water, hazards or solid rock'],
            ['lamp', 'Light', 'Put a torch or lamp on a square'],
          ] as [Tool, string, string][]
        ).map(([k, n, tip]) => (
          <button key={k} data-tip={tip} aria-pressed={tool === k} onClick={() => setPen({ tool: k })}>
            {n}
          </button>
        ))}
      </div>
      {(tool === 'wall' || tool === 'room') && (
        <>
          <Segmented
            label="Kind of wall"
            value={wall}
            onSet={(wall) => setPen({ wall })}
            options={[
              { id: 'wall', name: 'Wall' },
              { id: 'window', name: 'Window' },
              { id: 'secret', name: 'Secret door' },
            ]}
          />
          <p class="soft">
            {
              {
                wall: 'Stops sight and movement.',
                window: 'Stops movement but not sight. Good for railings and arrow slits too.',
                secret:
                  'Players see an ordinary wall. It opens when a player beside it taps it, on their turn if a fight is on, or when you click it on the Move tab. While it is open, everyone who sees it sees an open door. Closed, it is a plain wall to them again.',
              }[wall]
            }
          </p>
        </>
      )}
      {tool === 'door' && (
        <>
          <Segmented
            label="Kind of door"
            value={door}
            onSet={(door) => setPen({ door })}
            options={[
              { id: 'door', name: 'Closed' },
              { id: 'locked', name: 'Locked' },
              { id: 'open', name: 'Open' },
            ]}
          />
          <p class="soft">
            Players next to a closed door can open it. A locked one looks closed to them, and only you can open it.
          </p>
        </>
      )}
      {tool === 'ground' && (
        <>
          <div class="toolgrid" role="group" aria-label="Terrain">
            {(Object.entries(GROUND) as [Ground, string][]).map(([k, n]) => (
              <button key={k} aria-pressed={ground === k} onClick={() => setPen({ ground: k })}>
                {n}
              </button>
            ))}
          </div>
          {sizes}
          <p class="soft">
            {
              {
                '.': 'Ordinary floor.',
                g: 'Looks like grass; moves like floor.',
                d: 'Costs twice the movement.',
                w: 'Costs twice the movement.',
                x: 'Marked as dangerous. You decide what it does.',
                '#': 'Rock or pillars: stops sight and movement.',
              }[ground]
            }
          </p>
        </>
      )}
      {tool === 'lamp' && (
        <>
          <Field label="Kind of light">
            <select value={lamp} onChange={(x) => setPen({ lamp: x.currentTarget.value })}>
              {LIGHTS.filter((l) => l[0]).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          {m.light === 'bright' && (
            <Note>The whole map is brightly lit now, so lights change nothing. Set it to dim or dark under Setup.</Note>
          )}
        </>
      )}
      <p>
        <b>
          {
            {
              wall: 'Drag along the grid lines.',
              room: 'Drag from corner to corner.',
              door: 'Click a line. Click it again to make it wall.',
              erase: 'Drag over walls and doors.',
              ground: 'Drag over squares.',
              lamp: 'Click a square. Click a light to remove it.',
            }[tool]
          }
        </b>{' '}
        <span class="soft">Right-drag, or drag with two fingers, to move the map.</span>
      </p>
    </>
  );
}
