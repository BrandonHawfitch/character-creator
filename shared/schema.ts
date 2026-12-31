/** Checks on everything that arrives from outside: characters, packs and requests. */
import type { Supply } from './supplies.ts';
import { z } from 'zod';
import { checkFormula } from './formula.ts';
import type { Encounter, Op } from './fight/index.ts';
import { fits, MAX_SIDE, onEdge, PARTS, tilesOf } from './map/index.ts';
import { ABILITIES, FITS, PACK_LISTS, PLACES, SPOTS, type Character, type Fit, type Pack } from './types.ts';

const id = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => !['__proto__', 'constructor', 'prototype'].includes(s), 'not allowed as an id');
const name = z.string().max(200);
const text = z.string().max(200_000);
const count = z.number().int().min(0).max(1_000_000);
const formula = z
  .string()
  .max(500)
  .superRefine((s, ctx) => {
    const e = checkFormula(s);
    if (e) ctx.addIssue({ code: 'custom', message: `"${s}": ${e}` });
  });
const ability = z.enum(ABILITIES);
const abilities = z.partialRecord(ability, z.number().int().min(-10).max(30));

const effect = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bonus'), target: id, value: formula, when: formula.optional() }),
  z.object({ type: z.literal('set'), target: id, value: formula, when: formula.optional() }),
  z.object({ type: z.literal('ac'), formula, shield: z.boolean().optional(), when: formula.optional() }),
  z.object({
    type: z.literal('ability'),
    ability,
    value: z.number().int().min(-10).max(20),
    max: z.number().int().max(30).optional(),
  }),
  z.object({
    type: z.literal('proficiency'),
    kind: z.enum(['skill', 'save', 'armor', 'weapon', 'tool', 'language']),
    value: id,
    level: z.enum(['half', 'full', 'expertise']).optional(),
  }),
  z.object({
    type: z.literal('spell'),
    spell: id,
    ability: ability.optional(),
    note: name.optional(),
    when: formula.optional(),
  }),
  z.object({
    type: z.literal('spell-list'),
    spells: z.array(id).max(300).optional(),
    lists: z.array(id).max(30).optional(),
    when: formula.optional(),
  }),
  z.object({ type: z.literal('sense'), name, range: count }),
  z.object({
    type: z.literal('defense'),
    kind: z.enum(['resistance', 'immunity', 'vulnerability', 'condition']),
    value: name,
    when: formula.optional(),
  }),
  z.object({
    type: z.literal('advantage'),
    on: id,
    dis: z.boolean().optional(),
    note: text.optional(),
    when: formula.optional(),
  }),
  z.object({ type: z.literal('attacks'), count: formula }),
  z.object({ type: z.literal('crit'), range: z.number().int().min(2).max(20) }),
  z.object({
    type: z.literal('unarmed'),
    die: formula,
    dex: z.boolean().optional(),
    unarmedOnly: z.boolean().optional(),
    when: formula.optional(),
  }),
  z.object({
    type: z.literal('weapon'),
    id,
    name,
    die: formula,
    damage: name,
    ability: z.array(ability).max(6).optional(),
    ranged: z.boolean().optional(),
    range: name.optional(),
    properties: z.array(name).max(12).optional(),
    magic: formula.optional(),
    spell: z.boolean().optional(),
    text: text.optional(),
    when: formula.optional(),
  }),
]);
const effects = z.array(effect).max(100).optional();
const resource = z.object({
  id,
  name,
  max: formula,
  reset: z.enum(['short', 'long', 'event', 'none']),
  shortRegain: formula.optional(),
  die: formula.optional(),
  regain: name.optional(),
  adds: z.boolean().optional(),
});
const buff = z.object({
  id,
  name,
  text: text.optional(),
  effects: z.array(effect).max(100),
  concentration: z.boolean().optional(),
  uses: id.optional(),
  brief: z.boolean().optional(),
  source: name.optional(),
});
const action = z.object({
  id,
  name,
  time: z.enum(['action', 'bonus', 'reaction', 'free', 'special']),
  text: text.optional(),
  uses: id.optional(),
  cost: formula.optional(),
  attack: formula.optional(),
  roll: z.string().max(200).optional(),
  effect: z.enum(['damage', 'heal', 'temp']).optional(),
  damageType: name.optional(),
  save: ability.optional(),
  dc: formula.optional(),
  buff: id.optional(),
  condition: name.optional(),
  spell: id.optional(),
  consume: z.boolean().optional(),
});
const mechanics = {
  actions: z.array(action).max(50).optional(),
  values: z
    .array(z.object({ name, value: formula }))
    .max(20)
    .optional(),
  effects,
  resources: z.array(resource).max(50).optional(),
  buffs: z.array(buff).max(50).optional(),
};
const fit = z.enum(Object.keys(FITS) as [Fit, ...Fit[]]);
const making = z.object({
  id,
  name,
  text: text.optional(),
  infusion: z.literal(true).optional(),
  parts: z.object({ level: count, of: z.array(fit).max(20) }).optional(),
  on: z.array(fit).max(20).optional(),
  items: z.array(z.string().max(300)).max(1000).optional(),
  body: z.object({ ac: formula, hp: formula, speed: name.optional(), text: text.optional() }).optional(),
  kinds: z
    .array(z.object({ id, name, text: text.optional(), actions: z.array(action).max(20).optional() }))
    .max(50)
    .optional(),
  random: z.literal(true).optional(),
  carried: z.literal(true).optional(),
  pick: z.object({ label: name, from: z.array(name).max(100) }).optional(),
  spell: z.object({ classes: z.array(id).max(20), max: z.number().int().min(1).max(9) }).optional(),
  bonus: formula.optional(),
  attunement: z.literal(true).optional(),
  endless: z.literal(true).optional(),
  ability: ability.optional(),
  count: formula.optional(),
  until: z.literal('long').optional(),
  uses: id.optional(),
  ...mechanics,
});
const makes = z.array(making).max(50).optional();
const choice: z.ZodType = z.lazy(() =>
  z.object({
    id,
    label: name,
    kind: z.enum([
      'option',
      'skill',
      'expertise',
      'ability',
      'asi',
      'feat',
      'subclass',
      'language',
      'tool',
      'spell',
      'mastery',
    ]),
    count: formula,
    from: z.union([z.string().max(200), z.array(z.string().max(200)).max(1000)]).optional(),
    options: z.array(option).max(500).optional(),
    amount: z.number().int().optional(),
    rest: z.enum(['short', 'long']).optional(),
    grant: z.enum(['full', 'expertise']).optional(),
    spellLevel: z.number().int().min(0).max(9).optional(),
    maxSpellLevel: formula.optional(),
    schools: z.array(name).max(20).optional(),
    only: z
      .array(z.enum(['ritual', 'attack', 'action']))
      .max(3)
      .optional(),
    orCantrip: z.boolean().optional(),
    book: z.enum(['ready', 'marked']).optional(),
    repeat: z.boolean().optional(),
    given: z.array(id).max(50).optional(),
    text: text.optional(),
  }),
);
const option: z.ZodType = z.lazy(() =>
  z.looseObject({
    id,
    name,
    text,
    prereq: formula.optional(),
    prereqText: name.optional(),
    choices: z.array(choice).max(50).optional(),
    makes,
    each: z
      .object({
        label: name,
        groups: z.array(z.object({ level: count, items: z.array(z.string().max(300)).max(1000) })).max(20),
        rarity: name.optional(),
      })
      .optional(),
    ...mechanics,
  }),
);
const feature = z.object({
  id,
  name,
  level: z.number().int().min(1).max(20),
  text,
  note: name.optional(),
  choices: z.array(choice).max(50).optional(),
  makes,
  ...mechanics,
});
const features = z.array(feature).max(300);
const caster = z.object({
  ability,
  progression: z.enum(['full', 'half', 'half-up', 'third', 'pact', 'third-pact']),
  or: z.object({ ability, when: formula }).optional(),
  mode: z.enum(['known', 'prepared', 'spellbook']),
  cantrips: formula,
  count: formula,
  list: id,
  limit: z.object({ schools: z.array(name).max(20), free: formula }).optional(),
  always: z.array(id).max(20).optional(),
});
const gear = z
  .array(
    z.object({
      label: z.string().max(2000),
      options: z
        .array(
          z.object({
            label: z.string().max(2000),
            items: z.array(z.object({ item: z.string().max(2000), qty: count })).max(100),
            picks: z
              .array(z.object({ label: z.string().max(500), count, from: z.array(id).max(1000) }))
              .max(20)
              .optional(),
            gold: z.number().optional(),
          }),
        )
        .max(50),
    }),
  )
  .max(50)
  .optional();
