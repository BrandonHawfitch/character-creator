/**
 * Reads a character sheet from its words: lines such as "Armor Class: 17", or a page where each number sits near its
 * label, as in a sheet that was printed to a PDF.
 */
import { ABILITIES, ABILITY_NAMES, type Ability, SKILLS } from '../types.ts';
import { COINS, type Found, type Labeled, type NumberKey, nothing, numberIn, scoreFrom } from './found.ts';

/** Something written on a page. y is its bottom edge, all in points from the top left. */
export interface Placed {
  page: number;
  x: number;
  y: number;
  w: number;
  size: number;
  text: string;
  /** a form field, which may hold several lines */ h?: number;
}
type Cell = Placed & { h: number };

type Key =
  | 'name'
  | 'classes'
  | 'subclass'
  | 'level'
  | 'species'
  | 'background'
  | 'alignment'
  | 'xp'
  | 'hitDice'
  | 'player'
  | NumberKey
  | 'dc'
  | 'attack'
  | 'castingClass'
  | 'castingAbility'
  | `score.${Ability}`
  | `save.${Ability}`
  | `skill.${string}`
  | `coin.${string}`
  | 'gear'
  | 'proficiencies'
  | 'features'
  | 'spells'
  | 'weapons'
  | 'backstory'
  | 'appearance'
  | 'other'
  | `person.${string}`
  | `look.${string}`;

const LABELS: [RegExp, Key][] = [
  [/^(character )?name$/, 'name'],
  [/^(class(es)?( ?(&|and|\/)? ?levels?)?|class\(es\))$/, 'classes'],
  [/^(subclass|archetype)$/, 'subclass'],
  [/^(character |total )?(level|lvl)$/, 'level'],
  [/^(race|species|ancestry|race ?\/ ?species)$/, 'species'],
  [/^background$/, 'background'],
  [/^alignment$/, 'alignment'],
  [/^(xp|experience( points)?)$/, 'xp'],
  [/^player( name)?$/, 'player'],
  [/^(ac|armou?r class( \(ac\))?)$/, 'ac'],
  [/^((max(imum)? )?(hp|hit points?)( max(imum)?)?|max)$/, 'hp'],
  [/^current (hp|hit points?)$/, 'hpNow'],
  [/^temp(orary)?\.? (hp|hit points?)$/, 'hpTemp'],
  [/^(total )?hit dic?e$/, 'hitDice'],
  [/^initiative( bonus)?$/, 'initiative'],
  [/^(walking )?speed$/, 'speed'],
  [/^passive (wisdom )?\(?perception\)?$|^passive wisdom$/, 'passive'],
  [/^proficiency( bonus)?$/, 'prof'],
  [/^spell save dc$/, 'dc'],
  [/^spell attack( bonus| modifier)?$/, 'attack'],
  [/^spellcasting class$/, 'castingClass'],
  [/^spellcasting ability$/, 'castingAbility'],
  ...ABILITIES.flatMap((a): [RegExp, Key][] => {
    const n = ABILITY_NAMES[a].toLowerCase();
    return [
      [new RegExp(`^(${a}|${n})( score)?$`), `score.${a}`],
      [new RegExp(`^((${a}|${n}) (save|saving throw)|saving throw \\(?${n}\\)?)$`), `save.${a}`],
    ];
  }),
  ...Object.entries(SKILLS).map(([id, s]): [RegExp, Key] => [
    new RegExp(`^${s.name.toLowerCase()}( \\((${s.ability}|${ABILITY_NAMES[s.ability].toLowerCase()})\\))?$`),
    `skill.${id}`,
  ]),
  ...COINS.map((c): [RegExp, Key] => [new RegExp(`^${c}$`), `coin.${c}`]),
  [/^(equipment|inventory|gear|items|possessions|treasure|magic items|other equipment)$/, 'gear'],
  [
    /^((other )?proficiencies( ?(&|and) ?languages)?|languages( ?(&|and) ?proficiencies)?|tools?( proficiencies)?|weapons? proficiencies|armou?r( proficiencies| training)?|skills?( proficiencies)?|equipment training( ?(&|and) ?proficiencies)?)$/,
    'proficiencies',
  ],
  [
    /^((class |species |racial |other |additional )?(features?|traits)( ?(&|and) ?traits| ?(&|and) ?features)?|feats|features, traits,? (&|and) feats|special (abilities|traits))$/,
    'features',
  ],
  [
    /^(spells|cantrips|prepared spells|known spells|spells known|spellbook|spell list|cantrips (&|and) prepared spells|(\d)\w\w[- ]level( spells)?|level \d( spells)?|cantrips \(.*\))$/,
    'spells',
  ],
  [/^(attacks( ?(&|and) ?spellcasting)?|weapons( ?(&|and) ?damage cantrips)?|actions)$/, 'weapons'],
  [/^(character )?(backstory|history and background|background story)$/, 'backstory'],
  [/^(character )?appearance$/, 'appearance'],
  [/^(personality traits?|personality)$/, 'person.Personality traits'],
  [/^ideals?$/, 'person.Ideals'],
  [/^bonds?$/, 'person.Bonds'],
  [/^flaws?$/, 'person.Flaws'],
  ...['age', 'height', 'weight', 'eyes', 'skin', 'hair', 'gender', 'pronouns', 'size', 'faith'].map(
    (l): [RegExp, Key] => [new RegExp(`^${l}$`), `look.${l[0].toUpperCase()}${l.slice(1)}`],
  ),
  [
    /^(inspiration|heroic inspiration|death saves?|successes|failures|saving throws|ability scores?|abilities|atk bonus|damage ?\/ ?type|damage|range|notes|allies( ?(&|and) ?organizations)?|symbol|total|spell slots|slots( total| expended)?|spell name|prepared|attunement|hit points|shield|light|medium|heavy|modifier|bonus|save|qty|quantity|components|casting time|combat|character sheet|coins|currency|money)$/,
    'other',
  ],
];
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*_#•◆○●■□☐☑✓]+/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–:.]+|[\s\-–:.]+$/g, '')
    .trim();
