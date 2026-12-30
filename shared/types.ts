/** The two file formats (character, content pack) and what the engine calculates from them. */

export type Edition = '2014' | '2024';
export const EDITIONS: Edition[] = ['2014', '2024'];

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];
export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

/** Parts of the body, from top to toe. */
export const PLACES = [
  'head',
  'eyes',
  'neck',
  'back',
  'armor',
  'clothes',
  'wrists',
  'hands',
  'finger',
  'waist',
  'feet',
] as const;
export type Place = (typeof PLACES)[number];
/**
 * main, off, both: in hand. belt: within reach, but not in hand. finger2: the other ring.
 * extra: on you, but not in a place of its own.
 */
export const SPOTS = ['main', 'off', 'both', 'belt', ...PLACES, 'finger2', 'extra'] as const;
export type Spot = (typeof SPOTS)[number];

export const SKILLS: Record<string, { name: string; ability: Ability }> = {
  acrobatics: { name: 'Acrobatics', ability: 'dex' },
  'animal-handling': { name: 'Animal Handling', ability: 'wis' },
  arcana: { name: 'Arcana', ability: 'int' },
  athletics: { name: 'Athletics', ability: 'str' },
  deception: { name: 'Deception', ability: 'cha' },
  history: { name: 'History', ability: 'int' },
  insight: { name: 'Insight', ability: 'wis' },
  intimidation: { name: 'Intimidation', ability: 'cha' },
  investigation: { name: 'Investigation', ability: 'int' },
  medicine: { name: 'Medicine', ability: 'wis' },
  nature: { name: 'Nature', ability: 'int' },
  perception: { name: 'Perception', ability: 'wis' },
  performance: { name: 'Performance', ability: 'cha' },
  persuasion: { name: 'Persuasion', ability: 'cha' },
  religion: { name: 'Religion', ability: 'int' },
  'sleight-of-hand': { name: 'Sleight of Hand', ability: 'dex' },
  stealth: { name: 'Stealth', ability: 'dex' },
  survival: { name: 'Survival', ability: 'wis' },
};

/** A formula in Loreforge's small expression language, e.g. "10 + dex + con". See formula.ts. */
export type Formula = string;

// ---------------------------------------------------------------- content

export type Effect =
  /** Add to a calculated value. Targets: ac, initiative, speed, hp, passive-perception, spell-attack, spell-dc,
   *  save, save.dex, check, skill.stealth, attack, attack.ranged, damage, damage.onehanded … */
  | { type: 'bonus'; target: string; value: Formula; when?: Formula }
  /** Replace a value if higher: speed, speed.fly, ability score "score.str" … */
  | { type: 'set'; target: string; value: Formula; when?: Formula }
  /** Another way to calculate AC; the best one that applies is used. */
  | { type: 'ac'; formula: Formula; shield?: boolean; when?: Formula }
  | { type: 'ability'; ability: Ability; value: number; max?: number }
  | {
      type: 'proficiency';
      kind: 'skill' | 'save' | 'armor' | 'weapon' | 'tool' | 'language';
      value: string;
      level?: 'half' | 'full' | 'expertise';
    }
  /** Grants a spell that is always ready and doesn't count towards limits. */
  | { type: 'spell'; spell: string; ability?: Ability; note?: string; when?: Formula }
  /** Adds spells to the list you pick from, as a warlock's patron does. lists: a whole class's spells. They still have to be learned. */
  | { type: 'spell-list'; spells?: string[]; lists?: string[]; when?: Formula }
  | { type: 'sense'; name: string; range: number }
  | { type: 'defense'; kind: 'resistance' | 'immunity' | 'vulnerability' | 'condition'; value: string; when?: Formula }
  /** on: save, save.dex, skill.stealth, check.str, attack, initiative, death */
  | { type: 'advantage'; on: string; dis?: boolean; note?: string; when?: Formula }
  | { type: 'attacks'; count: Formula }
  | { type: 'crit'; range: number }
  /** Unarmed strike die size; dex: may use Dexterity, for unarmed strikes and monk weapons (unarmedOnly: just the strikes) */
  | { type: 'unarmed'; die: Formula; dex?: boolean; unarmedOnly?: boolean; when?: Formula }
  /** A weapon that is part of them: claws, a bite, gauntlets built into armor. It counts as a weapon, unless it is a spell attack. */
  | {
      type: 'weapon';
      id: string;
      name: string;
      /** die size */ die: Formula;
      damage: string;
      /** the best of these is used; left out: Strength, or Dexterity when it is ranged or has finesse */ ability?: Ability[];
      ranged?: boolean;
      range?: string;
      properties?: string[];
      /** added to hit and damage */ magic?: Formula;
      spell?: boolean;
      text?: string;
      when?: Formula;
    };

