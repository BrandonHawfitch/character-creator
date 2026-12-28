/** The numbers of a class or subclass by level, as at the start of its chapter. */
import { progression } from '../shared/progression.ts';
import type { ClassDef, Subclass } from '../shared/types.ts';

export function ClassTable({ k, level }: { k: ClassDef | Subclass; level?: number }) {
  const { columns, rows } = progression(k);
  const sub = 'classId' in k;
  const from = sub ? Math.min(...k.features.map((f) => f.level)) : 1;
  if (sub && !columns.length) return null;
  // a subclass only brings something at a few levels: leave out the ones where nothing happens
  const shown = rows.filter(
    (r, i) => r.level >= from && (!sub || r.features.length > 0 || r.cells.join() !== rows[i - 1]?.cells.join()),
  );
  const names = (r: (typeof rows)[number]) => [
    ...(!sub && r.level === k.subclassLevel ? [k.subclassLabel ?? 'Subclass'] : []),
    ...new Set(r.features.map((f) => f.name)),
  ];
  return (
    <div class="scroll classtable" tabIndex={0} role="region" aria-label={`${k.name} by level`}>
      <table>
        <thead>
          <tr>
            <th scope="col">Level</th>
            {!sub && <th scope="col">Prof.</th>}
            <th scope="col" class="wide">
              Features
            </th>
            {columns.map((c) => (
              <th scope="col" key={c}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.level} class={r.level === level ? 'now' : undefined}>
              <th scope="row">{r.level}</th>
              {!sub && <td>{r.prof}</td>}
              <td class="wide">{names(r).join(', ') || '–'}</td>
              {r.cells.map((x, i) => (
                <td key={columns[i]}>{x && x !== '0' ? x : '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