export const labelOf = (s: string): Key | undefined => {
  const c = clean(s);
  return c.length < 48 ? LABELS.find(([re]) => re.test(c))?.[1] : undefined;
};
/** a heading for armor training on some sheets, and a thing or a spell everywhere else */
const ALSO_THINGS = /^(shield|light)$/i;
const isBlock = (k: Key) =>
  /^(gear|proficiencies|features|spells|weapons|backstory|appearance|person\.)/.test(k) || k === 'other';

const COUNT = new Set<Key>(['ac', 'hp', 'hpNow', 'hpTemp', 'initiative', 'speed', 'passive', 'prof']);
/** Puts one value where it belongs. True if it made sense. */
function put(f: Found, k: Key, text: string): boolean {
  const n = numberIn(text);
  const [kind, id] = [k.split('.')[0], k.slice(k.indexOf('.') + 1)];
  if (COUNT.has(k)) {
    if (n === undefined || n > 2000) return false;
    // "38/44": what is left of how much
    const of = k === 'hp' ? /(\d+)\s*(?:\/|of)\s*(\d+)/.exec(text) : null;
    if (of) f.numbers.hpNow ??= Number(of[1]);
    f.numbers[k as NumberKey] ??= of ? Number(of[2]) : n;
    return true;
  }
  if (kind === 'score') {
    const got = scoreFrom(text.match(/[+−–-]?\s?\d+/g) ?? []);
    if (got.score === undefined && got.mod === undefined) return false;
    f.scores[id as Ability] ??= got.score;
    f.mods[id as Ability] ??= got.mod;
    return true;
  }
  if (kind === 'save' || kind === 'skill') {
    if (n === undefined || Math.abs(n) > 30) return false;
    if (kind === 'save') f.saves[id as Ability] ??= n;
    else f.skills[id] ??= n;
    return true;
  }
  if (kind === 'coin') {
    if (n) f.coins[id as (typeof COINS)[number]] ??= Math.abs(n);
    return n !== undefined;
  }
  if (kind === 'person' || kind === 'look') {
    const to = kind === 'person' ? f.personality : f.appearance;
    if (!to.some((x) => x.label === id)) to.push({ label: id, text });
    return true;
  }
  const cast = () => (f.casting[0] ??= {});
  switch (k) {
    case 'name':
    case 'classes':
    case 'subclass':
    case 'species':
    case 'background':
    case 'alignment':
    case 'xp':
    case 'hitDice':
      if (k !== 'hitDice' && k !== 'xp' && !/[a-z]/i.test(text)) return false;
      f[k] ??= text.replace(/\s+/g, ' ').slice(0, 200);
      return true;
    case 'level':
      if (n === undefined || n < 1 || n > 20) return false;
      f.level ??= n;
      return true;
    case 'dc':
      if (n !== undefined) cast().dc ??= n;
      return n !== undefined;
    case 'attack':
      if (n !== undefined) cast().attack ??= n;
      return n !== undefined;
    case 'castingClass':
      cast().class ??= text;
      return true;
    case 'castingAbility':
      cast().ability ??= text;
      return true;
    case 'backstory':
      f.backstory = [f.backstory, text].filter(Boolean).join('\n');
      return true;
    case 'appearance':
      f.appearance.push({ label: 'Appearance', text });
      return true;
    case 'spells':
      for (const s of text.split(/\n|[,;](?![^(]*\))/)) {
        const name = s
          .replace(/^[\s\-–—*•□☐○]+/, '')
          .replace(/^(\d\w\w level|level \d|cantrips?)[^:]*:\s*/i, '')
          .trim();
        const on = /^[\s]*[☑✓✔●■xX]\s|\(prepared\)/i.test(s);
        const bare = name.replace(/^[☑✓✔●■]\s*|\s*\((prepared|ritual|concentration|[rc, ]+)\)/gi, '').trim();
        if (/^[A-Z]/i.test(bare) && bare.length < 60) f.spells.push({ name: bare, prepared: on || undefined });
      }
      return true;
    case 'weapons':
      for (const s of text.split('\n')) {
        const [name, ...more] = s.replace(/^[\s\-–*•]+/, '').split(/\s*[|:,\t]\s*|\s{2,}|\s(?=[+]\d)/);
        const attack = more.find((x) => /^[+-]\d/.test(x));
        const damage = more.find((x) => /\d+d\d+/.test(x));
        if (name && (attack || damage)) f.weapons.push({ name: name.replace(/\.$/, ''), attack, damage });
        else if (s.trim()) f.features.push(s);
      }
      return true;
    case 'gear':
    case 'proficiencies':
    case 'features':
      f[k].push(text);
      return true;
  }
  return false;
}
/** "Level 5 Wood Elf Fighter", or "Wood Elf Fighter 5": the line under a name, taken apart once the names are known. */
const SUMMARY = /\b(?:level|lvl)\.? ?\d{1,2}\b|\b\d{1,2}(?:st|nd|rd|th)[- ]level\b/i;