export interface Resource {
  id: string;
  name: string;
  max: Formula;
  /** what brings it back */
  reset: 'short' | 'long' | 'event' | 'none';
  /** uses regained on a short rest, for long-rest resources that partly recover */
  shortRegain?: Formula;
  /** item charges: dice regained each dawn */
  regain?: string;
  die?: Formula;
  /** these uses are added to a resource with the same id, if there is one */
  adds?: boolean;
}

/** Something that can be switched on during play and changes the numbers while it is. */
export interface Buff {
  id: string;
  name: string;
  text?: string;
  effects: Effect[];
  concentration?: boolean;
  /** resource spent when switched on */
  uses?: string;
  /** goes off by itself when your next turn starts */
  brief?: boolean;
}

export type ActionTime = 'action' | 'bonus' | 'reaction' | 'free' | 'special';
/** Something a character can do. Those left out are worked out from the feature's text (see actions.ts). */
export interface Action {
  id: string;
  name: string;
  time: ActionTime;
  text?: string;
  /** resource it spends, and how much (default 1) */
  uses?: string;
  cost?: Formula;
  /** an attack roll's bonus: "spellAttack", "prof + dex + 1" */
  attack?: Formula;
  /** dice to roll, formulas in braces: "1d10 + {classLevel}" */
  roll?: string;
  /** what the roll does; left out: just a roll */
  effect?: 'damage' | 'heal' | 'temp';
  damageType?: string;
  /** what the target rolls, and against what */
  save?: Ability;
  dc?: Formula;
  /** effect switched on by it */
  buff?: string;
  /** condition it puts on you, such as Invisible */
  condition?: string;
  /** spell cast by it */
  spell?: string;
  /** item: one is used up */
  consume?: boolean;
}
/** A number worth showing while playing: "Ki save DC", "Hemocraft die". */
export interface NamedValue {
  name: string;
  value: Formula;
}

/** What a making can be put into, or made from. */
export const FITS = {
  armor: 'a suit of armor',
  shield: 'a shield',
  weapon: 'a simple or martial weapon',
  'one-handed': 'a weapon without the two-handed property',
  ammunition: 'a weapon that uses ammunition',
  thrown: 'a weapon that can be thrown',
  focus: 'a rod, staff or wand',
  boots: 'a pair of boots',
  helmet: 'a helmet',
  robe: 'a robe',
  ring: 'a ring',
} as const;
export type Fit = keyof typeof FITS;
/** Something a feature lets a character make and keep: magic put into an item, an item, a companion or a device. */
export interface Making extends Mechanics {
  id: string;
  name: string;
  text?: string;
  /** counts towards the number of items that can be infused at once */
  infusion?: true;
  /** from this class level on, each part of it can take an infusion of its own */
  parts?: { level: number; of: Fit[] };
  /** put into something of this kind that isn't magic yet */
  on?: Fit[];
  /** makes one of these items (their ids) */
  items?: string[];
  /** a thing with hit points of its own */
  body?: { ac: Formula; hp: Formula; speed?: string; text?: string };
  /** which sort it is */
  kinds?: { id: string; name: string; text?: string; actions?: Action[] }[];
  /** the sort is rolled, though it can also be chosen */
  random?: true;
  /** an item of its own, carried and used up from the inventory */
  carried?: true;
  /** something to decide while making it, such as a damage type: {pick} stands for the answer */
  pick?: { label: string; from: string[] };
  /** keeps a spell from one of these classes' lists, up to this level: {pick} is its id */
  spell?: { classes: string[]; max: number };
  /** magic bonus of a weapon, armor or shield */
  bonus?: Formula;
  attunement?: true;
  /** the weapon makes its own ammunition and needs no loading */
  endless?: true;
  /** the weapon attacks with this ability, if that is better */
  ability?: Ability;
  /** how many at once; left out: as many as you like. Making another ends the oldest */
  count?: Formula;
  /** gone after a long rest */
  until?: 'long';
  /** resource spent on making one */
  uses?: string;
}
/** What was put into an item, by whom, and what they were worth at that time. */
export interface Mark {
  /** the making: see making.ts */
  from: string;
  /** the character who made it */
  by: string;
  byName?: string;
  lv: number;
  int?: number;
  dc?: number;
  pick?: string;
  /** armor made of parts: the one this is in */
  part?: Fit;
  /** gone after a long rest */
  ends?: 'long';
}
/** One thing a character has made, as its maker keeps track of it. */
export interface Made {
  id: string;
  from: string;
  name: string;
  at: string;
  /** the inventory line it is, or is in */
  entry?: string;
  /** who has it, when it isn't the maker */
  holder?: { id: string; name: string };
  kind?: string;
  pick?: string;
  part?: Fit;
  /** left of its hit points; left out: all */
  hp?: number;
  ends?: 'long';
  /** an item made from nothing: it goes when this ends */
  whole?: true;
}

