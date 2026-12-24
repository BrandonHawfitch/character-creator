/** Checks on everything that arrives from outside: characters, packs and requests. */
import { z } from 'zod';
import { checkFormula } from './formula.ts';
import { ABILITIES, PACK_LISTS, type Character, type Pack } from './types.ts';

const id = z.string().min(1).max(200).refine((s) => !['__proto__', 'constructor', 'prototype'].includes(s), 'not allowed as an id');
const name = z.string().max(200);
const text = z.string().max(200_000);
const count = z.number().int().min(0).max(1_000_000);
const formula = z.string().max(500).superRefine((s, ctx) => { const e = checkFormula(s); if (e) ctx.addIssue({ code: 'custom', message: `"${s}": ${e}` }); });
const ability = z.enum(ABILITIES);
const abilities = z.partialRecord(ability, z.number().int().min(-10).max(30));

const effect = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bonus'), target: id, value: formula, when: formula.optional() }),
  z.object({ type: z.literal('set'), target: id, value: formula, when: formula.optional() }),
  z.object({ type: z.literal('ac'), formula, shield: z.boolean().optional(), when: formula.optional() }),
  z.object({ type: z.literal('ability'), ability, value: z.number().int().min(-10).max(20), max: z.number().int().max(30).optional() }),
  z.object({ type: z.literal('proficiency'), kind: z.enum(['skill', 'save', 'armor', 'weapon', 'tool', 'language']), value: id, level: z.enum(['half', 'full', 'expertise']).optional() }),
  z.object({ type: z.literal('spell'), spell: id, ability: ability.optional(), note: name.optional(), when: formula.optional() }),
  z.object({ type: z.literal('sense'), name, range: count }),
  z.object({ type: z.literal('defense'), kind: z.enum(['resistance', 'immunity', 'vulnerability', 'condition']), value: name, when: formula.optional() }),
  z.object({ type: z.literal('advantage'), on: id, dis: z.boolean().optional(), note: text.optional(), when: formula.optional() }),
  z.object({ type: z.literal('attacks'), count: formula }),
  z.object({ type: z.literal('crit'), range: z.number().int().min(2).max(20) }),
  z.object({ type: z.literal('unarmed'), die: formula, dex: z.boolean().optional(), unarmedOnly: z.boolean().optional(), when: formula.optional() }),
]);
const effects = z.array(effect).max(100).optional();
const resource = z.object({ id, name, max: formula, reset: z.enum(['short', 'long', 'none']), shortRegain: formula.optional(), die: formula.optional(), regain: name.optional() });
const buff = z.object({ id, name, text: text.optional(), effects: z.array(effect).max(100), concentration: z.boolean().optional(), uses: id.optional(), source: name.optional() });
const action = z.object({
  id, name, time: z.enum(['action', 'bonus', 'reaction', 'free', 'special']), text: text.optional(), uses: id.optional(), cost: formula.optional(), roll: z.string().max(200).optional(), effect: z.enum(['damage', 'heal', 'temp']).optional(),
  damageType: name.optional(), save: ability.optional(), dc: formula.optional(), buff: id.optional(), spell: id.optional(), consume: z.boolean().optional(),
});
const mechanics = { actions: z.array(action).max(50).optional(), values: z.array(z.object({ name, value: formula })).max(20).optional(), effects, resources: z.array(resource).max(50).optional(), buffs: z.array(buff).max(50).optional() };
const choice: z.ZodType = z.lazy(() => z.object({
  id, label: name, kind: z.enum(['option', 'skill', 'expertise', 'ability', 'asi', 'feat', 'subclass', 'language', 'tool', 'spell', 'mastery']),
  count: formula, from: z.union([z.string().max(200), z.array(z.string().max(200)).max(1000)]).optional(), options: z.array(option).max(500).optional(),
  amount: z.number().int().optional(), grant: z.enum(['full', 'expertise']).optional(), spellLevel: z.number().int().min(0).max(9).optional(),
  maxSpellLevel: formula.optional(), repeat: z.boolean().optional(), given: z.array(id).max(50).optional(), text: text.optional(),
}));
const option: z.ZodType = z.lazy(() => z.looseObject({ id, name, text, prereq: formula.optional(), prereqText: name.optional(), choices: z.array(choice).max(50).optional(), ...mechanics }));
const feature = z.object({ id, name, level: z.number().int().min(1).max(20), text, note: name.optional(), choices: z.array(choice).max(50).optional(), ...mechanics });
const features = z.array(feature).max(300);
const caster = z.object({ ability, progression: z.enum(['full', 'half', 'half-up', 'third', 'pact']), mode: z.enum(['known', 'prepared', 'spellbook']), cantrips: formula, count: formula, list: id });
const gear = z.array(z.object({ label: z.string().max(2000), options: z.array(z.object({
  label: z.string().max(2000), items: z.array(z.object({ item: z.string().max(2000), qty: count })).max(100),
  picks: z.array(z.object({ label: z.string().max(500), count, from: z.array(id).max(1000) })).max(20).optional(), gold: z.number().optional(),
})).max(50) })).max(50).optional();
const url = z.string().max(2000).optional();
const entry = { id, name: name.min(1), url, source: name.optional(), text: text.optional() };
const strings = z.array(z.string().max(500)).max(300);

