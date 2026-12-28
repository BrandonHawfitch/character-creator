/** The small helpers everything else stands on: reading pages into blocks, names, formulas, actions and scenes. */
import { describe, expect, it } from 'vitest';
import { deriveActions, playActions, standardActions } from '../shared/actions.ts';
import { compute, levelDown, levelUp } from '../shared/engine.ts';
import { checkFormula, evalBool, evalNumber } from '../shared/formula.ts';
import { detectFormat, fromHtml, fromMarkdown, fromText, parseCsv } from '../shared/import/blocks.ts';
import { importText } from '../shared/import/index.ts';
import { EMPTY, stageView } from '../shared/stage.ts';
import { unfinished } from '../shared/unfinished.ts';
import { ordinal, slug, readFiles, stepFormula, title, uid } from '../shared/util.ts';
import { c14, c24, make } from './helpers.ts';
import { rolls, table } from './table.ts';

describe('reading pages', () => {
  it('knows what kind of text it was given', () => {
    const kinds: [string, string, string?][] = [
      ['{"a":1}', 'json'],
      ['{not json} but a remark', 'text'],
      ['<!DOCTYPE html><p>Hi</p>', 'html'],
      ['Some words <table><tr><td>1</td></tr></table>', 'html'],
      ['Name,Level,School,Range\nFireball,3,Evocation,150', 'csv'],
      ['a,b\n1,2', 'csv', 'mine.CSV'],
      ['# Ranger\n\nText', 'markdown'],
      ['Just a sentence.', 'text'],
    ];
    for (const [s, k, f] of kinds) expect([s, detectFormat(s, f)]).toEqual([s, k]);
  });
  it('HTML: keeps headings, bold, lists and tables, and drops menus and scripts', () => {
    const r = fromHtml(`<title>Site</title><nav>Menu</nav><div id="page-content"><h1>Ash&nbsp;Warden</h1>
      <script>alert(1)</script><p>A <strong>Bold</strong> claim.<br>Next line</p><div class="toc">Contents</div>
      <ul><li>One<ul><li>Inner</li></ul></li></ul><table><tr><th>Level</th><th>Uses</th></tr><tr><td>1</td><td>2</td></tr></table></div>`);
    expect(r.title).toBe('Ash Warden');
    expect(r.blocks).toEqual([
      { t: 'h', level: 1, text: 'Ash Warden' },
      { t: 'p', text: 'A **Bold** claim.' },
      { t: 'p', text: 'Next line' },
      { t: 'li', text: 'One' },
      { t: 'li', text: 'Inner' },
      {
        t: 'table',
        rows: [
          ['Level', 'Uses'],
          ['1', '2'],
        ],
      },
    ]);
  });
  it('Markdown: links lose their address, tables lose their ruler', () => {
    const b = fromMarkdown(
      '---\nx: 1\n---\n## The *Pit*\nSee [here](http://x).\n**Range:** 30\n**Time:** 1\n\n1. First\n|A|B|\n|--|:-:|\n|1|2|',
    );
    expect(b).toEqual([
      { t: 'h', level: 2, text: 'The Pit' },
      { t: 'p', text: 'See here.' },
      { t: 'p', text: '**Range:** 30' },
      { t: 'p', text: '**Time:** 1' },
      { t: 'li', text: 'First' },
      {
        t: 'table',
        rows: [
          ['A', 'B'],
          ['1', '2'],
        ],
      },
    ]);
  });
  it('plain text: title-like lines become headings', () => {
    expect(fromText('Ash Warden\n\nCinder Step\nYou move 10 feet.\n• a point').map((b) => b.t)).toEqual([
      'h',
      'h',
      'p',
      'li',
    ]);
  });
  it('CSV: quotes, commas and line breaks inside cells', () => {
    expect(parseCsv('Name,Text\r\n"Ray, Blue","Says ""hi""\nthen stops"\r\n\r\n')).toEqual([
      { name: 'Ray, Blue', text: 'Says "hi"\nthen stops' },
    ]);
    expect(parseCsv('Name;Level\nFly;3')).toEqual([{ name: 'Fly', level: '3' }]);
  });
  it('nonsense never throws', () => {
    for (const s of ['', ' ', '\0\0', '<', '|', '[]', '{}', 'null', '"', '<<<>>>', '#', 'a'.repeat(5000)])
      expect(() => importText(s, c14, { edition: '2014' })).not.toThrow();
  });
});

