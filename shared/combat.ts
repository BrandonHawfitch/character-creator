/** What happens at the table: each function takes a character and returns the changed one. */
import { rested } from './craft.ts';
import { type Recovery, recover as recoverSlots, restReport } from './rest.ts';
import { leaves, STATES } from './conditions.ts';
import { evalNumber } from './formula.ts';
import type { PlayAction } from './actions.ts';
import { summonsOf } from './summon.ts';
import type { ActionTime, Attack, Buff, Character, Content, Edition, Play, Sheet, Spell, Summoned } from './types.ts';

export { CONDITIONS } from './conditions.ts';
/** These end concentration at once. */
export const BREAKS = ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'];

const play = (c: Character, p: Partial<Play>, text?: string): Character => ({
  ...c,
  play: {
    ...c.play,
    ...p,
    log: text ? [{ at: new Date().toISOString(), text }, ...c.play.log].slice(0, 100) : c.play.log,
  },
});
export const currentHp = (c: Character, s: Sheet) => Math.min(s.hp.value, c.play.hp ?? s.hp.value);
export const log = (c: Character, text: string) => play(c, {}, text);

export function damage(
  c: Character,
  s: Sheet,
  amount: number,
): { c: Character; concentration?: number; note?: string } {
  if (amount <= 0) return { c };
  const before = currentHp(c, s);
  const absorbed = Math.min(c.play.temp, amount);
  const rest = amount - absorbed;
  const hp = Math.max(0, before - rest);
  const p: Partial<Play> = { temp: c.play.temp - absorbed, hp };
  let text = `Took ${amount} damage${absorbed ? ` (${absorbed} from temporary HP)` : ''}: ${hp} HP left.`;
  let note: string | undefined;
  if (before === 0 && rest > 0) {
    const fail = Math.min(3, c.play.death.fail + 1);
    p.death = { ...c.play.death, fail };
    if (rest >= s.hp.value) p.death = { ...p.death, fail: 3 };
    note =
      p.death.fail >= 3
        ? 'That is the third failed death save.'
        : 'Damage at 0 HP is a failed death save (two if it was a critical hit).';
    text += ' Failed a death save.';
  } else if (hp === 0) {
    if (rest - before >= s.hp.value) {
      p.death = { success: 0, fail: 3 };
      note = 'Massive damage: this kills outright.';
    } else {
      p.death = { success: 0, fail: 0 };
      note = 'Down to 0 HP: unconscious, and making death saves.';
    }
    if (c.play.concentration) {
      text += ` Lost concentration on ${c.play.concentration.name}.`;
      Object.assign(p, endConcentration(c, true));
    }
    return { c: play(c, p, text), note };
  }
  const dc = c.play.concentration && hp > 0 ? concentrationDc(c.edition, amount) : undefined;
  return { c: play(c, p, text), concentration: dc, note };
}

export function heal(c: Character, s: Sheet, amount: number): Character {
  if (amount <= 0) return c;
  const before = currentHp(c, s);
  const hp = Math.min(s.hp.value, before + amount);
  return play(
    c,
    { hp: hp === s.hp.value ? null : hp, ...(before === 0 ? awake(c) : {}) },
    `Healed ${hp - before}: ${hp} HP.`,
  );
}
/** Temporary HP don't add up: the higher amount stays. */
export const gainTemp = (c: Character, amount: number): Character =>
  amount > c.play.temp ? play(c, { temp: amount }, `${amount} temporary HP.`) : c;

/** What it takes to keep concentrating after this much damage. */
export const concentrationDc = (edition: Edition, amount: number) =>
  Math.min(edition === '2024' ? 30 : Infinity, Math.max(10, Math.floor(amount / 2)));

