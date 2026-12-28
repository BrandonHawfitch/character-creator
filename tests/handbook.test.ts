/** Documents: read from Markdown, searched, and only sent to those who may read them. */
import { describe, expect, it } from 'vitest';
import { fileOf, inline, parse, parts, picturesIn, plain, search, titleOf } from '../shared/markdown.ts';
import { testApp } from './app.ts';

const MD = `---
author: x
---
# The *Night*

Welcome.
Second line.

## Rules
<!-- secret note -->
1. First
2. Second
   - under it
   runs on

   still second
3. Third

| Who | What |
| --- | :--: |
| Ann | wins \\| loses |
| Bo |

> Quoted **text**
> - with a list

![A map](pictures/The%20Hill.png)

---

## Rules
\`\`\`
# not a heading
\`\`\`
- one
- two

- three
`;

describe('Markdown', () => {
  const b = parse(MD);
  it('knows headings, lists in lists, tables, quotes, pictures and code', () => {
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'h', 'list', 'table', 'quote', 'img', 'hr', 'h', 'code', 'list']);
    expect(b.filter((x) => x.t === 'h').map((x) => x.t === 'h' && [x.level, x.id])).toEqual([
      [1, 'the-night'],
      [2, 'rules'],
      [2, 'rules-2'],
    ]);
    expect(b[3]).toMatchObject({ start: 1, items: [{ text: 'First' }, { text: 'Second' }, { text: 'Third' }] });
    expect(b[3].t === 'list' && b[3].items[1].sub.map((x) => x.t)).toEqual(['list', 'p']);
    expect(b[4]).toMatchObject({
      head: ['Who', 'What'],
      rows: [
        ['Ann', 'wins | loses'],
        ['Bo', ''],
      ],
    });
    expect(b[5]).toMatchObject({ blocks: [{ t: 'p' }, { t: 'list' }] });
    expect(b[9]).toEqual({ t: 'code', text: '# not a heading' });
    expect(b[10].t === 'list' && b[10].items.map((x) => x.text)).toEqual(['one', 'two', 'three']);
    expect(JSON.stringify(b)).not.toMatch(/secret note|author/);
  });
  it('keeps emphasis, links and signs that mean nothing apart', () => {
    expect(inline('a **b *c*** d')).toEqual(['a ', { t: 'b', text: ['b ', { t: 'i', text: ['c'] }] }, ' d']);
    expect(inline('[x](https://a.b "t") `*y*`')).toEqual([
      { t: 'link', to: 'https://a.b', text: ['x'] },
      ' ',
      { t: 'code', text: ['*y*'] },
    ]);
    for (const t of ['2 * 3 * 4', 'snake_case_name', '5 ft. * 2', 'a_b', '**open', '<b>x</b>'])
      expect(plain(t)).toBe(t);
    expect(plain('\\*not\\* bold')).toBe('*not* bold');
  });
  it('never hangs, whatever it is given', () => {
    for (const t of [
      '*'.repeat(5000),
      '['.repeat(5000),
      '> '.repeat(2000),
      '- '.repeat(2000),
      '|'.repeat(3000),
      '- a\n'.repeat(3000),
      '_a '.repeat(3000),
    ]) {
      const from = performance.now();
      parts(parse(t));
      expect(performance.now() - from, t.slice(0, 6)).toBeLessThan(1500);
    }
    let deep = '';
    for (let i = 0; i < 60; i++) deep += `${' '.repeat(i * 2)}- x\n`;
    expect(
      parts(parse(deep))
        .map((p) => p.text)
        .join()
        .match(/x/g),
    ).toHaveLength(60);
  });
  it('finds titles and pictures', () => {
    expect(titleOf(MD, 'a.md')).toBe('The Night');
    expect(titleOf('Just text', 'house_rules-2.txt')).toBe('house rules 2');
    expect(picturesIn(MD)).toEqual(['the hill.png']);
    expect(fileOf('a\\b\\C.PNG?x')).toBe('c.png');
  });
  it('searches by section, the heading first, with every word', () => {
    const doc = (id: string, text: string) => ({ id, title: titleOf(text, id), parts: parts(parse(text)) });
    const docs = [
      doc('a', '# Night\n## Movement\nYou may dash through the Café door.\n## Hiding\nMovement is slower.'),
      doc('b', '# Items\n## Dash boots\nThey help.'),
    ];
    expect(search(docs, 'movement').map((h) => [h.doc, h.part])).toEqual([
      ['a', 'movement'],
      ['a', 'hiding'],
    ]);
    expect(search(docs, 'dash')[0].part).toBe('dash-boots');
    const [hit] = search(docs, 'cafe dash');
    expect(hit.around.filter((x) => x.hit).map((x) => x.text)).toEqual(['dash', 'Café']);
    expect(search(docs, 'dragon')).toEqual([]);
    expect(search(docs, '  ')).toEqual([]);
  });
});

