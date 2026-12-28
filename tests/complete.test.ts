// Nothing a player can choose may come without its rules.
import { describe, expect, it } from 'vitest';
import { compute, mergePacks, picksFor } from '../shared/engine.ts';
import { gearGroups, takeGear, tryOn } from '../shared/gear.ts';
import { gearFromWords } from '../shared/import/gear.ts';
import { faults } from '../shared/quality.ts';
import { booksOf, origins } from '../shared/sources.ts';
import { progression } from '../shared/progression.ts';
import { itemTerms, weaponTerm } from '../shared/terms.ts';
import { PACK_LISTS, type Content, type Feature, type Option, type Pack } from '../shared/types.ts';
import { applyTexts } from '../scripts/library.ts';
import { c14, c24, make } from './helpers.ts';

type Any = any;
const LISTS = ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'feats', 'spells', 'items'] as const;
const all = (c: Content, l: string) => Object.values((c as Any)[l] as Record<string, Any>);

function* parts(x: Any, at: string): Generator<{ at: string; text?: string; o: Any }> {
  yield { at, text: x.text, o: x };
  for (const f of (x.features ?? []) as Feature[]) yield* parts(f, `${at} / ${f.name}`);
  for (const c of x.choices ?? []) for (const o of (c.options ?? []) as Option[]) yield* parts(o, `${at} / ${o.name}`);
}

