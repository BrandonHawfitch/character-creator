/**
 * What hangs on the library, and how it follows when the library changes: characters, creatures in prepared fights and
 * entries of other packs refer to entries by id, so a newer version of a pack reaches them by itself. This is about
 * the rest: entries and choices that got another id, entries that are gone, and telling the DM what it comes to.
 */
import { compute } from './engine.ts';
import type { Combatant } from './fight/index.ts';
import { misfits } from './picked.ts';
import { spellFinder, spellTitle } from './spells.ts';
import {
  type Character,
  type Choice,
  type Content,
  type Feature,
  type Option,
  type OptionSet,
  type Pack,
  PACK_LISTS,
  type PackList,
  type Sheet,
} from './types.ts';
import { slug } from './util.ts';

type Named = { id: string; name: string };
const entries = (p: Pack | undefined, l: PackList) => (p?.[l] ?? []) as Named[];
const all = (c: Content, l: PackList) => c[l] as Record<string, Named>;

/** Whether two things say the same, whatever order they were written in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => same(x, (b as unknown[])[i]));
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

// ---------------------------------------------------------------- one pack, two versions

export interface PackDiff {
  fresh: string[];
  changed: string[];
  gone: string[];
}
/** What a newer version of a pack brings, by name. */
export function diffPack(old: Pack | undefined, next: Pack | undefined): PackDiff {
  const out: PackDiff = { fresh: [], changed: [], gone: [] };
  for (const l of PACK_LISTS) {
    const was = new Map(entries(old, l).map((e) => [e.id, e]));
    const now = new Set(entries(next, l).map((e) => e.id));
    const gone = [...was.values()].filter((e) => !now.has(e.id));
    for (const e of entries(next, l)) {
      const o = was.get(e.id);
      if (o) {
        if (!same(o, e)) out.changed.push(e.name);
        continue;
      }
      // the same thing under another id
      const i = gone.findIndex((x) => nameKey(x.name) === nameKey(e.name));
      if (i < 0) out.fresh.push(e.name);
      else {
        gone.splice(i, 1);
        out.changed.push(e.name);
      }
    }
    out.gone.push(...gone.map((e) => e.name));
  }
  return out;
}

// ---------------------------------------------------------------- entries that go by another id now

/** From the old id to the new one, by list. */
export type Moves = Partial<Record<PackList, Map<string, string>>>;
const nameKey = (s: string) => slug(s).replace(/^the-/, '');
/**
 * What a pack no longer has, where its version was the one in use: "list/id", or "optionSets/set#option". Another pack
 * may still have it, in a version of its own. Both lists in the order in which packs count.
 */
export function leftOut(before: Pack[], after: Pack[]): Set<string> {
  const keys = (p: Pack | undefined) =>
    PACK_LISTS.flatMap((l) =>
      entries(p, l).flatMap((e) =>
        l === 'optionSets' ? (e as OptionSet).options.map((o) => `${l}/${e.id}#${o.id}`) : [`${l}/${e.id}`],
      ),
    );
  const from = new Map(before.flatMap((p) => keys(p).map((k) => [k, p.id] as const)));
  const now = new Map(after.map((p) => [p.id, new Set(keys(p))]));
  return new Set([...from].flatMap(([k, id]) => (now.get(id)?.has(k) ? [] : [k])));
}
/** An entry that is gone, while one of the same name (and of the same class or species) is there: the same thing under another id. */
export function movesOf(before: Content, after: Content, left: ReadonlySet<string> = new Set()): Moves {
  const out: Moves = {};
  for (const l of PACK_LISTS) {
    const [was, now] = [all(before, l), all(after, l)];
    const lost = Object.values(was).filter((e) => !Object.hasOwn(now, e.id) || left.has(`${l}/${e.id}`));
    if (!lost.length) continue;
    const parent = (e: Named) => {
      const x = e as Named & { classId?: string; speciesId?: string };
      return x.classId ?? x.speciesId ?? '';
    };
    const up = l === 'subclasses' ? out.classes : l === 'subspecies' ? out.species : undefined;
    const by = new Map<string, Named[]>();
    for (const e of Object.values(now)) {
      const k = `${nameKey(e.name)}|${parent(e)}`;
      by.set(k, [...(by.get(k) ?? []), e]);
    }
    const spell = l === 'spells' ? spellFinder(after.spells) : undefined;
    for (const e of lost) {
      const fits = by.get(`${nameKey(e.name)}|${up?.get(parent(e)) ?? parent(e)}`) ?? [];
      // rather one that has just come than one that was here all along
      const fresh = fits.filter((x) => !Object.hasOwn(was, x.id));
      // an older pack still has it: only something new is a reason to leave that
      const other = Object.hasOwn(now, e.id) ? undefined : fits.length === 1 ? fits[0].id : spell?.(e.name);
      const to = fresh.length === 1 ? fresh[0].id : other;
      if (to && to !== e.id) (out[l] ??= new Map()).set(e.id, to);
    }
  }
  return out;
}
const goes = (mv: Moves, l: PackList, id: string) => mv[l]?.get(id) ?? id;