/** Any hit points at all bring someone back from 0: death saves are over, and so is being unconscious. */
const awake = (c: Character): Partial<Play> => ({
  death: { success: 0, fail: 0 },
  conditions: c.play.conditions.filter((x) => x !== 'Unconscious'),
});
/** Puts someone at exactly this many hit points. */
export function setHp(c: Character, s: Sheet, to: number): Character {
  const before = currentHp(c, s);
  const hp = Math.max(0, Math.min(s.hp.value, to));
  return play(c, {
    hp: hp === s.hp.value ? null : hp,
    ...(before === 0 && hp > 0 ? awake(c) : {}),
    ...(before > 0 && hp === 0 ? { death: { success: 0, fail: 0 }, ...endConcentration(c, true) } : {}),
  });
}

/** What was called and is still there once this is over. Without concentration it goes; broken, some turn on their caster. */
const without = (l: Summoned[] | undefined, gone: (x: Summoned) => boolean, broken = false) =>
  l && l.flatMap((x) => (!gone(x) ? [x] : broken && x.wild ? [{ ...x, held: undefined, loose: true as const }] : []));
/** The conditions left when the spell they concentrate on is over, on themselves too. */
const lasting = (c: Character) => {
  const over = leaves(c.play.concentration?.spell ?? '')?.state;
  return over ? c.play.conditions.filter((x) => x !== over) : c.play.conditions;
};
const endConcentration = (c: Character, broken = false): Partial<Play> => ({
  concentration: null,
  conditions: lasting(c),
  buffs: c.play.buffs.filter((b) => b !== c.play.concentration?.spell),
  ...(c.play.summons ? { summons: without(c.play.summons, (x) => !!x.held, broken) } : {}),
});
export const dropConcentration = (c: Character, why = 'Ended'): Character =>
  c.play.concentration
    ? play(c, endConcentration(c, why === 'Lost'), `${why} concentration on ${c.play.concentration.name}.`)
    : c;

/** Sends away what was called. A spell that was only kept up for it ends too. */
export function dismiss(c: Character, id: string, why = 'is gone'): Character {
  const x = c.play.summons?.find((y) => y.id === id);
  if (!x) return c;
  const summons = c.play.summons!.filter((y) => y !== x);
  const over = x.held && c.play.concentration?.spell === x.spell && !summons.some((y) => y.held);
  return play(c, { ...(over ? endConcentration(c) : {}), summons }, `${x.name} ${why}.`);
}
/** One of them dropped to 0 hit points. */
export function summonFell(c: Character, id: string): Character {
  const x = c.play.summons?.find((y) => y.id === id);
  if (!x) return c;
  const lost = (x.lost ?? 0) + 1;
  if (lost >= x.n) return dismiss(c, id, 'dropped to 0 hit points and is gone');
  return play(
    c,
    { summons: c.play.summons!.map((y) => (y === x ? { ...x, lost } : y)) },
    `${x.name}: one is gone, ${x.n - lost} left.`,
  );
}

export function deathSave(c: Character, roll: number): { c: Character; note: string } {
  const d = { ...c.play.death };
  if (roll === 20)
    return {
      c: play(c, { hp: 1, ...awake(c) }, 'Death save: natural 20! Back up with 1 HP.'),
      note: 'Natural 20: back up with 1 HP.',
    };
  if (roll === 1) d.fail = Math.min(3, d.fail + 2);
  else if (roll >= 10) d.success = Math.min(3, d.success + 1);
  else d.fail = Math.min(3, d.fail + 1);
  const note =
    d.fail >= 3
      ? 'Three failures.'
      : d.success >= 3
        ? 'Three successes: stable.'
        : roll >= 10
          ? 'Success.'
          : roll === 1
            ? 'Natural 1: two failures.'
            : 'Failure.';
  return { c: play(c, { death: d }, `Death save: ${roll}. ${note}`), note };
}

interface CastOptions {
  slot: number;
  pact?: boolean;
  /** ritual, or a free use */ free?: boolean;
  self?: boolean;
  /** the creatures it brings */ summon?: Summoned;
}

export const slotsLeft = (c: Character, s: Sheet, level: number) =>
  Math.max(0, (s.slots[level - 1] ?? 0) - (c.play.slotsUsed[level] ?? 0));
export const pactLeft = (c: Character, s: Sheet) => Math.max(0, (s.pact?.count ?? 0) - c.play.pactUsed);

