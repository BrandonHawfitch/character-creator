import { describe, expect, it } from 'vitest';
import { compute, mergePacks, picksFor } from '../shared/engine.ts';
import { importText } from '../shared/import/index.ts';
import { learnable, missingSpells, spellFinder, spellTitle, widening } from '../shared/spells.ts';
import type { Character, Content, Pack, Subclass } from '../shared/types.ts';
import { c14, c24, make } from './helpers.ts';

const patron = (features: { level: number; text: string }[]): Pack => ({
  format: 'loreforge.pack',
  version: 1,
  id: 'p',
  name: 'P',
  edition: '2014',
  subclasses: [
    {
      id: 'the-deep',
      name: 'The Deep',
      classId: 'warlock',
      text: '',
      features: features.map((f, i) => ({ id: `f${i}`, name: f.text.slice(0, 30), ...f })),
    },
  ],
});
const packs = (...p: Pack[]) =>
  mergePacks('2014', [
    {
      format: 'loreforge.pack',
      version: 1,
      id: 'srd',
      name: 'S',
      edition: '2014',
      ...Object.fromEntries(
        Object.entries(c14)
          .filter(([, v]) => typeof v === 'object')
          .map(([k, v]) => [k, Object.values(v as object)]),
      ),
    } as Pack,
    ...p,
  ]);
const warlock = (level: number) =>
  make('2014', 'warlock', level, [8, 14, 14, 10, 12, 17], { choices: { 'warlock/subclass': ['the-deep'] } });
const offered = (c: Character, lib: Content) => {
  const k = compute(c, lib).casters[0];
  return Object.values(lib.spells)
    .filter((s) => s.level <= k.maxSpellLevel && learnable(s, k))
    .map((s) => s.id)
    .sort();
};
const table = (rows: string) =>
  `<html><body><div id="page-title">Warlock: The Deep</div><div id="page-content"><p>Water patron.</p>${rows}<h3>Tentacle</h3><p>At 1st level, you can summon a tentacle.</p><h3>Soul</h3><p>At 6th level, you gain resistance to cold damage.</p></div></body></html>`;

