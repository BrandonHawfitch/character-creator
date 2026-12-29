/** Which version this is and what went wrong lately: what someone needs to know to help with a problem. */
import { type Assets, packaged } from './assets.ts';

export interface Build {
  version: string;
  /** the commit it was built from, or a few letters that differ for every build */ build: string;
  /** when, as a date */ made: string;
}
export interface Slip {
  at: string;
  where: string;
  text: string;
}
const KEPT = 20;

export function buildOf(assets: Assets): Build {
  const read = (name: string) => {
    try {
      return JSON.parse(assets(name)?.toString('utf8') ?? '{}') as Partial<Build>;
    } catch {
      return {};
    }
  };
  const { version = read('package.json').version ?? '?', build = 'not built', made = '' } = read('dist/build.json');
  return { version, build, made };
}

export class About {
  readonly build: Build;
  private readonly slips: Slip[] = [];
  private readonly since = Date.now();

  constructor(assets: Assets) {
    this.build = buildOf(assets);
  }
  /** Remembers a mistake of the app itself until it is restarted. */
  note(where: string, e: unknown) {
    const text = e instanceof Error ? (e.stack ?? e.message).split('\n').slice(0, 4).join('\n') : String(e);
    this.slips.push({ at: new Date().toISOString(), where, text });
    if (this.slips.length > KEPT) this.slips.shift();
  }
  system() {
    return {
      ...this.build,
      node: process.versions.node,
      system: `${process.platform} ${process.arch}`,
      as: packaged ? 'download' : process.env.PUBLIC_URL ? 'container' : 'source',
      minutes: Math.round((Date.now() - this.since) / 60_000),
    };
  }
  errors = (): Slip[] => [...this.slips];
}