// ---------------------------------------------------------------- what an entry refers to

const ONE: Record<string, PackList> = {
  classId: 'classes',
  speciesId: 'species',
  feat: 'feats',
  item: 'items',
  spell: 'spells',
  from: 'optionSets',
  list: 'classes',
};
const MANY: Record<string, PackList> = {
  base: 'items',
  spells: 'spells',
  lists: 'classes',
  classes: 'classes',
};
/** The same entry with every reference to another one passed through `f`. */
function refs<T>(x: T, f: (l: PackList, id: string) => string): T {
  if (Array.isArray(x)) return x.map((y) => refs(y, f)) as T;
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(
    Object.entries(x).map(([k, v]) => {
      if (typeof v === 'string' && ONE[k]) return [k, f(ONE[k], v)];
      // starting equipment to choose from names items; a choice names skills, spell lists and so on
      const l = k === 'from' && !('kind' in x) && 'count' in x && 'label' in x ? 'items' : MANY[k];
      if (l && Array.isArray(v) && v.every((y) => typeof y === 'string')) return [k, v.map((y) => f(l, y))];
      return [k, refs(v, f)];
    }),
  ) as T;
}
/** Another pack that refers to entries that moved, brought up to date. The same object when there is nothing to do. */
export function relinkPack(p: Pack, mv: Moves): Pack {
  if (!Object.keys(mv).length) return p;
  let hit = false;
  const next = { ...p } as Record<string, unknown>;
  for (const l of PACK_LISTS)
    if (p[l])
      next[l] = refs(p[l], (to, id) => {
        const at = goes(mv, to, id);
        if (at !== id) hit = true;
        return at;
      });
  return hit ? (next as unknown as Pack) : p;
}

// ---------------------------------------------------------------- a character

const optionsOf = (x: Choice, k: Content): Option[] => x.options ?? k.optionSets[String(x.from)]?.options ?? [];
type Asked = { choice: Choice; of: string };
const asked = (l: Feature[] | undefined): Asked[] =>
  (l ?? []).flatMap((f) => (f.choices ?? []).map((choice) => ({ choice, of: nameKey(f.name) })));
const fixed = (id: string, kind: Choice['kind']): Asked => ({ choice: { id, label: id, kind, count: '1' }, of: '' });

