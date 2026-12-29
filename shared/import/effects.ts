/** Finds game effects in rules text: "+1 bonus to AC", "resistance to fire damage", "a number of times equal to…". */
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  type Ability,
  type Choice,
  type Effect,
  type Feature,
  type Resource,
} from '../types.ts';
import { spellTitle } from '../spells.ts';
import { DAMAGE, slug } from '../util.ts';

const ability = (s = '') => ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === s.trim().toLowerCase());
const AB = Object.values(ABILITY_NAMES).join('|');
const TIMES: Record<string, number> = {
  once: 1,
  twice: 2,
  'two times': 2,
  'three times': 3,
  'four times': 4,
  'five times': 5,
  'six times': 6,
};
const skillNames = Object.values(SKILLS)
  .map((s) => s.name)
  .join('|');
const listOf = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[0]);
/** Text describing a temporary or conditional state shouldn't become an always-on effect. */
const CONDITIONAL =
  /\b(while|until|when(ever)?|for 1 (minute|hour)|as an? (bonus )?action|as a reaction|if|during|on your turn|you can use|the target|that creature|each creature|the creature|next|once per)\b/i;

/** What a class calls its own: "Hemocraft modifier", "hemocraft die", "hybrid form". */
export interface Terms {
  /** "hemocraft" → formula for that modifier */
  mods: Record<string, string>;
  /** "hemocraft" → "1d4", "1d6" … by level */
  dice: Record<string, string>;
  /** states that can be switched on */
  forms: { id: string; re: RegExp }[];
}
export const noTerms = (): Terms => ({ mods: {}, dice: {}, forms: [] });
export interface Found {
  effects: Effect[];
  resources: Resource[];
  choices: Choice[];
  notes: string[];
}
export interface InferOptions {
  always?: boolean;
  spellId?: (name: string) => string | undefined;
  terms?: Terms;
}

const WEAPONS =
  'club|dagger|greatclub|handaxe|javelin|light hammer|mace|quarterstaff|sickle|spear|light crossbow|dart|shortbow|sling|battleaxe|flail|glaive|greataxe|greatsword|halberd|lance|longsword|maul|morningstar|pike|rapier|scimitar|shortsword|trident|war pick|warhammer|whip|blowgun|hand crossbow|heavy crossbow|longbow|net';
export const weaponId = (w: string) =>
  slug(w)
    .replace(/^throwing-hammer$/, 'light-hammer')
    .replace(/^(light|hand|heavy)-crossbow$/, 'crossbow-$1');
export const HOW_MANY: Record<string, number> = {
  a: 1,
  an: 1,
  another: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

export const sentencesOf = (text: string) =>
  text
    .replace(/\*\*/g, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^•\s*/, '').trim())
    .filter(Boolean);
/** "Starting at 7th level, your speed…" → "your speed…" */
export const dropLead = (s: string) =>
  s
    .replace(
      /^(?:also |additionally, |in addition, )?(?:(?:starting|beginning) (?:at|when you \w+ this [\w ]+ at)|when you reach|upon reaching|once you reach|when you (?:choose|select|join|adopt|take) this [\w ]+ at|at|by|from) (?:\d+(?:st|nd|rd|th)[- ]level|level \d+)(?: in this class)?,? */i,
      '',
    )
    .replace(/^(?:also|additionally|in addition|further|furthermore),? /i, '');

