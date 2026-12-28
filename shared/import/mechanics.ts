/**
 * Reads how a feature works from the way it is laid out: lists to pick from, picks that grow with level,
 * states that can be switched on, dice that scale. Text alone is handled by effects.ts.
 */
import { deriveActions } from '../actions.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  type Ability,
  type Buff,
  type Choice,
  type Effect,
  type Feature,
  type Formula,
  type NamedValue,
  type Option,
} from '../types.ts';
import { withWidening } from '../spells.ts';
import { DAMAGE, slug } from '../util.ts';
import type { Block } from './blocks.ts';
import { dropLead, HOW_MANY, inferEffects, type InferOptions, ordinals, sentencesOf, type Terms } from './effects.ts';

export const strip = (s: string) => s.replace(/\*\*/g, '').trim();
export const bodyText = (b: Block[]) =>
  b
    .map((x) =>
      x.t === 'table'
        ? x.rows.map((r) => r.join(' | ')).join('\n')
        : x.t === 'li'
          ? `• ${x.text}`
          : x.t === 'h'
            ? `**${x.text}**`
            : x.text,
    )
    .join('\n\n')
    .replace(/\n\n•/g, '\n•');
/** "Blood Curses", "blood curse" → the same thing */
export const setId = (s: string) =>
  slug(s)
    .replace(/ies$/, 'y')
    .replace(/(?<=[^s])s$/, '');
export const steps = (v: string[], quote = false): Formula => {
  const out: string[] = [];
  let last = '';
  v.forEach((x, i) => {
    if (x && x !== last) {
      out.push(`${i + 1},${quote ? `'${x}'` : x}`);
      last = x;
    }
  });
  return out.length === 1 && out[0].startsWith('1,') ? out[0].slice(2) : `step(classLevel, ${out.join(', ')})`;
};

export interface Column {
  name: string;
  kind: 'known' | 'dice' | 'points' | 'other';
  values: string[];
}
export interface Reading {
  terms: Terms;
  spellId: InferOptions['spellId'];
  /** level-table columns that aren't features or spell slots */
  columns: Column[];
  /** option lists in the library, by singular id */
  sets: Map<string, string>;
  /** options with known effects, by name: fighting styles and so on */
  known: Map<string, Option>;
  notes: string[];
}

const NOT_LISTS =
  /^(skills?|languages?|cantrips?|spells?|tools?|feats?|abilit(y|ies)|ability scores?|creatures?|targets?|weapons?|types?|damage types?|allies|ally|saving throws?|points?|options?|(musical )?instruments?|artisan.*|gaming.*|.*\b(spell|cantrip|creature|skill|language|weapon|type|class|proficienc(y|ies)|score|tool|time|point|humanoid)s?)$/i;
const PICKS = `(${Object.keys(HOW_MANY).join('|')})`;

