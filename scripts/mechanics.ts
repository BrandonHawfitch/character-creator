/**
 * What SRD features do, as data. The SRD files hold only text for this, so it is written by hand
 * here and merged onto the matching feature by scripts/build-content.ts. null hides a feature
 * (placeholders, and "improved" repeats that a formula on the first one already covers).
 */
import type { Buff, Choice, Effect, Feature, Formula, Item, Option, Resource } from '../shared/types.ts';

type M = Partial<Pick<Feature, 'effects' | 'choices' | 'resources' | 'buffs' | 'note' | 'name'>> | null;

const bonus = (target: string, value: Formula | number, when?: Formula): Effect => ({
  type: 'bonus',
  target,
  value: String(value),
  ...(when ? { when } : {}),
});
const adv = (on: string, note?: string, when?: Formula): Effect => ({
  type: 'advantage',
  on,
  ...(note ? { note } : {}),
  ...(when ? { when } : {}),
});
const resist = (...v: string[]): Effect[] => v.map((value) => ({ type: 'defense', kind: 'resistance', value }));
const immune = (...v: string[]): Effect[] => v.map((value) => ({ type: 'defense', kind: 'immunity', value }));
const prof = (kind: 'skill' | 'save' | 'armor' | 'weapon' | 'tool' | 'language', ...v: string[]): Effect[] =>
  v.map((value) => ({ type: 'proficiency', kind, value }));
const spells = (...v: string[]): Effect[] => v.map((spell) => ({ type: 'spell', spell }));
const res = (
  id: string,
  name: string,
  max: Formula | number,
  reset: Resource['reset'],
  extra: Partial<Resource> = {},
): Resource => ({ id, name, max: String(max), reset, ...extra });
const set = (target: string, value: Formula | number, when?: Formula): Effect => ({
  type: 'set',
  target,
  value: String(value),
  ...(when ? { when } : {}),
});
const attacks = (count: Formula | number): M => ({ effects: [{ type: 'attacks', count: String(count) }] });
const expertise = (count: Formula | number, from?: string[]): Choice => ({
  id: 'expertise',
  label: 'Expertise',
  kind: 'expertise',
  count: String(count),
  ...(from ? { from } : {}),
});
const skills = (count: number, label = 'Skill proficiencies', from?: string[], id = 'bonus-skills'): Choice => ({
  id,
  label,
  kind: 'skill',
  count: String(count),
  ...(from ? { from } : {}),
});
const opts = (id: string, label: string, from: string, count: Formula | number = 1): Choice => ({
  id,
  label,
  kind: 'option',
  from,
  count: String(count),
});
const opt = (name: string, text: string, extra: Partial<Option> = {}): Option => ({
  id: name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-'),
  name,
  text,
  ...extra,
});
const mastery = (count: Formula | number): Choice => ({
  id: 'weapon-mastery',
  label: 'Weapon mastery',
  kind: 'mastery',
  count: String(count),
});
const CORE3 = resist('bludgeoning', 'piercing', 'slashing');

const FASTER_14 = 'step(classLevel, 2,10, 6,15, 10,20, 14,25, 18,30)';
const secrets = (count: number, id: string): Choice => ({
  id,
  label: 'Magical Secrets',
  kind: 'spell',
  count: String(count),
  maxSpellLevel: 'min(9, ceil(classLevel / 2))',
  orCantrip: true,
  text: 'From any class.',
});
/** a wizard's own spells, chosen from the book */
const fromBook = (
  id: string,
  label: string,
  spellLevel: number,
  book: Choice['book'],
  extra: Partial<Choice> = {},
): Choice => ({
  id,
  label,
  kind: 'spell',
  count: '1',
  spellLevel,
  book,
  text: 'From your spellbook.',
  ...extra,
});

export const HIDE =
  /(-improvement-\d+$|ability-score-improvement|^(primal-path|bard-college|divine-domain|druid-circle|martial-archetype|monastic-tradition|sacred-oath|ranger-archetype|roguish-archetype|sorcerous-origin|otherworldly-patron|arcane-tradition|domain-spells-\d|circle-spells-\d|oath-spells)$|-subclass$|-epic-boon$)/;

