import { applyAi } from '../shared/import/ai.ts';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compute, mergePacks } from '../shared/engine.ts';
import { decode } from '../shared/import/decode.ts';
import { inferEffects } from '../shared/import/effects.ts';
import { importText } from '../shared/import/index.ts';
import type { Pack, Spell, Subclass } from '../shared/types.ts';
import { c14, c24, make } from './helpers.ts';

const page = `<html><body><div id="page-title">Fighter: Test Knight</div><div id="page-content"><p>Source: Homebrew</p>
<h3>Bonus Proficiencies</h3><p>When you choose this archetype at 3rd level, you gain proficiency with smith's tools.</p>
<h3>Stone Skin</h3><p>Starting at 7th level, you gain a +1 bonus to AC, and you have resistance to cold damage.</p>
<h3>Runic Shield</h3><p>At 10th level, you can use your reaction to force a reroll. You can use this feature a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.</p></div></body></html>`;

describe('importing', () => {
  it('a wikidot-style subclass becomes playable', () => {
    const r = importText(page, c14, { edition: '2014' });
    expect(r.format).toBe('html');
    const e = r.drafts[0].entry as Subclass;
    expect(e).toMatchObject({ id: 'test-knight', classId: 'fighter' });
    expect(e.features.map((f) => [f.level, f.name])).toEqual([
      [3, 'Bonus Proficiencies'],
      [7, 'Stone Skin'],
      [10, 'Runic Shield'],
    ]);
    const pack: Pack = { format: 'loreforge.pack', version: 1, id: 'x', name: 'X', edition: '2014', subclasses: [e] };
    const lib = { ...c14, subclasses: { ...c14.subclasses, ...mergePacks('2014', [pack]).subclasses } };
    const s = compute(
      make('2014', 'fighter', 10, [16, 14, 14, 10, 10, 8], { choices: { 'fighter/subclass': ['test-knight'] } }),
      lib,
    );
    expect(s.ac.value).toBe(13);
    expect(s.defenses).toContainEqual({ kind: 'resistance', value: 'cold', source: 'Stone Skin' });
    expect(s.resources.find((x) => x.id === 'runic-shield')?.max).toBe(4);
    expect(s.proficiencies.tool).toContain("Smith's tools");
  });
  it('marks what the library already has, so a bulk import leaves it alone', () => {
    const pack = {
      format: 'loreforge.pack',
      version: 1,
      id: 'x',
      name: 'X',
      edition: '2014',
      classes: [{ ...c14.classes.fighter }],
      feats: [{ id: 'brand-new', name: 'Brand New', text: '' }],
    };
    const r = importText(JSON.stringify(pack), c14, { edition: '2014' });
    expect(r.drafts.map((d) => [d.entry.id, !!d.have])).toEqual([
      ['fighter', true],
      ['brand-new', false],
    ]);
  });
  it('takes the name and class from a wikidot address when the page only names its site', () => {
    const html = page.replace('Fighter: Test Knight', 'D&amp;D 5e (2024)');
    const r = importText(html, c14, { edition: '2014', url: 'http://dnd5e.wikidot.com/fighter:test-knight' });
    expect(r.drafts[0].entry).toMatchObject({ name: 'Test Knight', classId: 'fighter' });
    expect(
      importText(page, c14, { edition: '2014', url: 'http://dnd5e.wikidot.com/fighter:test-knight' }).drafts[0].entry,
    ).toMatchObject({ name: 'Test Knight', classId: 'fighter' });
  });
  it('plain text spells, with scaling and class list', () => {
    const r = importText(
      'Mind Lance\n\n2nd-level divination\n\nCasting Time: 1 action\nRange: 60 feet\nComponents: S\nDuration: Concentration, up to 1 hour\n\nThe target must make a Wisdom saving throw, taking 3d8 psychic damage on a failed save.\n\nAt Higher Levels. The damage increases by 1d8 for each slot level above 2nd.\n\nSpell Lists. Sorcerer, Wizard',
      c14,
      { edition: '2014' },
    );
    expect(r.drafts[0].entry as Spell).toMatchObject({
      level: 2,
      school: 'Divination',
      classes: ['sorcerer', 'wizard'],
      concentration: true,
      save: 'wis',
      dice: { 2: '3d8', 4: '5d8' },
    });
  });
  it('CSV spells', () => {
    const r = importText(
      'Name,Level,School,Casting Time,Range,Components,Duration,Classes,Description\n"Spark, Lesser",1,Evocation,1 action,30 feet,"V, S",Instantaneous,Wizard,"Deals 2d6 fire damage, then fades."',
      c14,
      { edition: '2014' },
    );
    expect(r.drafts[0].entry as Spell).toMatchObject({
      name: 'Spark, Lesser',
      classes: ['wizard'],
      dice: { 1: '2d6' },
    });
  });
  it('conditional text is reported, not applied', () => {
    const r = inferEffects('Dodge', 'While you are raging, you gain a +2 bonus to AC.');
    expect(r.effects).toEqual([]);
    expect(r.notes[0]).toMatch(/not applied automatically/);
  });
  it('warns when the edition looks wrong, and refuses a pack of the other one', () => {
    expect(
      importText('# Thing\n\nLevel 3: Alpha\n\nLevel 6: Beta\n\nWeapon Mastery', c14, { edition: '2014' }).notes.join(),
    ).toMatch(/2024/);
    expect(
      importText(JSON.stringify({ format: 'loreforge.pack', version: 1, id: 'x', name: 'X', edition: '2014' }), c24, {
        edition: '2024',
      }).drafts,
    ).toEqual([]);
  });
  it('Kammerer data', () => {
    const src = {
      archetypes: [
        {
          name: 'Manhunter',
          class: 'Fighter',
          level: {
            3: [
              { featuretextwithbullet: 'Hunt: You track people' },
              { setresource: { name: 'Marks', amount: '2', reset: 'shortrest' } },
              { mystery: 1 },
            ],
            7: [{ modifyresource: { name: 'Marks', amount: '1' } }, { modifyspeedbonus: '10' }],
          },
        },
      ],
    };
    const r = importText(JSON.stringify(src), c14, { edition: '2014' });
    const e = r.drafts[0].entry as Subclass;
    expect(e.features[0]).toMatchObject({
      name: 'Hunt',
      text: 'You track people',
      resources: [{ id: 'marks', max: '2', reset: 'short' }],
    });
    expect(e.features[1]).toMatchObject({
      resources: [{ max: '3', reset: 'short' }],
      effects: [{ type: 'bonus', target: 'speed', value: '10' }],
    });
    expect(r.notes.join()).toMatch(/mystery/);
  });
  it('a resource whose die grows keeps its count', () => {
    const src = {
      archetypes: [
        {
          name: 'Tactician',
          class: 'Fighter',
          level: {
            3: [
              { setresource: { name: 'Dice', diesize: '8', reset: 'shortrest' } },
              { modifyresource: { name: 'Dice', amount: '4' } },
            ],
            7: [{ modifyresource: { name: 'Dice', amount: '1' } }],
            10: [{ setresource: { name: 'Dice', diesize: '10' } }],
          },
        },
      ],
    };
    const e = importText(JSON.stringify(src), c14, { edition: '2014' }).drafts[0].entry as Subclass;
    expect(e.features.map((f) => f.resources)).toEqual([
      [{ id: 'dice', name: 'Dice', max: '4', reset: 'short', die: '8' }],
      [{ id: 'dice', name: 'Dice', max: '5', reset: 'short', die: '8' }],
      [{ id: 'dice', name: 'Dice', max: '5', reset: 'short', die: '10' }],
    ]);
  });
  it('a converted subrace doesn’t repeat its race’s choices', () => {
    const src = {
      subraces: [
        {
          name: 'Mountain Dwarf',
          race: 'Dwarf',
          abilityscorebonuses: [{ strength: 2 }, { constitution: 2 }],
          features: [{ toolproficiencytext: "Smith's Tools or Brewer's Supplies or Mason's Tools" }],
        },
      ],
    };
    const e = importText(JSON.stringify(src), c14, { edition: '2014' }).drafts[0]
      .entry as import('../shared/types.ts').Subspecies;
    expect(e.features.flatMap((f) => f.choices ?? [])).toEqual([]);
  });
  it('a race with points to place, and its size from its text', () => {
    const src = {
      races: [
        {
          name: 'Tinkerfolk',
          basicscores: 'true',
          features: [{ featuretextwithbullet: 'Size: You are Small.' }],
        },
      ],
    };
    const e = importText(JSON.stringify(src), c14, { edition: '2014' }).drafts[0]
      .entry as import('../shared/types.ts').Species;
    expect(e.size).toBe('Small');
    expect(e.features.flatMap((f) => f.choices ?? [])).toMatchObject([{ kind: 'ability', count: '3', repeat: true }]);
  });
  it('reads Windows-1252 files', () => expect(decode(new Uint8Array([0x64, 0x92, 0x73]))).toBe('d’s'));

  const dir = new URL('../private/pages/', import.meta.url); // pages that can't be shared
  it.skipIf(!fs.existsSync(dir))('saved class pages, where there are any', () => {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('_content.html'))) {
      const r = importText(fs.readFileSync(new URL(f, dir), 'utf8'), c24, { edition: '2024' });
      expect(r.drafts[0], f).toMatchObject({ kind: 'class', sure: true });
      const e = r.drafts[0].entry as { id: string; hitDie: number; saves: string[] };
      const known = c24.classes[e.id];
      if (known) expect([f, e.hitDie, [...e.saves].sort()]).toEqual([f, known.hitDie, [...known.saves].sort()]);
    }
  });
});

describe('the AI route', () => {
  it('corrects a subclass the model called a class', () => {
    const blocks = [
      'heres my homebrew fighter thing, the ASH WARDEN',
      'at 3rd: Cinder Step. You gain proficiency in the Stealth skill.',
    ].map((text) => ({ t: 'p' as const, text }));
    const r = applyAi(
      {
        entries: [
          {
            kind: 'class',
            name: 'Ash Warden',
            parent: '',
            first: 1,
            last: 2,
            features: [{ name: 'Cinder Step', level: 3, first: 2, last: 2 }],
          },
        ],
      },
      blocks,
      c14,
      { edition: '2014' },
    );
    expect(r.drafts[0]).toMatchObject({ kind: 'subclass', entry: { name: 'Ash Warden', classId: 'fighter' } });
  });
});