/** Ways to cast a spell right now. */
export function castingOptions(c: Character, s: Sheet, sp: Spell): { slot: number; pact?: boolean; left: number }[] {
  if (sp.level === 0) return [];
  const out: { slot: number; pact?: boolean; left: number }[] = s.slots
    .map((max, i) => ({ slot: i + 1, left: slotsLeft(c, s, i + 1), max }))
    .filter((x) => x.max && x.slot >= sp.level);
  if (s.pact && s.pact.level >= sp.level) out.push({ slot: s.pact.level, pact: true, left: pactLeft(c, s) });
  return out;
}

export function cast(c: Character, s: Sheet, sp: Spell, o: CastOptions): Character {
  const p: Partial<Play> = {};
  if (sp.level > 0 && !o.free) {
    if (o.pact) {
      if (pactLeft(c, s) < 1) return c;
      p.pactUsed = c.play.pactUsed + 1;
    } else {
      if (slotsLeft(c, s, o.slot) < 1) return c;
      p.slotsUsed = { ...c.play.slotsUsed, [o.slot]: (c.play.slotsUsed[o.slot] ?? 0) + 1 };
    }
  }
  let buffs = c.play.buffs;
  if (sp.concentration) {
    buffs = buffs.filter((b) => b !== c.play.concentration?.spell);
    p.conditions = lasting(c);
    p.concentration = { spell: sp.id, name: sp.name };
    if (c.play.summons) p.summons = without(c.play.summons, (x) => !!x.held);
  }
  if (o.summon) {
    const one = summonsOf(sp)?.one;
    p.summons = [...(p.summons ?? c.play.summons ?? []).filter((x) => !(one && x.spell === sp.id)), o.summon].slice(
      -50,
    );
  }
  if (sp.buff && o.self && !buffs.includes(sp.buff)) buffs = [...buffs, sp.buff];
  p.buffs = buffs;
  const state = leaves(sp.id);
  if (state && (state.self || o.self)) {
    const now = p.conditions ?? c.play.conditions;
    if (!now.includes(state.state)) p.conditions = [...now, state.state];
  }
  if (c.play.turn)
    p.turn = {
      ...c.play.turn,
      ...(/bonus/i.test(sp.time)
        ? { bonus: true }
        : /reaction/i.test(sp.time)
          ? { reaction: true }
          : /action/i.test(sp.time)
            ? { action: true }
            : {}),
    };
  return play(
    c,
    p,
    `Cast ${sp.name}${sp.level && !o.free ? ` with a level ${o.slot} ${o.pact ? 'pact ' : ''}slot` : ''}.`,
  );
}

/** The spell's dice at a slot level (or character level for cantrips), with the ability modifier filled in. */
export function spellDice(sp: Spell, slot: number, charLevel: number, mod: number): string | undefined {
  if (!sp.dice) return undefined;
  const at = sp.level === 0 ? charLevel : slot;
  const key = Object.keys(sp.dice)
    .map(Number)
    .sort((a, b) => b - a)
    .find((k) => k <= at);
  return key === undefined
    ? Object.values(sp.dice)[0]
    : sp.dice[key]?.replace(/\+ MOD/, mod < 0 ? `− ${-mod}` : `+ ${mod}`);
}

export function useResource(c: Character, s: Sheet, id: string, delta: number): Character {
  const r = s.resources.find((x) => x.id === id);
  if (!r) return c;
  const used = Math.max(0, Math.min(r.max, (c.play.resourcesUsed[id] ?? 0) + delta));
  if (used === (c.play.resourcesUsed[id] ?? 0)) return c;
  return play(
    c,
    { resourcesUsed: { ...c.play.resourcesUsed, [id]: used } },
    `${r.name}: ${r.max - used} of ${r.max} left.`,
  );
}

