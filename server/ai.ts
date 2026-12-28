/**
 * The link between a browser and the AI helper on the same person's computer. The helper connects out to us with a
 * short code shown in the browser; after that, the browser's requests are queued here and the helper collects them.
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { Block } from '../shared/import/blocks.ts';
import type { ImportOptions, ImportResult } from '../shared/import/index.ts';
import { HttpError } from './http.ts';
import { sha } from './store.ts';

type Command =
  | { type: 'install' }
  | { type: 'download'; model: string }
  | { type: 'cancel' }
  | { type: 'extract'; model: string; system: string; prompt: string; schema: unknown };
interface Job {
  id: string;
  type: Command['type'];
  model?: string;
  state: 'waiting' | 'running' | 'done' | 'failed';
  note?: string;
  progress?: number;
  error?: string;
  result?: ImportResult;
  blocks?: Block[];
  options?: ImportOptions;
}
interface Helper {
  key: string;
  profile: string;
  status: Record<string, unknown>;
  seen: number;
  queue: (Command & { id: string })[];
  wake?: () => void;
}
const AWAY = 45_000;

export class AiLink {
  private codes = new Map<string, { profile: string; until: number }>();
  private helpers = new Map<string, Helper>();
  private jobs = new Map<string, Map<string, Job>>();
  private wrong: number[] = [];

  /** A one-time code, valid for ten minutes. */
  pair(profile: string): string {
    for (const [k, c] of this.codes) if (c.profile === profile || c.until < Date.now()) this.codes.delete(k);
    const code = Array.from({ length: 8 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
    this.codes.set(code, { profile, until: Date.now() + 600_000 });
    return code;
  }
  connect(code: unknown): string {
    this.wrong = this.wrong.filter((t) => t > Date.now() - 60_000);
    if (this.wrong.length >= 20) throw new HttpError(429, 'Too many wrong codes. Wait a minute.');
    const k = String(code ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const c = this.codes.get(k);
    if (!c || c.until < Date.now()) {
      this.wrong.push(Date.now());
      throw new HttpError(403, 'That code isn’t valid any more. Get a new one in the app.');
    }
    this.codes.delete(k);
    const key = randomBytes(24).toString('base64url');
    this.helpers.get(c.profile)?.wake?.();
    this.helpers.set(c.profile, { key: sha(key), profile: c.profile, status: {}, seen: Date.now(), queue: [] });
    return key;
  }
  helper(key: unknown): Helper {
    const h = typeof key === 'string' ? [...this.helpers.values()].find((x) => x.key === sha(key)) : undefined;
    if (!h) throw new HttpError(401, 'This helper isn’t connected any more. Get a new code in the app.');
    h.seen = Date.now();
    return h;
  }
  /** Waits up to 25 seconds for something to do. */
  async next(h: Helper, closed: Promise<void>): Promise<(Command & { id: string }) | null> {
    h.wake?.();
    if (!h.queue.length) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        new Promise<void>((r) => {
          h.wake = r;
        }),
        new Promise<void>((r) => {
          timer = setTimeout(r, 25_000);
        }),
        closed,
      ]);
      clearTimeout(timer);
      h.wake = undefined;
    }
    h.seen = Date.now();
    return h.queue.shift() ?? null;
  }
  report(h: Helper, b: any, finish: (job: Job, answer: unknown) => ImportResult) {
    if (b.status && typeof b.status === 'object') h.status = JSON.parse(JSON.stringify(b.status).slice(0, 20_000));
    const j = typeof b.job === 'string' ? this.jobs.get(h.profile)?.get(b.job) : undefined;
    if (!j || j.state === 'done' || j.state === 'failed') return;
    j.state = 'running';
    if (typeof b.note === 'string') j.note = b.note.slice(0, 300);
    if (typeof b.progress === 'number') j.progress = Math.max(0, Math.min(1, b.progress));
    if (typeof b.error === 'string') {
      j.state = 'failed';
      j.error = b.error.slice(0, 600);
    } else if (b.done) {
      try {
        if (j.type === 'extract') j.result = finish(j, b.answer);
        j.state = 'done';
      } catch (e) {
        j.state = 'failed';
        j.error = `The model’s answer couldn’t be used: ${(e as Error).message}`;
      }
    }
    if (j.state === 'done' || j.state === 'failed') delete j.blocks;
  }
  command(profile: string, cmd: Command, more: Partial<Job> = {}): string {
    const h = this.helpers.get(profile);
    if (!h || Date.now() - h.seen > AWAY) throw new HttpError(409, 'The AI helper isn’t running on your computer.');
    const id = randomBytes(8).toString('hex');
    const mine = this.jobs.get(profile) ?? new Map<string, Job>();
    this.jobs.set(profile, mine);
    if (cmd.type !== 'cancel') {
      if ([...mine.values()].some((j) => j.state === 'waiting' || j.state === 'running'))
        throw new HttpError(409, 'The helper is still busy with the last thing you asked.');
      mine.clear();
      mine.set(id, { id, type: cmd.type, model: 'model' in cmd ? cmd.model : undefined, state: 'waiting', ...more });
    }
    h.queue.push({ ...cmd, id });
    h.wake?.();
    return id;
  }
  view(profile: string) {
    const h = this.helpers.get(profile);
    const connected = !!h && Date.now() - h.seen < AWAY;
    const jobs = [...(this.jobs.get(profile)?.values() ?? [])];
    if (!connected)
      for (const j of jobs)
        if (j.state === 'waiting' || j.state === 'running') {
          j.state = 'failed';
          j.error = 'The helper stopped responding.';
        }
    return {
      connected,
      status: connected ? h!.status : null,
      jobs: jobs.map(({ blocks: _b, options: _o, ...j }) => j),
    };
  }
}