const url = z.string().max(2000).optional();
const entry = { id, name: name.min(1), url, source: name.optional(), text: text.optional() };
const strings = z.array(z.string().max(500)).max(300);

const powers = z.array(z.object({ name, text })).max(100).optional();
const score = z.number().int().min(-10).max(60);
/** pictures are kept inside the file, shrunk by the browser first */
export const picture = z
  .string()
  .max(400_000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'not a picture')
  .optional();
export const monster = z.object({
  ...entry,
  size: name,
  type: name,
  alignment: name.optional(),
  ac: count,
  acNote: name.optional(),
  hp: count,
  hpDice: name.optional(),
  speed: name,
  scores: z.object({ str: score, dex: score, con: score, int: score, wis: score, cha: score }),
  saves: z.partialRecord(ability, score).optional(),
  skills: z.record(id, score).optional(),
  initiative: score.optional(),
  vulnerable: z.string().max(1000).optional(),
  resist: z.string().max(1000).optional(),
  immune: z.string().max(1000).optional(),
  conditionImmune: z.string().max(1000).optional(),
  senses: z.string().max(1000).optional(),
  languages: z.string().max(1000).optional(),
  gear: z.string().max(1000).optional(),
  cr: z.number().min(0).max(40),
  xp: count.optional(),
  prof: count.optional(),
  traits: powers,
  actions: powers,
  bonus: powers,
  reactions: powers,
  legendary: powers,
  legendaryCount: z.number().int().min(0).max(20).optional(),
  image: picture,
});

const yes = z.literal(true).optional();
const worth = z.number().int().min(-100).max(100);
const summons = z.object({
  from: z
    .array(
      z.object({
        label: name.optional(),
        n: z.number().int().min(1).max(50),
        of: z.array(id).max(100).optional(),
        types: z.array(name).max(20).optional(),
        cr: z.number().min(0).max(40).optional(),
        block: monster.optional(),
        hp: z.literal('caster').optional(),
        slot: z.number().int().min(0).max(9).optional(),
        until: z.number().int().min(0).max(9).optional(),
        up: z.object({ n: count.optional(), cr: count.optional() }).optional(),
        share: z.number().int().min(1).max(10).optional(),
        at: z.record(z.string().max(2), z.number().int().min(1).max(50)).optional(),
      }),
    )
    .min(1)
    .max(30)
    .optional(),
  own: yes,
  stays: yes,
  one: yes,
  wild: yes,
  dm: yes,
  meek: z.string().max(1000).optional(),
  speed: name.optional(),
});

