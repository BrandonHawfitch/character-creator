/**
 * What well-known crafting features make, in numbers. Imported pages only describe these in words, so they are recognised
 * by name. A pack can also spell them out itself (`makes`), and then nothing is added.
 */
import { TOOLS } from './engine.ts';
import {
  type Action,
  type Choice,
  type Effect,
  type Fit,
  type Making,
  type Mechanics,
  type Option,
  SKILLS,
} from './types.ts';
import { DAMAGE, slug } from './util.ts';

/** +1, and +2 from the tenth level of the class. */
const PLUS = 'step(classLevel, 1,1, 10,2)';
const charges = (name: string, max: string, regain?: string) => [
  { id: 'charges', name: `${name} charges`, max, reset: 'long' as const, ...(regain ? { regain } : {}) },
];
const act = (id: string, name: string, time: Action['time'], text: string, more: Partial<Action> = {}): Action => ({
  id,
  name,
  time,
  text,
  ...more,
});
type Known = Omit<Making, 'id' | 'name'>;
const spend = { uses: 'charges' };

export const INFUSIONS: Record<string, Known> = {
  'arcane-propulsion-armor': {
    on: ['armor'],
    attunement: true,
    effects: [
      { type: 'bonus', target: 'speed', value: '5' },
      {
        type: 'weapon',
        id: 'propulsion-gauntlet',
        name: 'Propulsion gauntlet',
        die: '8',
        damage: 'force',
        range: '20/60 ft',
        properties: ['Thrown'],
        text: 'Needs an empty hand. Thrown, it flies back right away.',
      },
    ],
  },
  'armor-of-magical-strength': {
    on: ['armor'],
    attunement: true,
    resources: charges('Armor of Magical Strength', '6', '1d6'),
    actions: [
      act('strength', 'Magical strength', 'free', 'Add your Intelligence modifier to a Strength check or save.', spend),
      act('stand', 'Stay on your feet', 'reaction', 'Avoid being knocked prone.', spend),
    ],
  },
  'boots-of-the-winding-path': {
    on: ['boots'],
    attunement: true,
    actions: [
      act('path', 'Winding path', 'bonus', 'Teleport up to 15 feet to a free space you were in earlier this turn.'),
    ],
  },
  'enhanced-arcane-focus': {
    on: ['focus'],
    attunement: true,
    effects: [{ type: 'bonus', target: 'spell-attack', value: PLUS }],
  },
  'enhanced-defense': { on: ['armor', 'shield'], bonus: PLUS },
  'enhanced-weapon': { on: ['weapon'], bonus: PLUS },
  'helm-of-awareness': {
    on: ['helmet'],
    attunement: true,
    effects: [{ type: 'advantage', on: 'initiative' }],
  },
  'homunculus-servant': {
    body: { ac: '13', hp: '1 + int + classLevel', speed: '20 ft., fly 30 ft.' },
    actions: [
      act('strike', 'Homunculus: Force Strike', 'bonus', 'It attacks a target within 30 feet of it, on your command.', {
        attack: 'spellAttack',
        roll: '1d4 + {prof}',
        effect: 'damage',
        damageType: 'force',
      }),
    ],
  },
  'mind-sharpener': {
    on: ['armor', 'robe'],
    resources: charges('Mind Sharpener', '4', '1d4'),
    actions: [
      act(
        'focus',
        'Mind sharpener',
        'reaction',
        'Succeed on a Constitution save to keep concentrating that you just failed.',
        spend,
      ),
    ],
  },
  'radiant-weapon': {
    on: ['weapon'],
    attunement: true,
    bonus: '1',
    resources: charges('Radiant Weapon', '4', '1d4'),
    actions: [
      act(
        'light',
        'Radiant weapon: light',
        'bonus',
        'It sheds bright light for 30 feet and dim light for 30 more, or goes out.',
      ),
      act(
        'blind',
        'Radiant weapon: blind',
        'reaction',
        'Right after an attack hits you: the attacker saves or is blinded until the end of its next turn.',
        {
          ...spend,
          save: 'con',
          dc: 'makerDc',
        },
      ),
    ],
  },
  'repeating-shot': { on: ['ammunition'], attunement: true, bonus: '1', endless: true },
  'repulsion-shield': {
    on: ['shield'],
    attunement: true,
    bonus: '1',
    resources: charges('Repulsion Shield', '4', '1d4'),
    actions: [
      act(
        'push',
        'Repulsion shield',
        'reaction',
        'Right after a melee attack hits you: push the attacker up to 15 feet away.',
        spend,
      ),
    ],
  },
  'resistant-armor': {
    on: ['armor'],
    attunement: true,
    pick: {
      label: 'Resists',
      from: ['acid', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'poison', 'psychic', 'radiant', 'thunder'],
    },
    effects: [{ type: 'defense', kind: 'resistance', value: '{pick}' }],
  },
  'returning-weapon': { on: ['thrown'], bonus: '1' },
  'spell-refueling-ring': {
    on: ['ring'],
    attunement: true,
    resources: charges('Spell-Refueling Ring', '1'),
    actions: [
      act('refuel', 'Spell-refueling ring', 'action', 'Recover one spent spell slot of 3rd level or lower.', spend),
    ],
  },
};

