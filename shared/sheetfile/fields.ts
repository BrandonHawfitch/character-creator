/**
 * Reads the form fields of a fillable character sheet: both official ones, D&D Beyond's export, and others whose
 * fields have names that say what they are.
 */
import { ABILITIES, ABILITY_NAMES, type Ability, SKILLS } from '../types.ts';
import { COINS, type Found, type Labeled, type NumberKey, nothing, numberIn, scoreFrom } from './found.ts';

/** Names differ in spaces, capitals and dots from one edition of a sheet to the next. */
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------------------------------------------------------------- the official 2014 sheet

/** Its boxes only have numbers. */
const BOXES_2014: Record<string, string> = Object.fromEntries([
  ...[11, 18, 19, 20, 21, 22].map((n, i) => [`checkbox${n}`, `${ABILITIES[i]}saveprof`]),
  ...Object.keys(SKILLS).map((s, i) => [`checkbox${23 + i}`, `${plain(s)}prof`]),
]);
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
/** Its spell lines by level, in order, and the box in front of each. */
const LINES_2014: { spells: string[]; boxes: string[] }[] = [
  { spells: ['1014', ...upTo(1016, 1022)], boxes: [] },
  { spells: ['1015', ...upTo(1023, 1033)], boxes: ['251', '309', ...upTo(3010, 3019)] },
  { spells: ['1046', ...upTo(1034, 1045)], boxes: ['313', '310', ...upTo(3020, 3030)] },
  { spells: ['1048', '1047', ...upTo(1049, 1059)], boxes: ['315', '314', ...upTo(3031, 3041)] },
  { spells: ['1061', '1060', ...upTo(1062, 1072)], boxes: ['317', '316', ...upTo(3042, 3052)] },
  { spells: ['1074', '1073', ...upTo(1075, 1081)], boxes: ['319', '318', ...upTo(3053, 3059)] },
  { spells: ['1083', '1082', ...upTo(1084, 1090)], boxes: ['321', '320', ...upTo(3060, 3066)] },
  { spells: ['1092', '1091', ...upTo(1093, 1099)], boxes: ['323', '322', ...upTo(3067, 3073)] },
  { spells: ['10101', '10100', ...upTo(10102, 10106)], boxes: ['325', '324', ...upTo(3074, 3078)] },
  { spells: ['10108', '10107', '10109', ...upTo(101010, 101013)], boxes: ['327', '326', ...upTo(3079, 3083)] },
];

// ---------------------------------------------------------------- the official 2024 sheet

/** All of its fields are numbered. [modifier, score, save, box for the save] */
const ABILITIES_2024: Record<Ability, [number, number, number, number]> = {
  str: [21, 64, 91, 37],
  dex: [22, 66, 87, 33],
  con: [24, 67, 86, 32],
  int: [20, 63, 69, 4],
  wis: [23, 65, 75, 21],
  cha: [25, 68, 81, 26],
};
const SKILLS_2024: Record<string, [number, number]> = {
  athletics: [92, 38],
  acrobatics: [88, 34],
  'sleight-of-hand': [89, 35],
  stealth: [90, 36],
  arcana: [70, 16],
  history: [71, 17],
  investigation: [72, 19],
  nature: [73, 20],
  religion: [74, 18],
  'animal-handling': [76, 22],
  insight: [77, 23],
  medicine: [78, 25],
  perception: [79, 31],
  survival: [80, 24],
  deception: [82, 27],
  intimidation: [83, 28],
  performance: [84, 30],
  persuasion: [85, 29],
};
const NAMES_2024: Record<string, string> = {
  ...Object.fromEntries(
    (
      [
        [1, 'charactername'],
        [6, 'background'],
        [7, 'class'],
        [8, 'species'],
        [9, 'subclass'],
        [11, 'level'],
        [12, 'xp'],
        [13, 'ac'],
        [14, 'hpcurrent'],
        [15, 'hptemp'],
        [16, 'hpmax'],
        [17, 'hdtotal'],
        [19, 'profbonus'],
        [26, 'initiative'],
        [27, 'speed'],
        [28, 'size'],
        [29, 'passive'],
        [54, 'classfeatures1'],
        [55, 'classfeatures2'],
        [57, 'speciestraits'],
        [58, 'feats'],
        [59, 'weaponproficiencies'],
        [60, 'toolproficiencies'],
        [94, 'spellsavedc'],
        [95, 'spellatkbonus'],
        [96, 'appearance'],
        [97, 'backstory'],
        [98, 'languages'],
        [99, 'equipment'],
        [100, 'alignment'],
        [101, 'attuned1'],
        [102, 'attuned2'],
        [103, 'attuned3'],
        [111, 'spellcastingability'],
        [226, 'cp'],
        [267, 'sp'],
        [268, 'ep'],
        [269, 'gp'],
        [270, 'pp'],
      ] as const
    ).map(([n, k]) => [`text${n}`, k]),
  ),
  ...Object.fromEntries(
    ABILITIES.flatMap((a) => {
      const [mod, score, save, box] = ABILITIES_2024[a];
      return [
        [`text${mod}`, `${a}mod`],
        [`text${score}`, `${a}score`],
        [`text${save}`, `${a}save`],
        [`checkbox${box}`, `${a}saveprof`],
      ];
    }),
  ),
  ...Object.fromEntries(
    Object.entries(SKILLS_2024).flatMap(([s, [n, box]]) => [
      [`text${n}`, plain(s)],
      [`checkbox${box}`, `${plain(s)}prof`],
    ]),
  ),
  ...Object.fromEntries(
    [30, 34, 38, 42, 46, 50].flatMap((n, i) => [
      [`text${n}`, `wpnname${i + 1}`],
      [`text${n + 1}`, `wpn${i + 1}atkbonus`],
      [`text${n + 2}`, `wpn${i + 1}damage`],
      [`text${n + 3}`, `wpnnotes${i + 1}`],
    ]),
  ),
  checkbox11: 'inspiration',
  // these say nothing that the class doesn't
  checkbox12: 'ignore',
  checkbox13: 'ignore',
  checkbox14: 'ignore',
  checkbox15: 'ignore',
  text18: 'ignore',
  text93: 'ignore',
};
/** "Text106.4": the name of the fifth spell. */
const SPELLS_2024 = /^text(105|106|107|108|109|110)[._ -]+(\d+)$/i;