/** Prerequisites an option states: "(Prerequisite: 14th level)", "Prerequisite: 15th level, Order of the Lycan". */
function prereqOf(s: string): Pick<Option, 'prereq' | 'prereqText'> {
  const text = s.trim().replace(/[.)]+$/, '');
  if (!text) return {};
  const tests: string[] = [];
  const lv = /(\d+)(?:st|nd|rd|th)[- ]level|level (\d+)/i.exec(text);
  if (lv) tests.push(`classLevel >= ${lv[1] ?? lv[2]}`);
  for (const m of text.matchAll(/\b(?:order|path|college|circle|oath|school|way) of (?:the )?([\w' ]+)/gi))
    tests.push(`has('${slug(m[1])}')`);
  const score = new RegExp(`(${Object.values(ABILITY_NAMES).join('|')})(?: score)?(?: of)? (\\d+)`, 'i').exec(text);
  if (score)
    tests.push(
      `${ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === score[1].toLowerCase())}Score >= ${score[2]}`,
    );
  return { prereqText: text.slice(0, 190), ...(tests.length ? { prereq: tests.join(' and ') } : {}) };
}

export function toOption(name: string, blocks: Block[], r: Reading): Option {
  let prereq: Pick<Option, 'prereq' | 'prereqText'> = {};
  let text = bodyText(blocks)
    .replace(/\s*\((?:prerequisites?|requires)\s*:?\s*([^)]+)\)/i, (_, p) => {
      prereq = prereqOf(p);
      return '';
    })
    .replace(/^\s*(?:\*\*)?prerequisites?\s*:?(?:\*\*)?:?\s*(.+?)(?:\*\*)?\s*(?:\n|$)/im, (_, p) => {
      prereq = prereqOf(strip(p));
      return '';
    })
    .trim();
  const known = r.known.get(slug(name));
  const f = inferEffects(name, text, { spellId: r.spellId, terms: r.terms });
  // something you spend an action on helps once: it isn't a standing bonus
  if (deriveActions({ id: 'x', name, text }).some((a) => a.time !== 'special'))
    f.effects = f.effects.filter((e) => e.type !== 'bonus' && e.type !== 'advantage');
  r.notes.push(...f.notes.filter((n) => !/^Only applies/.test(n)).map((n) => `${name}: ${n}`));
  return {
    id: slug(name),
    name,
    text,
    ...prereq,
    ...(known?.effects ? { effects: known.effects } : f.effects.length ? { effects: f.effects } : {}),
    ...(f.resources.length ? { resources: f.resources } : {}),
    ...(f.choices.length ? { choices: f.choices } : {}),
  };
}

interface Item {
  name: string;
  body: Block[];
  from: number;
  to: number;
}
/** Runs of "**Name.** text" or "Name" headings with text under them. */
export function namedItems(blocks: Block[]): Item[] {
  const out: Item[] = [];
  blocks.forEach((b, i) => {
    if (b.t === 'table') return;
    if (b.t === 'h') {
      if (blocks[i + 1] && blocks[i + 1].t !== 'h') out.push({ name: b.text, body: [], from: i, to: i });
      return;
    }
    const m = /^\*\*(.{2,70}?)[.:]?\*\*[.:]?\s+(.+)$/s.exec(b.text);
    if (m && !/^(prerequisites?|amplify|source|requirements?|cost|note)\b/i.test(m[1]))
      out.push({ name: strip(m[1]).replace(/[.:]$/, ''), body: [{ t: 'p', text: m[2] }], from: i, to: i });
    else if (out.length) {
      out.at(-1)!.body.push(b);
      out.at(-1)!.to = i;
    }
  });
  return out.filter((x) => x.body.length);
}

/** How many are picked, and when more come: "one … an additional one at 6th and 10th level". */
function countFormula(text: string, noun: string, level: number, r: Reading): { count: Formula; found: boolean } {
  const col =
    r.columns.find((c) => c.kind === 'known' && setId(c.name) === setId(noun)) ??
    r.columns.find(
      (c) => c.kind === 'known' && (setId(noun).endsWith(setId(c.name)) || setId(c.name).endsWith(setId(noun))),
    );
  if (col) return { count: steps(col.values), found: true };
  const first = new RegExp(`\\b(?:choose|know|learn|gain|select|pick|adopt) ${PICKS}\\b`, 'i').exec(text);
  let n = first ? HOW_MANY[first[1].toLowerCase()] : 1;
  const at: [number, number][] = [[level, n]];
  for (const s of sentencesOf(text)) {
    const more = new RegExp(`\\b(?:(?:${PICKS} )?(?:additional|more|other)|another)\\b`, 'i').exec(dropLead(s));
    if (!more || !/learn|gain|choose|choice|select|pick|know/i.test(s)) continue;
    for (const l of ordinals(s).filter((x) => x > level))
      at.push([l, (n += HOW_MANY[more[1]?.toLowerCase() ?? 'one'] ?? 1)]);
  }
  return {
    count: at.length > 1 ? `step(classLevel, ${at.map((x) => x.join(',')).join(', ')})` : String(n),
    found: !!first,
  };
}

const damageDie = (die: string, type?: string) => die.replace(/'(\d*d\d+)'/g, type ? `'$1 ${type}'` : `'$1'`);

/** The name of a state and the words later text uses for it: "Hybrid Transformation" → hybrid, transform. */
export function formWords(name: string, text: string): RegExp {
  const words = name
    .split(/[\s-]+/)
    .filter((w) => w.length > 3)
    .map((w) => w.toLowerCase().replace(/(ation|ing|ment|ed|es|e|s)$/, ''))
    .filter((w) => w.length > 2);
  const self = /while (?:you are |you're |you’re )(\w{4,}(?:ing|ed))\b/i.exec(text)?.[1].replace(/(ing|ed)$/, '');
  return new RegExp(
    `\\b(?:${[...new Set([...words, ...(self && !/^(wear|hold|wield|us|carry|concentrat|conscious|attun)/i.test(self) ? [self.toLowerCase()] : [])])].join('|') || slug(name)})`,
  );
}

/** One feature with everything its text and layout say about it. */
export function interpret(
  raw: { id: string; name: string; level: number },
  blocks: Block[],
  r: Reading,
  always = false,
): Feature {
  const { id, name, level } = raw;
  const all = bodyText(blocks);
  const plain = strip(all);
  const opts = { spellId: r.spellId, terms: r.terms };
  const items = namedItems(blocks);
  const cueText = strip(bodyText(blocks.slice(0, items[0]?.from ?? blocks.length).filter((b) => b.t !== 'table')));
  const choices: Choice[] = [];
  const buffs: Buff[] = [];
  const effects: Effect[] = [];
  const values: NamedValue[] = [];
  let body = blocks;

  // "Hemocraft save DC = 8 + your proficiency bonus + your Hemocraft modifier (your choice between Intelligence and Wisdom)"
  const dc =
    /([A-Z][\w'’]*(?: [\w'’]+)?) save DC\s*(?:=|is|equals?)\s*8 \+ your proficiency bonus \+ your ([\w ]+?) modifier(?: \(your choice between (\w+) (?:and|or) (\w+)\))?/i.exec(
      plain,
    );
  if (dc) {
    const key = dc[2].toLowerCase();
    const ab = (s?: string): Ability | undefined =>
      ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === s?.toLowerCase());
    let f = r.terms.mods[key] ?? ab(dc[2]);
    const [x, y] = [ab(dc[3]), ab(dc[4])];
    if (x && y) {
      f = `if(has('${slug(key)}-${y}'), ${y}, ${x})`;
      r.terms.mods[key] = f;
      choices.push({
        id: `${slug(key)}-ability`,
        label: `${dc[2]} ability`,
        kind: 'option',
        count: '1',
        options: [x, y].map((a) => ({
          id: `${slug(key)}-${a}`,
          name: ABILITY_NAMES[a],
          text: `Your ${dc[2]} modifier is your ${ABILITY_NAMES[a]} modifier.`,
        })),
      });
    }
    if (f) values.push({ name: `${dc[1].replace(/^(your|the) /i, '')} save DC`, value: `8 + prof + ${f}` });
  }

  // ---- lists: options to pick, or parts of the feature?
  const eachTime =
    /\b(?:each time|whenever|when) you (?:use|activate|enter|invoke)[^.]*\bchoose\b/i.test(cueText) &&
    !/\b(?:learn|know)\b/i.test(cueText);
  const picking =
    items.length >= 2 &&
    !eachTime &&
    (/\b(?:choose|select|pick|adopt|gain|learn|know)\b[^.]*\b(?:of the following|following[^.]*(?:options?|choice)|(?:options|list|rites|\w+s) (?:below|listed)|of your choice)/i.test(
      cueText,
    ) ||
      /\b(?:following|below)\b[^.]*of your choice|options? (?:of your choice|are (?:presented|listed|detailed)|below)/i.test(
        cueText,
      )) &&
    !/you (?:gain|have) (?:all )?the following (?:benefits|features|effects|traits)/i.test(cueText);
  if (picking) {
    const head = items[0].from > 0 && blocks[items[0].from - 1]?.t === 'h' ? items[0].from - 1 : items[0].from;
    const noun =
      (blocks[head]?.t === 'h' && head < items[0].from
        ? (blocks[head] as { text: string }).text
        : new RegExp(`${PICKS} ([\\w ]+?) of your choice`, 'i').exec(cueText)?.[2]) ?? name;
    const { count } = countFormula(cueText, noun, level, r);
    let options = items.map((x) => toOption(x.name, x.body, r));
    // the feature says what the picked option switches on
    const die = /extra damage equal to your (\w+) die/i.exec(cueText);
    if (die && r.terms.dice[die[1].toLowerCase()])
      options = options.map((o) => {
        const type = new RegExp(`damage is (${DAMAGE})|(${DAMAGE}) damage`, 'i').exec(o.text);
        return type
          ? {
              ...o,
              buffs: [
                {
                  id: o.id,
                  name: o.name,
                  text: o.text,
                  effects: [
                    {
                      type: 'bonus',
                      target: 'damage.weapon',
                      value: damageDie(r.terms.dice[die[1].toLowerCase()], (type[1] ?? type[2]).toLowerCase()),
                    },
                  ],
                },
              ],
            }
          : o;
      });
    choices.push({
      id: setId(noun) === setId(name) ? id : slug(noun),
      label: noun === name ? name : noun[0].toUpperCase() + noun.slice(1),
      kind: 'option',
      count,
      options,
    });
    body = blocks.filter((_, i) => i < head || i > items.at(-1)!.to);
  } else {
    // "You know one blood curse of your choice": the list may be on another page
    const m = new RegExp(`\\b(?:know|learn|gain|choose) ${PICKS} ([\\w' -]{3,40}?) of your choice`, 'i').exec(cueText);
    if (m && !NOT_LISTS.test(m[2])) {
      const have = r.sets.get(setId(m[2]));
      const { count } = countFormula(cueText, m[2], level, r);
      const label = `${m[2]}s`.replace(/ss$/, 's');
      choices.push({
        id: slug(m[2]),
        label: label[0].toUpperCase() + label.slice(1),
        kind: 'option',
        count,
        from: have ?? setId(m[2]),
      });
      if (!have)
        r.notes.push(
          `${name}: you pick from a list of ${label.toLowerCase()} that isn’t on this page. Import that list too, or create it, and it fills in by itself.`,
        );
    }
  }

  const text = bodyText(body);
  const found = inferEffects(name, picking ? strip(text) : text, { ...opts, always });
  r.notes.push(...(picking ? [] : found.notes.filter((n) => !/^Only applies/.test(n))).map((n) => `${name}: ${n}`));
  const resources = found.resources;

  // ---- a state you switch on: "As a bonus action, you transform … While transformed, you gain the following"
  const starts =
    /\b(?:as an? (?:bonus )?action|(?:use|using|take) (?:an?|your) (?:bonus )?action to|you can (?:enter|assume|transform|activate))\b/i.test(
      plain,
    ) && /\b(?:for (?:up to )?(?:1|10|an?|one|ten) (?:minutes?|hours?)|until|lasts?)\b/i.test(plain);
  const lasting =
    /\bwhile (?:you are |you're |you’re )?(?:in |under )?[\w ]+,|for the duration|until (?:it|this|the \w+) ends|while (?:transformed|raging|active)/i.test(
      plain,
    );
  if (!always && !picking && starts && lasting && !buffs.length) {
    const re = formWords(name, plain);
    const form = { id, re };
    const own = inferEffects(name, all, { ...opts, terms: { ...r.terms, forms: [form] } });
    const inList =
      items.length && new RegExp(`(?:while|when|form|gain)[^.]*(?:following|benefits)`, 'i').test(cueText)
        ? inferEffects(name, bodyText(items.flatMap((x) => x.body)), opts).effects
        : [];
    const clean = (e: Effect): Effect => {
      const { when, ...rest } = e as Effect & { when?: string };
      return (when && when !== `active('${id}')` ? { ...rest, when } : rest) as Effect;
    };
    const mine = [...own.effects.filter((e) => 'when' in e && e.when === `active('${id}')`), ...inList].map(clean);
    const uniq = mine.filter((e, i) => mine.findIndex((x) => JSON.stringify(x) === JSON.stringify(e)) === i);
    if (uniq.length) {
      buffs.push({
        id,
        name,
        text: ((x) => x.find((s) => /\baction\b/i.test(s)) ?? x[0] ?? '')(sentencesOf(cueText)).slice(0, 400),
        effects: uniq,
        ...(resources[0]?.id === id ? { uses: id } : {}),
      });
      r.terms.forms.push(form);
      const inBuff = new Set(uniq.map((e) => JSON.stringify(e)));
      found.effects = found.effects.filter((e) => !inBuff.has(JSON.stringify(clean(e))));
    }
  }
  // a later feature adding to such a state: "Your hybrid form also gains the following"
  const adds = r.terms.forms.find(
    (f) =>
      f.id !== id &&
      items.length &&
      new RegExp(`${f.re.source}[^.]*\\b(?:also )?gains?\\b[^.]*(?:following|benefit)`, 'i').test(cueText),
  );
  if (adds) {
    const inList = new Set(
      inferEffects(name, bodyText(items.flatMap((x) => x.body)), opts).effects.map((e) => JSON.stringify(e)),
    );
    found.effects = found.effects.map((e) =>
      inList.has(JSON.stringify(e)) &&
      !('when' in e && e.when) &&
      ['bonus', 'advantage', 'defense', 'set', 'unarmed'].includes(e.type)
        ? ({ ...e, when: `active('${adds.id}')` } as Effect)
        : e,
    );
  }
  effects.push(...found.effects);

  // ---- table columns this feature explains
  for (const c of r.columns) {
    if (
      c.kind === 'known' ||
      c.kind === 'other' ||
      !new RegExp(`\\b${c.name.replace(/s$/i, '').replace(/[^\w ]/g, '.')}`, 'i').test(`${name} ${plain}`)
    )
      continue;
    r.columns = r.columns.filter((x) => x !== c); // the first feature to mention it owns it
    if (c.kind === 'dice') values.push({ name: c.name, value: steps(c.values, true) });
    else
      resources.splice(0, resources.length, {
        id: slug(c.name),
        name: c.name,
        max: steps(c.values),
        reset: /short/i.test(/(short or long|short|long) rest/i.exec(plain)?.[1] ?? 'long') ? 'short' : 'long',
      });
  }

  return withWidening(
    {
      id,
      name,
      level,
      text,
      ...(effects.length ? { effects } : {}),
      ...(resources.length ? { resources } : {}),
      ...(buffs.length ? { buffs } : {}),
      ...(values.length ? { values } : {}),
      ...(choices.length || found.choices.length ? { choices: [...choices, ...found.choices] } : {}),
    },
    r.spellId ?? (() => undefined),
  );
}
