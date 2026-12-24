export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’‘`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const title = (s: string) => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Of|The|And|To|In|With|From|A)\b/g, (m, _g, i) => (i ? m.toLowerCase() : m));
export const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** [2,2,3,3] (value at level 1, 2, …) → "step(classLevel, 1,2, 3,3)" */
export function stepFormula(values: number[]): string {
  const out: number[] = [];
  let last = 0;
  values.forEach((v, i) => { if (v !== last) out.push(i + 1, v); last = v; });
  return out.length ? `step(classLevel, ${out.reduce<string[]>((a, v, i) => (i % 2 ? [...a.slice(0, -1), `${a.at(-1)},${v}`] : [...a, String(v)]), []).join(', ')})` : '0';
}