/** The parts of a feature, option or item that do something. */
export interface Mechanics {
  effects?: Effect[];
  resources?: Resource[];
  buffs?: Buff[];
  actions?: Action[];
  values?: NamedValue[];
}

export interface Choice {
  id: string;
  label: string;
  kind:
    | 'option'
    | 'skill'
    | 'expertise'
    | 'ability'
    | 'asi'
    | 'feat'
    | 'subclass'
    | 'language'
    | 'tool'
    | 'spell'
    | 'mastery';
  count: Formula;
  /** option: an option set id. skill/language/tool/ability: allowed ids (left out: any). feat: a category. spell: class lists */
  from?: string | string[];
  options?: Option[];
  /** ability: how much each pick adds */
  amount?: number;
  /** skill: what is gained (default full proficiency) */
  grant?: 'full' | 'expertise';
  /** spell: allowed spell levels */
  spellLevel?: number;
  maxSpellLevel?: Formula;
  /** spell: only from these schools */
  schools?: string[];
  /** spell: only rituals, spells with an attack roll, or spells that take an action */
  only?: ('ritual' | 'attack' | 'action')[];
  /** spell: a cantrip will do as well */
  orCantrip?: boolean;
  /** spell: one that is in the spellbook; `marked` ones still have to be prepared */
  book?: 'ready' | 'marked';
  /** ability: whether one ability may be picked more than once */
  repeat?: boolean;
  /** already decided by whatever grants it, so never asked */
  given?: string[];
  /** may be chosen anew after such a rest. Left out: worked out from the feature's text (see rest.ts) */
  rest?: 'short' | 'long';
  text?: string;
}

export interface Feature extends Mechanics {
  makes?: Making[];
  id: string;
  name: string;
  level: number;
  text: string;
  /** a short live value beside the name, formulas in braces: "{ceil(classLevel / 2)}d6" */
  note?: string;
  choices?: Choice[];
}

export interface Option extends Mechanics {
  makes?: Making[];
  /** has to name an item, and can be taken once for each. A group opens up at a class level; rarity adds every such item */
  each?: { label: string; groups: { level: number; items: string[] }[]; rarity?: string };
  id: string;
  name: string;
  text: string;
  prereq?: Formula;
  prereqText?: string;
  choices?: Choice[];
}

export interface OptionSet {
  id: string;
  name: string;
  source?: string;
  url?: string;
  text?: string;
  options: Option[];
}

export interface Spellcasting {
  ability: Ability;
  /** third-pact: warlock-style slots at a third of the pace, for subclasses such as the Profane Soul */
  progression: 'full' | 'half' | 'half-up' | 'third' | 'pact' | 'third-pact';
  /** another ability is used instead when an earlier choice says so */
  or?: { ability: Ability; when: Formula };
  /** known: fixed list. prepared: from the whole class list. spellbook: prepared from a personal book */
  mode: 'known' | 'prepared' | 'spellbook';
  cantrips: Formula;
  /** spells known or prepared */
  count: Formula;
  /** whose spell list */
  list: string;
  /** spells of level 1 and up must be from these schools, apart from `free` of them */
  limit?: { schools: string[]; free: Formula };
  /** cantrips that come with it, and take up part of the number: an arcane trickster's mage hand */
  always?: string[];
}

