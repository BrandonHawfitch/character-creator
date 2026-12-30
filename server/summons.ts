/** Creatures called by characters' spells: what may be called, their stat blocks, and what is still to be put in a fight. */
import type { Combatant, Encounter, Op } from '../shared/fight/index.ts';
import { bodyOf, eligible, picksAt, reach, spiritOf, summonsOf } from '../shared/summon.ts';
import type { Character, Content, Monster, Pack, Summoned } from '../shared/types.ts';
import { HttpError } from './http.ts';

/** Something called that isn't in this encounter yet. */
export interface Waiting {
  character: string;
  caster: string;
  spell: string;
  x: Summoned;
  /** which creature it is has yet to be chosen */
  open?: boolean;
  /** the DM left it out */
  passed?: boolean;
}

/** What a player may choose from: only what everybody can look up. A creature the DM wrote stays a secret. */
const known = (packs: Pack[]) => new Set(packs.flatMap((p) => (p.monsters ?? []).map((m) => m.id)));

export function choices(content: Content, builtin: Pack[], spell: string, slot: number, mod: number, dm: boolean) {
  const sp = content.spells[spell];
  const s = summonsOf(sp);
  if (!sp || !s) throw new HttpError(404, 'That spell brings no creature.');
  const all = Object.values(content.monsters);
  const free = dm ? undefined : known(builtin.filter((p) => p.edition === content.edition));
  return {
    kinds: s.from ? [] : (spiritOf(sp)?.kinds ?? []),
    picks: picksAt(s, slot).map(({ p, i }) => ({
      i,
      ...(p.label ? { label: p.label } : {}),
      ...reach(p, sp, slot, mod),
      ...(p.types ? { types: p.types } : {}),
      list: eligible(p, sp, slot, all)
        .filter((m) => !free || !!p.block || free.has(m.id))
        .map((m) => ({ id: m.id, name: m.name, cr: m.cr, type: m.type, size: m.size })),
    })),
  };
}

export const bodyFor = (x: Summoned, content: Content): Monster | undefined => {
  const sp = content.spells[x.spell];
  return sp && bodyOf(sp, x, content);
};
/** What its player may read of it before the DM has put it in a fight. */
export const readable = (x: Summoned, content: Content, builtin: Pack[]) =>
  x.monster && !known(builtin.filter((p) => p.edition === content.edition)).has(x.monster)
    ? undefined
    : bodyFor(x, content);

export const callsOf = (c: Character | undefined) => c?.play.summons ?? [];

export function waiting(e: Encounter, who: (id: string) => Character | undefined, content: Content): Waiting[] {
  const here = new Set(e.combatants.flatMap((c) => c.summon?.id ?? []));
  return e.combatants.flatMap((c) => {
    const ch = c.character ? who(c.character) : undefined;
    return callsOf(ch)
      .filter((x) => !x.loose && !here.has(x.id))
      .map((x) => ({
        character: ch!.id,
        caster: ch!.name || 'Unnamed',
        spell: content.spells[x.spell]?.name ?? 'a spell',
        x,
        ...(bodyFor(x, content) ? {} : { open: true }),
        ...(e.passed?.includes(x.id) ? { passed: true } : {}),
      }));
  });
}

/** What no longer fits the sheets: gone with its spell, or turned on its caster. */
export function strays(e: Encounter, who: (id: string) => Character | undefined) {
  const gone: string[] = [];
  const loose: string[] = [];
  for (const c of e.combatants) {
    if (!c.summon || c.summon.loose) continue;
    const x = callsOf(who(c.summon.by)).find((y) => y.id === c.summon!.id);
    if (!x) gone.push(c.id);
    else if (x.loose) loose.push(c.id);
  }
  return gone.length || loose.length ? ({ do: 'unsummon', gone, loose } as const satisfies Op) : undefined;
}

/** Areas on the map whose caster no longer concentrates on them, or has left. */
export function lapsed(e: Encounter, who: (id: string) => Character | undefined): Op[] {
  return (e.map?.areas ?? []).flatMap((a): Op[] => {
    if (!a.held) return [];
    const c = e.combatants.find((x) => x.id === a.by);
    const on = c?.character ? who(c.character)?.play.concentration?.name : c?.concentration;
    return on === a.name ? [] : [{ do: 'map', map: { m: 'area-off', id: a.id } }];
  });
}

/** How to put them in: beside whoever called them, on the same side and played by the same person. */
export function entering(
  e: Encounter,
  others: Iterable<Encounter>,
  ch: Character,
  x: Summoned,
  body: Monster,
  player: string | undefined,
): Op {
  const caller = e.combatants.find((c) => c.character === ch.id);
  if (!caller) throw new HttpError(409, `${ch.name || 'Whoever called it'} isn’t in this encounter.`);
  if (e.combatants.some((c) => c.summon?.id === x.id)) throw new HttpError(409, 'It is already here.');
  // hurt somewhere else, it is still hurt here
  const last = [...others]
    .map((o) => ({ at: o.updated, l: o.combatants.filter((c: Combatant) => c.summon?.id === x.id && c.hp > 0) }))
    .filter((o) => o.l.length)
    .sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  return {
    do: 'add-monsters',
    block: body,
    qty: Math.max(1, x.n - (x.lost ?? 0)),
    hp: 'average',
    side: caller.side,
    ...(player && !x.dm ? { players: [player] } : {}),
    summon: { by: ch.id, id: x.id, ...(x.own ? {} : { follows: true as const }) },
    ...(last ? { left: last.l.map((c) => c.hp) } : {}),
  };
}
