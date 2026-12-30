/** Characters written onto the sheets people use elsewhere and read back in. */
import { describe, expect, it } from 'vitest';
import { readPdf } from '../server/pdf.ts';
import { readSheet } from '../server/routes/sheets.ts';
import { fillAll } from '../shared/assist/suggest.ts';
import { compute } from '../shared/engine.ts';
import { checkCharacter } from '../shared/schema.ts';
import { differences, unlisted } from '../shared/sheetfile/compare.ts';
import { assign, editionOf, makeCharacter } from '../shared/sheetfile/make.ts';
import { findClasses, findSpecies, itemMatcher, readThing } from '../shared/sheetfile/names.ts';
import { type Character, type Content, newCharacter } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24 } from './helpers.ts';
import { beyond, docx, type Fields, official2014, official2024, pdf, printed, typed } from './sheets.ts';

const hero = (cls: string, level: number, content: Content = c14, name = 'Mira Thorn'): Character => {
  const c = { ...newCharacter(content.edition, 'me', 'x'), name };
  c.build.levels = Array.from({ length: level }, (_, i) => ({
    class: cls,
    hp: i ? ('avg' as const) : ('max' as const),
  }));
  return fillAll(c, content);
};
const both = { '2014': c14, '2024': c24 };
const read = (file: Buffer | string, content = c14, name = 'sheet.pdf') =>
  checkCharacter(
    makeCharacter(readSheet(Buffer.from(file as Buffer), name), content, { owner: 'me', id: 'y', file: name }),
  );
const off = (c: Character, content = c14) => differences(c, compute(c, content));
/** all of them, however they came by them: a cantrip from a circle or from the class is the same one */
const spellsOf = (c: Character) =>
  [
    ...new Set([
      ...Object.values(c.spells).flatMap((s) => [...s.known, ...s.prepared]),
      ...compute(c, c14).allSlots.flatMap((s) => (s.choice.kind === 'spell' ? s.chosen : [])),
    ]),
  ].sort();
const gear = (c: Character) => {
  const n: Record<string, number> = {};
  for (const e of c.inventory) n[e.item ?? e.name ?? ''] = (n[e.item ?? e.name ?? ''] ?? 0) + e.qty;
  return n;
};
const notes = (c: Character, kind: string) => c.imported!.notes.filter((n) => n.kind === kind).map((n) => n.text);

describe('a character comes back as it was', () => {
  const same = (c: Character, file: Buffer | string, content: Content) => {
    const got = read(file, content);
    const [a, b] = [compute(c, content), compute(got, content)];
    expect(off(got, content)).toEqual([]);
    expect(unlisted(got, b)).toEqual([]);
    expect(got.name).toBe('Mira Thorn');
    expect(b.classes).toEqual(a.classes);
    expect(got.build.species).toBe(c.build.species);
    expect(got.build.background).toBe(c.build.background);
    expect([b.hp.value, b.ac.value, b.speed.value]).toEqual([a.hp.value, a.ac.value, a.speed.value]);
    for (const s of Object.keys(a.skills)) expect(b.skills[s].value, s).toBe(a.skills[s].value);
    expect(gear(got)).toEqual(gear(c));
    return got;
  };
  for (const cls of Object.keys(c14.classes))
    it(`2014 ${cls}, on the official sheet, from D&D Beyond and as text`, () => {
      for (const level of [1, 5]) {
        const c = hero(cls, level);
        for (const file of [pdf(official2014(c, c14)), pdf(beyond(c, c14), { packed: true }), typed(c, c14)]) {
          expect(spellsOf(same(c, file, c14))).toEqual(spellsOf(c));
        }
      }
    });
  for (const cls of Object.keys(c24.classes))
    it(`2024 ${cls}, on the official sheet and as text`, () => {
      const c = hero(cls, 5, c24);
      same(c, pdf(official2024(c, c24), { packed: true, grouped: true }), c24);
      same(c, typed(c, c24), c24);
    });
  it('from a sheet that was printed, and from a Word file', () => {
    for (const cls of ['fighter', 'paladin']) {
      const c = hero(cls, 5);
      same(c, printed(c, c14), c14);
      same(c, docx(typed(c, c14).split('\n')), c14);
    }
  });
  it('with levels in two classes, and the one whose saves they have comes first', () => {
    const c = { ...newCharacter('2014', 'me', 'x'), name: 'Mira Thorn' };
    c.build.levels = ['rogue', 'rogue', 'rogue', 'fighter', 'fighter'].map((k, i) => ({
      class: k,
      hp: i ? 'avg' : 'max',
    }));
    const full = fillAll(c, c14);
    const file = typed(full, c14).replace(/^Class: .*$/m, 'Class: Fighter 2 / Rogue 3');
    expect(read(file).build.levels[0].class).toBe('rogue');
    expect(off(read(file))).toEqual([]);
  });
  it('with hit points that were rolled', () => {
    const c = hero('fighter', 5);
    c.build.levels[1].hp = 10;
    c.build.levels[2].hp = 3;
    const got = read(typed(c, c14));
    expect(compute(got, c14).hp.value).toBe(compute(c, c14).hp.value);
    expect(notes(got, 'guess').join()).toMatch(/Hit points per level/);
  });
});

