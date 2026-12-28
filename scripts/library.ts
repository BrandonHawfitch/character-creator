/**
 * Applies plain text files to a pack: full descriptions, and the rules to go with them, for entries whose
 * source only had a short note. `private/library/<edition>/*.txt` is read by the exporter.
 *
 *   @entry-id {"size":"Small"}       an entry; the file's name says which list (species.txt, feats.txt, …)
 *   @@option-set-id [Name]           an option set; its options follow as :option-id
 *   @+new-id {…}                    an entry nobody has yet, with its fields
 *   @=built-in-id                    a copy of a built-in entry, to change
 *   ~ Old -> New                     a name to change everywhere; ~ "Old" -> New only where it stands alone
 *   :about                           the entry's own description; :higher is what a spell gains from higher slots
 *   :1-1 [New name] {"level":3}      its feature <entry-id>-1-1, or an option anywhere inside it
 *   :+new-id@3 [Name]                a feature it doesn't have yet, gained at level 3
 *   :1-2 -                           leaves the feature out
 * The lines after that are the text. Lines that begin with ! or % are rules: see DIRECTIVES and MACROS.
 */
import { ARTISAN_TOOLS, INSTRUMENTS, TOOLS } from '../shared/engine.ts';
import { ABILITIES, ABILITY_NAMES, type Ability, type Choice, type Effect, type Option } from '../shared/types.ts';
import { slug } from '../shared/util.ts';
import { gearFromWords } from '../shared/import/gear.ts';
import type { Background, Pack, Resource } from '../shared/types.ts';