const LISTS = {
  classes: z.object({
    ...entry,
    hitDie: z.number().int().min(4).max(20),
    primary: name.optional(),
    saves: z.array(ability).max(6),
    armor: strings,
    weapons: strings,
    tools: strings.optional(),
    skills: z.object({ count, from: strings }),
    subclassLevel: z.number().int().min(1).max(20),
    subclassLabel: name.optional(),
    spellcasting: caster.optional(),
    features,
    equipment: gear,
    multiclass: z
      .object({
        prereq: formula.optional(),
        prereqText: name.optional(),
        armor: strings.optional(),
        weapons: strings.optional(),
        tools: strings.optional(),
        skills: count.optional(),
      })
      .optional(),
  }),
  subclasses: z.object({ ...entry, classId: id, spellcasting: caster.optional(), features }),
  species: z.object({
    ...entry,
    size: name,
    speed: count,
    abilities: abilities.optional(),
    languages: strings.optional(),
    features,
    subspeciesLabel: name.optional(),
    subspeciesOptional: z.boolean().optional(),
  }),
  subspecies: z.object({
    ...entry,
    speciesId: id,
    abilities: abilities.optional(),
    replacesAbilities: z.boolean().optional(),
    replaces: strings.optional(),
    speed: count.optional(),
    languages: strings.optional(),
    features,
  }),
  backgrounds: z.object({
    ...entry,
    skills: strings,
    tools: strings.optional(),
    languages: strings.optional(),
    abilityOptions: z.array(ability).optional(),
    feat: id.optional(),
    featChoices: z.record(id, strings).optional(),
    features,
    equipment: gear,
  }),
  feats: option,
  spells: z.object({
    ...entry,
    level: z.number().int().min(0).max(9),
    school: name,
    classes: strings,
    time: z.string().max(1000),
    range: name,
    components: name,
    material: z.string().max(2000).optional(),
    duration: name,
    concentration: z.boolean().optional(),
    ritual: z.boolean().optional(),
    text,
    higher: text.optional(),
    attack: z.enum(['melee', 'ranged']).optional(),
    save: name.optional(),
    damageType: name.optional(),
    dice: z.record(z.string(), z.string().max(100)).optional(),
    heals: z.boolean().optional(),
    buff: id.optional(),
    summons: summons.optional(),
  }),
  items: z.object({
    ...entry,
    kind: z.enum(['weapon', 'armor', 'shield', 'gear', 'magic']),
    category: name.optional(),
    cost: name.optional(),
    weight: z.number().optional(),
    rarity: name.optional(),
    attunement: z.boolean().optional(),
    ...mechanics,
    base: z.array(id).max(200).optional(),
    bonus: z.number().int().min(-10).max(10).optional(),
    attuneIf: formula.optional(),
    attuneText: name.optional(),
    place: z.enum([...PLACES, 'hand', 'none']).optional(),
    weapon: z
      .object({
        dice: name,
        type: name,
        versatile: name.optional(),
        martial: z.boolean().optional(),
        ranged: z.boolean().optional(),
        range: name.optional(),
        properties: strings,
        mastery: name.optional(),
        ability: ability.optional(),
      })
      .optional(),
    armor: z
      .object({
        kind: z.enum(['light', 'medium', 'heavy']),
        base: z.number(),
        dexMax: z.number().optional(),
        strength: z.number().optional(),
        stealthDis: z.boolean().optional(),
      })
      .optional(),
  }),
  optionSets: z.object({
    id,
    name,
    url,
    text: text.optional(),
    source: name.optional(),
    options: z.array(option).max(2000),
  }),
  buffs: buff,
  monsters: monster,
};
const packSchema = z.object({
  format: z.literal('loreforge.pack'),
  version: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]{1,80}$/, 'use lower-case letters, digits and hyphens'),
  name: name.min(1),
  edition: z.enum(['2014', '2024']),
  description: z.string().max(5000).optional(),
  license: z.string().max(5000).optional(),
  addedBy: id.optional(),
  synced: z.string().max(40).optional(),
  ...Object.fromEntries(
    PACK_LISTS.map((l) => [
      l,
      z
        .array(LISTS[l] as z.ZodType)
        .max(5000)
        .optional(),
    ]),
  ),
});

const strs = z.array(z.string().max(300)).max(500);
/** what was put into an item. Its number is written into formulas, so it has to be one */
const mark = z.object({
  from: z.string().max(700),
  by: z.string().max(80),
  byName: name.optional(),
  lv: z.number().int().min(0).max(20),
  int: z.number().int().min(-10).max(20).optional(),
  dc: z.number().int().min(0).max(100).optional(),
  pick: z
    .string()
    .max(200)
    .regex(/^[^"\\{}]*$/, 'not a pick')
    .optional(),
  part: fit.optional(),
  ends: z.literal('long').optional(),
});
const characterSchema = z.object({
  format: z.literal('loreforge.character'),
  version: z.literal(1),
  id: z.string().max(80),
  rev: count,
  edition: z.enum(['2014', '2024']),
  ownerId: z.string().max(80),
  name,
  created: z.string().max(40),
  updated: z.string().max(40),
  details: z.object({
    alignment: name.optional(),
    appearance: text.optional(),
    personality: text.optional(),
    backstory: text.optional(),
    notes: text.optional(),
  }),
  build: z.object({
    species: id.optional(),
    subspecies: id.optional(),
    background: id.optional(),
    abilities: z.object({
      method: z.enum(['array', 'points', 'roll', 'manual']),
      base: z.partialRecord(ability, z.number().int().min(1).max(30)),
      rolls: z.array(z.number().int()).max(6).optional(),
    }),
    levels: z
      .array(
        z.object({ class: id, hp: z.union([z.literal('max'), z.literal('avg'), z.number().int().min(1).max(20)]) }),
      )
      .max(20),
    choices: z.record(z.string().max(600), strs),
    aim: id.optional(),
    done: z.boolean().optional(),
    gear: z.object({ ids: strs, gold: z.number(), class: id.optional(), background: id.optional() }).optional(),
    gearOpen: z.literal(true).optional(),
  }),
  quick: z.object({ pins: z.array(z.string().max(700)).max(40), only: z.literal(true).optional() }).optional(),
  inventory: z
    .array(
      z.object({
        id,
        item: z.string().max(300).optional(),
        name: z.string().max(500).optional(),
        qty: count,
        equipped: z.boolean().optional(),
        attuned: z.boolean().optional(),
        bonus: z.number().int().min(-10).max(10).optional(),
        base: id.optional(),
        notes: text.optional(),
        at: z.enum(SPOTS).optional(),
        marks: z.array(mark).max(20).optional(),
      }),
    )
    .max(1000),
  coins: z.object({ cp: count, sp: count, ep: count, gp: count, pp: count }),
  made: z
    .array(
      z.object({
        id,
        from: z.string().max(700),
        name: z.string().max(500),
        at: z.string().max(40),
        entry: id.optional(),
        holder: z.object({ id, name }).optional(),
        kind: id.optional(),
        pick: name.optional(),
        part: fit.optional(),
        hp: count.optional(),
        ends: z.literal('long').optional(),
        whole: z.literal(true).optional(),
      }),
    )
    .max(200)
    .optional(),
  spells: z.record(id, z.object({ known: strs, prepared: strs })),
  allowed: strs.optional(),
  campaign: z.string().max(80).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  archived: z.literal(true).optional(),
  imported: z
    .object({
      from: name,
      at: z.string().max(40),
      says: z.record(z.string().max(300), z.number()),
      marks: strs.optional(),
      knows: strs,
      notes: z
        .array(z.object({ kind: z.enum(['missing', 'unknown', 'left', 'guess']), text: z.string().max(2000) }))
        .max(200),
      rest: z.array(z.object({ label: name, text })).max(200),
    })
    .optional(),
  overrides: z.record(z.string().max(300), z.number().min(-1000).max(10_000)),
  play: z.object({
    hp: z.number().int().min(0).max(10_000).nullable(),
    temp: count,
    slotsUsed: z.record(z.string(), count),
    pactUsed: count,
    resourcesUsed: z.record(z.string().max(300), count),
    hitDiceUsed: z.record(z.string().max(10), count),
    conditions: z.array(name).max(50),
    exhaustion: z.number().int().min(0).max(10),
    concentration: z.object({ spell: id, name }).nullable(),
    death: z.object({ success: z.number().int().min(0).max(3), fail: z.number().int().min(0).max(3) }),
    inspiration: z.boolean(),
    buffs: strs,
    turn: z.object({ round: count, action: z.boolean(), bonus: z.boolean(), reaction: z.boolean() }).nullable(),
    rest: z
      .object({
        kind: z.enum(['short', 'long']),
        back: z.array(z.object({ name, from: count, to: count })).max(200),
        gone: z.array(name).max(200),
      })
      .optional(),
    summons: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          spell: id,
          name,
          slot: z.number().int().min(0).max(9),
          n: z.number().int().min(1).max(50),
          lost: count.optional(),
          kind: name.optional(),
          from: z.number().int().min(0).max(30).optional(),
          monster: id.optional(),
          with: z.object({ attack: worth, dc: worth, mod: worth, prof: worth, hp: count }),
          held: yes,
          stays: yes,
          own: yes,
          wild: yes,
          dm: yes,
          loose: yes,
        }),
      )
      .max(50)
      .optional(),
    log: z.array(z.object({ at: z.string().max(40), text: z.string().max(1000) })).max(200),
  }),
});