/** A character that refers to entries and choices by their old ids, brought up to date. The same object when nothing moved. */
export function relink(c: Character, before: Content, after: Content, mv = movesOf(before, after)): Character {
  const was = c.build.choices;
  const out: Record<string, string[]> = {};
  const done = new Set<string>();

  const walk = (old: Asked[], now: Asked[], from: string, to: string) => {
    const known = new Set(old.map((x) => x.choice.id));
    const taken = new Set<string>();
    for (const o of old) {
      const key = `${from}/${o.choice.id}`;
      const picks = was[key];
      if (!picks || done.has(key)) continue;
      const kin = now.filter(
        (n) => n.choice.kind === o.choice.kind && !known.has(n.choice.id) && !taken.has(n.choice.id),
      );
      const label = nameKey(o.choice.label);
      const n =
        now.find((x) => x.choice.id === o.choice.id) ??
        kin.find((x) => x.of === o.of && nameKey(x.choice.label) === label) ??
        [kin.filter((x) => x.of === o.of), kin.filter((x) => nameKey(x.choice.label) === label)].find(
          (l) => l.length === 1,
        )?.[0];
      // asked no more: it stays as it is, in case the choice comes back
      if (!n) continue;
      taken.add(n.choice.id);
      done.add(key);
      const at = `${to}/${n.choice.id}`;
      const [a, b] = [optionsOf(o.choice, before), optionsOf(n.choice, after)];
      const next = picks.map((id) => {
        switch (o.choice.kind) {
          case 'subclass':
            return goes(mv, 'subclasses', id);
          case 'spell':
            return goes(mv, 'spells', id);
          case 'mastery':
            return goes(mv, 'items', id);
          case 'feat':
            return goes(mv, 'feats', id);
          case 'asi':
            return id.startsWith('feat:') ? `feat:${goes(mv, 'feats', id.slice(5))}` : id;
          case 'option': {
            if (b.some((x) => x.id === id)) return id;
            const mine = a.find((x) => x.id === id);
            const fits = mine ? b.filter((x) => nameKey(x.name) === nameKey(mine.name)) : [];
            return fits.length === 1 ? fits[0].id : id;
          }
          default:
            return id;
        }
      });
      out[at] = [...next];
      picks.forEach((id, i) => {
        const feat = o.choice.kind === 'feat' || id.startsWith('feat:');
        const [x, y] = [id, next[i]].map((z) => z.replace(/^feat:/, ''));
        const [p, q] = feat
          ? [before.feats[x], after.feats[y]]
          : [a.find((z) => z.id === x), b.find((z) => z.id === y)];
        if (p?.choices?.length)
          walk(
            p.choices.map((choice) => ({ choice, of: '' })),
            (q?.choices ?? []).map((choice) => ({ choice, of: '' })),
            `${key}/${x}`,
            `${at}/${y}`,
          );
      });
    }
  };
  const root = (l: PackList, id: string | undefined, more: Asked[] = []) => {
    if (!id) return;
    const to = goes(mv, l, id);
    const [a, b] = [all(before, l)[id], all(after, l)[to]] as unknown as ({ features?: Feature[] } | undefined)[];
    if (a && b) walk([...more, ...asked(a.features)], [...more, ...asked(b.features)], id, to);
  };
  root('species', c.build.species);
  root('subspecies', c.build.subspecies);
  root('backgrounds', c.build.background);
  const bg = [before.backgrounds[c.build.background ?? ''], undefined];
  if (bg[0]?.feat) {
    const to = goes(mv, 'backgrounds', bg[0].id);
    bg[1] = after.backgrounds[to];
    const [a, b] = [before.feats[bg[0].feat], after.feats[bg[1]?.feat ?? '']];
    if (a?.choices && b?.choices)
      walk(
        a.choices.map((choice) => ({ choice, of: '' })),
        b.choices.map((choice) => ({ choice, of: '' })),
        `${bg[0].id}/${a.id}`,
        `${to}/${b.id}`,
      );
  }
  for (const id of new Set(c.build.levels.map((l) => l.class))) {
    root('classes', id, [fixed('skills', 'skill'), fixed('subclass', 'subclass')]);
    root('subclasses', was[`${id}/subclass`]?.[0]);
  }
  for (const [k, v] of Object.entries(was)) if (!done.has(k) && !Object.hasOwn(out, k)) out[k] = v;

  const maybe = (l: PackList, id: string | undefined) => (id === undefined ? undefined : goes(mv, l, id));
  const byClass = <T>(x: Record<string, T>) =>
    Object.fromEntries(Object.entries(x).map(([k, v]) => [goes(mv, 'subclasses', goes(mv, 'classes', k)), v]));
  const spells = (l: string[]) => [...new Set(l.map((x) => goes(mv, 'spells', x)))];
  const { gear } = c.build;
  const held = c.play.concentration;
  const next: Character = {
    ...c,
    build: {
      ...c.build,
      species: maybe('species', c.build.species),
      subspecies: maybe('subspecies', c.build.subspecies),
      background: maybe('backgrounds', c.build.background),
      levels: c.build.levels.map((l) => ({ ...l, class: goes(mv, 'classes', l.class) })),
      choices: out,
      ...(gear
        ? {
            gear: {
              ...gear,
              class: maybe('classes', gear.class),
              background: maybe('backgrounds', gear.background),
            },
          }
        : {}),
    },
    inventory: c.inventory.map((x) => ({ ...x, item: maybe('items', x.item), base: maybe('items', x.base) })),
    ...(c.allowed
      ? {
          allowed: c.allowed.map((x) => {
            const at = x.lastIndexOf('/');
            return `${x.slice(0, at)}/${goes(mv, 'spells', x.slice(at + 1))}`;
          }),
        }
      : {}),
    ...(c.quick
      ? {
          quick: {
            ...c.quick,
            pins: c.quick.pins.map((x) => (x.startsWith('spell:') ? `spell:${goes(mv, 'spells', x.slice(6))}` : x)),
          },
        }
      : {}),
    spells: byClass(
      Object.fromEntries(
        Object.entries(c.spells).map(([k, v]) => [k, { known: spells(v.known), prepared: spells(v.prepared) }]),
      ),
    ),
    play: {
      ...c.play,
      hitDiceUsed: byClass(c.play.hitDiceUsed),
      concentration: held && { ...held, spell: goes(mv, 'spells', held.spell) },
      ...(c.play.summons
        ? {
            summons: c.play.summons.map((x) => ({
              ...x,
              spell: goes(mv, 'spells', x.spell),
              ...(x.monster ? { monster: goes(mv, 'monsters', x.monster) } : {}),
            })),
          }
        : {}),
    },
  };
  return same(next, c) ? c : (JSON.parse(JSON.stringify(next)) as Character);
}