/** Which items can be replicated from which level on. */
const REPLICATE: [number, string][] = [
  [
    2,
    'Alchemy Jug, Bag of Holding, Cap of Water Breathing, Goggles of Night, Rope of Climbing, Sending Stones, Wand of Magic Detection, Wand of Secrets',
  ],
  [
    6,
    'Boots of Elvenkind, Cloak of Elvenkind, Cloak of the Manta Ray, Eyes of Charming, Gloves of Thievery, Lantern of Revealing, Pipes of Haunting, Ring of Water Walking',
  ],
  [
    10,
    'Boots of Striding and Springing, Boots of the Winterlands, Bracers of Archery, Brooch of Shielding, Cloak of Protection, Eyes of the Eagle, Gauntlets of Ogre Power, Gloves of Missile Snaring, Gloves of Swimming and Climbing, Hat of Disguise, Headband of Intellect, Helm of Telepathy, Medallion of Thoughts, Necklace of Adaptation, Periapt of Wound Closure, Pipes of the Sewers, Quiver of Ehlonna, Ring of Jumping, Ring of Mind Shielding, Slippers of Spider Climbing, Ventilating Lungs, Winged Boots',
  ],
  [
    14,
    'Amulet of Health, Arcane Propulsion Arm, Belt of Hill Giant Strength, Boots of Levitation, Boots of Speed, Bracers of Defense, Cloak of the Bat, Dimensional Shackles, Gem of Seeing, Horn of Blasting, Ring of Free Action, Ring of Protection, Ring of the Ram',
  ],
];

