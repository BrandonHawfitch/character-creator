/**
 * Converts a Kammerer custom data file into data/packs/, keeping only what the SRD pack doesn't already have.
 *   node scripts/import-kammerer.ts "../DnD Scraper/CustomBuilderFull.json"
 */
import fs from 'node:fs';
import path from 'node:path';
import { mergePacks } from '../shared/engine.ts';
import { convertKammerer } from '../shared/import/kammerer.ts';
import { decode } from '../shared/import/decode.ts';
import { slug } from '../shared/util.ts';

const root = path.join(import.meta.dirname, '..');
const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/import-kammerer.ts <file.json> [pack name]');
  process.exit(1);
}
const srd = JSON.parse(fs.readFileSync(path.join(root, 'content/srd-2014.json'), 'utf8'));
const base = mergePacks('2014', [srd]);
const name = process.argv[3] ?? path.basename(file, '.json').replace(/([a-z])([A-Z])/g, '$1 $2');
const { pack, notes } = convertKammerer(JSON.parse(decode(fs.readFileSync(file))), {
  id: slug(name),
  name,
  edition: '2014',
  known: base,
});
// the SRD versions have full text and tested mechanics: keep those
const dropped: string[] = [];
for (const list of ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds', 'items'] as const) {
  const have = new Set(Object.values(base[list]).flatMap((e) => [e.id, slug(e.name)]));
  const keep = (pack[list] ?? []).filter((e) => {
    const dup = have.has(e.id) || have.has(slug(e.name));
    if (dup) dropped.push(e.name);
    return !dup;
  });
  (pack as unknown as Record<string, unknown>)[list] = keep;
}
// the human race is complete by itself; only the variant is an alternative
pack.subspecies = pack.subspecies?.filter((s) => s.id !== 'human-standard');
for (const s of pack.optionSets ?? []) {
  const have = new Set(base.optionSets[s.id]?.options.map((o) => o.id));
  s.options = s.options.filter((o) => !have.has(o.id));
}
pack.optionSets = pack.optionSets?.filter((s) => s.options.length);
const out = path.join(root, 'data/packs', `${pack.id}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(pack, null, 1)}\n`);
console.log(
  Object.entries(pack)
    .filter(([, v]) => Array.isArray(v))
    .map(([k, v]) => `${(v as unknown[]).length} ${k}`)
    .join(', '),
);
console.log(`Already in the SRD, kept from there: ${dropped.length}`);
console.log(notes.map((n) => `- ${n}`).join('\n'));
console.log(`→ ${out}`);
