/** Asking the server for things, and a readable message when it says no. */
import { asThem } from './as.ts';
import { mergePacks } from '../shared/engine.ts';
import { mergeCharacters } from '../shared/merge.ts';
import type { ImportResult } from '../shared/import/index.ts';
import type { CampaignCard, Character, Content, Edition, Pack, Profile } from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, message: string, data: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
export async function api<T = any>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(asThem(`/api/${url}`), {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
  } catch {
    throw new ApiError(0, 'Can’t reach Loreforge. Check that it’s running and that you’re on the same network.', null);
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `The server answered with an error (${r.status}).`, data);
  return data;
}
export interface AppState {
  /** in the open campaign; everyone, before someone has chosen who they are */ profiles: Profile[];
  /** with the role they have in the open campaign */ me: Profile | null;
  campaigns: CampaignCard[];
  /** the open one */ campaign: string | null;
  mayRun: boolean;
  problems: string[];
}

interface Loaded {
  packs: Pack[];
  content: Content;
}
const cache = new Map<Edition, Promise<Loaded>>();
export function loadContent(e: Edition): Promise<Loaded> {
  let p = cache.get(e);
  if (!p) {
    p = api<Pack[]>('GET', `content/${e}`).then((packs) => ({ packs, content: mergePacks(e, packs) }));
    p.catch(() => cache.delete(e));
    cache.set(e, p);
  }
  return p;
}
export const contentChanged = () => cache.clear();

// ---------------------------------------------------------------- one open character: saves itself, undoes, notices conflicts

type SaveState = 'saved' | 'saving' | 'offline' | 'conflict' | 'error';
export class Live {
  c: Character;
  state: SaveState = 'saved';
  error = '';
  theirs: Character | null = null;
  private subs = new Set<() => void>();
  private dirty = false;
  private busy: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** full hit points, set by the page: at full, a character stores none */
  max = 0;
  /** the last version the server had, to tell what was changed here */
  private base: Character;
  private past: { was: Character; now: Character; age: number }[] = [];
  /** goes up when someone else's changes come in */
  private age = 0;
  private lastKey = '';
  private lastAt = 0;
  constructor(c: Character) {
    this.c = c;
    this.base = c;
  }
  subscribe(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  private emit() {
    this.subs.forEach((f) => f());
  }
  /** key: changes with the same key in quick succession (typing) undo as one */
  update(f: (c: Character) => Character, key = '') {
    const next = f(this.c);
    if (next === this.c) return;
    const last = this.past.at(-1);
    if (key && last && last.age === this.age && key === this.lastKey && Date.now() - this.lastAt <= 1500)
      last.now = next;
    else this.past = [...this.past, { was: this.c, now: next, age: this.age }].slice(-60);
    this.lastKey = key;
    this.lastAt = Date.now();
    this.c = next;
    this.touch();
  }
  get canUndo() {
    return this.past.length > 0;
  }
  undo() {
    const p = this.past.pop();
    if (!p) return;
    this.lastKey = '';
    // when the DM changed something since, take back only what was done here
    const back = p.age === this.age ? p.was : mergeCharacters(p.now, p.was, this.c, this.max);
    if (back) {
      this.c = { ...back, rev: this.c.rev };
      this.touch();
    } else this.emit();
  }
  private touch() {
    this.dirty = true;
    if (this.state !== 'conflict') this.state = 'saving';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 500);
    this.emit();
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.busy) await this.busy;
    if (!this.dirty || this.state === 'conflict') return;
    this.busy = this.save();
    await this.busy;
    this.busy = null;
    if (this.dirty && this.state === 'saving') await this.flush();
  }
  private async save() {
    const sent = this.c;
    this.dirty = false;
    try {
      const got = await api<Character>('PUT', `characters/${sent.id}`, sent);
      this.base = got;
      this.c = { ...this.c, rev: got.rev, updated: got.updated };
      this.state = this.dirty ? 'saving' : 'saved';
    } catch (e) {
      this.dirty = true;
      const x = e as ApiError;
      this.error = x.message;
      const merged = x.status === 409 ? mergeCharacters(this.base, this.c, x.data.current, this.max) : null;
      if (merged) {
        this.c = merged;
        this.base = x.data.current;
        this.age++;
        this.state = 'saving';
      } else if (x.status === 409) {
        this.state = 'conflict';
        this.theirs = x.data.current;
      } else if (!x.status || x.status >= 500) {
        this.state = 'offline';
        this.timer = setTimeout(() => void this.flush(), 4000);
      } else this.state = 'error';
    }
    this.emit();
  }
  resolve(keep: 'mine' | 'theirs') {
    if (!this.theirs) return;
    this.state = 'saving';
    this.base = this.theirs;
    this.age++;
    if (keep === 'theirs') {
      this.past = [];
      this.c = this.theirs;
      this.dirty = false;
      this.state = 'saved';
    } else this.c = { ...this.c, rev: this.theirs.rev };
    this.theirs = null;
    this.emit();
    void this.flush();
  }
  /** Pick up changes made on another device. */
  async refresh() {
    if (this.dirty || this.busy) return;
    try {
      const got = await api<Character>('GET', `characters/${this.c.id}`);
      if (!this.dirty && !this.busy && got.rev !== this.c.rev) {
        this.c = got;
        this.base = got;
        this.age++;
        this.emit();
      }
    } catch {
      /* the next save will say */
    }
  }
  leaving() {
    if (this.dirty && this.state !== 'conflict')
      void api('PUT', `characters/${this.c.id}`, this.c, { keepalive: true }).then(
        (g) => {
          this.dirty = false;
          this.base = g;
          this.c = { ...this.c, rev: g.rev };
        },
        () => undefined,
      );
  }
}
const open = new Map<string, Live>();
const opening = new Map<string, Promise<Live>>();
export async function openCharacter(id: string): Promise<Live> {
  const l = open.get(id);
  if (l) {
    void l.refresh();
    return l;
  }
  // two parts of a page may ask at once, and have to end up with the same one
  let p = opening.get(id);
  if (!p) {
    p = api<Character>('GET', `characters/${id}`)
      .then((c) => {
        const x = new Live(c);
        open.set(id, x);
        return x;
      })
      .finally(() => opening.delete(id));
    opening.set(id, p);
  }
  return p;
}
/** The server says this character changed. */
export const heard = (id: string | undefined, rev?: number) => {
  for (const l of open.values()) if (id === undefined || (l.c.id === id && l.c.rev !== rev)) void l.refresh();
};
export const flushAll = () => Promise.all([...open.values()].map((l) => l.flush()));
export const forget = (id?: string) => {
  if (id) open.delete(id);
  else {
    open.clear();
    cache.clear();
  }
};
addEventListener('pagehide', () => open.forEach((l) => l.leaving()));
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') open.forEach((l) => void l.refresh());
});

export type { ImportResult };
