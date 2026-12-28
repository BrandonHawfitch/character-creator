/** Makes QR codes for short links: bytes, medium error correction, up to 213 characters. */
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
/** blocks of data, as [how many, how long] */
const DATA: [number, number][][] = [
  [],
  [[1, 16]],
  [[1, 28]],
  [[1, 44]],
  [[2, 32]],
  [[2, 43]],
  [[4, 27]],
  [[4, 31]],
  [
    [2, 38],
    [2, 39],
  ],
  [
    [3, 36],
    [2, 37],
  ],
  [
    [4, 43],
    [1, 44],
  ],
];
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 128 ? 0x11d : 0);
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const times = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
/** The error-correcting bytes that follow a block. */
export function correction(data: number[], n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(g.length + 1).fill(0);
    g.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= times(c, EXP[i]);
    });
    g = next;
  }
  const rest = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const k = rest[i];
    if (k)
      g.forEach((c, j) => {
        rest[i + j] ^= times(c, k);
      });
  }
  return rest.slice(data.length);
}
const divide = (value: number, by: number, bits: number) => {
  let v = value << bits;
  const top = 31 - Math.clz32(by);
  while (v && 31 - Math.clz32(v) >= top) v ^= by << (31 - Math.clz32(v) - top);
  return (value << bits) | v;
};
/** Which mask was used, for medium correction. */
export const formatBits = (mask: number) => divide(mask, 0x537, 10) ^ 0x5412;
export const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Rows of dark (true) and light squares, without the quiet border that must surround them. */
export function qr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const room = (v: number) => DATA[v].reduce((n, [a, b]) => n + a * b, 0);
  let v = 1;
  while (v <= 10 && bytes.length * 8 + 4 + (v < 10 ? 8 : 16) > room(v) * 8) v++;
  if (v > 10) throw new Error('That is too long for a QR code.');
  const bits: number[] = [];
  const add = (n: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((n >> i) & 1);
  };
  add(4, 4);
  add(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => add(b, 8));
  add(0, Math.min(4, room(v) * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = Array.from({ length: bits.length / 8 }, (_, i) =>
    bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0),
  );
  for (let i = 0; data.length < room(v); i++) data.push(i % 2 ? 0x11 : 0xec);
  const blocks: number[][] = [];
  let at = 0;
  for (const [n, len] of DATA[v])
    for (let i = 0; i < n; i++) {
      blocks.push(data.slice(at, at + len));
      at += len;
    }
  const fix = blocks.map((b) => correction(b, EC[v]));
  const all: number[] = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++)
    for (const b of blocks) if (i < b.length) all.push(b[i]);
  for (let i = 0; i < EC[v]; i++) for (const b of fix) all.push(b[i]);

  const size = v * 4 + 17;
  const dark: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y][x] = on;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const d = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, d !== 2 && d !== 4);
      }
  const a = ALIGN[v];
  for (const cx of a)
    for (const cy of a) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  const format = (mask: number) => {
    const f = formatBits(mask);
    const b = (i: number) => ((f >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6));
    set(8, 8, b(7));
    set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) {
    const w = divide(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const on = ((w >> i) & 1) === 1;
      const p = size - 11 + (i % 3);
      const q = Math.floor(i / 3);
      set(p, q, on);
      set(q, p, on);
    }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - n : n;
        if (!fixed[y][x] && i < all.length * 8) {
          dark[y][x] = ((all[i >> 3] >> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
  }
  const flip = (mask: number) => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) dark[y][x] = !dark[y][x];
  };
  let best = 0;
  let least = Infinity;
  for (let k = 0; k < 8; k++) {
    flip(k);
    format(k);
    const p = penalty(dark);
    if (p < least) {
      least = p;
      best = k;
    }
    flip(k);
  }
  flip(best);
  format(best);
  return dark;
}
/** How hard a pattern is to read: long runs, blocks, look-alikes of the corner marks, and too much of one shade. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let p = 0;
  let on = 0;
  for (const get of [(a: number, b: number) => m[a][b], (a: number, b: number) => m[b][a]])
    for (let a = 0; a < n; a++) {
      let run = 1;
      let s = '';
      for (let b = 0; b < n; b++) {
        s += get(a, b) ? '1' : '0';
        if (b && get(a, b) === get(a, b - 1)) {
          run++;
          if (run === 5) p += 3;
          else if (run > 5) p++;
        } else run = 1;
      }
      for (const mark of ['10111010000', '00001011101'])
        for (let k = s.indexOf(mark); k >= 0; k = s.indexOf(mark, k + 1)) p += 40;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) on++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  return p + Math.floor(Math.abs((on / (n * n)) * 20 - 10)) * 10;
}
