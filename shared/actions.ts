/**
 * What a character can do on a turn. Features may spell their actions out; where they don't, they are read from the text,
 * so anything imported or typed in still turns up on the Play page.
 */
import { signed } from './engine.ts';
import { evalNumber, evaluate, type Env } from './formula.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  type Ability,
  type Action,
  type ActionTime,
  type ActiveFeature,
  type Character,
  type Edition,
  type Feature,
  type Option,
  type Sheet,
} from './types.ts';
import { DAMAGE } from './util.ts';

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const sentences = (t: string) =>
  t
    .replace(/\*\*/g, '')
    .replace(/^•\s*/gm, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .filter(Boolean);
export const TIME_NAMES: Record<ActionTime, string> = {
  action: 'Action',
  bonus: 'Bonus action',
  reaction: 'Reaction',
  free: 'No action',
  special: 'Special',
};

function timeOf(s: string): ActionTime | undefined {
  if (/\b(?:can't|can’t|cannot|no longer) (?:take|use)\b/i.test(s) && !/\buse (?:this|it)\b/i.test(s)) return undefined;
  if (
    /\b(?:as|use|using|take|takes|spend|with|is) (?:a|your) bonus action\b|\bbonus action (?:on your turn )?to\b/i.test(
      s,
    )
  )
    return 'bonus';
  if (/\b(?:use|using|take|as|with|expend) (?:a|your) reaction\b/i.test(s)) return 'reaction';
  if (
    /\b(?:as an|use an|use your|using your|using an|take an|spend an|requires? (?:you to use )?your) action\b(?! surge)|\bas a (?:magic|utilize|study) action\b|\btake a (?:magic|utilize|study) action\b/i.test(
      s,
    )
  )
    return 'action';
  if (/no action required|\btake one additional action\b/i.test(s)) return 'free';
  return undefined;
}
/** "1d10 + your fighter level" → "1d10 + {classLevel}" */
function rollOf(text: string): Pick<Action, 'roll' | 'effect' | 'damageType'> {
  const plus = `(?:\\s*(?:\\+|plus)\\s*(\\d+|your [\\w ]+? (?:level|modifier)))?`;
  const add = (p?: string) => {
    if (!p) return '';
    if (/^\d/.test(p)) return ` + ${p}`;
    if (/level$/i.test(p)) return ' + {classLevel}';
    const a = ABILITIES.find((x) => p.toLowerCase().includes(ABILITY_NAMES[x].toLowerCase()));
    return a ? ` + {${a}}` : '';
  };
  let m =
    new RegExp(`(temporary )?hit points equal to (\\d+d\\d+)${plus}`, 'i').exec(text) ??
    new RegExp(`regains? ()(\\d+d\\d+)${plus} hit points`, 'i').exec(text);
  if (m) return { roll: `${m[2]}${add(m[3])}`, effect: m[1] ? 'temp' : 'heal' };
  m = new RegExp(`(\\d+d\\d+)${plus} (?:extra )?(${DAMAGE}) damage`, 'i').exec(text);
  return m ? { roll: `${m[1]}${add(m[2])}`, effect: 'damage', damageType: m[3].toLowerCase() } : {};
}

export interface Derived extends Action {
  /** "ki", from "spend 1 ki point" */ pool?: string;
}
/** The actions a feature's text describes, at most one of each kind. */
export function deriveActions(
  f: Pick<Feature | Option, 'id' | 'name' | 'text' | 'resources' | 'buffs' | 'actions'>,
): Derived[] {
  if (f.actions?.length) return f.actions;
  const out: Derived[] = [];
  const all = sentences(f.text);
  const use = f.resources?.[0]?.id;
  for (const [i, s] of all.entries()) {
    const time = timeOf(s);
    if (!time || out.some((a) => a.time === time)) continue;
    // ending something is rarely worth its own entry: "revert to your normal form as a bonus action"
    if (out.length && /\b(?:end|revert|dismiss|extinguish|deactivate)\b/i.test(s)) continue;
    const near = all.slice(i, i + 4).join(' ');
    const spend =
      /\b(?:spend|expend|use) (one|two|three|four|five|six|\d+) (?:of your )?([a-z]+)(?: points?| dic?e)/i.exec(s) ??
      /\b(?:spend|expend) (one|two|three|four|five|six|\d+) (?:of your )?([a-z]+)(?: points?| dic?e)/i.exec(near);
    const save = new RegExp(
      `(?:make|makes|succeed on|succeeds on|against) an? (${Object.values(ABILITY_NAMES).join('|')}) saving throw`,
      'i',
    ).exec(near)?.[1];
    out.push({
      id: out.length ? `${f.id}-${time}` : f.id,
      name: f.name,
      time,
      text: s,
      ...(out.length ? {} : rollOf(near)),
      ...(use && !out.length
        ? { uses: use }
        : spend
          ? { pool: spend[2].toLowerCase(), cost: String(NUM[spend[1].toLowerCase()] ?? Number(spend[1])) }
          : {}),
      ...(save ? { save: ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === save.toLowerCase()) } : {}),
      ...(f.buffs?.length === 1 && !out.length ? { buff: f.buffs[0].id } : {}),
    });
  }
  // limited uses with no stated action, and states to switch on, still need a button
  if (!out.length && f.buffs?.length)
    for (const b of f.buffs)
      out.push({
        id: b.id,
        name: b.name,
        time: 'special',
        text: b.text,
        buff: b.id,
        ...(b.uses ? { uses: b.uses } : {}),
      });
  if (!out.length && use)
    out.push({ id: f.id, name: f.name, time: 'special', text: all[0], uses: use, ...rollOf(f.text) });
  return out;
}

export interface PlayAction {
  key: string;
  name: string;
  time: ActionTime;
  source: string;
  text?: string;
  full: string;
  uses?: { id: string; name: string; left: number; max: number; cost: number };
  /** bonus to hit */ attack?: number;
  roll?: string;
  effect?: Action['effect'];
  damageType?: string;
  save?: Ability;
  dc?: number;
  condition?: string;
  buff?: string;
  on?: boolean;
  spell?: string;
  /** item it comes from, and whether using it uses one up */
  entry?: string;
  consume?: boolean;
}

/** Everything the character's features and items let them do right now. */
export function playActions(c: Character, s: Sheet): PlayAction[] {
  const out: PlayAction[] = [];
  const env = (classLevel: number): Env => ({
    vars: {
      ...Object.fromEntries(ABILITIES.map((a) => [a, s.mods[a]])),
      prof: s.prof,
      level: s.level,
      classLevel,
      speed: s.speed.value,
      spellAttack: s.casters.length
        ? Math.max(...s.casters.map((k) => k.attack.value))
        : s.prof + Math.max(s.mods.int, s.mods.wis, s.mods.cha),
      armor: 'none',
      shield: false,
      class: '',
      armorWeapon: s.armorWeapon,
    },
    fns: {
      level: (id) => s.classes.find((k) => k.id === id)?.level ?? 0,
      has: (id) => s.features.some((f) => f.feature.id === id),
      active: (id) => c.play.buffs.includes(String(id)),
    },
  });
  const fill = (t: string | undefined, e: Env) =>
    t?.replace(/\{([^{}]+)\}/g, (w, f) => {
      try {
        return String(evaluate(f, e));
      } catch {
        return w;
      }
    });
  const num = (t: string | undefined, e: Env) => {
    if (!t) return undefined;
    try {
      return evalNumber(t, e);
    } catch {
      return undefined; // shown without a number
    }
  };
  const left = (id: string) => {
    const r = s.resources.find((x) => x.id === id);
    return r && { id, name: r.name, max: r.max, left: r.max - (c.play.resourcesUsed[id] ?? 0) };
  };
  const pool = (w: string) =>
    s.resources.find((r) =>
      r.name
        .toLowerCase()
        .split(/\W+/)
        .some((x) => x.replace(/s$/, '') === w.replace(/s$/, '')),
    )?.id;
  const classOf = (f: ActiveFeature) =>
    s.classes.find((k) => f.source.startsWith(k.name) || (k.subclass && f.source.startsWith(k.subclass)));

  // options know what they were picked for: a curse spends a use of the feature that offers curses
  const parentOf = (f: ActiveFeature) =>
    s.features.find(
      (p) =>
        p !== f &&
        p.feature.choices?.some(
          (ch) =>
            ch.kind === 'option' &&
            (f.key.startsWith(`${p.key.slice(0, p.key.lastIndexOf('/'))}/${ch.id}/`) ||
              f.key.startsWith(`${p.key}/${ch.id}/`)),
        ),
    );
  const parents = new Map(s.features.map((f) => [f, parentOf(f)]));
  const replaced = new Set<ActiveFeature>();
  const own = new Map<ActiveFeature, Derived[]>();
  for (const f of s.features) {
    const p = parents.get(f);
    let list = deriveActions(f.feature);
    if (p && list.length) {
      const offers = /\b(?:choose|use|invoke|activate|expend|spend)\b/i.test(p.feature.text);
      const res = p.feature.resources?.length === 1 ? p.feature.resources[0].id : undefined;
      const time = deriveActions({ ...p.feature, buffs: undefined, resources: undefined })[0]?.time;
      list = list.map((a) => ({
        ...a,
        ...(a.time === 'special' && time ? { time } : {}),
        ...(!a.uses && !a.pool && res && offers ? { uses: res } : {}),
      }));
      if (res || list.some((a) => a.buff)) replaced.add(p);
    }
    own.set(f, list);
  }
  const seen = new Set<string>();
  // a later feature that only raises how often you can do something isn't a second thing to do
  const spentBy = new Map<string, ActiveFeature>();
  for (const [f, l] of own)
    for (const a of l) if (a.uses && a.time !== 'special' && !spentBy.has(a.uses)) spentBy.set(a.uses, f);
  for (const f of s.features) {
    if (replaced.has(f) || seen.has(f.feature.id)) continue;
    seen.add(f.feature.id);
    const cls = classOf(f);
    const e = env(cls?.level ?? s.level);
    for (const a of own.get(f)!) {
      if (a.time === 'special' && a.uses && !a.roll && !a.buff && (spentBy.get(a.uses) ?? f) !== f) continue;
      const id = a.uses ?? (a.pool ? pool(a.pool) : undefined);
      const r = id ? left(id) : undefined;
      let dc: number | undefined;
      if (a.dc) dc = num(a.dc, e);
      else if (a.save) {
        const own = s.values.find(
          (v) =>
            / save DC$/i.test(v.name) &&
            (!cls || v.source.startsWith(cls.name) || v.source.startsWith(cls.subclass ?? '\0')),
        );
        dc = (own?.value as number | undefined) ?? s.casters.find((k) => k.id === cls?.id)?.dc.value;
      }
      const cost = num(a.cost, e) ?? 1;
      out.push({
        key: `${f.key}/${a.id}`,
        name: a.name,
        time: a.time,
        source: f.source,
        text: a.text,
        full: f.feature.text,
        ...(r ? { uses: { ...r, cost } } : {}),
        attack: num(a.attack, e),
        roll: fill(a.roll, e),
        effect: a.effect,
        damageType: a.damageType,
        save: a.save,
        dc,
        buff: a.buff,
        on: a.buff ? c.play.buffs.includes(a.buff) : undefined,
        condition: a.condition,
        spell: a.spell,
      });
    }
  }
  for (const { entry, item } of s.items)
    for (const a of deriveItem(item)) {
      const e = env(s.level);
      const r = a.uses ? left(`${entry}/${a.uses}`) : undefined;
      out.push({
        key: `${entry}/${a.id}`,
        entry,
        name: a.name,
        time: a.time,
        source: item.name,
        text: a.text,
        full: item.text ?? '',
        ...(r ? { uses: { ...r, cost: num(a.cost, e) ?? 1 } } : {}),
        attack: num(a.attack, e),
        roll: fill(a.roll, e),
        effect: a.effect,
        damageType: a.damageType,
        save: a.save,
        dc: num(a.dc, e),
        condition: a.condition,
        buff: a.buff,
        on: a.buff ? c.play.buffs.includes(a.buff) : undefined,
        spell: a.spell,
        consume: a.consume,
      });
    }
  // companions and devices they made: what each can do on your word
  for (const m of c.made ?? []) {
    const x = s.makes.find((k) => k.from === m.from);
    if (!x?.making.body) continue;
    const kind = x.making.kinds?.find((k) => k.id === m.kind);
    const e = env(x.classLevel);
    for (const a of kind?.actions ?? x.making.actions ?? []) {
      const r = a.uses ? left(`${m.id}/${a.uses}`) : undefined;
      out.push({
        key: `${m.id}/${a.id}`,
        name: a.name,
        time: a.time,
        source: m.name,
        text: a.text,
        full: kind?.text ?? x.making.text ?? '',
        ...(r ? { uses: { ...r, cost: num(a.cost, e) ?? 1 } } : {}),
        attack: num(a.attack, e),
        roll: fill(a.roll, e),
        effect: a.effect,
        damageType: a.damageType,
        save: a.save,
        dc: a.dc ? num(a.dc, e) : a.save ? x.dc : undefined,
      });
    }
  }
  return out;
}
const deriveItem = (i: {
  id: string;
  name: string;
  text?: string;
  actions?: Action[];
  buffs?: Option['buffs'];
  resources?: Option['resources'];
  effects?: Option['effects'];
}): Action[] =>
  i.actions?.length
    ? i.actions
    : i.buffs?.length || i.resources?.length
      ? deriveActions({ id: i.id, name: i.name, text: i.text ?? '', buffs: i.buffs, resources: i.resources })
      : [];

export interface Standard {
  name: string;
  time: ActionTime;
  text: string;
  /** done with one of the attacks of the Attack action */ attack?: boolean;
  /** rolled for it */ check?: string;
  /** what the target has to beat */ dc?: number;
}
/** What everyone can do, in short. */
export function standardActions(edition: Edition, s: Sheet): Standard[] {
  const y = edition === '2024';
  const off = s.attacks.find((a) => a.second);
  const dc = 8 + s.mods.str + s.prof;
  const big = 'It can be at most one size larger than you.';
  const versus = 'Roll Athletics against its Athletics or Acrobatics, whichever it prefers.';
  const saves = `Instead of dealing damage with an unarmed strike, it makes a Strength or Dexterity save, DC ${dc}.`;
  const how = (what: string) =>
    y ? `${saves} If it fails, ${what} ${big}` : `Takes the place of one attack. ${versus} If you win, ${what} ${big}`;
  const roll = y ? { dc } : { check: 'athletics' };
  return [
    {
      name: 'Attack',
      time: 'action',
      text: `Make ${s.attacksPerAction > 1 ? `${s.attacksPerAction} attacks` : 'one attack'} with a weapon or unarmed strike.${y ? ' You can equip or unequip one weapon with each.' : ' You can also grapple or shove with one of them.'}`,
    },
    {
      name: 'Shove',
      time: 'action',
      attack: true,
      ...roll,
      text: how('you push it 5 feet away or knock it prone, as you choose.'),
    },
    {
      name: 'Grapple',
      time: 'action',
      attack: true,
      ...roll,
      text: how('it is grappled: its speed is 0 while you hold it. You need a free hand.'),
    },
    { name: 'Dash', time: 'action', text: `Move up to ${s.speed.value} more feet this turn.` },
    { name: 'Disengage', time: 'action', text: 'Moving away doesn’t provoke opportunity attacks this turn.' },
    {
      name: 'Dodge',
      time: 'action',
      text: 'Until your next turn, attacks against you have disadvantage and you have advantage on Dexterity saves.',
    },
    {
      name: 'Help',
      time: 'action',
      text: 'Give an ally advantage on their next check for a task, or on their next attack against a creature near you.',
    },
    {
      name: 'Hide',
      time: 'action',
      text: y
        ? 'Make a DC 15 Stealth check while out of sight or in cover to become hidden.'
        : 'Make a Stealth check to become hidden.',
    },
    {
      name: 'Ready',
      time: 'action',
      text: 'Choose a trigger and what you’ll do. You use your reaction when it happens.',
    },
    {
      name: 'Search',
      time: 'action',
      text: y
        ? 'Make a Wisdom check: Perception, Insight, Medicine or Survival.'
        : 'Make a Perception or Investigation check to find something.',
    },
    ...(y
      ? [
          {
            name: 'Study',
            time: 'action' as const,
            text: 'Make an Intelligence check to recall or work something out.',
          },
          {
            name: 'Influence',
            time: 'action' as const,
            text: 'Make a Charisma or Animal Handling check to change a creature’s attitude.',
          },
          { name: 'Utilize', time: 'action' as const, text: 'Use an object that needs your action.' },
        ]
      : [
          {
            name: 'Use an object',
            time: 'action' as const,
            text: 'Use an object that needs your action, or a second object this turn.',
          },
        ]),
    ...(off
      ? [
          {
            name: `Off hand: ${off.name}`,
            time: 'bonus' as const,
            text: `After attacking with your main hand: ${signed(off.toHit.value)} to hit, ${off.second} ${off.damageType}.${y ? ' With the Nick mastery it’s part of the Attack action instead.' : ''}`,
          },
        ]
      : []),
    {
      name: 'Opportunity attack',
      time: 'reaction',
      text: 'When a creature you can see leaves your reach, make one melee attack against it.',
    },
  ];
}
