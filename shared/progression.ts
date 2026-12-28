/** The table at the start of every class: what each level brings, and the numbers that grow. Worked out, never typed in. */
import { ownCasterLevel, pactSlots, SLOTS } from './engine.ts';
import { evaluate } from './formula.ts';
import type { ClassDef, Feature, Subclass } from './types.ts';
import { ordinal } from './util.ts';

export interface Progression {
  columns: string[];
  rows: { level: number; prof: string; features: Feature[]; cells: string[] }[];
}

/** a formula that only depends on the class level, as opposed to someone's scores */
const fixed = (f: string) =>
  !/\b(str|dex|con|int|wis|cha|has|active|level|armor|shield|weapons|attuned)\b/.test(f.replace(/'[^']*'/g, ''));

export function progression(k: ClassDef | Subclass): Progression {
  const at = (f: string | undefined, lv: number): string | number => {
    try {
      const v = evaluate(f ?? '0', {
        vars: { classLevel: lv, level: lv, prof: Math.floor((lv - 1) / 4) + 2 },
        fns: {},
      });
      return typeof v === 'boolean' ? '' : v;
    } catch {
      return '';
    }
  };
  const cols: { name: string; cell: (lv: number) => string }[] = [];
  const seen = new Set<string>();
  const add = (name: string, from: number, cell: (lv: number) => string, always = false) => {
    const all = Array.from({ length: 21 - from }, (_, i) => cell(from + i));
    const key = `${from}:${all.join()}`;
    // what never changes is in the feature's own text, and the same row of numbers is only worth reading once
    if (cols.some((c) => c.name === name) || (!always && seen.has(key))) return;
    if (!all.some((x) => x && x !== '0') || (!always && new Set(all.filter((x) => x && x !== '0')).size < 2)) return;
    seen.add(key);
    cols.push({ name, cell: (lv) => (lv < from ? '' : cell(lv)) });
  };
  for (const f of k.features) {
    for (const r of f.resources ?? []) {
      if (fixed(r.max) && !r.adds)
        add(r.name, f.level, (lv) => {
          const n = at(r.max, lv);
          return n === 99 ? 'Unlimited' : String(n);
        });
      if (r.die && fixed(r.die)) add(`${r.name} die`, f.level, (lv) => `d${at(r.die, lv)}`.replace('dd', 'd'));
    }
    for (const v of f.values ?? []) if (fixed(v.value)) add(v.name, f.level, (lv) => String(at(v.value, lv)));
    // "+{…} damage" becomes a column called "Rage (damage)" with "+2" in it; "save DC {…}" isn't one a class table lists
    const note = f.note?.match(/^([^a-z{]*d?)\{([^{}]+)\}(d\d+)?\s*(.*)$/);
    if (note && fixed(note[2]) && /step|ceil|floor/.test(note[2]))
      add(note[4] ? `${f.name} (${note[4]})` : f.name, f.level, (lv) => `${note[1]}${at(note[2], lv)}${note[3] ?? ''}`);
    for (const e of f.effects ?? [])
      if (e.type === 'bonus' && e.target === 'speed' && fixed(e.value))
        add(f.name, f.level, (lv) => (at(e.value, lv) ? `+${at(e.value, lv)} ft` : ''));
      else if (e.type === 'attacks' && fixed(e.count)) add('Attacks', f.level, (lv) => String(at(e.count, lv)));
    for (const c of f.choices ?? [])
      if (c.kind !== 'asi' && fixed(c.count)) add(c.label, f.level, (lv) => String(at(c.count, lv)));
  }
  const sc = k.spellcasting;
  if (sc) {
    const pact = sc.progression === 'pact' || sc.progression === 'third-pact';
    const from = 'classId' in k ? Math.min(...k.features.map((f) => f.level)) : 1;
    const own = (lv: number) => (sc.progression === 'pact' ? lv : Math.ceil(lv / 3));
    // spells learned through features that fill the same list, such as Magical Secrets
    const extra = (lv: number) =>
      sc.mode === 'known'
        ? k.features
            .filter((f) => f.level <= lv)
            .flatMap((f) => f.choices ?? [])
            .filter((c) => c.kind === 'spell' && c.spellLevel === undefined && fixed(c.count))
            .reduce((n, c) => n + Number(at(c.count, lv)), 0)
        : 0;
    if (sc.cantrips !== '0') add('Cantrips', from, (lv) => String(at(sc.cantrips, lv) || ''));
    if (fixed(sc.count))
      add(sc.mode === 'known' ? 'Spells known' : 'Prepared spells', from, (lv) =>
        String(Number(at(sc.count, lv)) + extra(lv) || ''),
      );
    if (pact) {
      add('Spell slots', from, (lv) => String(pactSlots(own(lv)).count));
      add('Slot level', from, (lv) => ordinal(pactSlots(own(lv)).level));
    } else
      for (let n = 0; n < 9; n++)
        add(ordinal(n + 1), from, (lv) => String(SLOTS[ownCasterLevel(sc.progression, lv)]?.[n] ?? ''), true);
  }
  return {
    columns: cols.map((c) => c.name),
    rows: Array.from({ length: 20 }, (_, i) => ({
      level: i + 1,
      prof: `+${Math.floor(i / 4) + 2}`,
      features: k.features.filter((f) => f.level === i + 1),
      cells: cols.map((c) => c.cell(i + 1)),
    })),
  };
}
