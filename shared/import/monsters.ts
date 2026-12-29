/** Stat blocks: as text copied from a page or PDF, and as exported by Improved Initiative. */
import { crFrom, modOf } from '../monsters.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  POWER_LISTS,
  SKILLS,
  type Ability,
  type Monster,
  type Power,
  type PowerList,
} from '../types.ts';
import { slug } from '../util.ts';

const num = (s: string) => Number(s.replace(/[−–]/g, '-').replace(/[^\d-]/g, ''));
const KINDS =
  'aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead|swarm';
const TYPE = new RegExp(
  String.raw`^(tiny|small|medium|large|huge|gargantuan)\b(.{0,40}?)\b((?:${KINDS})s?\b[^,\n]*)(?:,\s*(.+))?$`,
  'i',
);
const LABELS = [
  'armor class',
  'ac',
  'initiative',
  'hit points',
  'hp',
  'speed',
  'saving throws',
  'saves',
  'skills',
  'damage vulnerabilities',
  'vulnerabilities',
  'damage resistances',
  'resistances',
  'damage immunities',
  'immunities',
  'condition immunities',
  'senses',
  'languages',
  'challenge rating',
  'challenge',
  'cr',
  'proficiency bonus',
  'gear',
  'equipment',
  'roll 0',
];
const LABEL = new RegExp(
  String.raw`^(${[...LABELS].sort((a, b) => b.length - a.length).join('|')})\b\s*:?\s*(.*)$`,
  'i',
);
const HEADS: [RegExp, PowerList | null][] = [
  [/^traits?$/i, 'traits'],
  [/^(special )?(traits|abilities)$/i, 'traits'],
  [/^actions?$/i, 'actions'],
  [/^bonus actions?$/i, 'bonus'],
  [/^reactions?$/i, 'reactions'],
  [/^(legendary|mythic) actions?$/i, 'legendary'],
  [/^(lair actions?|regional effects?|description|lore|(habitat|treasure):.{0,80})$/i, null],
];
const plain = (l: string) =>
  l
    .replace(/\*+|^#+\s*|^>+\s*|(?<!\w)_|_(?!\w)/g, '')
    .replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const saveName = (s: string) => ABILITIES.find((a) => a === s.slice(0, 3).toLowerCase());
const pairs = (s: string) =>
  [...s.matchAll(/([A-Za-z][A-Za-z ]+?)\s*([+−–-]\s*\d+)/g)].map((m): [string, number] => [m[1].trim(), num(m[2])]);
const orNone = (s?: string) => {
  const t = s?.trim().replace(/^[—–-]$/, '');
  return t || undefined;
};

export const looksLikeMonster = (text: string) => {
  const t = text.replace(/\*+/g, '');
  return (
    /(^|\n)[>#\s]*(armor class|ac)\b[:\s]*\d+/i.test(t) &&
    /(^|\n)[>#\s]*(hit points|hp)\b[:\s]*\d+/i.test(t) &&
    /(^|\n|\s)(str|strength)\b/i.test(t) &&
    /(challenge|\bcr)\b/i.test(t)
  );
};

/** Every stat block in the text. */
export function readMonsters(text: string): { entry: Monster; notes: string[] }[] {
  const lines = text.split('\n').map(plain).filter(Boolean);
  // a block starts at the name above "Medium humanoid, neutral"
  const starts = lines.flatMap((l, i) =>
    TYPE.test(l) && i > 0 && lines.slice(i + 1, i + 6).some((x) => /^(armor class|ac)\b/i.test(x)) ? [i - 1] : [],
  );
  if (!starts.length) {
    const at = lines.findIndex((l) => /^(armor class|ac)\b/i.test(l));
    if (at < 0) return [];
    starts.push(Math.max(0, at - 2));
  }
  return starts.map((s, i) => readOne(lines.slice(s, starts[i + 1]))).filter((x) => x.entry.name);
}

function readOne(lines: string[]): { entry: Monster; notes: string[] } {
  const notes: string[] = [];
  const f = new Map<string, string>();
  const name = lines[0];
  const typeAt = lines.findIndex((l) => TYPE.test(l));
  const t = typeAt >= 0 ? TYPE.exec(lines[typeAt])! : null;
  let last = '';
  let end = lines.length;
  const scoreText: string[] = [];
  const put = (k: string, v: string) => {
    const key = k.toLowerCase();
    f.set(key, v);
    last = key;
  };
  for (let i = (typeAt >= 0 ? typeAt : 0) + 1; i < lines.length; i++) {
    const l = lines[i];
    if (HEADS.some(([re]) => re.test(l)) && f.has('speed')) {
      end = i;
      break;
    }
    const m = LABEL.exec(l);
    if (m) {
      // "AC 15 Initiative +2 (12)", "Armor Class 15 Hit Points 7": several on one line
      const more = /\s(?=(?:initiative|hit points|hp|proficiency bonus)\b[:\s]*[+−-]?\d)/i;
      const [head, ...rest] = m[0].split(more);
      put(m[1], LABEL.exec(head)?.[2] ?? m[2]);
      for (const r of rest) {
        const x = LABEL.exec(r);
        if (x) put(x[1], x[2]);
      }
      continue;
    }
    if (
      /^(str|strength|dex|dexterity|con|constitution|int|intelligence|wis|wisdom|cha|charisma|mod|save|mod save)\b/i.test(
        l,
      ) ||
      /^[|\s]*\d+\s*\(?[+−–-]/.test(l) ||
      (scoreText.length && !f.has('senses') && /^[\d+−–()|\s:-]+$/.test(l))
    ) {
      scoreText.push(l);
      continue;
    }
    if (f.has('challenge') || f.has('cr') || f.has('challenge rating') || last === 'proficiency bonus') {
      end = i;
      break;
    }
    if (last) f.set(last, `${f.get(last)} ${l}`);
  }
  const get = (...k: string[]) => {
    for (const x of k) if (f.has(x)) return f.get(x)!;
    return '';
  };

  // ability scores: "STR 16 (+3)" each, or a row of names over a row of numbers
  const st = scoreText.join(' ').replace(/[|:]/g, ' ').replace(/\s+/g, ' ');
  const scores = {} as Record<Ability, number>;
  const saves: Partial<Record<Ability, number>> = {};
  const row = /\bstr\w*\s+dex\w*\s+con\w*\s+int\w*\s+wis\w*\s+cha/i.test(st);
  if (!row)
    for (const a of ABILITIES) {
      const m = new RegExp(
        String.raw`\b(?:${ABILITY_NAMES[a]}|${a})\s*(\d+)\s*\(?\s*([+−–-]\s*\d+)?\s*\)?(?:\s*([+−–-]\s*\d+))?`,
        'i',
      ).exec(st);
      if (m) {
        scores[a] = Number(m[1]);
        if (m[3] && num(m[3]) !== modOf(scores[a])) saves[a] = num(m[3]);
      }
    }
  if (Object.keys(scores).length < 6) {
    const n = [...st.replace(/\([^)]*\)/g, '').matchAll(/(?<![+−–\d-])\d+/g)].map((m) => Number(m[0]));
    if (n.length >= 6)
      ABILITIES.forEach((a, i) => {
        scores[a] = n[i];
      });
  }
  for (const a of ABILITIES)
    if (scores[a] === undefined) {
      scores[a] = 10;
      if (!notes.length) notes.push('Some ability scores couldn’t be read, and are 10 for now.');
    }
  for (const [k, v] of pairs(get('saving throws', 'saves'))) {
    const a = saveName(k);
    if (a) saves[a] = v;
  }
  const skills: Record<string, number> = {};
  for (const [k, v] of pairs(get('skills'))) {
    const id = Object.keys(SKILLS).find((s) => SKILLS[s].name.toLowerCase() === k.toLowerCase());
    if (id) skills[id] = v;
  }

  const ac = get('armor class', 'ac');
  const hp = get('hit points', 'hp');
  const cr = get('challenge', 'challenge rating', 'cr');
  const init = /[+−–-]\s*\d+/.exec(get('initiative'));
  // 2024 blocks list damage and conditions together: "Poison; Exhaustion, Poisoned"
  const [immune, conds] = f.has('condition immunities')
    ? [get('damage immunities', 'immunities'), get('condition immunities')]
    : (() => {
        const v = get('damage immunities', 'immunities');
        if (v.includes(';') && f.has('immunities')) {
          const at = v.lastIndexOf(';');
          return [v.slice(0, at), v.slice(at + 1)];
        }
        return /^(blinded|charmed|deafened|exhaustion|frightened|grappled|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/i.test(
          v,
        )
          ? ['', v]
          : [v, ''];
      })();

  const lists: Partial<Record<PowerList, Power[]>> = {};
  let where: PowerList | null = 'traits';
  let legendaryCount: number | undefined;
  for (const l of lines.slice(end)) {
    const h = HEADS.find(([re]) => re.test(l));
    if (h) {
      where = h[1];
      continue;
    }
    if (!where) continue;
    const into: Power[] = (lists[where] ??= []);
    const lc =
      where === 'legendary' && !into.length
        ? /(\d|one|two|three|four|five) legendary actions?|legendary action uses: (\d)/i.exec(l)
        : null;
    if (lc) {
      const w = (lc[1] ?? lc[2]).toLowerCase();
      legendaryCount = { one: 1, two: 2, three: 3, four: 4, five: 5 }[w] ?? Number(w);
      continue;
    }
    const m = /^((?:[A-Z0-9][^.!?:()]{0,70}?)(?:\s*\([^)]{1,80}\)){0,2})[.:]\s+(\S.*)$/.exec(l);
    // a name is capitalised like a title: "Pack Tactics", not "The target must"
    const words = m
      ? m[1]
          .replace(/\(.*/, '')
          .trim()
          .split(/[\s-]+/)
          .filter((w) => !/^(of|the|and|a|an|in|with|to|from|for|or|on|by|as|vs)$/i.test(w))
      : [];
    if (
      m &&
      words.length &&
      words.length < 9 &&
      words.every((w) => /^[^a-z]/.test(w)) &&
      !/^(hit|miss|failure|success|trigger|response|at will|melee|ranged|cantrips|first failure|second failure|failure or success|\d.*)\b/i.test(
        m[1],
      )
    ) {
      into.push({ name: m[1], text: m[2] });
      continue;
    }
    const p = into.at(-1);
    if (p) p.text += (/[.!?:)]$/.test(p.text) && /^[A-Z0-9•-]/.test(l) ? '\n\n' : ' ') + l;
  }
  for (const k of POWER_LISTS) if (!lists[k]?.length) delete lists[k];
  if (!ac) notes.push('The Armor Class couldn’t be read.');
  if (!hp) notes.push('The hit points couldn’t be read.');
  if (!lists.actions) notes.push('No actions were found.');
  const xp = /([\d,]+)\s*xp|xp\s*([\d,]+)/i.exec(cr);
  const pb = /(?:proficiency bonus|\bpb)\s*([+−-]?\d+)/i.exec(cr)?.[1] ?? f.get('proficiency bonus');
  const entry: Monster = {
    id: slug(name),
    name,
    size: t ? `${t[1][0].toUpperCase()}${t[1].slice(1).toLowerCase()}${t[2].trimEnd()}`.replace(/\s+/g, ' ') : 'Medium',
    type: t?.[3].trim().toLowerCase() ?? '',
    alignment: orNone(t?.[4]?.toLowerCase()),
    ac: parseInt(ac, 10) || 10,
    acNote: orNone(/\(([^)]+)\)/.exec(ac)?.[1]),
    hp: parseInt(hp.replace(/,/g, ''), 10) || 1,
    hpDice: orNone(
      /\(?(\d+d\d+(?:\s*[+−–-]\s*\d+)?)/
        .exec(hp)?.[1]
        ?.replace(/[−–]/g, '-')
        .replace(/\s*([+-])\s*/, ' $1 '),
    ),
    speed: get('speed') || '30 ft.',
    scores,
    ...(Object.keys(saves).length ? { saves } : {}),
    ...(Object.keys(skills).length ? { skills } : {}),
    ...(init && num(init[0]) !== modOf(scores.dex) ? { initiative: num(init[0]) } : {}),
    vulnerable: orNone(get('damage vulnerabilities', 'vulnerabilities')),
    resist: orNone(get('damage resistances', 'resistances')),
    immune: orNone(immune),
    conditionImmune: orNone(conds),
    senses: orNone(get('senses')),
    languages: orNone(get('languages')),
    gear: orNone(get('gear', 'equipment')),
    cr: crFrom(cr) ?? 0,
    ...(xp ? { xp: Number((xp[1] ?? xp[2]).replace(/,/g, '')) } : {}),
    ...(pb && num(pb) ? { prof: num(pb) } : {}),
    ...lists,
    ...(legendaryCount ? { legendaryCount } : {}),
  };
  return {
    entry: Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)) as unknown as Monster,
    notes,
  };
}

type Any = Record<string, any>;
const isCreature = (x: unknown): x is Any => {
  const o = x as Any;
  return (
    !!o &&
    typeof o === 'object' &&
    typeof o.Name === 'string' &&
    !!o.HP &&
    typeof o.HP === 'object' &&
    'Value' in o.HP &&
    !!o.Abilities
  );
};
/** Improved Initiative: one creature, a list, or the whole "download my data" file. Its characters are left out: they are only numbers. */
export function fromImproved(data: unknown): Monster[] {
  const found = new Map<string, Monster>();
  const powers = (l: unknown): Power[] | undefined => {
    const out = (Array.isArray(l) ? l : [])
      .filter((p) => p?.Name)
      .map((p): Power => ({
        name: `${p.Name}${p.Usage && !String(p.Name).includes('(') ? ` (${String(p.Usage).replace(/^\(|\)$/g, '')})` : ''}`,
        text: String(p.Content ?? ''),
      }));
    return out.length ? out : undefined;
  };
  const say = (l: unknown) => orNone((Array.isArray(l) ? l : []).join(', '));
  const one = (o: Any): Monster => {
    const t = TYPE.exec(String(o.Type ?? ''));
    const score = (a: Ability) => Math.trunc(Number(o.Abilities[ABILITY_NAMES[a].slice(0, 3)] ?? 10)) || 10;
    const scores = Object.fromEntries(ABILITIES.map((a) => [a, score(a)])) as Record<Ability, number>;
    const saves = Object.fromEntries(
      (o.Saves ?? []).flatMap((s: Any) => {
        const a = saveName(String(s.Name));
        return a ? [[a, Math.trunc(Number(s.Modifier)) || 0]] : [];
      }),
    );
    const skills = Object.fromEntries(
      (o.Skills ?? []).flatMap((s: Any) => {
        const id = Object.keys(SKILLS).find((k) => SKILLS[k].name.toLowerCase() === String(s.Name).toLowerCase());
        return id ? [[id, Math.trunc(Number(s.Modifier)) || 0]] : [];
      }),
    );
    const note = (s: unknown) => orNone(String(s ?? '').replace(/^\(|\)$/g, ''));
    const init = Math.trunc(Number(o.InitiativeModifier));
    const m = {
      id: slug(o.Name),
      name: o.Name.trim(),
      source: orNone(o.Source),
      size: t ? `${t[1][0].toUpperCase()}${t[1].slice(1).toLowerCase()}${t[2].trimEnd()}` : '',
      type: t?.[3].toLowerCase().trim() ?? String(o.Type ?? ''),
      alignment: orNone(t?.[4]),
      ac: Math.max(0, Math.trunc(Number(o.AC?.Value)) || 10),
      acNote: note(o.AC?.Notes),
      hp: Math.max(1, Math.trunc(Number(o.HP.Value)) || 1),
      hpDice: /\d+d\d+/.test(String(o.HP.Notes)) ? note(o.HP.Notes) : undefined,
      speed: say(o.Speed) ?? '',
      scores,
      saves: Object.keys(saves).length ? saves : undefined,
      skills: Object.keys(skills).length ? skills : undefined,
      initiative:
        Number.isFinite(init) && init !== modOf(scores.dex) && !o.InitiativeSpecialRoll ? init || undefined : undefined,
      vulnerable: say(o.DamageVulnerabilities),
      resist: say(o.DamageResistances),
      immune: say(o.DamageImmunities),
      conditionImmune: say(o.ConditionImmunities),
      senses: say(o.Senses),
      languages: say(o.Languages),
      cr: crFrom(String(o.Challenge ?? '')) ?? 0,
      text: orNone(o.Description),
      traits: powers(o.Traits),
      actions: powers(o.Actions),
      bonus: powers(o.BonusActions),
      reactions: powers(o.Reactions),
      legendary: powers([...(o.LegendaryActions ?? []), ...(o.MythicActions ?? [])]),
    };
    return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) as unknown as Monster;
  };
  const walk = (x: unknown, depth: number) => {
    if (depth > 8 || !x) return;
    // some exports keep each entry as JSON inside a string
    if (typeof x === 'string') {
      if (x.startsWith('{') || x.startsWith('['))
        try {
          walk(JSON.parse(x), depth + 1);
        } catch {
          /* just text */
        }
      return;
    }
    if (typeof x !== 'object') return;
    if (isCreature(x)) {
      if (!x.Player && x.Name.trim()) {
        const m = one(x);
        if (!found.has(m.id)) found.set(m.id, m);
      }
      return;
    }
    for (const v of Object.values(x)) walk(v, depth + 1);
  };
  walk(data, 0);
  return [...found.values()];
}