describe.each([
  ['2014', c14],
  ['2024', c24],
] as const)('the built-in %s rules', (_, c) => {
  it('describe everything that can be chosen', () => {
    const bare = [
      ...LISTS.flatMap((l) => all(c, l).flatMap((x) => [...parts(x, `${l} ${x.id}`)])),
      ...Object.values(c.optionSets).flatMap((s) => s.options.flatMap((o) => [...parts(o, `${s.id} ${o.name}`)])),
    ].filter((p) => !p.text?.trim());
    expect(bare.map((p) => p.at)).toEqual([]);
  });

  it('keep their tables and endings', () => {
    // two words run together, or a table squeezed into a line
    const jam =
      /[a-z][.;:][A-Z][a-z]|[a-z]\d{2}\b(?<!d\d\d)|\d[A-Z][a-z]{2}|\dthlevel|^[^|\n]{1,50} \/ [^|\n]* \/ |^\d+ \| |MOD\s+SAVE/m;
    const odd = LISTS.flatMap((l) => all(c, l).flatMap((x) => [...parts(x, `${l} ${x.id}`)])).filter(
      ({ text = '' }) => {
        const lines = text.split('\n').filter(Boolean);
        const rows = lines.map((s) => s.startsWith('|'));
        return (
          jam.test(text) ||
          /[,;(]$|\b(the|of|and|a)$|�|Table:/.test(text.trim()) ||
          // a table needs a heading and at least one row, all as wide as each other
          rows.some((r, i) => r && !rows[i - 1] && !rows[i + 1]) ||
          rows.some((r, i) => r && rows[i - 1] && lines[i].split('|').length !== lines[i - 1].split('|').length)
        );
      },
    );
    expect(odd.map((p) => p.at)).toEqual([]);
  });

  it('look complete to the check a DM sees in the library', () => {
    const found = PACK_LISTS.flatMap((l) => all(c, l).flatMap((x) => faults(l, x, c).map((f) => `${l} ${x.id}: ${f}`)));
    expect(found).toEqual([]);
  });

  it('name only spells, items and choices that exist', () => {
    const missing: string[] = [];
    for (const l of LISTS)
      for (const x of all(c, l))
        for (const p of parts(x, `${l} ${x.id}`))
          for (const e of p.o.effects ?? [])
            if (e.type === 'spell' && !c.spells[e.spell]) missing.push(`${p.at}: ${e.spell}`);
    expect(missing).toEqual([]);
  });
});

describe('numbers the source has wrong', () => {
  it('prices, weights and armor', () => {
    expect(c24.items['hide-armor'].armor).toMatchObject({ kind: 'medium', dexMax: 2 });
    expect(c24.items.longbow.cost).toBe('50 gp');
    expect(c24.items.trident.weapon).toMatchObject({ dice: '1d8', versatile: '1d10' });
    expect(c24.items['thieves-tools'].text).toContain('Pick a lock (DC 15)');
    const pack = { inventory: [{ id: 'a', item: 'arrow', qty: 20 }] };
    expect(compute(make('2014', 'fighter', 1, [10, 10, 10, 10, 10, 10], {}, pack), c14).weight).toBe(1);
  });
});

describe('choosing gear', () => {
  it('every word on a weapon or armor is explained, for the rules being played', () => {
    for (const c of [c14, c24])
      for (const i of Object.values(c.items)) {
        const named = itemTerms(i, c.edition).map((t) => t.name);
        for (const p of i.weapon?.properties ?? []) expect(named, `${c.edition} ${i.id}`).toContain(p);
        if (i.weapon?.mastery) expect(named).toContain(`${i.weapon.mastery} mastery`);
        if (i.armor) expect(named.length, i.id).toBeGreaterThan(0);
      }
    expect(weaponTerm('Heavy', '2014')).toContain('Small');
    expect(weaponTerm('heavy', '2024')).toContain('13');
    expect(itemTerms(c14.items.longsword, '2014')[0].text).toContain('1d10');
    expect(itemTerms(c14.items.handaxe, '2014').find((t) => t.name === 'Thrown')!.text).toContain('Up to 60 feet');
    expect(itemTerms(c14.items['plate-armor'], '2014').map((t) => t.name)).toEqual([
      'Heavy armor',
      'Noisy',
      'Strength 15',
    ]);
  });

  it('says what each would do for this character', () => {
    const c = make('2014', 'fighter', 1, [16, 14, 10, 10, 10, 10], { species: 'dwarf' });
    const l = tryOn(
      c,
      c14,
      ['greatsword', 'plate-armor', 'leather-armor', 'shield', 'rope-hempen-50-feet'].map((i) => c14.items[i]),
    );
    expect(l).toEqual({
      greatsword: '+5 to hit, 2d6 + 3',
      'plate-armor': 'AC 18',
      'leather-armor': 'AC 13',
      shield: 'AC 14',
    });
    const small = make('2014', 'fighter', 1, [16, 14, 10, 10, 10, 10], { species: 'halfling' });
    expect(tryOn(small, c14, [c14.items.greatsword]).greatsword).toContain('disadvantage');
  });

  it.each([c14, c24])('every starting choice can be completed', (c) => {
    for (const x of [...Object.values(c.classes), ...Object.values(c.backgrounds)])
      for (const g of x.equipment ?? [])
        for (const o of g.options) {
          for (const i of o.items) expect(c.items[i.item], `${x.id}: ${i.item}`).toBeTruthy();
          for (const p of o.picks ?? []) {
            expect(p.from.length, `${x.id}: ${p.label}`).toBeGreaterThanOrEqual(p.count);
            for (const i of p.from) expect(c.items[i], `${x.id}: ${i}`).toBeTruthy();
          }
        }
    expect(Object.keys(c.classes).every((k) => c.classes[k].equipment?.length)).toBe(true);
  });

  it('gear in a background’s words becomes real items and choices', () => {
    const g = gearFromWords(
      [
        'set of common clothes',
        'three small knives',
        'dice set OR deck of cards',
        'one musical instrument of your choice',
        'trophy or lucky charm',
        'belt pouch',
      ],
      10,
      Object.values(c14.items),
    );
    expect(g[0].options[0]).toMatchObject({
      gold: 10,
      items: [
        { item: 'clothes-common', qty: 1 },
        { item: 'small-knife', qty: 3 },
        { item: 'text:trophy or lucky charm', qty: 1 },
        { item: 'pouch', qty: 1 },
      ],
      picks: [{ label: 'a musical instrument', count: 1 }],
    });
    expect(g[1].options.map((o) => o.items[0].item)).toEqual(['dice-set', 'playing-card-set']);
    const c = structuredClone(c14);
    c.backgrounds.odd = { id: 'odd', name: 'Odd', skills: [], equipment: g } as Any;
    const who = make('2014', 'fighter', 1, [10, 10, 10, 10, 10, 10], { background: 'odd' });
    const at = gearGroups(who, c).findIndex((x) => x.from === 'Odd');
    const got = takeGear(who, c, { [at]: { option: 0, picks: [['lute']] }, [at + 1]: { option: 1, picks: [] } });
    expect(got.inventory.map((i) => i.item)).toEqual(
      expect.arrayContaining(['small-knife', 'lute', 'playing-card-set']),
    );
    expect(got.coins.gp).toBe(10);
  });
});

describe('rules an entry can hold', () => {
  const pack = (more: Partial<Pack>): Pack => ({
    format: 'loreforge.pack',
    version: 1,
    id: 't',
    name: 'T',
    edition: '2014',
    ...more,
  });
  const merged = (more: Partial<Pack>) => {
    const { edition: _e, ...rest } = c14 as Any;
    const base = pack(Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, Object.values(v as object)])));
    return mergePacks('2014', [base, pack(more)]);
  };
  it('a subspecies can leave out a trait of its species', () => {
    const elf = c14.species.elf;
    const gone = elf.features[0];
    const c = merged({
      subspecies: [
        { id: 'odd-elf', name: 'Odd', speciesId: 'elf', text: 'x', features: [], replaces: [gone.id] } as Any,
      ],
    });
    const has = (subspecies: string) =>
      compute(make('2014', 'fighter', 1, [10, 10, 10, 10, 10, 10], { species: 'elf', subspecies }), c).features.map(
        (f) => f.feature.name,
      );
    expect(has('high-elf')).toContain(gone.name);
    expect(has('odd-elf')).not.toContain(gone.name);
  });

  it('uses can add to another feature’s', () => {
    const cls = structuredClone(c14.classes.fighter);
    cls.id = 'tester';
    cls.features = [
      {
        id: 'one',
        name: 'One',
        level: 1,
        text: 'x',
        resources: [{ id: 'dice', name: 'Dice', max: '4', reset: 'short' }],
      },
      {
        id: 'two',
        name: 'Two',
        level: 2,
        text: 'x',
        resources: [{ id: 'dice', name: 'Dice', max: '1', reset: 'short', adds: true }],
      },
    ] as Any;
    const c = merged({ classes: [cls] });
    const max = (n: number) =>
      compute(make('2014', 'tester', n, [10, 10, 10, 10, 10, 10]), c).resources.find((r) => r.id === 'dice')?.max;
    expect([max(1), max(2)]).toEqual([4, 5]);
  });

  it('more attunement, and what is attuned or in hand', () => {
    const cls = structuredClone(c14.classes.fighter);
    cls.id = 'tester';
    cls.features = [
      {
        id: 'one',
        name: 'One',
        level: 1,
        text: 'x',
        effects: [
          { type: 'bonus', target: 'attunement', value: '1' },
          { type: 'bonus', target: 'ac', value: '1', when: 'weapons >= 2' },
          { type: 'bonus', target: 'save', value: 'attuned' },
        ],
      },
    ] as Any;
    const c = merged({ classes: [cls] });
    const hold = (...items: string[]) =>
      compute(
        make('2014', 'tester', 1, [10, 10, 10, 10, 10, 10], {}, {
          inventory: items.map((item, i) => ({ id: `i${i}`, item, qty: 1, equipped: true })),
        } as Any),
        c,
      );
    expect(hold('dagger').attunement).toBe(4);
    expect(hold('dagger', 'handaxe').ac.value - hold('dagger').ac.value).toBe(1);
  });

  it('a spell choice can be held to certain schools', () => {
    const cls = structuredClone(c14.classes.wizard);
    cls.id = 'tester';
    delete cls.spellcasting;
    cls.features = [
      {
        id: 'one',
        name: 'One',
        level: 1,
        text: 'x',
        choices: [
          {
            id: 's',
            label: 'Spell',
            kind: 'spell',
            count: '1',
            spellLevel: 1,
            spellList: ['wizard'],
            schools: ['Illusion'],
          },
        ],
      },
    ] as Any;
    const c = merged({ classes: [cls] });
    const who = make('2014', 'tester', 1, [10, 10, 10, 10, 10, 10]);
    const sheet = compute(who, c);
    const slot = sheet.allSlots.find((s) => s.choice.id === 's')!;
    const got = picksFor(slot, who, c, sheet).map((p: Any) => c.spells[p.id]?.school);
    expect(got.length).toBeGreaterThan(1);
    expect([...new Set(got)]).toEqual(['Illusion']);
  });

  it('text files fill in a pack, and say what they could not place', () => {
    const p = pack({
      subclasses: [
        {
          id: 'mender',
          classId: 'cleric',
          name: 'Mender',
          features: [{ id: 'mender-1-1', name: 'Mend', level: 1, text: '' }],
        },
      ],
      items: [{ id: 'pin', name: 'Pin', kind: 'gear' }],
    } as Any);
    const r = applyTexts(p, pack({}), [
      {
        name: 'cleric',
        text: '@mender\n:about\nFixes things.\n:1-1 [Mending]\nYou mend.\n!fx res.fire\n:+more@6 [More]\nMore.\n',
      },
      { name: 'items', text: '@pin\nHolds cloth.\n@nothing\n' },
    ]);
    expect(p.subclasses![0]).toMatchObject({
      text: 'Fixes things.',
      features: [
        { name: 'Mending', text: 'You mend.', effects: [{ type: 'defense', kind: 'resistance', value: 'fire' }] },
        { name: 'More', level: 6 },
      ],
    });
    expect(p.items![0].text).toBe('Holds cloth.');
    expect(r.problems.join()).toContain('no entry nothing');
  });
});

