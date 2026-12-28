/** Explanations on hover, keyboard focus or a long press. How many appear, and how soon, is a setting on each device. */
import { useEffect, useRef, useState } from 'preact/hooks';

export type TipLevel = 'off' | 'essential' | 'all';
export const tipPrefs = () => ({
  level: (localStorage.getItem('tips') ?? 'all') as TipLevel,
  delay: Number(localStorage.getItem('tip-delay') ?? 350),
});
export const setTipPrefs = (p: Partial<{ level: TipLevel; delay: number }>) => {
  if (p.level) localStorage.setItem('tips', p.level);
  if (p.delay !== undefined) localStorage.setItem('tip-delay', String(p.delay));
  document.documentElement.dataset.tips = tipPrefs().level;
};
document.documentElement.dataset.tips = tipPrefs().level;

/** Reminders in our own words. The full wording is in the rulebook. */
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
const WORDS: Record<string, string> = {
  // numbers on the sheet
  ac: 'Armor Class: an attack has to roll this or higher to hit you.',
  'max hp': 'Hit points when unhurt. At 0 you fall unconscious and start death saves.',
  'temporary hp': 'A buffer lost before your real hit points. It doesn’t add up: keep the larger amount.',
  speed: 'How many feet you can move on your turn. You can split it around your actions.',
  initiative: 'Rolled at the start of a fight. Higher goes first.',
  'passive perception': 'What you notice without rolling. The DM compares it with a hidden creature’s Stealth.',
  proficiency:
    'Added to everything you’re trained in: attacks, saves, skills, spell DCs. It grows with your total level.',
  'save dc': 'What a target has to roll, or beat, to resist your spell or feature.',
  'spell attack': 'Added to the d20 when a spell makes you roll to hit.',
  'hit dice': 'Spent during a short rest to heal: roll one and add your Constitution modifier.',
  'death saves':
    'At 0 HP, roll a d20 on your turn. 10 or more is a success. Three successes and you’re stable; three failures and you die.',
  inspiration: 'Spend it for advantage on one roll (2024: reroll a die you’ve just rolled).',
  exhaustion: 'Builds up from hardship and gets worse with each level. A long rest removes one.',
  advantage: 'Roll two d20s and keep the higher.',
  disadvantage: 'Roll two d20s and keep the lower. Advantage and disadvantage cancel out.',
  'critical hit': 'Roll all the attack’s damage dice twice.',
  expertise: 'Double your proficiency bonus.',
  modifier: 'What a score adds to rolls: every 2 points above 10 gives +1.',
  // abilities
  strength: 'Lifting, breaking, most melee attacks.',
  dexterity: 'Balance, stealth, ranged attacks, AC and initiative.',
  constitution: 'Hit points at every level, and holding concentration.',
  intelligence: 'Memory and reasoning. Wizards cast with it.',
  wisdom: 'Awareness and willpower. Clerics, druids and rangers cast with it.',
  charisma: 'Force of personality. Bards, paladins, sorcerers and warlocks cast with it.',
  // skills
  acrobatics: 'Keep your balance, tumble, slip out of a grapple.',
  'animal handling': 'Calm or read an animal, keep a mount steady.',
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
  'sleight of hand': 'Pick a pocket, palm an object.',
  stealth: 'Go unseen and unheard.',
  survival: 'Track, forage, read the weather, avoid getting lost.',
  // turns
  action: 'One on each of your turns.',
  'bonus action': 'One each turn, only if something gives you one to use.',
  reaction: 'One each round, even on someone else’s turn. It comes back at the start of yours.',
  concentration:
    'You can hold only one such spell. Taking damage calls for a Constitution save: DC 10, or half the damage if that’s higher.',
  ritual: 'Can be cast without a slot by taking 10 minutes longer.',
  cantrip: 'Cast as often as you like, without a slot. It grows with your level.',
  'spell slot': 'Spent to cast a spell of its level or lower. A higher slot often makes the spell stronger.',
  'pact slot': 'Warlock slots: always your highest level, and back after a short rest.',
  prepared: 'Ready to cast. You choose which after a long rest.',
  'short rest': 'About an hour. Spend Hit Dice to heal; some features come back.',
  'long rest': 'About eight hours. Hit points, slots and most features come back.',
  attunement: 'A bond with a magic item, made over a short rest. Three items at most.',
  // weapons
  finesse: 'Use Strength or Dexterity, whichever is better.',
  light: 'Small enough to fight with one in each hand.',
  heavy:
    '2014: disadvantage for Small creatures. 2024: disadvantage below 13 in Strength (melee) or Dexterity (ranged).',
  reach: 'Adds 5 feet to how far you can hit.',
  thrown: 'Can be thrown, with the same ability modifier.',
  'two-handed': 'Needs both hands to attack.',
  versatile: 'Deals more damage when held in two hands.',
  loading: 'Fires once per action, bonus action or reaction.',
  ammunition: 'Uses one arrow, bolt or bullet each shot. You can usually recover half afterwards.',
  special: 'Has its own rule: see its text.',
  range: 'The first number is normal range. Up to the second, you have disadvantage.',
  cleave: 'Mastery: on a hit, attack a second creature beside the first, without your modifier to its damage.',
  graze: 'Mastery: on a miss, still deal your ability modifier in damage.',
  nick: 'Mastery: make the extra Light attack as part of the Attack action.',
  push: 'Mastery: on a hit, push a Large or smaller target 10 feet.',
  sap: 'Mastery: on a hit, the target has disadvantage on its next attack.',
  slow: 'Mastery: on a damaging hit, the target’s speed drops by 10 feet.',
  topple: 'Mastery: on a hit, the target makes a Constitution save or falls prone.',
  vex: 'Mastery: on a damaging hit, you have advantage on your next attack against it.',
  // building
  'point buy': '27 points to spread between 8 and 15. Higher scores cost more.',
  'standard array': 'Six fixed numbers to hand out: fair, and quick.',
  'proficiency bonus': 'Added to everything you’re trained in. It grows with your total level.',
  'hit die': 'How tough a class is: rolled or averaged for hit points at each level.',
};
for (const [k, v] of Object.entries(CONDITION)) WORDS[k.toLowerCase()] = v;
export const explain = (key: string): string | undefined =>
  WORDS[
    key
      .trim()
      .toLowerCase()
      .replace(/\s*\(.*$/, '')
  ];

/** A word with an explanation. Reachable by keyboard and by tapping, unless it's already inside a button. */
export function Term({ children, tip, plain }: { children: string; tip?: string; plain?: boolean }) {
  const t = tip ?? explain(children);
  return t ? (
    <span class="term" data-tip={t} {...(plain ? {} : { tabIndex: 0 })}>
      {children}
    </span>
  ) : (
    <>{children}</>
  );
}
export const Terms = ({ list, sep = ', ' }: { list: string[]; sep?: string }) => (
  <>
    {list.map((x, i) => (
      <span key={x}>
        {i > 0 && sep}
        <Term>{x}</Term>
      </span>
    ))}
  </>
);

interface Shown {
  text: string;
  title?: string;
  x: number;
  top: number;
  bottom: number;
}
/**
 * One popup for the whole page. Anything can carry data-tip (words, or a glossary entry's name).
 * data-tip-more marks extras that only show when the setting is "Everything".
 */
export function TipLayer() {
  const [s, setS] = useState<Shown | null>(null);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on: Element | null = null;
    let warm = 0;
    let pressed = false;
    const hide = () => {
      clearTimeout(timer);
      if (on) {
        on.removeAttribute('aria-describedby');
        warm = Date.now();
      }
      on = null;
      setS(null);
    };
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest('[data-tip]') : null);
    const show = (t: Element) => {
      const raw = t.getAttribute('data-tip') ?? '';
      const text = explain(raw) ?? raw;
      if (!text || !t.isConnected) return;
      const r = t.getBoundingClientRect();
      on = t;
      t.setAttribute('aria-describedby', 'tip');
      setS({
        text,
        title: t.getAttribute('data-tip-title') ?? undefined,
        x: r.left + r.width / 2,
        top: r.top,
        bottom: r.bottom,
      });
    };
    const plan = (t: Element | null, wait: number) => {
      const { level } = tipPrefs();
      if (t === on && on) return;
      if (on) hide();
      else clearTimeout(timer);
      if (!t || level === 'off' || (level === 'essential' && t.hasAttribute('data-tip-more'))) return;
      // moving along a row of things shouldn't make you wait again for each
      timer = setTimeout(() => show(t), Date.now() - warm < 400 ? 60 : wait);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') plan(find(e.target), tipPrefs().delay);
    };
    const focus = (e: FocusEvent) => {
      const t = find(e.target);
      if (t && (e.target as Element).matches(':focus-visible')) plan(t, 150);
      else if (!pressed) hide();
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        hide();
        return;
      }
      const t = find(e.target);
      if (t && t !== on) {
        pressed = false;
        if (t.classList.contains('term')) {
          plan(t, 0);
          return;
        }
        hide();
        timer = setTimeout(() => {
          const { level } = tipPrefs();
          if (level === 'all' || (level === 'essential' && !t.hasAttribute('data-tip-more'))) {
            pressed = true;
            show(t);
          }
        }, 450);
      } else hide();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && !pressed && !find(e.target)?.classList.contains('term')) clearTimeout(timer);
    };
    // after a long press, the tap that follows shouldn't also press the button
    const click = (e: MouseEvent) => {
      if (pressed) {
        pressed = false;
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && on) {
        e.stopPropagation();
        e.preventDefault();
        hide();
      }
    };
    const opts = { capture: true } as const;
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('pointerdown', down, opts);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    document.addEventListener('click', click, opts);
    document.addEventListener('keydown', key, opts);
    document.addEventListener('scroll', hide, opts);
    addEventListener('hashchange', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('pointerdown', down, opts);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.removeEventListener('click', click, opts);
      document.removeEventListener('keydown', key, opts);
      document.removeEventListener('scroll', hide, opts);
      removeEventListener('hashchange', hide);
    };
  }, []);
  useEffect(() => {
    const d = el.current;
    if (!d) return;
    // a popover sits above open dialogs
    try {
      if (d.matches(':popover-open')) d.hidePopover();
      if (s) d.showPopover();
    } catch {
      /* older browsers */
    }
    if (!s) return;
    const w = d.offsetWidth;
    const h = d.offsetHeight;
    d.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, s.x - w / 2))}px`;
    d.style.top = `${s.top - h - 8 > 4 ? s.top - h - 8 : Math.min(innerHeight - h - 8, s.bottom + 8)}px`;
  }, [s]);
  return (
    <div id="tip" class="tip" role="tooltip" popover="manual" ref={el}>
      {s && (
        <>
          {s.title && <b>{s.title}</b>}
          {s.text.length > 420 ? `${s.text.slice(0, 420).replace(/\s+\S*$/, '')}…` : s.text}
        </>
      )}
    </div>
  );
}
export const plainText = (t?: string) =>
  (t ?? '')
    .replace(/\*+/g, '')
    .replace(/^#+\s*/gm, '')
    .trim();