export interface GearChoice {
  label: string;
  options: GearOption[];
}
export interface GearOption {
  label: string;
  items: { item: string; qty: number }[];
  /** "any martial weapon": the player picks from these */
  picks?: { label: string; count: number; from: string[] }[];
  gold?: number;
}

interface Entry {
  id: string;
  name: string;
  source?: string;
  text?: string;
  /** where it was imported from */ url?: string;
}

export interface ClassDef extends Entry {
  hitDie: number;
  primary?: string;
  saves: Ability[];
  armor: string[];
  weapons: string[];
  tools?: string[];
  skills: { count: number; from: string[] };
  multiclass?: {
    prereq?: Formula;
    prereqText?: string;
    armor?: string[];
    weapons?: string[];
    tools?: string[];
    skills?: number;
  };
  subclassLevel: number;
  subclassLabel?: string;
  spellcasting?: Spellcasting;
  features: Feature[];
  equipment?: GearChoice[];
}
export interface Subclass extends Entry {
  classId: string;
  spellcasting?: Spellcasting;
  features: Feature[];
}
export interface Species extends Entry {
  size: string;
  speed: number;
  abilities?: Partial<Record<Ability, number>>;
  languages?: string[];
  features: Feature[];
  subspeciesLabel?: string;
  subspeciesOptional?: boolean;
}
export interface Subspecies extends Entry {
  speciesId: string;
  abilities?: Partial<Record<Ability, number>>;
  /** these ability bonuses stand in for the species' own */
  replacesAbilities?: boolean;
  /** the species' features (their ids) that this one doesn't have */
  replaces?: string[];
  speed?: number;
  languages?: string[];
  features: Feature[];
}
export interface Background extends Entry {
  skills: string[];
  tools?: string[];
  languages?: string[];
  /** 2024: the three abilities its increases can go to */
  abilityOptions?: Ability[];
  feat?: string;
  /** picks the background makes for that feat, by choice: { "list": ["wizard"] } */
  featChoices?: Record<string, string[]>;
  features: Feature[];
  equipment?: GearChoice[];
}
export interface Feat extends Option {
  source?: string;
  category?: string;
  level?: number;
  repeatable?: boolean;
}

export interface Spell extends Entry {
  level: number;
  school: string;
  classes: string[];
  time: string;
  range: string;
  components: string;
  material?: string;
  duration: string;
  concentration?: boolean;
  ritual?: boolean;
  text: string;
  higher?: string;
  attack?: 'melee' | 'ranged';
  save?: string;
  damageType?: string;
  /** dice by slot level, or by character level for cantrips */
  dice?: Record<string, string>;
  heals?: boolean;
  buff?: string;
  /** creatures it brings; left out, a stat block in its own text is enough */
  summons?: Summons;
}

/** What a spell calls, and how it behaves. */
export interface Summons {
  /** what there is to choose from; left out: the stat block in the spell’s text */
  from?: SummonPick[];
  /** it rolls initiative; otherwise it acts right after whoever called it */
  own?: true;
  /** there until it drops to 0 hit points, not only while the spell lasts */
  stays?: true;
  /** casting the spell again replaces it */
  one?: true;
  /** when concentration is broken it stays, and turns on whoever called it */
  wild?: true;
  /** the DM chooses it and plays it */
  dm?: true;
  /** what it can’t do, for its stat block */
  meek?: string;
  /** instead of its usual speed */
  speed?: string;
}
export interface SummonPick {
  /** how the choice is called; left out: made from the rest */
  label?: string;
  n: number;
  /** these creatures of the library, by id */
  of?: string[];
  /** or any of these types, up to this challenge rating */
  types?: string[];
  cr?: number;
  /** or this one, which isn’t in the library */
  block?: Monster;
  /** as many hit points as the caster at full health */
  hp?: 'caster';
  /** only with slots of this level and higher, or up to this one */
  slot?: number;
  until?: number;
  /** more for each slot level above the spell’s */
  up?: { n?: number; cr?: number };
  /** as many as the spellcasting modifier allows, when each counts as this many */
  share?: number;
  /** how many from a slot level on */
  at?: Record<string, number>;
}
/** Something a character has called that is still there. */
export interface Summoned {
  id: string;
  spell: string;
  name: string;
  slot: number;
  /** how many came, and how many of them are gone */
  n: number;
  lost?: number;
  /** which sort, for a stat block that has several */
  kind?: string;
  /** which of the choices, and which creature of the library */
  from?: number;
  monster?: string;
  /** what the caster was worth when casting it */
  with: { attack: number; dc: number; mod: number; prof: number; hp: number };
  /** it is there only while they concentrate */
  held?: true;
  /** until it drops, whatever rests they take */
  stays?: true;
  /** see Summons */
  own?: true;
  wild?: true;
  dm?: true;
  /** it has turned on them */
  loose?: true;
}