const drink = (id: string, text: string, more: Partial<Action> = {}): Action[] => [
  act(id, 'Drink the elixir', 'action', text, { consume: true, ...more }),
];
/** By the feature's name. */
const FEATURES: Record<string, (resource?: string) => (Known & { id: string; name?: string })[]> = {
  'magical-tinkering': () => [
    {
      id: 'object',
      name: 'Tinkered object',
      count: 'max(1, int)',
      kinds: [
        { id: 'light', name: 'Light', text: 'Bright light for 5 feet, and dim light for 5 more.' },
        { id: 'message', name: 'Recorded message', text: 'Plays up to 6 seconds of speech when tapped.' },
        { id: 'sense', name: 'Smell or sound', text: 'Gives it off all the time, up to 10 feet away.' },
        { id: 'picture', name: 'Picture or text', text: 'Shown on one side of it.' },
      ],
    },
  ],
  'the-right-tool-for-the-job': () => [
    {
      id: 'tools',
      name: 'Conjured tools',
      count: '1',
      items: ['tools'],
      text: 'They vanish when you make another set.',
    },
  ],
  'spell-storing-item': () => [
    {
      id: 'store',
      name: 'Spell-Storing Item',
      on: ['weapon', 'focus'],
      count: '1',
      spell: { classes: ['artificer'], max: 2 },
      text: 'Whoever holds it can cast the stored spell with an action. It uses its maker’s spellcasting.',
      resources: [{ id: 'charges', name: 'Stored spell', max: 'max(2, 2 * makerInt)', reset: 'none' }],
      actions: [
        act('cast', 'Cast the stored spell', 'action', 'No slot needed. It can still need concentration.', {
          ...spend,
          spell: '{pick}',
        }),
      ],
    },
  ],
  'eldritch-cannon': (uses) => [
    {
      id: 'cannon',
      name: 'Eldritch cannon',
      count: 'step(classLevel, 3,1, 15,2)',
      until: 'long',
      ...(uses ? { uses } : {}),
      body: { ac: '18', hp: '5 * classLevel', speed: 'walk or climb 15 ft. when you activate it' },
      text: 'Lasts an hour. The first one after a long rest is free; after that it costs a spell slot. You activate it with a bonus action while within 60 feet of it.',
      kinds: [
        {
          id: 'flamethrower',
          name: 'Flamethrower',
          text: '15-foot cone, half damage on a successful save.',
          actions: [
            act(
              'fire',
              'Cannon: flamethrower',
              'bonus',
              'Everyone in a 15-foot cone saves, taking half on a success.',
              {
                save: 'dex',
                roll: '{step(classLevel, 3,2, 9,3)}d8',
                effect: 'damage',
                damageType: 'fire',
              },
            ),
          ],
        },
        {
          id: 'ballista',
          name: 'Force ballista',
          text: 'Ranged spell attack up to 120 feet. A hit also pushes 5 feet.',
          actions: [
            act(
              'shoot',
              'Cannon: force ballista',
              'bonus',
              'Up to 120 feet from the cannon. A hit pushes the target 5 feet away.',
              {
                attack: 'spellAttack',
                roll: '{step(classLevel, 3,2, 9,3)}d8',
                effect: 'damage',
                damageType: 'force',
              },
            ),
          ],
        },
        {
          id: 'protector',
          name: 'Protector',
          text: 'Temporary hit points for you and allies within 10 feet.',
          actions: [
            act(
              'guard',
              'Cannon: protector',
              'bonus',
              'You and everyone you choose within 10 feet of the cannon gain this many.',
              {
                roll: '1d8 + {max(1, int)}',
                effect: 'temp',
              },
            ),
          ],
        },
      ],
    },
  ],
  'arcane-firearm': () => [
    {
      id: 'firearm',
      name: 'Arcane Firearm',
      on: ['focus'],
      count: '1',
      text: 'When you cast an artificer spell through it, add 1d8 to one of its damage rolls.',
      actions: [
        act('boost', 'Arcane firearm', 'free', 'Extra damage on one roll of an artificer spell cast through it.', {
          roll: '1d8',
          effect: 'damage',
        }),
      ],
    },
  ],
  'hex-warrior': () => [
    {
      id: 'hex',
      name: 'Hex Warrior',
      on: ['one-handed'],
      count: '1',
      until: 'long',
      ability: 'cha',
      text: 'You attack with it using Charisma, if that is better. It lasts until your next long rest.',
    },
  ],
  'steel-defender': () => [
    {
      id: 'defender',
      name: 'Steel defender',
      count: '1',
      body: { ac: 'step(classLevel, 3,15, 15,17)', hp: '2 + int + 5 * classLevel', speed: '40 ft.' },
      text: 'Acts right after you. It only Dodges unless you use a bonus action to command it.',
      resources: [{ id: 'repair', name: 'Defender’s repairs', max: '3', reset: 'long' }],
      actions: [
        act('rend', 'Defender: rend', 'bonus', 'A melee attack against someone within 5 feet of it, on your command.', {
          attack: 'spellAttack',
          roll: '1d8 + {prof}',
          effect: 'damage',
          damageType: 'force',
        }),
        act(
          'repair',
          'Defender: repair',
          'bonus',
          'It mends itself, or a construct or object within 5 feet, by this much.',
          {
            uses: 'repair',
            roll: '2d8 + {prof}',
          },
        ),
        act(
          'deflect',
          'Defender: deflect attack',
          'reaction',
          'An attack on someone else within 5 feet of it is made with disadvantage. This is its reaction, not yours.',
        ),
      ],
    },
  ],
  'arcane-armor': () => [
    {
      id: 'armor',
      name: 'Arcane Armor',
      on: ['armor'],
      count: '1',
      parts: { level: 9, of: ['armor', 'boots', 'helmet', 'weapon'] },
      effects: [{ type: 'bonus', target: 'ignore-strength', value: '1' }],
      text: 'It ignores the Strength it would need, works as your spellcasting focus, covers you completely if you like, and can’t be taken off against your will.',
    },
  ],
  'experimental-elixir': () => [
    {
      id: 'elixir',
      name: 'Experimental elixir',
      carried: true,
      random: true,
      until: 'long',
      text: 'The ones you make at the end of a long rest are free: one, two from 6th level, three from 15th. Any more cost a spell slot each, and you choose their effect.',
      kinds: [
        {
          id: 'healing',
          name: 'Healing',
          actions: drink('heal', 'Regain hit points.', { roll: '2d4 + {makerInt}', effect: 'heal' }),
        },
        {
          id: 'swiftness',
          name: 'Swiftness',
          actions: drink('swift', 'Your walking speed is 10 feet higher for 1 hour.'),
        },
        { id: 'resilience', name: 'Resilience', actions: drink('resist', 'You have +1 AC for 10 minutes.') },
        {
          id: 'boldness',
          name: 'Boldness',
          actions: drink('bold', 'For 1 minute, add 1d4 to every attack roll and saving throw.', { buff: 'bless' }),
        },
        { id: 'flight', name: 'Flight', actions: drink('fly', 'You can fly at a speed of 10 feet for 10 minutes.') },
        {
          id: 'transformation',
          name: 'Transformation',
          actions: drink('change', 'You’re under alter self for 10 minutes. The drinker chooses the effect.'),
        },
      ],
    },
  ],
};
type Weapon = Omit<Extract<Effect, { type: 'weapon' }>, 'type'>;
const weapon = (w: Weapon): Effect => ({ type: 'weapon', ...w });
const beast = { ability: ['str' as const], when: "active('rage')" };
/** The weapons of an armorer's armor, by its model. */
const MODEL_WEAPONS: Record<string, Effect> = {
  guardian: weapon({
    id: 'thunder-gauntlets',
    name: 'Thunder Gauntlets',
    die: '8',
    damage: 'thunder',
    ability: ['int', 'str'],
    magic: 'armorWeapon',
    text: 'With an empty hand. Until your next turn, whoever is hit has disadvantage on attacks against anyone but you.',
  }),
  infiltrator: weapon({
    id: 'lightning-launcher',
    name: 'Lightning Launcher',
    die: '6',
    damage: 'lightning',
    ability: ['int', 'dex'],
    ranged: true,
    range: '90/300 ft',
    magic: 'armorWeapon',
    text: 'Once on each of your turns, a hit deals 1d6 more.',
  }),
};
/** Features that are a weapon in themselves, by name. A name used twice is told apart by its text. */
const WEAPONS: Record<string, { said: RegExp; are: Effect[] }> = {
  'form-of-the-beast': {
    said: /natural weapon/i,
    are: [
      weapon({
        id: 'beast-bite',
        name: 'Bite',
        die: '8',
        damage: 'piercing',
        ...beast,
        text: 'Once on each of your turns, regain hit points equal to your proficiency bonus when it hits, if you have less than half.',
      }),
      weapon({
        id: 'beast-claws',
        name: 'Claws',
        die: '6',
        damage: 'slashing',
        ...beast,
        text: 'Once on each of your turns, attack with a claw once more as part of the same action.',
      }),
      weapon({ id: 'beast-tail', name: 'Tail', die: '8', damage: 'piercing', properties: ['Reach'], ...beast }),
    ],
  },
  'vampiric-bite': {
    said: /natural weapon/i,
    are: [
      weapon({
        id: 'vampiric-bite',
        name: 'Vampiric Bite',
        die: '4',
        damage: 'piercing',
        ability: ['con'],
        text: 'You have advantage with it while you are missing half or more of your hit points.',
      }),
    ],
  },
  'psychic-blades': {
    said: /simple melee weapon/i,
    are: [
      weapon({
        id: 'psychic-blade',
        name: 'Psychic Blade',
        die: '6',
        damage: 'psychic',
        range: '60 ft',
        properties: ['Finesse', 'Thrown'],
        text: 'Needs a free hand. After attacking with it, you can attack with a second one as a bonus action, which deals 1d4 instead of 1d6.',
      }),
    ],
  },
  'radiant-sun-bolt': {
    said: /ranged spell attack/i,
    are: [
      weapon({
        id: 'radiant-sun-bolt',
        name: 'Radiant Sun Bolt',
        die: 'step(classLevel, 1,4, 5,6, 11,8, 17,10)',
        damage: 'radiant',
        ability: ['dex'],
        ranged: true,
        range: '30 ft',
        spell: true,
      }),
    ],
  },
};
/** What the options of an armorer's armor let them do. */
export const MODELS: Record<string, Action[]> = {
  guardian: [
    act('defensive-field', 'Defensive Field', 'bonus', 'Gain temporary hit points equal to your artificer level.', {
      uses: 'defensive-field',
      roll: '{classLevel}',
      effect: 'temp',
    }),
  ],
};