describe('what doesn’t fit is said', () => {
  const c = hero('fighter', 5);
  const with_ = (more: Fields) => read(pdf({ ...official2014(c, c14), ...more }));
  it('numbers that come out differently', () => {
    const got = with_({ AC: '21', HPMax: '99' });
    expect(off(got).map((d) => [d.key, d.sheet])).toEqual([
      ['hp', 99],
      ['ac', 21],
    ]);
    // using the sheet's number settles it
    expect(off({ ...got, overrides: { ac: 21, hp: 99 } })).toEqual([]);
  });
  it('a score that doesn’t match is one difference, not one for every number it is part of', () => {
    const got = with_({});
    const dex = got.build.abilities.base.dex! + 4;
    const other = {
      ...got,
      build: { ...got.build, abilities: { ...got.build.abilities, base: { ...got.build.abilities.base, dex } } },
    };
    expect(off(other).map((d) => d.key)).toEqual(expect.arrayContaining(['score.dex']));
    expect(off(other).some((d) => d.key.startsWith('skill.'))).toBe(false);
  });
  it('things the library doesn’t have', () => {
    const got = with_({ Background: 'Sky Pirate', 'Race ': 'Moonkin', Equipment: 'Clockwork parrot, Longsword' });
    expect(notes(got, 'unknown').join()).toMatch(/Moonkin[^]*Sky Pirate[^]*Clockwork parrot/);
    expect(got.inventory.some((e) => e.name === 'Clockwork parrot' && !e.item)).toBe(true);
    expect(got.build.species).toBeUndefined();
  });
  it('what is missing', () => {
    const got = read('Name: Bo\nClass: Fighter 3\nRace: Hill Dwarf\nSTR 16\nDEX 12\nCON 15\nAC: 17');
    expect(notes(got, 'missing')[0]).toMatch(
      /background, equipment, a score for Intelligence, Wisdom and Charisma and hit points/,
    );
    expect(off(got).map((d) => d.key)).toEqual(['ac']);
  });
  it('a missing score is worked out from its skills', () => {
    const got = with_({ WIS: '', WISmod: '' });
    const was = compute(c, c14);
    expect(compute(got, c14).mods.wis).toBe(was.mods.wis);
    expect(notes(got, 'missing').join()).toMatch(/no Wisdom score/);
    expect(off(got)).toEqual([]);
  });
  it('spells that don’t fit are left out by name', () => {
    const wizard = hero('wizard', 3);
    const got = read(`${typed(wizard, c14)}\n- Cure Wounds\n- Star Hammer\n`);
    expect(notes(got, 'left').join()).toMatch(/Cure Wounds/);
    expect(notes(got, 'unknown').join()).toMatch(/Star Hammer/);
    expect(spellsOf(got)).not.toContain('cure-wounds');
  });
  it('the sheet’s own words are kept to look at', () => {
    expect(with_({}).imported!.rest.map((r) => r.label)).toEqual(expect.arrayContaining(['Features', 'Proficiencies']));
  });
});