describe('spell lists', () => {
  const lib = packs(
    patron([
      {
        level: 1,
        text: 'The spells create or destroy water and thunderwave are added to the warlock spell list for you',
      },
      { level: 3, text: 'The spells gust of wind and silence are added to the warlock spell list for you' },
      { level: 7, text: 'The spells control water and summon elemental are added to the warlock spell list for you' },
      { level: 9, text: 'The spells Bigby’s hand and cone of cold are added to the warlock spell list for you' },
    ]),
  );
  it('a patron’s spells can be picked, and aren’t given away', () => {
    expect(offered(warlock(1), lib)).toEqual(['create-or-destroy-water', 'thunderwave']);
    expect(offered(warlock(9), lib)).toEqual([
      'arcane-hand',
      'cone-of-cold',
      'control-water',
      'create-or-destroy-water',
      'gust-of-wind',
      'silence',
      'thunderwave',
    ]);
    const s = compute(warlock(9), lib);
    expect(s.granted).toEqual([]);
    expect(s.casters[0].missing.map((m) => m.id)).toEqual(['summon-elemental']);
    expect(missingSpells(lib)).toMatchObject([{ id: 'summon-elemental', name: 'Summon Elemental', by: ['The Deep'] }]);
  });
  it('a spell imported later is on the list at once', () => {
    const more = packs(
      patron([
        { level: 7, text: 'The spells control water and summon elemental are added to the warlock spell list for you' },
      ]),
      {
        format: 'loreforge.pack',
        version: 1,
        id: 'q',
        name: 'Q',
        edition: '2014',
        spells: [
          { ...c14.spells.fireball, id: 'summon-elemental', name: 'Summon Elemental', level: 4, classes: ['druid'] },
        ],
      },
    );
    expect(offered(warlock(7), more)).toEqual(['control-water', 'summon-elemental']);
  });
  it('the Fiend and Magical Secrets work without importing anything', () => {
    const c = make('2014', 'warlock', 5, [8, 14, 14, 10, 12, 17], {
      choices: { 'warlock/subclass': [Object.keys(c14.subclasses).find((x) => /fiend/.test(x))!] },
    });
    expect(offered(c, c14)).toEqual(expect.arrayContaining(['burning-hands', 'command', 'scorching-ray', 'fireball']));
    const bard = compute(make('2024', 'bard', 10, [8, 14, 14, 10, 12, 17]), c24).casters[0];
    expect(learnable(c24.spells.fireball, bard)).toBe('Magical Secrets');
    expect(
      learnable(c24.spells.fireball, compute(make('2024', 'bard', 9, [8, 14, 14, 10, 12, 17]), c24).casters[0]),
    ).toBeUndefined();
  });
  it('choices from the class’s list include them too', () => {
    const wide = packs(
      patron([{ level: 1, text: 'The spells heal and sunburst are added to the warlock spell list for you' }]),
    );
    const c = warlock(11);
    const s = compute(c, wide);
    const slot = s.allSlots.find((x) => x.choice.kind === 'spell' && /arcanum/i.test(x.source + x.choice.label))!;
    expect(picksFor(slot, c, wide, s).map((p) => p.id)).toContain('heal');
  });
  it('a wiki’s expanded list is offered, a domain’s list is given', () => {
    const wide = importText(
      table(
        '<h3>Expanded Spell List</h3><p>The following spells are added to the warlock spell list for you.</p><table><tr><th colspan="2">Expanded Spells</th></tr><tr><th>Spell Level</th><th>Spells</th></tr><tr><td>1st</td><td>Thunderwave, Shield</td></tr><tr><td>5th</td><td>Bigby’s Hand (as a tentacle), Dream of Eels</td></tr></table>',
      ),
      c14,
      { edition: '2014', url: 'https://dnd5e.wikidot.com/warlock:the-deep' },
    );
    const f = (wide.drafts[0].entry as Subclass).features[0];
    expect(f).toMatchObject({
      name: 'Expanded Spell List',
      level: 1,
      effects: [{ type: 'spell-list', spells: ['thunderwave', 'shield', 'arcane-hand', 'dream-of-eels'] }],
    });
    expect(wide.links).toMatchObject([
      { kind: 'spell', label: 'Dream of Eels', url: 'https://dnd5e.wikidot.com/spell:dream-of-eels' },
    ]);
    const given = importText(
      table(
        '<table><tr><th colspan="2">Deep Domain Spells</th></tr><tr><th>Cleric Level</th><th>Spells</th></tr><tr><td>1st</td><td>Bless, Shield</td></tr><tr><td>3rd</td><td>Silence</td></tr></table>',
      ).replace(/Warlock/g, 'Cleric'),
      c14,
      { edition: '2014' },
    );
    expect((given.drafts[0].entry as Subclass).features[0]).toMatchObject({
      name: 'Deep Domain Spells',
      level: 1,
      effects: [
        { type: 'spell', spell: 'bless', when: 'classLevel >= 1' },
        { type: 'spell', spell: 'shield' },
        { type: 'spell', spell: 'silence', when: 'classLevel >= 3' },
      ],
    });
  });
  it('a table with a column for each kind becomes a choice', () => {
    const w = widening(
      'Expanded Spell List',
      'Added to the warlock spell list for you.\n\nSpell Level | Genie Spells | Dao Spells | Djinni Spells\n1st | Detect Evil and Good | Sanctuary | Thunderwave\n9th | Wish | - | -',
      spellFinder(c14.spells),
    )!;
    expect(w.effect!.spells).toEqual(['detect-evil-and-good', 'wish']);
    expect(w.choice!.options!.map((o) => [o.id, o.effects])).toEqual([
      ['dao', [{ type: 'spell-list', spells: ['sanctuary'] }]],
      ['djinni', [{ type: 'spell-list', spells: ['thunderwave'] }]],
    ]);
  });
  it('a subclass with pact magic of its own casts at a third of the pace', () => {
    const page = `<html><body><div id="page-title">Fighter: Bound Blade</div><div id="page-content"><table><tr><th>Fighter Level</th><th>Cantrips Known</th><th>Spells Known</th><th>Spell Slots</th><th>Slot Level</th></tr>${[
      [3, 2, 2, 1, '1st'],
      [6, 2, 3, 2, '1st'],
      [7, 2, 4, 2, '2nd'],
      [13, 3, 7, 2, '3rd'],
    ]
      .map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`)
      .join(
        '',
      )}</table><h3>Pact Magic</h3><p>At 3rd level, you learn two cantrips of your choice from the warlock spell list. Charisma is your spellcasting ability.</p><h3>Other</h3><p>At 7th level, you gain a +1 bonus to AC.</p></div></body></html>`;
    const e = importText(page, c14, { edition: '2014' }).drafts[0].entry as Subclass;
    expect(e.spellcasting).toMatchObject({ ability: 'cha', progression: 'third-pact', list: 'warlock', mode: 'known' });
    const own = packs({ format: 'loreforge.pack', version: 1, id: 'b', name: 'B', edition: '2014', subclasses: [e] });
    const at = (l: number) => {
      const s = compute(
        make('2014', 'fighter', l, [16, 14, 14, 10, 10, 14], { choices: { 'fighter/subclass': [e.id] } }),
        own,
      );
      return [s.pact, s.casters[0]?.cantrips, s.casters[0]?.count, s.casters[0]?.maxSpellLevel];
    };
    expect(at(3)).toEqual([{ count: 1, level: 1 }, 2, 2, 1]);
    expect(at(8)).toEqual([{ count: 2, level: 2 }, 2, 4, 2]);
    expect(at(13)).toEqual([{ count: 2, level: 3 }, 3, 7, 3]);
  });
  it('a spell under another name isn’t added twice', () => {
    const find = spellFinder(c14.spells);
    expect([
      find('Bigby’s Hand'),
      find('Tasha’s Hideous Laughter'),
      find('Evard’s Black Tentacles'),
      find('Fire Bolt'),
      find('Blindness/Deafness'),
      find('Dream of Eels'),
    ]).toEqual(['arcane-hand', 'hideous-laughter', 'black-tentacles', 'fire-bolt', 'blindness-deafness', undefined]);
    expect(spellTitle('melfs-minute-meteors')).toBe("Melf's Minute Meteors");
    const d = importText(
      '<html><body><div id="page-content"><p>5th-level evocation</p><p><strong>Casting Time:</strong> 1 action</p><p><strong>Range:</strong> 120 feet</p><p><strong>Components:</strong> V, S</p><p><strong>Duration:</strong> 1 minute</p><p>A large hand.</p></div></body></html>',
      c14,
      { edition: '2014', url: 'https://dnd5e.wikidot.com/spell:bigbys-hand' },
    ).drafts[0];
    expect(d.entry.id).toBe('arcane-hand');
    expect(d.have).toBeTruthy();
  });
  it('a wiki’s list of spells offers the ones that are missing', () => {
    const r = importText(
      '<html><body><div id="page-content"><table><tr><td><a href="/spell:hex">Hex</a></td></tr><tr><td><a href="/spell:fireball">Fireball</a></td></tr><tr><td><a href="/spell:evards-black-tentacles">Evard’s Black Tentacles</a></td></tr></table></div></body></html>',
      c14,
      { edition: '2014', url: 'https://dnd5e.wikidot.com/spells:warlock' },
    );
    expect(r.drafts).toEqual([]);
    expect(r.links).toEqual([{ url: 'https://dnd5e.wikidot.com/spell:hex', label: 'Hex', kind: 'spell' }]);
  });
});
