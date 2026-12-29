/** Builds content/srd-2014.json and content/srd-2024.json from sources/5e-database plus scripts/mechanics.ts. */
import fs from 'node:fs';
import path from 'node:path';
import { ARTISAN_TOOLS, INSTRUMENTS } from '../shared/engine.ts';
import {
  ABILITIES,
  SKILLS,
  type Ability,
  type Background,
  type ClassDef,
  type Edition,
  type Effect,
  type Feat,
  type Feature,
  type GearChoice,
  type GearOption,
  type Item,
  type Monster,
  type Option,
  type Power,
  type Pack,
  type Species,
  type Spell,
  type Spellcasting,
  type Subclass,
  type Subspecies,
} from '../shared/types.ts';
import { ordinal, slug, stepFormula } from '../shared/util.ts';
import { itemMechanics } from '../shared/import/items.ts';
import { applyTexts } from './library.ts';
import { DASHES, ELSEWHERE, JOINED, REPAIRS, TYPOS } from './repairs.ts';
import * as M from './mechanics.ts';
import { SUMMONS } from './summons.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const root = path.join(import.meta.dirname, '..');
const load = (y: Edition, f: string): any[] =>
  JSON.parse(fs.readFileSync(path.join(root, 'sources/5e-database', y, `5e-SRD-${f}.json`), 'utf8'));

/** Repairs text that was lifted from a PDF: words split by line-end hyphens, stray breaks. */
const clean = (t: unknown): string =>
  (Array.isArray(t) ? t.join('\n\n') : String(t ?? ''))
    // a word split at the end of a line, unless it had a hyphen of its own
    .replace(/(\d(?:st|nd|rd|th)|\bfast|\btwo)- ([a-z])/g, '$1-$2')
    .replace(/([a-z])- (?!and\b|or\b|to\b)([a-z])/g, '$1$2')
    .replace(/([a-z,;])\n(?=[a-z])/g, '$1 ')
    .replace(/([a-z,)])--(?=[a-z])/gi, '$1—')
    .replace(/\n {2}(?=\S)/g, '\n\n')
    .replace(/\*\*\*(.+?)\*\*\*/g, '**$1**')
    .trim();