const explain = (e: z.ZodError, root: unknown) =>
  e.issues
    .slice(0, 5)
    .map((i) => {
      const [list, n] = i.path;
      const at =
        typeof n === 'number' ? (root as Record<string, { name?: string }[]>)[String(list)]?.[n]?.name : undefined;
      return `${at ? `${at}, ${i.path.slice(2).join('.')}` : i.path.join('.') || 'file'}: ${i.message}`;
    })
    .join('; ');
// ---------------------------------------------------------------- fights

const cid = z.string().min(1).max(80);
const ids = z.array(cid).max(500);
const whole = z.number().int().min(-100_000).max(100_000);
const small = z.string().max(200);
const side = z.enum(['foe', 'ally']);
const until = z.enum(['start', 'end']);
const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'not a color');
const tag = z.object({
  id: cid,
  text: small,
  hidden: z.boolean().optional(),
  of: cid.optional(),
  until: until.optional(),
  left: whole.optional(),
  over: whole.optional(),
});
const combatantIs = z.object({
  id: cid,
  name,
  number: count.optional(),
  alias: small.optional(),
  side,
  character: cid.optional(),
  block: monster.optional(),
  initiative: whole.nullable(),
  group: cid.optional(),
  hp: whole,
  max: count,
  temp: count,
  tags: z.array(tag).max(200),
  concentration: small.optional(),
  reaction: z.boolean().optional(),
  used: z.record(z.string().max(600), count),
  hidden: z.boolean().optional(),
  showAc: z.boolean().optional(),
  out: z.boolean().optional(),
  reserve: z.boolean().optional(),
  fixed: z.boolean().optional(),
  ko: count.optional(),
  won: z.literal(true).optional(),
  color: color.optional(),
  notes: text.optional(),
  image: picture,
  players: z.array(cid).max(30).optional(),
  summon: z.object({ by: cid, id: cid, follows: yes, loose: yes }).optional(),
  counts: z.record(cid, whole).optional(),
  scored: count.optional(),
  held: count.optional(),
  rounds: count,
  ms: z.number().min(0),
});
/** Until creatures could be shared, one player was kept under another name. */
const combatant = z.preprocess((c) => {
  if (!c || typeof c !== 'object' || !('player' in c)) return c;
  const { player, ...rest } = c as Record<string, unknown>;
  return player && !('players' in rest) ? { ...rest, players: [player] } : rest;
}, combatantIs);
const square = z
  .number()
  .int()
  .min(0)
  .max(MAX_SIDE - 1);