// ---------------------------------------------------------------- what a name means

const TEXTS: [RegExp, 'name' | 'classes' | 'subclass' | 'species' | 'background' | 'alignment' | 'xp' | 'hitDice'][] = [
  [/^(character|char)?name(ofcharacter)?$/, 'name'],
  [/^class(es|(and)?levels?|name)?$/, 'classes'],
  [/^(subclass|archetype)(name)?$/, 'subclass'],
  [/^(race|species|ancestry|raceorspecies|racespecies|lineage)(name)?$/, 'species'],
  [/^background(name)?$/, 'background'],
  [/^alignment$/, 'alignment'],
  [/^(xp|exp|experience(points)?)$/, 'xp'],
  [/^(hd|hitdice|hitdie)(total|max)?$|^total$/, 'hitDice'],
];
const COUNTS: [RegExp, NumberKey][] = [
  [/^(ac|armou?rclass)$/, 'ac'],
  [/^(hp|hitpoints?)(max(imum)?|total)$|^(max|maximum)(hp|hitpoints?)$|^(hp|hitpoints?)$/, 'hp'],
  [/^(hp|hitpoints?)current$|^current(hp|hitpoints?)$/, 'hpNow'],
  [/^(hp|hitpoints?)temp(orary)?$|^temp(orary)?(hp|hitpoints?)$/, 'hpTemp'],
  [/^init(iative)?(bonus|mod(ifier)?)?$/, 'initiative'],
  [/^speed(walk(ing)?)?$|^walk(ing)?speed$/, 'speed'],
  [/^passive(\d?|perception|wisdom|wisdomperception)$/, 'passive'],
  [/^prof(iciency)?(bonus)?$/, 'prof'],
];
const LISTS: [RegExp, 'gear' | 'proficiencies' | 'features'][] = [
  [/^(equipment|inventory|gear|otherequipment|items?|treasure)\d*$/, 'gear'],
  [
    /^(other)?(proficienc(y|ies)|prof)((and)?lang(uage)?s?)?\d*$|^(languages?|tools?|(weapon|tool|armou?r)s?prof(iciencie)?s?)\d*$/,
    'proficiencies',
  ],
  [
    /^(class|species|racial|race|other|additional)?(features?|feats?|traits?)((and)?(feats?|traits?|features?))?\d*$/,
    'features',
  ],
];
const LOOKS = /^(age|height|weight|eyes|skin|hair|gender|size|pronouns|faith|appearance)$/;
const PERSON: [RegExp, string][] = [
  [/^personality(traits?)?$/, 'Personality traits'],
  [/^ideals?$/, 'Ideals'],
  [/^bonds?$/, 'Bonds'],
  [/^flaws?$/, 'Flaws'],
];
/** Nothing a character needs, or worked out anyway. */
const SKIP =
  /^(ignore|playername|inspiration|heroicinspiration|hdspent|wpnnotes.*|charactername\d+|page\d*|abilitysavedc.*|faction(symbol)?image|characterimage|.*logo|spell(header|savehit|castingtime|range|components|duration|page|notes|source|slotheader|castingclass|castingability|savedc|atkbonus|attackbonus|castingmod|book|slots?|caster).*|slots(total|remaining)\d+|weight(carried|total)?|encumbered|pushdraglift|eqweight.*|(strength|dexterity|constitution|intelligence|wisdom|charisma|str|dex|con|int|wis|cha)(mod|score|save|prof|dc|bonus|adv)*|defenses|saveno.*|initadv.*|.*ability(mod)?|.*mod|.*adv|.*override|insp.*|(death)?(save|sav).*)$/;