export const MECHANICS_2014: Record<string, M> = {
  // Barbarian
  rage: {
    note: '+{step(classLevel, 1,2, 9,3, 16,4)} damage',
    resources: [res('rage', 'Rage', 'step(classLevel, 1,2, 3,3, 6,4, 12,5, 17,6, 20,99)', 'long')],
    buffs: [
      {
        id: 'rage',
        name: 'Rage',
        uses: 'rage',
        text: 'Bonus melee Strength damage; advantage on Strength checks and saves; resistance to bludgeoning, piercing and slashing.',
        effects: [
          bonus('damage.str', 'step(classLevel, 1,2, 9,3, 16,4)', "armor != 'heavy'"),
          adv('check.str'),
          adv('save.str'),
          ...CORE3,
        ],
      },
    ],
  },
  'barbarian-unarmored-defense': { effects: [{ type: 'ac', formula: '10 + dex + con' }] },
  'danger-sense': { effects: [adv('save.dex', 'against effects you can see')] },
  'barbarian-extra-attack': attacks(2),
  'fast-movement': { effects: [bonus('speed', 10, "armor != 'heavy'")] },
  'feral-instinct': { effects: [adv('initiative')] },
  'brutal-critical-1-die': { name: 'Brutal Critical', note: '+{step(classLevel, 9,1, 13,2, 17,3)} weapon dice' },
  'brutal-critical-2-dice': null,
  'brutal-critical-3-dice': null,
  'primal-champion': {
    effects: [
      { type: 'ability', ability: 'str', value: 4, max: 24 },
      { type: 'ability', ability: 'con', value: 4, max: 24 },
    ],
  },
  // Bard
  'bardic-inspiration-d6': {
    name: 'Bardic Inspiration',
    note: 'd{step(classLevel, 1,6, 5,8, 10,10, 15,12)}',
    resources: [
      res('bardic-inspiration', 'Bardic Inspiration', 'max(1, cha)', 'long', {
        die: 'step(classLevel, 1,6, 5,8, 10,10, 15,12)',
      }),
    ],
  },
  'bardic-inspiration-d8': null,
  'bardic-inspiration-d10': null,
  'bardic-inspiration-d12': null,
  'font-of-inspiration': {
    resources: [
      res('bardic-inspiration', 'Bardic Inspiration', 'max(1, cha)', 'short', {
        die: 'step(classLevel, 1,6, 5,8, 10,10, 15,12)',
      }),
    ],
  },
  'jack-of-all-trades': {
    effects: [
      { type: 'proficiency', kind: 'skill', value: '*', level: 'half' },
      bonus('initiative', 'floor(prof / 2)'),
    ],
  },
  'song-of-rest-d6': { name: 'Song of Rest', note: 'd{step(classLevel, 2,6, 9,8, 13,10, 17,12)}' },
  'song-of-rest-d8': null,
  'song-of-rest-d10': null,
  'song-of-rest-d12': null,
  'bard-expertise-1': { choices: [expertise('step(classLevel, 3,2, 10,4)')] },
  'bard-expertise-2': null,
  'magical-secrets-1': { choices: [secrets(2, 'magical-secrets-10')] },
  'magical-secrets-2': { choices: [secrets(2, 'magical-secrets-14')] },
  'magical-secrets-3': { choices: [secrets(2, 'magical-secrets-18')] },
  'bonus-proficiencies': { choices: [skills(3, 'College of Lore skills')] },
  'additional-magical-secrets': {
    choices: [{ ...secrets(2, 'additional-secrets'), label: 'Additional Magical Secrets' }],
  },
  // Cleric
  'channel-divinity-1-rest': {
    name: 'Channel Divinity',
    resources: [res('channel-divinity', 'Channel Divinity', 'step(classLevel, 2,1, 6,2, 18,3)', 'short')],
  },
  'channel-divinity-2-rest': null,
  'channel-divinity-3-rest': null,
  'destroy-undead-cr-1-2-or-below': { name: 'Destroy Undead' },
  'destroy-undead-cr-1-or-below': null,
  'destroy-undead-cr-2-or-below': null,
  'destroy-undead-cr-3-or-below': null,
  'destroy-undead-cr-4-or-below': null,
  'divine-intervention': { resources: [res('divine-intervention', 'Divine Intervention', 1, 'long')] },
  'bonus-proficiency': { effects: prof('armor', 'heavy') },
  'divine-strike': { note: '+{step(classLevel, 8,1, 14,2)}d8 radiant once a turn' },
  // Druid
  druidic: { effects: prof('language', 'Druidic') },
  'wild-shape-cr-1-4-or-below-no-flying-or-swim-speed': {
    name: 'Wild Shape',
    resources: [res('wild-shape', 'Wild Shape', 'step(classLevel, 2,2, 20,99)', 'short')],
  },
  'wild-shape-cr-1-2-or-below-no-flying-speed': null,
  'wild-shape-cr-1-or-below': null,
  'bonus-cantrip': {
    choices: [
      { id: 'bonus-cantrip', label: 'Bonus cantrip', kind: 'spell', count: '1', from: ['druid'], spellLevel: 0 },
    ],
  },
  'natural-recovery': {
    note: '{ceil(classLevel / 2)} levels of slots',
    resources: [res('natural-recovery', 'Natural Recovery', 1, 'long')],
  },
  'natures-ward': { effects: [...immune('poison', 'disease')] },
  // Fighter
  'fighter-fighting-style': { choices: [opts('fighting-style', 'Fighting style', 'fighting-style')] },
  'second-wind': { note: '1d10 + {classLevel}', resources: [res('second-wind', 'Second Wind', 1, 'short')] },
  'action-surge-1-use': {
    name: 'Action Surge',
    resources: [res('action-surge', 'Action Surge', 'step(classLevel, 2,1, 17,2)', 'short')],
  },
  'action-surge-2-uses': null,
  'extra-attack-1': { name: 'Extra Attack', ...attacks('step(classLevel, 5,2, 11,3, 20,4)') },
  'extra-attack-2': null,
  'extra-attack-3': null,
  'indomitable-1-use': {
    name: 'Indomitable',
    resources: [res('indomitable', 'Indomitable', 'step(classLevel, 9,1, 13,2, 17,3)', 'long')],
  },
  'indomitable-2-uses': null,
  'indomitable-3-uses': null,
  'improved-critical': { effects: [{ type: 'crit', range: 19 }] },
  'superior-critical': { effects: [{ type: 'crit', range: 18 }] },
  'remarkable-athlete': {
    effects: [
      ...['athletics', 'acrobatics', 'sleight-of-hand', 'stealth'].map((value): Effect => ({
        type: 'proficiency',
        kind: 'skill',
        value,
        level: 'half',
      })),
      bonus('initiative', 'ceil(prof / 2)'),
    ],
  },
  'additional-fighting-style': { choices: [opts('fighting-style-2', 'Second fighting style', 'fighting-style')] },
  // Monk
  'monk-unarmored-defense': { effects: [{ type: 'ac', formula: '10 + dex + wis', shield: false }] },
  'martial-arts': {
    note: 'd{step(classLevel, 1,4, 5,6, 11,8, 17,10)}',
    effects: [{ type: 'unarmed', die: 'step(classLevel, 1,4, 5,6, 11,8, 17,10)', dex: true }],
  },
  ki: { note: 'save DC {8 + prof + wis}', resources: [res('ki', 'Ki', 'classLevel', 'short')] },
  'unarmored-movement-1': {
    name: 'Unarmored Movement',
    effects: [bonus('speed', FASTER_14, "armor == 'none' and not shield")],
  },
  'unarmored-movement-2': null,
  'monk-extra-attack': attacks(2),
  'purity-of-body': { effects: immune('poison', 'disease') },
  'diamond-soul': { effects: prof('save', 'str', 'dex', 'con', 'int', 'wis', 'cha') },
  'wholeness-of-body': { resources: [res('wholeness-of-body', 'Wholeness of Body', 1, 'long')] },
  // Paladin
  'divine-sense': { resources: [res('divine-sense', 'Divine Sense', 'max(1, 1 + cha)', 'long')] },
  'lay-on-hands': { resources: [res('lay-on-hands', 'Lay on Hands (HP)', '5 * classLevel', 'long')] },
  'paladin-fighting-style': { choices: [opts('fighting-style', 'Fighting style', 'fighting-style')] },
  'divine-health': { effects: immune('disease') },
  'channel-divinity': { resources: [res('channel-divinity', 'Channel Divinity', 1, 'short')] },
  'channel-divinity-sacred-weapon': {
    buffs: [
      {
        id: 'sacred-weapon',
        name: 'Sacred Weapon',
        uses: 'channel-divinity',
        text: 'Add your Charisma modifier to attacks with the weapon for 1 minute.',
        effects: [bonus('attack.weapon', 'max(1, cha)')],
      },
    ],
  },
  'paladin-extra-attack': attacks(2),
  'aura-of-protection': { effects: [bonus('save', 'max(1, cha)')] },
  'aura-of-courage': { effects: [{ type: 'defense', kind: 'condition', value: 'frightened' }] },
  'aura-of-devotion': { effects: [{ type: 'defense', kind: 'condition', value: 'charmed' }] },
  'improved-divine-smite': { effects: [bonus('damage.melee', "'1d8 radiant'")] },
  'cleansing-touch': { resources: [res('cleansing-touch', 'Cleansing Touch', 'max(1, cha)', 'long')] },
  // Ranger
  'favored-enemy-1-type': {
    name: 'Favored Enemy',
    choices: [opts('favored-enemy', 'Favored enemies', 'favored-enemy', 'step(classLevel, 1,1, 6,2, 14,3)')],
  },
  'favored-enemy-2-types': null,
  'favored-enemy-3-enemies': null,
  'natural-explorer-1-terrain-type': {
    name: 'Natural Explorer',
    choices: [opts('favored-terrain', 'Favored terrains', 'favored-terrain', 'step(classLevel, 1,1, 6,2, 10,3)')],
  },
  'natural-explorer-2-terrain-types': null,
  'natural-explorer-3-terrain-types': null,
  'ranger-fighting-style': { choices: [opts('fighting-style', 'Fighting style', 'fighting-style')] },
  'ranger-extra-attack': attacks(2),
  // Rogue
  'rogue-expertise-1': { choices: [expertise('step(classLevel, 1,2, 6,4)')] },
  'rogue-expertise-2': null,
  'sneak-attack': { note: '{ceil(classLevel / 2)}d6' },
  'thieves-cant': { effects: prof('language', "Thieves' Cant") },
  'slippery-mind': { effects: prof('save', 'wis') },
  'stroke-of-luck': { resources: [res('stroke-of-luck', 'Stroke of Luck', 1, 'short')] },
  // Sorcerer
  'font-of-magic': { resources: [res('sorcery-points', 'Sorcery Points', 'classLevel', 'long')] },
  'metamagic-1': {
    name: 'Metamagic',
    choices: [opts('metamagic', 'Metamagic', 'metamagic', 'step(classLevel, 3,2, 10,3, 17,4)')],
  },
  'metamagic-2': null,
  'metamagic-3': null,
  'metamagic-twinned-spell': null,
  'draconic-resilience': { effects: [bonus('hp', 'classLevel'), { type: 'ac', formula: '13 + dex' }] },
  'dragon-wings': { effects: [set('speed.fly', 'speed')] },
  // Warlock
  'eldritch-invocations': {
    choices: [
      opts(
        'invocations',
        'Eldritch invocations',
        'eldritch-invocations',
        'step(classLevel, 2,2, 5,3, 7,4, 9,5, 12,6, 15,7, 18,8)',
      ),
    ],
  },
  'pact-boon': { choices: [opts('pact-boon', 'Pact boon', 'pact-boon')] },
  ...Object.fromEntries(
    [
      [11, 6],
      [13, 7],
      [15, 8],
      [17, 9],
    ].map(([, sl]) => [
      `mystic-arcanum-${sl}th-level`,
      {
        choices: [
          {
            id: `arcanum-${sl}`,
            label: `Mystic Arcanum (level ${sl})`,
            kind: 'spell',
            count: '1',
            from: ['warlock'],
            spellLevel: sl,
          },
        ],
        resources: [res(`arcanum-${sl}`, `Mystic Arcanum (${sl}th)`, 1, 'long')],
      } satisfies M,
    ]),
  ),
  'dark-ones-blessing': { note: '{max(1, cha + classLevel)} temporary HP' },
  'dark-ones-own-luck': { resources: [res('dark-ones-own-luck', "Dark One's Own Luck", 1, 'short')] },
  'hurl-through-hell': { resources: [res('hurl-through-hell', 'Hurl Through Hell', 1, 'long')] },
  // Wizard
  'arcane-recovery': {
    note: '{ceil(classLevel / 2)} levels of slots',
    resources: [res('arcane-recovery', 'Arcane Recovery', 1, 'long')],
  },
  'spell-mastery': {
    choices: [
      fromBook('mastery-1', 'Spell Mastery (level 1)', 1, 'marked'),
      fromBook('mastery-2', 'Spell Mastery (level 2)', 2, 'marked'),
    ],
  },
  'signature-spell': {
    choices: [fromBook('signature', 'Signature Spells', 3, 'ready', { count: '2' })],
    resources: [res('signature-spells', 'Signature Spells', 2, 'short')],
  },
  // Species traits
  darkvision: { effects: [{ type: 'sense', name: 'Darkvision', range: 60 }] },
  'dwarven-resilience': { effects: [adv('save', 'against poison'), ...resist('poison')] },
  'dwarven-toughness': { effects: [bonus('hp', 'level')] },
  'dwarven-combat-training': { effects: prof('weapon', 'battleaxe', 'handaxe', 'light-hammer', 'warhammer') },
  'tool-proficiency': {
    choices: [
      {
        id: 'tool',
        label: "Artisan's tools",
        kind: 'tool',
        count: '1',
        from: ["Smith's tools", "Brewer's supplies", "Mason's tools"],
      },
    ],
  },
  'keen-senses': { effects: prof('skill', 'perception') },
  'fey-ancestry': { effects: [adv('save', 'against being charmed')] },
  'elf-weapon-training': { effects: prof('weapon', 'longsword', 'shortsword', 'shortbow', 'longbow') },
  'high-elf-cantrip': {
    choices: [{ id: 'cantrip', label: 'Wizard cantrip', kind: 'spell', count: '1', from: ['wizard'], spellLevel: 0 }],
  },
  'extra-language': { choices: [{ id: 'language', label: 'Extra language', kind: 'language', count: '1' }] },
  brave: { effects: [adv('save', 'against being frightened')] },
  'gnome-cunning': { effects: ['int', 'wis', 'cha'].map((a) => adv(`save.${a}`, 'against magic')) },
  'skill-versatility': { choices: [skills(2, 'Skill Versatility')] },
  menacing: { effects: prof('skill', 'intimidation') },
  'relentless-endurance': { resources: [res('relentless-endurance', 'Relentless Endurance', 1, 'long')] },
  'hellish-resistance': { effects: resist('fire') },
  'infernal-legacy': {
    effects: [
      { type: 'spell', spell: 'thaumaturgy', ability: 'cha' },
      {
        type: 'spell',
        spell: 'hellish-rebuke',
        ability: 'cha',
        note: 'once per long rest, as a 2nd-level spell',
        when: 'level >= 3',
      },
      { type: 'spell', spell: 'darkness', ability: 'cha', note: 'once per long rest', when: 'level >= 5' },
    ],
  },
  tinker: { effects: prof('tool', "Tinker's tools") },
  'breath-weapon': {
    note: '{step(level, 1,2, 6,3, 11,4, 16,5)}d6, DC {8 + con + prof}',
    resources: [res('breath-weapon', 'Breath Weapon', 1, 'short')],
  },
  'damage-resistance': null,
};