describe('words and numbers', () => {
  it('ids, titles and places', () => {
    expect(slug("Mordenkainen's Café—Two")).toBe('mordenkainens-cafe-two');
    expect(title('THE ORDER OF THE LYCAN')).toBe('The Order of the Lycan');
    expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal).join(' ')).toBe(
      '1st 2nd 3rd 4th 11th 12th 13th 21st 102nd 111th',
    );
    expect(new Set(Array.from({ length: 500 }, uid)).size).toBe(500);
  });
  it('a column of a class table becomes a formula, and gives the same column back', () => {
    const col = [0, 2, 2, 3, 3, 3, 4];
    const f = stepFormula(col);
    expect(checkFormula(f)).toBeNull();
    expect(col.map((_, i) => evalNumber(f, { vars: { classLevel: i + 1 }, fns: {} }))).toEqual(col);
    expect(stepFormula([0, 0])).toBe('0');
    expect([
      evalBool(undefined, { vars: {}, fns: {} }),
      evalBool('level >= 5', { vars: { level: 4 }, fns: {} }),
    ]).toEqual([true, false]);
  });
  it('says what an entry still needs', () => {
    expect(unfinished('feats', { id: '', name: ' ' })).toBe('give it a name');
    expect(unfinished('subclasses', { id: 'x', name: 'X', classId: 'nope' }, c14)).toBe('choose its class');
    expect(unfinished('subclasses', { id: 'x', name: 'X', classId: 'fighter', features: [] }, c14)).toBe('');
    expect(unfinished('classes', { id: 'x', name: 'X', saves: ['str'] })).toBe('choose two saving throws');
    const f = { id: 'f', name: 'F', effects: [{ type: 'bonus', target: 'ac', value: '2 +' }] };
    expect(unfinished('feats', { id: 'x', name: 'X', features: [f] })).toBe('fix “2 +”');
  });
  it('every built-in entry is finished by the same rules', () => {
    for (const c of [c14, c24])
      for (const l of ['classes', 'subclasses', 'species', 'subspecies', 'feats', 'spells', 'items'] as const)
        for (const e of Object.values(c[l])) expect([l, e.id, unfinished(l, e, c)]).toEqual([l, e.id, '']);
  });
});

describe('actions', () => {
  it('finds a feature’s action, its cost and its save in the text', () => {
    const [a] = deriveActions({
      id: 'burst',
      name: 'Burst',
      text: 'As a bonus action, you can spend 2 ki points. Each creature within 5 feet must make a Dexterity saving throw or take 2d6 fire damage.',
    });
    expect(a).toMatchObject({ time: 'bonus', pool: 'ki', cost: '2', save: 'dex' });
    expect(deriveActions({ id: 'x', name: 'X', text: 'You know two more languages.' })).toEqual([]);
  });
  it('the actions everyone has follow the edition and the number of attacks', () => {
    const at = (y: '2014' | '2024', level: number) =>
      standardActions(y, compute(make(y, 'fighter', level, [16, 12, 14, 8, 10, 10]), y === '2014' ? c14 : c24));
    expect(at('2014', 5).find((a) => a.name === 'Attack')!.text).toMatch(/2 attacks.*grapple/);
    expect(at('2024', 4).find((a) => a.name === 'Attack')!.text).toMatch(/one attack.*equip/);
    for (const y of ['2014', '2024'] as const)
      expect(at(y, 1).map((a) => a.name)).toEqual(expect.arrayContaining(['Dash', 'Disengage', 'Dodge', 'Help']));
  });
  it('every class at every level has a working sheet, and going up then down changes nothing', () => {
    for (const [y, content] of [
      ['2014', c14],
      ['2024', c24],
    ] as const)
      for (const id of Object.keys(content.classes)) {
        let c = make(y, id, 1, [14, 14, 14, 14, 14, 14]);
        for (let level = 2; level <= 20; level++) {
          c = levelUp(c, id, 'avg');
          const s = compute(c, content);
          expect([id, s.level, s.hp.value > level]).toEqual([id, level, true]);
          expect(() => playActions(c, s)).not.toThrow();
        }
        const before = compute(c, content);
        const back = compute(levelDown(levelUp(c, 'fighter', 5), content), content);
        expect([back.hp.value, back.ac.value, back.level]).toEqual([before.hp.value, before.ac.value, 20]);
      }
  });
});