/** Everything in the library that a character has, as "list/id"; an option of a list as "optionSets/list#option". */
export function usesOf(c: Character, content: Content, sheet: Sheet = compute(c, content)): Set<string> {
  const out = new Set<string>();
  const add = (l: PackList, id: string | undefined) => {
    if (id) out.add(`${l}/${id}`);
  };
  add('species', c.build.species);
  add('subspecies', c.build.subspecies);
  add('backgrounds', c.build.background);
  add('feats', content.backgrounds[c.build.background ?? '']?.feat);
  for (const l of c.build.levels) {
    add('classes', l.class);
    // also below the level at which it is asked, and when the class itself is gone
    add('subclasses', c.build.choices[`${l.class}/subclass`]?.[0]);
  }
  for (const s of sheet.allSlots)
    for (const id of s.chosen) {
      const k = s.choice.kind;
      if (k === 'feat' || id.startsWith('feat:')) add('feats', id.replace(/^feat:/, ''));
      else if (k === 'spell') add('spells', id);
      else if (k === 'option' && !s.choice.options) add('optionSets', `${s.choice.from}#${id}`);
    }
  for (const s of Object.values(c.spells)) for (const id of [...s.known, ...s.prepared]) add('spells', id);
  add('spells', c.play.concentration?.spell);
  for (const x of c.play.summons ?? []) add('spells', x.spell);
  for (const x of c.inventory) {
    add('items', x.item);
    add('items', x.base);
  }
  return out;
}

// ---------------------------------------------------------------- what a new version leaves out, but someone has

export type Users = { name: string; uses: Set<string> }[];
export interface Kept {
  name: string;
  who: string[];
}
/**
 * A newer version of a pack, with those entries of the old one that it lacks and a character still has. `after` is the
 * library as it would be without them, and `left` what no longer comes from this pack (see leftOut): someone who has the
 * newer version of that shouldn't fall back to what an older pack makes of it. Without a newer version: only what has
 * to stay, or undefined.
 */
export function keepUsed(
  old: Pack | undefined,
  next: Pack | undefined,
  after: Content,
  mv: Moves,
  users: Users,
  left: ReadonlySet<string> = new Set(),
): { pack: Pack | undefined; kept: Kept[] } {
  const kept: Kept[] = [];
  if (!old) return { pack: next, kept };
  const out = structuredClone(next ?? { ...old, ...Object.fromEntries(PACK_LISTS.map((l) => [l, undefined])) }) as Pack;
  const has = (l: PackList, id: string) =>
    (Object.hasOwn(after[l], id) && !left.has(`${l}/${id}`)) ||
    !!mv[l]?.has(id) ||
    entries(out, l).some((e) => e.id === id);
  const keep = (l: PackList, id: string) => {
    if (has(l, id)) return;
    const e = entries(old, l).find((x) => x.id === id);
    if (!e) return;
    (out as unknown as Record<string, unknown>)[l] = [...entries(out, l), structuredClone(e)];
    // and what it can't do without
    refs(e, (to, x) => {
      keep(to, x);
      return x;
    });
  };
  const who = (key: string) => users.filter((u) => u.uses.has(key)).map((u) => u.name);
  for (const l of PACK_LISTS)
    for (const e of entries(old, l)) {
      if (l === 'optionSets') {
        for (const o of (e as OptionSet).options) {
          const by = who(`optionSets/${e.id}#${o.id}`);
          const now = after.optionSets[e.id]?.options ?? [];
          // the same option under another id is found by its name (see relink)
          const old = left.has(`optionSets/${e.id}#${o.id}`);
          if (!by.length || now.some((x) => (x.id === o.id ? !old : nameKey(x.name) === nameKey(o.name)))) continue;
          const set = out.optionSets?.find((x) => x.id === e.id);
          if (set) set.options.push(structuredClone(o));
          else out.optionSets = [...(out.optionSets ?? []), { ...(e as OptionSet), options: [structuredClone(o)] }];
          kept.push({ name: o.name, who: by });
        }
        continue;
      }
      const by = who(`${l}/${e.id}`);
      if (!by.length || has(l, e.id)) continue;
      keep(l, e.id);
      kept.push({ name: e.name, who: by });
    }
  return { pack: PACK_LISTS.some((l) => out[l]?.length) ? out : undefined, kept };
}