const KIND: [Fit, RegExp][] = [
  ['ammunition', /weapon (?:that uses|with the) ammunition|ammunition property/i],
  ['thrown', /thrown property/i],
  ['weapon', /weapon/i],
  ['armor', /suit of armor|\barmor\b/i],
  ['shield', /shield/i],
  ['robe', /robe/i],
  ['focus', /\b(?:rod|staff|wand)\b/i],
  ['boots', /\bboots\b/i],
  ['helmet', /\bhelm(?:et)?\b/i],
  ['ring', /\bring\b/i],
];
/** An infusion nobody knows: what its text says about the item, the bonus and the charges. */
function read(o: Option): Known | undefined {
  const line = /(?:^|\n)\W*(?:item:|for an?)\W*\s*([^.\n]+)/i.exec(o.text)?.[1];
  const said = line ? KIND.filter(([, re]) => re.test(line)).map(([k]) => k) : [];
  if (!said.length) return undefined;
  const on = said.some((k) => k === 'ammunition' || k === 'thrown') ? said.filter((k) => k !== 'weapon') : said;
  const bonus = /\+(\d) bonus to (?:AC|armor class|attack)/i.exec(o.text)?.[1];
  const n = /\bhas (\d+) charges/i.exec(o.text)?.[1];
  const act0 = /\bas (?:a|an) (bonus action|reaction|action)\b|\buse (?:their|your|its) (reaction)\b/i.exec(o.text);
  const time = (act0?.[1] ?? act0?.[2])?.toLowerCase().replace('bonus action', 'bonus') as Action['time'] | undefined;
  return {
    on,
    ...(/requires attunement/i.test(o.text.slice(0, 200)) ? { attunement: true } : {}),
    ...(bonus ? { bonus: /\+2\b[^.]*10th/i.test(o.text) ? PLUS : bonus } : {}),
    ...(n ? { resources: charges(o.name, n, /regains (\d+d\d+)/i.exec(o.text)?.[1]) } : {}),
    ...(time ? { actions: [act('use', o.name, time, '', n ? spend : {})] } : {}),
  };
}