export const MECHANICS_2024: Record<string, M> = {
  'barbarian-rage': {
    note: '+{step(classLevel, 1,2, 9,3, 16,4)} damage',
    resources: [res('rage', 'Rage', 'step(classLevel, 1,2, 3,3, 6,4, 12,5, 17,6)', 'long', { shortRegain: '1' })],
    buffs: [
      {
        id: 'rage',
        name: 'Rage',
        uses: 'rage',
        text: 'Bonus Strength damage; Advantage on Strength checks and saves; Resistance to Bludgeoning, Piercing and Slashing.',
        effects: [
          bonus('damage.str', 'step(classLevel, 1,2, 9,3, 16,4)', "armor != 'heavy'"),
          adv('check.str'),
          adv('save.str'),
          ...CORE3,
        ],
      },
    ],
  },
  'barbarian-unarmored-defense': { effects: [{ type: 'ac', formula: '10 + dex + con' }] },
  'barbarian-weapon-mastery': { choices: [mastery('step(classLevel, 1,2, 4,3, 10,4)')] },
  'barbarian-danger-sense': { effects: [adv('save.dex')] },
  'barbarian-primal-knowledge': {
    choices: [
      skills(
        1,
        'Primal Knowledge skill',
        ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'],
        'primal-knowledge',
      ),
    ],
  },
  'barbarian-extra-attack': attacks(2),
  'barbarian-fast-movement': { effects: [bonus('speed', 10, "armor != 'heavy'")] },
  'barbarian-feral-instinct': { effects: [adv('initiative')] },
  'barbarian-primal-champion': {
    effects: [
      { type: 'ability', ability: 'str', value: 4, max: 25 },
      { type: 'ability', ability: 'con', value: 4, max: 25 },
    ],
  },
  'bard-bardic-inspiration': {
    note: 'd{step(classLevel, 1,6, 5,8, 10,10, 15,12)}',
    resources: [
      res('bardic-inspiration', 'Bardic Inspiration', 'max(1, cha)', 'long', {
        die: 'step(classLevel, 1,6, 5,8, 10,10, 15,12)',
      }),
    ],
  },
  'bard-font-of-inspiration': {
    resources: [
      res('bardic-inspiration', 'Bardic Inspiration', 'max(1, cha)', 'short', {
        die: 'step(classLevel, 1,6, 5,8, 10,10, 15,12)',
      }),
    ],
  },
  'bard-expertise': { choices: [expertise('step(classLevel, 2,2, 9,4)')] },
  'bard-jack-of-all-trades': { effects: [{ type: 'proficiency', kind: 'skill', value: '*', level: 'half' }] },
  'bard-words-of-creation': { effects: spells('power-word-heal', 'power-word-kill') },
  'lore-bonus-proficiencies': { choices: [skills(3, 'College of Lore skills')] },
  'lore-magical-discoveries': {
    choices: [
      {
        id: 'magical-discoveries',
        label: 'Magical Discoveries',
        kind: 'spell',
        count: '2',
        from: ['cleric', 'druid', 'wizard'],
        maxSpellLevel: 'min(9, ceil(classLevel / 2))',
        orCantrip: true,
      },
    ],
  },
  'cleric-divine-order': {
    choices: [
      {
        id: 'divine-order',
        label: 'Divine Order',
        kind: 'option',
        count: '1',
        options: [
          opt('Protector', 'Proficiency with Martial weapons and training with Heavy armor.', {
            effects: [...prof('weapon', 'martial'), ...prof('armor', 'heavy')],
          }),
          opt(
            'Thaumaturge',
            'One extra Cleric cantrip, and a bonus to Arcana and Religion checks equal to your Wisdom modifier (minimum +1).',
            {
              effects: [bonus('skill.arcana', 'max(1, wis)'), bonus('skill.religion', 'max(1, wis)')],
              choices: [
                {
                  id: 'cantrip',
                  label: 'Thaumaturge cantrip',
                  kind: 'spell',
                  count: '1',
                  from: ['cleric'],
                  spellLevel: 0,
                },
              ],
            },
          ),
        ],
      },
    ],
  },
  'cleric-channel-divinity': {
    resources: [
      res('channel-divinity', 'Channel Divinity', 'step(classLevel, 2,2, 6,3, 18,4)', 'long', { shortRegain: '1' }),
    ],
  },
  'cleric-blessed-strikes': {
    choices: [
      {
        id: 'blessed-strikes',
        label: 'Blessed Strikes',
        kind: 'option',
        count: '1',
        options: [
          opt(
            'Divine Strike',
            'Once on each of your turns, a weapon hit deals an extra 1d8 Necrotic or Radiant damage (2d8 from level 14).',
          ),
          opt('Potent Spellcasting', 'Add your Wisdom modifier to the damage of your Cleric cantrips.'),
        ],
      },
    ],
  },
  'cleric-divine-intervention': { resources: [res('divine-intervention', 'Divine Intervention', 1, 'long')] },
  'druid-druidic': { effects: [...prof('language', 'Druidic'), ...spells('speak-with-animals')] },
  'druid-primal-order': {
    choices: [
      {
        id: 'primal-order',
        label: 'Primal Order',
        kind: 'option',
        count: '1',
        options: [
          opt(
            'Magician',
            'One extra Druid cantrip, and a bonus to Arcana and Nature checks equal to your Wisdom modifier (minimum +1).',
            {
              effects: [bonus('skill.arcana', 'max(1, wis)'), bonus('skill.nature', 'max(1, wis)')],
              choices: [
                { id: 'cantrip', label: 'Magician cantrip', kind: 'spell', count: '1', from: ['druid'], spellLevel: 0 },
              ],
            },
          ),
          opt('Warden', 'Proficiency with Martial weapons and training with Medium armor.', {
            effects: [...prof('weapon', 'martial'), ...prof('armor', 'medium')],
          }),
        ],
      },
    ],
  },
  'druid-wild-shape': {
    resources: [res('wild-shape', 'Wild Shape', 'step(classLevel, 2,2, 6,3, 17,4)', 'long', { shortRegain: '1' })],
  },
  'druid-elemental-fury': {
    choices: [
      {
        id: 'elemental-fury',
        label: 'Elemental Fury',
        kind: 'option',
        count: '1',
        options: [
          opt('Potent Spellcasting', 'Add your Wisdom modifier to the damage of your Druid cantrips.'),
          opt(
            'Primal Strike',
            'Once on each of your turns, a weapon or Beast-form hit deals an extra 1d8 Cold, Fire, Lightning or Thunder damage (2d8 from level 15).',
          ),
        ],
      },
    ],
  },
  'fighter-fighting-style': {
    choices: [{ id: 'fighting-style', label: 'Fighting style', kind: 'feat', count: '1', from: 'fighting-style' }],
  },
  'fighter-second-wind': {
    note: '1d10 + {classLevel}',
    resources: [res('second-wind', 'Second Wind', 'step(classLevel, 1,2, 4,3, 10,4)', 'long', { shortRegain: '1' })],
  },
  'fighter-weapon-mastery': { choices: [mastery('step(classLevel, 1,3, 4,4, 10,5, 16,6)')] },
  'fighter-action-surge': { resources: [res('action-surge', 'Action Surge', 'step(classLevel, 2,1, 17,2)', 'short')] },
  'fighter-extra-attack': attacks(2),
  'fighter-two-extra-attacks': attacks(3),
  'fighter-three-extra-attacks': attacks(4),
  'fighter-indomitable': {
    resources: [res('indomitable', 'Indomitable', 'step(classLevel, 9,1, 13,2, 17,3)', 'long')],
  },
  'champion-improved-critical': { effects: [{ type: 'crit', range: 19 }] },
  'champion-superior-critical': { effects: [{ type: 'crit', range: 18 }] },
  'champion-remarkable-athlete': { effects: [adv('initiative'), adv('skill.athletics')] },
  'champion-additional-fighting-style': {
    choices: [
      { id: 'fighting-style-2', label: 'Second fighting style', kind: 'feat', count: '1', from: 'fighting-style' },
    ],
  },
  'monk-martial-arts': {
    note: 'd{step(classLevel, 1,6, 5,8, 11,10, 17,12)}',
    effects: [{ type: 'unarmed', die: 'step(classLevel, 1,6, 5,8, 11,10, 17,12)', dex: true }],
  },
  'monk-unarmored-defense': { effects: [{ type: 'ac', formula: '10 + dex + wis', shield: false }] },
  'monk-monks-focus': {
    note: 'save DC {8 + prof + wis}',
    resources: [res('focus', 'Focus Points', 'classLevel', 'short')],
  },
  'monk-unarmored-movement': { effects: [bonus('speed', FASTER_14, "armor == 'none' and not shield")] },
  'monk-uncanny-metabolism': { resources: [res('uncanny-metabolism', 'Uncanny Metabolism', 1, 'long')] },
  'monk-extra-attack': attacks(2),
  'monk-disciplined-survivor': { effects: prof('save', 'str', 'dex', 'con', 'int', 'wis', 'cha') },
  'monk-body-and-mind': {
    effects: [
      { type: 'ability', ability: 'dex', value: 4, max: 25 },
      { type: 'ability', ability: 'wis', value: 4, max: 25 },
    ],
  },
  'open-hand-wholeness-of-body': { resources: [res('wholeness-of-body', 'Wholeness of Body', 'max(1, wis)', 'long')] },
  'paladin-lay-on-hands': { resources: [res('lay-on-hands', 'Lay on Hands (HP)', '5 * classLevel', 'long')] },
  'paladin-weapon-mastery': { choices: [mastery(2)] },
  'paladin-fighting-style': {
    choices: [{ id: 'fighting-style', label: 'Fighting style', kind: 'feat', count: '1', from: 'fighting-style' }],
  },
  'paladin-paladins-smite': {
    effects: spells('divine-smite'),
    resources: [res('free-smite', 'Free Divine Smite', 1, 'long')],
  },
  'paladin-channel-divinity': {
    resources: [
      res('channel-divinity', 'Channel Divinity', 'step(classLevel, 3,2, 11,3)', 'long', { shortRegain: '1' }),
    ],
  },
  'paladin-extra-attack': attacks(2),
  'paladin-faithful-steed': {
    effects: spells('find-steed'),
    resources: [res('faithful-steed', 'Free Find Steed', 1, 'long')],
  },
  'paladin-aura-of-protection': { effects: [bonus('save', 'max(1, cha)')] },
  'paladin-aura-of-courage': { effects: [{ type: 'defense', kind: 'condition', value: 'frightened' }] },
  'devotion-aura-of-devotion': { effects: [{ type: 'defense', kind: 'condition', value: 'charmed' }] },
  'paladin-radiant-strikes': { effects: [bonus('damage.melee', "'1d8 radiant'")] },
  'devotion-sacred-weapon': {
    buffs: [
      {
        id: 'sacred-weapon',
        name: 'Sacred Weapon',
        uses: 'channel-divinity',
        text: 'Add your Charisma modifier to attacks with one Melee weapon for 10 minutes.',
        effects: [bonus('attack.melee', 'max(1, cha)')],
      },
    ],
  },
  'ranger-favored-enemy': {
    effects: spells('hunters-mark'),
    resources: [res('favored-enemy', "Free Hunter's Mark", 'step(classLevel, 1,2, 5,3, 9,4, 13,5, 17,6)', 'long')],
  },
  'ranger-weapon-mastery': { choices: [mastery(2)] },
  'ranger-deft-explorer': {
    choices: [
      { ...expertise(1), id: 'deft-explorer', label: 'Deft Explorer expertise' },
      { id: 'languages', label: 'Deft Explorer languages', kind: 'language', count: '2' },
    ],
  },
  'ranger-fighting-style': {
    choices: [{ id: 'fighting-style', label: 'Fighting style', kind: 'feat', count: '1', from: 'fighting-style' }],
  },
  'ranger-extra-attack': attacks(2),
  'ranger-roving': {
    effects: [bonus('speed', 10, "armor != 'heavy'"), set('speed.climb', 'speed'), set('speed.swim', 'speed')],
  },
  'ranger-expertise': { choices: [expertise(2)] },
  'ranger-tireless': {
    note: '1d8 + {max(1, wis)} temporary HP',
    resources: [res('tireless', 'Tireless', 'max(1, wis)', 'long')],
  },
  'ranger-natures-veil': { resources: [res('natures-veil', "Nature's Veil", 'max(1, wis)', 'long')] },
  'ranger-feral-senses': { effects: [{ type: 'sense', name: 'Blindsight', range: 30 }] },
  'hunter-hunters-prey': {
    choices: [
      {
        id: 'hunters-prey',
        label: "Hunter's Prey",
        kind: 'option',
        count: '1',
        options: [
          opt(
            'Colossus Slayer',
            'Once a turn, a weapon hit on a creature missing any Hit Points deals an extra 1d8 damage.',
          ),
          opt(
            'Horde Breaker',
            'Once on each of your turns when you attack with a weapon, attack a different creature within 5 feet of the first target too.',
          ),
        ],
      },
    ],
  },
  'hunter-defensive-tactics': {
    choices: [
      {
        id: 'defensive-tactics',
        label: 'Defensive Tactics',
        kind: 'option',
        count: '1',
        options: [
          opt('Escape the Horde', 'Opportunity Attacks have Disadvantage against you.'),
          opt(
            'Multiattack Defense',
            'After a creature hits you, its other attack rolls against you this turn have Disadvantage.',
          ),
        ],
      },
    ],
  },
  'rogue-expertise': { choices: [expertise('step(classLevel, 1,2, 6,4)')] },
  'rogue-sneak-attack': { note: '{ceil(classLevel / 2)}d6' },
  'rogue-thieves-cant': {
    effects: prof('language', "Thieves' Cant"),
    choices: [{ id: 'language', label: "Thieves' Cant extra language", kind: 'language', count: '1' }],
  },
  'rogue-weapon-mastery': { choices: [mastery(2)] },
  'rogue-slippery-mind': { effects: prof('save', 'wis', 'cha') },
  'rogue-stroke-of-luck': { resources: [res('stroke-of-luck', 'Stroke of Luck', 1, 'short')] },
  'thief-second-story-work': { effects: [set('speed.climb', 'speed')] },
  'sorcerer-innate-sorcery': {
    resources: [res('innate-sorcery', 'Innate Sorcery', 2, 'long')],
    buffs: [
      {
        id: 'innate-sorcery',
        name: 'Innate Sorcery',
        uses: 'innate-sorcery',
        text: 'For 1 minute: +1 spell save DC and Advantage on attack rolls of Sorcerer spells.',
        effects: [bonus('spell-dc', 1), adv('spell-attack')],
      },
    ],
  },
  'sorcerer-font-of-magic': { resources: [res('sorcery-points', 'Sorcery Points', 'classLevel', 'long')] },
  'sorcerer-metamagic': { choices: [opts('metamagic', 'Metamagic', 'metamagic', 'step(classLevel, 2,2, 10,4, 17,6)')] },
  'sorcerer-sorcerous-restoration': {
    note: 'regain up to {floor(classLevel / 2)} points',
    resources: [res('sorcerous-restoration', 'Sorcerous Restoration', 1, 'long')],
  },
  'draconic-sorcery-draconic-resilience': {
    effects: [bonus('hp', 'classLevel'), { type: 'ac', formula: '10 + dex + cha' }],
  },
  'draconic-sorcery-elemental-affinity': {
    choices: [
      {
        id: 'affinity',
        label: 'Elemental Affinity',
        kind: 'option',
        count: '1',
        options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'].map((d) =>
          opt(d, `Resistance to ${d} damage, and add your Charisma modifier to one damage roll of ${d} spells.`, {
            effects: resist(d.toLowerCase()),
          }),
        ),
      },
    ],
  },
  'draconic-sorcery-dragon-wings': {
    resources: [res('dragon-wings', 'Dragon Wings', 1, 'long')],
    buffs: [{ id: 'dragon-wings', name: 'Dragon Wings', uses: 'dragon-wings', effects: [set('speed.fly', 60)] }],
  },
  'warlock-eldritch-invocations': {
    choices: [
      opts(
        'invocations',
        'Eldritch invocations',
        'eldritch-invocations',
        'step(classLevel, 1,1, 2,3, 5,5, 7,6, 9,7, 12,8, 15,9, 18,10)',
      ),
    ],
  },
  'warlock-magical-cunning': { resources: [res('magical-cunning', 'Magical Cunning', 1, 'long')] },
  'warlock-contact-patron': {
    effects: spells('contact-other-plane'),
    resources: [res('contact-patron', 'Contact Patron', 1, 'long')],
  },
  'warlock-mystic-arcanum': {
    choices: [
      [11, 6],
      [13, 7],
      [15, 8],
      [17, 9],
    ].map(([at, sl]): Choice => ({
      id: `arcanum-${sl}`,
      label: `Mystic Arcanum (level ${sl})`,
      kind: 'spell',
      count: `step(classLevel, ${at},1)`,
      from: ['warlock'],
      spellLevel: sl,
    })),
    resources: [
      [11, 6],
      [13, 7],
      [15, 8],
      [17, 9],
    ].map(([at, sl]) => res(`arcanum-${sl}`, `Mystic Arcanum (${sl}th)`, `step(classLevel, ${at},1)`, 'long')),
  },
  'fiend-patron-dark-ones-blessing': { note: '{max(1, cha + classLevel)} temporary HP' },
  'fiend-patron-dark-ones-own-luck': {
    resources: [res('dark-ones-own-luck', "Dark One's Own Luck", 'max(1, cha)', 'long')],
  },
  'fiend-patron-hurl-through-hell': { resources: [res('hurl-through-hell', 'Hurl Through Hell', 1, 'long')] },
  'wizard-arcane-recovery': {
    note: '{ceil(classLevel / 2)} levels of slots',
    resources: [res('arcane-recovery', 'Arcane Recovery', 1, 'long')],
  },
  'wizard-spell-mastery': {
    choices: [
      fromBook('mastery-1', 'Spell Mastery (level 1)', 1, 'ready', { only: ['action'] }),
      fromBook('mastery-2', 'Spell Mastery (level 2)', 2, 'ready', { only: ['action'] }),
    ],
  },
  'wizard-signature-spells': {
    choices: [fromBook('signature', 'Signature Spells', 3, 'ready', { count: '2' })],
    resources: [res('signature-spells', 'Signature Spells', 2, 'short')],
  },
  'wizard-scholar': {
    choices: [
      {
        ...expertise(1, ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion']),
        id: 'scholar',
        label: 'Scholar expertise',
      },
    ],
  },
  // Species traits
  'darkvision-60': { effects: [{ type: 'sense', name: 'Darkvision', range: 60 }] },
  'darkvision-120': { effects: [{ type: 'sense', name: 'Darkvision', range: 120 }] },
  'dwarven-resilience': { effects: [adv('save', 'against being poisoned'), ...resist('poison')] },
  'dwarven-toughness': { effects: [bonus('hp', 'level')] },
  stonecunning: { resources: [res('stonecunning', 'Stonecunning', 'prof', 'long')] },
  'draconic-flight': {
    resources: [res('draconic-flight', 'Draconic Flight', 1, 'long')],
    buffs: [
      { id: 'draconic-flight', name: 'Draconic Flight', uses: 'draconic-flight', effects: [set('speed.fly', 'speed')] },
    ],
  },
  'fey-ancestry': { effects: [adv('save', 'against being charmed')] },
  'keen-senses': { choices: [skills(1, 'Keen Senses skill', ['insight', 'perception', 'survival'], 'keen-senses')] },
  'gnomish-cunning': { effects: ['int', 'wis', 'cha'].map((a) => adv(`save.${a}`)) },
  brave: { effects: [adv('save', 'against being frightened')] },
  'large-form': {
    resources: [res('large-form', 'Large Form', 1, 'long')],
    buffs: [
      { id: 'large-form', name: 'Large Form', uses: 'large-form', effects: [adv('check.str'), bonus('speed', 10)] },
    ],
  },
  skillful: { choices: [skills(1, 'Skillful', undefined, 'skillful')] },
  versatile: { choices: [{ id: 'origin-feat', label: 'Origin feat', kind: 'feat', count: '1', from: 'origin' }] },
  'adrenaline-rush': { resources: [res('adrenaline-rush', 'Adrenaline Rush', 'prof', 'short')] },
  'relentless-endurance': { resources: [res('relentless-endurance', 'Relentless Endurance', 1, 'long')] },
  'otherworldly-presence': { effects: spells('thaumaturgy') },
  'high-elf-cantrip-versatility': {
    choices: [{ id: 'cantrip', label: 'High Elf cantrip', kind: 'spell', count: '1', from: ['wizard'], spellLevel: 0 }],
  },
  'wood-elf-speed-increase': { effects: [set('speed', 35)] },
  'gnomish-lineage-forest-gnome': {
    effects: spells('speak-with-animals'),
    resources: [res('forest-gnome', 'Free Speak with Animals', 'prof', 'long')],
  },
  'gnomish-lineage-rock-gnome': { effects: spells('prestidigitation') },
  // Feats
  alert: { effects: [bonus('initiative', 'prof')] },
  'magic-initiate': {
    choices: [
      {
        id: 'list',
        label: 'Magic Initiate spell list',
        kind: 'option',
        count: '1',
        options: ['cleric', 'druid', 'wizard'].map((c) =>
          opt(c[0].toUpperCase() + c.slice(1), `Two ${c} cantrips and a level 1 ${c} spell.`, {
            choices: [
              {
                id: 'cantrips',
                label: `Magic Initiate cantrips (${c})`,
                kind: 'spell',
                count: '2',
                from: [c],
                spellLevel: 0,
              },
              {
                id: 'spell',
                label: `Magic Initiate level 1 spell (${c})`,
                kind: 'spell',
                count: '1',
                from: [c],
                spellLevel: 1,
              },
            ],
            resources: [res('magic-initiate', 'Magic Initiate free cast', 1, 'long')],
          }),
        ),
      },
    ],
  },
  skilled: { choices: [skills(3, 'Skilled', undefined, 'skilled')] },
  grappler: {
    choices: [
      { id: 'grappler', label: 'Grappler ability increase', kind: 'ability', count: '1', from: ['str', 'dex'] },
    ],
  },
  archery: { effects: [bonus('attack.ranged', 2)] },
  defense: { effects: [bonus('ac', 1, "armor != 'none'")] },
  'boon-of-combat-prowess': {},
  'boon-of-fate': { resources: [res('boon-of-fate', 'Boon of Fate', 1, 'short')] },
};