const side80 = z.number().int().min(3).max(MAX_SIDE);
const feet = z.number().int().min(0).max(10_000);
const wallKind = z.enum(['wall', 'window', 'secret', 'ajar', 'door', 'open', 'locked']);
const walls = z.record(z.string().max(12), wallKind);
const lampFeet = z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)]);
const dashed = z.enum(['action', 'bonus']);
const height = z.number().int().min(0).max(1000);
const stealth = z.number().int().min(1).max(99);
const token = z.object({
  x: square,
  y: square,
  size: z.number().int().min(1).max(6).optional(),
  height: height.optional(),
  lamp: lampFeet.optional(),
  moved: feet.optional(),
  dash: z.number().int().min(0).max(9).optional(),
  extra: z.number().int().min(-1000).max(1000).optional(),
  diag: feet.optional(),
  path: z
    .array(
      z.object({ x: square, y: square, height: height.optional(), moved: feet, diag: feet, dash: dashed.optional() }),
    )
    .max(60)
    .optional(),
  stealth: stealth.optional(),
  hid: z.boolean().optional(),
  tried: z.boolean().optional(),
});
const lamp = z.object({
  id: cid,
  x: square,
  y: square,
  bright: z.number().min(0).max(1000),
  dim: z.number().min(0).max(1000),
});
const picId = z.string().regex(/^[A-Za-z0-9]{1,40}$/);
const mapImage = z.object({
  id: picId,
  source: picId,
  across: z.number().min(1).max(500),
  dx: z.number().min(-1000).max(1000),
  dy: z.number().min(-1000).max(1000),
});
const tokens = z.record(cid, token);
const lightKind = z.enum(['bright', 'dim', 'dark']);
const moves = z.enum(['turns', 'free', 'locked']);
const diagonals = z.enum(['simple', 'alternate']);
const LONG = MAX_SIDE * MAX_SIDE;
const share = z.enum(['sight', 'place', 'none']);
const ground = z
  .string()
  .max(LONG)
  .regex(/^[.gdwx#]*$/);
const brush = z.record(
  z.string().max(100),
  z
    .string()
    .max(LONG)
    .regex(/^[.+-]*$/),
);
const seen = z.record(
  cid,
  z
    .string()
    .max(LONG / 4)
    .regex(/^[0-9a-f]*$/),
);
const lamps = z.array(lamp).max(200);
const teams = z.record(cid, small);
const spot = z.number().int().min(0).max(LONG);
const label = z.string().trim().min(1).max(60);
const area = z.object({
  id: cid,
  name: label,
  color,
  at: z.array(spot).max(LONG),
  smoke: z.boolean().optional(),
  slow: z.boolean().optional(),
  text: z.string().max(1000).optional(),
  by: cid.optional(),
  held: z.boolean().optional(),
  hidden: z.boolean().optional(),
  gives: z
    .object({
      counter: cid,
      alone: z.number().int().min(-99).max(99),
      shared: z.number().int().min(-99).max(99),
      start: z.boolean().optional(),
    })
    .optional(),
});
const floorPlan = {
  size: z.number().int().min(1).max(4),
  auto: z.boolean().optional(),
  random: z.number().int().min(0).max(50),
  ring: z.number().int().min(0).max(20),
};
const floor = z.object({
  ...floorPlan,
  state: z
    .string()
    .max(LONG)
    .regex(/^[.!o#]*$/),
  round: count.optional(),
});
/** 20, or 2d4 + 2 */
const healDice = z
  .string()
  .max(40)
  .regex(/^\s*\d{1,3}(d\d{1,3})?(\s*[+-]\s*\d{1,3}(d\d{1,3})?)*\s*$/, 'not dice or a number');
const cp = z.number().int().min(0).max(100_000_000);
const loot = z.object({
  id: cid,
  item: z.string().max(300).optional(),
  name: z.string().trim().min(1).max(200),
  qty: z.number().int().min(1).max(9999),
  cp: cp.optional(),
});
const thing = z.object({
  id: cid,
  name: label,
  color,
  x: square,
  y: square,
  by: cid.optional(),
  lamp: lampFeet.optional(),
  worth: z.number().int().min(0).max(999).optional(),
  hidden: z.boolean().optional(),
  fixed: z.boolean().optional(),
  grab: z.boolean().optional(),
  heals: healDice.optional(),
  text: z.string().max(1000).optional(),
  items: z.array(loot).max(60).optional(),
  supply: cid.optional(),
});
const layers = {
  areas: z.array(area).max(100).optional(),
  floor: floor.optional(),
  things: z.array(thing).max(200).optional(),
};
const rooms = z.object({
  size: z.number().int().min(2).max(10),
  doors: z
    .array(z.string().regex(/^n?e?s?w?$/))
    .min(4)
    .max(1600),
  still: z.array(z.number().int().min(0).max(1599)).max(1600).optional(),
  before: walls.optional(),
  from: z.array(z.number().int().min(0).max(1599)).max(1600).optional(),
  turns: z.array(z.number().int().min(0).max(3)).max(1600).optional(),
});
const kept = z.object({
  rooms: rooms.nullable().optional(),
  layers: z.object(layers).optional(),
  at: z.number().optional(),
  tokens,
  walls,
  ground: ground.optional(),
  lamps: lamps.optional(),
  light: lightKind.optional(),
  teams: teams.optional(),
  brush: brush.optional(),
  seen: seen.optional(),
});
const parts = z.array(z.enum(PARTS)).max(PARTS.length);
const putBack = z.object({ to: z.enum(['start', 'fight']), what: parts });
const battleMap = z
  .object({
    ...layers,
    rooms: rooms.optional(),
    cols: side80,
    rows: side80,
    ground,
    walls,
    image: mapImage.optional(),
    light: lightKind,
    lamps,
    tokens,
    teams,
    brush,
    seen,
    heard: z
      .array(z.object({ who: cid, x: square, y: square, size: z.number().int().min(1).max(6), by: ids }))
      .max(300)
      .optional(),
    moves,
    diagonals,
    memory: z.boolean(),
    order: z.boolean(),
    share: share.optional(),
    off: z.boolean().optional(),
    open: z.boolean().optional(),
    roam: z.enum(['free', 'locked']).optional(),
    strict: z.boolean().optional(),
    ceiling: height.optional(),
    start: kept.optional(),
    home: kept.optional(),
  })
  .superRefine((m, c) => {
    const no = (message: string) => c.addIssue({ code: 'custom', message });
    const all = [m, m.start, m.home].filter((k) => !!k);
    if (
      all.some(
        (k) =>
          (k.ground !== undefined && k.ground.length !== m.cols * m.rows) ||
          Object.values(k.brush ?? {}).some((b) => b.length !== m.cols * m.rows),
      )
    )
      no('the map’s squares don’t match its size');
    for (const r of all.map((k) => k.rooms))
      if (r && (!fits(m, r.size) || r.doors.length !== (m.cols / r.size) * (m.rows / r.size)))
        no('the rooms don’t match the map’s size');
      else if (
        r &&
        ((r.from &&
          (r.from.length !== r.doors.length ||
            r.from.some((f) => f >= r.from!.length) ||
            new Set(r.from).size !== r.from.length)) ||
          (r.turns && r.turns.length !== r.doors.length) ||
          Object.keys(r.before ?? {}).some((k) => !onEdge(m, k)))
      )
        no('the rooms don’t say rightly where they began');
    for (const l of [m, m.start?.layers, m.home?.layers]) {
      if (
        l?.areas?.some((a) => a.at.some((i) => i >= m.cols * m.rows)) ||
        l?.things?.some((t) => t.x >= m.cols || t.y >= m.rows)
      )
        no('something is off the map');
      if (l?.floor) {
        const t = tilesOf(m, l.floor.size);
        if (l.floor.state.length !== t.w * t.h) no('the floor’s tiles don’t match the map’s size');
      }
    }
    if (!all.flatMap((k) => Object.keys(k.walls)).every((k) => onEdge(m, k))) no('a wall is off the map');
    if (
      !all.flatMap((k) => [...Object.values(k.tokens), ...(k.lamps ?? [])]).every((t) => t.x < m.cols && t.y < m.rows)
    )
      no('someone is off the map');
  });
const squares = z.union([z.literal('all'), z.array(z.number().int().min(0).max(LONG)).max(LONG)]);
const who = z.string().regex(/^(all|[tc]:[A-Za-z0-9_-]{1,80})$/);
const by1 = z.number().int().min(-1).max(1);
const mapOp = z.discriminatedUnion('m', [
  z.object({ m: z.literal('new'), cols: side80, rows: side80 }),
  z.object({ m: z.literal('size'), cols: side80, rows: side80 }),
  z.object({ m: z.literal('drop') }),
  z.object({ m: z.literal('keep'), clear: z.boolean().optional() }),
  putBack.extend({ m: z.literal('return') }),
  z.object({
    m: z.literal('set'),
    put: z.object({
      light: lightKind.optional(),
      moves: moves.optional(),
      diagonals: diagonals.optional(),
      memory: z.boolean().optional(),
      order: z.boolean().optional(),
      share: share.optional(),
      off: z.boolean().optional(),
      open: z.boolean().optional(),
      roam: z.enum(['free', 'locked']).optional(),
      strict: z.boolean().optional(),
      ceiling: height.nullable().optional(),
      image: mapImage.nullable().optional(),
    }),
  }),
  z.object({ m: z.literal('load'), map: battleMap }),
  z.object({ m: z.literal('walls'), set: z.record(z.string().max(12), z.union([wallKind, z.literal('')])) }),
  z.object({
    m: z.literal('ground'),
    at: z.array(z.number().int().min(0).max(LONG)).max(LONG),
    to: z.enum(['.', 'g', 'd', 'w', 'x', '#']),
  }),
  z.object({ m: z.literal('lamps'), lamps: z.array(lamp).max(200) }),
  z.object({ m: z.literal('place'), at: z.record(cid, z.tuple([square, square])) }),
  z.object({ m: z.literal('lift'), ids }),
  z.object({
    m: z.literal('token'),
    ids,
    put: z.object({
      height: height.optional(),
      size: z.number().int().min(1).max(6).nullable().optional(),
      lamp: lampFeet.nullable().optional(),
      stealth: stealth.nullable().optional(),
    }),
  }),
  z.object({ m: z.literal('feet'), ids, extra: z.number().int().min(-1000).max(1000).optional() }),
  z.object({ m: z.literal('team'), ids, to: z.enum(['', 'party', 'two', 'three', 'four']) }),
  z.object({ m: z.literal('brush'), who, at: squares, to: z.enum(['+', '-', '.']) }),
  z.object({ m: z.literal('forget'), who, at: squares }),
  z.object({
    m: z.literal('step'),
    id: cid,
    dx: by1,
    dy: by1,
    from: z.tuple([square, square]),
    through: z.boolean().optional(),
  }),
  z.object({
    m: z.literal('lay'),
    id: cid,
    name: label,
    shape: z.object({
      kind: z.enum(['ball', 'cube', 'cone', 'line', 'around']),
      feet: z.number().min(2.5).max(400),
      wide: z.number().min(5).max(100).optional(),
      self: z.boolean().optional(),
    }),
    to: z.tuple([z.number().min(0).max(MAX_SIDE), z.number().min(0).max(MAX_SIDE)]),
    slow: z.boolean().optional(),
    smoke: z.boolean().optional(),
  }),
  z.object({ m: z.literal('unlay'), id: cid, area: cid }),
  z.object({ m: z.literal('rise'), id: cid, by: z.number().int().min(-1000).max(1000).multipleOf(5) }),
  z.object({ m: z.literal('leap'), id: cid, to: z.tuple([square, square]), far: z.boolean().optional() }),
  z.object({
    m: z.literal('blink'),
    id: cid,
    to: z.tuple([square, square]),
    feet: z.number().int().min(5).max(10000).optional(),
  }),
  z.object({ m: z.literal('back'), id: cid }),
  z.object({ m: z.literal('dash'), id: cid }),
  z.object({ m: z.literal('stand'), id: cid }),
  z.object({ m: z.literal('hide'), id: cid, die: z.number().int().min(1).max(20).optional() }),
  z.object({ m: z.literal('reveal'), id: cid }),
  z.object({ m: z.literal('vanish'), id: cid, on: z.boolean() }),
  z.object({
    m: z.literal('door'),
    edge: z.string().max(12),
    to: z.enum(['open', 'door', 'locked']),
    id: cid.optional(),
  }),
  z.object({ m: z.literal('area'), put: area }),
  z.object({ m: z.literal('area-off'), id: cid }),
  z.object({
    m: z.literal('area-move'),
    id: cid,
    dx: z.number().int().min(-MAX_SIDE).max(MAX_SIDE),
    dy: z.number().int().min(-MAX_SIDE).max(MAX_SIDE),
  }),
  z.object({ m: z.literal('area-turn'), id: cid, about: z.enum(['self', 'map']) }),
  z.object({ m: z.literal('floor'), put: z.object(floorPlan).partial().nullable() }),
  z.object({ m: z.literal('tiles'), at: z.array(spot).max(LONG), to: z.enum(['.', '!', 'o', '#']) }),
  z.object({ m: z.literal('fall'), only: z.enum(['drop', 'warn']).optional() }),
  z.object({ m: z.literal('rooms'), put: rooms }),
  z.object({ m: z.literal('rooms-off'), keep: z.boolean().optional(), home: z.boolean().optional() }),
  z.object({ m: z.literal('rooms-home') }),
  z.object({
    m: z.literal('slide'),
    line: z.enum(['row', 'col']),
    n: z.number().int().min(0).max(39),
    by: z.union([z.literal(1), z.literal(-1)]),
  }),
  z.object({ m: z.literal('turn-room'), room: z.number().int().min(0).max(1599) }),
  z.object({ m: z.literal('thing'), put: thing }),
  z.object({ m: z.literal('thing-off'), id: cid }),
  z.object({ m: z.literal('give'), thing: cid, to: z.string().max(80) }),
  z.object({ m: z.literal('take'), id: cid, thing: cid }),
  z.object({ m: z.literal('leave'), id: cid, thing: cid }),
  z.object({
    m: z.literal('loot'),
    id: cid,
    thing: cid,
    picks: z
      .array(z.object({ id: cid, n: z.number().int().min(1).max(9999) }))
      .min(1)
      .max(60),
  }),
  z.object({ m: z.literal('consume'), id: cid, thing: cid }),
  z.object({ m: z.literal('snatch'), id: cid, thing: cid, die: z.number().int().min(1).max(20).optional() }),
]);
const vote = z.object({ favor: cid, who: cid.optional(), at: z.tuple([square, square]).optional() });
const favors = z
  .array(
    z.object({
      id: cid,
      name: label,
      text: z.string().max(500),
      on: z.enum(['who', 'square', 'none']),
      tag: small.optional(),
      thing: z.object({ name: label, color, heals: healDice.optional() }).optional(),
    }),
  )
  .max(12);
const audience = z.object({
  favors,
  fresh: z.boolean().optional(),
  votes: z.record(cid, vote),
  last: vote.extend({ round: count, name: label }).optional(),
});
const tally = z.object({
  id: cid,
  name: label,
  each: z.boolean().optional(),
  from: whole,
  max: whole.optional(),
  show: z.enum(['all', 'own', 'dm']),
});
const stats = z.object({
  rounds: count,
  ms: z.number(),
  dm: z.number(),
  people: z.array(z.object({ name, rounds: count, ms: z.number() })).max(500),
});
const turnTime = z.number().int().min(0).max(3600);
const encounterSchema = z.object({
  format: z.literal('loreforge.encounter'),
  version: z.literal(1),
  id: cid,
  rev: count,
  edition: z.enum(['2014', '2024']),
  name: small,
  folder: small.optional(),
  notes: text.optional(),
  created: z.string().max(40),
  updated: z.string().max(40),
  running: z.boolean(),
  round: count,
  active: cid.nullable(),
  turnAt: z.number().optional(),
  ms: z.number().min(0),
  dmMs: z.number().min(0),
  combatants: z.array(combatant).max(300),
  checks: z.array(z.object({ id: cid, who: cid, dc: count, spell: small })).max(300),
  log: z.array(z.object({ at: z.string().max(40), text: z.string().max(1000) })).max(300),
  stats: stats.optional(),
  map: battleMap.optional(),
  place: z.boolean().optional(),
  ffa: z.boolean().optional(),
  more: z.number().min(0).max(10_000).optional(),
  limit: turnTime.optional(),
  audience: audience.optional(),
  passed: z.array(cid).max(100).optional(),
  tallies: z
    .array(tally.extend({ value: whole }))
    .max(30)
    .optional(),
});
const hpShown = z.enum(['words', 'taken', 'exact', 'none']);
export const settingsSchema = z.object({
  monsterHp: hpShown,
  playerHp: hpShown,
  early: z.boolean(),
  suggest: z.boolean(),
  round: z.boolean(),
  timer: z.boolean(),
  reactions: z.boolean(),
  colors: z.boolean(),
  pictures: z.boolean(),
  activeFirst: z.boolean(),
  hpFrom: z.enum(['average', 'rolled']),
  negative: z.boolean(),
  concentration: z.boolean(),
  skipDown: z.boolean(),
  group: z.enum(['none', 'name', 'sides']),
  reroll: z.boolean(),
  stats: z.enum(['none', 'dm', 'all']),
  limit: turnTime,
  watch: z.enum(['all', 'table']),
  ears: z.number().int().min(0).max(300),
  tellSeen: z.boolean(),
});
const plain = <T extends string>(...l: T[]) => l.map((x) => z.object({ do: z.literal(x) }));
const several = <T extends string>(...l: T[]) => l.map((x) => z.object({ do: z.literal(x), ids }));
const opSchema = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('add-monsters'),
    block: monster,
    qty: z.number().int().min(1).max(50),
    hp: z.enum(['average', 'rolled', 'max', 'minion']).optional(),
    hidden: z.boolean().optional(),
    side: side.optional(),
    players: z.array(cid).max(30).optional(),
    reserve: z.boolean().optional(),
  }),
  z.object({
    do: z.literal('add-quick'),
    name: name.min(1),
    hp: count,
    ac: count,
    init: whole,
    side,
    qty: z.number().int().min(1).max(50).optional(),
    exact: z.boolean().optional(),
  }),
  z.object({ do: z.literal('ffa'), on: z.boolean() }),
  z.object({ do: z.literal('more-time'), seconds: z.number().int().min(1).max(3600) }),
  z.object({ do: z.literal('limit'), seconds: turnTime.nullable() }),
  z.object({ do: z.literal('audience'), put: audience.pick({ favors: true, fresh: true }).nullable() }),
  z.object({ do: z.literal('vote'), by: cid, vote: vote.nullable() }),
  z.object({ do: z.literal('favor'), vote }),
  z.object({ do: z.literal('add-from'), combatants: z.array(combatant).max(300) }),
  ...several('add-characters', 'remove', 'duplicate', 'link', 'unlink', 'knock-out', 'finish'),
  z.object({ do: z.literal('reset'), map: putBack.optional(), close: z.boolean().optional() }),
  ...plain('clean', 'clear', 'end', 'next', 'previous', 'restore-party'),
  z.object({ do: z.literal('start'), rolls: z.record(cid, whole).optional(), out: ids.optional() }),
  z.object({ do: z.literal('fight'), ids, on: z.boolean(), reserve: z.boolean().optional() }),
  z.object({ do: z.literal('restore'), ids }),
  z.object({ do: z.literal('turn'), id: cid }),
  z.object({ do: z.literal('initiative'), set: z.record(cid, whole.nullable()) }),
  z.object({ do: z.literal('roll-initiative'), ids: ids.optional() }),
  z.object({ do: z.literal('move'), id: cid, by: z.union([z.literal(1), z.literal(-1)]) }),
  z.object({
    do: z.literal('hp'),
    ids,
    kind: z.enum(['damage', 'heal', 'temp']),
    amount: count,
    half: ids.optional(),
    from: small.optional(),
  }),
  z.object({ do: z.literal('set-hp'), id: cid, hp: whole.optional(), max: count.optional() }),
  z.object({
    do: z.literal('tag'),
    ids,
    text: small,
    hidden: z.boolean().optional(),
    of: cid.optional(),
    until: until.optional(),
    left: z.number().int().min(0).max(1000).optional(),
  }),
  z.object({ do: z.literal('untag'), id: cid, tag: cid }),
  z.object({ do: z.literal('uncondition'), id: cid, text: small }),
  z.object({ do: z.literal('concentrate'), id: cid, on: small }),
  z.object({ do: z.literal('check'), id: cid, kept: z.boolean() }),
  z.object({ do: z.literal('use'), id: cid, key: z.string().max(600), by: z.number().int().min(-100).max(100) }),
  z.object({ do: z.literal('exhaustion'), id: cid, by: z.number().int().min(-6).max(6) }),
  z.object({
    do: z.literal('set'),
    ids,
    put: z.object({
      alias: small.optional(),
      side: side.optional(),
      hidden: z.boolean().optional(),
      showAc: z.boolean().optional(),
      reserve: z.boolean().optional(),
      reaction: z.boolean().optional(),
      color: z.union([color, z.literal('')]).optional(),
      notes: text.optional(),
      image: z.union([picture, z.literal('')]).optional(),
      players: z.array(cid).max(30).optional(),
    }),
  }),
  z.object({ do: z.literal('block'), id: cid, block: monster }),
  z.object({ do: z.literal('about'), name: small.optional(), folder: small.optional(), notes: text.optional() }),
  z.object({ do: z.literal('tally'), put: tally.extend({ value: whole.optional() }) }),
  z.object({ do: z.literal('tally-off'), id: cid }),
  z.object({ do: z.literal('count'), id: cid, ids: ids.optional(), by: whole.optional(), to: whole.optional() }),
  z.object({ do: z.literal('say'), text: z.string().max(500) }),
  z.object({ do: z.literal('map'), map: mapOp }),
]);
export class Invalid extends Error {}
export function checkEncounter(data: unknown): Encounter {
  const r = encounterSchema.safeParse(data);
  if (!r.success) throw new Invalid(`That encounter isn’t valid. ${explain(r.error, data)}`);
  return r.data as Encounter;
}
export function checkOp(data: unknown): Op {
  const r = opSchema.safeParse(data);
  // the page asks for something this server has never heard of: it was started before an update
  if (r.error?.issues.some((i) => i.code === 'invalid_union' && ['do', 'map.m'].includes(i.path.join('.'))))
    throw new Invalid('The app was updated while it was running. Restart the app, then refresh this page.');
  if (!r.success) throw new Invalid(`That can’t be done. ${explain(r.error, data)}`);
  return r.data as Op;
}
export function checkPack(data: unknown): Pack {
  const r = packSchema.safeParse(data);
  if (!r.success) throw new Invalid(`That content isn’t valid. ${explain(r.error, data)}`);
  return r.data as Pack;
}
export function checkCharacter(data: unknown): Character {
  const r = characterSchema.safeParse(data);
  if (!r.success) throw new Invalid(`That character isn’t valid. ${explain(r.error, data)}`);
  return r.data as Character;
}