/** Gives the options of a list of infusions what they do to an item. */
export function infusions(set: { id: string; name: string; options: Option[] }, items: { id: string; name: string }[]) {
  if (!/\binfusions?\b/i.test(`${set.name} ${set.id.replace(/-/g, ' ')}`)) return set;
  const byName = new Map(items.map((i) => [slug(i.name), i.id]));
  return {
    ...set,
    options: set.options.map((o): Option => {
      if (o.makes || o.each) return o;
      const key = slug(o.name);
      if (key === 'replicate-magic-item')
        return {
          ...o,
          each: {
            label: 'Item to replicate',
            rarity: 'common',
            // one the library lacks is kept by its name
            groups: REPLICATE.map(([level, l]) => ({
              level,
              items: l.split(', ').map((n) => byName.get(slug(n)) ?? `~${n}`),
            })),
          },
        };
      const known = INFUSIONS[key] ?? read(o);
      // what it does belongs to the item, not to whoever knows how to make it
      const { effects: _, resources: __, actions: ___, buffs: ____, ...rest } = o;
      return known ? { ...rest, makes: [{ id: 'item', name: o.name, infusion: true, ...known }] } : o;
    }),
  };
}
/** The choices a text lists as "- **Swim.** You have …". */
const listed = (text: string): Option[] =>
  [...text.matchAll(/^[-•*]\s+\*\*([^*]{2,40}?)[.:]?\*\*[.:]?\s*(.+)$/gm)].map((m) => ({
    id: slug(m[1]),
    name: m[1],
    text: m[2],
  }));
