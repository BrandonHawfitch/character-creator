/** The archives of the downloads can be opened by others. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { expect, it, onTestFinished } from 'vitest';
import { fromTarGz, tarGz, zip } from '../scripts/package/archive.ts';

const entries = [
  { name: 'App/start.sh', data: Buffer.from('#!/bin/sh\necho hi\n'), run: true },
  { name: 'App/empty.txt', data: Buffer.alloc(0) },
  { name: 'App/data/big.bin', data: Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)) },
];

it('packs a .tar.gz that tar unpacks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-tar-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'x.tar.gz'), tarGz(entries));
  execFileSync('tar', ['-xzf', 'x.tar.gz'], { cwd: dir });
  for (const e of entries) expect(fs.readFileSync(path.join(dir, e.name)).equals(e.data), e.name).toBe(true);
  if (process.platform !== 'win32') expect(fs.statSync(path.join(dir, 'App/start.sh')).mode & 0o111).toBe(0o111);
  expect(() => tarGz([{ name: 'x'.repeat(101), data: Buffer.alloc(0) }])).toThrow(/Too long/);
});
it('takes single files out of a .tar.gz', () => {
  const got = fromTarGz(tarGz(entries), 'data/big.bin', '/none');
  expect(Object.keys(got)).toEqual(['data/big.bin']);
  expect(got['data/big.bin'].equals(entries[2].data)).toBe(true);
});
it('packs a .zip with the right sizes, checksums and places', () => {
  const file = zip(entries);
  const end = file.length - 22;
  expect(file.toString('latin1', end, end + 4)).toBe('PK\x05\x06');
  expect(file.readUInt16LE(end + 10)).toBe(entries.length);
  let at = file.readUInt32LE(end + 16);
  for (const e of entries) {
    expect(file.toString('latin1', at, at + 4)).toBe('PK\x01\x02');
    const [crc, packed, size, name] = [16, 20, 24]
      .map((o) => file.readUInt32LE(at + o))
      .concat(file.readUInt16LE(at + 28));
    expect(file.toString('utf8', at + 46, at + 46 + name)).toBe(e.name);
    const local = file.readUInt32LE(at + 42);
    const from = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = inflateRawSync(file.subarray(from, from + packed));
    expect(data.equals(e.data)).toBe(true);
    expect([data.length, crc32(data)]).toEqual([size, crc]);
    at += 46 + name;
  }
  expect(at).toBe(end);
});
