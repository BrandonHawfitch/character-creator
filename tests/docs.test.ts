/** The documents have to match the app: every label, file, setting, command and format they mention. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TILES } from '../shared/map/index.ts';
import { checkPack } from '../shared/schema.ts';
import { ABILITIES, PACK_LISTS } from '../shared/types.ts';

const root = path.join(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const files = (dir: string, end: RegExp): string[] =>
  fs
    .readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => end.test(f))
    .map((f) => `${dir}/${f.replaceAll('\\', '/')}`);
const DOCS = ['README.md', ...files('docs', /\.md$/)];
const code = ['web', 'shared', 'server', 'scripts', 'helper']
  .flatMap((d) => files(d, /\.(ts|tsx|mjs)$/))
  .map(read)
  .join('\n');
const plain = (s: string) => s.replace(/\s+/g, ' ').replaceAll('’', "'").replaceAll('&amp;', '&');
const anchor = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s/g, '-');

it.each(DOCS)('%s: every link leads somewhere', (doc) => {
  for (const [, to] of read(doc).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(to)) continue;
    const [file, part] = to.split('#');
    const at = file ? path.join(path.dirname(doc), file) : doc;
    expect(fs.existsSync(path.join(root, at)), `${doc} → ${to}`).toBe(true);
    if (part) {
      const heads = [...read(at).matchAll(/^#+ (.+)$/gm)].map((m) => anchor(m[1]));
      expect(heads, `${doc} → ${to}`).toContain(part);
    }
  }
});

it('the guide only names buttons and pages that exist', () => {
  const app = plain(code);
  /** words in bold that are for emphasis, not labels */
  const words = [
    'Joining',
    'Making a character',
    'Playing',
    'Resting',
    'Summoning',
    'Bringing a character from another sheet',
    'When a player summons something',
    'Making magic items',
    'At the table',
    'Exploring',
    'Fighting',
    'Doors',
    'envelope',
    "When you're out of a fight",
  ];
  words.push('What players see', 'The starting point', 'Invite players', "A player's own device", 'The Areas tab');
  words.push('The game', 'Bets', 'The result', 'roll requests', 'notes to the DM', 'The DM', 'The table', 'Choose');
  const missing = [...read('docs/GUIDE.md').matchAll(/\*\*([^*\n]+)\*\*/g)]
    .flatMap((m) => m[1].split(/ > |: /))
    .map((x) => plain(x).replace(/[ .:,]+$/, ''))
    .filter((x) => x && !words.includes(x) && !app.includes(x));
  expect(missing).toEqual([]);
});

it('every setting and command is real, and none is missing', () => {
  const readme = read('README.md');
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  for (const doc of DOCS)
    for (const [, x] of read(doc).matchAll(/npm run ([\w:-]+)/g)) expect(Object.keys(scripts)).toContain(x);
  for (const x of Object.keys(scripts)) if (!['start', 'test'].includes(x)) expect(readme, x).toContain(`npm run ${x}`);
  const server = files('server', /\.ts$/).map(read).join('\n');
  const used = new Set([...server.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]));
  const said = [...readme.matchAll(/^\| `([A-Z_]+)` \|/gm)].map((m) => m[1]);
  expect(said.sort()).toEqual([...used].sort());
});

it('the code map names files that exist, and every test', () => {
  const map = read('docs/ARCHITECTURE.md');
  let dir = '';
  for (const line of map.split('\n')) {
    dir = /^## (\w+)\/$/.exec(line)?.[1] ?? (line.startsWith('## ') ? '' : dir);
    for (const [, f] of line.matchAll(/`([\w./-]+(?:\.tsx?|\/))`/g)) {
      if (['data/', 'dist/', 'release/'].includes(f)) continue; // made by using it
      const inside = /^\| `(\w+\/)`/.exec(line)?.[1] ?? '';
      const at = [f, `${dir}/${f}`, `${dir}/${inside}${f}`, `shared/${f}`, `web/pages/${f}`, `web/${f}`, `tests/${f}`];
      expect(
        at.some((x) => fs.existsSync(path.join(root, x))),
        f,
      ).toBe(true);
    }
  }
  for (const f of files('tests', /\.test\.ts$/)) expect(map).toContain(`\`${path.basename(f, '.test.ts')}\``);
});

describe('the format guide', () => {
  const doc = read('docs/CONTENT-FORMAT.md');
  const schema = read('shared/schema.ts');
  const kinds = (from: string, to: string) => {
    const s = schema.slice(schema.indexOf(from), schema.indexOf(to));
    return [...s.matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
  };
  it('has an example that can be imported as it stands', () => {
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(doc)![1]);
    expect(checkPack(example).subclasses).toHaveLength(1);
  });
  it('has a valid example of every effect, and every list, kind of choice and time', () => {
    const effects = [...doc.matchAll(/`(\{ "type": .+?\})`/g)].map((m) => JSON.parse(m[1]));
    const known = [...schema.matchAll(/type: z\.literal\('([\w-]+)'\)/g)].map((m) => m[1]);
    expect([...new Set(effects.map((e) => e.type))].sort()).toEqual([...new Set(known)].sort());
    const feature = { id: 'f', name: 'F', level: 1, text: '', effects };
    const pack = { format: 'loreforge.pack', version: 1, id: 'x', name: 'X', edition: '2014' };
    checkPack({ ...pack, subclasses: [{ id: 's', name: 'S', classId: 'c', features: [feature] }] });
    for (const x of [
      ...PACK_LISTS,
      ...kinds('const choice:', 'count: formula'),
      ...kinds('time: z.enum', 'text: text.optional(),\n  uses'),
      ...kinds('progression: z.enum', 'or: z.object'),
      ...ABILITIES,
    ])
      expect(doc, x).toContain(`\`${x}\``);
    for (const x of Object.keys(TILES)) expect(doc).toContain(`\`${x}\``);
  });
  it('names every part of a map and of a fight', () => {
    const map = schema.slice(schema.indexOf('const battleMap'), schema.indexOf('.superRefine((m, c)'));
    for (const [, x] of map.matchAll(/^ {4}(\w+)(?:,|:)/gm)) expect(doc, x).toContain(`\`${x}\``);
    for (const x of ['areas', 'floor', 'things', 'tallies', 'ffa', 'place', 'combatants'])
      expect(doc, x).toMatch(new RegExp(`\`${x}\\b`));
  });
});