/** 2014 fighting styles, shared by three classes. Imported packs can add to this list. */
export const FIGHTING_STYLES: Option[] = [
  opt('Archery', 'You gain a +2 bonus to attack rolls you make with ranged weapons.', {
    prereq: "class != 'paladin'",
    prereqText: 'Fighter or Ranger',
    effects: [bonus('attack.ranged', 2)],
  }),
  opt('Defense', 'While you are wearing armor, you gain a +1 bonus to AC.', {
    effects: [bonus('ac', 1, "armor != 'none'")],
  }),
  opt(
    'Dueling',
    'When you are wielding a melee weapon in one hand and no other weapons, you gain a +2 bonus to damage rolls with that weapon.',
    { effects: [bonus('damage.onehanded', 2)] },
  ),
  opt(
    'Great Weapon Fighting',
    'When you roll a 1 or 2 on a damage die for an attack with a melee weapon held in two hands, you can reroll the die once. The weapon must be two-handed or versatile.',
    { prereq: "class != 'ranger'", prereqText: 'Fighter or Paladin' },
  ),
  opt(
    'Protection',
    'When a creature you can see attacks a target other than you within 5 feet of you, you can use your reaction to impose disadvantage on the attack roll. You must be wielding a shield.',
    { prereq: "class != 'ranger'", prereqText: 'Fighter or Paladin' },
  ),
  opt(
    'Two-Weapon Fighting',
    'When you engage in two-weapon fighting, you can add your ability modifier to the damage of the second attack.',
    { prereq: "class != 'paladin'", prereqText: 'Fighter or Ranger' },
  ),
];
export const FAVORED_ENEMIES = [
  'Aberrations',
  'Beasts',
  'Celestials',
  'Constructs',
  'Dragons',
  'Elementals',
  'Fey',
  'Fiends',
  'Giants',
  'Monstrosities',
  'Oozes',
  'Plants',
  'Undead',
  'Two humanoid races',
].map((n) =>
  opt(n, 'Advantage on Survival checks to track them and Intelligence checks to recall information about them.'),
);
export const FAVORED_TERRAINS = ['Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp'].map((n) =>
  opt(n, 'Double proficiency on related Intelligence and Wisdom checks you are proficient in, and easier travel.'),
);