/** what a 2024 tool is for: the data has it in pieces */
const toolText = (e: any): string => {
  const uses = (M.TOOL_USES_2024[e.index] ?? (e.utilize ?? []).map((u: any) => [u.name, u.dc.dc_value])).map(
    ([name, dc]: [string, number], i: number) => {
      const n = name.replace(/^[\s:]+/, '');
      return `${i ? n[0].toLowerCase() : n[0].toUpperCase()}${n.slice(1)} (DC ${dc})`;
    },
  );
  const made = [...new Set((e.craft ?? []).map((c: any) => c.name.replace(/^([\w ]+), ([\w ]+)$/, '$2 $1')))];
  return [
    `**Ability:** ${{ str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }[e.ability.index as string]}`,
    uses.length ? `**Utilize:** ${uses.join(', or ')}` : '',
    made.length ? `**Craft:** ${made.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
};

const ARMOR_PROF: Record<string, string[]> = {
  'all-armor': ['light', 'medium', 'heavy'],
  'light-armor': ['light'],
  'medium-armor': ['medium'],
  'heavy-armor': ['heavy'],
  shields: ['shield'],
};
const WEAPON_PROF: Record<string, string> = {
  'simple-weapons': 'simple',
  'martial-weapons': 'martial',
  'crossbows-light': 'crossbow-light',
  'hand-crossbows': 'crossbow-hand',
  staffs: 'quarterstaff',
};
const TOOL_NAMES: Record<string, string> = {
  'herbalism-kit': 'Herbalism kit',
  'thieves-tools': "Thieves' tools",
  'tool-thieves-tools': "Thieves' tools",
};
function profs(list: any[] = []) {
  const out = { armor: [] as string[], weapons: [] as string[], tools: [] as string[] };
  for (const { index: i } of list) {
    if (i.startsWith('saving') || i.startsWith('skill')) continue;
    if (ARMOR_PROF[i]) out.armor.push(...ARMOR_PROF[i]);
    else if (TOOL_NAMES[i]) out.tools.push(TOOL_NAMES[i]);
    else out.weapons.push(WEAPON_PROF[i] ?? i.replace(/s$/, ''));
  }
  return out;
}

const ASI: Record<string, number[]> = { fighter: [4, 6, 8, 12, 14, 16, 19], rogue: [4, 8, 10, 12, 16, 19] };
const SUB_LEVEL_14: Record<string, number> = { cleric: 1, sorcerer: 1, warlock: 1, druid: 2, wizard: 2 };
const SUB_LABEL_14: Record<string, string> = {
  barbarian: 'Primal Path',
  bard: 'Bard College',
  cleric: 'Divine Domain',
  druid: 'Druid Circle',
  fighter: 'Martial Archetype',
  monk: 'Monastic Tradition',
  paladin: 'Sacred Oath',
  ranger: 'Ranger Archetype',
  rogue: 'Roguish Archetype',
  sorcerer: 'Sorcerous Origin',
  warlock: 'Otherworldly Patron',
  wizard: 'Arcane Tradition',
};
/** 2014 SRD subclass names are shortened in the source. */
const SUB_NAME_14: Record<string, string> = {
  berserker: 'Path of the Berserker',
  lore: 'College of Lore',
  life: 'Life Domain',
  land: 'Circle of the Land',
  'open-hand': 'Way of the Open Hand',
  devotion: 'Oath of Devotion',
  draconic: 'Draconic Bloodline',
  fiend: 'The Fiend',
  evocation: 'School of Evocation',
};

function build(y: Edition): Pack {
  const mech: Record<string, any> = y === '2014' ? M.MECHANICS_2014 : M.MECHANICS_2024;
  const used = new Set<string>();
  const spellIndex = new Map(load(y, 'Spells').map((s) => [s.name.toLowerCase(), s.index]));
  const spellName = new Map(load(y, 'Spells').map((s) => [s.index, s.name]));
  /** The table of spells a subclass brings, by class level. */
  const spellTable = (head: string, list: { level: number; spell: string }[], at = (n: number) => String(n)) =>
    [
      `| ${head} | Spells |`,
      ...[...new Set(list.map((a) => a.level))].map(
        (l) =>
          `| ${at(l)} | ${list
            .filter((a) => a.level === l)
            .map((a) => spellName.get(a.spell))
            .join(', ')} |`,
      ),
    ].join('\n');
  const apply = (id: string, f: Feature): Feature | null => {
    if (id in mech) {
      used.add(id);
      return mech[id] === null ? null : { ...f, ...mech[id] };
    }
    return f;
  };
  const rawFeatures = load(y, 'Features');
  const levels = load(y, 'Levels');
  const categories = Object.fromEntries(
    load(y, 'Equipment-Categories').map((c) => [c.index, c.equipment.map((e: any) => e.index)]),
  );

  // ---- items
  const items: Item[] = [];
  for (const e of load(y, 'Equipment')) {
    const cats: string[] = (e.equipment_categories ?? [e.equipment_category]).map((c: any) => c.index);
    const it: Item = {
      id: e.index,
      name: e.name,
      kind: 'gear',
      category:
        (e.gear_category ?? e.tool_category ?? e.vehicle_category)?.name ??
        e.gear_category ??
        e.tool_category ??
        e.vehicle_category ??
        e.equipment_categories?.[0]?.name ??
        e.equipment_category?.name,
      cost: e.cost ? `${e.cost.quantity} ${e.cost.unit}` : undefined,
      weight: e.weight,
      text: clean(e.desc ?? e.description) || undefined,
    };
    if (e.contents?.length)
      it.text = [
        it.text,
        `Contains: ${e.contents.map((c: any) => `${c.item.name}${c.quantity > 1 ? ` (${c.quantity})` : ''}`).join(', ')}.`,
      ]
        .filter(Boolean)
        .join('\n\n');
    if (e.damage || cats.includes('weapon') || cats.includes('weapons')) {
      const ranged = e.weapon_range === 'Ranged' || cats.includes('ranged-weapons');
      const r = e.throw_range ?? (ranged ? e.range : undefined);
      it.kind = 'weapon';
      it.weapon = {
        dice: e.damage?.damage_dice ?? '0',
        type: (e.damage?.damage_type?.name ?? '').toLowerCase(),
        versatile: e.two_handed_damage?.damage_dice,
        martial: e.weapon_category === 'Martial' || cats.includes('martial-weapons') || undefined,
        ranged: ranged || undefined,
        range: r ? `${r.normal}${r.long ? `/${r.long}` : ''} ft` : undefined,
        properties: (e.properties ?? []).map((p: any) => p.name).filter((p: string) => p !== 'Monk'),
        mastery: e.mastery?.name,
      };
      it.category = `${it.weapon.martial ? 'Martial' : 'Simple'} ${ranged ? 'ranged' : 'melee'} weapon`;
    } else if (e.armor_class) {
      const kind = (e.armor_category ?? cats.find((c) => /(light|medium|heavy)-armor|shields/.test(c)) ?? '')
        .toLowerCase()
        .replace('-armor', '')
        .replace('shields', 'shield')
        // armor that caps Dexterity at 2 is medium, whatever the data files it under
        .replace('light', e.armor_class.max_bonus ? 'medium' : 'light');
      if (kind === 'shield') {
        it.kind = 'shield';
        it.category = 'Shield';
      } else {
        it.kind = 'armor';
        it.category = `${kind[0].toUpperCase()}${kind.slice(1)} armor`;
        it.armor = {
          kind,
          base: e.armor_class.base,
          dexMax: kind === 'heavy' ? 0 : kind === 'medium' ? 2 : undefined,
          strength: e.str_minimum || undefined,
          stealthDis: e.stealth_disadvantage || undefined,
        };
      }
    }
    if (e.ability && !it.text) it.text = toolText(e);
    const { weapon, ...right } = M.ITEM_FIXES[y][it.id] ?? {};
    if (weapon && it.weapon) Object.assign(it.weapon, weapon);
    items.push({ ...it, ...right });
  }
  for (const e of load(y, 'Magic-Items')) {
    if (items.some((i) => i.id === e.index) || e.variants?.length) continue;
    const text = clean(e.desc);
    items.push({
      id: e.index,
      name: e.name,
      kind: 'magic',
      category: e.equipment_category?.name,
      rarity: e.rarity?.name,
      attunement: e.attunement ?? /requires attunement/i.test(text.slice(0, 160)),
      text,
    });
  }

  // ---- starting equipment
  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? id.replace(/-/g, ' ');
  function gear(o: any, into: GearOption): void {
    if (!o) return;
    // a kind of thing ("Holy Symbols") is a choice between everything of that kind
    if (o.option_type === 'counted_reference' && categories[o.of.index] && !items.some((i) => i.id === o.of.index))
      (into.picks ??= []).push({
        label: M.KIND_NAMES[o.of.index] ?? o.of.name,
        count: o.count,
        from: categories[o.of.index],
      });
    else if (o.option_type === 'counted_reference') into.items.push({ item: o.of.index, qty: o.count });
    else if (o.option_type === 'money') into.gold = (into.gold ?? 0) + o.count / (o.unit === 'sp' ? 10 : 1);
    else if (o.option_type === 'multiple') o.items.forEach((x: any) => gear(x, into));
    else if (o.option_type === 'choice') {
      const from = o.choice.from;
      const ids =
        from.option_set_type === 'equipment_category'
          ? (categories[from.equipment_category.index] ?? [])
          : (from.options ?? [])
              .flatMap((x: any) =>
                x.choice ? (categories[x.choice.from.equipment_category?.index] ?? []) : [x.of?.index ?? x.item?.index],
              )
              .filter(Boolean);
      (into.picks ??= []).push({
        label: M.KIND_NAMES[from.equipment_category?.index] ?? o.choice.desc ?? from.equipment_category?.name ?? 'item',
        count: o.choice.choose,
        from: ids,
      });
    }
  }
  const describe = (g: GearOption) =>
    [
      ...g.items.map((i) => `${itemName(i.item)}${i.qty > 1 ? ` ×${i.qty}` : ''}`),
      ...(g.picks ?? []).map((p) => p.label),
      ...(g.gold ? [`${g.gold} gp`] : []),
    ].join(', ');
  /** The source's options with what it missed put in. */
  const mended = (cls: string, options: any[] = []) => {
    const fix = M.GEAR_FIXES[y]?.[cls];
    // the 2014 paladin's "any simple melee weapon" points at every simple weapon
    if (y === '2014' && cls === 'paladin')
      options = JSON.parse(
        JSON.stringify(options)
          .replace(/"simple-weapons"/g, '"simple-melee-weapons"')
          .replace(/any simple weapon/g, 'any simple melee weapon'),
      );
    if (fix)
      options[0].from.options[0].items.splice(fix[0], fix[1], {
        option_type: 'counted_reference',
        count: 1,
        of: { index: fix[2], name: fix[2] },
      });
    return options;
  };
  function gearChoices(fixed: any[] = [], choices: any[] = [], gold?: any): GearChoice[] {
    const out: GearChoice[] = [];
    if (fixed.length || gold) {
      const g: GearOption = {
        label: '',
        items: fixed.map((f) => ({ item: f.equipment.index, qty: f.quantity })),
        ...(gold ? { gold: gold.quantity } : {}),
      };
      g.label = describe(g);
      out.push({ label: 'You also start with', options: [g] });
    }
    for (const c of choices) {
      const opts =
        c.from.option_set_type === 'equipment_category' ? [{ option_type: 'choice', choice: c }] : c.from.options;
      const options = opts
        .map((o: any) => {
          const g: GearOption = { label: '', items: [] };
          gear(o, g);
          g.label = describe(g);
          return g;
        })
        .filter((g: GearOption) => g.label);
      if (options.length) out.push({ label: clean(c.desc) || 'Choose one', options });
    }
    return out;
  }

  // ---- classes
  const text = (f: any) => clean(f.desc ?? f.description);
  const optionFrom = (f: any): Option => {
    const name = f.name.replace(/^.*?: /, '').replace(/^Dragon Ancestor /, '');
    const need = (f.prerequisites ?? [])
      .map((p: any) =>
        p.type === 'level'
          ? { f: `classLevel >= ${p.level}`, t: `level ${p.level}` }
          : p.type === 'feature'
            ? { f: `has('${p.feature.split('/').pop()}')`, t: p.feature.split('/').pop().replace(/-/g, ' ') }
            : null,
      )
      .filter(Boolean);
    return {
      id: slug(f.index.replace(/^(eldritch-invocation|metamagic)-/, '')),
      name,
      text: text(f),
      ...(need.length
        ? { prereq: need.map((n: any) => n.f).join(' and '), prereqText: need.map((n: any) => n.t).join(', ') }
        : {}),
      ...(M.INVOCATION_EFFECTS_2014[f.index.replace('eldritch-invocation-', '')] ?? {}),
    };
  };
  const childIds = new Set<string>(
    rawFeatures
      .flatMap((f) => (f.feature_specific?.subfeature_options?.from.options ?? []).map((o: any) => o.item.index))
      .concat(rawFeatures.filter((f) => f.parent || /^eldritch-invocation-/.test(f.index)).map((f) => f.index)),
  );

  const featureOf = (f: any, level: number): Feature | null => {
    if (M.HIDE.test(f.index)) return null;
    const out: Feature = { id: f.index, name: f.name.replace(/ \((One|Two|Three) .*\)$/i, ''), level, text: text(f) };
    const sub = f.feature_specific?.subfeature_options;
    if (sub && !(f.index in mech)) {
      const kids = sub.from.options.map((o: any) => rawFeatures.find((x) => x.index === o.item.index)).filter(Boolean);
      out.choices = [
        {
          id: f.index,
          label: out.name,
          kind: 'option',
          count: String(sub.choose),
          options: kids.map((k: any) => {
            const o = optionFrom(k);
            const dmg = /^dragon-ancestor-.*---(\w+)-damage$/.exec(k.index)?.[1];
            if (dmg) o.text = `Associated damage type: ${dmg}.`;
            const terrain = k.index.startsWith('circle-of-the-land-')
              ? load(y, 'Subclasses')
                  .find((s) => s.index === 'land')
                  .spells.filter((s: any) => s.prerequisites.some((p: any) => p.index === k.index))
              : [];
            if (terrain.length) {
              o.text = spellTable(
                'Druid level',
                terrain.map((s: any) => ({
                  level: Number(
                    s.prerequisites
                      .find((p: any) => p.type === 'level')
                      .index.split('-')
                      .pop(),
                  ),
                  spell: s.spell.index,
                })),
              );
              o.effects = terrain.map((s: any): Effect => ({
                type: 'spell',
                spell: s.spell.index,
                when: `classLevel >= ${s.prerequisites
                  .find((p: any) => p.type === 'level')
                  .index.split('-')
                  .pop()}`,
              }));
            }
            return o;
          }),
        },
      ];
    }
    return apply(f.index, out);
  };

  const classes: ClassDef[] = load(y, 'Classes').map((c): ClassDef => {
    const lv = levels.filter((l) => l.class.index === c.index && !l.subclass).sort((a, b) => a.level - b.level);
    const sc = (k: string) => lv.map((l) => l.spellcasting?.[k] ?? 0);
    const p = profs(c.proficiencies);
    const mp = profs(c.multi_classing?.proficiencies);
    const pre = c.multi_classing?.prerequisites ?? c.multi_classing?.prerequisite_options?.from.options ?? [];
    const joiner = c.multi_classing?.prerequisites ? ' and ' : ' or ';
    const skillChoice = c.proficiency_choices.find((x: any) => JSON.stringify(x).includes('skill-'));
    const spellAbility = c.spellcasting?.spellcasting_ability.index as Ability | undefined;
    let spellcasting: Spellcasting | undefined;
    if (spellAbility) {
      const half = c.index === 'paladin' || c.index === 'ranger';
      const known = sc('spells_known');
      const isPact = c.index === 'warlock';
      const count =
        y === '2024'
          ? stepFormula(sc('prepared_spells'))
          : c.index === 'paladin'
            ? `max(1, floor(classLevel / 2) + ${spellAbility})`
            : known.some(Boolean)
              ? stepFormula(
                  c.index === 'bard' ? known.map((n, i) => n - (i >= 17 ? 6 : i >= 13 ? 4 : i >= 9 ? 2 : 0)) : known,
                )
              : `max(1, classLevel + ${spellAbility})`;
      spellcasting = {
        ability: spellAbility,
        progression: isPact ? 'pact' : half ? (y === '2024' ? 'half-up' : 'half') : 'full',
        mode:
          c.index === 'wizard'
            ? 'spellbook'
            : y === '2014' && known.some(Boolean)
              ? 'known'
              : y === '2024' && ['bard', 'sorcerer', 'warlock'].includes(c.index)
                ? 'known'
                : 'prepared',
        cantrips: stepFormula(sc('cantrips_known')),
        count,
        list: c.index,
        ...M.SPELL_FIXES[y]?.[c.index],
      };
    }
    const features: Feature[] = [];
    for (const f of rawFeatures) {
      if (f.class.index !== c.index || f.subclass || childIds.has(f.index)) continue;
      const level = typeof f.level === 'number' ? f.level : Number(f.level.index.split('-').pop());
      const made = featureOf(f, level);
      if (!made) continue;
      // the 2014 feature is only its introduction; the rules are kept with the class
      if (y === '2014' && c.spellcasting?.info && /^(spellcasting-|pact-magic$)/.test(f.index))
        made.text = [made.text, ...c.spellcasting.info.map((i: any) => `**${i.name}.** ${clean(i.desc)}`)].join('\n\n');
      features.push(made);
    }
    for (const l of ASI[c.index] ?? [4, 8, 12, 16, 19]) {
      if (y === '2024' && l === 19) continue;
      features.push({
        id: `asi-${l}`,
        name: 'Ability Score Improvement',
        level: l,
        text: 'Increase one ability score by 2, or two by 1, to a maximum of 20. Or take a feat instead.',
        choices: [{ id: `asi-${l}`, label: 'Ability increase or feat', kind: 'asi', count: '1' }],
      });
    }
    if (y === '2024')
      features.push({
        id: 'epic-boon',
        name: 'Epic Boon',
        level: 19,
        text: 'You gain an Epic Boon feat, or another feat you qualify for.',
        choices: [{ id: 'epic-boon', label: 'Epic Boon', kind: 'feat', from: 'epic-boon', count: '1' }],
      });
    const extra = c.proficiency_choices.find((x: any) => x !== skillChoice);
    if (extra)
      features.push({
        id: `${c.index}-tools`,
        name: 'Tool proficiencies',
        level: 1,
        text: clean(extra.desc).replace('â€™', '’'),
        choices: [
          {
            id: 'tools',
            label: 'Tool proficiencies',
            kind: 'tool',
            count: String(extra.choose),
            from: c.index === 'bard' ? INSTRUMENTS : [...ARTISAN_TOOLS, ...INSTRUMENTS],
          },
        ],
      });
    features.sort((a, b) => a.level - b.level);
    const rogue24 = y === '2024' && c.index === 'rogue';
    const monk24 = y === '2024' && c.index === 'monk';
    return {
      id: c.index,
      name: c.name,
      hitDie: c.hit_die,
      primary: c.primary_ability?.desc,
      saves: c.saving_throws.map((s: any) => s.index),
      armor: p.armor,
      weapons: rogue24
        ? ['simple', 'martial-finesse', 'martial-light']
        : monk24
          ? ['simple', 'martial-light']
          : p.weapons,
      tools: p.tools,
      skills: {
        count: skillChoice.choose,
        from: skillChoice.from.options
          .map((o: any) => o.item.index.replace('skill-', ''))
          .filter((s: string) => SKILLS[s]),
      },
      multiclass: {
        prereq: pre.map((r: any) => `${r.ability_score.index}Score >= ${r.minimum_score}`).join(joiner) || undefined,
        prereqText: pre.map((r: any) => `${r.ability_score.name} ${r.minimum_score}`).join(joiner),
        armor: mp.armor,
        weapons: mp.weapons,
        tools: mp.tools,
        skills: ['bard', 'ranger', 'rogue'].includes(c.index) ? 1 : undefined,
      },
      subclassLevel: y === '2024' ? 3 : (SUB_LEVEL_14[c.index] ?? 3),
      subclassLabel: y === '2014' ? SUB_LABEL_14[c.index] : `${c.name} subclass`,
      spellcasting,
      features,
      equipment: gearChoices(c.starting_equipment, mended(c.index, c.starting_equipment_options)),
    };
  });

  // ---- subclasses
  const subclasses: Subclass[] = load(y, 'Subclasses').map((s): Subclass => {
    const id = y === '2014' ? slug(SUB_NAME_14[s.index] ?? s.name) : s.index;
    const features: Feature[] = [];
    for (const f of rawFeatures) {
      if (f.subclass?.index !== s.index || childIds.has(f.index)) continue;
      const made = featureOf(f, typeof f.level === 'number' ? f.level : Number(f.level.index.split('-').pop()));
      if (made) features.push(made);
    }
    const always: { level: number; spell: string }[] = [];
    if (y === '2014' && s.index !== 'land')
      for (const x of s.spells ?? [])
        always.push({ level: Number(x.prerequisites[0].index.split('-').pop()), spell: x.spell.index });
    // the source leaves one out
    if (id === 'life-domain') always.push({ level: 7, spell: 'guardian-of-faith' });
    if (y === '2024') {
      for (const f of features) {
        if (!/-spells$/.test(f.id) || f.id.startsWith('land')) continue;
        for (const m of f.text
          .replace(/ (\d+) \| /g, '\n$1 | ')
          .replace(/’/g, "'")
          .replace('Shielf', 'Shield')
          .matchAll(/^(\d+)\s*[|/]\s*(.+?)\|?$/gm))
          for (const n of m[2].split(',')) {
            const hit = spellIndex.get(n.trim().toLowerCase());
            if (hit) always.push({ level: Number(m[1]), spell: hit });
            else console.warn(`  ${y} ${id}: spell not found: ${n}`);
          }
      }
      const land = features.find((f) => f.id === 'land-circle-of-the-land-spells');
      if (land) {
        // the source's tables lack three cantrips and spells
        land.text = land.text
          .replace('Fog Cloud, Hold Person\n', 'Fog Cloud, Hold Person, Ray of Frost\n')
          .replace('/ Misty Step\n', '/ Misty Step, Shocking Grasp, Sleep\n');
        land.choices = [
          {
            id: 'land',
            label: 'Type of land',
            kind: 'option',
            count: '1',
            options: ['Arid', 'Polar', 'Temperate', 'Tropical'].map((n): Option => {
              const block = land.text.split(new RegExp(`${n} Land`))[1]?.split(/\w+ Land\b/)[0] ?? '';
              const got = [...block.matchAll(/^(\d+)\s*[|/]\s*(.+?)$/gm)]
                .flatMap((m) =>
                  m[2].split(',').map((x) => ({
                    level: Number(m[1]),
                    id: spellIndex.get(x.replace(/\|/g, '').trim().toLowerCase()),
                  })),
                )
                .filter((x) => x.id);
              return {
                id: slug(n),
                name: n,
                text: spellTable(
                  'Druid level',
                  got.map((g) => ({ level: g.level, spell: g.id! })),
                ),
                effects: got.map((g): Effect => ({ type: 'spell', spell: g.id!, when: `classLevel >= ${g.level}` })),
              };
            }),
          },
        ];
      }
    }
    if (always.length) {
      const effects = always.map((a): Effect => ({ type: 'spell', spell: a.spell, when: `classLevel >= ${a.level}` }));
      const host = features.find((f) => /-spells$/.test(f.id));
      // the Fiend's 2014 list only widens what a warlock may choose
      if (s.index === 'fiend' && y === '2014')
        features.unshift({
          id: 'fiend-expanded-spells',
          name: 'Expanded Spell List',
          level: 1,
          text: `The Fiend lets you choose from an expanded list of spells when you learn a warlock spell. These are added to the warlock spell list for you.\n\n${spellTable(
            'Spell level',
            always.map((a) => ({ ...a, level: (a.level + 1) / 2 })),
            ordinal,
          )}`,
          effects: [{ type: 'spell-list', spells: always.map((a) => a.spell) }],
        });
      else if (host) host.effects = effects;
      else
        features.unshift({
          id: `${id}-spells`,
          name: 'Always-prepared spells',
          level: always[0].level,
          text: `You always have these spells prepared once you reach their level in this class. They don’t count against the number you can prepare, and they are spells of your class even if they aren’t on its list.\n\n${spellTable(`${s.class.name} level`, always)}`,
          effects,
        });
    }
    return {
      id,
      name: y === '2014' ? (SUB_NAME_14[s.index] ?? s.name) : s.name,
      classId: s.class.index,
      text: clean(s.desc ?? s.description),
      features,
    };
  });

  // ---- species
  const traits = new Map(load(y, 'Traits').map((t) => [t.index, t]));
  const traitFeature = (id: string, level = 1): Feature | null => {
    const t = traits.get(id);
    if (!t) {
      console.warn(`  ${y} trait not found: ${id}`);
      return null;
    }
    const f: Feature = { id: t.index, name: t.name, level, text: text(t) };
    const spell = /^lineage-spell-(.+)$/.exec(id)?.[1];
    if (spell)
      f.effects = [{ type: 'spell', spell, note: level > 1 ? 'once per long rest without a slot' : undefined }];
    const res = /resistance-(acid|cold|fire|lightning|poison|necrotic)$/.exec(id)?.[1];
    if (res) f.effects = [{ type: 'defense', kind: 'resistance', value: res }];
    if (/^draconic-breath-weapon/.test(id)) {
      f.note = '{step(level, 1,1, 5,2, 11,3, 17,4)}d10, DC {8 + con + prof}';
      f.resources = [{ id: 'breath-weapon', name: 'Breath Weapon', max: 'prof', reset: 'long' }];
    }
    if (/^giant-ancestry-/.test(id))
      f.resources = [
        { id: 'giant-ancestry', name: t.name.replace('Giant Ancestry: ', ''), max: 'prof', reset: 'long' },
      ];
    return apply(id, f);
  };
  const list = (ids: any[]) => ids.map((t) => traitFeature(t.index, t.level)).filter((f): f is Feature => !!f);
  const speciesOptional = (id: string) => y === '2014' && id === 'human';
  const species: Species[] = load(y, y === '2014' ? 'Races' : 'Species').map((r): Species => {
    const features = list(r.traits);
    if (r.index === 'dragonborn' && y === '2014') {
      const f = features.find((x) => x.id === 'draconic-ancestry')!;
      f.choices = [
        {
          id: 'ancestry',
          label: 'Draconic ancestry',
          kind: 'option',
          count: '1',
          options: [...traits.values()]
            .filter((t) => t.parent?.index === 'draconic-ancestry')
            .map((t): Option => {
              const dmg = t.trait_specific.damage_type.index;
              return {
                id: t.index.replace('draconic-ancestry-', ''),
                name: t.name.replace(/^.*\((.+)\)$/, '$1'),
                text: `Breath weapon and resistance: ${dmg}.`,
                effects: [{ type: 'defense', kind: 'resistance', value: dmg }],
              };
            }),
        },
      ];
    }
    if (r.ability_bonus_options)
      features.unshift({
        id: `${r.index}-abilities`,
        name: 'Ability Score Increase',
        level: 1,
        text: 'Two other ability scores of your choice increase by 1.',
        choices: [
          {
            id: 'abilities',
            label: 'Ability increases',
            kind: 'ability',
            count: '2',
            from: ['str', 'dex', 'con', 'int', 'wis'],
          },
        ],
      });
    if (r.language_options)
      features.push({
        id: 'species-language',
        name: 'Extra Language',
        level: 1,
        text: 'You can speak, read and write one extra language.',
        choices: [{ id: 'language', label: 'Extra language', kind: 'language', count: '1' }],
      });
    if (y === '2024')
      features.push({
        id: 'languages',
        name: 'Languages',
        level: 1,
        text: 'You know Common and two other languages.',
        choices: [{ id: 'languages', label: 'Languages', kind: 'language', count: '2' }],
      });
    return {
      id: r.index,
      name: r.name,
      size: r.size ?? 'Medium',
      speed: r.speed,
      text: '',
      abilities: r.ability_bonuses
        ? Object.fromEntries(r.ability_bonuses.map((b: any) => [b.ability_score.index, b.bonus]))
        : undefined,
      languages: r.languages?.map((l: any) => l.name) ?? ['Common'],
      features,
      subspeciesLabel: y === '2014' ? 'Subrace' : r.subspecies?.[0]?.name.split(':')[0],
      subspeciesOptional: speciesOptional(r.index) || undefined,
    };
  });
  const subspecies: Subspecies[] = load(y, y === '2014' ? 'Subraces' : 'Subspecies').map((r): Subspecies => ({
    id: r.index,
    speciesId: (r.race ?? r.species).index,
    name: r.name.replace(/^.*?: /, ''),
    text: clean(r.desc),
    abilities: r.ability_bonuses
      ? Object.fromEntries(r.ability_bonuses.map((b: any) => [b.ability_score.index, b.bonus]))
      : undefined,
    features: list(r.racial_traits ?? r.traits),
  }));

  // ---- backgrounds and feats
  const backgrounds: Background[] = load(y, 'Backgrounds').map((b): Background => {
    const p = b.starting_proficiencies ?? b.proficiencies ?? [];
    const features: Feature[] = [];
    if (b.feature)
      features.push({ id: slug(b.feature.name), name: b.feature.name, level: 1, text: clean(b.feature.desc) });
    if (b.language_options)
      features.push({
        id: 'background-languages',
        name: 'Languages',
        level: 1,
        text: `${b.language_options.choose} languages of your choice.`,
        choices: [{ id: 'languages', label: 'Languages', kind: 'language', count: String(b.language_options.choose) }],
      });
    const abilities = b.ability_scores?.map((a: any) => a.index) as Ability[] | undefined;
    if (abilities)
      features.push({
        id: 'background-abilities',
        name: 'Ability Score Increases',
        level: 1,
        text: 'Increase one of these abilities by 2 and another by 1, or all three by 1.',
        choices: [
          {
            id: 'abilities',
            label: 'Background ability increases',
            kind: 'ability',
            count: '3',
            from: abilities,
            repeat: true,
            text: 'Place three points. No ability can take more than two.',
          },
        ],
      });
    if (b.proficiency_choices?.length)
      features.push({
        id: 'background-tools',
        name: 'Tool proficiency',
        level: 1,
        text: clean(b.proficiency_choices[0].desc),
        choices: [
          {
            id: 'tools',
            label: 'Gaming set',
            kind: 'tool',
            count: '1',
            from: ['Dice set', 'Playing card set', 'Dragonchess set', 'Three-Dragon Ante set'],
          },
        ],
      });
    return {
      id: b.index,
      name: b.name,
      skills: p.filter((x: any) => x.index.startsWith('skill-')).map((x: any) => x.index.slice(6)),
      tools: p.filter((x: any) => x.index.startsWith('tool-')).map((x: any) => x.name.replace(/^Tool: /, '')),
      abilityOptions: abilities,
      feat: b.feat?.index,
      ...(b.feat?.index === 'magic-initiate'
        ? { featChoices: { list: [b.index === 'acolyte' ? 'cleric' : 'wizard'] } }
        : {}),
      features,
      equipment: gearChoices(
        b.starting_equipment,
        b.starting_equipment_options ?? b.equipment_options,
        b.starting_gold,
      ),
    };
  });
  const feats: Feat[] = load(y, 'Feats')
    .filter((f) => f.index !== 'ability-score-improvement')
    .map((f): Feat => {
      const m = mech[f.index];
      if (m) used.add(f.index);
      const boon =
        f.type === 'epic-boon'
          ? [{ id: `${f.index}-ability`, label: `${f.name}: ability increase`, kind: 'ability' as const, count: '1' }]
          : [];
      const pre14 = (f.prerequisites as any[] | undefined)
        ?.map?.((p) => p.ability_score && `${p.ability_score.index}Score >= ${p.minimum_score}`)
        .filter(Boolean)
        .join(' and ');
      return {
        id: f.index,
        name: f.name,
        text: clean(f.desc ?? f.description),
        category: f.type ?? 'general',
        level: f.prerequisites?.minimum_level,
        repeatable: !!f.repeatable || undefined,
        ...(pre14 ? { prereq: pre14, prereqText: 'Strength 13' } : {}),
        ...(m ?? {}),
        choices: [...(m?.choices ?? []), ...boon],
      };
    });

  // ---- spells
  // the Artificer isn't in either SRD, but its class can be imported: mark which of these spells are on its list
  const artificer = new Set(
    (
      'acid-splash dancing-lights fire-bolt guidance light mage-hand mending message poison-spray prestidigitation ray-of-frost resistance shocking-grasp spare-the-dying ' +
      'alarm cure-wounds detect-magic disguise-self expeditious-retreat faerie-fire false-life feather-fall grease identify jump longstrider purify-food-and-drink sanctuary ' +
      'aid alter-self arcane-lock blur continual-flame darkvision enhance-ability enlarge-reduce heat-metal invisibility lesser-restoration levitate magic-mouth magic-weapon protection-from-poison rope-trick see-invisibility spider-climb web ' +
      'blink create-food-and-water dispel-magic fly glyph-of-warding haste protection-from-energy revivify water-breathing water-walk ' +
      'arcane-eye fabricate freedom-of-movement secret-chest faithful-hound private-sanctum resilient-sphere stone-shape stoneskin animate-objects arcane-hand creation greater-restoration wall-of-stone'
    ).split(' '),
  );
  const spells: Spell[] = load(y, 'Spells').map((s): Spell => {
    const body = clean(s.desc ?? s.description);
    const higher =
      clean(s.higher_level) || /(?:Using a Higher-Level Spell Slot\.|Cantrip Upgrade\.)\s*(.+)$/s.exec(body)?.[1];
    const dmg = Array.isArray(s.damage) ? s.damage[0] : s.damage;
    let dice: Record<string, string> | undefined = dmg?.damage_at_slot_level ?? dmg?.damage_at_character_level;
    let heals: boolean | undefined;
    if (s.heal_at_slot_level) {
      dice = s.heal_at_slot_level;
      heals = true;
    }
    const healing =
      !dice && /regains?[^.]*Hit Points equal to (\d+d\d+)( plus your spellcasting ability modifier)?/i.exec(body);
    if (healing) {
      dice = { [s.level]: `${healing[1]}${healing[2] ? ' + MOD' : ''}` };
      heals = true;
    }
    // 2024 data gives only the base dice; the text says how they grow
    if (dice && y === '2024') {
      const [base] = Object.values(dice);
      const first = /^(\d+)d(\d+)(.*)$/.exec(base);
      const up = /(?:increases?|healing increases) by (\d+)d(\d+) for (?:each|every) (?:spell )?slot level above/i.exec(
        `${higher ?? ''} ${body}`,
      );
      if (s.level === 0 && first)
        dice = Object.fromEntries(
          [
            [1, 1],
            [5, 2],
            [11, 3],
            [17, 4],
          ].map(([l, n]) => [l, `${n}d${first[2]}${first[3]}`]),
        );
      else if (first && up && up[2] === first[2])
        dice = Object.fromEntries(
          Array.from({ length: 10 - s.level }, (_, i) => [
            s.level + i,
            `${Number(first[1]) + i * Number(up[1])}d${first[2]}${first[3]}`,
          ]),
        );
    }
    const save =
      s.dc?.dc_type?.index ??
      ABILITIES.find((a) =>
        new RegExp(
          `(?:make|makes|succeed on|on) an? ${{ str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }[a]} saving throw`,
          'i',
        ).test(body),
      );
    const buff = M.BUFFS.find((b) => b.id === s.index);
    return {
      id: s.index,
      name: s.name,
      level: s.level,
      school: s.school.name,
      classes: [
        ...new Set<string>([
          ...(M.SPELL_LISTS[y]?.[s.index] ?? s.classes.map((c: any) => c.index)),
          ...(artificer.delete(s.index) ? ['artificer'] : []),
        ]),
      ],
      time: s.casting_time,
      // some have "30 feet Component: V, S" in one field
      range: s.range.replace(/\s*Components?:.*$/, ''),
      components: s.components.join(', ') || (s.range.match(/Components?:\s*(.*)$/)?.[1] ?? ''),
      material: s.material,
      duration: s.duration.replace(/^up to/i, 'Up to'),
      concentration: s.concentration || undefined,
      ritual: s.ritual || undefined,
      text: body,
      higher: s.higher_level ? higher : undefined,
      attack: s.attack_type,
      save,
      damageType: dmg?.damage_type?.name?.toLowerCase(),
      dice,
      heals,
      buff: buff?.id,
      summons: SUMMONS[y][s.index],
    };
  });
  const called = new Set(spells.map((x) => x.id));
  for (const id of Object.keys(SUMMONS[y])) if (!called.has(id)) console.warn(`  ! no such spell: ${id}`);
  if (artificer.size) console.warn(`  ! artificer spells not found: ${[...artificer].join(', ')}`);

  if (y === '2024')
    for (const x of M.EXTRA_ITEMS_2024) {
      const at = items.findIndex((i) => i.id === x.id);
      if (at >= 0) items[at] = { ...items[at], ...x, cost: items[at].cost, weight: items[at].weight };
      else items.push(x);
    }
  // magic items: read from their descriptions, with a few set by hand where the wording is unusual
  const spellIds = new Set(spells.map((x) => x.id));
  for (const it of items) {
    if (it.kind !== 'magic') continue;
    if (!it.actions)
      Object.assign(
        it,
        itemMechanics(it.id, it.name, it.text ?? '', items, (n) => {
          const k = slug(n);
          return spellIds.has(k) ? k : undefined;
        }).mechanics,
      );
    const by = M.ITEM_EFFECTS[it.id];
    if (by) it.effects = by;
  }
  const optionSets =
    y === '2014'
      ? [
          { id: 'fighting-style', name: 'Fighting Style', options: M.FIGHTING_STYLES },
          { id: 'favored-enemy', name: 'Favored Enemy', options: M.FAVORED_ENEMIES },
          { id: 'favored-terrain', name: 'Favored Terrain', options: M.FAVORED_TERRAINS },
          {
            id: 'metamagic',
            name: 'Metamagic',
            options: rawFeatures.filter((f) => /^metamagic-\w+-spell$/.test(f.index)).map(optionFrom),
          },
          {
            id: 'eldritch-invocations',
            name: 'Eldritch Invocations',
            options: rawFeatures.filter((f) => /^eldritch-invocation-/.test(f.index)).map(optionFrom),
          },
          {
            id: 'pact-boon',
            name: 'Pact Boon',
            options: rawFeatures
              .filter((f) => /^pact-of-the-/.test(f.index))
              .map((f) => ({
                ...optionFrom(f),
                ...(f.index === 'pact-of-the-chain'
                  ? { effects: [{ type: 'spell', spell: 'find-familiar' } as Effect] }
                  : f.index === 'pact-of-the-tome'
                    ? {
                        choices: [
                          {
                            id: 'cantrips',
                            label: 'Book of Shadows cantrips',
                            kind: 'spell' as const,
                            count: '3',
                            spellLevel: 0,
                          },
                        ],
                      }
                    : {}),
              })),
          },
        ]
      : [
          { id: 'metamagic', name: 'Metamagic', options: M.METAMAGIC_2024 },
          { id: 'eldritch-invocations', name: 'Eldritch Invocations', options: M.INVOCATIONS_2024 },
        ];

  // ---- monsters
  const usage = (u: any) =>
    !u
      ? ''
      : u.type === 'per day'
        ? ` (${u.times}/Day${u.times_in_lair ? `, or ${u.times_in_lair}/Day in Lair` : ''})`
        : u.type === 'recharge on roll'
          ? ` (Recharge ${u.min_value}${u.min_value < 6 ? '–6' : ''})`
          : ' (Recharges after a Short or Long Rest)';
  const sub = (i: string) => i.replace(/^(skill|saving-throw)-/, '');
  const powers = (l: any[] = []): Power[] | undefined => {
    const out = l.map((a): Power => {
      let text = clean(a.desc);
      // the 2024 file keeps the spells of a Spellcasting action beside its text
      const sp = a.spellcasting?.spells as any[] | undefined;
      if (sp?.length && y === '2024' && /spellcasting/i.test(a.name)) {
        const by = new Map<string, string[]>();
        for (const x of sp) {
          const k = x.usage?.type === 'per day' ? `${x.usage.times}/Day Each` : 'At Will';
          by.set(k, [...(by.get(k) ?? []), x.name]);
        }
        text += [...by].map(([k, v]) => `\n\n**${k}:** ${v.join(', ')}`).join('');
      }
      return { name: `${a.name}${/\((?:recharge|\d+\/day)/i.test(a.name) ? '' : usage(a.usage)}`, text };
    });
    return out.length ? out : undefined;
  };
  const monsters = load(y, 'Monsters').map((m): Monster => {
    const prof = (kind: string) =>
      Object.fromEntries(
        (m.proficiencies ?? [])
          .filter((p: any) => p.proficiency.index.startsWith(kind))
          .map((p: any) => [sub(p.proficiency.index), p.value]),
      );
    const saves = prof('saving-throw');
    const skills = prof('skill');
    const ac = m.armor_class[0];
    const note = [
      ac.type === 'natural' ? 'natural armor' : '',
      ...(ac.armor ?? []).map((a: any) => a.name.toLowerCase()),
      ac.desc ?? '',
      ...m.armor_class
        .slice(1)
        .map((a: any) =>
          `${a.value} ${a.spell ? `with ${a.spell.name.toLowerCase()}` : a.condition ? `while ${a.condition.name.toLowerCase()}` : (a.desc ?? '')}`.trim(),
        ),
    ]
      .filter(Boolean)
      .join(', ');
    const list = (l: any[]) =>
      (l ?? [])
        .map((x) => (typeof x === 'string' ? x : x.name))
        .join(', ')
        .toLowerCase() || undefined;
    return {
      id: m.index,
      name: m.name,
      size: m.size,
      type: m.subtype ? `${m.type} (${m.subtype})` : m.type,
      alignment: m.alignment,
      ac: ac.value,
      acNote: note || undefined,
      hp: m.hit_points,
      hpDice: m.hit_points_roll ? m.hit_points_roll.replace(/([+-])/, ' $1 ') : m.hit_dice,
      speed: Object.entries(m.speed)
        .map(([k, v]) =>
          k === 'hover' ? '' : `${k === 'walk' ? '' : `${k} `}${v}${k === 'fly' && m.speed.hover ? ' (hover)' : ''}`,
        )
        .filter(Boolean)
        .join(', '),
      scores: {
        str: m.strength,
        dex: m.dexterity,
        con: m.constitution,
        int: m.intelligence,
        wis: m.wisdom,
        cha: m.charisma,
      },
      ...(Object.keys(saves).length ? { saves } : {}),
      ...(Object.keys(skills).length ? { skills } : {}),
      vulnerable: list(m.damage_vulnerabilities),
      resist: list(m.damage_resistances),
      immune: list(m.damage_immunities),
      conditionImmune: list(m.condition_immunities),
      senses: Object.entries(m.senses)
        .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`)
        .join(', '),
      languages: m.languages || undefined,
      gear: m.gear || undefined,
      cr: m.challenge_rating,
      xp: m.xp,
      prof: m.proficiency_bonus,
      text: clean(m.desc) || undefined,
      traits: powers(m.special_abilities),
      actions: powers(m.actions),
      bonus: powers(m.bonus_actions),
      reactions: powers(m.reactions),
      legendary: powers(m.legendary_actions),
    };
  });

  for (const k of Object.keys(mech))
    if (!used.has(k) && mech[k] !== null) console.warn(`  ${y} mechanics never matched: ${k}`);
  return {
    format: 'loreforge.pack',
    version: 1,
    id: `srd-${y}`,
    name: y === '2014' ? 'SRD 5.1' : 'SRD 5.2',
    edition: y,
    description: y === '2014' ? 'The free 2014 rules.' : 'The free 2024 rules.',
    license: `This work includes material from the System Reference Document ${y === '2014' ? '5.1' : '5.2'} by Wizards of the Coast LLC, available under the Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Structured data from 5e-bits/5e-database (MIT). Game effects were added and some text shortened.`,
    classes,
    subclasses,
    species,
    subspecies,
    backgrounds,
    feats,
    spells,
    items,
    optionSets,
    monsters,
    buffs: M.BUFFS.map((b) => ({ ...b, effects: b.effects[y] })),
  };
}