// the texts reach into every kind of entry
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const copy = <T>(x: T): T => structuredClone(x);
const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const andList = (a: string[]) => (a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const GAMING = TOOLS.filter((t) => /set$/i.test(t) && /dice|card|chess|ante/i.test(t));
const COUNT = ['no', 'one', 'two', 'three', 'four'];

interface Ctx {
  pack: Pack;
  builtin: Pack;
  spellName: (id: string) => string;
  problem: (s: string) => void;
}

const upsert = (rows: Any[] | undefined, x: Any) => [...(rows ?? []).filter((r) => r.id !== x.id), x];

/** "res.fire; once.misty-step(int)@3; bonus.ac=1?weapons > 1" */
function readEffects(line: string, owner: Any, ctx: Ctx) {
  const effects: Effect[] = [];
  const resources: Resource[] = [];
  for (const raw of line.split(';').map((s) => s.trim())) {
    if (!raw || raw === 'none') continue;
    const [body, cond] = raw.split('?').map((s) => s.trim());
    const m = /^([a-z]+)\.?([^@(=]*)(?:\(([^)]*)\))?(?:=(.+?))?(?:@(\d+))?$/.exec(body);
    if (!m) {
      ctx.problem(`can't read the rule "${raw}"`);
      continue;
    }
    const [, kind, what, inside, value, level] = m;
    const when = [level && `level >= ${level}`, cond].filter(Boolean).join(' and ');
    const w = when ? { when } : {};
    const prof = (k: string, v: string) => effects.push({ type: 'proficiency', kind: k, value: v } as Effect);
    switch (kind) {
      case 'dv':
        effects.push({ type: 'sense', name: 'Darkvision', range: Number(what || 60) });
        break;
      case 'res':
        effects.push({ type: 'defense', kind: 'resistance', value: what, ...w });
        break;
      case 'imm':
        effects.push({ type: 'defense', kind: 'immunity', value: what, ...w });
        break;
      case 'cond':
        effects.push({ type: 'defense', kind: 'condition', value: what, ...w });
        break;
      case 'skill':
      case 'weapon':
      case 'armor':
      case 'tool':
      case 'language':
        prof(kind, what);
        break;
      case 'ability':
        effects.push({ type: 'ability', ability: what as Ability, value: 1 });
        break;
      case 'adv':
        effects.push({ type: 'advantage', on: what, ...(inside ? { note: inside } : {}), ...w });
        break;
      case 'ac':
        effects.push({ type: 'ac', formula: what.trim(), when: cond ?? "armor == 'none'" });
        break;
      case 'unarmed':
        effects.push({ type: 'unarmed', die: what, ...w });
        break;
      case 'fly':
        effects.push({
          type: 'set',
          target: 'speed.fly',
          value: what,
          when: cond ?? "armor != 'medium' and armor != 'heavy'",
        });
        break;
      case 'set':
        effects.push({ type: 'set', target: what, value: value!, ...w });
        break;
      case 'bonus':
        effects.push({
          type: 'bonus',
          target: what,
          value: /^\d+d\d+$/.test(value!) ? `'${value}'` : value!,
          ...w,
        });
        break;
      case 'list':
        effects.push({ type: 'spell-list', spells: what.split(' '), ...w });
        break;
      case 'spell':
      case 'once':
      case 'short':
        effects.push({ type: 'spell', spell: what, ...(inside ? { ability: inside as Ability } : {}), ...w });
        if (kind !== 'spell')
          resources.push({
            id: `${owner.id}-${what}`,
            name: ctx.spellName(what),
            max: level ? `step(level, 1,0, ${level},1)` : '1',
            reset: kind === 'once' ? 'long' : 'short',
          });
        break;
      default:
        ctx.problem(`unknown rule "${raw}"`);
    }
  }
  return { effects, resources };
}

/** "1: alarm, jump; 2: …" as a table and an effect. */
function spellLists(line: string, ctx: Ctx) {
  const rows = line.split(';').map((r) => {
    const [n, names] = r.split(':');
    return { level: Number(n), ids: list(names) };
  });
  const nth = (n: number) => (n === 0 ? 'Cantrip' : `${n}${['', 'st', 'nd', 'rd'][n] ?? 'th'}`);
  return {
    table: [
      'Spell level | Spells',
      ...rows.map((r) => `${nth(r.level)} | ${r.ids.map((x) => ctx.spellName(x)).join(', ')}`),
    ],
    effect: { type: 'spell-list', spells: rows.flatMap((r) => r.ids) } as Effect,
  };
}

const DRAGONS: Record<string, [string, string][]> = {
  chromatic: [
    ['Black', 'acid'],
    ['Blue', 'lightning'],
    ['Green', 'poison'],
    ['Red', 'fire'],
    ['White', 'cold'],
  ],
  gem: [
    ['Amethyst', 'force'],
    ['Crystal', 'radiant'],
    ['Emerald', 'psychic'],
    ['Sapphire', 'thunder'],
    ['Topaz', 'necrotic'],
  ],
  metallic: [
    ['Brass', 'fire'],
    ['Bronze', 'lightning'],
    ['Copper', 'acid'],
    ['Gold', 'fire'],
    ['Silver', 'cold'],
  ],
};
/** The breath of each dragon in the older rules. */
const BREATH: Record<string, string> = {
  Black: 'a 5 by 30 ft. line (Dexterity save)',
  Blue: 'a 5 by 30 ft. line (Dexterity save)',
  Brass: 'a 5 by 30 ft. line (Dexterity save)',
  Bronze: 'a 5 by 30 ft. line (Dexterity save)',
  Copper: 'a 5 by 30 ft. line (Dexterity save)',
  Gold: 'a 15 ft. cone (Dexterity save)',
  Green: 'a 15 ft. cone (Constitution save)',
  Red: 'a 15 ft. cone (Dexterity save)',
  Silver: 'a 15 ft. cone (Constitution save)',
  White: 'a 15 ft. cone (Constitution save)',
};

/** Whole traits that many species share. They return a feature for the entry. */
const MACROS: Record<string, (e: Any, rest: string, ctx: Ctx) => void> = {
  dv(e, rest) {
    const n = Number(rest || 60);
    add(e, 'darkvision', 'Darkvision', {
      text: `You can see in dim light within ${n} feet as if it were bright light, and in darkness as if it were dim light. In darkness you see only shades of gray.`,
      effects: [{ type: 'sense', name: 'Darkvision', range: n }],
    });
  },
  scores(e) {
    e.abilities = {};
    if (e.speciesId) e.replacesAbilities = true;
    add(
      e,
      'ability-scores',
      'Ability Score Increase',
      {
        text: 'Increase one ability score by 2 and a different one by 1, or increase three different scores by 1.',
        choices: [
          {
            id: 'abilities',
            label: 'Ability score increases',
            kind: 'ability',
            count: '3',
            repeat: true,
            text: 'Place three points. No ability can take more than two.',
          },
        ],
      },
      true,
    );
  },
  language(e) {
    const text = 'You can speak, read and write Common and one other language that you and your DM agree on.';
    const f = e.features.find((x: Any) => x.id === `${e.id}-choices`);
    if (f) Object.assign(f, { name: 'Extra Language', text });
    else
      add(e, 'choices', 'Extra Language', {
        text,
        choices: [{ id: 'language-0', label: 'Extra language', kind: 'language', count: '1' }],
      });
    e.languages = e.languages?.length ? e.languages : ['Common'];
  },
  ancestry(e, rest) {
    const old = rest === 'none';
    const kinds = old
      ? [...DRAGONS.chromatic, ...DRAGONS.metallic].sort((a, b) => (a[0] < b[0] ? -1 : 1))
      : DRAGONS[rest];
    add(e, 'ancestry', old ? 'Draconic Ancestry' : `${rest[0].toUpperCase()}${rest.slice(1)} Ancestry`, {
      text: old
        ? 'Choose the kind of dragon you’re descended from. It decides the damage type, area and saving throw of your breath weapon.'
        : 'Choose the kind of dragon you’re descended from. It decides the damage type of your breath weapon, and you have resistance to that type.',
      choices: [
        {
          id: 'ancestry',
          label: 'Draconic ancestry',
          kind: 'option',
          count: '1',
          options: kinds.map(([name, type]) => ({
            id: slug(name),
            name,
            text: old ? `Breath weapon: ${type} damage in ${BREATH[name]}.` : `Breath weapon and resistance: ${type}.`,
            ...(old ? {} : { effects: [{ type: 'defense', kind: 'resistance', value: type }] }),
          })),
        },
      ],
    });
  },
  breath(e, area) {
    add(e, 'breath-weapon', 'Breath Weapon', {
      text: `When you take the Attack action on your turn, you can replace one of your attacks with a breath of magical energy in ${area}. Each creature in it makes a Dexterity saving throw (DC 8 + your proficiency bonus + your Constitution modifier). It takes 1d10 damage of your ancestry’s type if it fails, or half as much if it succeeds.\nThe damage grows to 2d10 at 5th level, 3d10 at 11th and 4d10 at 17th.\nYou can do this a number of times equal to your proficiency bonus, and regain all uses when you finish a long rest.`,
      resources: [{ id: `${e.id}-breath`, name: 'Breath Weapon', max: 'prof', reset: 'long' }],
      actions: [
        {
          id: `${e.id}-breath`,
          name: 'Breath Weapon',
          time: 'action',
          text: `Replaces one attack of the Attack action. Everyone in ${area}: half damage on a success.`,
          uses: `${e.id}-breath`,
          roll: '{step(level, 1,1, 5,2, 11,3, 17,4)}d10',
          effect: 'damage',
          save: 'dex',
          dc: '8 + prof + con',
        },
      ],
    });
  },
};

function add(e: Any, key: string, name: string, rest: Any, first = false) {
  const f = { id: `${e.id}-${key}`, name, level: 1, ...rest };
  const others = e.features.filter((x: Any) => x.id !== f.id);
  e.features = first ? [f, ...others] : [...others, f];
  return f;
}

/** Rules under a feature, an option or a feat. `o` is what is being written, `was` the entry before any change. */
const DIRECTIVES: Record<string, (o: Any, rest: string, was: Any, ctx: Ctx, extra: string[]) => void> = {
  fx(o, rest, _was, ctx) {
    const x = readEffects(rest, o, ctx);
    o.effects = x.effects;
    if (x.resources.length) o.resources = x.resources;
  },
  /** id|Name|max|reset|die */
  res(o, rest) {
    const [id, name, max, reset, die] = rest.split('|');
    o.resources = upsert(o.resources, { id, name, max, reset, ...(die ? { die } : {}) });
  },
  /** only the uses named here, not what the source had */
  uses(o, rest) {
    o.resources = [];
    if (rest !== 'none') DIRECTIVES.res(o, rest, null, null as never, []);
  },
  more(o) {
    for (const r of o.resources ?? []) r.adds = true;
  },
  buff(o, rest) {
    o.buffs = upsert(o.buffs, JSON.parse(rest));
  },
  choice(o, rest) {
    o.choices = upsert(o.choices, JSON.parse(rest));
  },
  drop(o, rest) {
    delete o[rest.trim()];
  },
  'drop-choice'(o, rest) {
    o.choices = (o.choices ?? []).filter((c: Choice) => c.id !== rest);
  },
  'take-choices'(o, rest, was, ctx) {
    const from = was?.features?.find((f: Any) => f.id === `${was.id}-${rest}`);
    if (!from?.choices?.length) ctx.problem(`no choices to take from ${rest}`);
    for (const c of from?.choices ?? []) o.choices = upsert(o.choices, copy(c));
  },
  'take-choice'(o, rest, was, ctx) {
    const [key, id] = rest.split(' ');
    const c = was?.features?.find((f: Any) => f.id === `${was.id}-${key}`)?.choices?.find((x: Any) => x.id === id);
    if (c) o.choices = upsert(o.choices, copy(c));
    else ctx.problem(`no choice ${id} in ${key}`);
  },
  /** an ability score to raise; what the feat's spells use follows it */
  asi(o, rest, _was, ctx) {
    const allowed = rest.split(' ') as Ability[];
    const isAsi = (c: Choice) =>
      c.options?.length && c.options.every((x) => ABILITIES.some((a) => ABILITY_NAMES[a].toLowerCase() === x.id));
    const c = (o.choices ?? []).find(isAsi) as Choice | undefined;
    const have = c?.options?.map((x) => x.id).join();
    const want = allowed.map((a) => ABILITY_NAMES[a].toLowerCase()).join();
    if (!c || have !== want) return ctx.problem(`ability choice is ${have}, expected ${want}`);
    c.label = 'Ability score to raise';
    const saves = c.options!.some((x) => x.effects?.some((e) => e.type === 'proficiency'));
    c.options!.forEach((x: Option, i) => {
      const n = ABILITY_NAMES[allowed[i]];
      x.text = `Your ${n} score increases by 1, to a maximum of 20${saves ? `, and you gain proficiency in ${n} saving throws` : ''}.`;
    });
  },
  resilient(o, _rest, was, ctx) {
    DIRECTIVES.asi(o, ABILITIES.join(' '), was, ctx, []);
  },
  initiate(o, rest) {
    o.choices = [
      {
        id: 'list',
        label: `${o.name}: class`,
        kind: 'option',
        count: '1',
        options: rest.split(' ').map((id) => ({
          id,
          name: id[0].toUpperCase() + id.slice(1),
          text: `Two ${id} cantrips and a 1st-level ${id} spell.`,
          choices: [
            {
              id: 'cantrips',
              label: `${o.name}: ${id} cantrips`,
              kind: 'spell',
              count: '2',
              from: [id],
              spellLevel: 0,
            },
            {
              id: 'spell',
              label: `${o.name}: 1st-level ${id} spell`,
              kind: 'spell',
              count: '1',
              from: [id],
              spellLevel: 1,
            },
          ],
          resources: [{ id: o.id, name: `${o.name} spell`, max: '1', reset: 'long' }],
        })),
      },
    ];
  },
  /** id|Label|count|Name:text;Name:text */
  options(o, rest) {
    const [id, label, count, all] = rest.split('|');
    o.choices = upsert(o.choices, {
      id,
      label,
      kind: 'option',
      count,
      options: all.split(';').map((x) => {
        const [name, text] = x.split(':');
        return { id: slug(name), name: name.trim(), text: `${text.trim()}.` };
      }),
    });
  },
  /** any mix of n skills and tools */
  skilltool(o, rest) {
    const [n, label] = rest.split('|');
    const total = Number(n);
    o.choices = [
      {
        id: 'mix',
        label,
        kind: 'option',
        count: '1',
        options: Array.from({ length: total + 1 }, (_, tools) => {
          const skills = total - tools;
          const parts = [
            skills && `${COUNT[skills]} skill${skills > 1 ? 's' : ''}`,
            tools && `${COUNT[tools]} tool${tools > 1 ? 's' : ''}`,
          ].filter(Boolean) as string[];
          const name = parts.join(' and ');
          return {
            id: `skills-${skills}`,
            name: name[0].toUpperCase() + name.slice(1),
            text: `You gain proficiency in ${name} of your choice.`,
            choices: [
              ...(skills ? [{ id: 'skills', label: 'Skills', kind: 'skill', count: String(skills) }] : []),
              ...(tools ? [{ id: 'tools', label: 'Tools', kind: 'tool', count: String(tools) }] : []),
            ],
          };
        }),
      },
    ];
  },
  weapons(o, rest, _was, ctx) {
    const all = [...(ctx.builtin.items ?? []), ...(ctx.pack.items ?? [])].filter(
      (i) => i.weapon && i.kind === 'weapon' && !i.rarity,
    );
    o.choices = upsert(o.choices, {
      id: 'weapons',
      label: 'Weapons to be proficient with',
      kind: 'option',
      count: rest,
      options: all
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((i) => ({
          id: i.id,
          name: i.name,
          text: `${i.weapon!.martial ? 'Martial' : 'Simple'} ${i.weapon!.ranged ? 'ranged' : 'melee'} weapon${i.weapon!.dice && i.weapon!.dice !== '0' ? `, ${i.weapon!.dice} ${i.weapon!.type}` : ''}.`,
          effects: [{ type: 'proficiency', kind: 'weapon', value: i.id }],
        })),
    });
  },
  /** id|Label|count|class or *|level|schools */
  pick(o, rest) {
    const [id, label, count, from, level, schools] = rest.split('|');
    o.choices = upsert(o.choices, {
      id,
      label,
      kind: 'spell',
      count,
      ...(from === '*' ? {} : { from: [from] }),
      spellLevel: Number(level),
      ...(schools ? { schools: list(schools) } : {}),
    });
  },
  artisan(o) {
    o.choices = upsert(o.choices, {
      id: 'tool',
      label: 'Artisan’s tools',
      kind: 'tool',
      count: '1',
      from: ARTISAN_TOOLS,
    });
  },
  /** 2 Thieves' tools; gaming; music */
  toolset(o, rest) {
    const [, n, all] = /^(\d+) (.*)$/.exec(rest)!;
    o.choices = upsert(o.choices, {
      id: 'tools',
      label: 'Tools',
      kind: 'tool',
      count: n,
      from: all
        .split(';')
        .map((s) => s.trim())
        .flatMap((s) => (s === 'gaming' ? GAMING : s === 'music' ? INSTRUMENTS : [s])),
    });
  },
  /** some of these languages, or a number (or formula) of any */
  lang(o, rest) {
    const any = /^(\d|step)/.test(rest);
    o.choices = upsert(o.choices, {
      id: 'language',
      label: any && rest !== '1' ? 'Languages' : 'Language',
      kind: 'language',
      count: any ? rest : '1',
      ...(any ? {} : { from: list(rest) }),
    });
  },
  /** proficiency and expertise in these skills */
  expert(o, rest) {
    o.effects = list(rest).flatMap((value) => [
      { type: 'proficiency', kind: 'skill', value },
      { type: 'proficiency', kind: 'skill', value, level: 'expertise' },
    ]);
  },
  spells(o, rest, _was, ctx, extra) {
    const x = spellLists(rest, ctx);
    o.effects = [...(o.effects ?? []).filter((e: Effect) => e.type !== 'spell-list'), x.effect];
    extra.push('If you can cast spells, these are added to the spell list of your class:', ...x.table);
  },
  /** a warlock patron's list */
  expand(o, rest, _was, ctx, extra) {
    const x = spellLists(rest, ctx);
    o.effects = [x.effect];
    extra.push(
      'Your patron adds spells to choose from. When you learn a warlock spell, you can pick one of these if you have slots of its level:',
      ...x.table,
    );
  },
  guild(o, rest, _was, ctx, extra) {
    const x = spellLists(rest, ctx);
    o.effects = [x.effect];
    extra.push(
      'If you have the Spellcasting or Pact Magic feature, these spells are added to the spell list of your class:',
      ...x.table,
    );
  },
};

const LISTS: Record<string, string[]> = {
  species: ['species'],
  subspecies: ['subspecies'],
  backgrounds: ['backgrounds'],
  feats: ['feats'],
  items: ['items'],
  gear: ['items'],
  magic: ['items'],
  spells: ['spells'],
};

/** Every option inside an entry, however deep. */
function* inside(x: Any): Generator<Any> {
  for (const f of x.features ?? []) yield* inside(f);
  for (const o of x.options ?? []) {
    yield o;
    yield* inside(o);
  }
  for (const c of x.choices ?? []) yield* inside(c);
}

const SPELLS_NAME: Record<string, string> = {
  cleric: 'Domain Spells',
  paladin: 'Oath Spells',
  druid: 'Circle Spells',
  // subclasses with a name of their own for them
  'aberrant-mind': 'Psionic Spells',
  'clockwork-soul': 'Clockwork Magic',
};
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

/** What the choices of a feature let you pick, in a sentence. */
function pickText(choices: Choice[]): string {
  const parts = choices.map((c) => {
    const n = NUMBER[Number(c.count)] ?? c.count;
    const many = Number(c.count) > 1;
    if (c.kind === 'language') return `know ${n} language${many ? 's' : ''} of your choice`;
    const what = c.label
      .replace(/^One type of |^One /i, '')
      .replace(/Musical/, 'musical')
      .replace(/Instrument/, 'instrument')
      .replace(/Disguise Kit/, 'a disguise kit');
    const kind = /^(gaming set|musical instrument|artisan)/.test(what) ? `one type of ${what}` : what;
    return `are proficient with ${kind}`;
  });
  return `You ${andList(parts)}.`;
}

/** Wording for the features that only hold a choice or a list, which the source leaves empty. */
function tidy(p: Any, spellName: (id: string) => string) {
  const every = (f: Any, classId?: string, owner?: Any) => {
    for (const r of f.resources ?? []) {
      // a spell that comes with a level: the source only says so for its uses
      const m = /^step\((level|classLevel), 1,0, (\d+),/.exec(r.max);
      for (const e of f.effects ?? [])
        if (m && e.type === 'spell' && !e.when && r.id.endsWith(`-${e.spell}`)) e.when = `${m[1]} >= ${m[2]}`;
    }
    for (const c of f.choices ?? []) c.label = c.label.replace(/&amp;/g, '&');
    if (f.choices?.some((c: Choice) => c.kind === 'asi') && !f.text) {
      f.name = 'Ability Score Improvement';
      f.text = 'Increase one ability score by 2, or two by 1. Or take a feat instead.';
    }
    const only = f.effects?.length && f.effects.every((e: Effect) => e.type === 'spell');
    if (!f.text && only && classId) {
      const names = f.effects.map((e: Any) => spellName(e.spell));
      f.name = SPELLS_NAME[owner?.id] ?? SPELLS_NAME[classId] ?? 'Bonus Spells';
      f.text =
        classId === 'ranger' || classId === 'sorcerer'
          ? `You learn ${andList(names)}. ${names.length > 1 ? 'They don’t' : 'It doesn’t'} count against the number of ${classId} spells you know.`
          : `You always have ${andList(names)} prepared. ${names.length > 1 ? 'They don’t' : 'It doesn’t'} count against the number of spells you can prepare.`;
    }
    // spells a level gives besides the feature they were filed under
    const extra = (f.effects ?? []).filter(
      (e: Any) =>
        e.type === 'spell' && !e.when && !e.ability && !f.text.toLowerCase().includes(spellName(e.spell).toLowerCase()),
    );
    if (f.text && classId && ['cleric', 'paladin', 'druid', 'ranger', 'sorcerer'].includes(classId) && extra.length) {
      f.effects = f.effects.filter((e: Any) => !extra.includes(e));
      const bonus = { id: `${owner.id}-${f.level}-spells`, name: '', level: f.level, text: '', effects: extra };
      every(bonus, classId);
      owner.features.splice(owner.features.indexOf(f), 0, bonus);
    }
    if (!f.text && f.choices?.length && f.choices.every((c: Choice) => c.kind === 'language' || c.kind === 'tool')) {
      const kinds = new Set(f.choices.map((c: Choice) => c.kind));
      f.name = kinds.size > 1 ? 'Languages and Tools' : kinds.has('tool') ? 'Tools' : 'Languages';
      f.text = pickText(f.choices);
    }
    if (!f.text && f.effects?.length === 1 && f.effects[0].kind === 'language')
      f.text = `You can speak, read and write ${f.effects[0].value}.`;
    for (const c of f.choices ?? []) for (const o of c.options ?? []) every(o);
  };
  for (const l of ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds'])
    for (const x of p[l] ?? []) for (const f of [...x.features]) every(f, x.classId, x);
  for (const f of p.feats ?? []) every(f);
  for (const s of p.optionSets ?? []) for (const o of s.options) every(o);
}

export function applyTexts(
  pack: Pack,
  builtin: Pack,
  files: { name: string; text: string }[],
  /** the free rules already have their wording in place */
  fillGaps = true,
): { written: number; problems: string[] } {
  const p = pack as Any;
  const problems: string[] = [];
  let written = 0;
  const renames: [RegExp, string][] = [];
  const names = new Map<string, string>([...(builtin.spells ?? []), ...(pack.spells ?? [])].map((s) => [s.id, s.name]));
  const minor = /^(And|Or|Of|The|With|Without|From|To|In|On)$/;
  const spellName = (id: string) =>
    names.get(id) ??
    id
      .split('-')
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .map((w, i) => (i && minor.test(w) ? w.toLowerCase() : w))
      .join(' ');

  for (const file of files) {
    let entry: Any;
    let was: Any;
    let into: Any[] = [];
    let lines: string[] = [];
    let extra: string[] = [];
    let field = 'text';
    let at = 0;
    const where = () => `${file.name}:${at}${entry ? ` ${entry.id}` : ''}`;
    const ctx: Ctx = { pack, builtin, spellName, problem: (s) => problems.push(`${where()}: ${s}`) };
    const flush = () => {
      const text = [...lines, ...extra].join('\n').trim();
      if (text) for (const o of into) o[field] = text;
      field = 'text';
      if (text && into.length) written++;
      if (text && !into.length) ctx.problem('text that belongs to nothing');
      lines = [];
      extra = [];
    };
    const head = (s: string) => {
      const m = /^(\S+)(?: \[(.+?)\])?(?: (-|\{.*\}))?$/.exec(s);
      if (!m) throw new Error(`${where()}: can't read "${s}"`);
      return { id: m[1], name: m[2], off: m[3] === '-', more: m[3]?.startsWith('{') ? JSON.parse(m[3]) : undefined };
    };
    const merge = (o: Any, name?: string, more?: Any) => {
      if (name) o.name = name;
      for (const [k, v] of Object.entries(more ?? {})) {
        if (k.startsWith('+')) o[k.slice(1)] = [...(o[k.slice(1)] ?? []), ...(v as Any[])];
        else o[k] = v;
      }
    };

    for (const line of file.text.split(/\r?\n/)) {
      at++;
      const s = line.trimEnd();
      if (!s || s.startsWith('#')) continue;
      if (s.startsWith('@@')) {
        flush();
        const h = head(s.slice(2));
        entry = p.optionSets?.find((x: Any) => x.id === h.id);
        if (h.off) {
          p.optionSets = p.optionSets.filter((x: Any) => x.id !== h.id);
          entry = undefined;
          into = [];
          continue;
        }
        if (!entry && h.name) {
          entry = { id: h.id, name: h.name, options: [] };
          p.optionSets = [...(p.optionSets ?? []), entry];
        } else if (!entry) ctx.problem(`no option set ${h.id}`);
        if (entry) merge(entry, h.name, h.more);
        was = copy(entry);
        into = [];
      } else if (s.startsWith('~ ')) {
        const [from, to] = s.slice(2).split(' -> ');
        const exact = /^"(.*)"$/.exec(from)?.[1];
        renames.push([
          new RegExp(exact ? `^${exact}$` : `(?<![\\w-])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'),
          to,
        ]);
      } else if (/^@[+=]/.test(s)) {
        flush();
        const h = head(s.slice(2));
        const l = s[1] === '=' ? 'classes' : (LISTS[file.name] ?? ['subclasses'])[0];
        const from = s[1] === '=' ? (ctx.builtin as Any)[l].find((x: Any) => x.id === h.id) : { id: h.id, text: '' };
        if (!from) ctx.problem(`no built-in ${h.id}`);
        entry = { ...copy(from ?? { id: h.id, features: [] }), ...h.more };
        p[l] = [...(p[l] ?? []).filter((x: Any) => x.id !== h.id), entry];
        was = undefined;
        into = [entry];
      } else if (s.startsWith('@')) {
        flush();
        const h = head(s.slice(1));
        const lists = LISTS[file.name] ?? ['subclasses', 'classes'];
        const l = lists.find((k) => p[k]?.some((x: Any) => x.id === h.id));
        entry = l && p[l].find((x: Any) => x.id === h.id);
        into = [];
        if (!entry) {
          ctx.problem(`no entry ${h.id}`);
          continue;
        }
        if (h.off) {
          p[l!] = p[l!].filter((x: Any) => x !== entry);
          entry = undefined;
          continue;
        }
        merge(entry, h.name, h.more);
        was = copy(entry);
        if (!entry.features) into = [entry];
      } else if (/^:\S/.test(s)) {
        flush();
        into = [];
        if (!entry) {
          ctx.problem(`"${s}" is under nothing`);
          continue;
        }
        const h = head(s.slice(1));
        if (h.id === 'about' || h.id === 'higher') {
          into = [entry];
          if (h.id === 'higher') field = 'higher';
          continue;
        }
        if (h.id.startsWith('+')) {
          const [key, level] = h.id.slice(1).split('@');
          const f = add(entry, key, h.name ?? key, {});
          if (level) f.level = Number(level);
          merge(f, undefined, h.more);
          into = [f];
          continue;
        }
        const isSet = !!entry.options;
        const feature = entry.features?.find((f: Any) => f.id === `${entry.id}-${h.id}` || f.id === h.id);
        const hits = feature
          ? [feature]
          : isSet
            ? entry.options.filter((o: Any) => o.id === h.id)
            : [...inside(entry)].filter((o) => o.id === h.id);
        if (h.off) {
          if (!feature) ctx.problem(`nothing to leave out: ${h.id}`);
          entry.features = entry.features.filter((f: Any) => f !== feature);
          continue;
        }
        if (!hits.length && isSet && h.name) {
          const o = { id: h.id, name: h.name, text: '' };
          entry.options.push(o);
          hits.push(o);
        }
        if (!hits.length) ctx.problem(`no feature or option ${h.id}`);
        for (const o of hits) merge(o, h.name, h.more);
        into = hits;
      } else if (s.startsWith('!replaces ')) {
        entry.replaces = s.slice(10).trim().split(/\s+/);
        const parent = [...(builtin.species ?? []), ...(p.species ?? [])].find((x) => x.id === entry.speciesId);
        for (const id of entry.replaces)
          if (!parent?.features.some((f: Any) => f.id === id)) ctx.problem(`${entry.speciesId} has no feature ${id}`);
      } else if (/^![a-z]/.test(s)) {
        const [, name, rest] = /^!([a-z-]+)\+? ?(.*)$/.exec(s)!;
        const run = DIRECTIVES[name];
        if (!run) ctx.problem(`unknown rule !${name}`);
        else if (!into.length) ctx.problem(`!${name} is under nothing`);
        else for (const [i, o] of into.entries()) run(o, rest, was, ctx, i ? [] : extra);
      } else if (/^%[a-z]/.test(s)) {
        flush();
        const [, name, rest] = /^%([a-z]+) ?(.*)$/.exec(s)!;
        if (MACROS[name] && entry?.features) MACROS[name](entry, rest, ctx);
        else ctx.problem(`unknown macro %${name}`);
        into = [];
      } else lines.push(s.startsWith('| ') ? s.replace(/^\| /, '').replace(/ \|$/, '') : s);
    }
    flush();
  }
  if (fillGaps) {
    tidy(p, spellName);
    // gear written as short phrases becomes the library's own items, so it can say what it does
    for (const b of (pack.backgrounds ?? []) as Background[]) {
      const loose = (b.equipment ?? []).flatMap((g) => g.options);
      if (b.equipment?.length !== 1 || loose.length !== 1 || !loose[0].items.every((i) => i.item.startsWith('text:')))
        continue;
      b.equipment = gearFromWords(
        loose[0].items.map((i) =>
          i.item
            .slice(5)
            .replace('identifaction', 'identification')
            .replace("travel's", "traveler's")
            .replace('pouche', 'pouch'),
        ),
        loose[0].gold ?? 0,
        builtin.items ?? [],
      );
    }
  }
  if (renames.length) {
    const walk = (x: Any): Any => {
      if (typeof x === 'string') return renames.reduce((t, [re, to]) => t.replace(re, to), x);
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object')
        return Object.fromEntries(
          Object.entries(x).map(([k, v]) => [k, /^(id|url|when|prereq|source)$/.test(k) ? v : walk(v)]),
        );
      return x;
    };
    for (const k of Object.keys(p)) p[k] = walk(p[k]);
  }
  return { written, problems };
}