/** Gives back every use of these, whatever would normally bring them back. Without a list: of everything. */
export function resetUses(c: Character, s: Sheet, ids?: string[]): Character {
  const list = s.resources.filter((r) => (!ids || ids.includes(r.id)) && (c.play.resourcesUsed[r.id] ?? 0) > 0);
  if (!list.length) return c;
  return play(
    c,
    { resourcesUsed: { ...c.play.resourcesUsed, ...Object.fromEntries(list.map((r) => [r.id, 0])) } },
    `Reset by hand: ${list.map((r) => r.name).join(', ')}.`,
  );
}
export function toggleBuff(c: Character, s: Sheet, content: Content, id: string): { c: Character; note?: string } {
  const b = s.buffs.find((x) => x.id === id) ?? content.buffs[id];
  if (!b) return { c };
  if (c.play.buffs.includes(id)) {
    const conc = c.play.concentration?.spell === id;
    return {
      c: play(
        c,
        { ...(conc ? endConcentration(c) : {}), buffs: c.play.buffs.filter((x) => x !== id) },
        `${b.name} ended.`,
      ),
    };
  }
  let out = c;
  if (b.uses) {
    const r = s.resources.find((x) => x.id === b.uses);
    if (r && r.max - (c.play.resourcesUsed[r.id] ?? 0) < 1) return { c, note: `No uses of ${r.name} left.` };
    if (r) out = useResource(c, s, r.id, 1);
  }
  return { c: play(out, { buffs: [...out.play.buffs, id] }, `${b.name} started.`) };
}

export function toggleCondition(c: Character, name: string): Character {
  const on = !c.play.conditions.includes(name);
  const next = play(
    c,
    { conditions: on ? [...c.play.conditions, name] : c.play.conditions.filter((x) => x !== name) },
    `${name} ${on ? 'began' : 'ended'}.`,
  );
  return on && BREAKS.includes(name) ? dropConcentration(next, 'Lost') : next;
}

export function spendHitDie(c: Character, s: Sheet, die: number, roll: number): Character {
  const max = s.classes.filter((x) => x.hitDie === die).reduce((n, x) => n + x.level, 0);
  const used = c.play.hitDiceUsed[`d${die}`] ?? 0;
  if (used >= max) return c;
  const healed = Math.max(c.edition === '2024' ? 1 : 0, roll + s.mods.con);
  return heal(
    play(
      c,
      { hitDiceUsed: { ...c.play.hitDiceUsed, [`d${die}`]: used + 1 } },
      `Spent a d${die} Hit Die: rolled ${roll}.`,
    ),
    s,
    healed,
  );
}

/** `from`: the hit points before any Hit Dice were rolled for this rest. */
export function shortRest(c: Character, s: Sheet, from = currentHp(c, s)): Character {
  const used = { ...c.play.resourcesUsed };
  for (const r of s.resources) {
    if (r.reset === 'short') delete used[r.id];
    else if (r.shortRegain && used[r.id]) used[r.id] = Math.max(0, used[r.id] - r.shortRegain);
  }
  const out = play(
    c,
    {
      resourcesUsed: used,
      pactUsed: 0,
      turn: null,
      buffs: c.play.buffs.filter((b) => b === 'mage-armor' || b === 'aid'),
      // an hour is as long as the others last
      ...(c.play.summons ? { summons: without(c.play.summons, (x) => !x.stays && !x.held) } : {}),
    },
    'Short rest.',
  );
  return play(out, { rest: restReport('short', c, out, s, { from, to: currentHp(out, s) }) });
}
/** Spell slots brought back during a short rest. */
export function recover(c: Character, s: Sheet, r: Recovery, picks: Record<number, number>): Character {
  const out = recoverSlots(c, s, r, picks);
  return out === c ? c : log(out, `${r.name}: spell slots came back.`);
}

/** Uses that come back for each event of a contest, whenever the DM says a new one begins. */
export function newEvent(c: Character, s: Sheet, o: { heal?: boolean; clear?: boolean } = {}): Character {
  const used = Object.fromEntries(
    Object.entries(c.play.resourcesUsed).filter(([id]) => s.resources.find((r) => r.id === id)?.reset !== 'event'),
  );
  return play(
    c,
    {
      resourcesUsed: used,
      ...(o.heal ? { hp: null, temp: 0, ...(currentHp(c, s) === 0 ? awake(c) : {}) } : {}),
      ...(o.clear ? { conditions: [] } : {}),
    },
    'A new event began.',
  );
}