/** A creature's numbers and powers, which the 2024 source runs into one line after "at higher levels". */
function creatureBlock(sp: Spell): void {
  const at = sp.higher?.search(/\b(Large|Huge)( or Smaller)? \w+[^.]*? AC \d/) ?? -1;
  if (at < 0) return;
  const s = sp.higher!.slice(at);
  const name = sp.text.match(/uses the (.+?) stat block/)?.[1] ?? sp.name;
  const words = 'AC|HP|Speed|MOD SAVE|Resistances|Immunities|Senses|Languages|CR|Traits|Actions|Bonus Actions';
  // each heading's words up to the next heading
  const part = (k: string, from = s) =>
    from.match(new RegExp(`(?:^|\\s)${k}\\s+(.*?)(?=\\s(?:${words})\\s|$)`, 's'))?.[1].trim();
  const [head, ...tail] = s.split(/(?<!Bonus)\s(?=(?:Traits|Bonus Actions|Actions) {2,})/);
  const scores = [...head.matchAll(/\b(str|dex|con|int|wis|cha)\s+(\d+)\s+([+-]\d+)/gi)];
  const row = (k: string, v?: string) => (v ? `| ${k} | ${v} |` : '');
  sp.higher = sp.higher!.slice(0, at).trim() || undefined;
  sp.text += [
    `\n\n**${name}.** ${head.split(/ AC (?=\d)/)[0]}`,
    '',
    row('Armor Class', part('AC', head)),
    row('Hit Points', part('HP', head)),
    row('Speed', part('Speed', head)),
    row(
      'Scores',
      scores.map((m) => `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]} (${m[3]})`).join(', '),
    ),
    row('Resistances', part('Resistances', head)),
    row('Immunities', part('Immunities', head)),
    row('Senses', part('Senses', head)),
    row('Languages', part('Languages', head)),
  ]
    .filter((x, i) => x || i === 1)
    .join('\n');
  for (const t of tail) {
    const [, title, body] = t.match(/^(Traits|Bonus Actions|Actions)\s+(.*)$/s)!;
    // "Fey Step (Fey Only; …). The steed …": a name in capitals starts each one
    const each = body.trim().replace(/(^|\. )((?:[A-Z][a-z]+ ?){1,3}(?:\([^)]*\))?)\. (?=[A-Z])/g, '$1\n**$2.** ');
    sp.text += `\n\n**${title}**${each.startsWith('\n') ? '' : '\n'}${each}`;
  }
}