describe('what the table shows', () => {
  it('scores in order, without hidden lines, and follows the game when a scene is gone', () => {
    const s = {
      ...EMPTY,
      mode: 'scene' as const,
      scene: 'a',
      scenes: [
        {
          id: 'a',
          name: 'Notes for the DM',
          title: 'Tug',
          rank: true,
          mood: 'rain' as const,
          lines: [
            { id: '1', name: 'Red', value: 2 },
            { id: '2', name: 'Blue', value: 5 },
            { id: '3', name: 'Trap', value: 9, hidden: true },
          ],
        },
      ],
    };
    const v = stageView(s, () => []);
    expect(v).toMatchObject({ mode: 'scene', mood: 'rain' });
    expect(v.scene!.lines.map((l) => l.name)).toEqual(['Blue', 'Red']);
    expect(JSON.stringify(v)).not.toMatch(/Trap|Notes for the DM/);
    expect(stageView({ ...s, mood: 'snow' }, () => []).mood).toBe('snow');
    expect(stageView({ ...s, scenes: [] }, () => [])).toEqual({ mode: 'auto', mood: 'none' });
  });
});

describe('files the app exported', () => {
  const file = (name: string, text: string) => new File([text], name);
  const good = file('pit.json', '{"format":"loreforge.encounter","name":"Pit"}');
  it('reads several at once', async () => {
    expect((await readFiles([good, good], 'loreforge.encounter', 'is wrong.')).map((x) => x.name)).toEqual([
      'Pit',
      'Pit',
    ]);
  });
  it('names the one that doesn’t belong, before anything is imported', async () => {
    const read = (...f: File[]) => readFiles(f, 'loreforge.encounter', 'is wrong.');
    await expect(read(good, file('sol.json', '{"format":"loreforge.character"}'))).rejects.toThrow(
      'sol.json is wrong.',
    );
    await expect(read(good, file('notes.txt', 'Hello'))).rejects.toThrow('notes.txt isn’t JSON.');
    await expect(read(file('empty.json', 'null'))).rejects.toThrow('empty.json is wrong.');
  });
});

describe('smaller changes to a map', () => {
  it('turns an area, takes someone off, drops and deletes things, and removes the map', () => {
    const t = table(['Ann', 'Bo']);
    const [A, B] = t.ids('Ann', 'Bo');
    t.map({ m: 'new', cols: 8, rows: 8 }).map({ m: 'place', at: { [A]: [1, 1], [B]: [6, 6] } });
    t.map({ m: 'area', put: { id: 'a', name: 'Beam', color: '#aa3300', at: [8, 9, 10] } });
    t.map({ m: 'area-turn', id: 'a', about: 'self' });
    expect(new Set(t.e.map!.areas![0].at.map((i) => i % 8)).size).toBe(1); // lying down, now standing
    t.map({ m: 'thing', put: { id: 'cup', name: 'Cup', x: 1, y: 2, color: '#ffcc00' } as any });
    t.do({ do: 'ffa', on: true }).do({ do: 'start', rolls: rolls(t, { Ann: 15, Bo: 5 }) });
    t.map({ m: 'take', id: A, thing: 'cup' }).map({ m: 'step', id: A, dx: 1, dy: 0, from: [1, 1] });
    expect(() => t.map({ m: 'leave', id: B, thing: 'cup' })).toThrow('You don’t have that.');
    t.map({ m: 'leave', id: A, thing: 'cup' });
    expect(t.e.map!.things![0]).toMatchObject({ x: 2, y: 1 });
    expect(t.e.map!.things![0].by).toBeUndefined();
    t.map({ m: 'thing-off', id: 'cup' }).map({ m: 'lift', ids: [B] });
    expect([t.e.map!.things ?? [], t.e.map!.tokens[B]]).toEqual([[], undefined]);
    t.map({ m: 'drop' });
    expect(t.e.map).toBeUndefined();
    expect(() => t.map({ m: 'fall' })).toThrow('no map yet');
  });
});