/** Lines from a text file or a document. */
export function fromLines(all: string[]): Found {
  const f = nothing();
  const lines = all.filter((l) => l.trim());
  let block: { k: Key; label: string; text: string[] } | undefined;
  const rest: Labeled[] = [];
  const close = () => {
    const text = block?.text.join('\n').trim();
    if (block && text) {
      if (block.k !== 'other') put(f, block.k, text);
      else if (/[a-z]{3}/i.test(text)) rest.push({ label: block.label, text });
    }
    block = undefined;
  };
  let first = true;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    // in a list, "- Shield" is a thing and not a heading
    if (block && isBlock(block.k) && ((/^[-–—*•]\s/.test(line) && !/:/.test(line)) || ALSO_THINGS.test(line))) {
      block.text.push(line);
      continue;
    }
    const cells = line.split(/\s*[|\t]\s*|\s{3,}/).filter(Boolean);
    const heads = cells.map(labelOf);
    // STR DEX CON INT WIS CHA, with the numbers below
    const row = cells.length > 1 ? cells : line.split(/\s+/);
    const keys = row.map(labelOf);
    if (keys.length > 1 && keys.every((k) => k?.startsWith('score.')) && lines[i + 1]) {
      const next = lines[i + 1].trim();
      const values = /[|\t]|\s{3,}/.test(next)
        ? next.split(/\s*[|\t]\s*|\s{3,}/).filter(Boolean)
        : (next.match(/\d+\s*(\([^)]*\))?/g) ?? []);
      if (values.length === keys.length) {
        keys.forEach((k, j) => put(f, k!, values[j]));
        close();
        i++;
        continue;
      }
    }
    // a table of a label and its value
    if (cells.length >= 2 && heads[0] && !isBlock(heads[0]) && !heads[1]) {
      close();
      for (let j = 0; j + 1 < cells.length; j++)
        if (heads[j] && !heads[j + 1])
          put(
            f,
            heads[j]!,
            cells
              .slice(
                j + 1,
                heads.findIndex((h, x) => x > j && !!h) > 0 ? heads.findIndex((h, x) => x > j && !!h) : undefined,
              )
              .join(' '),
          );
      continue;
    }
    let done = false;
    // several on one line: "AC: 17, Speed: 30 ft."
    const parts = line.split(/\s*[|;,•]\s*(?=\**[A-Za-z][A-Za-z ()&/]{1,30}\**:)/);
    for (const p of parts) {
      const m = /^\W*([A-Za-z][A-Za-z0-9 ()&/,'’.]{0,45}?)\**\s*(?::|=)\s*\**\s*(.*)$/s.exec(p);
      const k = m ? labelOf(m[1]) : undefined;
      if (!k || !m) continue;
      // "Languages: Common" inside a list of features is still about languages
      close();
      done = true;
      if (!m[2].trim()) block = { k, label: m[1].trim(), text: [] };
      else if (isBlock(k)) block = { k, label: m[1].trim(), text: [m[2]] };
      else put(f, k, m[2]);
    }
    if (done) continue;
    const alone = labelOf(line);
    if (alone) {
      close();
      block = { k: alone, label: line.replace(/^\W+|\W+$/g, ''), text: [] };
      // "Armor Class" with the number on the next line
      if (!isBlock(alone) && lines[i + 1] && !labelOf(lines[i + 1]) && put(f, alone, lines[i + 1].trim())) {
        i++;
        block = undefined;
      }
      continue;
    }
    // "STR 16 (+3)", "Stealth +7", "AC 17", "Speed 30 ft."
    const lead = /^\W*([A-Za-z][A-Za-z ()&]*?)\s+([+−–-]?\s?\d.*)$/.exec(line);
    const k = lead ? labelOf(lead[1]) : undefined;
    if (lead && k && !isBlock(k) && lead[2].length < 40) {
      // "STR 16 DEX 14 CON 13"
      const many = [...line.matchAll(/\b([A-Za-z]{2,12})\s+([+-]?\d+(?:\s*\([^)]*\))?)/g)].map(
        (x) => [labelOf(x[1]), x[2]] as const,
      );
      if (many.length > 1 && many.every(([x]) => x)) for (const [x, y] of many) put(f, x!, y);
      else if (!put(f, k, lead[2])) continue;
      close();
      continue;
    }
    if (block) block.text.push(line);
    else if (SUMMARY.test(line) && !f.classes) f.classes = line.slice(0, 200);
    else if (first && !f.name && line.length < 60 && !/character sheet/i.test(line))
      f.name = line.replace(/^#+\s*|\*/g, '').trim();
    else if (!f.classes && /\b\d{1,2}\b/.test(line) && line.length < 90) f.classes = line;
    else rest.push({ label: 'Other text', text: line });
    first = false;
  }
  close();
  for (const r of rest) {
    const same = f.rest.find((x) => x.label === r.label);
    if (same) same.text += `\n${r.text}`;
    else f.rest.push(r);
  }
  return f;
}

