/**
 * Reminders: when something a character has would help right now, say so once. Compares how things were with how they
 * are, so a note appears because something happened, not because it could be true all the time.
 */
import { stateOf } from '../conditions.ts';
import { BREAKS, currentHp } from '../combat.ts';
import { CONDITION } from '../terms.ts';
import type { Character, Content, Sheet } from '../types.ts';
import { type Around, type Can, everything, quick, reachesOthers, reachOf, riders } from './quick.ts';

export interface Tip {
  /** the same for every time this comes up, to never show it again */ kind: string;
  /** this one occasion */ key: string;
  title: string;
  text: string;
  can?: Can;
  /** resting is what helps */ rest?: true;
  /** important enough to show even though another one was just put away */ now?: true;
}
/** What is worth comparing with later. */
export interface Was {
  hp: number;
  conditions: string[];
  fight: boolean;
  /** the lowest hit points since the fight began, compared with the most */ hurt: boolean;
}
export const wasOf = (c: Character, sheet: Sheet, a?: Around, before?: Was): Was => {
  const hp = currentHp(c, sheet);
  const fight = !!a?.fight || !!c.play.turn;
  return {
    hp,
    conditions: [...c.play.conditions],
    fight,
    hurt: hp < sheet.hp.value || (!!before?.fight && !!before.hurt),
  };
};

/** Reactions that answer being hit. */
const WHEN_HIT =
  /^(?:uncanny dodge|shield|hellish rebuke|deflect missiles|deflect attacks|absorb elements|parry|retaliation)$/i;