// ---------------------------------------------------------------- what it comes to

/** What a change of the library does to one character. */
export interface Touch {
  id: string;
  name: string;
  /** things they have that changed */ changed: string[];
  /** picks that are gone */ lost: string[];
  /** choices they now have to make */ open: string[];
  /** "Maximum HP 38 → 40" */ numbers: string[];
}
export function touches(
  c: Character,
  before: Content,
  after: Content,
  mv: Moves,
  now = relink(c, before, after, mv),
): Touch | null {
  const [a, b] = [compute(c, before), compute(now, after)];
  const changed: string[] = [];
  const lost: string[] = [];
  for (const u of usesOf(c, before, a)) {
    const l = u.slice(0, u.indexOf('/')) as PackList;
    const [id, opt] = u.slice(l.length + 1).split('#');
    const at = (k: Content, i: string, o: string | undefined): Named | undefined =>
      o === undefined ? all(k, l)[i] : k.optionSets[i]?.options.find((x) => x.id === o);
    const was = at(before, id, opt);
    if (!was) continue;
    let is = at(after, goes(mv, l, id), opt);
    if (!is && opt !== undefined)
      is = after.optionSets[goes(mv, l, id)]?.options.find((x) => nameKey(x.name) === nameKey(was.name));
    if (!is) lost.push(was.name);
    else if (!same({ ...was, id: '' }, { ...is, id: '' })) changed.push(is.name);
  }
  // options that belong to one feature only
  const names = (s: Sheet) =>
    s.allSlots.flatMap((x) =>
      x.choice.kind === 'option' && x.choice.options
        ? x.chosen.flatMap((id) => x.choice.options!.find((o) => o.id === id)?.name ?? [])
        : [],
    );
  const still = new Set(names(b).map(nameKey));
  lost.push(...names(a).filter((n) => !still.has(nameKey(n))));
  const label = (s: Sheet['allSlots'][number]) => `${s.choice.label} (${s.source})`;
  const had = a.slotsToFill.map(label);
  const open = b.slotsToFill.map(label).filter((x) => {
    const i = had.indexOf(x);
    if (i >= 0) had.splice(i, 1);
    return i < 0;
  });
  // spells they picked that don't fit what the library says now
  const off = (x: Character, s: Sheet, k: Content) =>
    misfits(x, s, k).flatMap((m) => m.spells.map((id) => `${k.spells[id]?.name ?? spellTitle(id)} again (${m.name})`));
  const already = new Set(off(c, a, before).map(nameKey));
  open.push(...off(now, b, after).filter((x) => !already.has(nameKey(x))));
  const numbers = (
    [
      ['Maximum HP', a.hp.value, b.hp.value],
      ['AC', a.ac.value, b.ac.value],
    ] as const
  ).flatMap(([n, x, y]) => (x === y ? [] : [`${n} ${x} → ${y}`]));
  const uniq = (l: string[]) => [...new Set(l)];
  return changed.length || lost.length || open.length || numbers.length
    ? { id: c.id, name: c.name || 'Unnamed', changed: uniq(changed), lost: uniq(lost), open: uniq(open), numbers }
    : null;
}

/** A creature that is still just as the library had it, as the library has it now. The same object when there is nothing to do. */
export function freshen(c: Combatant, before: Content, after: Content, mv: Moves): Combatant {
  const old = c.block && before.monsters[c.block.id];
  const now = old && after.monsters[goes(mv, 'monsters', old.id)];
  if (!now || same(old, now) || !same(c.block, old)) return c;
  // rolled, or set by the DM: that number stays
  const max = c.max === old.hp ? now.hp : c.max;
  return {
    ...c,
    block: now,
    name: c.name === old.name ? now.name : c.name,
    image: c.image === old.image ? now.image : c.image,
    max,
    hp: c.hp === c.max ? max : Math.min(c.hp, max),
  };
}
