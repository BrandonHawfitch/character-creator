/** What the words on a weapon or a suit of armor mean, in our own words and for the edition being played. */
import type { Edition, Item } from './types.ts';

export interface ItemTerm {
  name: string;
  text: string;
}

/** What each condition does to you. */
export const CONDITION: Record<string, string> = {
  Blinded: 'You can’t see. Your attacks have disadvantage; attacks against you have advantage.',
  Charmed: 'You can’t attack the charmer, who has advantage on social checks with you.',
  Deafened: 'You can’t hear.',
  Frightened: 'Disadvantage on checks and attacks while you can see the source, and you can’t move closer to it.',
  Grappled: 'Your speed is 0.',
  Incapacitated: 'No actions, bonus actions or reactions. Concentration ends.',
  Invisible: 'You can’t be seen without help. Your attacks have advantage; attacks against you have disadvantage.',
  Paralyzed: 'You can’t move or act, and you fail Strength and Dexterity saves. Close hits on you are critical.',
  Petrified: 'You are stone: no moving or acting, but resistant to all damage.',
  Poisoned: 'Disadvantage on attacks and ability checks.',
  Prone:
    'You crawl or spend half your speed to stand. Your attacks have disadvantage; nearby attackers have advantage on you.',
  Restrained: 'Speed 0. Your attacks and Dexterity saves have disadvantage; attacks against you have advantage.',
  Stunned: 'You can’t move or act, and you fail Strength and Dexterity saves.',
  Unconscious: 'You drop what you hold, fall prone, and can’t act. Close hits on you are critical.',
};
/** What each skill is for. */
export const SKILL: Record<string, string> = {
  acrobatics: 'Keep your balance, tumble, slip out of a grapple.',
  'animal-handling': 'Calm or read an animal, keep a mount steady.',
  arcana: 'Recall lore about spells, magic items and planes.',
  athletics: 'Climb, jump, swim, grapple and shove.',
  deception: 'Lie convincingly.',
  history: 'Recall past events, people and places.',
  insight: 'Tell what someone really intends.',
  intimidation: 'Threaten someone into something.',
  investigation: 'Work things out from clues.',
  medicine: 'Stabilize the dying, recognize an illness.',
  nature: 'Recall lore about terrain, plants and animals.',
  perception: 'Notice something by seeing, hearing or smelling it.',
  performance: 'Entertain an audience.',
  persuasion: 'Win someone over honestly.',
  religion: 'Recall lore about gods, rites and undead.',
  'sleight-of-hand': 'Pick a pocket, palm an object.',
  stealth: 'Go unseen and unheard.',
  survival: 'Track, forage, read the weather, avoid getting lost.',
};
const PROPERTIES: Record<string, string | Record<Edition, string>> = {
  ammunition:
    'Each shot uses up one arrow, bolt, needle or bullet. After a fight, a minute of searching finds half of them again. You need a free hand to load it.',
  finesse: 'Use your Strength or your Dexterity for the attack and the damage, whichever is better.',
  heavy: {
    2014: 'Too big for Small characters: they have disadvantage on attacks with it.',
    2024: 'You have disadvantage on attacks with it if your score is below 13: Strength for a melee weapon, Dexterity for a ranged one.',
  },
  light: {
    2014: 'Suits fighting with two weapons. After attacking with a light melee weapon in one hand, you can attack with a different light one in the other hand as a bonus action, without adding your ability modifier to that damage.',
    2024: 'Suits fighting with two weapons. After attacking with it, you can make one extra attack with a different Light weapon as a bonus action, without adding your ability modifier to that damage.',
  },
  loading:
    'Slow to reload. You can shoot it only once with each action, bonus action or reaction, however many attacks you have.',
  reach: 'You can hit targets 5 feet farther away than usual: 10 feet for most characters.',
  special: 'Has a rule of its own. Read its description.',
  thrown: 'You can throw it to attack from a distance. Use the same ability as for a melee attack with it.',
  'two-handed': 'Takes both hands to attack with, so you can’t use a shield at the same time.',
  versatile: 'Use it in one hand, or in both hands for more damage.',
};
const MASTERY: Record<string, string> = {
  cleave:
    'When you hit, you can attack a second creature within 5 feet of the first and within your reach. Leave your ability modifier out of that damage. Once per turn.',
  graze: 'When you miss, the target still takes damage equal to the ability modifier you attacked with.',
  nick: 'The extra attack of the Light property is part of your Attack action instead of a bonus action. Once per turn.',
  push: 'When you hit a Large or smaller creature, you can push it up to 10 feet straight away from you.',
  sap: 'When you hit, the target has disadvantage on its next attack before the start of your next turn.',
  slow: 'When you hit and deal damage, the target’s speed drops by 10 feet until the start of your next turn.',
  topple: 'When you hit, the target must succeed on a Constitution save or fall prone.',
  vex: 'When you hit and deal damage, you have advantage on your next attack against that target before the end of your next turn.',
};

