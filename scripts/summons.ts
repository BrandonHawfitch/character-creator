/** Spells whose creatures come from the monster list, or are described only in passing. Those with a stat block in their text need nothing here. */
import type { Edition, Monster, SummonPick, Summons } from '../shared/types.ts';

const thing = (
  id: string,
  name: string,
  size: string,
  ac: number,
  hp: number,
  speed: string,
  [str, dex, con, int, wis, cha]: number[],
  more: Partial<Monster> = {},
): Monster => ({
  id,
  name,
  size,
  type: 'construct',
  ac,
  hp,
  speed,
  scores: { str, dex, con, int, wis, cha },
  cr: 0,
  xp: 0,
  ...more,
});

/** Few strong ones or many weak ones, as the 2014 spells have it; `more` is how many times as many a slot brings. */
const flock = (types: string[], more: Record<number, number>): SummonPick[] =>
  (
    [
      [1, 2],
      [2, 1],
      [4, 0.5],
      [8, 0.25],
    ] as const
  ).map(([n, cr]) => ({
    n,
    types,
    cr,
    at: Object.fromEntries(Object.entries(more).map(([slot, x]) => [slot, n * x])),
  }));

const undead = (y: Edition): Record<string, Summons> => ({
  'animate-dead': {
    stays: true,
    from: ['skeleton', 'zombie'].map((id) => ({ n: 1, of: [id], up: { n: 2 } })),
  },
  'create-undead': {
    stays: true,
    from: [
      { n: 3, of: ['ghoul'], at: { 7: 4, 8: 5, 9: 6 } },
      ...['ghast', 'wight'].map((id) => ({ n: 2, of: [id], slot: 8, at: { 9: 3 } })),
      { n: 2, of: ['mummy'], slot: 9 },
    ],
  },
  'planar-ally': { own: true, stays: true, dm: true, from: [{ n: 1, types: ['celestial', 'elemental', 'fiend'] }] },
  'phantom-steed': { speed: '100 ft.', from: [{ n: 1, of: ['riding-horse'] }] },
  'unseen-servant': {
    from: [
      {
        n: 1,
        block: thing('unseen-servant', 'Unseen Servant', 'Medium', 10, 1, '15 ft.', [2, 10, 10, 1, 10, 1], {
          type: 'force',
          traits: [
            {
              name: 'Servant',
              text: 'It is invisible, has no mind of its own and can’t attack. Once on each of your turns you can use a bonus action to move it and have it handle an object. The spell ends if it has to go more than 60 feet away from you.',
            },
          ],
        }),
      },
    ],
  },
  'arcane-hand': {
    from: [
      {
        n: 1,
        hp: 'caster',
        block: thing('arcane-hand', 'Arcane Hand', 'Large', 20, 1, '60 ft.', [26, 10, 10, 1, 10, 1], {
          type: 'force',
          traits: [
            {
              name: 'At Your Command',
              text: 'When you cast the spell, and with a bonus action on your later turns, you move the hand up to 60 feet and use one of its actions. It doesn’t fill its space.',
            },
          ],
          actions: [
            {
              name: 'Clenched Fist',
              text: `Melee Spell Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: ${y === '2014' ? '4d8' : '5d8'} + 2d8 for each spell slot level above 5 force damage.`,
            },
            {
              name: 'Forceful Hand',
              text: 'The hand pushes a creature within 5 feet of it, as the spell describes.',
            },
            {
              name: 'Grasping Hand',
              text: `The hand grapples a Huge or smaller creature within 5 feet of it, as the spell describes. While it holds the target, you can use a bonus action to crush it for ${y === '2014' ? '2d6' : '4d6'} + 2d6 for each spell slot level above 5 + your spellcasting ability modifier bludgeoning damage.`,
            },
            {
              name: 'Interposing Hand',
              text: 'The hand stands between you and a creature you choose and gives you half cover against it, as the spell describes.',
            },
          ],
        }),
      },
    ],
  },
});

