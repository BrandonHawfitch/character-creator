/** The spells a character can cast now: known or prepared, given by features, and rituals from a spellbook. */
import { type PlayAction, playActions } from './actions.ts';
import type { Ability, ActionTime, Character, Content, Sheet, Spell } from './types.ts';

export interface Castable {
  spell: Spell;
  ability: Ability;
  classId?: string;
  ritualOnly?: boolean;
  granted?: boolean;
  note?: string;
  /** cast from an item or feature: its uses, not a slot */ from?: PlayAction;
}

export function readySpells(c: Character, sheet: Sheet, content: Content): Castable[] {
  const rows = new Map<string, Castable>();
  for (const k of sheet.casters) {
    const s = c.spells[k.id] ?? { known: [], prepared: [] };
    for (const id of [...s.known, ...s.prepared]) {
      const sp = content.spells[id];
      if (!sp || (rows.get(id)?.ritualOnly === undefined && rows.has(id))) continue;
      const ready = sp.level === 0 || k.mode === 'known' || s.prepared.includes(id);
      if (ready) rows.set(id, { spell: sp, ability: k.ability, classId: k.id });
      else if (sp.ritual && k.mode === 'spellbook')
        rows.set(id, { spell: sp, ability: k.ability, classId: k.id, ritualOnly: true });
    }
  }
  // a warlock's highest spells have a use of their own instead of a slot
  const own = sheet.granted.length ? playActions(c, sheet).filter((a) => /^mystic arcanum \(/i.test(a.name)) : [];
  for (const g of sheet.granted) {
    const sp = content.spells[g.spell];
    if (sp && (!rows.has(g.spell) || rows.get(g.spell)!.ritualOnly))
      rows.set(g.spell, {
        spell: sp,
        ability: g.ability,
        granted: true,
        note: g.note ?? g.source,
        from: own.find((a) => sp.level > (sheet.pact?.level ?? 0) && a.name.includes(`(${sp.level}th`)),
      });
  }
  return [...rows.values()].sort((a, b) => a.spell.level - b.spell.level || a.spell.name.localeCompare(b.spell.name));
}

export const spellTime = (s: Spell): ActionTime =>
  /bonus/i.test(s.time)
    ? 'bonus'
    : /reaction/i.test(s.time)
      ? 'reaction'
      : /^(?:1 )?(?:action|magic action)/i.test(s.time)
        ? 'action'
        : 'special';