export interface Item extends Entry, Mechanics {
  kind: 'weapon' | 'armor' | 'shield' | 'gear' | 'magic';
  category?: string;
  cost?: string;
  weight?: number;
  rarity?: string;
  attunement?: boolean;
  weapon?: {
    dice: string;
    type: string;
    versatile?: string;
    martial?: boolean;
    ranged?: boolean;
    range?: string;
    properties: string[];
    mastery?: string;
    /** attacks with this one, if it is better */
    ability?: Ability;
  };
  armor?: {
    kind: 'light' | 'medium' | 'heavy';
    base: number;
    dexMax?: number;
    strength?: number;
    stealthDis?: boolean;
  };
  /** magic weapon or armor: the ordinary items it can be. One of them gives it its damage or AC */
  base?: string[];
  /** magic bonus: to attack and damage (weapon) or AC (armor, shield) */
  bonus?: number;
  /** who can attune to it */
  attuneIf?: Formula;
  attuneText?: string;
  /** where it is worn or held. Left out: worked out from its name and kind */
  place?: Place | 'hand' | 'none';
}

/** A trait or action as printed. What it rolls is read from the words (see monsters.ts), so text and numbers can't disagree. */
export interface Power {
  name: string;
  text: string;
}
export const POWER_LISTS = ['traits', 'actions', 'bonus', 'reactions', 'legendary'] as const;
export type PowerList = (typeof POWER_LISTS)[number];
export interface Monster extends Entry {
  size: string;
  type: string;
  alignment?: string;
  ac: number;
  acNote?: string;
  hp: number;
  hpDice?: string;
  speed: string;
  scores: Record<Ability, number>;
  /** only those that differ from the plain modifier */
  saves?: Partial<Record<Ability, number>>;
  skills?: Record<string, number>;
  /** left out: the Dexterity modifier */
  initiative?: number;
  vulnerable?: string;
  resist?: string;
  immune?: string;
  conditionImmune?: string;
  senses?: string;
  languages?: string;
  gear?: string;
  cr: number;
  /** left out: worked out from the challenge rating */
  xp?: number;
  prof?: number;
  traits?: Power[];
  actions?: Power[];
  bonus?: Power[];
  reactions?: Power[];
  legendary?: Power[];
  /** legendary actions per round (default 3 when it has any) */
  legendaryCount?: number;
  /** a small picture, as a data: address */
  image?: string;
}

export interface Pack {
  format: 'loreforge.pack';
  version: 1;
  id: string;
  name: string;
  edition: Edition;
  description?: string;
  license?: string;
  /** who added it (a profile id); built-in packs have none */
  addedBy?: string;
  /** a whole book kept in step with its source (see import/open5e.ts): when that was last done */
  synced?: string;
  classes?: ClassDef[];
  subclasses?: Subclass[];
  species?: Species[];
  subspecies?: Subspecies[];
  backgrounds?: Background[];
  feats?: Feat[];
  spells?: Spell[];
  items?: Item[];
  optionSets?: OptionSet[];
  buffs?: Buff[];
  /** only sent to DMs */
  monsters?: Monster[];
}
export const PACK_LISTS = [
  'classes',
  'subclasses',
  'species',
  'subspecies',
  'backgrounds',
  'feats',
  'spells',
  'items',
  'optionSets',
  'buffs',
  'monsters',
] as const;
export type PackList = (typeof PACK_LISTS)[number];