/** Effects for 2014 invocations, by feature index. */
export const INVOCATION_EFFECTS_2014: Record<string, Partial<Option>> = {
  'armor-of-shadows': { effects: spells('mage-armor') },
  'beguiling-influence': { effects: prof('skill', 'deception', 'persuasion') },
  'devils-sight': { effects: [{ type: 'sense', name: "Devil's Sight", range: 120 }] },
  'fiendish-vigor': { effects: spells('false-life') },
  'eldritch-sight': { effects: spells('detect-magic') },
  'beast-speech': { effects: spells('speak-with-animals') },
  'thirsting-blade': { effects: [{ type: 'attacks', count: '2' }] },
  'mask-of-many-faces': { effects: spells('disguise-self') },
  'misty-visions': { effects: spells('silent-image') },
};

const inv = (
  name: string,
  text: string,
  need?: { lv?: number; has?: string; hasName?: string },
  extra: Partial<Option> = {},
): Option =>
  opt(name, text, {
    ...(need
      ? {
          prereq: [need.lv ? `level('warlock') >= ${need.lv}` : '', need.has ? `has('${need.has}')` : '']
            .filter(Boolean)
            .join(' and '),
          prereqText: [need.lv ? `Warlock level ${need.lv}` : '', need.hasName ?? ''].filter(Boolean).join(', '),
        }
      : {}),
    ...extra,
  });
