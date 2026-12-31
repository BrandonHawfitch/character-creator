/** Draws a battle map, and turns fingers and mouse into moving around it. It never moves a character by itself. */
import type { ComponentChildren } from 'preact';
import { useEffect, useImperativeHandle, useRef } from 'preact/hooks';
import { forwardRef } from 'preact/compat';
import { AWAY } from '../shared/conditions.ts';
import type { SeenToken } from '../shared/map/index.ts';
import { api, ApiError } from './api.ts';

export interface Piece extends SeenToken {
  /** a picture to show, when the page already has it */ image?: string;
  ghost?: boolean;
}
export interface Scene {
  cols: number;
  rows: number;
  ground: string;
  walls: [string, string][];
  lamps: [number, number][];
  pieces: Piece[];
  /** 0 unknown, 1 remembered, 2 dim, 3 clear; left out: everything is clear */
  squares?: string;
  /** the DM still sees through what players can't */
  veil?: boolean;
  areas?: { id: string; name: string; color: string; at: number[]; smoke?: boolean; hidden?: boolean }[];
  /** per square: about to fall, or gone */
  floor?: string;
  things?: {
    id: string;
    name: string;
    color: string;
    x: number;
    y: number;
    by?: string;
    hidden?: boolean;
    /** something is in it */ full?: boolean;
    items?: unknown[];
    supply?: string;
  }[];
}
export interface Marks {
  reach?: Map<number, number>;
  picked?: string[];
  cells?: { at: Iterable<number>; color: string }[];
  edges?: { list: string[]; color: string }[];
  /** the DM's own strokes, + and - */
  strokes?: string;
  /** squares being pointed at, and since when */
  pings?: { x: number; y: number; t: number }[];
  /** squares where something unseen was noticed */
  heard?: { x: number; y: number; size: number }[];
  measure?: { from: [number, number]; to: [number, number]; text: string };
  /** rooms that slide: where they lie or would lie, and the ways between them */
  rooms?: {
    size: number;
    plan?: boolean;
    numbers?: number[];
    still?: number[];
    picked?: number;
    hot?: number;
    ways?: { x: number; y: number; open: boolean; hot: boolean }[];
  };
  /** tiles that can fall: where they lie or would lie, the one under the mouse and those that never fall */
  floor?: { size: number; plan?: boolean; hot?: number; safe?: number[] };
  /** a row or column of rooms being dragged, by so many squares */
  slide?: { row: boolean; n: number; off: number; size: number; stuck: boolean };
}
export interface Point {
  x: number;
  y: number;
}
export interface BoardApi {
  show: (x: number, y: number, always?: boolean) => void;
  zoom: (by: number) => void;
  fit: () => void;
}
export interface Held {
  shift: boolean;
  ctrl: boolean;
  /** pixels to a square, and whether this is a finger rather than a mouse */ px: number;
  finger: boolean;
}

// ---------------------------------------------------------------- pictures

const readBundle = async (r: Response) => {
  if (!r.ok)
    throw new ApiError(
      r.status,
      (await r.json().catch(() => null))?.error ?? 'The map’s picture couldn’t be loaded.',
      null,
    );
  const buf = await r.arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as {
    type: string;
    list: [number, number][];
  };
  let at = 4 + n;
  return head.list.map(([i, len]) => {
    const b = new Blob([new Uint8Array(buf, at, len)], { type: head.type });
    at += len;
    return [i, b] as const;
  });
};
/** The squares of a map's picture that this device has so far. */
export class Tiles {
  have = new Map<number, ImageBitmap>();
  private asked = new Set<number>();
  private gone = false;
  id: string;
  private get: (want: number[]) => Promise<Response>;
  private changed: () => void;
  constructor(id: string, get: (want: number[]) => Promise<Response>, changed: () => void) {
    this.id = id;
    this.get = get;
    this.changed = changed;
  }
  async need(want: number[]) {
    const ask = want.filter((i) => !this.asked.has(i));
    if (!ask.length) return;
    ask.forEach((i) => this.asked.add(i));
    try {
      const list = await readBundle(await this.get(ask));
      await Promise.all(
        list.map(async ([i, b]) => {
          const bmp = await createImageBitmap(b);
          if (this.gone) bmp.close();
          else this.have.set(i, bmp);
        }),
      );
      // what wasn't sent yet can be asked for again later
      ask.forEach((i) => {
        if (!this.have.has(i)) this.asked.delete(i);
      });
      this.changed();
    } catch {
      ask.forEach((i) => this.asked.delete(i));
    }
  }
  close() {
    this.gone = true;
    for (const b of this.have.values()) b.close();
    this.have.clear();
  }
}
const faces = new Map<string, HTMLImageElement | null>();
/** A portrait, once it has arrived. Pictures the page doesn't hold are asked for by their fingerprint. */
function face(p: Piece, from: string | undefined, changed: () => void) {
  const key = p.image ?? p.pic;
  if (!key) return undefined;
  if (faces.has(key)) return faces.get(key) ?? undefined;
  faces.set(key, null);
  const load = (src: string) => {
    const i = new Image();
    i.onload = () => {
      faces.set(key, i);
      changed();
    };
    i.src = src;
  };
  if (p.image) load(p.image);
  else if (from)
    api<{ image: string }>('GET', `${from}/${key}`).then(
      (r) => load(r.image),
      () => faces.delete(key),
    );
  return undefined;
}

// ---------------------------------------------------------------- drawing

const FLOOR: Record<string, string> = {
  '.': '#d8d0bd',
  g: '#b3c295',
  d: '#c9b691',
  w: '#8fb6c6',
  x: '#d6a48e',
  '#': '#4d4a45',
};
const initials = (n: string) => {
  // "Construct Spirit (Metal)" is CS
  const w = (n.replace(/\([^)]*\)/g, '').trim() || n.trim()).split(/\s+/);
  const last = w.at(-1)!;
  return w.length > 1 ? (w[0][0] + (/^\d+$/.test(last) ? last : last[0])).toUpperCase().slice(0, 3) : n.slice(0, 2);
};
const fillOf = (p: Piece) => p.color ?? (p.foe ? '#9c3a2c' : p.mine ? '#1f6a8c' : '#3a7a56');
const share = (p: Piece) => {
  const m = /^(-?\d+)(?:\+\d+)?\/(\d+)$/.exec(p.hp ?? '');
  return m ? Math.max(0, Math.min(1, Number(m[1]) / Math.max(1, Number(m[2])))) : 1;
};