/** Every enabled pack of one edition, merged, looked up by id. */
export interface Content {
  edition: Edition;
  classes: Record<string, ClassDef>;
  subclasses: Record<string, Subclass>;
  species: Record<string, Species>;
  subspecies: Record<string, Subspecies>;
  backgrounds: Record<string, Background>;
  feats: Record<string, Feat>;
  spells: Record<string, Spell>;
  items: Record<string, Item>;
  optionSets: Record<string, OptionSet>;
  buffs: Record<string, Buff>;
  /** empty for players */
  monsters: Record<string, Monster>;
}

// ---------------------------------------------------------------- character

export interface InventoryEntry {
  id: string;
  /** a content item's id; left out for something typed in */
  item?: string;
  name?: string;
  qty: number;
  equipped?: boolean;
  /** where it is worn or held, once somebody chose. See worn.ts */
  at?: Spot;
  attuned?: boolean;
  /** magic bonus: to attack and damage (weapon) or AC (armour, shield, other) */
  bonus?: number;
  /** magic item: which ordinary weapon or armor it is */
  base?: string;
  notes?: string;
  /** what was put into it, or what made it */
  marks?: Mark[];
}

export interface Character {
  format: 'loreforge.character';
  version: 1;
  id: string;
  rev: number;
  edition: Edition;
  ownerId: string;
  name: string;
  created: string;
  updated: string;
  details: { alignment?: string; appearance?: string; personality?: string; backstory?: string; notes?: string };
  /** decisions only, never calculated values */
  build: {
    species?: string;
    subspecies?: string;
    background?: string;
    abilities: {
      method: 'array' | 'points' | 'roll' | 'manual';
      base: Partial<Record<Ability, number>>;
      rolls?: number[];
    };
    levels: { class: string; hp: 'max' | 'avg' | number }[];
    /** what was picked, by choice: { "fighter/fighting-style": ["defense"] } */
    choices: Record<string, string[]>;
    /** the class someone has in mind before choosing one: only steers what is suggested */
    aim?: string;
    /** set once creation is finished */
    done?: boolean;
    /** the starting equipment taken, so it can only be taken once and can be handed back */
    gear?: { ids: string[]; gold: number; class?: string; background?: string };
    /** starting equipment was handed back and is waiting to be chosen again */
    gearOpen?: true;
  };
  inventory: InventoryEntry[];
  coins: { cp: number; sp: number; ep: number; gp: number; pp: number };
  /** what they have made and keep track of, oldest first */
  made?: Made[];
  /** by class */
  spells: Record<string, { known: string[]; prepared: string[] }>;
  /** what they keep at hand: "atk:…", "spell:…", "act:…" or "std:…", in their order; only: no other ideas beside it */
  quick?: { pins: string[]; only?: true };
  /** spells the DM lets them have although the rules don't: "rogue/fireball", or a choice's key and the spell */
  allowed?: string[];
  /** calculated values replaced by hand */
  overrides: Record<string, number>;
  /** what changes at the table */
  play: Play;
  /** the campaign they are in, if any. Only the server sets it */
  campaign?: string;
  /** the owner's own labels, to find them by */
  tags?: string[];
  /** put away: kept, but not at the table and not in the way */
  archived?: true;
  /** read from a sheet made elsewhere, until somebody has checked it */
  imported?: Imported;
}
/** What a sheet from elsewhere said, to hold against what the app works out. See sheetfile/. */
export interface Imported {
  /** the file's name */ from: string;
  at: string;
  /** its numbers, by the names overrides have: "ac", "hp", "score.str", "skill.stealth"; and "prof" */
  says: Record<string, number>;
  /** the skills and saves it marks as proficient; left out when it marks none */ marks?: string[];
  /** languages and tools */ knows: string[];
  notes: { kind: 'missing' | 'unknown' | 'left' | 'guess'; text: string }[];
  /** its own words where there was no other place for them */
  rest: { label: string; text: string }[];
}

export interface Play {
  /** null: at full */
  hp: number | null;
  temp: number;
  slotsUsed: Record<string, number>;
  pactUsed: number;
  resourcesUsed: Record<string, number>;
  hitDiceUsed: Record<string, number>;
  conditions: string[];
  exhaustion: number;
  concentration: { spell: string; name: string } | null;
  death: { success: number; fail: number };
  inspiration: boolean;
  buffs: string[];
  turn: { round: number; action: boolean; bonus: boolean; reaction: boolean } | null;
  /** creatures called by spells */
  summons?: Summoned[];
  /** the last rest, until its report was read: what came back, and what ended */
  rest?: { kind: 'short' | 'long'; back: { name: string; from: number; to: number }[]; gone: string[] };
  log: { at: string; text: string }[];
}