/** Puts letters and words of one line back together: many programs write them one by one. */
export function cellsOf(all: Placed[]): Cell[] {
  const out: Cell[] = [];
  const boxes = all.filter((p) => p.h !== undefined).map((p) => ({ ...p, h: p.h! }));
  const runs = all.filter((p) => p.h === undefined).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  for (let i = 0; i < runs.length;) {
    // everything on about the same line
    const line = [runs[i]];
    let j = i + 1;
    while (
      j < runs.length &&
      runs[j].page === runs[i].page &&
      runs[j].y - runs[i].y < Math.min(runs[i].size, runs[j].size) * 0.35
    )
      line.push(runs[j++]);
    i = j;
    line.sort((a, b) => a.x - b.x);
    let now: Cell | undefined;
    for (const r of line) {
      const gap = now ? r.x - (now.x + now.w) : 0;
      const like = now && Math.max(now.size, r.size) / Math.min(now.size, r.size) < 1.3;
      if (now && like && gap < r.size * 0.95 && gap > -r.size * 0.6) {
        now.text += (gap > r.size * 0.17 && !now.text.endsWith(' ') ? ' ' : '') + r.text;
        now.w = Math.max(now.w, r.x + r.w - now.x);
      } else {
        now = { ...r, h: r.size };
        out.push(now);
      }
    }
  }
  return [...out, ...boxes];
}