const objects14: [string, number, number, number, number, string, number, number][] = [
  // size, AC, HP, Str, Dex, damage, to hit, how many at most
  ['Tiny', 18, 20, 4, 18, '1d4 + 4', 8, 10],
  ['Small', 16, 25, 6, 14, '1d8 + 2', 6, 10],
  ['Medium', 13, 40, 10, 12, '2d6 + 1', 5, 5],
  ['Large', 10, 50, 14, 10, '2d10 + 2', 6, 2],
  ['Huge', 10, 80, 18, 6, '2d12 + 4', 8, 1],
];
const objects24: [string, number, string, number][] = [
  // size, HP, damage, how many objects it counts as
  ['Medium', 10, '1d4 + 1d4 for each spell slot level above 5 + 3', 1],
  ['Large', 20, '2d6 + 1d6 for each spell slot level above 5 + 3 + your spellcasting ability modifier', 2],
  ['Huge', 40, '2d12 + 1d12 for each spell slot level above 5 + 3 + your spellcasting ability modifier', 3],
];

export const SUMMONS: Record<Edition, Record<string, Summons>> = {
  2014: {
    ...undead('2014'),
    'conjure-animals': { own: true, from: flock(['beast'], { 5: 2, 7: 3, 9: 4 }) },
    'conjure-minor-elementals': { own: true, from: flock(['elemental'], { 6: 2, 8: 3 }) },
    'conjure-woodland-beings': { own: true, from: flock(['fey'], { 6: 2, 8: 3 }) },
    'conjure-elemental': {
      own: true,
      wild: true,
      from: [{ n: 1, types: ['elemental'], cr: 5, up: { cr: 1 } }],
    },
    'conjure-fey': { own: true, wild: true, from: [{ n: 1, types: ['fey', 'beast'], cr: 6, up: { cr: 1 } }] },
    'conjure-celestial': {
      own: true,
      from: [
        { n: 1, types: ['celestial'], cr: 4, until: 8 },
        { n: 1, types: ['celestial'], cr: 5, slot: 9 },
      ],
    },
    'giant-insect': {
      from: [
        { n: 10, of: ['giant-centipede'] },
        { n: 3, of: ['giant-spider'] },
        { n: 5, of: ['giant-wasp'] },
        { n: 1, of: ['giant-scorpion'] },
      ],
    },
    'find-familiar': {
      own: true,
      stays: true,
      one: true,
      meek: 'It is a spirit in the form of an animal. It can’t attack, but it can take other actions.',
      from: [
        {
          n: 1,
          of: 'bat cat crab frog hawk lizard octopus owl poisonous-snake quipper rat raven sea-horse spider weasel'.split(
            ' ',
          ),
        },
      ],
    },
    'find-steed': {
      stays: true,
      one: true,
      from: [{ n: 1, of: ['warhorse', 'pony', 'camel', 'elk', 'mastiff'] }],
    },
    'animate-objects': {
      from: objects14.map(([size, ac, hp, str, dex, dice, hit, n]) => ({
        n,
        ...(n >= 5
          ? { up: { n: n === 5 ? 1 : 2 } }
          : { at: (n === 2 ? { 6: 3, 8: 4 } : { 8: 2 }) as Record<string, number> }),
        block: thing(
          `animated-object-${size.toLowerCase()}`,
          `Animated Object (${size})`,
          size,
          ac,
          hp,
          '30 ft.',
          [str, dex, 10, 3, 3, 1],
          {
            senses: 'blindsight 30 ft.',
            actions: [
              {
                name: 'Slam',
                text: `Melee Weapon Attack: +${hit} to hit, reach 5 ft., one target. Hit: ${dice} bludgeoning damage.`,
              },
            ],
          },
        ),
      })),
    },
  },
  2024: {
    ...undead('2024'),
    'find-familiar': {
      own: true,
      stays: true,
      one: true,
      meek: 'It is a spirit in the form of an animal. It can’t attack, but it can take other actions.',
      from: [{ n: 1, types: ['beast'], cr: 0 }],
    },
    'animate-objects': {
      from: objects24.map(([size, hp, dice, counts]) => ({
        n: 1,
        share: counts,
        block: thing(
          `animated-object-${size.toLowerCase()}`,
          `Animated Object (${size === 'Medium' ? 'Medium or smaller' : size})`,
          size,
          15,
          hp,
          '30 ft.',
          [16, 10, 10, 3, 3, 1],
          {
            immune: 'Poison, Psychic',
            conditionImmune: 'Charmed, Exhaustion, Frightened, Paralyzed, Poisoned',
            senses: 'Blindsight 30 ft.; Passive Perception 6',
            languages: 'Understands the languages you know',
            actions: [
              {
                name: 'Slam',
                text: `Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: ${dice} Force damage.`,
              },
            ],
          },
        ),
      })),
    },
  },
};
