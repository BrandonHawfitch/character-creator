/** Small helpers for names, numbers and ids. */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
export const title = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
    .replace(/\b(Of|The|And|To|In|With|From|A)\b/g, (m, _g, i) => (i ? m.toLowerCase() : m));
export const ordinal = (n: number) =>
  `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
/** [2,2,3,3] (value at level 1, 2, …) → "step(classLevel, 1,2, 3,3)" */
export function stepFormula(values: number[]): string {
  const out: number[] = [];
  let last = 0;
  values.forEach((v, i) => {
    if (v !== last) out.push(i + 1, v);
    last = v;
  });
  return out.length
    ? `step(classLevel, ${out.reduce<string[]>((a, v, i) => (i % 2 ? [...a.slice(0, -1), `${a.at(-1)},${v}`] : [...a, String(v)]), []).join(', ')})`
    : '0';
}
/** A short id for something made in the browser. */
export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const SCHOOLS = [
  'Abjuration',
  'Conjuration',
  'Divination',
  'Enchantment',
  'Evocation',
  'Illusion',
  'Necromancy',
  'Transmutation',
];
export const DAMAGE =
  'acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder|bludgeoning|piercing|slashing';

/** Reads files this app exported. All of them are checked first, so a wrong one can't leave the job half done. */
export async function readFiles(files: File[], format: string, wrong: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (const f of files) {
    let x: Record<string, unknown> | null | Record<string, unknown>[];
    try {
      x = JSON.parse(await f.text());
    } catch {
      throw new Error(`${f.name} isn’t JSON.`);
    }
    // several exported together are a list
    for (const y of Array.isArray(x) && x.length ? x : [x as Record<string, unknown> | null]) {
      if (y?.format === 'loreforge.game')
        throw new Error(`${f.name} is a game file. A DM can add it under Workshop > Import or Game files.`);
      if (y?.format !== format) throw new Error(`${f.name} ${wrong}`);
      out.push(y);
    }
  }
  return out;
}

/** 90 → "1½ minutes" */
export const spanOf = (seconds: number) => {
  const m = seconds / 60;
  if (seconds < 60 || m % 0.5) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  return m === 1 ? '1 minute' : `${Math.floor(m)}${m % 1 ? '½' : ''} minutes`;
};