/** A page as lines, from top to bottom, with what is far apart kept apart. */
export function linesOf(all: Placed[]): string[] {
  const out: { page: number; y: number; cells: Cell[] }[] = [];
  for (const c of cellsOf(all).sort((a, b) => a.page - b.page || a.y - b.y)) {
    const last = out.at(-1);
    if (last && last.page === c.page && c.y - last.y < 4) last.cells.push(c);
    else out.push({ page: c.page, y: c.y, cells: [c] });
  }
  return out.map((l) =>
    l.cells
      .sort((a, b) => a.x - b.x)
      .map((c) => c.text)
      .join('   '),
  );
}

const over = (a: Cell, b: Cell) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
const middle = (c: Cell) => c.x + c.w / 2;
const NUMERIC = /^[+−–-]?\s?\d+(\s?(ft|feet)\.?)?$/i;

/** "ARMOR" with "CLASS" under it is one label. */
function stacked(cells: Cell[]): Cell[] {
  const gone = new Set<Cell>();
  const out = cells.map((a) => {
    if (gone.has(a) || a.h > a.size * 1.5 || a.text.length > 24 || NUMERIC.test(a.text.trim())) return a;
    const b = cells.find(
      (x) =>
        x !== a &&
        !gone.has(x) &&
        x.page === a.page &&
        Math.abs(x.size - a.size) < 1 &&
        x.y > a.y &&
        x.y - x.h - a.y < a.size * 0.9 &&
        over(a, x) > Math.min(a.w, x.w) * 0.5 &&
        COUNT.has(labelOf(`${a.text} ${x.text}`)!),
    );
    if (!b || COUNT.has(labelOf(a.text)!)) return a;
    gone.add(b);
    const x = Math.min(a.x, b.x);
    return {
      ...a,
      text: `${a.text} ${b.text}`,
      x,
      w: Math.max(a.x + a.w, b.x + b.w) - x,
      y: b.y,
      h: b.y - (a.y - a.h),
    };
  });
  return out.filter((c) => !gone.has(c));
}