const blade = { has: 'pact-of-the-blade', hasName: 'Pact of the Blade' };
/** The 2024 lists aren't in the source data, so these are short summaries of the SRD 5.2 options. */
export const INVOCATIONS_2024: Option[] = [
  inv(
    'Agonizing Blast',
    'Choose a damaging Warlock cantrip you know: add your Charisma modifier to its damage rolls.',
    { lv: 2 },
  ),
  inv('Armor of Shadows', 'You can cast Mage Armor on yourself without a spell slot.', undefined, {
    effects: spells('mage-armor'),
  }),
  inv(
    'Ascendant Step',
    'You can cast Levitate on yourself without a spell slot.',
    { lv: 5 },
    { effects: spells('levitate') },
  ),
  inv(
    "Devil's Sight",
    'You see normally in Dim Light and Darkness, magical or not, within 120 feet.',
    { lv: 2 },
    { effects: [{ type: 'sense', name: "Devil's Sight", range: 120 }] },
  ),
  inv(
    'Devouring Blade',
    'Thirsting Blade gives you two extra attacks instead of one.',
    { lv: 12, has: 'thirsting-blade', hasName: 'Thirsting Blade' },
    { effects: [{ type: 'attacks', count: '3' }] },
  ),
  inv('Eldritch Mind', 'Advantage on Constitution saves to maintain Concentration.', undefined, {
    effects: [adv('save.con', 'to maintain Concentration')],
  }),
  inv(
    'Eldritch Smite',
    'Once a turn when you hit with your pact weapon, spend a Pact Magic slot to deal 1d8 Force damage plus 1d8 per slot level, and knock a Huge or smaller target Prone.',
    { lv: 5, ...blade },
  ),
  inv(
    'Eldritch Spear',
    'Choose a damaging Warlock cantrip with a range of 10+ feet: its range grows by 30 feet times your Warlock level.',
    { lv: 2 },
  ),
  inv(
    'Fiendish Vigor',
    'You can cast False Life on yourself without a spell slot, always gaining the highest result.',
    { lv: 2 },
    { effects: spells('false-life') },
  ),
  inv(
    'Gaze of Two Minds',
    'As a Bonus Action, perceive through the senses of a willing creature you touch, and cast spells from its space while it is within 60 feet.',
    { lv: 5 },
  ),
  inv(
    'Gift of the Depths',
    'You breathe underwater and gain a Swim Speed equal to your Speed. You can cast Water Breathing once per Long Rest without a slot.',
    { lv: 5 },
    { effects: [set('speed.swim', 'speed'), ...spells('water-breathing')] },
  ),
  inv(
    'Gift of the Protectors',
    'Creatures named in your Book of Shadows drop to 1 Hit Point instead of 0, once per Long Rest.',
    { lv: 9, has: 'pact-of-the-tome', hasName: 'Pact of the Tome' },
  ),
  inv(
    'Investment of the Chain Master',
    'Your familiar gains a 40-foot Fly or Swim Speed, attacks as your Bonus Action, uses your save DC, and can be protected with your Reaction.',
    { lv: 5, has: 'pact-of-the-chain', hasName: 'Pact of the Chain' },
  ),
  inv(
    'Lessons of the First Ones',
    'You gain an Origin feat of your choice.',
    { lv: 2 },
    {
      choices: [
        { id: 'origin-feat', label: 'Lessons of the First Ones feat', kind: 'feat', count: '1', from: 'origin' },
      ],
    },
  ),
  inv(
    'Lifedrinker',
    'Once a turn, a pact weapon hit deals an extra 1d6 Necrotic, Psychic or Radiant damage, and you can spend a Hit Die to heal.',
    { lv: 9, ...blade },
  ),
  inv(
    'Mask of Many Faces',
    'You can cast Disguise Self without a spell slot.',
    { lv: 2 },
    { effects: spells('disguise-self') },
  ),
  inv(
    'Master of Myriad Forms',
    'You can cast Alter Self without a spell slot.',
    { lv: 5 },
    { effects: spells('alter-self') },
  ),
  inv(
    'Misty Visions',
    'You can cast Silent Image without a spell slot.',
    { lv: 2 },
    { effects: spells('silent-image') },
  ),
  inv('One with Shadows', 'In Dim Light or Darkness, you can cast Invisibility on yourself without a spell slot.', {
    lv: 5,
  }),
  inv(
    'Otherworldly Leap',
    'You can cast Jump on yourself without a spell slot.',
    { lv: 2 },
    { effects: spells('jump') },
  ),
  inv(
    'Pact of the Blade',
    'Conjure or bond with a pact weapon: you are proficient with it, can use Charisma for its attack and damage rolls, and can change its damage to Necrotic, Psychic or Radiant.',
  ),
  inv(
    'Pact of the Chain',
    'You learn Find Familiar and cast it as a Magic action without a slot, with special forms to choose from.',
    undefined,
    { effects: spells('find-familiar') },
  ),
  inv(
    'Pact of the Tome',
    'You conjure a Book of Shadows holding three cantrips and two level 1 rituals from any class.',
    undefined,
    {
      choices: [
        { id: 'cantrips', label: 'Book of Shadows cantrips', kind: 'spell', count: '3', spellLevel: 0 },
        { id: 'rituals', label: 'Book of Shadows rituals (level 1)', kind: 'spell', count: '2', spellLevel: 1 },
      ],
    },
  ),
  inv(
    'Repelling Blast',
    'Choose a Warlock cantrip with an attack roll: hits push a Large or smaller target up to 10 feet away.',
    { lv: 2 },
  ),
  inv(
    'Thirsting Blade',
    'You can attack twice with your pact weapon when you take the Attack action.',
    { lv: 5, ...blade },
    { effects: [{ type: 'attacks', count: '2' }] },
  ),
  inv(
    'Visions of Distant Realms',
    'You can cast Arcane Eye without a spell slot.',
    { lv: 9 },
    { effects: spells('arcane-eye') },
  ),
  inv(
    'Whispers of the Grave',
    'You can cast Speak with Dead without a spell slot.',
    { lv: 7 },
    { effects: spells('speak-with-dead') },
  ),
  inv(
    'Witch Sight',
    'You have Truesight with a range of 30 feet.',
    { lv: 15 },
    { effects: [{ type: 'sense', name: 'Truesight', range: 30 }] },
  ),
];
export const METAMAGIC_2024: Option[] = [
  opt(
    'Careful Spell',
    '1 point: chosen creatures (up to your Charisma modifier) succeed on the save, and take no damage if they would take half.',
  ),
  opt('Distant Spell', '1 point: double a range of 5+ feet, or turn Touch into 30 feet.'),
  opt(
    'Empowered Spell',
    '1 point: reroll damage dice up to your Charisma modifier. Can be combined with another option.',
  ),
  opt(
    'Extended Spell',
    '1 point: double a duration of 1+ minute (up to 24 hours), with Advantage on saves to keep Concentration on it.',
  ),
  opt('Heightened Spell', '2 points: one target has Disadvantage on its saves against the spell.'),
  opt('Quickened Spell', '2 points: cast a spell with a casting time of an action as a Bonus Action.'),
  opt('Seeking Spell', '1 point: reroll a missed spell attack. Can be combined with another option.'),
  opt('Subtle Spell', '1 point: cast without Verbal, Somatic or most Material components.'),
  opt(
    'Transmuted Spell',
    '1 point: change Acid, Cold, Fire, Lightning, Poison or Thunder damage to another type on that list.',
  ),
  opt(
    'Twinned Spell',
    '1 point: for a spell that can target an extra creature with a higher slot, raise its effective level by 1.',
  ),
];

