/**
 * The quick view: from everything a character can do, the few things that matter right now, best first.
 * It only knows what the player may know: what is around comes from their own turn order and map.
 */
import { type PlayAction, playActions } from '../actions.ts';
import { BREAKS, castingOptions, CONDITIONS, currentHp, spellDice } from '../combat.ts';
import type { Health, PlayerView } from '../fight/index.ts';
import type { MapView } from '../map/index.ts';
import { feetBetween } from '../map/index.ts';
import { type Castable, readySpells, spellTime } from '../ready.ts';
import type { ActionTime, Attack, Character, Content, Sheet, Spell } from '../types.ts';
import { ACTS, RIDERS } from './favorites.ts';
import { average, spellWorth } from './suggest.ts';

// ---------------------------------------------------------------- what is around

export interface Near {
  id: string;
  name: string;
  /** how far away, when there is a map */ feet?: number;
  health?: Health;
  tags: string[];
}
export interface Around {
  /** in a fight the DM runs */ fight: boolean;
  turn: boolean;
  next: boolean;
  round?: number;
  /** on a map */ map: boolean;
  /** feet left to move */ left?: number;
  foes: Near[];
  friends: Near[];
}
export function around(
  character: string,
  v?: (PlayerView & { next?: boolean }) | null,
  m?: MapView | null,
): Around | undefined {
  const me = v?.combatants.find((x) => x.character === character);
  if (!v || !me?.mine) return undefined;
  const mine = m?.mine.find((x) => x.id === me.id);
  const at = m?.tokens.find((x) => x.id === me.id);
  const near = (foe: boolean): Near[] =>
    v.combatants
      .filter((x) => x.id !== me.id && x.foe === foe && !x.waiting)
      .map((x) => {
        const t = at && m!.tokens.find((k) => k.id === x.id);
        return {
          id: x.id,
          name: x.name,
          ...(t ? { feet: Math.max(5, feetBetween(at, t)) } : {}),
          health: x.health,
          tags: x.tags.map((k) => k.text),
        };
      })
      .sort((a, b) => (a.feet ?? 1e4) - (b.feet ?? 1e4));
  return {
    fight: v.running && !me.waiting,
    turn: v.running && me.active && !v.between,
    next: v.running && !me.active && !!v.next,
    round: v.round,
    map: !!at,
    ...(mine ? { left: mine.left } : {}),
    foes: near(true).filter((x) => x.health !== 'down'),
    friends: near(false),
  };
}

// ---------------------------------------------------------------- what can be done

export interface Can {
  key: string;
  name: string;
  time: ActionTime;
  /** how good an idea it is now; only for putting them in order */ n: number;
  /** what it does or why now, in a few words */ why: string;
  attack?: Attack;
  act?: PlayAction;
  spell?: Castable;
}
export interface Way {
  text: string;
  can?: Can;
}
export interface Quick {
  state: 'down' | 'stuck' | 'turn' | 'wait' | 'free';
  hp: number;
  max: number;
  /** hurt enough to think about healing */ low: boolean;
  near?: string;
  action: Can[];
  bonus: Can[];
  reaction: Can[];
  /** things to add to a turn without spending an action */ extra: Can[];
  heal: Can[];
  /** what comes on top of an attack */ remember: { name: string; text: string }[];
  /** running now, and can be ended */ on: PlayAction[];
  conditions: { name: string; ways: Way[] }[];
}

/** Spells that do nothing by the numbers but win fights all the same. */
const IN_FIGHT =
  /^(?:misty-step|dimension-door|invisibility|greater-invisibility|mirror-image|shield|counterspell|bless|haste|sanctuary|fog-cloud|wall-of-|silence|darkness|armor-of-agathys|hex|hunters-mark|absorb-elements|blur|heroism|spirit-guardians|forcecage|expeditious-retreat|banishment|power-word-|time-stop|divine-smite)/;
/** These ask for a save too, but nobody means to use them on the spot. */
const NOT_NOW =
  /^(?:plane-shift|teleport|find-|detect-|glyph-of|symbol|alarm|scrying|zone-of-truth|imprisonment|geas|planar-)/;
