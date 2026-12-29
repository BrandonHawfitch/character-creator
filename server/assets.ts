/** The files that come with the app: beside it in a folder, or inside the one-file program. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** Reads one by name, such as `dist/index.html`, or gives nothing when there is no such file. */
export type Assets = (name: string) => Buffer | undefined;

export function fromFolder(dir: string): Assets {
  const root = path.resolve(dir);
  return (name) => {
    const file = path.join(root, name);
    if (!file.startsWith(root + path.sep)) return undefined;
    try {
      return fs.readFileSync(file);
    } catch (e) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return undefined;
      throw e;
    }
  };
}
interface Sea {
  isSea(): boolean;
  getAssetKeys(): string[];
  getRawAsset(name: string): ArrayBuffer;
}
/** Node calls a program with everything inside a "single executable application". */
function sea(): Sea | undefined {
  try {
    // not in every version of Node this runs on
    const s = createRequire(path.join(process.cwd(), 'x.js'))('node:sea') as Sea;
    return s.isSea() ? s : undefined;
  } catch {
    return undefined;
  }
}
const inside = sea();
/** Whether this is the program people download, and not the source code. */
export const packaged = !!inside || import.meta.url.endsWith('/loreforge.mjs');

function own(): Assets {
  if (inside) {
    const names = new Set(inside.getAssetKeys());
    return (name) => (names.has(name) ? Buffer.from(inside.getRawAsset(name)) : undefined);
  }
  // beside the source code this is one folder up; in a download it is the folder itself
  const here = import.meta.dirname;
  return fromFolder(fs.existsSync(path.join(here, 'content')) ? here : path.join(here, '..'));
}
export const assets: Assets = own();
