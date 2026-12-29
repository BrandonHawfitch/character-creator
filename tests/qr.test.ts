import { describe, expect, it } from 'vitest';
import { correction, formatBits, MASKS, qr } from '../shared/qr.ts';

/** Reads a code back the way a phone does once it has found the squares, from the standard's layout rather than the encoder's. */
function read(m: boolean[][]): string {
  const n = m.length;
  const v = (n - 17) / 4;
  const spec: Record<number, [number, number[]]> = {
    1: [10, [16]],
    2: [16, [28]],
    3: [26, [44]],
    4: [18, [32, 32]],
    5: [24, [43, 43]],
    6: [16, [27, 27, 27, 27]],
    7: [18, [31, 31, 31, 31]],
    8: [22, [38, 38, 39, 39]],
  };
  const align: Record<number, number[]> = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
  };
  const reserved = (x: number, y: number) =>
    (x < 9 && y < 9) ||
    (x >= n - 8 && y < 9) ||
    (x < 9 && y >= n - 8) ||
    x === 6 ||
    y === 6 ||
    (v >= 7 && ((x < 6 && y >= n - 11) || (y < 6 && x >= n - 11))) ||
    align[v].some((a) =>
      align[v].some(
        (b) =>
          Math.abs(x - a) <= 2 &&
          Math.abs(y - b) <= 2 &&
          !((a === 6 && b === 6) || (a === 6 && b === n - 7) || (a === n - 7 && b === 6)),
      ),
    );
  // both copies of the format, most significant bit first
  const one = [
    [0, 8],
    [1, 8],
    [2, 8],
    [3, 8],
    [4, 8],
    [5, 8],
    [7, 8],
    [8, 8],
    [8, 7],
    [8, 5],
    [8, 4],
    [8, 3],
    [8, 2],
    [8, 1],
    [8, 0],
  ].reduce((t, [x, y]) => t * 2 + Number(m[y][x]), 0);
  const two = [
    ...Array.from({ length: 7 }, (_, i) => [8, n - 1 - i]),
    ...Array.from({ length: 8 }, (_, i) => [n - 8 + i, 8]),
  ].reduce((t, [x, y]) => t * 2 + Number(m[y][x]), 0);
  expect(one).toBe(two);
  const plain = one ^ 0b101010000010010;
  expect(plain >> 13).toBe(0); // medium
  const mask = MASKS[(plain >> 10) & 7];
  const bits: number[] = [];
  let up = true;
  for (let x = n - 1; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let i = 0; i < n; i++) {
      const y = up ? n - 1 - i : i;
      for (const c of [x, x - 1]) if (!reserved(c, y)) bits.push(Number(m[y][c] !== mask(c, y)));
    }
    up = !up;
  }
  const [ec, lens] = spec[v];
  const words = Array.from({ length: lens.reduce((a, b) => a + b, 0) + ec * lens.length }, (_, i) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2),
  );
  const blocks: number[][] = lens.map(() => []);
  let at = 0;
  for (let i = 0; i < Math.max(...lens); i++)
    lens.forEach((len, b) => {
      if (i < len) blocks[b].push(words[at++]);
    });
  const fix: number[][] = lens.map(() => []);
  for (let i = 0; i < ec; i++) lens.forEach((_, b) => fix[b].push(words[at++]));
  blocks.forEach((b, i) => expect(correction(b, ec)).toEqual(fix[i]));
  const all = blocks
    .flat()
    .map((x) => x.toString(2).padStart(8, '0'))
    .join('');
  expect(all.slice(0, 4)).toBe('0100');
  const len = parseInt(all.slice(4, 12), 2);
  return Buffer.from(Array.from({ length: len }, (_, i) => parseInt(all.slice(12 + i * 8, 20 + i * 8), 2))).toString(
    'utf8',
  );
}
describe('QR codes', () => {
  it('match the worked example in the standard', () => {
    expect(
      correction([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10),
    ).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
    expect(formatBits(5)).toBe(0b100000011001110);
  });
  it('can be read back, at every size a link needs', () => {
    for (const t of [
      'hi',
      'http://192.168.1.20:8080/#/join/ABC234',
      'http://game-server.local:8080/#/join/ABC234',
      ...[20, 40, 60, 80, 100, 120, 150].map((n) => 'x'.repeat(n)),
    ])
      expect(read(qr(t))).toBe(t);
  });
});