const newPlay = (): Play => ({
  hp: null,
  temp: 0,
  slotsUsed: {},
  pactUsed: 0,
  resourcesUsed: {},
  hitDiceUsed: {},
  conditions: [],
  exhaustion: 0,
  concentration: null,
  death: { success: 0, fail: 0 },
  inspiration: false,
  buffs: [],
  turn: null,
  log: [],
});

export const newCharacter = (edition: Edition, ownerId: string, id: string): Character => ({
  format: 'loreforge.character',
  version: 1,
  id,
  rev: 0,
  edition,
  ownerId,
  name: '',
  created: new Date().toISOString(),
  updated: new Date().toISOString(),
  details: {},
  build: { abilities: { method: 'array', base: {} }, levels: [], choices: {} },
  inventory: [],
  coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  spells: {},
  overrides: {},
  play: newPlay(),
});

export interface Profile {
  id: string;
  name: string;
  role: 'player' | 'dm';
  color: string;
  hasPin: boolean;
  /** the only rules this person uses: the others are hidden from them. Without it, both are shown. */
  rules?: Edition;
  /** the help this person wants. Without it they were never asked, and get none. */
  help?: Help[];
  /** looks after this copy of the app: everyone's profiles, and every campaign */
  host?: true;
  /** may start campaigns of their own */
  runs?: true;
  /** introductions this person has seen or skipped */
  toured?: string[];
}
/** A group and its game. Characters, encounters, maps and messages belong to one; the library is shared by all. */
export interface Campaign {
  id: string;
  name: string;
  about: string;
  color: string;
  created: string;
  /** everyone in it, by profile. `role` in a Profile is the one in the campaign being asked about */
  members: Record<string, Profile['role']>;
  /** anyone with a profile here may join by themselves */
  open: boolean;
  /** packs that are switched off in it */
  off: string[];
  /** finished: kept, but out of the way */
  archived?: true;
}
/** One pack of the library, as a campaign's list of packs shows it. */
export interface PackRow {
  id: string;
  name: string;
  edition: Edition;
  /** used in this campaign */ on: boolean;
  /** kept up to date from Open5e */ synced?: true;
  addedBy?: string;
  /** how much of what is in it */ has: [PackList, number][];
  /** characters here who have something from it */ by: string[];
  /** how many other campaigns use it */ others: number;
}
/** Someone, as the lists for looking after people show them. */
export interface PersonRow extends Profile {
  /** whoever asks may clear their PIN or remove them */ reset: boolean;
  campaigns: string[];
  characters: number;
}
/** A character as a list shows it. */
export interface RosterRow {
  id: string;
  name: string;
  edition: Edition;
  owner: string;
  campaign?: string;
  level: number;
  /** "Rogue 3, Wizard 1" */ classes: string;
  species?: string;
  /** the class that gives the colour */ hue?: string;
  done?: true;
  archived?: true;
  tags: string[];
  hp?: number;
  max?: number;
  ac?: number;
  created: string;
  updated: string;
  /** somebody else's, in no campaign: whoever asks may bring it into theirs, and nothing more */ outside?: true;
}
export interface Roster {
  rows: RosterRow[];
  names: Record<string, string>;
  /** for a DM: who plays in each campaign they run */ players: Record<string, string[]>;
  /** for whoever runs campaigns: the profiles that are in none */ nowhere: string[];
}
/** A campaign as the list shows it to one person. */
export interface CampaignCard {
  id: string;
  name: string;
  about: string;
  color: string;
  created: string;
  archived?: true;
  open: boolean;
  /** undefined: not in it */ role?: Profile['role'];
  dms: string[];
  players: number;
  characters: number;
}
/** Help for people who don't know the game well. picks: suggested choices. quick: a short sheet. remind: hints during play. */
export const HELP = ['picks', 'quick', 'remind'] as const;
export type Help = (typeof HELP)[number];

// ---------------------------------------------------------------- calculated sheet

export interface Part {
  label: string;
  value: number | string;
}
export interface Stat {
  value: number;
  parts: Part[];
  /** dice added to the roll, e.g. Bless */ dice?: string[];
  /** the calculated value, when it was replaced by hand */ calculated?: number;
}