const both = (e: Effect[]) => ({ '2014': e, '2024': e });
/** Spells and situations that change your numbers while they last. Those named after a spell are offered when it is cast. */
export const BUFFS: {
  id: string;
  name: string;
  text: string;
  concentration?: boolean;
  effects: Record<'2014' | '2024', Effect[]>;
}[] = [
  {
    id: 'mage-armor',
    name: 'Mage Armor',
    text: 'Base AC 13 + Dexterity while wearing no armor.',
    effects: both([{ type: 'ac', formula: '13 + dex' }]),
  },
  {
    id: 'shield',
    name: 'Shield (spell)',
    text: '+5 AC until the start of your next turn.',
    effects: both([bonus('ac', 5)]),
  },
  {
    id: 'shield-of-faith',
    name: 'Shield of Faith',
    text: '+2 AC.',
    concentration: true,
    effects: both([bonus('ac', 2)]),
  },
  {
    id: 'bless',
    name: 'Bless',
    text: '+1d4 to attack rolls and saves.',
    concentration: true,
    effects: both([bonus('attack', "'1d4'"), bonus('spell-attack', "'1d4'"), bonus('save', "'1d4'")]),
  },
  {
    id: 'guidance',
    name: 'Guidance',
    text: '+1d4 to an ability check.',
    concentration: true,
    effects: both([bonus('check', "'1d4'")]),
  },
  {
    id: 'haste',
    name: 'Haste',
    text: '+2 AC, double speed, advantage on Dexterity saves.',
    concentration: true,
    effects: both([bonus('ac', 2), bonus('speed', 'speed'), adv('save.dex')]),
  },
  {
    id: 'barkskin',
    name: 'Barkskin',
    text: 'AC is at least 16 (2014) or 17 (2024).',
    effects: {
      '2014': [{ type: 'ac', formula: '16 - if(shield, 2, 0)', when: 'true' }],
      '2024': [{ type: 'ac', formula: '17 - if(shield, 2, 0)', when: 'true' }],
    },
  },
  { id: 'longstrider', name: 'Longstrider', text: '+10 feet of speed.', effects: both([bonus('speed', 10)]) },
  {
    id: 'hunters-mark',
    name: "Hunter's Mark",
    text: '+1d6 damage to the marked target.',
    concentration: true,
    effects: {
      '2014': [bonus('damage.weapon', "'1d6'"), bonus('damage.unarmed', "'1d6'")],
      '2024': [bonus('damage', "'1d6 force'")],
    },
  },
  {
    id: 'hex',
    name: 'Hex',
    text: '+1d6 necrotic damage to the cursed target.',
    concentration: true,
    effects: both([bonus('damage', "'1d6 necrotic'")]),
  },
  {
    id: 'divine-favor',
    name: 'Divine Favor',
    text: '+1d4 radiant weapon damage.',
    effects: {
      // a weapon attack includes unarmed strikes in 2014; the 2024 spell names weapons only
      '2014': [bonus('damage.weapon', "'1d4 radiant'"), bonus('damage.unarmed', "'1d4 radiant'")],
      '2024': [bonus('damage.weapon', "'1d4 radiant'")],
    },
  },
  {
    id: 'magic-weapon',
    name: 'Magic Weapon',
    text: '+1 to attack and damage.',
    effects: both([bonus('attack.weapon', 1), bonus('damage.weapon', 1)]),
  },
  { id: 'aid', name: 'Aid', text: '+5 maximum Hit Points (cast at 2nd level).', effects: both([bonus('hp', 5)]) },
  { id: 'fly', name: 'Fly', text: 'Fly speed of 60 feet.', concentration: true, effects: both([set('speed.fly', 60)]) },
  {
    id: 'enlarge-reduce',
    name: 'Enlarge',
    text: '+1d4 damage with weapons and unarmed strikes, advantage on Strength checks and saves.',
    concentration: true,
    effects: both([
      bonus('damage.weapon', "'1d4'"),
      bonus('damage.unarmed', "'1d4'"),
      adv('check.str'),
      adv('save.str'),
    ]),
  },
  {
    id: 'reduced',
    name: 'Reduce',
    text: '−1d4 damage with weapons and unarmed strikes (at least 1), disadvantage on Strength checks and saves.',
    effects: both([
      bonus('damage.weapon', "'-1d4'"),
      bonus('damage.unarmed', "'-1d4'"),
      { type: 'advantage', on: 'check.str', dis: true },
      { type: 'advantage', on: 'save.str', dis: true },
    ]),
  },
  {
    id: 'stoneskin',
    name: 'Stoneskin',
    text: 'Resistance to bludgeoning, piercing and slashing.',
    concentration: true,
    effects: both(CORE3),
  },
  {
    id: 'half-cover',
    name: 'Half cover',
    text: '+2 AC and Dexterity saves.',
    effects: both([bonus('ac', 2), bonus('save.dex', 2)]),
  },
  {
    id: 'three-quarters-cover',
    name: 'Three-quarters cover',
    text: '+5 AC and Dexterity saves.',
    effects: both([bonus('ac', 5), bonus('save.dex', 5)]),
  },
  {
    id: 'bane',
    name: 'Bane',
    text: '−1d4 to attack rolls and saves.',
    effects: both([bonus('attack', "'-1d4'"), bonus('save', "'-1d4'")]),
  },
];
export type { Buff };