/** Choices made anew after a rest that texts only describe, by the feature's name. */
const ASKS: Record<string, (text: string) => Partial<Choice> & { options: Option[] }> = {
  'fiendish-resilience': (text) => ({
    label: 'Resistance',
    options: DAMAGE.split('|')
      .filter((d) => d !== 'force' || !/other than force/i.test(text))
      .map((d) => ({
        id: d,
        name: d[0].toUpperCase() + d.slice(1),
        text: `You resist ${d} damage.`,
        effects: [{ type: 'defense', kind: 'resistance', value: d }],
      })),
  }),
  'whispers-of-the-dead': () => ({
    label: 'Skill or tool from the dead',
    options: [
      ...Object.entries(SKILLS).map(([id, k]): Option => ({
        id,
        name: k.name,
        text: 'Skill',
        effects: [{ type: 'proficiency', kind: 'skill', value: id }],
      })),
      ...TOOLS.map((t): Option => ({
        id: slug(t),
        name: t,
        text: 'Tool',
        effects: [{ type: 'proficiency', kind: 'tool', value: t }],
      })),
    ],
  }),
  'bestial-soul': (text) => ({
    label: 'Bestial Soul',
    options: listed(text).map((o) => {
      const way = /^(?:swim|climb)/.exec(o.id)?.[0];
      return way ? { ...o, effects: [{ type: 'set', target: `speed.${way}`, value: 'speed' }] } : o;
    }),
  }),
  'fey-step': (text) => ({
    label: 'Season',
    rest: 'long',
    options: /your season/i.test(text) ? listed(text) : [],
  }),
};
type Has = Mechanics & { id: string; name: string; text: string; makes?: Making[]; choices?: unknown[] };
/** The same for a feature of a class or subclass. */
export function withMakes<T extends Has>(f: T): T {
  if (f.makes) return f;
  const key = slug(f.name);
  const own = WEAPONS[key];
  if (own?.said.test(f.text) && !f.effects?.some((e) => e.type === 'weapon'))
    return { ...f, effects: [...(f.effects ?? []), ...own.are] };
  const ask = f.choices?.length ? undefined : ASKS[key]?.(f.text);
  if (ask && ask.options.length > 1)
    return { ...f, choices: [{ id: key, label: f.name, kind: 'option', count: '1', ...ask } satisfies Choice] };
  // "choose expended spell slots to recover" is a use of its own
  if (/slots? to recover/i.test(f.text) && !f.resources?.length)
    return { ...f, resources: [{ id: key, name: f.name, max: '1', reset: 'long' }] };
  if (key === 'armor-model' && f.choices)
    return {
      ...f,
      choices: (f.choices as { options?: Option[] }[]).map((c) => ({
        ...c,
        options: c.options?.map((o) => ({
          ...o,
          ...(MODELS[o.id] && !o.actions ? { actions: MODELS[o.id] } : {}),
          ...(MODEL_WEAPONS[o.id] && !o.effects?.some((e) => e.type === 'weapon')
            ? { effects: [...(o.effects ?? []), MODEL_WEAPONS[o.id]] }
            : {}),
        })),
      })),
    };
  // how many items can be infused at once
  const infused: Record<string, string> = {
    'infuse-item': 'step(classLevel, 2,2, 6,3, 10,4, 14,5, 18,6)',
    'armor-modifications': '2',
  };
  if (infused[key] && !f.effects?.some((e) => e.type === 'bonus' && e.target === 'infusions'))
    return { ...f, effects: [...(f.effects ?? []), { type: 'bonus', target: 'infusions', value: infused[key] }] };
  const known = FEATURES[key]?.(f.resources?.[0]?.id);
  if (!known) return f;
  const out: T = { ...f, makes: known.map((m) => ({ ...m, name: m.name ?? f.name })) };
  // the uses are the item's own, wherever it goes
  if (key === 'spell-storing-item') delete out.resources;
  return out;
}