/** Goes by where things are: a value is right above, below or beside its label. */
export function fromPage(all: Placed[]): Found {
  const f = nothing();
  const cells = stacked(cellsOf(all).filter((c) => c.text.trim()));
  const labels = cells.map((c) => (c.h > c.size * 1.5 && c.h > 24 ? undefined : labelOf(c.text)));
  const used = new Set<Cell>();
  const values = cells.filter((_, i) => !labels[i]);
  const find = (l: Cell, side: 'above' | 'below' | 'left' | 'right', reach: number, test: (c: Cell) => boolean) => {
    let best: Cell | undefined;
    let near = reach;
    for (const c of values) {
      if (c.page !== l.page || used.has(c) || !test(c)) continue;
      const top = c.y - c.h;
      let far: number;
      if (side === 'above' || side === 'below') {
        if (over(c, l) < Math.min(c.w, l.w) * 0.3 && Math.abs(middle(c) - middle(l)) > 14) continue;
        far = side === 'above' ? l.y - l.h - c.y : top - l.y;
      } else {
        if (Math.abs(c.y - c.h / 2 - (l.y - l.h / 2)) > Math.max(5, l.h * 0.7)) continue;
        far = side === 'left' ? l.x - (c.x + c.w) : c.x - (l.x + l.w);
      }
      if (far > -4 && far < near) {
        near = far;
        best = c;
      }
    }
    return best ? { c: best, far: near } : undefined;
  };
  const isNumber = (c: Cell) => NUMERIC.test(c.text.trim());
  const isWord = (c: Cell) => /[a-z]{2}/i.test(c.text);
  const each = (test: (k: Key) => boolean, run: (l: Cell, k: Key) => void) =>
    cells.forEach((c, i) => labels[i] && test(labels[i]!) && run(c, labels[i]!));

  // label and value in one: "Armor Class: 17"
  for (const c of values) {
    const m = /^([A-Za-z][A-Za-z ()&/]{1,40}?)\s*:\s*(\S.*)$/.exec(c.text);
    const k = m ? labelOf(m[1]) : undefined;
    if (k && !isBlock(k) && put(f, k, m![2])) used.add(c);
  }
  // skills and saves: the number is on the same line
  each(
    (k) => /^(skill|save)\./.test(k),
    (l, k) => {
      const got = [find(l, 'left', 45, isNumber), find(l, 'right', 130, isNumber)]
        .filter((x) => !!x)
        .sort((a, b) => a.far - b.far)[0];
      if (got && put(f, k, got.c.text)) used.add(got.c);
    },
  );
  // on the usual sheets the saves are listed by ability, without the word
  const abilityLabels = ABILITIES.map((a) => cells.filter((_, i) => labels[i] === `score.${a}`));
  ABILITIES.forEach((a, i) => {
    for (const l of abilityLabels[i]) {
      const near = [find(l, 'below', 26, isNumber), find(l, 'above', 26, isNumber)].filter((x) => !!x);
      const row = [find(l, 'left', 24, isNumber), find(l, 'right', 40, isNumber)].filter((x) => !!x);
      const from = near.sort((x, y) => x.far - y.far)[0];
      if (from && (!row.length || l.size >= row[0].c.size * 0.6 || abilityLabels[i].length === 1)) {
        const side = from.c.y < l.y ? 'above' : 'below';
        used.add(from.c);
        const other = find({ ...from.c, x: l.x, w: l.w }, side, 30, isNumber);
        const got = scoreFrom([from.c.text, other?.c.text ?? '']);
        if (got.score !== undefined && f.scores[a] === undefined) {
          f.scores[a] = got.score;
          f.mods[a] ??= got.mod;
          if (other && got.mod !== undefined) used.add(other.c);
          continue;
        }
        used.delete(from.c);
      }
      const one = row.sort((x, y) => x.far - y.far)[0];
      if (!one) continue;
      const n = numberIn(one.c.text)!;
      if (/^[+−–-]/.test(one.c.text) || f.scores[a] !== undefined) f.saves[a] ??= n;
      else if (n > 5) f.scores[a] ??= n;
      used.add(one.c);
    }
  });
  // the rest is all above its label, or all below it: whichever finds more
  const heads: Key[] = ['name', 'classes', 'subclass', 'species', 'background', 'alignment', 'player'];
  const count = (side: 'above' | 'below') => {
    let n = 0;
    each(
      (k) => heads.includes(k),
      (l) => (n += find(l, side, 16, isWord) ? 1 : 0),
    );
    return n;
  };
  const side = count('above') >= count('below') ? 'above' : 'below';
  each(
    (k) => heads.includes(k),
    (l, k) => {
      const got = find(l, 'right', 14, isWord) ?? find(l, side, 20, isWord);
      if (!got) return;
      used.add(got.c);
      if (k !== 'player') put(f, k, got.c.text);
    },
  );
  // boxed numbers have theirs on either side. The closest pairs go first, so none takes its neighbor's
  const boxed = new Map<Cell, Key>();
  each(
    (k) => COUNT.has(k) || /^(level|dc|attack|coin\.)/.test(k),
    (l, k) => boxed.set(l, k),
  );
  while (boxed.size) {
    const next = [...boxed]
      .flatMap(([l, k]) =>
        (['above', 'below', 'left', 'right'] as const).map((s) => ({
          l,
          k,
          got: find(l, s, s === 'above' || s === 'below' ? 34 : 40, isNumber),
        })),
      )
      .filter((x) => !!x.got)
      // a bonus without a sign is more likely somebody else's number
      .map((x) => ({
        ...x,
        far: x.got!.far + (/^(initiative|prof|attack)$/.test(x.k) && !/^[+−–-]/.test(x.got!.c.text.trim()) ? 12 : 0),
      }))
      .sort((a, b) => a.far - b.far)[0];
    if (!next) break;
    boxed.delete(next.l);
    if (put(f, next.k, next.got!.c.text)) used.add(next.got!.c);
  }
  each(
    (k) => k === 'hitDice',
    (l) => {
      const got =
        find(l, 'above', 34, (c) => /\d ?d ?\d/.test(c.text)) ?? find(l, 'below', 34, (c) => /\d ?d ?\d/.test(c.text));
      if (got) put(f, 'hitDice', got.c.text);
    },
  );
  // the big boxes of a form
  each(
    (k) => /^(gear|proficiencies|features|backstory|person\.|look\.)/.test(k),
    (l, k) => {
      const big = (c: Cell) => k.startsWith('look.') || c.h > c.size * 1.5 || c.h > 24;
      const got = [find(l, 'above', 16, big), find(l, 'below', 16, big)]
        .filter((x) => !!x)
        .sort((a, b) => a.far - b.far)[0];
      if (got && put(f, k, got.c.text)) used.add(got.c);
    },
  );
  if (!f.name) {
    // a name without a label is the biggest thing at the top
    const top = values
      .filter(
        (c) =>
          !used.has(c) &&
          !c.page &&
          c.y < 220 &&
          /^[^\d:]{2,60}$/.test(c.text) &&
          isWord(c) &&
          !/character sheet|dungeons|d&d/i.test(c.text),
      )
      .sort((a, b) => b.size - a.size)[0];
    const usual = cells.map((c) => c.size).sort((a, b) => a - b)[cells.length >> 1];
    if (top && top.size > usual * 1.25) {
      f.name = top.text;
      used.add(top);
    }
  }
  // whatever is left may still name spells, items and features
  const left = cells
    .filter((c, i) => (!labels[i] || ALSO_THINGS.test(c.text.trim())) && !used.has(c) && /[a-z]{2}/i.test(c.text))
    .map((c) => c.text);
  if (left.length) f.rest.push({ label: 'Other text', text: left.join('\n') });
  return f;
}