export function remind(
  c: Character,
  sheet: Sheet,
  content: Content,
  a: Around | undefined,
  was: Was | undefined,
): Tip[] {
  if (!sheet.level) return [];
  const all = everything(c, sheet, content, a);
  const q = quick(c, sheet, content, a, all);
  const t = c.play.turn;
  const fight = !!a?.fight || !!t;
  const turn = a?.fight ? a.turn : !!t;
  const round = a?.round ?? t?.round ?? 0;
  const out: Tip[] = [];

  if (q.state === 'down') {
    if (turn && c.play.death.success < 3 && c.play.death.fail < 3)
      out.push({
        kind: 'down',
        key: `down ${round}`,
        title: 'Roll a death save',
        text: 'You’re at 0 HP. Roll a d20 on each of your turns: 10 or more is a success. Three successes and you’re stable.',
        now: true,
      });
    return out;
  }

  // a condition that just arrived, or one that is still there when the turn comes
  for (const x of q.conditions) {
    if (stateOf(x.name)?.group === 'good') continue;
    const fresh = was && !was.conditions.includes(x.name);
    const way = x.ways.find((w) => w.can);
    if (!fresh && !(turn && way)) continue;
    const other = x.ways.find((w) => !w.can);
    if (!way && !other && !CONDITION[x.name]) continue;
    out.push({
      kind: `condition ${x.name}`,
      key: `condition ${x.name}`,
      title: `You’re ${x.name.toLowerCase()}`,
      text: [way ? `${way.can!.name} can end this.` : (other?.text ?? ''), CONDITION[x.name]].filter(Boolean).join(' '),
      can: way?.can,
      now: true,
    });
  }
  if (q.state === 'stuck') return out;

  const spent = (x: Can) =>
    !!t &&
    ((x.time === 'action' && t.action) || (x.time === 'bonus' && t.bonus) || (x.time === 'reaction' && t.reaction));
  const go = a?.left ?? (a?.map ? 0 : 30);
  if (turn) {
    // someone is down
    const down = a?.friends.find((x) => x.health === 'down');
    const aid =
      down &&
      q.heal.find((x) => reachesOthers(x) && !spent(x) && (down.feet === undefined || down.feet - reachOf(x) <= go));
    if (down && aid)
      out.push({
        kind: 'friend down',
        key: `friend down ${down.id}`,
        title: `${down.name} is down`,
        text: `${aid.name} can get them back up.${down.feet === undefined ? '' : reachOf(aid) >= down.feet ? ' They’re in range.' : ` Move ${down.feet - reachOf(aid)} ft first.`}`,
        can: aid,
        now: true,
      });
    // hurt
    const heal = q.heal.find((x) => !spent(x));
    if (q.low && heal)
      out.push({
        kind: 'hurt',
        key: 'hurt',
        title: `You’re at ${q.hp} of ${q.max} HP`,
        text: `${heal.name}: ${heal.why}${heal.time === 'bonus' ? '. It’s a bonus action, so you can still attack' : ''}`.replace(
          /\.?$/,
          '.',
        ),
        can: heal,
        now: true,
      });
    // what is best started early
    const start = [...q.bonus, ...q.action].find(
      (x) =>
        !spent(x) &&
        ((x.act?.buff && x.act.uses) ||
          (/^(?:hex|hunters-mark)$/.test(x.spell?.spell.id ?? '') && !c.play.concentration)) &&
        !q.on.length,
    );
    if (start && round <= 3)
      out.push({
        kind: `start ${start.name}`,
        key: `start ${start.name}`,
        title: `Time for ${start.name}?`,
        text: start.why,
        can: start,
      });
    // half a turn left
    const more = q.bonus.find((x) => !spent(x));
    if (t?.action && !t.bonus && more && more !== start)
      out.push({
        kind: 'bonus',
        key: `bonus ${more.name}`,
        title: 'You still have a bonus action',
        text: `${more.name}: ${more.why}`,
        can: more,
      });
    if (c.play.inspiration && round >= 2)
      out.push({
        kind: 'inspiration',
        key: 'inspiration',
        title: 'You have Inspiration',
        text:
          c.edition === '2024'
            ? 'Spend it to roll a d20 again, right after you see the result.'
            : 'Spend it for advantage on one attack, check or save.',
      });
    const r = riders(sheet)[0];
    if (r && round >= 2)
      out.push({ kind: `rider ${r.name}`, key: `rider ${r.name}`, title: `Don’t forget ${r.name}`, text: r.text });
  } else if (fight && was && q.hp < was.hp) {
    const x = [...all.acts, ...all.spells].find(
      (y) => y.time === 'reaction' && WHEN_HIT.test(y.name.replace(/[’']/g, '')) && !spent(y),
    );
    if (x)
      out.push({
        kind: `hit ${x.name}`,
        key: `hit ${x.name}`,
        title: 'You were hit',
        text: `You have a reaction for that. ${x.name}: ${x.why.replace(/\.?$/, '.')} Tell the DM when you use it.`,
        can: x,
      });
  }
  if (!fight && was?.fight) {
    const dice =
      sheet.classes.reduce((n, k) => n + k.level, 0) - Object.values(c.play.hitDiceUsed).reduce((n, x) => n + x, 0);
    if (q.hp < q.max && dice > 0)
      out.push({
        kind: 'rest',
        key: 'rest',
        title: 'The fight is over',
        text: `You’re at ${q.hp} of ${q.max} HP. In a short rest you can spend Hit Dice to heal. You have ${dice} left.`,
        rest: true,
      });
  }
  return out;
}

/** What has been said already. Kept while the page is open. */
export interface Said {
  keys: string[];
  /** the turn on which the last one was put away */ quiet?: string;
}
/** The one to show now, if any: nothing twice, nothing unwanted, and one a turn unless it matters. */
export function choose(tips: Tip[], said: Said, never: string[], turn: string): Tip | undefined {
  return tips.find((x) => !said.keys.includes(x.key) && !never.includes(x.kind) && (x.now || said.quiet !== turn));
}
/** Forgets what is over, so that the same thing can be said the next time it happens. */
export function settle(said: Said, c: Character, sheet: Sheet, fight: boolean): Said {
  const low = currentHp(c, sheet) <= sheet.hp.value / 2;
  const keys = said.keys.filter((k) => {
    if (k.startsWith('condition ')) return c.play.conditions.includes(k.slice(10));
    if (k === 'hurt') return low;
    if (k === 'rest') return !fight;
    if (k.startsWith('down ')) return currentHp(c, sheet) <= 0;
    return fight;
  });
  return keys.length === said.keys.length ? said : { ...said, keys };
}
/** What matters most, first: the lower, the more it may push another note aside. */
export const rank = (x: Tip): number =>
  x.kind === 'down' ? 0 : x.key.startsWith('condition ') ? 1 : x.kind === 'friend down' ? 2 : x.now ? 3 : 4;
/** Whether a note on screen still makes sense. */
export function still(x: Tip, c: Character, sheet: Sheet, a?: Around): boolean {
  const t = c.play.turn;
  const fight = !!a?.fight || !!t;
  const turn = a?.fight ? a.turn : !!t;
  const hp = currentHp(c, sheet);
  if (x.key.startsWith('condition ')) return hp > 0 && c.play.conditions.includes(x.key.slice(10));
  if (x.kind === 'rest') return !fight && hp < sheet.hp.value;
  if (x.kind === 'down') return turn && hp <= 0;
  if (hp <= 0 || c.play.conditions.some((k) => BREAKS.includes(k))) return false;
  if (x.kind.startsWith('hit ')) return fight && !turn && !t?.reaction;
  if (!turn) return false;
  if (x.kind === 'hurt') return hp <= sheet.hp.value / 2;
  if (x.kind === 'friend down') return !!a?.friends.some((f) => f.health === 'down' && x.key.endsWith(` ${f.id}`));
  if (x.kind === 'inspiration') return c.play.inspiration;
  if (x.can?.act?.buff) return !c.play.buffs.includes(x.can.act.buff) && !(x.can.time === 'bonus' && t?.bonus);
  if (x.can?.time === 'bonus') return !t?.bonus;
  return true;
}
