/**
 * Everything this PC's library adds to the built-in content, as one pack file to upload elsewhere
 * (DM workshop > Import > File > Add the whole file).
 *   npm run export-content                  2014 → data/exports/loreforge-2014.json
 *   npm run export-content -- 2024
 * Fills in data/fills/*.json are applied on the way: better text for features that only name a rule.
 * Texts in private/library/<edition>/*.txt are applied after that: see scripts/library.ts.
 * Books synced from Open5e are left out: sync them on the other side.
 */
import fs from 'node:fs';
import path from 'node:path';
import { checkPack } from '../shared/schema.ts';
import { unfinished } from '../shared/unfinished.ts';
import { mergePacks } from '../shared/engine.ts';
import { applyTexts } from './library.ts';
import { worked } from './worked.ts';
import { PACK_LISTS, type Edition, type Feature, type OptionSet, type Pack } from '../shared/types.ts';

const root = path.join(import.meta.dirname, '..');
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const filesIn = (d: string) =>
  fs.existsSync(path.join(root, d))
    ? fs
        .readdirSync(path.join(root, d))
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => read(path.join(root, d, f)))
    : [];

interface Fill {
  edition: Edition;
  spells?: Record<string, string>;
  remove?: string[];
  /** entries nobody has yet */ add?: Partial<Record<(typeof PACK_LISTS)[number], Entry[]>>;
  features: Record<string, Partial<Feature>>;
}
type Entry = { id: string; name: string };
/** The texts written for an edition, if this computer has any. */
export function textsFor(edition: Edition) {
  const dir = path.join(root, 'private/library', edition);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .sort()
    .map((f) => ({ name: f.replace(/\.txt$/, ''), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}
/** What the Import screen would refuse to save. */
export function refused(pack: Pack, builtin: Pack): string[] {
  const content = mergePacks(pack.edition, [builtin, pack]);
  return PACK_LISTS.flatMap((l) =>
    ((pack[l] ?? []) as Entry[]).flatMap((e) => {
      const why = unfinished(l, e, content);
      return why ? [`${l}/${e.id}: ${why}`] : [];
    }),
  );
}
/** Names for lines that say the same kind of thing in many places, where the source has none. */
const USUAL: [RegExp, string][] = [
  [/are added to the \w+ spell list for you|expanded spell list/i, 'Expanded Spells'],
  [/^You can lift, drag, push, and carry weight as if/i, 'Powerful Build'],
  [/^You resist your breath weapon/i, 'Draconic Resistance'],
  [/History checks concerning stonework/i, 'Stonecunning'],
  [/^Within 120 feet of you/i, 'Superior Darkvision'],
  [/^While in direct sunlight/i, 'Sunlight Sensitivity'],
  [/^Can cast the [\w ]+ cantrip/i, 'Innate Spells'],
  [/^(?:[\w -]+, )+.*(?:sword|axe|bow|trident|warhammer|hammer|armor).* proficiency$/i, 'Weapon and Armor Training'],
];
/** The source has one line per benefit; lines with the same title at the same level are one feature. */
function joined(all: Feature[]): Feature[] {
  const out: Feature[] = [];
  for (const f of all) {
    const to = out.find((x) => x.name === f.name && x.level === f.level && x.text && f.text);
    if (!to) {
      out.push(f);
      continue;
    }
    to.text = `${to.text.replace(/(?<![.!?:])$/, '.')}\n\n${f.text}`;
    for (const k of ['effects', 'choices', 'resources', 'buffs', 'actions', 'values'] as const)
      if (f[k]?.length) (to as unknown as Record<string, unknown>)[k] = [...(to[k] ?? []), ...f[k]!];
  }
  return out;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function gather(
  edition: Edition,
  packs: Pack[],
  builtin: Pack,
  fills: Fill[],
  texts: { name: string; text: string }[] = [],
): { pack: Pack; dropped: string[]; filled: number; unused: string[]; problems: string[] } {
  const own = packs
    .filter((p) => p.edition === edition && !p.synced)
    .sort((a, b) => Number(a.id.startsWith('homebrew-')) - Number(b.id.startsWith('homebrew-')));
  const out: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const l of PACK_LISTS) {
    const all = new Map<string, Entry>();
    for (const p of own)
      for (const e of (p[l] ?? []) as Entry[]) {
        const mine = p.id.startsWith('homebrew-');
        const have = all.get(e.id);
        // the built-in version has the full text and tested mechanics
        if (!mine && l !== 'optionSets' && (builtin[l] as Entry[] | undefined)?.some((x) => x.id === e.id)) {
          dropped.push(e.name);
          continue;
        }
        if (l === 'optionSets' && have && !mine) {
          const more = (e as OptionSet).options;
          all.set(e.id, {
            ...have,
            options: [...(have as OptionSet).options.filter((o) => !more.some((x) => x.id === o.id)), ...more],
          } as OptionSet);
        } else all.set(e.id, e);
      }
    if (all.size) out[l] = [...all.values()];
  }
  for (const fill of fills.filter((f) => f.edition === edition))
    for (const l of PACK_LISTS) {
      const more = (fill.add?.[l] ?? []).filter(
        (e) => ![...((out[l] ?? []) as Entry[]), ...((builtin[l] ?? []) as Entry[])].some((x) => x.id === e.id),
      );
      if (more.length) out[l] = [...((out[l] ?? []) as Entry[]), ...more];
    }
  let filled = 0;
  const used = new Set<string>();
  const have = new Set([...((out.spells ?? []) as Entry[]), ...(builtin.spells ?? [])].map((s) => s.id));
  const has = (id: string) => have.has(id);
  for (const fill of fills.filter((f) => f.edition === edition)) {
    for (const e of ['classes', 'subclasses', 'species', 'subspecies', 'backgrounds'].flatMap(
      (l) => (out[l] ?? []) as { features: Feature[] }[],
    )) {
      e.features = e.features
        .filter((f) => !fill.remove?.includes(f.id))
        .map((f) => {
          const usual = USUAL.find(([re]) => re.test(f.text))?.[1];
          const x = fill.features[f.id] ?? (usual && { name: usual });
          if (!x) return f;
          used.add(f.id);
          filled++;
          const { effects, ...rest } = x;
          const joined = [...(f.effects ?? []), ...(effects ?? []).filter((n) => !f.effects?.some((h) => same(h, n)))];
          const next = { ...f, ...rest, ...(joined.length ? { effects: joined } : {}) };
          return next;
        });
      e.features = joined(e.features.map((f) => worked(f, has)));
      for (const f of e.features) if (!f.resources?.length) delete f.resources;
    }
  }
  const rename = Object.assign({}, ...fills.filter((f) => f.edition === edition).map((f) => f.spells ?? {})) as Record<
    string,
    string
  >;
  const text = JSON.stringify(out).replace(/"spell":"([\w-]+)"/g, (w, id) =>
    rename[id] ? `"spell":"${rename[id]}"` : w,
  );
  const raw = {
    format: 'loreforge.pack',
    version: 1,
    id: `my-library-${edition}`,
    name: `My library (${edition})`,
    edition,
    description: 'Exported from another Loreforge.',
    ...JSON.parse(text),
  } as Pack;
  const { problems } = texts.length ? applyTexts(raw, builtin, texts) : { problems: [] };
  return {
    pack: checkPack(raw),
    problems,
    dropped,
    filled,
    unused: fills
      .filter((f) => f.edition === edition)
      .flatMap((f) => Object.keys(f.features))
      .filter((k) => !used.has(k)),
  };
}

if (process.argv[1] === import.meta.filename) {
  const edition: Edition = process.argv[2] === '2024' ? '2024' : '2014';
  const builtin = read(path.join(root, `content/srd-${edition}.json`)) as Pack;
  const { pack, dropped, filled, unused, problems } = gather(
    edition,
    filesIn('data/packs'),
    builtin,
    filesIn('data/fills'),
    textsFor(edition),
  );
  for (const p of problems) console.warn(`  ! ${p}`);
  const bad = refused(pack, builtin);
  if (bad.length) {
    console.error(`Not written, because the Import screen would refuse these:\n${bad.map((b) => `- ${b}`).join('\n')}`);
    process.exit(1);
  }
  const out = path.join(root, 'data/exports', `loreforge-${edition}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(pack)}\n`);
  console.log(
    PACK_LISTS.filter((l) => pack[l]?.length)
      .map((l) => `${pack[l]!.length} ${l}`)
      .join(', '),
  );
  console.log(
    `${filled} features filled in.${dropped.length ? ` Left to the built-in version: ${dropped.join(', ')}.` : ''}${unused.length ? ` Fills that match nothing: ${unused.join(', ')}.` : ''}`,
  );
  const spells = new Set([builtin, pack].flatMap((p) => (p.spells ?? []).map((s) => s.id)));
  const lost = [
    ...new Set(
      [...JSON.stringify(pack).matchAll(/"type":"spell","spell":"([\w-]+)"/g)]
        .map((m) => m[1])
        .filter((s) => !spells.has(s)),
    ),
  ].sort();
  if (lost.length) console.log(`Spells that features grant and no pack has (${lost.length}): ${lost.join(', ')}`);
  console.log(`→ ${out}`);
}