/** "Spells", "✓", "P", "Yes" … and what it looks like when somebody left it empty */
const yes = (v: string) => !!v && !/^(o|off|no|none|false|0|[-–—_.\s]*)$/i.test(v.trim());
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function fromFields(raw: Record<string, string>): Found {
  const f = nothing();
  const names = Object.keys(raw);
  const has = new Set(names.map(plain));
  const new2024 = has.has('text21') && has.has('text64') && names.some((n) => SPELLS_2024.test(n.trim()));
  const old2014 = has.has('checkbox23') && has.has('checkbox40') && has.has('ststrength');
  if (new2024) f.edition = '2024';
  // D&D Beyond uses the word of the rules the character has
  else if (old2014) f.edition = '2014';

  const v = new Map<string, string>();
  const spells2024 = new Map<number, { name?: string; level?: number }>();
  for (const n of names) {
    const value = raw[n].trim();
    const row = new2024 && SPELLS_2024.exec(n.trim());
    if (row) {
      const s = spells2024.get(Number(row[2])) ?? {};
      if (row[1] === '106') s.name = value;
      if (row[1] === '105') s.level = /^c/i.test(value) ? 0 : numberIn(value);
      spells2024.set(Number(row[2]), s);
      continue;
    }
    let k = plain(n);
    if (new2024) k = NAMES_2024[k] ?? k;
    else if (old2014) k = BOXES_2014[k] ?? k;
    // the same field on several pages holds the same thing
    if (value || !v.has(k)) v.set(k, value);
  }
  const used = new Set<string>();
  const take = (k: string) => {
    used.add(k);
    return v.get(k) || undefined;
  };

  for (const a of ABILITIES) {
    const long = plain(ABILITY_NAMES[a]);
    const { score, mod } = scoreFrom(
      [a, long].flatMap((x) => ['', 'score', 'mod', 'modifier', 'bonus'].flatMap((y) => take(x + y) ?? [])),
    );
    if (score !== undefined) f.scores[a] = score;
    if (mod !== undefined) f.mods[a] = mod;
    const saves = [`st${long}`, `${a}save`, `${long}save`, `save${a}`, `save${long}`, `${long}savingthrow`, `st${a}`];
    const save = numberIn(saves.map(take).find(Boolean));
    if (save !== undefined) f.saves[a] = save;
    const marks = [...saves.map((s) => `${s}prof`), `${a}prof`, `${long}prof`];
    if (marks.some((m) => v.has(m))) {
      f.marks ??= {};
      if (marks.some((m) => yes(take(m) ?? ''))) f.marks[`save.${a}`] = 'prof';
    }
  }
  for (const s of Object.keys(SKILLS)) {
    const k = [
      plain(s),
      ...(s === 'animal-handling' ? ['animal'] : []),
      ...(s === 'sleight-of-hand' ? ['sleight'] : []),
    ];
    const n = numberIn(
      k
        .flatMap((x) => [x, `${x}bonus`, `${x}total`])
        .map(take)
        .find(Boolean),
    );
    if (n !== undefined) f.skills[s] = n;
    const marks = k.flatMap((x) => [`${x}prof`, `${x}proficiency`, `${x}proficient`]);
    if (marks.some((m) => v.has(m))) {
      f.marks ??= {};
      const m = marks.map(take).find(Boolean) ?? '';
      const more = k.some((x) => yes(take(`${x}exp`) ?? take(`${x}expertise`) ?? ''));
      // half proficiency isn't one
      if (more || /^e/i.test(m)) f.marks[`skill.${s}`] = 'expert';
      else if (yes(m) && !/^h/i.test(m)) f.marks[`skill.${s}`] = 'prof';
    }
  }
  const lists = new Map<number, { name?: string; prepared?: string }>();
  const things = new Map<number, { name?: string; qty?: string }>();
  const of = <T extends object>(m: Map<number, T>, n: string) => {
    const at = Number(n || 0);
    if (!m.has(at)) m.set(at, {} as T);
    return m.get(at)!;
  };
  for (const [k, text] of v) {
    if (used.has(k)) continue;
    let m: RegExpExecArray | null;
    const t = TEXTS.find(([re]) => re.test(k));
    const n = COUNTS.find(([re]) => re.test(k));
    const l = LISTS.find(([re]) => re.test(k));
    const p = PERSON.find(([re]) => re.test(k));
    const coin = COINS.find((c) => c === k || k === `coin${c}` || k === `${c}coins`);
    if (t) f[t[1]] ||= text || undefined;
    else if (/^(character|total)?level$/.test(k)) f.level = numberIn(text);
    else if (n) {
      const x = numberIn(text);
      if (x !== undefined) f.numbers[n[1]] ??= x;
    } else if (coin) {
      const x = numberIn(text);
      if (x) f.coins[coin] = Math.abs(x);
    } else if (k === 'inspiration' || k === 'heroicinspiration') f.inspiration = yes(text);
    else if ((m = /^spellname(\d*)$/.exec(k))) of(lists, m[1]).name = text;
    else if ((m = /^spellprepared(\d*)$/.exec(k))) of(lists, m[1]).prepared = text;
    else if ((m = /^eqname(\d*)$/.exec(k))) of(things, m[1]).name = text;
    else if ((m = /^eqqty(\d*)$/.exec(k))) of(things, m[1]).qty = text;
    else if (/^attun\w*?\d+$/.test(k)) {
      if (text) f.items.push({ name: text, qty: 1, attuned: true });
    } else if (!text) continue;
    else if ((m = /^(?:wpnname|weapon(?:name)?|attack(?:name)?)(\d*)$/.exec(k))) {
      const i = m[1] || '1';
      const at = (x: string) => v.get(x) || undefined;
      f.weapons.push({
        name: text,
        attack: at(`wpn${i}atkbonus`) ?? at(`attack${i}bonus`),
        damage: at(`wpn${i}damage`) ?? at(`attack${i}damage`),
      });
    } else if (/^wpn\d+(atkbonus|damage)$|^attack\d+(bonus|damage)$/.test(k)) continue;
    else if (l) f[l[1]].push(text);
    else if (p) f.personality.push({ label: p[1], text });
    else if (LOOKS.test(k)) f.appearance.push({ label: k[0].toUpperCase() + k.slice(1), text });
    else if (/^(character)?backstory$/.test(k)) f.backstory = text;
    else if (/^attacksspellcasting$|^actions\d*$/.test(k)) f.features.push(text);
    else if ((old2014 && /^(checkbox|spells)\d+$/.test(k)) || SKIP.test(k) || /^checkbox/.test(k)) continue;
    else if (/[a-z]{2}/i.test(text) || text.length > 4)
      f.rest.push({ label: words(names.find((x) => plain(x) === k) ?? k), text });
  }

  if (old2014)
    LINES_2014.forEach(({ spells, boxes }, level) => {
      const lines = spells.map((s, i) => ({
        name: v.get(`spells${s}`) ?? '',
        on: yes(v.get(`checkbox${boxes[i]}`) ?? ''),
      }));
      for (const s of lines) if (s.name) f.spells.push({ name: s.name, level, prepared: level ? s.on : undefined });
    });
  for (const s of spells2024.values()) if (s.name) f.spells.push({ name: s.name, level: s.level });
  for (const s of lists.values()) if (s.name) f.spells.push({ name: s.name, prepared: yes(s.prepared ?? '') });
  // a sheet where nothing is ticked doesn't say what is prepared
  if (!f.spells.some((s) => s.prepared)) for (const s of f.spells) delete s.prepared;
  for (const t of things.values()) if (t.name) f.items.push({ name: t.name, qty: numberIn(t.qty) });

  const casts = [...v.keys()]
    .filter((k) => /^spellcastingclass\d*$|^spellsavedc\d*$/.test(k))
    .map((k) => /\d*$/.exec(k)![0]);
  for (const i of new Set(casts)) {
    const one = {
      class: v.get(`spellcastingclass${i}`) || undefined,
      ability: v.get(`spellcastingability${i}`) || undefined,
      dc: numberIn(v.get(`spellsavedc${i}`)),
      attack: numberIn(v.get(`spellatkbonus${i}`)),
    };
    if (one.class || one.dc !== undefined) f.casting.push(one);
  }
  // both official sheets have rooms for things that are only ever text
  const keep: Labeled[] = [];
  for (const r of f.rest) if (!keep.some((x) => x.text === r.text)) keep.push(r);
  f.rest = keep;
  return f;
}