/** Magic items whose effect the engine can apply (both editions). */
export const ITEM_EFFECTS: Record<string, Effect[]> = {
  'ring-of-protection': [bonus('ac', 1), bonus('save', 1)],
  'cloak-of-protection': [bonus('ac', 1), bonus('save', 1)],
  'bracers-of-defense': [bonus('ac', 2, "armor == 'none' and not shield")],
  'bracers-of-archery': [bonus('damage.longbow', 2), bonus('damage.shortbow', 2)],
  'gauntlets-of-ogre-power': [set('score.str', 19)],
  'headband-of-intellect': [set('score.int', 19)],
  'amulet-of-health': [set('score.con', 19)],
  'stone-of-good-luck-luckstone': [bonus('check', 1), bonus('save', 1)],
  'boots-of-striding-and-springing': [set('speed', 30)],
  'cloak-of-elvenkind': [adv('skill.stealth')],
  'eyes-of-the-eagle': [adv('skill.perception', 'relying on sight')],
  'robe-of-the-archmagi': [{ type: 'ac', formula: '15 + dex' }, bonus('spell-dc', 2), bonus('spell-attack', 2)],
  'winged-boots': [set('speed.fly', 'speed')],
};

/** The 2024 source lists these as one entry with a table. */
const GIANTS: [string, number, string][] = [
  ['Hill', 21, 'Rare'],
  ['Frost', 23, 'Very Rare'],
  ['Stone', 23, 'Very Rare'],
  ['Fire', 25, 'Very Rare'],
  ['Cloud', 27, 'Legendary'],
  ['Storm', 29, 'Legendary'],
];
export const EXTRA_ITEMS_2024: Item[] = [
  ...(
    [
      ['Potion of Healing', '2d4 + 2', 'Common'],
      ['Potion of Greater Healing', '4d4 + 4', 'Uncommon'],
      ['Potion of Superior Healing', '8d4 + 8', 'Rare'],
      ['Potion of Supreme Healing', '10d4 + 20', 'Very Rare'],
    ] as const
  ).map(([name, roll, rarity]): Item => ({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    kind: 'magic',
    category: 'Potions',
    rarity,
    attunement: false,
    text: `As a Bonus Action, you can drink it or give it to another creature within 5 feet of yourself. The drinker regains ${roll} Hit Points.`,
    actions: [{ id: 'drink', name: `Drink ${name}`, time: 'bonus', roll, effect: 'heal', consume: true }],
  })),
  ...GIANTS.map(([g, n, rarity]): Item => ({
    id: `belt-of-${g.toLowerCase()}-giant-strength`,
    name: `Belt of ${g} Giant Strength`,
    kind: 'magic',
    category: 'Wondrous Items',
    rarity,
    attunement: true,
    text: `While wearing this belt, your Strength changes to ${n}. The item has no effect on you if your Strength without the belt is equal to or greater than the belt’s score.`,
  })),
  ...GIANTS.map(([g, n, rarity]): Item => ({
    id: `potion-of-${g.toLowerCase()}-giant-strength`,
    name: `Potion of ${g} Giant Strength`,
    kind: 'magic',
    category: 'Potions',
    rarity:
      g === 'Hill'
        ? 'Uncommon'
        : g === 'Fire'
          ? 'Rare'
          : g === 'Frost' || g === 'Stone'
            ? 'Rare'
            : rarity === 'Legendary' && g === 'Cloud'
              ? 'Very Rare'
              : rarity,
    attunement: false,
    text: `When you drink this potion, your Strength score changes to ${n} for 1 hour. The potion has no effect on you if your Strength is equal to or greater than that score.`,
  })),
];

/** Tool uses the structured data leaves out or has wrong. */
export const TOOL_USES_2024: Record<string, [string, number][]> = {
  'brewers-supplies': [
    ['Detect poisoned drink', 15],
    ['Identify alcohol', 10],
  ],
  'glassblowers-tools': [['Discern what a glass object held in the past 24 hours', 15]],
};

/** Prices, weights and weapon numbers the structured data has wrong. Ammunition weighs what one piece does. */
/** Kinds of equipment, as a choice reads. */
export const KIND_NAMES: Record<string, string> = {
  'holy-symbols': 'a holy symbol',
  'arcane-foci': 'an arcane focus',
  'druidic-foci': 'a druidic focus',
  'musical-instruments': 'a musical instrument',
  'gaming-sets': 'a gaming set',
  'artisans-tools': 'artisan’s tools',
  'simple-weapons': 'any simple weapon',
};
/** Spells on the wrong class lists in the source files, checked against the lists in the SRD. */
export const SPELL_LISTS: Record<string, Record<string, string[]>> = {
  '2014': {
    'faerie-fire': ['bard', 'druid'],
    divination: ['cleric'],
    'arcane-eye': ['wizard'],
    'meld-into-stone': ['cleric', 'druid'],
    'create-food-and-water': ['cleric', 'paladin'],
  },
};
/** Spell numbers the source files got wrong, by edition and class. Checked against the class tables of the SRD. */
export const SPELL_FIXES: Record<string, Record<string, { cantrips?: string; count?: string }>> = {
  '2024': {
    druid: { cantrips: 'step(classLevel, 1,2, 4,3, 10,4)' },
    wizard: {
      count:
        'step(classLevel, 1,4, 2,5, 3,6, 4,7, 5,9, 6,10, 7,11, 8,12, 9,14, 10,15, 11,16, 13,17, 14,18, 15,19, 16,21, 17,22, 18,23, 19,24, 20,25)',
    },
  },
};
/** Items the source files got wrong or left out of a class's first gear option: [position, how many to replace, item or kind]. */
export const GEAR_FIXES: Record<string, Record<string, [at: number, drop: number, what: string]>> = {
  '2024': { bard: [2, 0, 'musical-instruments'], sorcerer: [0, 1, 'spear'] },
};
export const ITEM_FIXES: Record<
  '2014' | '2024',
  Record<string, Partial<Omit<Item, 'weapon'>> & { weapon?: Partial<NonNullable<Item['weapon']>> }>
> = {
  2014: {
    arrow: { cost: '1 gp for 20', weight: 0.05 },
    'blowgun-needle': { cost: '1 gp for 50', weight: 0.02 },
    'crossbow-bolt': { cost: '1 gp for 20', weight: 0.075 },
    'sling-bullet': { cost: '4 cp for 20', weight: 0.075 },
    'spike-iron': { cost: '1 gp for 10', weight: 0.5 },
    caltrops: { cost: '1 gp' },
  },
  2024: {
    arrows: { cost: '1 gp for 20', weight: 0.05 },
    bolts: { cost: '1 gp for 20', weight: 0.075 },
    'bullets-firearm': { cost: '3 gp for 10', weight: 0.2 },
    'bullets-sling': { cost: '4 cp for 20', weight: 0.075 },
    needles: { cost: '1 gp for 50', weight: 0.02 },
    'alchemists-fire': { cost: '50 gp' },
    basket: { cost: '4 sp' },
    bedroll: { cost: '1 gp', weight: 7 },
    blanket: { cost: '5 sp' },
    'burglars-pack': { weight: 42 },
    caltrops: { cost: '1 gp' },
    chain: { weight: 10 },
    'chain-shirt': { weight: 20 },
    chest: { cost: '5 gp', weight: 25 },
    'climbers-kit': { weight: 12 },
    'clothes-fine': { weight: 6 },
    'clothes-travelers': { cost: '2 gp' },
    'component-pouch': { cost: '25 gp', weight: 2 },
    dart: { cost: '5 cp' },
    'diplomat-pack': { weight: 39 },
    'entertainers-pack': { weight: 58.5 },
    'hand-crossbow': { cost: '75 gp', weight: 3 },
    javelin: { cost: '5 sp' },
    lance: { weapon: { properties: ['Heavy', 'Reach', 'Two-Handed (unless mounted)'] } },
    longbow: { cost: '50 gp' },
    mace: { weight: 4 },
    parchment: { cost: '1 sp' },
    pike: { weight: 18 },
    'poisoners-kit': { cost: '50 gp' },
    robe: { weight: 4 },
    sack: { weight: 0.5 },
    sling: { weapon: { type: 'bludgeoning' } },
    spear: { cost: '1 gp', weight: 3 },
    'spikes-iron': { weight: 5 },
    trident: { weapon: { dice: '1d8', versatile: '1d10' } },
    viol: { weight: 1 },
  },
};
