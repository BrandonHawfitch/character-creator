/** Profiles, PINs and sessions. Meant for a home network: see REQUIREMENTS Q5. */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { EDITIONS, HELP, type Edition, type Help, type Profile } from '../shared/types.ts';
import { HttpError } from './http.ts';
import { newId, sha, writeJson } from './shelf.ts';

/** Roles aren't kept here: they belong to a campaign. */
interface Stored extends Omit<Profile, 'hasPin' | 'role'> {
  pin?: { salt: string; hash: string };
}
const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = 'loreforge';
const DAYS = 60;

export class Auth {
  private profiles: Stored[] = [];
  private sessions: Record<string, { profile: string; until: number }> = {};
  private tries = new Map<string, { n: number; until: number }>();
  private files: { profiles: string; sessions: string };
  private writing: Promise<unknown> = Promise.resolve();

  /** Someone joined, left, or changed their name or role. */
  changed = () => {};
  /** whether someone is the DM of any campaign */
  isDm: (id: string) => boolean = () => false;
  constructor(dir: string) {
    this.files = { profiles: path.join(dir, 'profiles.json'), sessions: path.join(dir, 'sessions.json') };
    if (fs.existsSync(this.files.profiles))
      try {
        this.profiles = JSON.parse(fs.readFileSync(this.files.profiles, 'utf8'));
      } catch {
        // never carry on without them: whoever came first would become the DM
        throw new Error(`${this.files.profiles} can’t be read. Put back a copy of it from a backup, then start again.`);
      }
    try {
      this.sessions = JSON.parse(fs.readFileSync(this.files.sessions, 'utf8'));
    } catch {
      /* everyone signs in again */
    }
  }
  private save(what: 'profiles' | 'sessions') {
    this.writing = this.writing
      .catch(() => undefined)
      .then(() => writeJson(this.files[what], what === 'profiles' ? this.profiles : this.sessions))
      .then(() => {
        if (what === 'profiles') this.changed();
      });
    return this.writing;
  }

