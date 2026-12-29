/** Writes .zip and .tar.gz files, and takes single files out of a .tar.gz. */
import { crc32, deflateRawSync, gunzipSync, gzipSync } from 'node:zlib';

export interface Entry {
  name: string;
  data: Buffer;
  /** may be started as a program */ run?: boolean;
}

/** 1 January 2020: the same files always make the same archive. */
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;
const UNIX_DATE = 1577836800;

export function zip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const { name, data } of entries) {
    const path = Buffer.from(name);
    const packed = deflateRawSync(data, { level: 9 });
    /** what the entry itself and the index at the end both say */
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(0x800, 2); // names are UTF-8
    same.writeUInt16LE(8, 4);
    same.writeUInt16LE(DOS_DATE, 8);
    same.writeUInt32LE(crc32(data), 10);
    same.writeUInt32LE(packed.length, 14);
    same.writeUInt32LE(data.length, 18);
    same.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), same, path, packed);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), same, rest, path);
    at += 4 + same.length + path.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

export function tarGz(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  for (const { name, data, run } of entries) {
    if (Buffer.byteLength(name) > 100) throw new Error(`Too long for a tar file: ${name}`);
    const head = Buffer.alloc(512);
    const octal = (n: number, from: number, length: number) =>
      head.write(`${n.toString(8).padStart(length - 1, '0')}\0`, from, 'latin1');
    head.write(name, 0);
    octal(run ? 0o755 : 0o644, 100, 8);
    octal(0, 108, 8);
    octal(0, 116, 8);
    octal(data.length, 124, 12);
    octal(UNIX_DATE, 136, 12);
    head.write('        0', 148, 'latin1');
    head.write('ustar\x0000', 257, 'latin1');
    octal(
      head.reduce((a, b) => a + b, 0),
      148,
      7,
    );
    parts.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]), { level: 9 });
}

/** The files of a .tar.gz whose names end like this. */
export function fromTarGz(archive: Buffer, ...ends: string[]): Record<string, Buffer> {
  const tar = gunzipSync(archive);
  const text = (from: number, length: number) => tar.toString('latin1', from, from + length).replace(/\0.*$/s, '');
  const found: Record<string, Buffer> = {};
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const name = [text(at + 345, 155), text(at, 100)].filter(Boolean).join('/');
    const size = parseInt(text(at + 124, 12), 8) || 0;
    const end = ends.find((x) => name.endsWith(x));
    if (end && (text(at + 156, 1) || '0') === '0') found[end] = tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
}