const rosterSchema = z
  .object({
    ids: z.array(id).min(1).max(1000),
    do: z.enum(['archive', 'unarchive', 'tag', 'untag', 'move', 'copy', 'give', 'delete']).optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    /** the campaign to move to, where none takes them out of theirs; or the profile to give them to */ to: z
      .string()
      .max(80)
      .nullish(),
  })
  .refine((b) => (b.do !== 'tag' && b.do !== 'untag') || !!b.tag, 'Write a tag of up to 40 letters.');
/** One change to several characters in a list. */
export function checkRoster(data: unknown) {
  const r = rosterSchema.safeParse(data);
  if (!r.success) throw new Invalid(`That can’t be done. ${explain(r.error, data)}`);
  return r.data;
}

// ---------------------------------------------------------------- shops and supplies

const ware = z.object({
  id: cid,
  item: z.string().max(300).optional(),
  name: z.string().trim().min(1).max(200),
  qty: count.optional(),
  price: cp.optional(),
  each: z.number().int().min(1).max(999).optional(),
  like: z
    .object({
      base: id.optional(),
      bonus: z.number().int().min(-10).max(10).optional(),
      notes: text.optional(),
    })
    .optional(),
});
const supplySet = {
  name: z.string().trim().min(1).max(100),
  about: z.string().max(4000),
  open: z.boolean(),
  who: z.array(cid).max(200),
  here: z.boolean(),
  rate: z.number().int().min(0).max(1000),
  buys: z.number().int().min(0).max(1000),
  most: z.number().int().min(0).max(999),
};
export const supplySchema = z.object({
  id: cid,
  kind: z.enum(['shop', 'supply']),
  edition: z.enum(['2014', '2024']),
  ...supplySet,
  wares: z.array(ware).max(400),
  taken: z.record(z.string(), z.record(z.string(), count)).default({}),
  log: z
    .array(
      z.object({
        id: cid,
        at: z.number(),
        who: z.string().max(200),
        name: z.string().max(200),
        what: z.string().max(200),
        ware: cid,
        entry: z.string().max(200),
        n: count,
        paid: z.number().int(),
        kind: z.enum(['took', 'gave']),
        back: z.boolean().optional(),
      }),
    )
    .max(200)
    .default([]),
});
const many = z.number().int().min(1).max(999);
const supplyOp = z.discriminatedUnion('do', [
  z.object({ do: z.literal('take'), id: cid, char: cid, ware: cid, n: many }),
  z.object({ do: z.literal('give'), id: cid, char: cid, entry: z.string().max(200), n: many }),
  z.object({
    do: z.literal('new'),
    kind: z.enum(['shop', 'supply']),
    edition: z.enum(['2014', '2024']),
    name: supplySet.name,
  }),
  z.object({ do: z.literal('set'), id: cid, put: z.object(supplySet).partial() }),
  z.object({ do: z.literal('wares'), id: cid, put: z.array(ware).max(400) }),
  z.object({ do: z.literal('wares-off'), id: cid, ids: z.array(cid).max(400) }),
  z.object({ do: z.literal('copy'), id: cid }),
  z.object({ do: z.literal('delete'), id: cid }),
  z.object({ do: z.literal('fresh'), id: cid }),
  z.object({ do: z.literal('back'), id: cid, deal: cid }),
]);
export type SupplyOp = z.infer<typeof supplyOp>;
export function checkSupplyOp(data: unknown): SupplyOp {
  const r = supplyOp.safeParse(data);
  if (!r.success) throw new Invalid(`That can’t be done. ${explain(r.error, data)}`);
  return r.data;
}
export function checkSupply(data: unknown): Supply {
  const r = supplySchema.safeParse(data);
  if (!r.success) throw new Invalid(`That shop or supply isn’t valid. ${explain(r.error, data)}`);
  return r.data;
}
