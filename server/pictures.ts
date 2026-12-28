/**
 * Map pictures. A player's browser must never hold more of a map than its player has seen, so each picture is kept
 * cut into squares, and only the squares that player may see are sent.
 *
 * A bundle of squares is: the length of a JSON header (4 bytes), the header, then the pictures one after another.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.ts';
import { newId } from './store.ts';

interface Head {
  cols: number;
  rows: number;
  px: number;
  type: string;
  /** which square each picture is for, and its length */ list: [number, number][];
}
interface Cut {
  head: Head;
  at: Map<number, Buffer>;
}
const TYPES = ['image/webp', 'image/jpeg', 'image/png'];
const ID = /^[A-Za-z0-9]{1,40}$/;

const pictureType = (b: Buffer) =>
  b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
    ? TYPES[0]
    : b[0] === 0xff && b[1] === 0xd8
      ? TYPES[1]
      : b.subarray(1, 4).toString('latin1') === 'PNG'
        ? TYPES[2]
        : '';
export function unbundle(b: Buffer): Cut {
  const bad = () => new HttpError(400, 'Those map squares couldn’t be read.');
  if (b.length < 4) throw bad();
  const n = b.readUInt32LE(0);
  let head: Head;
  try {
    head = JSON.parse(b.subarray(4, 4 + n).toString('utf8'));
  } catch {
    throw bad();
  }
  if (
    !Number.isInteger(head?.cols) ||
    !Number.isInteger(head.rows) ||
    !Number.isInteger(head.px) ||
    !TYPES.includes(head.type) ||
    !Array.isArray(head.list) ||
    head.list.length > 6400
  )
    throw bad();
  const at = new Map<number, Buffer>();
  let o = 4 + n;
  for (const x of head.list) {
    const [i, len] = Array.isArray(x) ? x : [-1, 0];
    if (
      !Number.isInteger(i) ||
      !Number.isInteger(len) ||
      i < 0 ||
      i >= head.cols * head.rows ||
      len < 1 ||
      o + len > b.length
    )
      throw bad();
    const one = b.subarray(o, o + len);
    if (pictureType(one) !== head.type) throw bad();
    at.set(i, one);
    o += len;
  }
  return { head: { cols: head.cols, rows: head.rows, px: head.px, type: head.type, list: head.list }, at };
}
function bundle(cut: Cut, want: number[]): Buffer {
  const list = want.filter((i) => cut.at.has(i));
  const head = Buffer.from(JSON.stringify({ ...cut.head, list: list.map((i) => [i, cut.at.get(i)!.length]) }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return Buffer.concat([size, head, ...list.map((i) => cut.at.get(i)!)]);
}

export class Pictures {
  private dir: string;
  private open = new Map<string, Cut>();
  constructor(data: string) {
    this.dir = path.join(data, 'maps');
    fs.mkdirSync(this.dir, { recursive: true });
  }
  private file(id: string, kind: 'source' | 'squares') {
    if (!ID.test(id)) throw new HttpError(400, 'Bad id.');
    return path.join(this.dir, `${id}.${kind}`);
  }
  private async write(file: string, b: Buffer) {
    await fsp.writeFile(`${file}.tmp`, b);
    await fsp.rename(`${file}.tmp`, file);
  }
  has(id: string, kind: 'source' | 'squares') {
    return ID.test(id) && fs.existsSync(this.file(id, kind));
  }
  /** Enough to tell one picture from another without reading it. */
  size(id: string) {
    return this.has(id, 'squares') ? fs.statSync(this.file(id, 'squares')).size : 0;
  }
  check(b: Buffer) {
    if (!pictureType(b)) throw new HttpError(400, 'That isn’t a picture this app can use.');
  }
  checkSquares(b: Buffer) {
    const cut = unbundle(b);
    if (cut.at.size !== cut.head.cols * cut.head.rows) throw new HttpError(400, 'Some map squares are missing.');
  }
  async addSource(id: string, b: Buffer) {
    this.check(b);
    await this.write(this.file(id, 'source'), b);
  }
  async source(id: string): Promise<{ body: Buffer; type: string }> {
    try {
      const body = await fsp.readFile(this.file(id, 'source'));
      return { body, type: pictureType(body) };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, 'That picture is no longer here.');
    }
  }
  async addSquares(id: string, b: Buffer) {
    this.checkSquares(b);
    await this.write(this.file(id, 'squares'), b);
  }
  async squares(id: string, want?: number[]): Promise<Buffer> {
    let cut = this.open.get(id);
    if (!cut) {
      let b: Buffer;
      try {
        b = await fsp.readFile(this.file(id, 'squares'));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(404, 'That picture is no longer here.');
      }
      cut = unbundle(b);
      this.open.set(id, cut);
      if (this.open.size > 3) this.open.delete(this.open.keys().next().value!);
    }
    return bundle(cut, want ?? [...cut.at.keys()]);
  }
  /** Clears out pictures that nothing mentions any more, including encounters in the trash. */
  tidy(used: (id: string) => boolean) {
    for (const f of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, f);
      if (Date.now() - fs.statSync(file).mtimeMs > 7 * 864e5 && !used(f.split('.')[0]))
        fs.rmSync(file, { force: true });
    }
  }
}

/** A folder of whole pictures: handouts, and those in scenes. */
export class Album {
  private dir: string;
  constructor(data: string, name: string) {
    this.dir = path.join(data, name);
    fs.mkdirSync(this.dir, { recursive: true });
  }
  has(id: string) {
    return ID.test(id) && fs.existsSync(path.join(this.dir, id));
  }
  check(b: Buffer) {
    if (!pictureType(b)) throw new HttpError(400, 'That isn’t a picture this app can use.');
  }
  async add(b: Buffer) {
    this.check(b);
    const id = newId();
    await fsp.writeFile(path.join(this.dir, id), b);
    return { id };
  }
  async get(id: string): Promise<{ body: Buffer; type: string }> {
    try {
      if (!ID.test(id)) throw new Error('Bad id.');
      const body = await fsp.readFile(path.join(this.dir, id));
      return { body, type: pictureType(body) };
    } catch {
      throw new HttpError(404, 'That picture is no longer here.');
    }
  }
  async drop(id: string) {
    if (ID.test(id)) await fsp.rm(path.join(this.dir, id), { force: true });
  }
  /** Clears out pictures that were added but never used, once they are a day old. */
  tidy(used: (id: string) => boolean) {
    for (const f of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, f);
      if (!used(f) && Date.now() - fs.statSync(file).mtimeMs > 864e5) fs.rmSync(file, { force: true });
    }
  }
}