const STAYS = ['Cursed', 'Diseased', 'Banished', 'Ethereal', 'Polymorphed', 'Disguised', 'Swallowed'];
const PASSES = new Set(STATES.flatMap((x) => (x.group !== 'basic' && !STAYS.includes(x.name) ? [x.name] : [])));

export function longRest(before: Character, s: Sheet): Character {
  const c = rested(before);
  const used = Object.fromEntries(
    Object.entries(c.play.resourcesUsed).filter(([id]) =>
      ['none', 'event'].includes(s.resources.find((r) => r.id === id)?.reset ?? ''),
    ),
  );
  // 2014: half your Hit Dice come back, biggest first. 2024: all of them
  const dice = { ...c.play.hitDiceUsed };
  if (c.edition === '2024') for (const k of Object.keys(dice)) delete dice[k];
  else {
    let back = Math.max(1, Math.floor(s.level / 2));
    for (const k of Object.keys(dice).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))) {
      const n = Math.min(back, dice[k]);
      dice[k] -= n;
      back -= n;
      if (!dice[k]) delete dice[k];
    }
  }
  const out = play(
    c,
    {
      hp: null,
      temp: 0,
      slotsUsed: {},
      pactUsed: 0,
      resourcesUsed: used,
      hitDiceUsed: dice,
      exhaustion: Math.max(0, c.play.exhaustion - 1),
      concentration: null,
      buffs: [],
      ...(c.play.summons ? { summons: without(c.play.summons, (x) => !x.stays) } : {}),
      death: { success: 0, fail: 0 },
      turn: null,
      // whatever a spell or a blow left is over by then; an illness or a curse isn't
      conditions: c.play.conditions.filter((x) => x !== 'Unconscious' && !PASSES.has(x)),
    },
    'Long rest.',
  );
  return play(out, {
    rest: restReport('long', before, out, s, { from: currentHp(before, s), to: currentHp(out, s) }),
  });
}

/** Mark what an action used up this turn, if turns are being tracked. */
export const spendTurn = (c: Character, time: ActionTime): Character =>
  c.play.turn && (time === 'action' || time === 'bonus' || time === 'reaction') && !c.play.turn[time]
    ? { ...c, play: { ...c.play, turn: { ...c.play.turn, [time]: true } } }
    : c;

/** Everything using a feature or item does at once: uses spent, effect switched, healing applied, item used up. */
export function doAction(
  c: Character,
  s: Sheet,
  content: Content,
  a: PlayAction,
  rolled?: number,
): { c: Character; note?: string } {
  let out = c;
  const ending = !!a.buff && c.play.buffs.includes(a.buff);
  if (!ending && a.uses && a.uses.max < 99 && a.uses.left < a.uses.cost)
    return {
      c,
      note: a.uses.left
        ? `${a.name} needs ${a.uses.cost} ${a.uses.name}, and you have ${a.uses.left}.`
        : `No uses of ${a.uses.name} left.`,
    };
  if (a.buff) {
    const r = toggleBuff(out, s, content, a.buff);
    if (r.note) return r;
    out = r.c;
  }
  if (ending) return { c: out };
  const spent = a.buff && (s.buffs.find((b) => b.id === a.buff) ?? content.buffs[a.buff])?.uses;
  if (a.uses && a.uses.max < 99 && !spent) out = useResource(out, s, a.uses.id, a.uses.cost);
  if (rolled !== undefined && a.effect === 'heal') out = heal(out, s, rolled);
  if (rolled !== undefined && a.effect === 'temp') out = gainTemp(out, rolled);
  if (a.condition && !out.play.conditions.includes(a.condition)) out = toggleCondition(out, a.condition);
  if (a.consume && a.entry)
    out = {
      ...out,
      inventory: out.inventory.flatMap((e) => (e.id !== a.entry ? [e] : e.qty > 1 ? [{ ...e, qty: e.qty - 1 }] : [])),
    };
  if (out === c || !a.buff) out = play(out, {}, `Used ${a.name}.`);
  return { c: spendTurn(out, a.time) };
}
/** Make an attack: spends the action, and one piece of ammunition. */
export function attack(c: Character, a: Attack): { c: Character; note?: string } {
  let out = spendTurn(c, 'action');
  if (a.ammo === undefined) return { c: out };
  if (!a.ammo || a.ammo.qty < 1) return { c: out, note: `You have no ammunition for ${a.name} in your inventory.` };
  const id = a.ammo.entry;
  out = { ...out, inventory: out.inventory.map((e) => (e.id === id ? { ...e, qty: e.qty - 1 } : e)) };
  return { c: out, ...(a.ammo.qty <= 5 ? { note: `${a.ammo.qty - 1} ${a.ammo.name.toLowerCase()} left.` } : {}) };
}

