/** Every condition the app knows: the ones from the rules first, then what spells and powers leave on someone. */
import type { Effect } from './types.ts';

export type StateGroup = 'basic' | 'bad' | 'good' | 'away';
export interface State {
  name: string;
  group: StateGroup;
  text: string;
  /** what it does to one's own rolls and numbers */ effects?: Effect[];
  /** the effect of the same spell on a character sheet: it counts once, however it was switched on */ buff?: string;
  /** what happens to one's speed: multiplied, then feet added */ speed?: [number, number];
}
export const GROUPS: Record<StateGroup, string> = {
  basic: 'Common',
  bad: 'Holding you back',
  good: 'Helping you',
  away: 'Changed or gone',
};

const lean = (on: string[], dis = true, note?: string): Effect[] =>
  on.map((x) => ({ type: 'advantage', on: x, ...(dis ? { dis: true } : {}), ...(note ? { note } : {}) }));

const LIST: State[] = [
  {
    name: 'Blinded',
    group: 'basic',
    text: 'You can’t see. Your attacks have disadvantage; attacks against you have advantage.',
    effects: lean(['attack']),
  },
  {
    name: 'Charmed',
    group: 'basic',
    text: 'You can’t attack the charmer, who has advantage on social checks with you.',
  },
  { name: 'Deafened', group: 'basic', text: 'You can’t hear.' },
  {
    name: 'Frightened',
    group: 'basic',
    text: 'Disadvantage on checks and attacks while you can see the source, and you can’t move closer to it.',
    effects: lean(['check', 'attack'], true, 'while you can see what frightens you'),
  },
  { name: 'Grappled', group: 'basic', text: 'Your speed is 0.', speed: [0, 0] },
  {
    name: 'Incapacitated',
    group: 'basic',
    text: 'No actions, bonus actions or reactions. Concentration ends.',
  },
  {
    name: 'Invisible',
    group: 'basic',
    text: 'You can’t be seen without help. Your attacks have advantage; attacks against you have disadvantage.',
    effects: lean(['attack'], false),
  },
  {
    name: 'Paralyzed',
    group: 'basic',
    text: 'You can’t move or act, and you fail Strength and Dexterity saves. Close hits on you are critical.',
    speed: [0, 0],
  },
  {
    name: 'Petrified',
    group: 'basic',
    text: 'You are stone: no moving or acting, but resistant to all damage.',
    speed: [0, 0],
  },
  {
    name: 'Poisoned',
    group: 'basic',
    text: 'Disadvantage on attacks and ability checks.',
    effects: lean(['check', 'attack']),
  },
  {
    name: 'Prone',
    group: 'basic',
    text: 'You crawl or spend half your speed to stand. Your attacks have disadvantage; nearby attackers have advantage on you.',
    effects: lean(['attack']),
  },
  {
    name: 'Restrained',
    group: 'basic',
    text: 'Speed 0. Your attacks and Dexterity saves have disadvantage; attacks against you have advantage.',
    effects: lean(['attack', 'save.dex']),
    speed: [0, 0],
  },
  {
    name: 'Stunned',
    group: 'basic',
    text: 'You can’t move or act, and you fail Strength and Dexterity saves.',
    speed: [0, 0],
  },
  {
    name: 'Unconscious',
    group: 'basic',
    text: 'You drop what you hold, fall prone, and can’t act. Close hits on you are critical.',
    speed: [0, 0],
  },

  { name: 'Baned', group: 'bad', text: 'Take 1d4 off your attack rolls and saving throws.', buff: 'bane' },
  { name: 'Bleeding', group: 'bad', text: 'You lose hit points at the start of your turns until someone treats it.' },
  { name: 'Burning', group: 'bad', text: 'You take fire damage at the start of your turns until the fire is put out.' },
  {
    name: 'Confused',
    group: 'bad',
    text: 'You can’t take reactions, and a roll at the start of your turn decides what you do.',
  },
  {
    name: 'Cursed',
    group: 'bad',
    text: 'Something ill clings to you. Its source says what it does and what lifts it.',
  },
  { name: 'Dazed', group: 'bad', text: 'On your turn you can move or act, not both, and you have no reactions.' },
  { name: 'Diseased', group: 'bad', text: 'You are ill. The disease says what it does.' },
  { name: 'Dominated', group: 'bad', text: 'Someone else decides what you do. Damage may let you shake it off.' },
  {
    name: 'Hampered',
    group: 'bad',
    text: 'Your speed is 10 feet lower, as after a Ray of Frost.',
    speed: [1, -10],
  },
  { name: 'Marked', group: 'bad', text: 'Someone singled you out, and does more to you or wants you to fight them.' },
  {
    name: 'Outlined',
    group: 'bad',
    text: 'You glow, as from Faerie Fire. Attacks against you have advantage, and being invisible doesn’t help you.',
  },
  {
    name: 'Sapped',
    group: 'bad',
    text: 'Your next attack has disadvantage.',
    effects: lean(['attack'], true, 'on your next attack only'),
  },
  { name: 'Silenced', group: 'bad', text: 'You can’t speak, nor cast spells that need words.' },
  {
    name: 'Slowed',
    group: 'bad',
    text: 'Half speed, −2 to AC and Dexterity saves, no reactions, and an action or a bonus action but not both.',
    effects: [
      { type: 'bonus', target: 'ac', value: '-2' },
      { type: 'bonus', target: 'save.dex', value: '-2' },
    ],
    speed: [0.5, 0],
  },
  { name: 'Surprised', group: 'bad', text: 'The fight caught you unready.' },
  { name: 'Turned', group: 'bad', text: 'You have to flee from whoever turned you, until you take damage.' },

  { name: 'Blessed', group: 'good', text: 'Add 1d4 to your attack rolls and saving throws.', buff: 'bless' },
  {
    name: 'Blinking',
    group: 'good',
    text: 'At the end of each of your turns, half the time, you vanish until your next one. In a fight the app rolls for it.',
  },
  {
    name: 'Blurred',
    group: 'good',
    text: 'Attacks against you have disadvantage, unless the attacker doesn’t rely on sight.',
  },
  {
    name: 'Dodging',
    group: 'good',
    text: 'Attacks against you have disadvantage if you see them coming, and you have advantage on Dexterity saves.',
    effects: lean(['save.dex'], false),
  },
  {
    name: 'Hasted',
    group: 'good',
    text: 'Double speed, +2 AC, advantage on Dexterity saves, and one extra action.',
    buff: 'haste',
    speed: [2, 0],
  },
  { name: 'Inspired', group: 'good', text: 'You have a die to add to one roll of your choice.' },
  { name: 'Mirror Image', group: 'good', text: 'Copies of you may take a hit in your place. Each is gone once hit.' },
  { name: 'Protected', group: 'good', text: 'A ward guards you. Its source says from what.' },
  { name: 'Regenerating', group: 'good', text: 'You get hit points back at the start of your turns.' },
  { name: 'Resistant', group: 'good', text: 'You take half damage of some kind.' },
  {
    name: 'Sanctuary',
    group: 'good',
    text: 'Whoever attacks you first has to succeed on a Wisdom save. It ends if you attack.',
  },
  {
    name: 'See Invisibility',
    group: 'good',
    text: 'You see invisible creatures as if they weren’t. On the map they show for you.',
  },
  { name: 'Stable', group: 'good', text: 'At 0 hit points, but no longer dying.' },

  {
    name: 'Banished',
    group: 'away',
    text: 'You are on another plane. Nobody here can see, reach or affect you, until you come back.',
    speed: [0, 0],
  },
  { name: 'Disguised', group: 'away', text: 'You look like someone or something else.' },
  {
    name: 'Ethereal',
    group: 'away',
    text: 'You are on the Ethereal Plane: nobody here sees or stops you, and you can’t affect them. You move through things.',
  },
  {
    name: 'Gaseous',
    group: 'away',
    text: 'You are a cloud: you fly slowly, slip through cracks, and can’t attack or cast.',
  },
  { name: 'Levitating', group: 'away', text: 'You hang in the air, and move only by pushing or pulling on something.' },
  { name: 'Polymorphed', group: 'away', text: 'You have another shape, with its numbers instead of yours.' },
  {
    name: 'Swallowed',
    group: 'away',
    text: 'You are inside a creature: blinded and restrained, with total cover from outside.',
  },
  {
    name: 'Vanished',
    group: 'away',
    text: 'You are gone for the moment. Nobody can see, reach or affect you, until you are back.',
  },
];
export const STATES: readonly State[] = LIST;
const BY = new Map(LIST.map((x) => [x.name, x]));
export const stateOf = (name: string): State | undefined => BY.get(name);
/** The ones from the rules, which most things in the game mean by "condition". */
export const CONDITIONS = LIST.filter((x) => x.group === 'basic').map((x) => x.name);
/** What each one does to you. */
export const CONDITION: Record<string, string> = Object.fromEntries(LIST.map((x) => [x.name, x.text]));
/** The known name for what someone wrote, whatever its capitals. */
export const isCondition = (t: string) => {
  const x = t.trim().toLowerCase();
  return LIST.find((s) => s.name.toLowerCase() === x)?.name;
};
/** With one of these, nobody here can see, hear or bump into someone. */
export const AWAY = ['Vanished', 'Banished', 'Ethereal'];

/** Spells that leave one of these on their target, by the spell's id. `self`: only ever on whoever casts it. */
const FROM: Record<string, { state: string; self?: true }> = {
  blink: { state: 'Blinking', self: true },
  blur: { state: 'Blurred', self: true },
  etherealness: { state: 'Ethereal', self: true },
  'gaseous-form': { state: 'Gaseous' },
  'greater-invisibility': { state: 'Invisible' },
  invisibility: { state: 'Invisible' },
  levitate: { state: 'Levitating' },
  'mirror-image': { state: 'Mirror Image', self: true },
  sanctuary: { state: 'Sanctuary' },
  'see-invisibility': { state: 'See Invisibility', self: true },
};
export const leaves = (spell: string) => FROM[spell];
/** Speed after what is on someone. */
export const slowed = (feet: number, on: string[]) => {
  let [times, plus] = [1, 0];
  for (const x of on) {
    const s = BY.get(x)?.speed;
    if (s) [times, plus] = [times * s[0], plus + s[1]];
  }
  return times ? Math.max(0, Math.floor(feet * times) + plus) : 0;
};