const forFight = (s: Spell) =>
  !/minute|hour/i.test(s.time) &&
  !NOT_NOW.test(s.id) &&
  (!!s.dice || !!s.attack || !!s.save || !!s.buff || IN_FIGHT.test(s.id));
const plain = (t: string) =>
  t
    .replace(/\*\*|__|^[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
const nameOf = (n: string) =>
  n
    .toLowerCase()
    .replace(/\s*\([^)]*\)|['’]/g, '')
    .replace(/-/g, ' ')
    .trim();
/** Looks a name up in a list of short explanations, also without the feature it belongs to ("Channel Divinity: …"). */
const known = (names: Record<string, string>, n: string): string | undefined => {
  const k = nameOf(n);
  return names[k] ?? names[k.replace(/^.*:\s*/, '')] ?? names[k.replace(/:.*$/, '')];
};
/** The first sentence that says what it does, not when you got it. */
export function gist(a: PlayAction): string {
  const own = known(ACTS, a.name);
  if (own) return own;
  const t = plain(a.text || a.full)
    .replace(
      /^(?:Starting|Beginning) (?:at|when you[^,]*) [^,]*,\s*|^(?:At|By|Upon reaching|When you reach) \d+\w+ level,\s*/i,
      '',
    )
    .replace(
      /^On your turn, |^You can use (?:your|an?) (?:action|bonus action|reaction) to |^As an? (?:action|bonus action|reaction), /i,
      '',
    )
    .replace(/^To do so, |^You can (?!'t|not)/i, '')
    .replace(/^(\w)/, (x) => x.toUpperCase());
  const s = t.split(/(?<=[.!?])\s/)[0];
  return s.length > 110 ? `${s.slice(0, 107).replace(/\s+\S*$/, '')}…` : s;
}
export const usable = (a: PlayAction) => !a.uses || a.uses.max >= 99 || a.uses.left >= a.uses.cost;
const waits = (a: PlayAction) => known(ACTS, a.name) === '';
const HEALS = /\b(?:regain|restore|heal)s?\b[^.]*\bhit points?\b|\bhit points? (?:regained|restored)\b/i;
export const isHeal = (a: PlayAction) =>
  a.effect === 'heal' || (!a.roll && !a.save && a.time !== 'special' && HEALS.test(plain(a.text ?? '') || a.full));
const OTHERS = /\b(?:creatures?|ally|allies|target|someone|willing)\b/i;
export const reachesOthers = (x: Can) =>
  x.spell ? !/^self$/i.test(x.spell.spell.range) : !!x.act && OTHERS.test(x.act.text || x.act.full);
/** How far something reaches in feet, where that is said. */
export function reachOf(x: Can): number {
  if (x.attack) return x.attack.range ? Number(/\d+/.exec(x.attack.range)?.[0] ?? 5) : melee(x.attack);
  const r = x.spell?.spell.range ?? /\bwithin (\d+) (?:feet|ft)/i.exec(x.act?.text || x.act?.full || '')?.[0] ?? '';
  return /touch/i.test(r) || !r
    ? 5
    : /self/i.test(r)
      ? 0
      : /mile|sight|unlimited/i.test(r)
        ? 1e4
        : Number(/\d+/.exec(r)?.[0] ?? 5);
}
const melee = (a: Attack) => (a.properties.some((p) => /^reach/i.test(p)) ? 10 : 5);
/** Shoots only: no use up close. */
const shoots = (a: Attack) => a.properties.some((p) => /^ammunition/i.test(p));

/** Everything that fits, before cutting it down: also what the reminders draw on. */
export interface All {
  attacks: Can[];
  acts: Can[];
  spells: Can[];
}
export function everything(c: Character, sheet: Sheet, content: Content, a?: Around): All {
  const near = a?.foes[0]?.feet;
  const acts = playActions(c, sheet);
  const chance = (bonus: number) => Math.min(0.95, Math.max(0.05, (bonus + 6) / 20));
  const attacks = sheet.attacks
    .filter((x) => x.ammo !== null)
    .map((x): Can => {
      const each = Math.max(0, average(x.damage)) * chance(x.toHit.value);
      let n = each * (x.properties.some((p) => /^loading/i.test(p)) ? 1 : sheet.attacksPerAction);
      let why = x.range && !shoots(x) ? 'Up close or thrown' : x.range ? 'From a distance' : 'Up close';
      if (near !== undefined) {
        const foe = a!.foes[0].name;
        const go = a!.left ?? 0;
        const by = melee(x);
        const far = x.range ? Number(/\d+/.exec(x.range)?.[0] ?? 0) : 0;
        if (shoots(x)) {
          if (near <= 5) {
            n *= 0.5;
            why = `Harder with ${foe} right beside you`;
          } else if (near <= far) why = `${foe} is in range`;
          else if (near - far <= go) why = `Move ${near - far} ft for a clear shot at ${foe}`;
          else {
            n *= 0.4;
            why = `${foe} is too far for a good shot`;
          }
        } else if (near <= by) why = `${foe} is in reach`;
        else if (near <= far) why = `Throw it at ${foe}, or move ${near - by} ft`;
        else if (far && near - far <= go)
          why = `Move ${near - far} ft to throw it at ${foe}, or ${near - by} ft to reach them`;
        else if (near - by <= go) why = `Move ${near - by} ft to reach ${foe}`;
        else {
          n *= 0.1;
          why = `${foe} is too far away`;
        }
      }
      return { key: `atk:${x.id}`, name: x.name, time: 'action', n, why, attack: x };
    })
    .sort((x, y) => y.n - x.n);
  const spells = readySpells(c, sheet, content)
    .filter((x) => !x.ritualOnly && !sheet.noCasting)
    .flatMap((x): Can[] => {
      const s = x.spell;
      const slots = castingOptions(c, sheet, s);
      const slot = slots.find((o) => o.left > 0);
      // some get a spell from their species without having any slots; what it costs then is in its words
      if (x.from ? !usable(x.from) : s.level && !slot && !(x.granted && !slots.length)) return [];
      const k = sheet.casters.find((y) => y.id === x.classId);
      const [worth, said] = spellWorth(s);
      const dice = spellDice(s, slot?.slot ?? Math.max(1, s.level), sheet.level, k ? sheet.mods[k.ability] : 0);
      // cantrips compare with weapons; what costs a slot goes by how good a spell it is
      const beams = s.id === 'eldritch-blast' ? Math.ceil((sheet.level + 1) / 6) : 1;
      const n = s.level
        ? worth + s.level * 0.8 - (s.concentration && c.play.concentration ? 6 : 0)
        : dice
          ? average(dice) *
            (/^\d/.test(dice) && dice.startsWith(`${beams}d`) ? 1 : beams) *
            (s.attack ? chance(k?.attack.value ?? 5) : 0.6)
          : 0.1;
      return [
        {
          key: `spell:${s.id}`,
          name: s.name,
          time: spellTime(s),
          n,
          why:
            [
              said || (dice ? `${dice}${s.damageType ? ` ${s.damageType.toLowerCase()}` : ''}` : ''),
              s.level && s.concentration && c.play.concentration && `Ends ${c.play.concentration.name}`,
            ]
              .filter(Boolean)
              .join('. ') || s.range,
          spell: x,
        },
      ];
    });
  const list = acts
    .filter((x) => usable(x) && !x.on)
    .map((x): Can => {
      const said = x.effect === 'heal' && x.roll ? `Heals ${x.roll}` : gist(x);
      const n =
        (x.buff ? 5 : x.attack !== undefined || (x.roll && x.effect !== 'heal') ? 4 : x.save ? 3.5 : 1.5) +
        (x.uses && x.uses.max < 99 ? 0.7 : 0);
      return { key: `act:${x.key}`, name: x.name, time: x.time, n, why: said, act: x };
    });
  return { attacks, acts: list, spells };
}

// ---------------------------------------------------------------- getting rid of a condition

/** Known ways out that the spell's words don't make plain. */
const ENDS: Record<string, string[]> = {
  'lesser-restoration': ['Blinded', 'Deafened', 'Paralyzed', 'Poisoned'],
  'greater-restoration': ['Charmed', 'Petrified'],
  heal: ['Blinded', 'Deafened'],
  'mass-heal': ['Blinded', 'Deafened'],
  'calm-emotions': ['Charmed', 'Frightened'],
  heroism: ['Frightened'],
  'heroes-feast': ['Frightened', 'Poisoned'],
  'protection-from-poison': ['Poisoned'],
  'freedom-of-movement': ['Grappled', 'Restrained'],
  'misty-step': ['Grappled'],
  'dimension-door': ['Grappled'],
  'power-word-heal': ['Charmed', 'Frightened', 'Paralyzed', 'Stunned'],
};
const word = (c: string) =>
  new RegExp(`\\b(?:${c}|${{ Grappled: 'grapples?', Poisoned: 'poison', Prone: 'stand up' }[c] ?? c})\\b`, 'i');
/** Whether some rules text says that it ends a condition, and doesn't merely cause it or mention when it ends. */
export function endsCondition(text: string, c: string): boolean {
  return plain(text)
    .split(/(?<=[.!?])\s/)
    .some((s) => {
      const t = s.replace(/\b(?:until|at|before|by) the (?:end|start) of\b|\buntil [^,.]*? ends\b/gi, ' ');
      return (
        word(c).test(t) &&
        /\b(?:end|ending|ends (?:one|the|any|all)|cures?|curing|removes?|removing|neutrali[sz]es?|break free|escape|is no longer|are no longer|rid)\b/i.test(
          t,
        ) &&
        !/\b(?:is|are|be|becomes?|or be) (?:\w+ )?(?:blinded|charmed|deafened|frightened|grappled|paralyzed|petrified|poisoned|restrained|stunned)\b(?=[^.]*\b(?:until|for (?:1|one|\d+))\b)/i.test(
          t,
        )
      );
    });
}
const endsAny = (t: string) => CONDITIONS.some((k) => endsCondition(t, k));
/** What anyone can do about it, without any ability of their own. */
const PLAIN: Record<string, string> = {
  Prone: 'Stand up. It costs half your speed.',
  Grappled: 'Use your action to try to break free, with Athletics or Acrobatics.',
  Restrained: 'You can often use your action to break free. Ask the DM what holds you.',
  Frightened: 'Get out of sight of what scares you, and your rolls are normal again.',
  Unconscious: 'A friend can shake you awake or heal you.',
  Poisoned: 'Things that need no attack roll or check work as well as ever.',
  Blinded: 'Ask a friend where the enemy is. Spells and powers that ask for a save still work.',
  Invisible: 'You have the upper hand: attack, or move away unseen.',
};
export function waysOut(condition: string, all: All, stuck: boolean): Way[] {
  const own = stuck
    ? []
    : [...all.spells, ...all.acts]
        .filter((x) =>
          x.spell
            ? ENDS[x.spell.spell.id]?.includes(condition)
            : x.act!.time !== 'special' && condition !== 'Invisible' && endsCondition(x.act!.text || '', condition),
        )
        .sort((a, b) => (a.spell?.spell.level ?? 0) - (b.spell?.spell.level ?? 0))
        .slice(0, 2)
        .map((can) => ({ text: `${can.name} ends this.`, can }));
  const other = PLAIN[condition];
  return [...own, ...(other && !(stuck && condition !== 'Unconscious') ? [{ text: other }] : [])];
}

// ---------------------------------------------------------------- the quick view

const heals_ = (s: Spell) => !!s.heals && forFight(s) && !/\btemporary hit points\b/i.test(s.text);
/** What a feature adds by itself or on a hit. */
export const riders = (sheet: Sheet): { name: string; text: string }[] => {
  const out = new Map<string, string>();
  for (const { feature: f } of sheet.features) {
    const t = RIDERS[nameOf(f.name)];
    if (t && !out.has(f.name)) out.set(f.name, t);
  }
  return [...out].map(([name, text]) => ({ name, text }));
};

const list = (l: Near[]) => l.map((x) => `${x.name}${x.feet === undefined ? '' : `, ${x.feet} ft`}`).join('; ');
const pick = (l: Can[], n: number, least = 0) =>
  l
    .filter((x) => x.n > least)
    .sort((a, b) => b.n - a.n)
    .slice(0, n);

export function quick(
  c: Character,
  sheet: Sheet,
  content: Content,
  a?: Around,
  all = everything(c, sheet, content, a),
): Quick {
  const hp = currentHp(c, sheet);
  const max = sheet.hp.value;
  const stuck = c.play.conditions.some((x) => BREAKS.includes(x));
  const fight = !!a?.fight || !!c.play.turn;
  const turn = a?.fight ? a.turn : !!c.play.turn;
  // without a class yet there are no hit points to lose
  const state = max > 0 && hp <= 0 ? 'down' : stuck ? 'stuck' : fight ? (turn ? 'turn' : 'wait') : 'free';
  const hurt = hp < max;
  const friend = a?.friends.find((x) => x.health === 'down' || x.health === 'critical' || x.health === 'bloodied');
  const heals = [...all.acts.filter((x) => isHeal(x.act!)), ...all.spells.filter((x) => heals_(x.spell!.spell))].filter(
    (x) => hurt || (friend && reachesOthers(x)),
  );
  const healing = new Set(heals.map((x) => x.key));
  const best = all.attacks[0];
  const other = all.attacks.find((x) => best && !!x.attack!.range !== !!best.attack!.range && x.n > best.n * 0.25);
  const magic = all.spells.filter((x) => forFight(x.spell!.spell) && !healing.has(x.key) && !x.spell!.spell.heals);
  // what only ends a condition you don't have is noise
  const idle = (x: Can) =>
    waits(x.act!) ||
    (!x.act!.roll &&
      !x.act!.buff &&
      !x.act!.save &&
      !x.act!.uses &&
      endsAny(x.act!.text || '') &&
      !c.play.conditions.some((k) => endsCondition(x.act!.text || '', k)));
  const can = (t: ActionTime) =>
    all.acts.filter((x) => x.time === t && !healing.has(x.key) && !isHeal(x.act!) && !idle(x));
  const cantrip = pick(
    magic.filter((x) => x.time === 'action' && !x.spell!.spell.level && x.spell!.spell.dice),
    1,
  )[0];
  // whichever does more comes first; a weapon nobody would use next to a good cantrip stays away
  const main = [best, other, cantrip]
    .filter((x): x is Can => !!x && (x !== other || !cantrip || other!.n > cantrip.n * 0.6))
    .filter((x, _, l) => x.n >= Math.max(...l.map((y) => y.n)) * 0.3)
    .sort((x, y) => y.n - x.n);
  const each = (l: Can[]) => new Set(l.map((x) => x.name)).size;
  const bonus = [...can('bonus').map((x) => ({ ...x, n: x.n + 4 })), ...magic.filter((x) => x.time === 'bonus')];
  const reaction = [
    ...can('reaction').map((x) => ({ ...x, n: x.n + 5 })),
    ...magic.filter((x) => x.time === 'reaction'),
  ];
  return {
    state,
    hp,
    max,
    low: hp <= max / 2,
    ...(fight && a?.foes.length && a.map ? { near: list(a.foes.slice(0, 3)) } : {}),
    action: stuck
      ? []
      : [
          ...main,
          ...pick(
            magic.filter((x) => x.time === 'action' && x.spell!.spell.level > 0),
            each(main) > 1 ? 3 : 4,
          ),
          ...pick(can('action'), 2),
        ],
    bonus: stuck ? [] : pick(bonus, 3),
    reaction: stuck ? [] : pick(reaction, 3),
    extra: stuck ? [] : pick(can('free'), 2),
    remember: stuck ? [] : riders(sheet),
    heal: stuck
      ? []
      : heals.sort((x, y) => Number(y.time === 'bonus') - Number(x.time === 'bonus') || x.n - y.n).slice(0, 4),
    on: playActions(c, sheet).filter((x) => x.on),
    conditions: c.play.conditions.map((name) => ({ name, ways: waysOut(name, all, stuck) })),
  };
}
