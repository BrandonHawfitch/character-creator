/** Places where the source files lost a table, ran words together or left a sentence behind, put right by entry. */
import type { Edition } from '../shared/types.ts';

type Fix = [find: RegExp | string, put: string];
const rows = (head: string, ...r: string[]) => ['', head, ...r].map((x) => (x ? `| ${x} |` : x)).join('\n');
const END: RegExp = /\s*$/;

/** Dashes the source files turned into hyphens or dropped: the words on either side. */
export const DASHES = [
  'features such',
  'weapons that',
  'Strength with',
  'Strike and',
  'evil the',
  'you and',
  'some for',
  'worse hold',
  'dimensions roughly',
  'like including',
  'accessories but',
  'energy not',
  'itself is',
  'cut which',
  'so the',
  'spell called',
  'spell as',
  'range both',
  'yourself including',
  'category from',
  'skill such',
  'armor unless',
  'type Celestial',
  'tools such',
  'runes worth',
  'close within',
  'feet at',
  'activity described',
  'words to',
  'spell not',
  'Wish can',
  'object such',
  'chest it',
  'instance the',
  'effects can',
  'person look',
  'time the',
  'wall up',
  'thick centered',
  'death a',
  'benefits a',
  'range a',
  'Nothing not',
  'sequence a',
  'survival its',
  'Fiend which',
].map((x): Fix => {
  const [a, b] = x.split(' ');
  return [new RegExp(`(?<![A-Za-z])${a}(?:- ?)?${b}(?![A-Za-z])`, 'g'), `${a}—${b}`];
});

/** Words the 2024 source runs together. */
export const JOINED = [
  'feeding orifice',
  'inside it',
  'following benefits',
  'as close',
  'while wearing',
  'your next',
  'spell to',
  'fourth time',
  'your hand',
  'it contains',
  'floats or',
  'hard surface',
  'is a',
  'the weapon',
  'Emanation originating',
  'to cause',
  'the haversack',
  'in a',
  'the helm',
  'a square',
  'Command Word',
  'command word',
  'from the',
  'a time',
  "and doesn't",
  'and it',
  'Strength increases',
  'pigment and',
  'it is',
  'mirror but',
  'and opens',
  'magically seeps',
  'but it',
  'swarm of',
  'makes a',
  'a cat',
  'ovoid cloud',
  'black and',
  'Telekinesis from',
  'while you',
  'used to',
  'spell that',
  'demiplane takes',
  'exist only',
  'the rope',
  'you can',
  'to end',
  'minute to',
  'the blade',
  "isn't a",
  'target falls',
  'the creature',
  'expend the',
  'saving throw',
  'it by',
  'would appear',
  'has passed',
  'goat must',
  'the Scrying',
  'take a',
  "can't be",
  'a Climb',
].map((x): Fix => [new RegExp(`(?<![A-Za-z])${x.replace(' ', '')}(?![A-Za-z])`, 'g'), x]);

/** Slips anywhere in the 2024 text: a missing space, a stray hyphen. */
export const TYPOS: Fix[] = [
  [/([a-z)]|\bDC|\b\d\d)\.([A-Z][a-z])/g, '$1. $2'],
  [/([a-z]):([A-Z][a-z]+[^.\n]{0,40}\.)/g, '$1:\n\n$2'],
  [/\ba10-foot/g, 'a 10-foot'],
  [/[ \t]+$/gm, ''],
  [/^[ \t]+(?=\S)/gm, ''],
  [/\bexpend1\b/g, 'expend 1'],
  [/\b(next|of)(\d)/g, '$1 $2'],
  [/(\d)(Constitution|plus)\b/g, '$1 $2'],
  [/-foot(Emanation)\b/g, '-foot $1'],
  [/\bby10-foot/g, 'by-10-foot'],
  [/,any\b/g, ', any'],
  [/\b(suc|exclud|tak|bene)-(cessful|ing|fits?)\b/g, '$1$2'],
  [/\b([a-z]{3,}) for1\b/g, '$1 for 1'],
  [/-longdead\b/g, '-long-dead'],
  [/\blongdead\b/g, 'long-dead'],
  [/\bninecourse\b/g, 'nine-course'],
  [/\bcre-ates\b/g, 'creates'],
  [/\bcom-mands\b/g, 'commands'],
  [/\bdis-appears\b/g, 'disappears'],
  [/\bShielf\b/g, 'Shield'],
  [/spell-casting/g, 'spellcasting'],
  [/\b(\d+)foot\b/g, '$1-foot'],
  [/\bfor1 hour/g, 'for 1 hour'],
  [/\b(level|every)(\d)/g, '$1 $2'],
  [/\b(\d)charges/g, '$1 charges'],
  [/\b1foot\b/g, '1 foot'],
  [/\bHole,or/g, 'Hole, or'],
  [/\b30feet\b/g, '30 feet'],
  [/\bgains1\b/g, 'gains 1'],
  [/\bShapeShift\b/g, 'Shape-Shift'],
  [/-foot(square|wide|high|long)\b/g, '-foot-$1'],
  [/\bft\.\./g, 'ft.'],
  [/\bby-?20-foot/g, 'by-20-foot'],
  // the kind and rarity have places of their own
  [
    /^(Wondrous Item|Weapon|Armor|Ring|Rod|Staff|Wand|Potion)( \([^)\n]*\))?\s*\n\s*(?:(?:Uncommon|Rare|Very Rare|Legendary) \(\w+\)\s*\n\s*)?/,
    '',
  ],
];