describe('the handbook', () => {
  const { call, raw, url, join } = testApp('handbook');
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  it('shows players only what the DM shared with them, pictures too', async () => {
    const dm = await join('Dee');
    const [ann, ben] = [await join('Ann'), await join('Ben')];
    const see = async (who: { cookie: string }) => (await call('GET', 'handbook', undefined, who.cookie)).body;
    const act = (b: unknown, who = dm) => call('POST', 'handbook', b, who.cookie);
    const made = await act({
      do: 'add',
      docs: [
        { title: 'Rules', text: 'Hi ![m](p/Map.png)', file: 'rules.md' },
        { title: 'The twist', text: 'It was the butler ![m](twist.png)', file: 'twist.md' },
      ],
    });
    expect(made.body.docs.map((d: any) => d.to)).toEqual([[], []]);
    for (const n of ['Map.png', 'twist.png'])
      expect((await raw(`handbook/picture/${n}`, PNG, dm.cookie)).status).toBe(200);
    expect(await see(ann)).toEqual({ docs: [], pictures: {} });
    const [rules, twist] = made.body.docs.map((d: any) => d.id);
    await act({ do: 'share', ids: [rules], to: 'all' });
    await act({ do: 'share', ids: [twist], to: [ben.id] });
    const forAnn = await see(ann);
    expect(forAnn.docs.map((d: any) => d.title)).toEqual(['Rules']);
    expect(forAnn.docs[0]).not.toHaveProperty('to');
    expect(JSON.stringify(forAnn)).not.toMatch(/twist|butler/);
    expect((await call('GET', 'handbook/titles', undefined, ann.cookie)).body).toHaveLength(1);
    const pics = (await see(ben)).pictures;
    const get = (id: string, who: { cookie: string }) =>
      fetch(url(`handbook/picture/${id}`), { headers: { cookie: who.cookie } });
    expect((await get(pics['twist.png'], ben)).headers.get('content-type')).toBe('image/png');
    expect((await get(pics['twist.png'], ann)).status).toBe(404);
    expect((await get(pics['map.png'], ann)).status).toBe(200);

    // a newer file takes the place of the old one, and stays shared
    await act({ do: 'add', docs: [{ title: 'Rules 2', text: 'New', file: 'rules.md' }] });
    expect((await see(ann)).docs).toMatchObject([{ id: rules, title: 'Rules 2', text: 'New' }]);
    expect((await see(ann)).pictures).toEqual({});
    await act({ do: 'move', id: twist, by: -1 });
    expect((await see(ben)).docs.map((d: any) => d.id)).toEqual([twist, rules]);
    await act({ do: 'put', id: rules, title: 'R', text: 'x' });
    await act({ do: 'delete', id: twist });
    expect((await see(ben)).docs.map((d: any) => d.title)).toEqual(['R']);
  });
  it('lets only the DM change it, and refuses what isn’t a document', async () => {
    const eve = await join('Eve');
    const dm = (await call('GET', 'state')).body.profiles.find((p: any) => p.role === 'dm');
    const { cookie } = await call('POST', 'login', { id: dm.id });
    expect((await call('POST', 'handbook', { do: 'add', docs: [{ title: 'x', text: 'y' }] }, eve.cookie)).status).toBe(
      403,
    );
    expect((await raw('handbook/picture/x.png', PNG, eve.cookie)).status).toBe(403);
    expect((await raw('handbook/picture/x.png', 'nonsense', cookie)).status).toBe(400);
    expect((await call('POST', 'handbook', { do: 'delete', id: 'nope' }, cookie)).status).toBe(404);
    expect(
      (await call('POST', 'handbook', { do: 'add', docs: [{ title: 'x', text: 'y'.repeat(400_001) }] }, cookie)).body
        .error,
    ).toMatch(/too long/);
    expect((await call('GET', 'handbook')).status).toBe(401);
  });
});