export interface Slot {
  key: string;
  choice: Choice;
  count: number;
  chosen: string[];
  /** "Fighter 1", "Elf" */
  source: string;
  group: 'class' | 'species' | 'background';
  classId?: string;
  classLevel?: number;
  /** character level at which it appeared */
  charLevel: number;
  complete: boolean;
  /** the rest after which it may be chosen anew, and the feature that asks */
  rest?: 'short' | 'long';
  feature?: string;
}

export interface ActiveFeature {
  feature: Feature | Option;
  source: string;
  key: string;
  level: number;
  group: Slot['group'];
  note?: string;
}

export interface Attack {
  id: string;
  name: string;
  toHit: Stat;
  damage: string;
  damageParts: Part[];
  damageType: string;
  versatile?: string;
  range?: string;
  properties: string[];
  mastery?: string;
  proficient: boolean;
  crit: number;
  /** where the weapon is; nothing for unarmed strikes */
  at?: Spot;
  /** light, in the off hand: what it deals as a bonus action */
  second?: string;
  adv?: string[];
  dis?: string[];
  /** what it shoots, and how many are left */ ammo?: { entry: string; name: string; qty: number } | null;
  /** what else a hit does */ text?: string;
}

export interface Caster {
  id: string;
  classId: string;
  name: string;
  ability: Ability;
  mode: Spellcasting['mode'];
  list: string;
  classLevel: number;
  dc: Stat;
  attack: Stat;
  cantrips: number;
  count: number;
  maxSpellLevel: number;
  pact: boolean;
  /** spells that features add to the list, with the feature's name; whole lists added; and named spells the library doesn't have */
  extra: Record<string, string>;
  lists: { id: string; source: string }[];
  missing: { id: string; source: string }[];
  /** the only schools to learn from, and how many spells may be from others */
  limit?: { schools: string[]; free: number };
}

export interface SkillStat extends Stat {
  ability: Ability;
  prof: 0 | 0.5 | 1 | 2;
  adv?: string[];
  dis?: string[];
}

export interface SheetMaking {
  /** what a mark or a made thing refers to it by */
  from: string;
  making: Making;
  source: string;
  classLevel: number;
  count?: number;
  ac?: number;
  hp?: number;
  dc?: number;
}
export interface Sheet {
  level: number;
  classes: { id: string; name: string; level: number; subclass?: string; hitDie: number }[];
  prof: number;
  scores: Record<Ability, Stat>;
  mods: Record<Ability, number>;
  saves: Record<Ability, SkillStat>;
  skills: Record<string, SkillStat>;
  ac: Stat;
  hp: Stat;
  initiative: Stat;
  speed: Stat;
  passive: Stat;
  speeds: Record<string, number>;
  attacksPerAction: number;
  attacks: Attack[];
  casters: Caster[];
  /** slots by level 1–9 */
  slots: number[];
  pact: { count: number; level: number } | null;
  /** spells that are always ready, with where from */
  granted: { spell: string; source: string; ability: Ability; classId?: string; note?: string }[];
  resources: (Omit<Resource, 'max' | 'die' | 'shortRegain'> & {
    max: number;
    die?: number;
    shortRegain?: number;
    source: string;
  })[];
  buffs: (Buff & { source: string })[];
  senses: { name: string; range: number }[];
  defenses: { kind: string; value: string; source: string }[];
  advantages: { on: string; dis: boolean; note: string }[];
  proficiencies: { armor: string[]; weapon: string[]; tool: string[]; language: string[] };
  features: ActiveFeature[];
  /** actions, named values and charges of items in use */
  items: { entry: string; item: Item; charges: boolean }[];
  values: { name: string; value: number | string; source: string }[];
  /** why no spell can be cast right now */
  noCasting?: string;
  /** where everything in use is, by inventory entry */
  spots: Map<string, Spot>;
  /** what the character can make and keep, with the numbers worked out */
  makes: SheetMaking[];
  /** how many items can be infused at once */
  infusions: number;
  /** magic bonus of the weapon that worn armor is as well */
  armorWeapon: number;
  attuned: number;
  /** how many magic items can be attuned at once */
  attunement: number;
  weight: number;
  slotsToFill: Slot[];
  allSlots: Slot[];
  warnings: string[];
}