export const ordinals = (s: string) =>
  [...s.matchAll(/(\d+)(?:st|nd|rd|th)\b|\blevels? (\d+)|, (?:and )?(\d+)(?= in this| \(|[,.]|$)/gi)]
    .map((m) => Number(m[1] ?? m[2] ?? m[3]))
    .filter((n) => n >= 1 && n <= 20);
/** "a +1 bonus … increases to +2 at 11th level and to +3 at 18th level" */
function growth(s: string, start: string, find: RegExp): string {
  const steps = [...s.matchAll(find)]
    .map((m) => [Number(m[2]), m[1].replace('+', '')] as const)
    .filter(([l]) => l > 1 && l <= 20);
  return steps.length ? `step(classLevel, 1,${start}, ${steps.map(([l, v]) => `${l},${v}`).join(', ')})` : start;
}

/** "equal to your Wisdom modifier (minimum of 1)" → "max(1, wis)" */
function amountOf(s: string, terms: Terms): string | undefined {
  const m =
    /equal to (half |twice )?(?:your )?(?:(\d+) \+ your )?([\w' ]+?) (modifier|bonus|level)s?\b(?: \(?(?:with a )?minimum (?:bonus )?of \+?(\d+|once|one)\)?|[^.]*\(minimum (?:bonus )?of \+?(\d+|once|one)\))?/i.exec(
      s,
    );
  if (!m) return undefined;
  const who = m[3]
    .toLowerCase()
    .replace(/^your /, '')
    .trim();
  let f =
    m[4].toLowerCase() === 'bonus'
      ? /proficiency/.test(who)
        ? 'prof'
        : undefined
      : m[4].toLowerCase() === 'level'
        ? 'classLevel'
        : (ability(who) ?? terms.mods[who] ?? (/spellcasting ability/.test(who) ? undefined : undefined));
  if (!f) return undefined;
  if (m[1]) f = /half/i.test(m[1]) ? `floor(${f} / 2)` : `2 * ${/^\w+$/.test(f) ? f : `(${f})`}`;
  if (m[2]) f = `${m[2]} + ${f}`;
  const min = m[5] ?? m[6];
  return min ? `max(${/on/i.test(min) ? 1 : min}, ${f})` : f;
}

/** Conditions the engine can check, taken out of the sentence. */
function condition(s: string, terms: Terms): { when?: string; rest: string } {
  const cut = (re: RegExp, when: string) => (re.test(s) ? { when, rest: s.replace(re, ' ').trim() } : null);
  for (const f of terms.forms) {
    const re = new RegExp(
      `\\b(?:while|when|if|for the duration)(?: you(?:'re|’re| are)?)?(?: in)?(?: your)?[^,.]{0,30}?${f.re.source}\\w*(?: form)?,?`,
      'i',
    );
    if (re.test(s)) return { when: `active('${f.id}')`, rest: s.replace(re, ' ').trim() };
  }
  return (
    cut(
      /while (?:you are|you're|you’re)?\s?(?:not wearing|wearing no) (?:any )?armor (?:and|or) (?:not )?(?:using|wielding|carrying) (?:a|no) shield,?/i,
      "armor == 'none' and not shield",
    ) ??
    cut(
      /while (?:you are|you're|you’re)?\s?(?:not wearing heavy armor),?|(?:if|while) you (?:aren't|aren’t|are not) wearing heavy armor,?/i,
      "armor != 'heavy'",
    ) ??
    cut(
      /(?:while|if) (?:you are|you're|you’re|you aren't|you aren’t)?\s?(?:not wearing|wearing no|wearing) (?:any )?armor(?=,| you|\.)(?<!you're wearing armor|you are wearing armor|while wearing armor|you’re wearing armor),?/i,
      "armor == 'none'",
    ) ??
    cut(/while (?:you are|you're|you’re)?\s?wearing (?:any |light, medium, or heavy )?armor,?/i, "armor != 'none'") ??
    cut(/while (?:you are|you're|you’re)?\s?(?:wielding|holding|using|carrying) a shield,?/i, 'shield') ?? { rest: s }
  );
}

const weaponTag = (s: string) =>
  /unarmed strikes?/i.test(s)
    ? '.unarmed'
    : /ranged/i.test(s)
      ? '.ranged'
      : /melee/i.test(s)
        ? '.melee'
        : /\bweapon/i.test(s)
          ? '.weapon'
          : '';
/** What "a bonus to …" adds to. */
function targetsOf(clause: string): string[] {
  const out: string[] = [];
  const saves = ABILITIES.filter((a) => new RegExp(`\\b${ABILITY_NAMES[a]}\\b(?![^,]*\\bchecks)`, 'i').test(clause));
  if (/\b(AC|armor class)\b/i.test(clause)) out.push('ac');
  if (/saving throws/i.test(clause) && !/against/i.test(clause))
    out.push(...(saves.length ? saves.map((a) => `save.${a}`) : ['save']));
  if (/spell attack/i.test(clause)) out.push('spell-attack');
  else if (/\battack(?:s| rolls?| and damage)/i.test(clause)) out.push(`attack${weaponTag(clause)}`);
  if (/damage rolls?|\bdamage\b(?! type)/i.test(clause) && !/spell/i.test(clause))
    out.push(`damage${weaponTag(clause)}`);
  if (/spell save DC/i.test(clause)) out.push('spell-dc');
  if (/initiative/i.test(clause)) out.push('initiative');
  if (/ability checks/i.test(clause) && !/initiative/i.test(clause)) out.push('check');
  else if (/\bchecks\b/i.test(clause)) {
    const sk = listOf(clause, new RegExp(`\\b(${skillNames})\\b`, 'gi'));
    out.push(...(sk.length ? sk.map((x) => `skill.${slug(x)}`) : saves.map((a) => `check.${a}`)));
  }
  return out;
}

/** Picks the text offers: "two skills of your choice", "one cantrip of your choice from the wizard spell list". */
function inferChoices(name: string, text: string): Choice[] {
  const out: Choice[] = [];
  const id = slug(name);
  const n = (s: string) => String(HOW_MANY[s.toLowerCase()] ?? 1);
  let m =
    /\b(?:learn|know|gain|choose) (?:one|two|three) ?(?:extra |additional )?cantrips?[^.]*?\b(bard|cleric|druid|sorcerer|warlock|wizard|artificer) (?:spell )?(?:list|cantrip)/i.exec(
      text,
    ) ??
    /\b(?:one|two|three) (bard|cleric|druid|sorcerer|warlock|wizard|artificer) cantrips? of your choice/i.exec(text);
  if (m)
    out.push({
      id: `${id}-cantrip`,
      label: `${name}: cantrip`,
      kind: 'spell',
      count: n(/\b(one|two|three)\b/i.exec(m[0])![1]),
      from: [m[1].toLowerCase()],
      spellLevel: 0,
    });
  m = /\bproficien\w+ (?:in|with) (one|two|three|four) (?:other |additional )?skills? of your choice/i.exec(text);
  if (m) out.push({ id: `${id}-skill`, label: `${name}: skills`, kind: 'skill', count: n(m[1]) });
  else if (
    (m = new RegExp(
      `proficien\\w+ (?:in|with) (one|two|your choice of (?:one|two)|either)[^.]*?((?:(?:${skillNames})(?:, or |, and |, | or | and )?){2,})`,
      'i',
    ).exec(text))
  )
    out.push({
      id: `${id}-skill`,
      label: `${name}: skill`,
      kind: 'skill',
      count: /two/i.test(m[1]) ? '2' : '1',
      from: listOf(m[2], new RegExp(skillNames, 'gi')).map(slug),
    });
  m =
    /\b(one|two) (?:extra |additional |other )?languages? of your choice/i.exec(text) ??
    /\b(one) extra language\b/i.exec(text);
  if (m) out.push({ id: `${id}-language`, label: `${name}: language`, kind: 'language', count: n(m[1]) });
  m =
    /proficien\w+ (?:in|with) (one|two) (?:type of )?(artisan['’]s tools|musical instruments?|gaming sets?|tools?) of your choice/i.exec(
      text,
    );
  if (m) out.push({ id: `${id}-tool`, label: `${name}: tool`, kind: 'tool', count: n(m[1]) });
  m =
    /choose (one|two) (?:more )?(?:of your )?skill proficienc[^.]*\. your proficiency bonus is doubled/i.exec(text) ??
    /gain expertise in (one|two) of your skill/i.exec(text);
  if (m) out.push({ id: `${id}-expertise`, label: `${name}: expertise`, kind: 'expertise', count: n(m[1]) });
  return out;
}

/** Limited uses: how many, how they grow, and which rest brings them back. */
function inferResources(name: string, sentences: string[], text: string, terms: Terms): Resource[] {
  const all = sentences.join(' ');
  const restIn = (s: string) => /(short(?:,? or long)? rest|short or long rest|long rest|\bdawn\b)/i.exec(s)?.[1];
  const id = slug(name);
  for (const [i, s] of sentences.entries()) {
    // "You can use your Hybrid Transformation feature twice": raises another feature's uses
    const other =
      /use (?:your |the )?([A-Z][\w'’]+(?: (?:of|the|[A-Z][\w'’]+))*) (?:feature )?(?:(twice|three times|four times)|an unlimited number of times)/.exec(
        s,
      );
    if (other && slug(other[1]) !== id)
      return [
        {
          id: slug(other[1]),
          name: other[1],
          max: other[2] ? String(TIMES[other[2].toLowerCase()]) : '99',
          reset: /short/i.test(restIn(sentences.slice(i).join(' ')) ?? 'short') ? 'short' : 'long',
        },
      ];
    const rest = restIn(sentences.slice(i).join(' '));
    if (!rest) continue;
    const reset = /short/i.test(rest) ? ('short' as const) : ('long' as const);
    if (/number of times equal to/i.test(s)) {
      const n = amountOf(s, terms);
      if (n) return [{ id, name, max: /^max|prof/.test(n) ? n : `max(1, ${n})`, reset }];
    }
    if (
      (/(?:can't|cannot|can’t) (?:use|do so|cast|be used)[^.]*again until|(?:once|twice|three times)\b[^.]*\b(?:between|per|before you|and you regain)[^.]*rest|must finish an? [^.]*rest (?:before|to)|once[^.]*(?:until you|before you must) finish/i.test(
        s,
      ) &&
        !/once per turn/i.test(s)) ||
      (/\b(?:use (?:this|it)|do (?:so|this))\b[^.]*\b(?:once|twice|(?:two|three|four|five|six) times)\b/i.test(s) &&
        /\bregain\b[^.]*\b(?:uses?|ability|feature)\b[^.]*\brest/i.test(sentences.slice(i, i + 4).join(' ')))
    ) {
      const first =
        /\b(once|twice|two times|three times|four times)\b(?![^.,;]*?\b(?:starting )?at \d+(?:st|nd|rd|th))/i
          .exec(s.replace(/^once (?:you use|used|you have)/i, ''))?.[1]
          .toLowerCase() ?? 'once';
      const steps = [
        ...all.matchAll(
          /\b(once|twice|two times|three times|four times|five times|six times)\b[^.;]*?\b(?:at|reach) (\d+)(?:st|nd|rd|th)/gi,
        ),
      ]
        .map((m) => [Number(m[2]), TIMES[m[1].toLowerCase()]])
        .filter(([l]) => l <= 20);
      const extra = steps.length
        ? []
        : [...text.matchAll(/(?:additional|extra) use[^.]*?((?:\d+(?:st|nd|rd|th)[^.]*?)+)(?:\.|$)/gi)]
            .flatMap((m) => ordinals(m[1]))
            .map((l, k) => [l, TIMES[first] + k + 1]);
      const grown = [...steps, ...extra];
      return [
        {
          id,
          name,
          max: grown.length
            ? `step(classLevel, 1,${TIMES[first]}, ${grown.map((x) => x.join(',')).join(', ')})`
            : String(TIMES[first]),
          reset,
        },
      ];
    }
  }
  return [];
}

export function inferEffects(name: string, text: string, opts: InferOptions = {}): Found {
  const terms = opts.terms ?? noTerms();
  const effects: Effect[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  // "This bonus increases to +2 at 11th level" belongs to the sentence before it
  const sentences = sentencesOf(text).reduce<string[]>(
    (a, s) =>
      /^this (?:bonus|damage|die|amount|speed|reduction) (?:increases|becomes)/i.test(s) && a.length
        ? [...a.slice(0, -1), `${a.at(-1)} ${s}`]
        : [...a, s],
    [],
  );
  for (const whole of sentences) {
    const { when, rest: s } = condition(dropLead(whole), terms);
    const add = (e: Effect) => {
      const x =
        when && !['proficiency', 'ability', 'sense', 'attacks', 'crit'].includes(e.type)
          ? ({ ...e, when } as Effect)
          : e;
      const k = JSON.stringify(x);
      if (!seen.has(k)) {
        seen.add(k);
        effects.push(x);
      }
    };
    const cond = !opts.always && CONDITIONAL.test(s);
    const before = effects.length;
    let m: RegExpExecArray | null;
    // proficiencies hold however the sentence is phrased
    if (
      (m = /(?:gain|have|you are|you're|you become) (?:proficien\w+)(?: (?:with|in))? (.+)/i.exec(s)) &&
      !/choice|choose|double/i.test(m[1])
    ) {
      const rest = m[1];
      for (const x of listOf(rest, new RegExp(`\\b(${skillNames})\\b(?! saving)`, 'gi')))
        add({ type: 'proficiency', kind: 'skill', value: slug(x) });
      if (/saving throws?/i.test(rest))
        for (const a of ABILITIES)
          if (new RegExp(`\\b${ABILITY_NAMES[a]}\\b`, 'i').test(rest))
            add({ type: 'proficiency', kind: 'save', value: a });
      for (const [re, v] of [
        [/light armor|light(?:,| and) (?:medium|heavy)/i, 'light'],
        [/medium armor|medium(?:,| and) heavy/i, 'medium'],
        [/heavy armor/i, 'heavy'],
        [/shields?/i, 'shield'],
      ] as const)
        if (re.test(rest)) add({ type: 'proficiency', kind: 'armor', value: v });
      if (!/type of|one /i.test(rest))
        for (const w of listOf(rest.toLowerCase(), new RegExp(`\\b(${WEAPONS})(?=s?\\b)`, 'g')))
          add({ type: 'proficiency', kind: 'weapon', value: weaponId(w) });
      for (const [re, v] of [
        [/martial weapons/i, 'martial'],
        [/simple weapons/i, 'simple'],
      ] as const)
        if (re.test(rest)) add({ type: 'proficiency', kind: 'weapon', value: v });
      for (const t of listOf(
        rest,
        /\b[A-Z]?[\w]+['’]s (?:tools|supplies|utensils)|\b(?:disguise|forgery|herbalism) kit|poisoner['’]s kit/gi,
      ))
        add({ type: 'proficiency', kind: 'tool', value: t.replace('’', "'") });
    }
    if (
      (/\bdarkvision\b/i.test(s) || /^(superior )?darkvision/i.test(name)) &&
      (m = /(?:radius|range) of (\d+) f|within (\d+) f|(\d+)[- ]f(?:ee|oo)t/i.exec(s))
    )
      add({ type: 'sense', name: 'Darkvision', range: Number(m[1] ?? m[2] ?? m[3]) });
    else if ((m = /\b(blindsight|tremorsense|truesight)\b.*?(\d+) f/i.exec(s)) && !cond)
      add({ type: 'sense', name: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), range: Number(m[2]) });
    if ((m = new RegExp(`(?:increase your|your) (${AB}) score(?: increases)? by (\\d)`, 'i').exec(s)))
      add({ type: 'ability', ability: ability(m[1])!, value: Number(m[2]) });
    if ((m = /you (?:learn|know) the (.+?) (cantrip|spell)/i.exec(s)) && !/level|chosen|following|same/i.test(m[1])) {
      const id = opts.spellId ? opts.spellId(m[1]) : slug(m[1]);
      if (id) add({ type: 'spell', spell: id });
      else notes.push(`Mentions the spell "${m[1]}", which isn't in your library.`);
    }
    if ((m = /you can (?:attack|make) (twice|two attacks|three times)[^.]*attack action/i.exec(s)))
      add({ type: 'attacks', count: /three/.test(m[1]) ? '3' : '2' });
    if ((m = /critical hit on a roll of (\d+)/i.exec(s))) add({ type: 'crit', range: Number(m[1]) });
    if (
      (m =
        /your (?:AC|armor class) (?:equals|is|becomes) (\d+) \+ your (\w+) modifier(?: \+ your (\w+) modifier)?/i.exec(
          s,
        )) &&
      ability(m[2])
    )
      add({
        type: 'ac',
        formula: [m[1], ability(m[2]), m[3] && ability(m[3])].filter(Boolean).join(' + '),
        ...(/shield/i.test(whole) &&
        /not (?:using|wielding|carrying)|or (?:using|wielding|carrying)|no shield/i.test(whole) &&
        !/still|can use a shield/i.test(text)
          ? { shield: false }
          : {}),
      });
    if (/initiative/i.test(s) && (m = new RegExp(`add your (${AB}) modifier`, 'i').exec(s)))
      add({ type: 'bonus', target: 'initiative', value: `max(0, ${ability(m[1])})` });
    if (/hit point maximum increases by (?:1|an additional 1)/i.test(s) && /level/i.test(text))
      add({ type: 'bonus', target: 'hp', value: 'level' });
    if (/unarmed strikes?/i.test(s) && (m = /deals? (?:\w+ )*?1d(\d+)/i.exec(s)))
      add({
        type: 'unarmed',
        die: growth(s, m[1], /to 1d(\d+) at (\d+)/gi),
        ...(/dexterity instead of strength/i.test(text) ? { dex: true, unarmedOnly: true } : {}),
      });

    if (cond) {
      if (effects.length === before && /[+]\d|resistance to|advantage on|speed increases|bonus to/i.test(s))
        notes.push(`Only applies sometimes, so not applied automatically: "${whole.slice(0, 140)}"`);
      continue;
    }
    const size = (from: string) => growth(whole, from, /to \+?(\d+) at (?:level )?(\d+)/gi);
    // several bonuses in one sentence: "speed increases by 5 feet, and you have a bonus to … equal to …"
    for (const b of s.matchAll(/(?:\+(\d+)|\ba) bonus to (.+?)(?=, and (?:you|your)|\. |\.?$)/gi)) {
      const value = b[1] ? size(b[1]) : amountOf(b[2], terms);
      if (value)
        for (const target of targetsOf(b[2].replace(/equal to.*$/i, ''))) add({ type: 'bonus', target, value });
    }
    if ((m = /(?:AC|armor class) increases by (\d)/i.exec(s))) add({ type: 'bonus', target: 'ac', value: m[1] });
    if (
      (m = /(?:gain a )?bonus to (?:your )?initiative[^.]*equal to/i.exec(s)) &&
      !effects.some((e) => e.type === 'bonus' && e.target === 'initiative')
    ) {
      const v = amountOf(s, terms);
      if (v) add({ type: 'bonus', target: 'initiative', value: v });
    }
    if ((m = /(?:walking )?speed increases by (\d+)/i.exec(s))) add({ type: 'bonus', target: 'speed', value: m[1] });
    if ((m = /(flying|swimming|climbing|fly|swim|climb) speed (?:of (\d+)|equal to)/i.exec(s)))
      add({ type: 'set', target: `speed.${m[1].toLowerCase().replace(/ming$|ing$/, '')}`, value: m[2] ?? 'speed' });
    if (
      !/\bignores?\b/i.test(s) &&
      (m = new RegExp(
        `(resistance|immunity|immune) to ((?:(?:${DAMAGE})(?:, and |, or |, | and | or | )?)+)damage`,
        'i',
      ).exec(s))
    )
      for (const d of listOf(m[2].toLowerCase(), new RegExp(DAMAGE, 'g')))
        add({
          type: 'defense',
          kind: /^imm/i.test(m[1]) ? 'immunity' : 'resistance',
          value: `${d}${/nonmagical/i.test(s) ? ' (nonmagical)' : ''}`,
        });
    if (
      (m =
        /(?:can't|can’t|cannot) be (charmed|frightened|poisoned|paralyzed|stunned|petrified)|immune to being (charmed|frightened|poisoned)/i.exec(
          s,
        ))
    )
      add({ type: 'defense', kind: 'condition', value: (m[1] ?? m[2]).toLowerCase() });
    for (const a of s.matchAll(/(dis)?advantage on ((?:(?!(?:dis)?advantage).)+)/gi)) {
      const on = a[2];
      const dis = a[1] ? { dis: true } : {};
      if (
        /^(?:the|that|its|their|any|all) (?:next|saving throw for)/i.test(on) ||
        /against you\b/i.test(on) ||
        /\b(?:they|creatures?|enemies|foes|attackers?|others?) (?:have|has)\s+(?:dis)?advantage/i.test(
          s.slice(0, (a.index ?? 0) + a[0].length),
        )
      )
        continue;
      const against = /against ([^.]+?)(?=,? and (?:you|they|on|spell attack)|\.|$)/i.exec(on)?.[1];
      const only =
        /(that rely on|made to|that use|to maintain|made against|related to|to (?:track|recall|avoid|resist|end|find|identify|detect|escape|influence|interact|hide|notice|spot|discern|move))[^.]*/i.exec(
          on,
        )?.[0];
      const note = against ? { note: `against ${against.trim()}` } : only ? { note: only.trim() } : {};
      const checks = on.replace(/\([^)]*\)/g, '');
      if (/saving throws?/i.test(on)) {
        const as = ABILITIES.filter((x) => new RegExp(`${ABILITY_NAMES[x]}(?! checks)`, 'i').test(on));
        (as.length ? as.map((x) => `save.${x}`) : ['save']).forEach((x) =>
          add({ type: 'advantage', on: x, ...dis, ...note }),
        );
      }
      if (/attack rolls/i.test(on)) add({ type: 'advantage', on: 'attack', ...dis, ...note });
      if (/initiative/i.test(on)) add({ type: 'advantage', on: 'initiative', ...dis });
      else if (/checks?/i.test(on)) {
        const sk = listOf(on, new RegExp(`\\b(${skillNames})\\b`, 'gi'));
        if (sk.length) sk.forEach((x) => add({ type: 'advantage', on: `skill.${slug(x)}`, ...dis, ...note }));
        else
          ABILITIES.filter((x) => new RegExp(`${ABILITY_NAMES[x]}(?:[\\w, ]*) checks`, 'i').test(checks)).forEach((x) =>
            add({ type: 'advantage', on: `check.${x}`, ...dis, ...note }),
          );
      }
    }
  }
  return {
    effects,
    resources: inferResources(name, sentences.map(dropLead), text, terms),
    choices: inferChoices(name, text.replace(/\*\*/g, '')),
    notes,
  };
}

export function withInferred<T extends Pick<Feature, 'name' | 'text' | 'effects' | 'resources' | 'choices'>>(
  f: T,
  opts?: InferOptions,
): { feature: T; notes: string[] } {
  const found = inferEffects(f.name, f.text, opts);
  return {
    feature: {
      ...f,
      ...(found.effects.length ? { effects: found.effects } : {}),
      ...(found.resources.length ? { resources: found.resources } : {}),
      ...(found.choices.length ? { choices: found.choices } : {}),
    },
    notes: found.notes,
  };
}

const ABILITY_LABEL = (a: string) => ABILITY_NAMES[a as Ability] ?? a;
const TARGETS: Record<string, string> = {
  ac: 'AC',
  hp: 'maximum HP',
  speed: 'speed',
  initiative: 'initiative',
  save: 'all saving throws',
  check: 'all ability checks',
  attack: 'attack rolls',
  damage: 'damage',
  'spell-dc': 'spell save DC',
  'spell-attack': 'spell attacks',
  'passive-perception': 'passive Perception',
  attunement: 'the number of magic items attuned at once',
  skill: 'all skills',
  death: 'death saves',
  'damage.this': 'damage with this weapon',
  'attack.this': 'attacks with this weapon',
};
const targetName = (t: string) =>
  TARGETS[t] ??
  t
    .replace(/^save\.(\w+)/, (_, a) => `${ABILITY_LABEL(a)} saves`)
    .replace(/^check\.(\w+)/, (_, a) => `${ABILITY_LABEL(a)} checks`)
    .replace(/^score\.(\w+)/, (_, a) => ABILITY_LABEL(a))
    .replace(/^skill\.(.+)/, (_, s) => SKILLS[s]?.name ?? s)
    .replace(/^speed\.(\w+)/, '$1 speed')
    .replace(
      /^(attack|damage)\.(.+)/,
      (_, k, w) =>
        `${k} with ${ABILITY_NAMES[w as Ability] ? `${ABILITY_NAMES[w as Ability]}-based attacks` : w === 'onehanded' ? 'one-handed melee weapons' : w === 'unarmed' ? 'unarmed strikes' : `${w.replace(/-/g, ' ')} attacks`}`,
    );

/** A formula as people would say it: "step(classLevel, 1,1, 11,2)" → "1, then 2 from level 11". */
export function describeFormula(f: string): string {
  const m = /^step\(classLevel, ([^()]+)\)$/.exec(f.trim());
  if (m) {
    const p = m[1].split(',').map((x) => x.trim().replace(/'/g, ''));
    const pairs = Array.from({ length: Math.floor(p.length / 2) }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
    return pairs
      .map(([l, v], i) => (i || l !== '1' ? `${v === '99' ? 'unlimited' : v} from level ${l}` : v))
      .join(', ');
  }
  if (f === '99') return 'unlimited';
  const words: Record<string, string> = {
    prof: 'proficiency bonus',
    classLevel: 'class level',
    level: 'level',
    ...Object.fromEntries(ABILITIES.map((a) => [a, `${ABILITY_NAMES[a]} modifier`])),
  };
  const alt = /if\(has\('[\w-]+'\), (\w+), (\w+)\)/.exec(f);
  if (alt)
    return describeFormula(f.replace(alt[0], 'ALT')).replace(
      'ALT',
      `${describeFormula(alt[2])} or ${describeFormula(alt[1])}`,
    );
  const w = /^max\((\d+), (.+)\)$/.exec(f);
  if (w && !/[(]/.test(w[2])) return `${describeFormula(w[2])} (at least ${w[1]})`;
  return /[()]/.test(f) ? f : f.replace(/'/g, '').replace(/\b[a-zA-Z]+\b/g, (x) => words[x] ?? x);
}
const describeWhen = (w: string) =>
  w
    .replace(/active\('([\w-]+)'\)/g, (_, x) => `while ${x.replace(/-/g, ' ')} is on`)
    .replace(/armor == 'none' and not shield/, 'without armor or shield')
    .replace(/armor == 'none'/, 'without armor')
    .replace(/armor != 'none'/, 'in armor')
    .replace(/armor != 'heavy'/, 'not in heavy armor')
    .replace(/classLevel >= (\d+)/, 'from class level $1')
    .replace(/^shield$/, 'with a shield');

/** One effect in plain words, for the review screen and the editor. */
export function describeEffect(e: Effect): string {
  const when = 'when' in e && e.when ? ` (${describeWhen(e.when)})` : '';
  switch (e.type) {
    case 'bonus': {
      const v = describeFormula(e.value);
      return `${/^-/.test(v) ? '' : '+'}${v} to ${targetName(e.target)}${when}`;
    }
    case 'set':
      return `${targetName(e.target)} becomes ${describeFormula(e.value)}${when}`;
    case 'ac':
      return `AC can be ${describeFormula(e.formula)}${e.shield === false ? ' (no shield)' : ''}${when}`;
    case 'ability':
      return `+${e.value} ${ABILITY_LABEL(e.ability)}`;
    case 'proficiency':
      return `${e.level === 'expertise' ? 'Expertise' : e.level === 'half' ? 'Half proficiency' : 'Proficiency'}: ${e.kind === 'save' ? `${ABILITY_LABEL(e.value)} saves` : e.kind === 'skill' ? (SKILLS[e.value]?.name ?? 'all skills') : e.kind === 'armor' ? (e.value === 'shield' ? 'shields' : `${e.value} armor`) : e.kind === 'weapon' ? (/simple|martial/.test(e.value) ? `${e.value} weapons` : e.value.replace(/-/g, ' ')) : e.value}`;
    case 'spell':
      return `Always has ${e.spell.replace(/-/g, ' ')}${e.note ? ` (${e.note})` : ''}${when}`;
    case 'spell-list':
      return `Can also pick ${[...(e.lists ?? []).map((l) => `any ${l} spell`), ...(e.spells ?? []).map(spellTitle)].join(', ')}${when}`;
    case 'sense':
      return `${e.name} ${e.range} ft`;
    case 'defense':
      return `${e.kind === 'condition' ? 'Can’t be' : e.kind === 'immunity' ? 'Immune to' : e.kind === 'resistance' ? 'Resists' : 'Vulnerable to'} ${e.value}${when}`;
    case 'advantage':
      return `${e.dis ? 'Disadvantage' : 'Advantage'} on ${targetName(e.on)}${e.note ? ` ${e.note}` : ''}${when}`;
    case 'attacks':
      return `${describeFormula(e.count)} attacks per action`;
    case 'crit':
      return `Critical hits on ${e.range}–20`;
    case 'unarmed':
      return `Unarmed strikes deal ${describeFormula(e.die).replace(/^\d+|(?<=, )\d+/g, '1d$&')}${e.dex ? ' and can use Dexterity' : ''}${when}`;
    case 'weapon':
      return `A weapon of its own: ${e.name}, ${describeFormula(e.die).replace(/^\d+|(?<=, )\d+/g, '1d$&')} ${e.damage}${e.range ? `, ${e.range}` : ''}${when}`;
  }
}