/** 2014 gear that point at tables of the printed rules, which the library has as entries of their own */
export const ELSEWHERE: Fix[] = [
  [/ The table shows examples of the most common types of tools, each providing items related to a single craft\./, ''],
  [/A few common examples appear on the Tools table, but other/, 'Other'],
  [/Any type of armor shown on the Armor table can/, 'Any type of armor can'],
];

export const REPAIRS: Record<Edition, Record<string, Fix[]>> = {
  '2014': {
    'wild-shape-cr-1-4-or-below-no-flying-or-swim-speed': [
      [
        /(doesn't have a flying or swimming speed\.)/,
        `$1\n${rows('Druid level | Highest CR | Limits', '2nd | 1/4 | No flying or swimming speed', '4th | 1/2 | No flying speed', '8th | 1 | None')}`,
      ],
    ],
    'flexible-casting-creating-spell-slots': [
      [
        /(no higher in level than 5th\.)/,
        `$1\n${rows('Spell slot level | Sorcery points', '1st | 2', '2nd | 3', '3rd | 5', '4th | 6', '5th | 7')}`,
      ],
    ],
    'draconic-ancestry': [
      [
        END,
        `\n${rows(
          'Dragon | Damage type | Breath weapon',
          'Black | Acid | 5 by 30 ft. line (Dex. save)',
          'Blue | Lightning | 5 by 30 ft. line (Dex. save)',
          'Brass | Fire | 5 by 30 ft. line (Dex. save)',
          'Bronze | Lightning | 5 by 30 ft. line (Dex. save)',
          'Copper | Acid | 5 by 30 ft. line (Dex. save)',
          'Gold | Fire | 15 ft. cone (Dex. save)',
          'Green | Poison | 15 ft. cone (Con. save)',
          'Red | Fire | 15 ft. cone (Dex. save)',
          'Silver | Cold | 15 ft. cone (Con. save)',
          'White | Cold | 15 ft. cone (Con. save)',
        )}`,
      ],
    ],
    'spellcasting-wizard': [
      [
        END,
        `\n\n**Learning Spells of 1st Level and Higher.** Each time you gain a wizard level, you can add two wizard spells of your choice to your spellbook for free. Each of these spells must be of a level for which you have spell slots, as shown on the Wizard table. On your adventures, you might find other spells that you can add to your spellbook.\n\n**Copying a Spell into the Book.** A wizard spell of 1st level or higher that you find can go into your spellbook if it is of a level for which you have spell slots. Copying takes 2 hours and 50 gp for each level of the spell. Copying a spell you already know into another book takes 1 hour and 10 gp for each level.`,
      ],
    ],
    'holy-nimbus': [[END, "\n\nOnce you use this feature, you can't use it again until you finish a long rest."]],
    'flexible-casting-converting-spell-slot': [['..', '.']],
    'candle-of-invocation': [['1stlevel', '1st-level']],
    ...Object.fromEntries(
      ['7th', '8th', '9th'].map((n, i): [string, Fix[]] => [
        `mystic-arcanum-${n}-level`,
        [
          [/^At 11th level,/, `At ${13 + 2 * i}th level,`],
          [/one 6th-?level spell/, `one ${n}-level spell`],
        ],
      ]),
    ),
    'martial-arts': [['Table: The Monk', 'the Monk table']],
    ki: [['Table: The Monk', 'the Monk table']],
    'unarmored-movement-1': [['Table: The Monk', 'the Monk table']],
    'cube-of-force': [[/^(\| \d \| \d \| [^|\n]+)$/gm, '$1 |']],
  },
  '2024': {
    'elven-lineage': [
      [
        /\nElven Lineages\n[\s\S]*?(?=\nIntelligence, Wisdom)/,
        `\n${rows(
          'Lineage | Level 1 | Level 3 | Level 5',
          'Drow | The range of your Darkvision increases to 120 feet. You also know the Dancing Lights cantrip. | Faerie Fire | Darkness',
          'High Elf | You know the Prestidigitation cantrip. Whenever you finish a Long Rest, you can replace that cantrip with a different cantrip from the Wizard spell list. | Detect Magic | Misty Step',
          'Wood Elf | Your Speed increases to 35 feet. You also know the Druidcraft cantrip. | Longstrider | Pass without Trace',
        )}`,
      ],
    ],
    'fiendish-legacy': [
      [
        /\nFiendish Legacies\n[\s\S]*$/,
        `\n${rows(
          'Legacy | Level 1 | Level 3 | Level 5',
          'Abyssal | You have Resistance to Poison damage. You also know the Poison Spray cantrip. | Ray of Sickness | Hold Person',
          'Chthonic | You have Resistance to Necrotic damage. You also know the Chill Touch cantrip. | False Life | Ray of Enfeeblement',
          'Infernal | You have Resistance to Fire damage. You also know the Fire Bolt cantrip. | Hellish Rebuke | Darkness',
        )}`,
      ],
    ],
    'giant-ancestry': [[/^(?:- )?((?:Cloud|Fire|Frost|Hill|Stone|Storm)['’]s \w+ \(\w+ Giant\)\.)/gm, '- **$1**']],
    'gnomish-lineage': [[/^((?:Forest|Rock) Gnome\.)/gm, '**$1**']],
    'draconic-sorcery-draconic-spells': [
      [
        /\s*Draconic Spells Sorcerer Level \|[\s\S]*$/,
        `\n${rows(
          'Sorcerer level | Spells',
          "3 | Alter Self, Chromatic Orb, Command, Dragon's Breath",
          '5 | Fear, Fly',
          '7 | Arcane Eye, Charm Monster',
          '9 | Legend Lore, Summon Dragon',
        )}`,
      ],
    ],
    'control-water': [
      [/feet\. Temperature Stage[\s\S]*?5 \| Storm\s+square/, 'feet square'],
      [/ conditions to take effect\. Once they do so[\s\S]*?driving hail, or blizzard/, ''],
    ],
    'druid-wild-shape': [
      [
        /\n*Beast Shapes\n[\s\S]*?8 \/ 8 \/ 1 \/ Yes\n*/,
        `\n${rows('Druid level | Known forms | Highest CR | Fly Speed', '2 | 4 | 1/4 | No', '4 | 6 | 1/2 | No', '8 | 8 | 1 | Yes')}\n\n`,
      ],
    ],
    'sorcerer-font-of-magic': [
      [
        /\n*Creating Spell Slots Spell Slot Level \| Sorcery Point Cost \| Min\. Sorcerer Level/,
        '\n\n| Spell slot level | Sorcery points | Lowest Sorcerer level |',
      ],
    ],
    'wizard-spellcasting': [
      [
        'another Wizard cantrip of your choice, as shown',
        'When you reach Wizard levels 4 and 10, you learn another Wizard cantrip of your choice, as shown',
      ],
      [
        END,
        `\n\n**Copying a Spell into the Book.** When you find a level 1+ Wizard spell, you can copy it into your spellbook if it's of a level you can prepare and if you have time to copy it. For each level of the spell, the transcription takes 2 hours and costs 50 GP. Afterward you can prepare the spell like the other spells in your spellbook.\n\n**Copying the Book.** You can copy a spell from your spellbook into another book. This is like copying a new spell but faster, since you already know how to cast the spell. You need spend only 1 hour and 10 GP for each level of the copied spell. If you lose your spellbook, you can use the same procedure to transcribe the Wizard spells that you have prepared into a new spellbook.`,
      ],
    ],
    'land-circle-of-the-land-spells': [
      [
        /\n+Arid Land\n[\s\S]*$/,
        `\n${rows(
          'Druid level | Arid | Polar | Temperate | Tropical',
          '3 | Blur, Burning Hands, Fire Bolt | Fog Cloud, Hold Person, Ray of Frost | Misty Step, Shocking Grasp, Sleep | Acid Splash, Ray of Sickness, Web',
          '5 | Fireball | Sleet Storm | Lightning Bolt | Stinking Cloud',
          '7 | Blight | Ice Storm | Freedom of Movement | Polymorph',
          '9 | Wall of Stone | Cone of Cold | Tree Stride | Insect Plague',
        )}`,
      ],
    ],
    'land-natures-ward': [
      [
        /\n+Nature's Ward\n[\s\S]*$/,
        `\n${rows('Land | Resistance', 'Arid | Fire', 'Polar | Cold', 'Temperate | Lightning', 'Tropical | Poison')}`,
      ],
    ],
    'devotion-oath-of-devotion-spells': [
      [
        /\n+Oath of Devotion Spells\n[\s\S]*$/,
        `\n${rows(
          'Paladin level | Spells',
          '3 | Protection from Evil and Good, Shield of Faith',
          '5 | Aid, Zone of Truth',
          '9 | Beacon of Hope, Dispel Magic',
          '13 | Freedom of Movement, Guardian of Faith',
          '17 | Commune, Flame Strike',
        )}`,
      ],
    ],
    'ammunition-of-slaying': [
      [
        /\s*1d100 Creature Type[\s\S]*$/,
        `\n${rows(
          '1d100 | Creature type',
          '01–10 | Aberrations',
          '11–15 | Beasts',
          '16–20 | Celestials',
          '21–25 | Constructs',
          '26–35 | Dragons',
          '36–45 | Elementals',
          '46–50 | Humanoids',
          '51–60 | Fey',
          '61–70 | Fiends',
          '71–75 | Giants',
          '76–80 | Monstrosities',
          '81–85 | Oozes',
          '86–90 | Plants',
          '91–00 | Undead',
        )}`,
      ],
    ],
    'armor-of-resistance': [
      [
        /\s*1d10Damage Type[\s\S]*$/,
        `\n${rows('1d10 | Damage type', '1 | Acid', '2 | Cold', '3 | Fire', '4 | Force', '5 | Lightning', '6 | Necrotic', '7 | Poison', '8 | Psychic', '9 | Radiant', '10 | Thunder')}`,
      ],
    ],
    'belt-of-giant-strength': [
      [
        /\s*BeltStr\.\s*Rarity[\s\S]*$/,
        `\n${rows('Belt | Strength | Rarity', 'Hill giant | 21 | Rare', 'Frost or stone giant | 23 | Very Rare', 'Fire giant | 25 | Very Rare', 'Cloud giant | 27 | Legendary', 'Storm giant | 29 | Legendary')}`,
      ],
    ],
    'feather-token': [
      [
        /\s*Feather Tokens1d100[\s\S]*$/,
        `\n${rows('1d100 | Token | Rarity', '01–20 | Anchor | Uncommon', '21–35 | Bird | Rare', '36–50 | Fan | Uncommon', '51–65 | Swan boat | Rare', '66–90 | Tree | Uncommon', '91–00 | Whip | Rare')}`,
      ],
      [/^\s*((?:Anchor|Bird|Fan|Swan Boat|Tree|Whip) \([\w ]+\)\.)/gm, '**$1**'],
    ],
    'figurine-of-wondrous-power': [
      [
        /\s*Large Beast, UnalignedAC[\s\S]*?PB \+2\)/,
        `\n${rows(
          'Giant Fly | Large Beast, Unaligned',
          'Armor Class | 11',
          'Hit Points | 19 (3d10 + 3)',
          'Speed | 30 ft., Fly 60 ft.',
          'Initiative | +1',
          'Scores | Str 14, Dex 13, Con 13, Int 2, Wis 10, Cha 3',
          'Senses | Darkvision 60 ft., Passive Perception 10',
          'CR | 0 (XP 0; PB +2)',
        )}\n\n`,
      ],
      [/\s*(Goat of (?:Terror|Traveling|Travail)\.)/g, '\n\n**$1**'],
      [/^\s*((?:Bronze|Ebony|Golden|Ivory|Marble|Obsidian|Onyx|Serpentine|Silver) \w+ \([\w ]+\)\.)/gm, '**$1**'],
    ],
    ...Object.fromEntries(
      [1, 2, 3, 4].map((n): [string, Fix[]] => [
        `horn-of-valhalla-${n}`,
        [
          [
            /\s*1d100Horn Type[\s\S]*$/,
            `\n${rows('1d100 | Horn | Spirits | Requirement', '01–40 | Silver | 2 | None', '41–75 | Brass | 3 | Proficiency with all Simple weapons', '76–90 | Bronze | 4 | Training with all Medium armor', '91–00 | Iron | 5 | Proficiency with all Martial weapons')}`,
          ],
        ],
      ]),
    ),
    ...Object.fromEntries(
      (
        [
          ['amulet', 'worn or held'],
          ['emblem', 'borne on fabric or a Shield'],
          ['reliquary', 'held'],
        ] as const
      ).map(([id, how]): [string, Fix[]] => [
        id,
        [
          [
            /A Holy Symbol takes one of the forms[\s\S]*$/,
            `A Holy Symbol, bejeweled or painted to channel divine magic. A Cleric or Paladin can use it as a Spellcasting Focus while it is ${how}.`,
          ],
        ],
      ]),
    ),
  },
};