/** Puts right what the source files garbled; says which repairs no longer have anything to do. */
function repair(pack: Pack, y: Edition): string[] {
  const done = new Set<string>();
  const tidy = (t: string) => {
    for (const [find, put] of y === '2024' ? [...DASHES, ...JOINED, ...TYPOS] : [...DASHES, ...ELSEWHERE])
      t = t.replace(find, put);
    // every table row between bars, so it reads as one
    return t
      .replace(/^(?!\|)([^|\n]+(?: \| [^|\n]*)+)$/gm, '| $1 |')
      .replace(/^(\|.*[^|\s])\s*$/gm, '$1 |')
      .trim();
  };
  const walk = (x: any): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const id = String(x.id ?? '');
      if (typeof x.text === 'string') {
        const was = x.text;
        for (const [find, put] of REPAIRS[y][id] ?? []) x.text = x.text.replace(find, put);
        if (x.text !== was) done.add(id);
      }
      for (const k of ['text', 'higher', 'material']) if (typeof x[k] === 'string') x[k] = tidy(x[k]);
      Object.values(x).forEach(walk);
    }
  };
  if (y === '2024') pack.spells!.forEach(creatureBlock);
  walk(pack);
  return Object.keys(REPAIRS[y])
    .filter((id) => !done.has(id))
    .map((id) => `nothing to repair in ${id}`);
}

for (const y of ['2014', '2024'] as Edition[]) {
  const pack = build(y);
  // descriptions the data lacks or has damaged
  const dir = path.join(root, 'sources', 'texts', y);
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .map((f) => ({ name: f.replace(/\.txt$/, ''), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
  const { problems } = applyTexts(pack, pack, files, false);
  problems.push(...repair(pack, y));
  for (const p of problems) console.warn(`  ${y} texts: ${p}`);
  const file = path.join(root, 'content', `srd-${y}.json`);
  fs.writeFileSync(file, `${JSON.stringify(pack, null, 1)}\n`);
  console.log(
    `${y}: ${pack.classes!.length} classes, ${pack.subclasses!.length} subclasses, ${pack.species!.length} species, ${pack.subspecies!.length} subspecies, ${pack.feats!.length} feats, ${pack.spells!.length} spells, ${pack.items!.length} items, ${pack.monsters!.length} monsters → ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`,
  );
}