const LISTS = {
  classes: z.object({
    ...entry, hitDie: z.number().int().min(4).max(20), primary: name.optional(), saves: z.array(ability).max(6), armor: strings, weapons: strings, tools: strings.optional(),
    skills: z.object({ count, from: strings }), subclassLevel: z.number().int().min(1).max(20), subclassLabel: name.optional(), spellcasting: caster.optional(), features, equipment: gear,
    multiclass: z.object({ prereq: formula.optional(), prereqText: name.optional(), armor: strings.optional(), weapons: strings.optional(), tools: strings.optional(), skills: count.optional() }).optional(),
  }),
  subclasses: z.object({ ...entry, classId: id, spellcasting: caster.optional(), features }),
  species: z.object({ ...entry, size: name, speed: count, abilities: abilities.optional(), languages: strings.optional(), features, subspeciesLabel: name.optional(), subspeciesOptional: z.boolean().optional() }),
  subspecies: z.object({ ...entry, speciesId: id, abilities: abilities.optional(), replacesAbilities: z.boolean().optional(), speed: count.optional(), languages: strings.optional(), features }),
  backgrounds: z.object({ ...entry, skills: strings, tools: strings.optional(), languages: strings.optional(), abilityOptions: z.array(ability).optional(), feat: id.optional(), featChoices: z.record(id, strings).optional(), features, equipment: gear }),
  feats: option,
  spells: z.object({
    ...entry, level: z.number().int().min(0).max(9), school: name, classes: strings, time: z.string().max(1000), range: name, components: name, material: z.string().max(2000).optional(), duration: name,
    concentration: z.boolean().optional(), ritual: z.boolean().optional(), text, higher: text.optional(), attack: z.enum(['melee', 'ranged']).optional(), save: name.optional(), damageType: name.optional(),
    dice: z.record(z.string(), z.string().max(100)).optional(), heals: z.boolean().optional(), buff: id.optional(),
  }),
  items: z.object({
    ...entry, kind: z.enum(['weapon', 'armor', 'shield', 'gear', 'magic']), category: name.optional(), cost: name.optional(), weight: z.number().optional(), rarity: name.optional(), attunement: z.boolean().optional(), ...mechanics,
    base: z.array(id).max(200).optional(), bonus: z.number().int().min(-10).max(10).optional(), attuneIf: formula.optional(), attuneText: name.optional(),
    weapon: z.object({ dice: name, type: name, versatile: name.optional(), martial: z.boolean().optional(), ranged: z.boolean().optional(), range: name.optional(), properties: strings, mastery: name.optional() }).optional(),
    armor: z.object({ kind: z.enum(['light', 'medium', 'heavy']), base: z.number(), dexMax: z.number().optional(), strength: z.number().optional(), stealthDis: z.boolean().optional() }).optional(),
  }),
  optionSets: z.object({ id, name, url, text: text.optional(), source: name.optional(), options: z.array(option).max(2000) }),
  buffs: buff,
};
export const packSchema = z.object({
  format: z.literal('loreforge.pack'), version: z.literal(1), id: z.string().regex(/^[a-z0-9-]{1,80}$/, 'use lower-case letters, digits and hyphens'), name: name.min(1), edition: z.enum(['2014', '2024']),
  description: z.string().max(5000).optional(), license: z.string().max(5000).optional(), addedBy: id.optional(),
  ...Object.fromEntries(PACK_LISTS.map((l) => [l, z.array(LISTS[l] as z.ZodType).max(5000).optional()])),
});

