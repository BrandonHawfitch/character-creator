/** Runs the importer on files and prints what it recognised:  node scripts/try-import.ts 2024 file… */
import fs from 'node:fs';
import path from 'node:path';
import { decode } from '../shared/import/decode.ts';
import { importText, mergePacks } from '../shared/import/index.ts';
import type { Edition } from '../shared/types.ts';

const [edition, ...files] = process.argv.slice(2) as [Edition, ...string[]];
const content = mergePacks(edition, [
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `../content/srd-${edition}.json`), 'utf8')),
]);
for (const f of files) {
  const r = importText(decode(fs.readFileSync(f)), content, { edition, filename: f });
  console.log(`\n${path.basename(f)} (${r.format}) “${r.title}” ${r.notes.join(' ')}`);
  for (const d of r.drafts) {
    const e = d.entry as unknown as Record<string, unknown> & {
      features?: { level: number; name: string; effects?: unknown[]; resources?: unknown[] }[];
    };
    console.log(
      ` ${d.sure ? '✓' : '?'} ${d.kind} ${e.name}`,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(e).filter(
            ([k]) => !['id', 'name', 'text', 'features', 'equipment', 'higher', 'source'].includes(k),
          ),
        ),
      ).slice(0, 420),
    );
    if (e.features)
      console.log(
        `    ${e.features
          .map((x) => `${x.level} ${x.name}${x.effects || x.resources ? '*' : ''}`)
          .join(' · ')
          .slice(0, 700)}`,
      );
    for (const n of d.notes.slice(0, 5)) console.log(`    ! ${n.slice(0, 180)}`);
  }
}
