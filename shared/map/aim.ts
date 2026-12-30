/** How far a spell or an attack goes, what shape it has, and which squares that covers. Read from the words of the rules. */
import type { Attack, Spell } from '../types.ts';
import { type Grid, inside } from './grid.ts';
import type { Body } from './moving.ts';
import { canSee } from './sight.ts';

export const SHAPES = {
  ball: 'Circle',
  cube: 'Square',
  cone: 'Cone',
  line: 'Line',
  /** everything around whoever uses it, wherever they go */ around: 'Around you',
} as const;

export interface Shape {
  kind: keyof typeof SHAPES;
  /** a circle's radius, a square's side, or a length */ feet: number;
  /** a line's width */ wide?: number;
  /** starts at whoever uses it, in the direction of the square */ self?: boolean;
}

export interface Aim {
  name: string;
  /** in feet; 0 is only yourself, and left out is no limit worth drawing */ range?: number;
  /** an attack can reach this far, with disadvantage */ long?: number;
  shape?: Shape;
  /** stays a while, so it can be put on the map */ lasts?: boolean;
  slow?: boolean;
  smoke?: boolean;
}

const NUMBER = /(\d+)[- ](?:foot|feet|ft)/i;

export const rangeOf = (range: string): number | undefined =>
  /^self/i.test(range)
    ? 0
    : /^touch/i.test(range)
      ? 5
      : NUMBER.test(range) && !/mile/i.test(range)
        ? Number(NUMBER.exec(range)![1])
        : undefined;

/** The first shape these words describe. Light that something sheds isn't one. */
export function shapeIn(text: string, self = false): Shape | undefined {
  const found: { at: number; shape: Shape }[] = [];
  const look = (re: RegExp, f: (m: RegExpExecArray) => Shape | undefined) => {
    for (const m of text.matchAll(re)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index);
      if (/light (?:in|out to|within) an? $|sheds? [^.]*$/i.test(before)) continue;
      const shape = f(m);
      if (shape && shape.feet >= 5 && shape.feet <= 400) {
        found.push({ at: m.index, shape });
        return;
      }
    }
  };
  const own = self ? { self: true as const } : {};
  look(/(\d+)-foot[- ]cone/gi, (m) => ({ kind: 'cone', feet: Number(m[1]), self: true }));
  look(/line[^.]{0,30}?(\d+) feet long and (\d+) feet wide/gi, (m) => ({
    kind: 'line',
    feet: Number(m[1]),
    wide: Number(m[2]),
    self: true,
  }));
  look(/(\d+)-foot-long,? (\d+)-foot-wide/gi, (m) => ({
    kind: 'line',
    feet: Number(m[1]),
    wide: Number(m[2]),
    self: true,
  }));
  look(/(\d+)-foot-wide,? (\d+)-foot-long/gi, (m) => ({
    kind: 'line',
    feet: Number(m[2]),
    wide: Number(m[1]),
    self: true,
  }));
  look(/(\d+)-foot[- ]line/gi, (m) => ({ kind: 'line', feet: Number(m[1]), wide: 5, self: true }));
  look(/(\d+)-foot[- ]radius/gi, (m) => ({ kind: self ? 'around' : 'ball', feet: Number(m[1]) }));
  look(/radius of (\d+) feet/gi, (m) => ({ kind: self ? 'around' : 'ball', feet: Number(m[1]) }));
  look(/(\d+)-foot[- ]emanation/gi, (m) => ({ kind: 'around', feet: Number(m[1]) }));
  look(/within (\d+) feet of you\b/gi, (m) => (self ? { kind: 'around', feet: Number(m[1]) } : undefined));
  look(/(\d+)-foot[- ]diameter/gi, (m) => ({ kind: 'ball', feet: Number(m[1]) / 2 }));
  look(/(\d+)-foot[- ](?:cube|square)\b/gi, (m) => ({ kind: 'cube', feet: Number(m[1]), ...own }));
  return found.sort((a, b) => a.at - b.at)[0]?.shape;
}

export function aimOfSpell(sp: Pick<Spell, 'name' | 'range' | 'text' | 'duration'>): Aim {
  const self = /^self/i.test(sp.range);
  // what a summoned creature can do is no part of the spell itself
  const shape = /^summon /i.test(sp.name) ? undefined : (shapeIn(sp.range, true) ?? shapeIn(sp.text, self));
  const range = rangeOf(sp.range);
  const slow =
    /difficult terrain/i.test(sp.text) &&
    !/ignor\w+ (?:the )?(?:\w+ )?difficult|difficult terrain (?:doesn|does not)/i.test(sp.text);
  return {
    name: sp.name,
    ...(range === undefined ? {} : { range }),
    ...(shape ? { shape } : {}),
    ...(shape && !/^inst/i.test(sp.duration) ? { lasts: true } : {}),
    ...(shape && slow ? { slow: true } : {}),
    ...(shape && /heavily obscured|magical darkness/i.test(sp.text) ? { smoke: true } : {}),
  };
}

