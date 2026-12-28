/** Reads every page saved in data/import-tests (or the files given) and reports what works: npm run check-import */
import fs from 'node:fs';
import path from 'node:path';
import { mergePacks } from '../shared/engine.ts';
import { checkEntry } from '../shared/import/check.ts';
import { importText, KIND_LIST } from '../shared/import/index.ts';
import type { Pack } from '../shared/types.ts';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'data', 'import-tests');
const files = process.argv.slice(2).filter((a) => a !== '-v').length
  ? process.argv.slice(2)
  : fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => /\.(html?|md|txt|json)$/.test(f))
        .map((f) => path.join(dir, f))
    : [];
if (!files.length) {
  console.log('Save a page in data/import-tests, or name a file.');
  process.exit(1);
}
const packs: Pack[] = [JSON.parse(fs.readFileSync(path.join(root, 'content', 'srd-2014.json'), 'utf8'))];
const found: { kind: Parameters<typeof checkEntry>[0]; entry: { id: string; name?: string } }[] = [];
// shorter names first, so a class is known before its subclasses
for (const f of files.sort((a, b) => a.length - b.length)) {
  const base = path.basename(f).replace(/\.\w+$/, '');
  const [cls, ...sub] = base.split('--');
  const url = `https://dnd5e.wikidot.com/${cls}${sub.length ? `:${sub.join('-')}` : ''}`;
  const r = importText(fs.readFileSync(f, 'utf8'), mergePacks('2014', packs), {
    edition: '2014',
    url: /\.html?$/.test(f) ? url : undefined,
    filename: path.basename(f),
  });
  for (const d of r.drafts) {
    packs.push({
      format: 'loreforge.pack',
      version: 1,
      id: `t${packs.length}`,
      name: 'Test',
      edition: '2014',
      [KIND_LIST[d.kind]]: [d.entry],
    });
    found.push(d as never);
  }
}
const library = mergePacks('2014', packs);
let bad = 0;
for (const d of found) {
  const r = checkEntry(d.kind, d.entry, library);
  console.log(
    `\n${d.entry.name} (${d.kind}): ${r.counts.auto} work, ${r.counts.partial} partly, ${r.counts.manual} need a hand, ${r.counts.text} text only`,
  );
  for (const t of r.tests) {
    console.log(`  ${t.ok === 'pass' ? 'ok  ' : t.ok === 'warn' ? 'note' : 'FAIL'} ${t.name}: ${t.detail}`);
    if (t.ok === 'fail') bad++;
  }
  for (const f of r.features) {
    console.log(`  [${f.status}] ${f.option ? `${f.option} › ` : ''}${f.name}`);
    if (process.argv.includes('-v')) f.does.forEach((x) => console.log(`       + ${x}`));
    f.missing.forEach((x) => console.log(`       ? ${x.slice(0, 150)}`));
  }
}
process.exit(bad ? 1 : 0);
