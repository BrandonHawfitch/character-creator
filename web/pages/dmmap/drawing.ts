/** Turning where the mouse is into grid lines and squares. */
import { at, type BattleMap, inside } from '../../../shared/map/index.ts';
import type { Point } from '../../board.tsx';

/** The grid line nearest to a point, and how far off it is. */
export function nearest(m: BattleMap, p: Point): { edge: string; off: number } | undefined {
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (!inside(m, x, y)) return undefined;
  const [fx, fy] = [p.x - x, p.y - y];
  return [
    { edge: `${x},${y},v`, off: fx },
    { edge: `${x + 1},${y},v`, off: 1 - fx },
    { edge: `${x},${y},h`, off: fy },
    { edge: `${x},${y + 1},h`, off: 1 - fy },
  ].sort((a, b) => a.off - b.off)[0];
}

export const corner = (m: BattleMap, p: Point): [number, number] => [
  Math.max(0, Math.min(m.cols, Math.round(p.x))),
  Math.max(0, Math.min(m.rows, Math.round(p.y))),
];

/** Grid lines from one corner to another: along first, then up or down. */
export function run([x0, y0]: [number, number], [x1, y1]: [number, number]): string[] {
  const out: string[] = [];
  for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) out.push(`${x},${y0},h`);
  for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y++) out.push(`${x1},${y},v`);
  return out;
}

export const boxOf = (m: BattleMap, a: Point, b: Point) => {
  const out: number[] = [];
  const [x0, x1] = [Math.floor(Math.min(a.x, b.x)), Math.floor(Math.max(a.x, b.x))];
  const [y0, y1] = [Math.floor(Math.min(a.y, b.y)), Math.floor(Math.max(a.y, b.y))];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(m, x, y)) out.push(at(m, x, y));
  return out;
};

export const dab = (m: BattleMap, p: Point, size: number) => {
  const s = (size - 1) / 2;
  return boxOf(m, { x: p.x - s, y: p.y - s }, { x: p.x + s, y: p.y + s });
};