export const startTurns = (c: Character): Character =>
  play(c, { turn: { round: 1, action: false, bonus: false, reaction: false } }, 'Combat started.');
/** buffs: those the character has, to tell which end by themselves. */
export const nextTurn = (c: Character, buffs: Pick<Buff, 'id' | 'brief'>[] = []): Character =>
  c.play.turn
    ? play(
        c,
        {
          turn: { round: c.play.turn.round + 1, action: false, bonus: false, reaction: false },
          buffs: c.play.buffs.filter((b) => b !== 'shield' && !buffs.some((x) => x.id === b && x.brief)),
        },
        `Round ${c.play.turn.round + 1}.`,
      )
    : c;
export const endTurns = (c: Character): Character => play(c, { turn: null }, 'Combat ended.');

// ---------------------------------------------------------------- dice

export interface Roll {
  label: string;
  total: number;
  detail: string;
  crit?: boolean;
  fumble?: boolean;
}
const d = (n: number) => {
  const a = new Uint32Array(1);
  const max = Math.floor(2 ** 32 / n) * n;
  do crypto.getRandomValues(a);
  while (a[0] >= max);
  return (a[0] % n) + 1;
};

/** Rolls "2d6 + 3 + 1d4 fire". doubled: a critical hit rolls every die twice. */
export function rollDice(expr: string, label: string, doubled = false): Roll {
  let total = 0;
  const detail: string[] = [];
  for (const m of expr.replace(/−/g, '-').matchAll(/([+-]?)\s*(?:(\d+)d(\d+)|(\d+))/g)) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[2]) {
      const rolls = Array.from({ length: Number(m[2]) * (doubled ? 2 : 1) }, () => d(Number(m[3])));
      total += sign * rolls.reduce((a, b) => a + b, 0);
      detail.push(`${sign < 0 ? '−' : detail.length ? '+' : ''} ${rolls.length}d${m[3]} [${rolls.join(', ')}]`);
    } else {
      total += sign * Number(m[4]);
      detail.push(`${sign < 0 ? '−' : '+'} ${m[4]}`);
    }
  }
  return { label, total: Math.max(0, total), detail: detail.join(' ').trim() };
}
export function rollD20(
  bonus: number,
  label: string,
  mode: 'normal' | 'adv' | 'dis' = 'normal',
  dice: string[] = [],
  critOn = 20,
): Roll {
  const rolls = mode === 'normal' ? [d(20)] : [d(20), d(20)];
  const kept = mode === 'dis' ? Math.min(...rolls) : Math.max(...rolls);
  const extra = dice.map((x) => {
    const r = rollDice(x.replace(/^-/, ''), '');
    return { n: x.startsWith('-') ? -r.total : r.total, x };
  });
  const total = kept + bonus + extra.reduce((a, b) => a + b.n, 0);
  return {
    label,
    total,
    detail: `d20 [${rolls.join(', ')}]${mode === 'adv' ? ' advantage' : mode === 'dis' ? ' disadvantage' : ''} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}${extra.map((e) => ` ${e.n < 0 ? '−' : '+'} ${Math.abs(e.n)} (${e.x.replace('-', '')})`).join('')}`,
    crit: kept >= critOn,
    fumble: kept === 1,
  };
}
export { d as die, evalNumber };
