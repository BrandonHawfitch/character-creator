/** Two people changed the same character at once: combine their changes when they don't contradict each other. */
import type { Character } from './types.ts';

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
class Clash extends Error {}

/** What mine changed since base, applied on top of theirs. Throws Clash when both changed the same thing differently. */
function three(base: unknown, mine: unknown, theirs: unknown, path: string): unknown {
  if (same(mine, theirs) || same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  if (path === 'play.log') {
    const old = new Set((base as { at: string; text: string }[]).map((l) => l.at + l.text));
    return [
      ...(mine as { at: string; text: string }[]).filter((l) => !old.has(l.at + l.text)),
      ...(theirs as { at: string; text: string }[]),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 100);
  }
  // their own order: the last one to arrange it is right
  if (path === 'quick') return mine;
  // lists of names: both people's additions and removals count
  if (path === 'play.conditions' || path === 'play.buffs') {
    const b = base as string[];
    const m = mine as string[];
    return [
      ...(theirs as string[]).filter((x) => m.includes(x) || !b.includes(x)),
      ...m.filter((x) => !b.includes(x) && !(theirs as string[]).includes(x)),
    ];
  }
  // things carried: what one person got or changed doesn't get in the way of the other's
  if (path === 'inventory' || path === 'made' || path === 'play.summons') {
    type Has = { id: string }[];
    const [b, m, t] = [base, mine, theirs].map((l) => (l ?? []) as Has).map((l) => new Map(l.map((e) => [e.id, e])));
    return [...new Set([...t.keys(), ...m.keys()])].flatMap(
      (id) => three(b.get(id), m.get(id), t.get(id), `${path}.${id}`) ?? [],
    );
  }
  // counters: both changes happened, so both are applied
  if (/^play\.(temp|exhaustion|slotsUsed\.\w+|pactUsed|resourcesUsed\..+|hitDiceUsed\.\w+)$/.test(path))
    return Math.max(0, Number(theirs ?? 0) + Number(mine ?? 0) - Number(base ?? 0));
  if (path === 'play.turn') return mine === null || theirs === null ? null : three(base ?? {}, mine, theirs, 'turn');
  if (path.startsWith('turn.'))
    return typeof mine === 'boolean' ? mine || theirs : Math.max(Number(mine), Number(theirs));
  if (isObj(base) && isObj(mine) && isObj(theirs))
    return Object.fromEntries(
      [...new Set([...Object.keys(theirs), ...Object.keys(mine)])]
        .map((k) => [k, three(base[k], mine[k], theirs[k], path ? `${path}.${k}` : k)])
        .filter(([, v]) => v !== undefined),
    );
  throw new Clash(path);
}

/** max: full hit points, because a character at full is stored as null. */
export function mergeCharacters(base: Character, mine: Character, theirs: Character, max: number): Character | null {
  try {
    const strip = (c: Character) => ({ ...c, rev: 0, updated: '', play: { ...c.play, hp: null, death: null } });
    const out = three(strip(base), strip(mine), strip(theirs), '') as Character;
    const hp = (c: Character) => c.play.hp ?? max;
    const now = Math.max(0, Math.min(max, hp(theirs) + hp(mine) - hp(base)));
    const death = same(base.play.death, mine.play.death) ? theirs.play.death : mine.play.death;
    return {
      ...out,
      rev: theirs.rev,
      updated: theirs.updated,
      play: { ...out.play, hp: now >= max ? null : now, death: now > 0 ? { success: 0, fail: 0 } : death },
    };
  } catch (e) {
    if (e instanceof Clash) return null;
    throw e;
  }
}