/** An attack's range is written as "5 ft", "80/320 ft" or "reach 10 ft". */
export function aimOfAttack(a: Pick<Attack, 'name' | 'range'>): Aim | undefined {
  const m = /(\d+)(?:\s*(?:ft\.?|feet)?\s*\/\s*(\d+))?/.exec(a.range ?? '');
  return m ? { name: a.name, range: Number(m[1]), ...(m[2] ? { long: Number(m[2]) } : {}) } : undefined;
}

/** For anything else that says so in its text. */
export function aimOfText(name: string, text: string): Aim | undefined {
  const shape = shapeIn(text, !/point|within (?:range|\d+ feet)[^.]*(?:cent|radius|cube)/i.test(text));
  const far = /(?:within|up to) (\d+) feet of (?:you|yourself)\b/i.exec(text);
  return shape || far ? { name, ...(far ? { range: Number(far[1]) } : {}), ...(shape ? { shape } : {}) } : undefined;
}

type Plain = Pick<Grid, 'cols' | 'rows' | 'ground' | 'walls'>;

/** The squares it covers when aimed at this spot, which may lie between squares. Walls stop it. */
export function coverOf(g: Plain, shape: Shape, me: Pick<Body, 'x' | 'y' | 'size'>, to: [number, number]): number[] {
  const grid: Plain = { cols: g.cols, rows: g.rows, ground: g.ground, walls: g.walls };
  const n = shape.feet / 5;
  const [mx, my] = [me.x + me.size / 2, me.y + me.size / 2];
  const [dx, dy] = [to[0] - mx, to[1] - my];
  const len = Math.hypot(dx, dy) || 1;
  const [ux, uy] = Math.hypot(dx, dy) < 0.01 ? [0, -1] : [dx / len, dy / len];
  const own = (x: number, y: number) => x >= me.x && x < me.x + me.size && y >= me.y && y < me.y + me.size;
  // the edge of whoever it starts from, in that direction
  const edge = me.size / 2 / Math.max(Math.abs(ux), Math.abs(uy));
  let from: [number, number] = [Math.floor(mx), Math.floor(my)];
  let hit: (x: number, y: number) => boolean;
  if (shape.kind === 'around') {
    const gap = (p: number, q: number) => Math.max(0, p - q, q - (p + me.size - 1));
    hit = (x, y) => Math.hypot(gap(me.x, x), gap(me.y, y)) <= n;
  } else if (shape.kind === 'ball') {
    // a circle is centered where lines cross
    const [cx, cy] = [Math.round(to[0]), Math.round(to[1])];
    from = [Math.floor(to[0]), Math.floor(to[1])];
    hit = (x, y) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= n;
  } else if (shape.kind === 'cube') {
    const w = Math.max(1, Math.round(n));
    const k = Math.max(Math.abs(ux), Math.abs(uy));
    const [cx, cy] = shape.self
      ? [mx + (ux / k) * ((me.size + w) / 2), my + (uy / k) * ((me.size + w) / 2)]
      : [to[0], to[1]];
    const [x0, y0] = [Math.round(cx - w / 2), Math.round(cy - w / 2)];
    if (!shape.self) from = [Math.floor(to[0]), Math.floor(to[1])];
    hit = (x, y) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + w && !(shape.self && own(x, y));
  } else {
    const half = (shape.wide ?? 5) / 10;
    hit = (x, y) => {
      if (own(x, y)) return false;
      const [px, py] = [x + 0.5 - mx, y + 0.5 - my];
      const along = px * ux + py * uy - edge;
      const off = Math.abs(px * uy - py * ux);
      return along > 0 && along <= n && off <= (shape.kind === 'cone' ? along / 2 + 0.25 : Math.max(half, 0.5));
    };
  }
  if (!inside(g, ...from)) return [];
  const out: number[] = [];
  for (let y = 0; y < g.rows; y++)
    for (let x = 0; x < g.cols; x++)
      if (
        hit(x, y) &&
        g.ground[y * g.cols + x] !== '#' &&
        ((x === from[0] && y === from[1]) || canSee(grid as Grid, from[0], from[1], x, y))
      )
        out.push(y * g.cols + x);
  return out;
}
