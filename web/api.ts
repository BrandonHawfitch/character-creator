import { mergePacks } from '../shared/engine.ts';
import type { ImportResult } from '../shared/import/index.ts';
import type { Character, Content, Edition, Pack, Profile } from '../shared/types.ts';

export class ApiError extends Error { status: number; data: any; constructor(status: number, message: string, data: any) { super(message); this.status = status; this.data = data; } }
export async function api<T = any>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/${url}`, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), ...init });
  } catch { throw new ApiError(0, 'Can’t reach the server. Check that the Pi is on and you’re on the same network.', null); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `The server answered with an error (${r.status}).`, data);
  return data;
}
export interface AppState { profiles: Profile[]; me: Profile | null; problems: string[] }

interface Loaded { packs: Pack[]; content: Content }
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

export type SaveState = 'saved' | 'saving' | 'offline' | 'conflict' | 'error';
export class Live {
  c: Character;
  state: SaveState = 'saved';
  error = '';
  theirs: Character | null = null;
  private subs = new Set<() => void>();
  private dirty = false;
  private busy: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private past: Character[] = [];
  private lastKey = '';
  private lastAt = 0;
  constructor(c: Character) { this.c = c; }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit() { this.subs.forEach((f) => f()); }
  /** key: changes with the same key in quick succession (typing) undo as one */
  update(f: (c: Character) => Character, key = '') {
    const next = f(this.c);
    if (next === this.c) return;
    if (!key || key !== this.lastKey || Date.now() - this.lastAt > 1500) this.past = [...this.past, this.c].slice(-60);
    this.lastKey = key;
    this.lastAt = Date.now();
    this.c = next;
    this.touch();
  }
  get canUndo() { return this.past.length > 0; }
  undo() { const p = this.past.pop(); if (!p) return; this.lastKey = ''; this.c = { ...p, rev: this.c.rev }; this.touch(); }
  private touch() { this.dirty = true; if (this.state !== 'conflict') this.state = 'saving'; clearTimeout(this.timer); this.timer = setTimeout(() => void this.flush(), 500); this.emit(); }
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
      this.c = { ...this.c, rev: got.rev, updated: got.updated };
      this.state = this.dirty ? 'saving' : 'saved';
    } catch (e) {
      this.dirty = true;
      const x = e as ApiError;
      this.error = x.message;
      if (x.status === 409) { this.state = 'conflict'; this.theirs = x.data.current; } else if (!x.status || x.status >= 500) { this.state = 'offline'; this.timer = setTimeout(() => void this.flush(), 4000); } else this.state = 'error';
    }
    this.emit();
  }
  resolve(keep: 'mine' | 'theirs') {
    if (!this.theirs) return;
    this.state = 'saving';
    if (keep === 'theirs') { this.past.push(this.c); this.c = this.theirs; this.dirty = false; this.state = 'saved'; } else this.c = { ...this.c, rev: this.theirs.rev };
    this.theirs = null;
    this.emit();
    void this.flush();
  }
  /** Pick up changes made on another device. */
  async refresh() {
    if (this.dirty || this.busy) return;
    try { const got = await api<Character>('GET', `characters/${this.c.id}`); if (!this.dirty && !this.busy && got.rev !== this.c.rev) { this.c = got; this.past = []; this.emit(); } } catch { /* the next save will say */ }
  }
  leaving() { if (this.dirty && this.state !== 'conflict') void api('PUT', `characters/${this.c.id}`, this.c, { keepalive: true }).then((g) => { this.dirty = false; this.c = { ...this.c, rev: g.rev }; }, () => undefined); }
}
const open = new Map<string, Live>();
export async function openCharacter(id: string): Promise<Live> {
  let l = open.get(id);
  if (l) { void l.refresh(); return l; }
  l = new Live(await api<Character>('GET', `characters/${id}`));
  open.set(id, l);
  return l;
}
export const flushAll = () => Promise.all([...open.values()].map((l) => l.flush()));
export const forget = (id?: string) => { if (id) open.delete(id); else open.clear(); };
addEventListener('pagehide', () => open.forEach((l) => l.leaving()));
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') open.forEach((l) => void l.refresh()); });

export type { ImportResult };