describe('class tables', () => {
  const cell = (c: Content, k: string, level: number, column: RegExp) => {
    const p = progression(c.classes[k] ?? c.subclasses[k]);
    const i = p.columns.findIndex((x) => column.test(x));
    return i < 0 ? undefined : p.rows.find((r) => r.level === level)!.cells[i];
  };
  it('show the numbers of each level', () => {
    expect([1, 4, 10, 20].map((l) => cell(c24, 'druid', l, /cantrip/i))).toEqual(['2', '3', '4', '4']);
    expect([1, 9, 20].map((l) => cell(c24, 'wizard', l, /prepared/i))).toEqual(['4', '14', '25']);
    expect([1, 11, 20].map((l) => cell(c14, 'rogue', l, /sneak/i))).toEqual(['1d6', '6d6', '10d6']);
    expect([1, 9, 17].map((l) => cell(c14, 'barbarian', l, /rage.*damage/i))).toEqual(['+2', '+3', '+4']);
  });
});

describe('spell lists', () => {
  it('match the official ones where the source was wrong', () => {
    expect(c14.spells['faerie-fire'].classes).toEqual(expect.arrayContaining(['bard', 'druid']));
    expect(c14.spells.divination.classes).toContain('cleric');
    const life = c14.subclasses['life-domain'].features.find((f) => f.id === 'life-domain-spells')!;
    expect(life.effects).toContainEqual({ type: 'spell', spell: 'guardian-of-faith', when: 'classLevel >= 7' });
    const land = c24.subclasses['circle-of-the-land'].features.flatMap((f) => f.choices ?? []);
    const polar = (land.find((c) => c.id === 'land')!.options as Option[]).find((o) => o.id === 'polar')!;
    expect(polar.effects).toContainEqual({ type: 'spell', spell: 'ray-of-frost', when: 'classLevel >= 3' });
  });
});