interface Cam {
  x: number;
  y: number;
  z: number;
}
interface Props {
  scene: Scene;
  marks?: Marks;
  tiles?: Tiles;
  /** where to ask for portraits */ faces?: string;
  label: string;
  /** height in pixels of what lies over the map's top edge; the fitted map stays clear of it */ top?: number;
  /** a short touch or click */
  onTap?: (p: Point, held: Held) => void;
  /** Return true at the start to take over the drag; otherwise it moves the map. */
  onDrag?: (what: 'start' | 'move' | 'end' | 'cancel', p: Point, held: Held) => boolean | void;
  onHover?: (p: Point | null) => void;
  cursor?: string;
  children?: ComponentChildren;
  tick?: number;
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const Board = forwardRef<BoardApi, Props>(function Board(props, ref) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(props);
  now.current = props;
  const cam = useRef<Cam>({ x: props.scene.cols / 2, y: props.scene.rows / 2, z: 0 });
  const size = useRef({ w: 0, h: 0, r: 1 });
  const goal = useRef<{ x: number; y: number; t: number; fx: number; fy: number } | null>(null);
  const glide = useRef(new Map<string, { fx: number; fy: number; x: number; y: number; t: number }>());
  const frame = useRef(0);
  const again = useRef(() => {});
  const smallest = () => {
    const { cols, rows } = now.current.scene;
    const { w, h } = size.current;
    return Math.max(6, Math.min(w / cols, (h - (now.current.top ?? 0)) / rows) * 0.95);
  };
  const clamp = () => {
    const c = cam.current;
    const { cols, rows } = now.current.scene;
    const { w, h } = size.current;
    const top = now.current.top ?? 0;
    c.z = Math.max(Math.min(smallest(), 60), Math.min(140, c.z));
    // a map smaller than the window sits still in the middle; a larger one can be pushed until its edge is half way in
    const hold = (v: number, n: number, px: number) =>
      n * c.z <= px ? n / 2 : Math.max(Math.min(n / 2, px / c.z / 4), Math.min(n - Math.min(n / 2, px / c.z / 4), v));
    c.x = hold(c.x, cols, w);
    c.y = rows * c.z <= h - top ? (rows - top / c.z) / 2 : hold(c.y, rows, h);
  };
  again.current = () => {
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        draw();
      });
  };

  function draw() {
    const el = canvas.current;
    const g = el?.getContext('2d');
    const { w, h, r } = size.current;
    if (!el || !g || !w) return;
    const { scene: s, marks: k = {}, tiles, faces: from } = now.current;
    const time = performance.now();
    let moving = false;
    const c = cam.current;
    if (goal.current) {
      const q = goal.current;
      const t = Math.min(1, (time - q.t) / 220);
      const e = 1 - (1 - t) ** 3;
      c.x = q.fx + (q.x - q.fx) * e;
      c.y = q.fy + (q.y - q.fy) * e;
      if (t < 1) moving = true;
      else goal.current = null;
    }
    clamp();
    const z = c.z;
    const X = (x: number) => Math.round((x - c.x) * z + w / 2);
    const Y = (y: number) => Math.round((y - c.y) * z + h / 2);
    g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = '#0e1315';
    g.fillRect(0, 0, w, h);
    const x0 = Math.max(0, Math.floor(c.x - w / 2 / z));
    const x1 = Math.min(s.cols, Math.ceil(c.x + w / 2 / z));
    const y0 = Math.max(0, Math.floor(c.y - h / 2 / z));
    const y1 = Math.min(s.rows, Math.ceil(c.y + h / 2 / z));
    const level = (i: number) => (s.squares ? Number(s.squares[i]) : 3);
    const each = (f: (i: number, x: number, y: number, px: number, py: number, pw: number, ph: number) => void) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const px = X(x);
          const py = Y(y);
          f(y * s.cols + x, x, y, px, py, X(x + 1) - px, Y(y + 1) - py);
        }
    };
    const drawn = (i: number) => s.veil || level(i) > 0;

    each((i, _x, _y, px, py, pw, ph) => {
      if (!drawn(i)) return;
      const kind = s.ground[i] === ' ' ? '.' : s.ground[i];
      const pic = tiles?.have.get(i);
      if (pic) g.drawImage(pic, px, py, pw, ph);
      else {
        g.fillStyle = FLOOR[kind] ?? FLOOR['.'];
        g.fillRect(px, py, pw, ph);
      }
      if (pic && s.veil && kind === '#') {
        g.fillStyle = '#1b1a18a0';
        g.fillRect(px, py, pw, ph);
      }
      if (z < 14 || kind === '.' || kind === 'g' || (kind === '#' && pic)) return;
      const u = pw / 8;
      g.lineWidth = Math.max(1, z / 28);
      if (kind === 'd') {
        g.strokeStyle = '#6b522c';
        g.beginPath();
        for (const [a, b] of [
          [2, 3],
          [5, 2.4],
          [4, 6],
        ]) {
          g.moveTo(px + (a - 0.8) * u, py + (b + 0.7) * u);
          g.lineTo(px + a * u, py + (b - 0.7) * u);
          g.lineTo(px + (a + 0.8) * u, py + (b + 0.7) * u);
        }
        g.stroke();
      }
      if (kind === 'w') {
        g.strokeStyle = '#2f6a80';
        g.beginPath();
        for (const b of [2.6, 5.4]) {
          g.moveTo(px + 1.4 * u, py + b * u);
          g.quadraticCurveTo(px + 2.7 * u, py + (b - 1.2) * u, px + 4 * u, py + b * u);
          g.quadraticCurveTo(px + 5.3 * u, py + (b + 1.2) * u, px + 6.6 * u, py + b * u);
        }
        g.stroke();
      }
      if (kind === 'x') {
        g.strokeStyle = '#8c2615';
        g.beginPath();
        g.moveTo(px + 2.4 * u, py + 2.4 * u);
        g.lineTo(px + 5.6 * u, py + 5.6 * u);
        g.moveTo(px + 5.6 * u, py + 2.4 * u);
        g.lineTo(px + 2.4 * u, py + 5.6 * u);
        g.stroke();
      }
      if (kind === '#') {
        g.strokeStyle = '#6a665f';
        g.beginPath();
        g.moveTo(px + 1.5 * u, py + 5 * u);
        g.lineTo(px + 3.6 * u, py + 2 * u);
        g.lineTo(px + 6.4 * u, py + 4.6 * u);
        g.stroke();
      }
    });
    g.strokeStyle = '#2a241a3d';
    g.lineWidth = 1;
    if (z >= 9) {
      g.beginPath();
      each((i, _x, _y, px, py, pw, ph) => {
        if (!drawn(i)) return;
        g.moveTo(px + pw - 0.5, py);
        g.lineTo(px + pw - 0.5, py + ph - 0.5);
        g.lineTo(px, py + ph - 0.5);
      });
      g.stroke();
    }
    if (s.floor)
      each((i, x, y, px, py, pw, ph) => {
        const f = s.floor![i];
        if (!drawn(i) || (f !== 'o' && f !== '!')) return;
        const same = (dx: number, dy: number) =>
          x + dx >= 0 && y + dy >= 0 && x + dx < s.cols && y + dy < s.rows && s.floor![i + dx + dy * s.cols] === f;
        const rim = (color: string, wide: number) => {
          g.strokeStyle = color;
          g.lineWidth = wide;
          g.lineCap = 'butt';
          g.beginPath();
          const o = wide / 2;
          if (!same(0, -1)) {
            g.moveTo(px, py + o);
            g.lineTo(px + pw, py + o);
          }
          if (!same(0, 1)) {
            g.moveTo(px, py + ph - o);
            g.lineTo(px + pw, py + ph - o);
          }
          if (!same(-1, 0)) {
            g.moveTo(px + o, py);
            g.lineTo(px + o, py + ph);
          }
          if (!same(1, 0)) {
            g.moveTo(px + pw - o, py);
            g.lineTo(px + pw - o, py + ph);
          }
          g.stroke();
        };
        if (f === 'o') {
          g.fillStyle = '#160a08';
          g.fillRect(px, py, pw + 1, ph + 1);
          g.fillStyle = '#ff6a1f';
          for (const [a, b, r] of [
            [0.3, 0.34, 0.05],
            [0.7, 0.62, 0.07],
            [0.42, 0.8, 0.04],
          ]) {
            g.globalAlpha = 0.5;
            g.beginPath();
            g.arc(px + a * pw, py + b * ph, r * pw, 0, 7);
            g.fill();
          }
          g.globalAlpha = 1;
          rim('#5a4a40', Math.max(2, z / 10));
          return;
        }
        g.fillStyle = '#d8301f66';
        g.fillRect(px, py, pw, ph);
        g.save();
        g.beginPath();
        g.rect(px, py, pw, ph);
        g.clip();
        g.strokeStyle = '#7d0f05';
        g.lineWidth = Math.max(1.5, z / 14);
        g.beginPath();
        for (const o of [0, 0.5, 1, 1.5]) {
          g.moveTo(px + o * pw, py);
          g.lineTo(px + (o - 1) * pw, py + ph);
        }
        g.stroke();
        g.restore();
        rim('#a51506', Math.max(2, z / 12));
      });
    const zones = (s.areas ?? []).map((a) => ({ ...a, set: new Set(a.at) }));
    for (const a of zones) {
      g.save();
      if (a.hidden) g.globalAlpha = 0.55;
      each((i, _x, _y, px, py, pw, ph) => {
        if (a.set.has(i) && drawn(i)) {
          g.fillStyle = a.smoke ? '#8b9194d9' : `${a.color}40`;
          g.fillRect(px, py, pw, ph);
          if (a.smoke && z > 13) {
            g.fillStyle = '#c9ced080';
            for (const [u, v, r] of [
              [0.3, 0.35, 0.24],
              [0.68, 0.5, 0.28],
              [0.35, 0.76, 0.2],
            ]) {
              g.beginPath();
              g.arc(px + u * pw, py + v * ph, r * pw, 0, 7);
              g.fill();
            }
          }
        }
      });
      g.lineCap = 'butt';
      g.setLineDash(a.hidden ? [z / 5, z / 6] : []);
      for (const [color, wide] of [
        ['#f7f2e6', Math.max(4, z / 7)],
        [a.smoke ? '#4b5154' : a.color, Math.max(2, z / 13)],
      ] as const) {
        g.strokeStyle = color;
        g.lineWidth = wide;
        g.beginPath();
        each((i, x, y, px, py, pw, ph) => {
          if (!a.set.has(i) || !drawn(i)) return;
          const o = (dx: number, dy: number) =>
            x + dx < 0 || y + dy < 0 || x + dx >= s.cols || y + dy >= s.rows || !a.set.has(i + dx + dy * s.cols);
          if (o(0, -1)) {
            g.moveTo(px, py + 1);
            g.lineTo(px + pw, py + 1);
          }
          if (o(0, 1)) {
            g.moveTo(px, py + ph - 1);
            g.lineTo(px + pw, py + ph - 1);
          }
          if (o(-1, 0)) {
            g.moveTo(px + 1, py);
            g.lineTo(px + 1, py + ph);
          }
          if (o(1, 0)) {
            g.moveTo(px + pw - 1, py);
            g.lineTo(px + pw - 1, py + ph);
          }
        });
        g.stroke();
      }
      g.restore();
      g.setLineDash([]);
    }
    if (k.reach) {
      each((i, _x, _y, px, py, pw, ph) => {
        if (!k.reach!.has(i)) return;
        g.fillStyle = '#1f7fb033';
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = '#0f5f8a66';
        g.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);
      });
    }
    if (s.squares)
      each((i, _x, _y, px, py, pw, ph) => {
        const l = level(i);
        const shade = l === 3 ? '' : l === 2 ? '#0e1a2a4d' : l === 1 ? '#0c1218a6' : s.veil ? '#0a0f12d9' : '';
        if (shade) {
          g.fillStyle = shade;
          g.fillRect(px, py, pw, ph);
        }
      });
    if (k.strokes)
      each((i, _x, _y, px, py, pw, ph) => {
        const b = k.strokes![i];
        if (b === '.' || !b) return;
        g.fillStyle = b === '+' ? '#2fae6233' : '#d8402b3d';
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = b === '+' ? '#55e08a' : '#ff7b66';
        g.lineWidth = Math.max(1.5, z / 22);
        g.beginPath();
        const m = pw / 2;
        if (b === '+') {
          g.moveTo(px + m - pw / 7, py + ph / 2);
          g.lineTo(px + m + pw / 7, py + ph / 2);
          g.moveTo(px + m, py + ph / 2 - ph / 7);
          g.lineTo(px + m, py + ph / 2 + ph / 7);
        } else {
          g.moveTo(px + m - pw / 7, py + ph / 2);
          g.lineTo(px + m + pw / 7, py + ph / 2);
        }
        g.stroke();
      });
    for (const m of k.cells ?? []) {
      g.fillStyle = m.color;
      for (const i of m.at) {
        const x = i % s.cols;
        const y = Math.floor(i / s.cols);
        g.fillRect(X(x), Y(y), X(x + 1) - X(x), Y(y + 1) - Y(y));
      }
    }

    // walls, with a pale rim so they show on any picture
    const ends = (e: string): [number, number, number, number] => {
      const [a, b, d] = e.split(',');
      const x = Number(a);
      const y = Number(b);
      return d === 'v' ? [X(x), Y(y), X(x), Y(y + 1)] : [X(x), Y(y), X(x + 1), Y(y)];
    };
    const thick = Math.max(2, z / 9);
    const line = (list: string[], color: string, width: number, cap: CanvasLineCap = 'round', dash: number[] = []) => {
      if (!list.length) return;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = cap;
      g.setLineDash(dash);
      g.beginPath();
      for (const e of list) {
        const [a, b, x, y] = ends(e);
        g.moveTo(a, b);
        g.lineTo(x, y);
      }
      g.stroke();
      g.setLineDash([]);
    };
    const of = (...kinds: string[]) => s.walls.filter(([, t]) => kinds.includes(t)).map(([e]) => e);
    line(of('wall', 'window', 'secret'), '#f3ead69e', thick + Math.max(2, z / 14));
    line(of('wall'), '#211b16', thick);
    line(of('secret'), '#211b16', thick);
    line(of('secret'), '#e2a13a', Math.max(1.5, thick / 3), 'butt', [z / 8, z / 8]);
    line(of('window'), '#3a7f9c', thick);
    line(of('window'), '#d5f1ff', Math.max(1, thick / 3));
    for (const [e, t] of s.walls) {
      if (!['door', 'locked', 'open', 'ajar', 'far'].includes(t)) continue;
      const [ax, ay, bx, by] = ends(e);
      const up = ax === bx;
      const wide = Math.max(4, z / 5);
      g.lineWidth = Math.max(1, z / 30);
      g.strokeStyle = '#2a1a0c';
      g.fillStyle = t === 'far' ? '#8d7a63' : '#b0752f';
      if (t === 'open' || t === 'ajar') {
        g.fillStyle = '#211b16';
        for (const [qx, qy] of [
          [ax, ay],
          [bx, by],
        ])
          g.fillRect(qx - wide / 2, qy - wide / 2, wide, wide);
        // gold, like the dashes of a closed secret door
        g.fillStyle = t === 'ajar' ? '#e2a13a' : '#b0752f';
        const len = z * 0.62;
        g.save();
        g.translate(ax, ay);
        g.rotate(up ? -0.35 : 1.2);
        g.fillRect(-wide / 4, 0, wide / 2, len);
        g.strokeRect(-wide / 4, 0, wide / 2, len);
        g.restore();
        continue;
      }
      const [rx, ry, rw, rh] = up
        ? [ax - wide / 2, ay + z * 0.08, wide, z * 0.84]
        : [ax + z * 0.08, ay - wide / 2, z * 0.84, wide];
      g.fillRect(rx, ry, rw, rh);
      g.strokeRect(rx, ry, rw, rh);
      if (t === 'locked') {
        g.fillStyle = '#ffd76a';
        g.beginPath();
        g.arc((ax + bx) / 2, (ay + by) / 2, Math.max(2, z / 14), 0, 7);
        g.fill();
      }
    }
    for (const m of k.edges ?? []) line(m.list, m.color, thick + 1);
    for (const [x, y] of s.lamps) {
      const px = X(x + 0.5);
      const py = Y(y + 0.5);
      const glow = g.createRadialGradient(px, py, 0, px, py, z * 0.5);
      glow.addColorStop(0, '#fff3b8');
      glow.addColorStop(0.35, '#ffc64d');
      glow.addColorStop(1, '#ffb83300');
      g.fillStyle = glow;
      g.fillRect(px - z / 2, py - z / 2, z, z);
    }

    // names of areas, on their top row, under the people
    for (const a of zones) {
      const top = a.at.find(drawn);
      if (top === undefined || z < 9) continue;
      const row = a.at.filter((i) => drawn(i) && Math.floor(i / s.cols) === Math.floor(top / s.cols));
      const lx = ((row[0] % s.cols) + (row.at(-1)! % s.cols) + 1) / 2;
      const fs = Math.max(11, Math.min(17, z / 2.6));
      g.font = `800 ${fs}px "Alegreya Sans", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 4;
      g.strokeStyle = '#101517';
      const ly = Y(Math.floor(top / s.cols)) + fs * 0.8;
      g.strokeText(a.name, X(lx), ly);
      g.fillStyle = '#fff';
      g.fillText(a.name, X(lx), ly);
    }
    const gem = (px: number, py: number, r: number, color: string, n: number, faint?: boolean, box?: boolean) => {
      g.save();
      if (faint) g.globalAlpha = 0.5;
      g.beginPath();
      // a chest, or a cut stone
      if (box) g.roundRect(px - r, py - r * 0.75, r * 2, r * 1.5, r * 0.25);
      else {
        g.moveTo(px, py - r);
        g.lineTo(px + r * 0.85, py);
        g.lineTo(px, py + r);
        g.lineTo(px - r * 0.85, py);
        g.closePath();
      }
      g.lineWidth = Math.max(3, r / 2.5);
      g.strokeStyle = '#101517';
      g.stroke();
      g.fillStyle = color;
      g.fill();
      g.lineWidth = Math.max(1, r / 7);
      g.strokeStyle = '#fff';
      g.stroke();
      if (box) {
        g.beginPath();
        g.moveTo(px - r, py - r * 0.15);
        g.lineTo(px + r, py - r * 0.15);
        g.stroke();
      }
      if (n > 1) {
        g.font = `800 ${Math.max(10, r * 1.15)}px "Alegreya Sans", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 3;
        g.strokeStyle = '#101517';
        g.strokeText(String(n), px, py + 1);
        g.fillStyle = '#fff';
        g.fillText(String(n), px, py + 1);
      }
      g.restore();
    };
    const piles = new Map<string, NonNullable<Scene['things']>>();
    for (const t of s.things ?? []) {
      const key = t.by && s.pieces.some((p) => p.id === t.by) ? t.by : `${t.x},${t.y}`;
      piles.set(key, [...(piles.get(key) ?? []), t]);
    }
    for (const [key, l] of piles) {
      if (!key.includes(',')) continue;
      const t = l[0];
      const px = (t.x + 0.5 - c.x) * z + w / 2;
      const py = (t.y + 0.5 - c.y) * z + h / 2;
      gem(
        px,
        py,
        Math.max(5, z * 0.27),
        t.color,
        l.length,
        l.every((q) => q.hidden),
        l.some((q) => q.full || q.items || q.supply),
      );
      if (z >= 38) {
        g.font = `700 ${Math.min(14, z / 3.6)}px "Alegreya Sans", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.lineWidth = 3.5;
        g.strokeStyle = '#101517';
        g.strokeText(t.name, px, py + z * 0.3);
        g.fillStyle = '#fff';
        g.fillText(t.name, px, py + z * 0.3);
      }
    }

    // people: the picked and whoever's turn it is last, so they are on top
    const order = [...s.pieces].sort(
      (a, b) =>
        Number(!!a.active) - Number(!!b.active) ||
        Number(!!k.picked?.includes(a.id)) - Number(!!k.picked?.includes(b.id)) ||
        b.size - a.size,
    );
    for (const p of order) {
      const q = glide.current.get(p.id);
      let { x, y } = p;
      if (q) {
        const t = Math.min(1, (time - q.t) / 150);
        x = q.fx + (q.x - q.fx) * t;
        y = q.fy + (q.y - q.fy) * t;
        if (t < 1) moving = true;
        else glide.current.delete(p.id);
      }
      const px = (x + p.size / 2 - c.x) * z + w / 2;
      const py = (y + p.size / 2 - c.y) * z + h / 2;
      const R = (p.size * z) / 2 - Math.max(1, z / 14);
      if (px < -R * 2 || py < -R * 2 || px > w + R * 2 || py > h + R * 2) continue;
      const unseen = !!p.hiding || p.tags.some((x) => x === 'Invisible' || AWAY.includes(x));
      g.globalAlpha = p.ghost ? 0.55 : unseen ? 0.62 : 1;
      if (p.active) {
        g.fillStyle = '#ffd35c';
        g.beginPath();
        g.arc(px, py, R + Math.max(2, z / 14), 0, 7);
        g.fill();
      }
      g.fillStyle = fillOf(p);
      g.beginPath();
      g.arc(px, py, R, 0, 7);
      g.fill();
      const img = face(p, from, again.current);
      if (img) {
        g.save();
        g.beginPath();
        g.arc(px, py, R, 0, 7);
        g.clip();
        const f = Math.max((R * 2) / img.width, (R * 2) / img.height);
        g.drawImage(img, px - (img.width * f) / 2, py - (img.height * f) / 2, img.width * f, img.height * f);
        g.restore();
      } else if (z > 11) {
        g.fillStyle = '#fff';
        g.font = `800 ${Math.max(9, R * 0.85)}px "Alegreya Sans", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(initials(p.name), px, py + R * 0.06);
      }
      g.lineWidth = Math.max(1.5, z / (p.mine ? 11 : 18));
      g.strokeStyle = p.mine ? '#fff' : p.foe ? '#ffb5a6' : p.mate ? '#aef0c8' : '#dfe6e2';
      g.beginPath();
      g.arc(px, py, R - g.lineWidth / 2, 0, 7);
      if (unseen) g.setLineDash([Math.max(3, R / 3), Math.max(2, R / 4)]);
      g.stroke();
      g.setLineDash([]);
      if (p.foe && z > 16) {
        /* not by colour alone: enemies have a notch */ g.fillStyle = '#ffb5a6';
        g.beginPath();
        g.moveTo(px - R * 0.26, py - R);
        g.lineTo(px + R * 0.26, py - R);
        g.lineTo(px, py - R * 0.66);
        g.fill();
      }
      if (k.picked?.includes(p.id)) {
        g.strokeStyle = '#1a1a1a';
        g.lineWidth = 4;
        g.strokeRect(px - (p.size * z) / 2 + 1, py - (p.size * z) / 2 + 1, p.size * z - 2, p.size * z - 2);
        g.strokeStyle = '#ffe9a8';
        g.lineWidth = 2;
        g.strokeRect(px - (p.size * z) / 2 + 1, py - (p.size * z) / 2 + 1, p.size * z - 2, p.size * z - 2);
      }
      const life = share(p);
      if (p.down) {
        g.strokeStyle = '#fff';
        g.lineWidth = Math.max(2, z / 10);
        g.beginPath();
        g.moveTo(px - R * 0.6, py - R * 0.6);
        g.lineTo(px + R * 0.6, py + R * 0.6);
        g.moveTo(px + R * 0.6, py - R * 0.6);
        g.lineTo(px - R * 0.6, py + R * 0.6);
        g.stroke();
      } else if (life < 1 && z > 12) {
        const bw = R * 1.5;
        const bh = Math.max(3, z / 11);
        g.fillStyle = '#161616';
        g.fillRect(px - bw / 2 - 1, py + R - bh - 1, bw + 2, bh + 2);
        g.fillStyle = life <= 0.5 ? '#ff6a4d' : '#7ad48c';
        g.fillRect(px - bw / 2, py + R - bh, bw * life, bh);
      }
      // how others are doing is only a word, so it is only a mark: never a bar that could be measured
      else if (!p.hp && (p.health === 'bloodied' || p.health === 'critical') && z > 12) {
        const d = Math.max(4, z / 9);
        const [hx, hy] = [px - R * 0.72, py - R * 0.55];
        g.beginPath();
        g.moveTo(hx, hy - d * 1.5);
        g.quadraticCurveTo(hx + d * 1.3, hy, hx, hy + d);
        g.quadraticCurveTo(hx - d * 1.3, hy, hx, hy - d * 1.5);
        g.fillStyle = '#e2321f';
        g.fill();
        g.strokeStyle = '#fff';
        g.lineWidth = Math.max(1.2, z / 30);
        g.stroke();
      }
      if (p.tags.length && z > 18) {
        const d = Math.max(7, z / 6);
        g.fillStyle = '#1b1b1b';
        g.beginPath();
        g.arc(px + R * 0.72, py - R * 0.72, d, 0, 7);
        g.fill();
        g.fillStyle = '#ffd35c';
        g.font = `800 ${d * 1.35}px "Alegreya Sans", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(p.tags.length), px + R * 0.72, py - R * 0.7);
      }
      if (z >= 38) {
        g.font = `700 ${Math.min(15, z / 3.4)}px "Alegreya Sans", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.lineWidth = 3.5;
        g.strokeStyle = '#10151799';
        g.lineJoin = 'round';
        const n = p.name.length > 16 ? `${p.name.slice(0, 15)}…` : p.name;
        const ty = py + (p.size * z) / 2 + 1;
        g.strokeStyle = '#101517';
        g.strokeText(n, px, ty);
        g.fillStyle = '#fff';
        g.fillText(n, px, ty);
        if (p.counts?.length) {
          const t2 = p.counts.map((q) => q.slice(q.lastIndexOf(': ') + 2)).join(' · ');
          const y2 = ty + Math.min(15, z / 3.4) * 1.05;
          g.strokeText(t2, px, y2);
          g.fillStyle = '#ffd35c';
          g.fillText(t2, px, y2);
        }
      }
      const held = piles.get(p.id);
      if (held && z > 10)
        gem(
          px + R * 0.72,
          py + R * 0.6,
          Math.max(6, z / 5.5),
          held[0].color,
          held.length,
          held.every((q) => q.hidden),
        );
      if (p.height && z > 12) {
        const fs = Math.max(10, Math.min(14, z / 3.6));
        g.font = `800 ${fs}px "Alegreya Sans", sans-serif`;
        const t = `↑${p.height}`;
        const tw = g.measureText(t).width + 6;
        const [hx, hy] = [px - R * 0.72, py - R * 0.8];
        g.fillStyle = '#eaf6ff';
        g.fillRect(hx - tw / 2, hy - fs * 0.62, tw, fs * 1.24);
        g.strokeStyle = '#1f4a66';
        g.lineWidth = 1;
        g.strokeRect(hx - tw / 2, hy - fs * 0.62, tw, fs * 1.24);
        g.fillStyle = '#123246';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(t, hx, hy);
      }
      g.globalAlpha = 1;
    }
    for (const q of k.heard ?? []) {
      const s_ = q.size * z;
      const px = (q.x - c.x) * z + w / 2 + s_ / 2;
      const py = (q.y - c.y) * z + h / 2 + s_ / 2;
      const r = s_ * 0.42;
      g.beginPath();
      g.arc(px, py, r, 0, 7);
      g.fillStyle = '#101517b0';
      g.fill();
      g.setLineDash([Math.max(3, z / 8), Math.max(3, z / 10)]);
      g.lineWidth = 2.5;
      g.strokeStyle = '#ffd35c';
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#ffd35c';
      g.font = `800 ${Math.max(11, s_ * 0.55)}px "Alegreya Sans", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', px, py + 1);
    }
    for (const q of k.pings ?? []) {
      const px = (q.x + 0.5 - c.x) * z + w / 2;
      const py = (q.y + 0.5 - c.y) * z + h / 2;
      const ring = (x: number, y: number, r: number, a: number) => {
        g.globalAlpha = a;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.lineWidth = 7;
        g.strokeStyle = '#101517';
        g.stroke();
        g.lineWidth = 3.5;
        g.strokeStyle = '#ffd35c';
        g.stroke();
        g.globalAlpha = 1;
      };
      const still = calm();
      const f = still ? 0.5 : ((time - q.t) % 1200) / 1200;
      if (px > -4 && py > -4 && px < w + 4 && py < h + 4) {
        const R = Math.max(12, z * 0.55);
        ring(px, py, R, 1);
        if (!still) ring(px, py, R + f * 34, 1 - f);
      } else {
        const ex = Math.max(20, Math.min(w - 20, px));
        const ey = Math.max(20, Math.min(h - 20, py));
        const a = Math.atan2(py - ey, px - ex);
        g.save();
        g.translate(ex, ey);
        g.rotate(a);
        g.beginPath();
        g.moveTo(17, 0);
        g.lineTo(-10, -13);
        g.lineTo(-10, 13);
        g.closePath();
        g.lineWidth = 5;
        g.strokeStyle = '#101517';
        g.stroke();
        g.fillStyle = '#ffd35c';
        g.fill();
        g.restore();
      }
      if (!still) moving = true;
    }
    // whoever is outside the window has a marker at its edge, pointing the way
    for (const p of s.pieces) {
      const px = (p.x + p.size / 2 - c.x) * z + w / 2;
      const py = (p.y + p.size / 2 - c.y) * z + h / 2;
      const in_ = p.size * z * 0.3;
      if (p.ghost || p.down || (px > -in_ && py > -in_ && px < w + in_ && py < h + in_)) continue;
      const m = 17;
      const ex = Math.max(m, Math.min(w - m, px));
      const ey = Math.max(m, Math.min(h - m, py));
      const a = Math.atan2(py - ey, px - ex);
      g.save();
      g.translate(ex, ey);
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(0, 0, 12, 0, 7);
      g.fill();
      g.rotate(a);
      g.beginPath();
      g.moveTo(17, 0);
      g.lineTo(9, -8);
      g.lineTo(9, 8);
      g.fill();
      g.rotate(-a);
      g.fillStyle = fillOf(p);
      g.beginPath();
      g.arc(0, 0, 10, 0, 7);
      g.fill();
      g.fillStyle = '#fff';
      g.font = '800 11px "Alegreya Sans", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(initials(p.name), 0, 1);
      g.restore();
    }
    if (k.slide) {
      const { row, n, off, size: s_, stuck } = k.slide;
      const [ax, ay] = row ? [X(0), Y(n * s_)] : [X(n * s_), Y(0)];
      const [bx, by] = row ? [X(s.cols), Y((n + 1) * s_)] : [X((n + 1) * s_), Y(s.rows)];
      const [cx, cy] = [Math.max(0, ax), Math.max(0, ay)];
      const [cw, ch] = [Math.min(w, bx) - cx, Math.min(h, by) - cy];
      if (cw > 0 && ch > 0) {
        if (off) {
          // the strip as it was just drawn, laid down again further along, and once more where it comes back in
          const strip = document.createElement('canvas');
          strip.width = Math.ceil(cw * r);
          strip.height = Math.ceil(ch * r);
          strip.getContext('2d')!.drawImage(el, -cx * r, -cy * r);
          const [mx, my] = row ? [off * z, 0] : [0, off * z];
          const back = -Math.sign(off);
          const [wx, wy] = row ? [back * (bx - ax), 0] : [0, back * (by - ay)];
          g.save();
          g.beginPath();
          g.rect(cx, cy, cw, ch);
          g.clip();
          g.fillStyle = '#0e1315';
          g.fillRect(cx, cy, cw, ch);
          g.drawImage(strip, cx + mx, cy + my, strip.width / r, strip.height / r);
          g.drawImage(strip, cx + mx + wx, cy + my + wy, strip.width / r, strip.height / r);
          g.restore();
        }
        for (const [color, wide] of [
          ['#101517', 7],
          [stuck ? '#ff7b66' : '#ffd35c', 3.5],
        ] as const) {
          g.strokeStyle = color;
          g.lineWidth = wide;
          g.strokeRect(ax, ay, bx - ax, by - ay);
        }
      }
    }
    if (k.floor) {
      const { size: n, plan, hot, safe } = k.floor;
      const tw = Math.ceil(s.cols / n);
      for (const [color, wide] of plan
        ? ([
            ['#ffffffd0', 5],
            ['#1473b8', 2.5],
          ] as const)
        : ([
            ['#ffffff90', 2.5],
            ['#101517b0', 1],
          ] as const)) {
        g.strokeStyle = color;
        g.lineWidth = wide;
        g.lineCap = 'butt';
        g.beginPath();
        for (let x = 0; x <= tw; x++) {
          g.moveTo(X(Math.min(s.cols, x * n)), Y(0));
          g.lineTo(X(Math.min(s.cols, x * n)), Y(s.rows));
        }
        for (let y = 0; y <= Math.ceil(s.rows / n); y++) {
          g.moveTo(X(0), Y(Math.min(s.rows, y * n)));
          g.lineTo(X(s.cols), Y(Math.min(s.rows, y * n)));
        }
        g.stroke();
      }
      const box = (i: number): [number, number, number, number] => {
        const [x, y] = [(i % tw) * n, Math.floor(i / tw) * n];
        const [ax, ay] = [X(x), Y(y)];
        return [ax, ay, X(Math.min(s.cols, x + n)) - ax, Y(Math.min(s.rows, y + n)) - ay];
      };
      for (const i of safe ?? []) {
        // a peg in each corner: this one is held up
        const [ax, ay, bw, bh] = box(i);
        const [r, off] = [Math.max(2, Math.min(5, bw / 12)), Math.max(5, Math.min(11, bw / 6))];
        for (const [px, py] of [
          [ax + off, ay + off],
          [ax + bw - off, ay + off],
          [ax + off, ay + bh - off],
          [ax + bw - off, ay + bh - off],
        ]) {
          g.beginPath();
          g.arc(px, py, r, 0, 7);
          g.fillStyle = '#2f9a5b';
          g.fill();
          g.lineWidth = 1.5;
          g.strokeStyle = '#fff';
          g.stroke();
        }
      }
      if (hot !== undefined) {
        const [ax, ay, bw, bh] = box(hot);
        for (const [color, wide] of [
          ['#101517', 5],
          ['#ffd35c', 2.5],
        ] as const) {
          g.strokeStyle = color;
          g.lineWidth = wide;
          g.strokeRect(ax + 2, ay + 2, bw - 4, bh - 4);
        }
      }
    }
    if (k.rooms) {
      const { size: n, plan, numbers, still, picked, hot, ways } = k.rooms;
      const [rw, rh] = [s.cols / n, s.rows / n];
      if (plan)
        for (const [color, wide] of [
          ['#ffffffd0', 6],
          ['#1473b8', 3],
        ] as const) {
          g.strokeStyle = color;
          g.lineWidth = wide;
          g.lineCap = 'butt';
          g.beginPath();
          for (let x = 0; x <= rw; x++) {
            g.moveTo(X(x * n), Y(0));
            g.lineTo(X(x * n), Y(s.rows));
          }
          for (let y = 0; y <= rh; y++) {
            g.moveTo(X(0), Y(y * n));
            g.lineTo(X(s.cols), Y(y * n));
          }
          g.stroke();
        }
      const edge = (i: number, color: string, wide: number) => {
        const [x, y] = [(i % rw) * n, Math.floor(i / rw) * n];
        g.lineWidth = wide;
        g.strokeStyle = color;
        g.strokeRect(X(x) + 4, Y(y) + 4, X(x + n) - X(x) - 8, Y(y + n) - Y(y) - 8);
      };
      if (!k.slide) {
        if (hot !== undefined && hot !== picked) edge(hot, '#ffd35c', 2);
        if (picked !== undefined) {
          edge(picked, '#101517', 7);
          edge(picked, '#ffd35c', 3.5);
        }
        if (n * z >= 26)
          numbers?.forEach((v, i) => {
            const text = still?.includes(i) ? `${v} fixed` : String(v);
            const fs = Math.max(11, Math.min(16, (n * z) / 6));
            g.font = `800 ${fs}px "Alegreya Sans", sans-serif`;
            const tw = g.measureText(text).width + 10;
            const [px, py] = [X((i % rw) * n) + 7, Y((Math.floor(i / rw) + 1) * n) - 7 - fs * 1.3];
            g.fillStyle = '#101517d9';
            g.fillRect(px, py, tw, fs * 1.3);
            g.fillStyle = '#ffe9a8';
            g.textAlign = 'left';
            g.textBaseline = 'middle';
            g.fillText(text, px + 5, py + fs * 0.7);
          });
        for (const v of ways ?? []) {
          const [px, py] = [X(v.x), Y(v.y)];
          const R = Math.max(8, Math.min(17, n * z * 0.15)) + (v.hot ? 3 : 0);
          g.beginPath();
          g.arc(px, py, R, 0, 7);
          g.fillStyle = v.open ? '#2f9a5b' : '#8c2f22';
          g.fill();
          g.lineWidth = v.hot ? 3.5 : 2;
          g.strokeStyle = v.hot ? '#ffd35c' : '#fff';
          g.stroke();
          // open shows a gap, closed a bar: not by color alone
          g.strokeStyle = '#fff';
          g.lineCap = 'round';
          g.lineWidth = Math.max(2, R / 4.5);
          g.beginPath();
          if (v.open) g.arc(px, py, R * 0.42, 0, 7);
          else {
            g.moveTo(px - R * 0.45, py - R * 0.45);
            g.lineTo(px + R * 0.45, py + R * 0.45);
            g.moveTo(px + R * 0.45, py - R * 0.45);
            g.lineTo(px - R * 0.45, py + R * 0.45);
          }
          g.stroke();
        }
      }
    }
    if (k.measure) {
      const { from: a, to: b, text } = k.measure;
      g.strokeStyle = '#101517';
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(X(a[0]), Y(a[1]));
      g.lineTo(X(b[0]), Y(b[1]));
      g.stroke();
      g.strokeStyle = '#ffe9a8';
      g.lineWidth = 2.5;
      g.stroke();
      g.font = '800 17px "Alegreya Sans", sans-serif';
      const tw = g.measureText(text).width + 14;
      g.fillStyle = '#101517';
      g.fillRect(X(b[0]) - tw / 2, Y(b[1]) - z * 0.7 - 26, tw, 26);
      g.fillStyle = '#ffe9a8';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, X(b[0]), Y(b[1]) - z * 0.7 - 12);
    }
    if (moving) again.current();
  }

  // someone who moved glides there
  const last = useRef(new Map<string, Point>());
  useEffect(() => {
    const t = performance.now();
    const was = last.current;
    const is = new Map<string, Point>();
    for (const p of props.scene.pieces) {
      is.set(p.id, { x: p.x, y: p.y });
      const o = was.get(p.id);
      if (o && (o.x !== p.x || o.y !== p.y) && Math.hypot(o.x - p.x, o.y - p.y) < 13 && !calm())
        glide.current.set(p.id, { fx: o.x, fy: o.y, x: p.x, y: p.y, t });
    }
    last.current = is;
  }, [props.scene]);
  useEffect(() => {
    again.current();
  });
  useEffect(() => {
    const el = box.current!;
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      const r = Math.min(2.5, devicePixelRatio || 1);
      size.current = { w, h, r };
      canvas.current!.width = Math.round(w * r);
      canvas.current!.height = Math.round(h * r);
      if (!cam.current.z && w) cam.current.z = Math.max(smallest(), Math.min(48, w / 9));
      draw();
    };
    const o = new ResizeObserver(fit);
    o.observe(el);
    fit();
    void document.fonts?.ready.then(() => again.current());
    return () => {
      o.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      show: (x, y, always) => {
        const c = cam.current;
        const { w, h } = size.current;
        if (!always && Math.abs(x - c.x) * c.z < w * 0.27 && Math.abs(y - c.y) * c.z < h * 0.27) return;
        if (calm()) {
          c.x = x;
          c.y = y;
        } else goal.current = { x, y, fx: c.x, fy: c.y, t: performance.now() };
        again.current();
      },
      zoom: (by) => {
        cam.current.z *= by;
        again.current();
      },
      fit: () => {
        goal.current = null;
        cam.current = { x: now.current.scene.cols / 2, y: now.current.scene.rows / 2, z: smallest() };
        again.current();
      },
    }),
    [],
  );

  // ---- touch and mouse
  const down = useRef(new Map<number, { x: number; y: number }>());
  /** Where a finger came down, and where the map was, until it's clear that this isn't a tap. */
  const tapped = useRef<{ x: number; y: number; cx: number; cy: number; t: number } | null>(null);
  const act = useRef<{ mode: 'none' | 'maybe' | 'pan' | 'drag' | 'pinch'; x: number; y: number; gap: number }>({
    mode: 'none',
    x: 0,
    y: 0,
    gap: 0,
  });
  const spot = (e: { clientX: number; clientY: number }): Point => {
    const b = canvas.current!.getBoundingClientRect();
    const c = cam.current;
    return { x: (e.clientX - b.left - b.width / 2) / c.z + c.x, y: (e.clientY - b.top - b.height / 2) / c.z + c.y };
  };
  const held = (e: PointerEvent): Held => ({
    shift: e.shiftKey,
    ctrl: e.ctrlKey || e.metaKey,
    px: cam.current.z,
    finger: e.pointerType !== 'mouse',
  });
  const onDown = (e: PointerEvent) => {
    canvas.current!.setPointerCapture(e.pointerId);
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    goal.current = null;
    const a = act.current;
    tapped.current =
      down.current.size === 1 && e.pointerType !== 'mouse'
        ? { x: e.clientX, y: e.clientY, cx: cam.current.x, cy: cam.current.y, t: performance.now() }
        : null;
    if (down.current.size === 2) {
      if (a.mode === 'drag') now.current.onDrag?.('cancel', spot(e), held(e));
      const [p, q] = [...down.current.values()];
      act.current = { mode: 'pinch', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, gap: Math.hypot(p.x - q.x, p.y - q.y) };
      return;
    }
    if (down.current.size > 2) return;
    const own = e.button === 0 && now.current.onDrag?.('start', spot(e), held(e)) === true;
    act.current = { mode: own ? 'drag' : e.button === 0 ? 'maybe' : 'pan', x: e.clientX, y: e.clientY, gap: 0 };
  };
  const onMove = (e: PointerEvent) => {
    const a = act.current;
    if (!down.current.has(e.pointerId)) {
      if (e.pointerType === 'mouse') now.current.onHover?.(spot(e));
      return;
    }
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = cam.current;
    if (a.mode === 'pinch' && down.current.size >= 2) {
      const [p, q] = [...down.current.values()];
      const x = (p.x + q.x) / 2;
      const y = (p.y + q.y) / 2;
      const gap = Math.hypot(p.x - q.x, p.y - q.y);
      // the spot between the fingers stays between the fingers
      const before = spot({ clientX: a.x, clientY: a.y });
      c.z = Math.max(smallest(), Math.min(140, c.z * (gap / Math.max(1, a.gap))));
      const after = spot({ clientX: x, clientY: y });
      c.x += before.x - after.x;
      c.y += before.y - after.y;
      act.current = { mode: 'pinch', x, y, gap };
      again.current();
      return;
    }
    // fingers roll a little: a short touch that hardly moved is still a tap
    if (tapped.current && Math.hypot(e.clientX - tapped.current.x, e.clientY - tapped.current.y) > 22)
      tapped.current = null;
    if (a.mode === 'maybe' && Math.hypot(e.clientX - a.x, e.clientY - a.y) > (e.pointerType === 'mouse' ? 4 : 9))
      a.mode = 'pan';
    if (a.mode === 'pan') {
      c.x -= (e.clientX - a.x) / c.z;
      c.y -= (e.clientY - a.y) / c.z;
      a.x = e.clientX;
      a.y = e.clientY;
      again.current();
    }
    if (a.mode === 'drag') now.current.onDrag?.('move', spot(e), held(e));
  };
  const onUp = (e: PointerEvent, lost = false) => {
    if (!down.current.delete(e.pointerId)) return;
    const a = act.current;
    const f = tapped.current;
    tapped.current = null;
    if (a.mode === 'pan' && f && !lost && performance.now() - f.t < 400) {
      cam.current.x = f.cx;
      cam.current.y = f.cy;
      again.current();
      now.current.onTap?.(spot({ clientX: f.x, clientY: f.y }), held(e));
    } else if (a.mode === 'drag') now.current.onDrag?.(lost ? 'cancel' : 'end', spot(e), held(e));
    else if (a.mode === 'maybe' && !lost) now.current.onTap?.(spot(e), held(e));
    // one finger of two lifted: the other goes on moving the map, and never counts as a touch
    const rest = [...down.current.values()][0];
    act.current = rest ? { mode: 'pan', ...rest, gap: 0 } : { mode: 'none', x: 0, y: 0, gap: 0 };
  };
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = cam.current;
      const b = spot(e);
      c.z = Math.max(
        smallest(),
        Math.min(140, c.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.003))),
      );
      const a = spot(e);
      c.x += b.x - a.x;
      c.y += b.y - a.y;
      goal.current = null;
      again.current();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div class="board" ref={box}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={props.label}
        style={{ cursor: props.cursor }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => onUp(e)}
        onPointerCancel={(e) => onUp(e, true)}
        onPointerLeave={() => props.onHover?.(null)}
        onContextMenu={(e) => e.preventDefault()}
      />
      {props.children}
    </div>
  );
});