const strs = z.array(z.string().max(300)).max(500);
export const characterSchema = z.object({
  format: z.literal('loreforge.character'), version: z.literal(1), id: z.string().max(80), rev: count, edition: z.enum(['2014', '2024']), ownerId: z.string().max(80), name,
  created: z.string().max(40), updated: z.string().max(40),
  details: z.object({ alignment: name.optional(), appearance: text.optional(), personality: text.optional(), backstory: text.optional(), notes: text.optional() }),
  build: z.object({
    species: id.optional(), subspecies: id.optional(), background: id.optional(),
    abilities: z.object({ method: z.enum(['array', 'points', 'roll', 'manual']), base: z.partialRecord(ability, z.number().int().min(1).max(30)), rolls: z.array(z.number().int()).max(6).optional() }),
    levels: z.array(z.object({ class: id, hp: z.union([z.literal('max'), z.literal('avg'), z.number().int().min(1).max(20)]) })).max(20),
    choices: z.record(z.string().max(600), strs), done: z.boolean().optional(),
    gear: z.object({ ids: strs, gold: z.number(), class: id.optional(), background: id.optional() }).optional(), gearOpen: z.literal(true).optional(),
  }),
  inventory: z.array(z.object({ id, item: z.string().max(300).optional(), name: z.string().max(500).optional(), qty: count, equipped: z.boolean().optional(), attuned: z.boolean().optional(), bonus: z.number().int().min(-10).max(10).optional(), base: id.optional(), notes: text.optional() })).max(1000),
  coins: z.object({ cp: count, sp: count, ep: count, gp: count, pp: count }),
  spells: z.record(id, z.object({ known: strs, prepared: strs })),
  overrides: z.record(z.string().max(300), z.number().min(-1000).max(10_000)),
  play: z.object({
    hp: z.number().int().min(0).max(10_000).nullable(), temp: count, slotsUsed: z.record(z.string(), count), pactUsed: count, resourcesUsed: z.record(z.string().max(300), count), hitDiceUsed: z.record(z.string().max(10), count),
    conditions: z.array(name).max(50), exhaustion: z.number().int().min(0).max(10), concentration: z.object({ spell: id, name }).nullable(), death: z.object({ success: z.number().int().min(0).max(3), fail: z.number().int().min(0).max(3) }),
    inspiration: z.boolean(), buffs: strs, turn: z.object({ round: count, action: z.boolean(), bonus: z.boolean(), reaction: z.boolean() }).nullable(), log: z.array(z.object({ at: z.string().max(40), text: z.string().max(1000) })).max(200),
  }),
});

const explain = (e: z.ZodError, root: unknown) => e.issues.slice(0, 5).map((i) => {
  const [list, n] = i.path;
  const at = typeof n === 'number' ? (root as Record<string, { name?: string }[]>)[String(list)]?.[n]?.name : undefined;
  return `${at ? `${at}, ${i.path.slice(2).join('.')}` : i.path.join('.') || 'file'}: ${i.message}`;
}).join('; ');
export class Invalid extends Error {}
export function checkPack(data: unknown): Pack { const r = packSchema.safeParse(data); if (!r.success) throw new Invalid(`That content isn’t valid. ${explain(r.error, data)}`); return r.data as Pack; }
export function checkCharacter(data: unknown): Character { const r = characterSchema.safeParse(data); if (!r.success) throw new Invalid(`That character isn’t valid. ${explain(r.error, data)}`); return r.data as Character; }
