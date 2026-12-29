/** A small campaign that is ready to play, to try the app with. Everything in it comes from the free rules. */
import { fillAll } from './assist/suggest.ts';
import { compute } from './engine.ts';
import { act, type Encounter, newEncounter, type Op, personOf, SETTINGS, type World } from './fight/index.ts';
import type { GameFile } from './game.ts';
import { at, newMap, type WallKind } from './map/index.ts';
import { type Content, type Edition, newCharacter } from './types.ts';

export const SAMPLE = { name: 'The Lantern Road', color: '#7a5a1f' };
export const WELCOME = 'Welcome to the Lantern Road';

const PARTY = [
  { id: 'sample-tova', name: 'Tova Ironbraid', class: 'fighter', species: 'dwarf' },
  { id: 'sample-marek', name: 'Marek of the Ford', class: 'cleric', species: 'human' },
  { id: 'sample-fenn', name: 'Fenn Quickwater', class: 'rogue', species: 'halfling' },
  { id: 'sample-ysolde', name: 'Ysolde Vane', class: 'wizard', species: 'elf' },
];
const LEVEL = 3;
/** Who guards the tower, by what each version of the rules calls them. */
const FOES: Record<Edition, { guard: string; hound: string; chief: string }> = {
  2014: { guard: 'goblin', hound: 'wolf', chief: 'bugbear' },
  2024: { guard: 'goblin-warrior', hound: 'wolf', chief: 'bugbear-warrior' },
};

const COLS = 24;
const ROWS = 16;
/** The watchtower beside the road, with a stream, a wood and a camp in front of its door. */
function tower() {
  const map = newMap(COLS, ROWS);
  const ground = [...map.ground];
  const lay = (x: number, y: number, w: number, h: number, to: string) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) ground[at(map, i, j)] = to;
  };
  lay(0, 0, COLS, ROWS, 'g');
  lay(0, 7, 14, 2, '.'); // the road
  lay(5, 0, 2, 7, 'w'); // the stream, with a bridge where the road crosses it
  lay(5, 9, 2, 7, 'w');
  lay(8, 1, 3, 3, 'd'); // brambles
  lay(9, 12, 4, 3, 'd');
  for (const [x, y] of [
    [2, 3],
    [3, 12],
    [8, 4],
    [11, 3],
    [12, 13],
    [8, 13],
  ])
    lay(x, y, 1, 1, '#');
  lay(14, 4, 8, 8, '.'); // inside
  const walls: Record<string, WallKind> = {};
  for (let i = 0; i < 8; i++) {
    walls[`${14 + i},4,h`] = 'wall';
    walls[`${14 + i},12,h`] = 'wall';
    walls[`14,${4 + i},v`] = 'wall';
    walls[`22,${4 + i},v`] = 'wall';
    walls[`18,${4 + i},v`] = 'wall';
  }
  walls['14,7,v'] = 'door';
  walls['14,10,v'] = 'window';
  walls['18,6,v'] = 'door';
  walls['20,12,h'] = 'secret';
  return {
    ...map,
    ground: ground.join(''),
    walls,
    light: 'dim' as const,
    lamps: [
      { id: 'campfire', x: 11, y: 7, bright: 20, dim: 20 },
      { id: 'hearth', x: 20, y: 5, bright: 15, dim: 15 },
    ],
  };
}

const PLAYERS = `# ${WELCOME}

For two hundred years the lantern on Tarn Hill has lit the only safe road through the fens. Three nights ago it went dark.

## What you know

- The village of **Tarnmouth** pays 50 gold pieces to whoever lights it again.
- The lantern burns by itself. If it is dark, someone has **taken it down**.
- Goblins were seen on the road, carrying more food than goblins usually have.

## At the table

- Your character sheet has everything you can do under **Play**.
- When a fight begins, the **Table** shows whose turn it is, and the **Map** is where you move.
- You don't have to know the rules by heart. Say what you want to do.
`;
const DM = `# Running the sample

This is yours alone: players don't see it unless you share it.

1. Open **DM screen** and choose **The watchtower on Tarn Hill**.
2. Press **Start combat**. The app rolls for the monsters, and for everyone who doesn't roll themselves.
3. Open **Map**. Drag someone to move them, and use **See as** to look through a character's eyes.
4. On a monster, enter a number and press **Damage**. Press **Next** when a turn is over.

## The place

- The guards sit at the campfire and will shout for help.
- Their chief is in the back room with the lantern. The door between the rooms isn't locked.
- A **secret door** in the south wall of the back room lets someone in quietly. Players see a plain wall until someone next to it finds it.

## If it goes badly

The guards want to live. At half their number they run, and the chief would rather trade the lantern than die for it.

When you know your way around, delete this campaign from the **Campaigns** page. The characters stay with you, and you can delete those too.
`;

/** The sample as a game file, made with the same steps a DM would take. */
export function sampleGame(edition: Edition, content: Content): GameFile {
  let n = 0;
  const id = () => `sample-${++n}`;
  const characters = PARTY.map((p) => {
    const c = newCharacter(edition, 'sample', p.id);
    const levels = Array.from({ length: LEVEL }, (_, i) => ({
      class: p.class,
      hp: i ? ('avg' as const) : ('max' as const),
    }));
    return fillAll({ ...c, name: p.name, build: { ...c.build, species: p.species, levels, done: true } }, content);
  });
  const people = Object.fromEntries(characters.map((c) => [c.id, personOf(c, compute(c, content))]));
  const world: World = { people, settings: SETTINGS, id, d: () => 1, now: () => 0 };
  const build = (name: string, notes: string, ops: Op[]) =>
    ops.reduce<Encounter>((e, op) => act(e, op, world).e, { ...newEncounter(id(), name, edition), notes });
  const { guard, hound, chief } = FOES[edition];
  const foe = (k: string, qty: number): Op => ({ do: 'add-monsters', block: content.monsters[k], qty });
  const who = characters.map((c) => c.id);
  const watch = build(
    'The watchtower on Tarn Hill',
    'Two guards and a wolf by the fire, one more guard behind the door, and their chief in the back room with the lantern.',
    [{ do: 'add-characters', ids: who }, foe(guard, 3), foe(hound, 1), foe(chief, 1)],
  );
  const spots: [number, number][] = [
    [1, 7],
    [1, 8],
    [0, 7],
    [0, 8], // the party, on the road
    [11, 6],
    [12, 8],
    [16, 8],
    [10, 9],
    [20, 7],
  ];
  const map = {
    ...tower(),
    tokens: Object.fromEntries(watch.combatants.map((c, i) => [c.id, { x: spots[i][0], y: spots[i][1] }])),
  };
  const road = build(
    'Wolves on the road',
    'If the party travels by night, or if you want a quick fight without a map.',
    [{ do: 'add-characters', ids: who }, foe(hound, 3)],
  );
  return {
    format: 'loreforge.game',
    version: 1,
    name: SAMPLE.name,
    made: new Date().toISOString(),
    characters,
    encounters: [{ ...watch, map }, road],
    docs: [
      { title: WELCOME, text: PLAYERS, file: WELCOME },
      { title: 'Running the sample', text: DM, file: 'running-the-sample.md' },
    ],
  };
}