describe('judging what was imported', () => {
  const look = (x: Any, l: Any = 'feats') => faults(l, { id: 'x', name: 'X', features: [], ...x }, c14);
  it('notices what is missing, in plain words', () => {
    expect(look({ text: 'You are quick.' })).toEqual([]);
    expect(look({ text: '' })).toEqual(['No description']);
    expect(look({ text: 'Fine.', features: [{ name: 'Surge', text: '' }] })).toEqual(['No text for: Surge']);
    expect(
      look({ text: 'Fine.', features: [{ name: 'Gift', text: '', effects: [{ type: 'ac', value: '1' }] }] }),
    ).toEqual(['Works, but has no text: Gift']);
    const surge = 'When you rage, roll on the Wild Magic table to see what happens.';
    expect(look({ text: surge })).toEqual(['Mentions a table that isn’t here']);
    expect(look({ text: `${surge}\nd8 | Effect\n1 | Boom.` })).toEqual([]);
    expect(look({ text: `${surge}\n| d8 | Effect |\n| 1 |` })).toEqual(['Has a table that isn’t complete']);
    expect(look({ text: 'You gain the' })).toEqual(['Seems cut off']);
    expect(look({ text: 'You are quick.You are strong.' })).toEqual(['Has words or numbers run together']);
    expect(look({ text: 'A.', effects: [{ type: 'spell', spell: 'no-such' }] })).toEqual([
      'Uses spells that aren’t in the library: no such',
    ]);
    expect(look({ text: 'A.', classes: [] }, 'spells')).toEqual(['No class has it on its spell list']);
    expect(look({ text: 'A.', classId: 'nobody' }, 'subclasses')).toEqual(['Its class isn’t in the library']);
    // a class’s own table is worked out by the app
    expect(look({ text: 'As shown on the Fighter table, you get more.' }, 'classes')).toEqual([]);
  });

  it('knows a book by any of its names', () => {
    const tasha = 'Tasha’s Cauldron of Everything';
    for (const s of [
      'TCoE',
      'tcoe',
      "Tasha's Cauldron of Everything",
      'Tasha’s Cauldron of Everything, p. 24',
      'TCE (pg 9)',
    ])
      expect(booksOf(s), s).toEqual([tasha]);
    expect(booksOf('PHB + TCoE')).toEqual(['Player’s Handbook', tasha]);
    expect(booksOf('Bonds & Blades')).toEqual(['Bonds & Blades']);
    expect(booksOf('')).toEqual([]);
  });

  it('says which pack and book an entry is from', () => {
    const pack = (id: string, more: Any): Pack => ({
      format: 'loreforge.pack',
      version: 1,
      id,
      name: id,
      edition: '2014',
      ...more,
    });
    const f = (id: string, source?: string) => ({ id, name: id, text: 'A.', ...(source ? { source } : {}) });
    const set = (o: string) => ({ id: 'styles', name: 'Styles', options: [{ id: o, name: o }] });
    const packs = [
      pack('one', { feats: [f('a', 'PHB'), f('b')], optionSets: [set('x')] }),
      pack('two', { feats: [f('a')], optionSets: [set('y')] }),
    ];
    const from = origins(mergePacks('2014', packs), packs);
    expect(from('feats', 'a')).toEqual({ packs: ['two'], books: ['two'] });
    expect(from('feats', 'b')).toEqual({ packs: ['one'], books: ['one'] });
    expect(from('optionSets', 'styles').packs).toEqual(['one', 'two']);
  });
});