describe('files that can’t be read say why', () => {
  const says = (file: Buffer | string, name: string) => {
    try {
      readSheet(Buffer.from(file as Buffer), name);
      return 'read';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const full = official2014(hero('fighter', 5), c14);
  it.each([
    ['a scan', pdf({}), /scan or a photo/],
    ['a protected file', pdf(full, { encrypt: true }), /protected/],
    [
      'an empty form',
      pdf(Object.fromEntries(Object.entries(full).map(([k, v]) => [k, typeof v === 'boolean' ? false : '']))),
      /empty sheet/,
    ],
    ['a damaged file', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3000, 'obj <<')]), /damaged/],
    ['a picture', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]), /is a picture/],
    ['another document', 'Pancakes\nFlour: 200 g\nMilk 300 ml', /doesn’t look like a character sheet/],
    ['some JSON', '{"a":1}', /not a Loreforge character/],
    ['nothing', '', /doesn’t look like/],
  ])('%s', (_, file, why) => expect(says(file as Buffer, 'x')).toMatch(why as RegExp));
  it('a file cut off or changed anywhere gives an answer, and quickly', () => {
    const good = pdf(full, { packed: true });
    const start = Date.now();
    for (let i = 1; i < 60; i++) {
      says(good.subarray(0, Math.floor((good.length * i) / 60)), 'x.pdf');
      const bent = Buffer.from(good);
      for (let j = 0; j < 20; j++) bent[(i * 7919 + j * 104729) % bent.length] = (i * 31 + j) % 256;
      says(bent, 'x.pdf');
    }
    expect(Date.now() - start).toBeLessThan(15_000);
  });
  it('objects that refer to themselves don’t go on forever', () => {
    const loop = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >> endobj
2 0 obj << /Type /Pages /Kids [2 0 R 3 0 R] /Parent 2 0 R >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /Contents 3 0 R >> endobj
4 0 obj << /T (a) /Kids [4 0 R] /Parent 4 0 R /V 4 0 R >> endobj
trailer << /Root 1 0 R >>`;
    expect(() => readPdf(Buffer.from(loop))).not.toThrow();
  });
});

describe('which rules', () => {
  it('goes by what only one of them has, and asks when it could be either', () => {
    for (const cls of ['fighter', 'rogue', 'cleric'])
      for (const [e, content] of [
        ['2014', c14],
        ['2024', c24],
      ] as const)
        expect([e, undefined]).toContain(
          editionOf(readSheet(Buffer.from(typed(hero(cls, 5, content), content)), 'a.txt'), both),
        );
    const plain =
      'Name: Bo\nClass: Fighter 1\nRace: Human\nSTR 16\nDEX 12\nCON 15\nINT 8\nWIS 10\nCHA 13\nAC: 17\nHP: 12';
    expect(editionOf(readSheet(Buffer.from(plain), 'a.txt'), both)).toBeUndefined();
  });
});

describe('names', () => {
  it('reads things as people write them', () => {
    expect(readThing('2x Potion of Healing (attuned)')).toMatchObject({
      name: 'Potion of Healing',
      qty: 2,
      attuned: true,
    });
    expect(readThing('Arrows (20)')).toMatchObject({ name: 'Arrows', qty: 20 });
    expect(readThing('+1 longsword')).toMatchObject({ name: 'longsword', qty: 1, bonus: 1 });
    const find = itemMatcher(c14);
    expect(find('Light crossbow')?.item.id).toBe('crossbow-light');
    expect(find('Chain mail armor')?.item.id).toBe('chain-mail');
    expect(find('Clockwork parrot')).toBeUndefined();
  });
  it('finds classes and species in one line', () => {
    expect(findClasses('Fighter 3 / Rogue 2', c14).found.map((k) => [k.id, k.level])).toEqual([
      ['fighter', 3],
      ['rogue', 2],
    ]);
    expect(findSpecies('Level 5 Hill Dwarf Fighter', c14)).toEqual({ species: 'dwarf', subspecies: 'hill-dwarf' });
  });
  it('shares things out so that each finds a place', () => {
    const set = (...a: string[]) => new Set(a);
    expect(
      assign(
        [
          { room: 1, from: set('a', 'b') },
          { room: 1, from: set('a') },
        ],
        ['a', 'b'],
      ),
    ).toEqual([['b'], ['a']]);
  });
});

describe('sent to the server', () => {
  const { call, raw, app } = testApp('sheets');
  it('makes a character for whoever sent it, and asks about the rules when it has to', async () => {
    const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    const ann = await call('POST', 'profiles', { name: 'Ann' });
    const send = async (file: Buffer | string, to: string, cookie = ann.cookie) => {
      const r = await raw(`sheets/${to}`, file, cookie);
      return { status: r.status, body: JSON.parse(r.bytes.toString()) };
    };
    const made = await send(pdf(official2014(hero('cleric', 3), c14)), `auto/${encodeURIComponent('Mira & co.pdf')}`);
    expect(made.body.character).toMatchObject({
      name: 'Mira Thorn',
      edition: '2014',
      ownerId: ann.body.id,
      imported: { from: 'Mira & co.pdf' },
    });
    expect(app.store.characters.has(made.body.character.id)).toBe(true);
    // checked: the sheet's words aren't kept
    const { imported: _, ...done } = made.body.character;
    expect((await call('PUT', `characters/${done.id}`, done, ann.cookie)).body.imported).toBeUndefined();

    const plain =
      'Name: Bo\nClass: Fighter 1\nRace: Human\nSTR 16\nDEX 12\nCON 15\nINT 8\nWIS 10\nCHA 13\nAC: 17\nHP: 12';
    expect((await send(plain, 'auto/bo.txt')).body).toEqual({ ask: { name: 'Bo' } });
    expect((await send(plain, '2024/bo.txt')).body.character.edition).toBe('2024');
    await call('PATCH', `profiles/${ann.body.id}`, { rules: '2024' }, ann.cookie);
    expect((await send(plain, 'auto/bo.txt')).body.character.edition).toBe('2024');
    expect((await send(typed(hero('fighter', 5), c14), 'auto/x.txt')).body).toEqual({
      ask: { name: 'Mira Thorn', sure: '2014' },
    });

    expect(await send(pdf({}), 'auto/scan.pdf')).toMatchObject({
      status: 400,
      body: { error: expect.stringMatching(/scan/) },
    });
    expect((await send(plain, '1999/bo.txt')).status).toBe(400);
    expect((await send(plain, 'auto/bo.txt', '')).status).toBe(401);
    expect((await send(plain, 'auto/bo.txt', dm)).status).toBe(200);
  });
});
