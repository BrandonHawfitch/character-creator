/** Holds an imported character against the numbers on its sheet. Worked out anew each time, so what is put right disappears. */
import { ABILITIES, ABILITY_NAMES, type Ability, type Character, type Sheet, SKILLS } from '../types.ts';
import { norm } from './names.ts';

export interface Difference {
  /** the name an override has; '' when this number can't be set by hand */ key: string;
  label: string;
  sheet: number;
  here: number;
  /** where to look, in a few words */ hint?: string;
  /** a bonus, shown with its sign */ signed?: boolean;
}

export function differences(c: Character, sheet: Sheet): Difference[] {
  const says = c.imported?.says;
  if (!says) return [];
  const out: Difference[] = [];
  const add = (key: string, label: string, here: number | undefined, more: Partial<Difference> = {}) => {
    const s = says[key];
    if (s === undefined || here === undefined || s === here) return;
    out.push({ key, label, sheet: s, here, ...more });
  };
  const mod = (n: number) => Math.floor((n - 10) / 2);
  /** how far off a modifier is because the score is */
  const off = (a: Ability) => (says[`score.${a}`] === undefined ? 0 : mod(says[`score.${a}`]) - sheet.mods[a]);
  const profOff = says.prof === undefined ? 0 : says.prof - sheet.prof;
  add('prof', 'Proficiency bonus', sheet.prof, { key: '', signed: true, hint: 'It comes from the level' });
  for (const a of ABILITIES)
    add(`score.${a}`, ABILITY_NAMES[a], sheet.scores[a].value, {
      hint: 'Starting scores, or increases from race, background or levels',
    });
  add('hp', 'Hit points', sheet.hp.value, { hint: 'Level, Constitution, or hit points rolled' });
  add('ac', 'Armor Class', sheet.ac.value, { hint: 'Armor, a shield or a magic item that isn’t in use here' });
  add('initiative', 'Initiative', sheet.initiative.value, { signed: true });
  add('speed', 'Speed', sheet.speed.value);
  /** what is wrong with the ability or the level is said once, not again for every number it is part of */
  const same = (here: { value: number; prof: number }, key: string, a: Ability) =>
    says[key] === undefined || says[key] - here.value === off(a) + profOff * here.prof;
  const marked = c.imported?.marks;
  const proficient = (key: string, prof: number) => {
    if (!marked) return undefined;
    const there = marked.includes(key);
    if (there === prof >= 1) return undefined;
    return there ? 'Proficient on the sheet, not here' : 'Proficient here, not on the sheet';
  };
  for (const a of ABILITIES) {
    const key = `save.${a}`;
    if (!same(sheet.saves[a], key, a))
      add(key, `${ABILITY_NAMES[a]} save`, sheet.saves[a].value, {
        signed: true,
        hint: proficient(key, sheet.saves[a].prof),
      });
  }
  for (const [id, s] of Object.entries(SKILLS)) {
    const key = `skill.${id}`;
    if (!same(sheet.skills[id], key, s.ability))
      add(key, s.name, sheet.skills[id].value, { signed: true, hint: proficient(key, sheet.skills[id].prof) });
  }
  const seen = out.find((d) => d.key === 'skill.perception');
  const passive = says.passive === undefined ? 0 : says.passive - sheet.passive.value;
  if (passive && passive !== (seen ? seen.sheet - seen.here : off('wis') + profOff * sheet.skills.perception.prof))
    add('passive', 'Passive Perception', sheet.passive.value);
  for (const k of sheet.casters) {
    const by = off(k.ability) + profOff;
    if (says[`dc.${k.id}`] !== undefined && says[`dc.${k.id}`] - k.dc.value !== by)
      add(`dc.${k.id}`, `${k.name} spell save DC`, k.dc.value);
    if (says[`spell-attack.${k.id}`] !== undefined && says[`spell-attack.${k.id}`] - k.attack.value !== by)
      add(`spell-attack.${k.id}`, `${k.name} spell attack`, k.attack.value, { signed: true });
  }
  return out;
}

/** Languages and tools on the sheet that nothing here gives. */
export function unlisted(c: Character, sheet: Sheet): string[] {
  const have = new Set([...sheet.proficiencies.language, ...sheet.proficiencies.tool].map(norm));
  return (c.imported?.knows ?? []).filter((k) => !have.has(norm(k)));
}
/** Skills the sheet marks and this character lacks, on sheets that give no bonus for them. */
export function unmarked(c: Character, sheet: Sheet): string[] {
  const says = c.imported?.says ?? {};
  return (c.imported?.marks ?? []).flatMap((k) => {
    if (says[k] !== undefined) return [];
    const [kind, id] = [k.slice(0, k.indexOf('.')), k.slice(k.indexOf('.') + 1)];
    if (kind === 'skill') return SKILLS[id] && sheet.skills[id].prof < 1 ? [SKILLS[id].name] : [];
    const a = id as Ability;
    return sheet.saves[a] && sheet.saves[a].prof < 1 ? [`${ABILITY_NAMES[a]} saving throws`] : [];
  });
}