const plain = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s*\(.*$/, '');
/** What one property or mastery means. */
export const weaponTerm = (name: string, edition: Edition): string | undefined => {
  const t = PROPERTIES[plain(name)];
  return typeof t === 'object' ? t[edition] : (t ?? MASTERY[plain(name)]);
};

const bothHands = (i: Item) => i.weapon?.versatile && ` In both hands it deals ${i.weapon.versatile}.`;
const feet = (range = '') => {
  const [near, far] = range.replace(/[^\d/]/g, '').split('/');
  return !near
    ? ''
    : far
      ? ` Up to ${near} feet you attack normally. Up to ${far} feet you have disadvantage.`
      : ` It reaches ${near} feet.`;
};

/** Every word worth explaining about an item, most important first. */
export function itemTerms(i: Item, edition: Edition): ItemTerm[] {
  const out: ItemTerm[] = [];
  const w = i.weapon;
  if (w) {
    for (const p of w.properties) {
      const text = weaponTerm(p, edition);
      if (!text) continue;
      const k = plain(p);
      const more =
        k === 'versatile' ? bothHands(i) : k === 'thrown' || (k === 'ammunition' && w.ranged) ? feet(w.range) : '';
      out.push({ name: p, text: `${text}${more || ''}` });
    }
    const m = w.mastery && MASTERY[plain(w.mastery)];
    if (m)
      out.push({ name: `${w.mastery} mastery`, text: `${m} Only for characters who have mastery with this weapon.` });
    out.push(
      w.martial
        ? { name: 'Martial', text: 'Takes training in martial weapons to add your proficiency bonus to attacks.' }
        : { name: 'Simple', text: 'Takes only training in simple weapons, which most characters have.' },
    );
  }
  const a = i.armor;
  if (a) {
    const max = a.dexMax ?? undefined;
    out.push({
      name: `${a.kind[0].toUpperCase()}${a.kind.slice(1)} armor`,
      text:
        a.kind === 'heavy'
          ? `Your Armor Class is ${a.base}. Dexterity doesn’t change it.`
          : max !== undefined
            ? `Your Armor Class is ${a.base} plus your Dexterity modifier, but no more than +${max}.`
            : `Your Armor Class is ${a.base} plus your whole Dexterity modifier.`,
    });
    if (a.stealthDis) out.push({ name: 'Noisy', text: 'You have disadvantage on Dexterity (Stealth) checks.' });
    if (a.strength)
      out.push({
        name: `Strength ${a.strength}`,
        text: `If your Strength is lower than ${a.strength}, your speed drops by 10 feet.`,
      });
  }
  if (i.kind === 'shield')
    out.push({ name: '+2 AC', text: 'Adds 2 to your Armor Class while you hold it. It takes up one hand.' });
  if (i.attunement)
    out.push({
      name: 'Attunement',
      text: `Does its magic only for someone who has bonded with it over a short rest.${i.attuneText ? ` Only ${i.attuneText} can do that.` : ''} You can be attuned to three items at a time.`,
    });
  return out;
}

/** The few facts to compare items by: "1d8 slashing", "AC 14 + Dex (max 2)". */
export const itemFact = (i: Item): string => {
  if (i.weapon) return i.weapon.dice === '0' ? 'No damage' : `${i.weapon.dice} ${i.weapon.type}`.trim();
  if (i.armor)
    return `AC ${i.armor.base}${i.armor.kind === 'heavy' ? '' : i.armor.dexMax !== undefined ? ` + Dex (max ${i.armor.dexMax})` : ' + Dex'}`;
  return '';
};