  /** Everyone, each with the role to introduce them by. In a campaign, the one they have there counts. */
  list(): Profile[] {
    return this.profiles.map(({ pin, ...p }) => ({
      ...p,
      role: this.isDm(p.id) ? 'dm' : 'player',
      hasPin: !!pin,
    }));
  }
  me(req: IncomingMessage): Profile | null {
    const token = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
    const s = token && this.sessions[sha(token)];
    if (!s || s.until < Date.now()) return null;
    return this.list().find((p) => p.id === s.profile) ?? null;
  }
  private async hash(pin: unknown): Promise<Stored['pin']> {
    if (pin === undefined || pin === null || pin === '') return undefined;
    if (typeof pin !== 'string' || !/^\d{4,12}$/.test(pin)) throw new HttpError(400, 'A PIN is 4 to 12 digits.');
    const salt = randomBytes(16);
    return { salt: salt.toString('hex'), hash: (await derive(pin, salt, 32)).toString('hex') };
  }
  private clean(name: unknown, except?: string) {
    const n = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    if (!n) throw new HttpError(400, 'A profile needs a name.');
    if (this.profiles.some((p) => p.id !== except && p.name.toLowerCase() === n.toLowerCase()))
      throw new HttpError(400, 'That name is taken.');
    return n;
  }
  /** '2014' or '2024' for someone who uses only those; undefined for both. */
  private rules(v: unknown): Edition | undefined {
    if (v === undefined || v === 'both') return undefined;
    if (!EDITIONS.includes(v as Edition)) throw new HttpError(400, 'Choose the 2014 rules, the 2024 rules or both.');
    return v as Edition;
  }
  /** The kinds of help someone wants. Undefined: they were never asked. */
  private help(v: unknown): Help[] | undefined {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.some((x) => !HELP.includes(x))) throw new HttpError(400, 'That isn’t a kind of help.');
    return HELP.filter((x) => v.includes(x));
  }
  /** The first one looks after this copy of the app. */
  async create(b: Record<string, unknown>): Promise<Profile> {
    const pin = await this.hash(b.pin);
    const rules = this.rules(b.rules);
    const help = this.help(b.help);
    // checked after the slow part, so two at once can't both be "first"
    const first = !this.profiles.length;
    if (this.profiles.length >= 50) throw new HttpError(400, 'There are already 50 profiles.');
    const p: Stored = {
      id: newId(),
      name: this.clean(b.name),
      color: /^#[0-9a-f]{6}$/i.test(String(b.color)) ? String(b.color) : '#5b7a8c',
      ...(pin ? { pin } : {}),
      ...(rules ? { rules } : {}),
      ...(help ? { help } : {}),
      ...(first ? { host: true } : {}),
    };
    this.profiles.push(p);
    await this.save('profiles');
    return this.list().find((x) => x.id === p.id)!;
  }
  async update(id: string, b: Record<string, unknown>, me: Profile) {
    const p = this.profiles.find((x) => x.id === id);
    if (!p) throw new HttpError(404, 'No such profile.');
    if (b.host !== undefined || b.runs !== undefined) {
      if (!me.host) throw new HttpError(403, 'Only the host can do that.');
      if (b.host === false && p.host && this.profiles.filter((x) => x.host).length < 2)
        throw new HttpError(400, 'Someone has to look after the app. Make someone else a host first.');
      for (const k of ['host', 'runs'] as const)
        if (b[k] === true) p[k] = true;
        else if (b[k] === false) delete p[k];
    }
    if (b.toured !== undefined) {
      if (!Array.isArray(b.toured) || b.toured.some((x) => typeof x !== 'string' || !/^[a-z-]{1,40}$/.test(x)))
        throw new HttpError(400, 'Unknown request.');
      p.toured = [...new Set(b.toured as string[])].slice(0, 40);
    }
    if (b.name !== undefined) p.name = this.clean(b.name, id);
    if (b.rules !== undefined) {
      const rules = this.rules(b.rules);
      if (rules) p.rules = rules;
      else delete p.rules;
    }
    if (b.help !== undefined) p.help = this.help(b.help);
    if (b.pin !== undefined) {
      const pin = await this.hash(b.pin);
      if (pin) p.pin = pin;
      else delete p.pin;
      for (const [k, s] of Object.entries(this.sessions)) if (s.profile === id && me.id !== id) delete this.sessions[k];
      await this.save('sessions');
    }
    await this.save('profiles');
  }
  async remove(id: string, me: Profile) {
    if (me.id === id) throw new HttpError(400, 'You can’t remove the profile you’re using.');
    this.profiles = this.profiles.filter((p) => p.id !== id);
    for (const [k, s] of Object.entries(this.sessions)) if (s.profile === id) delete this.sessions[k];
    await this.save('sessions');
    await this.save('profiles');
  }
  async login(id: unknown, pin: unknown): Promise<string> {
    const p = this.profiles.find((x) => x.id === id);
    if (!p) throw new HttpError(404, 'No such profile.');
    if (p.pin) {
      const t = this.tries.get(p.id);
      if (t && t.n >= 5 && t.until > Date.now())
        throw new HttpError(
          429,
          `Too many wrong PINs. Try again in ${Math.ceil((t.until - Date.now()) / 1000)} seconds.`,
        );
      // counted before checking, so guesses sent all at once are limited too
      const n = (t?.n ?? 0) + 1;
      this.tries.set(p.id, { n, until: Date.now() + Math.min(900, 30 * 2 ** Math.max(0, n - 5)) * 1000 });
      const got = await derive(String(pin ?? '').slice(0, 64), Buffer.from(p.pin.salt, 'hex'), 32);
      if (!timingSafeEqual(got, Buffer.from(p.pin.hash, 'hex'))) throw new HttpError(401, 'That PIN isn’t right.');
      this.tries.delete(p.id);
    }
    return this.session(p.id);
  }
  async session(profile: string): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    for (const [k, s] of Object.entries(this.sessions)) if (s.until < Date.now()) delete this.sessions[k];
    this.sessions[sha(token)] = { profile, until: Date.now() + DAYS * 864e5 };
    await this.save('sessions');
    return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}`;
  }
  async logout(req: IncomingMessage) {
    const token = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
    if (token) {
      delete this.sessions[sha(token)];
      await this.save('sessions');
    }
    return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
  }
}
