/** Keeps what is on the table screen and the scenes the DM has prepared. */
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Seen } from '../shared/encounter.ts';
import { EFFECTS, EMPTY, LIMITS, MODES, MOODS, stageView, type Fx, type Scene, type Stage as State } from '../shared/stage.ts';
import type { Profile } from '../shared/types.ts';
import { HttpError } from './http.ts';
import { pictureType } from './pictures.ts';
import { newId, writeJson, type Store } from './store.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const words = (n: number) => z.string().trim().max(n);
const value = z.number().int().min(-1_000_000).max(1_000_000);
const sceneSchema = z.object({
  id, name: words(200).default(''), title: words(300).optional(), text: words(8000).optional(), image: id.optional(), fit: z.enum(['whole', 'fill']).optional(), rank: z.boolean().optional(), mood: z.enum(MOODS).optional(),
  lines: z.array(z.object({ id, name: words(200), value, max: z.number().int().min(1).max(1_000_000).optional(), hidden: z.boolean().optional() })).max(LIMITS.lines).optional(),
});
const stateSchema = z.object({ mode: z.enum(MODES), scene: id.optional(), mood: z.enum(MOODS), phones: z.boolean(), scenes: z.array(sceneSchema).max(LIMITS.scenes) });
const fxSchema = z.object({ kind: z.enum(EFFECTS), text: words(120).optional(), sides: z.number().int().min(2).max(1000).optional() });
interface World { party: () => Seen[]; tell: (event: 'stage' | 'fx', data: unknown, phones: boolean) => void }
const no = (status: number, text: string) => new HttpError(status, text);

export class Stage {
  private s: State = structuredClone(EMPTY);
  private file: string; private dir: string; private store: Store; private w: World;
  constructor(store: Store, data: string, w: World) {
    this.store = store; this.w = w; this.file = path.join(data, 'stage.json'); this.dir = path.join(data, 'scenes');
    fs.mkdirSync(this.dir, { recursive: true });
    try {
      const r = stateSchema.safeParse({ ...EMPTY, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) });
      if (r.success) this.s = r.data; else throw new Error('not valid');
      // pictures that were added but never saved with a scene
      for (const f of fs.readdirSync(this.dir)) if (!this.s.scenes.some((x) => x.image === f) && Date.now() - fs.statSync(path.join(this.dir, f)).mtimeMs > 864e5) fs.rmSync(path.join(this.dir, f), { force: true });
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') store.problems.push('stage.json couldn’t be read, so the table screen’s scenes start empty.'); }
  }
  private change(f: (s: State) => State) {
    return this.store.lock('stage', async () => {
      const was = this.s;
      const next = f(was);
      await writeJson(this.file, next);
      this.s = next;
      this.w.tell('stage', {}, was.phones || next.phones);
      for (const x of was.scenes) if (x.image && !next.scenes.some((y) => y.image === x.image)) await fsp.rm(path.join(this.dir, x.image), { force: true });
    });
  }
  /** Someone's hit points changed while the party is on the screen. */
  partyChanged() { if (this.s.mode === 'party') this.w.tell('stage', {}, this.s.phones); }
  view(me?: Profile) {
    const v = stageView(this.s, this.w.party);
    if (me?.role === 'dm') return { ...v, all: this.s };
    // a player's phone hears nothing of it unless the DM wants that
    return me && !v.phones ? { mode: 'auto' as const, mood: 'none' as const, phones: false } : v;
  }
  async addPicture(b: Buffer) { if (!pictureType(b)) throw no(400, 'That isn’t a picture this app can use.'); const x = newId(); await fsp.writeFile(path.join(this.dir, x), b); return { id: x }; }
  /** Only the picture that is on the screen, except for a DM. */
  async picture(x: string, me: Profile | null) {
    const ok = me?.role === 'dm' ? this.s.scenes.some((s) => s.image === x) : this.view(me ?? undefined).scene?.image === x;
    if (!ok) throw no(404, 'That picture isn’t on the screen.');
    try { const body = await fsp.readFile(path.join(this.dir, x)); return { body, type: pictureType(body) }; } catch { throw no(404, 'That picture is no longer here.'); }
  }
  async handle(me: Profile, b: any) {
    if (me.role !== 'dm') throw no(403, 'Only a DM can do that.');
    const scene = (x: unknown): Scene => { const s = this.s.scenes.find((y) => y.id === x); if (!s) throw no(404, 'That scene was deleted.'); return s; };
    const line = (x: unknown, f: (l: NonNullable<Scene['lines']>[number]) => NonNullable<Scene['lines']>[number]) => this.change((s) => ({ ...s, scenes: s.scenes.map((y) => (y.id === b.id ? { ...y, lines: y.lines?.map((l) => (l.id === x ? f(l) : l)) } : y)) }));
    switch (b.do) {
      case 'show': {
        const mode = MODES.find((x) => x === b.mode);
        if (!mode) throw no(400, 'Unknown view.');
        if (mode === 'scene') scene(b.scene);
        await this.change((s) => ({ ...s, mode, scene: mode === 'scene' ? String(b.scene) : undefined }));
        break;
      }
      case 'mood': { const mood = MOODS.find((x) => x === b.mood); if (!mood) throw no(400, 'Unknown weather.'); await this.change((s) => ({ ...s, mood })); break; }
      case 'phones': await this.change((s) => ({ ...s, phones: !!b.on })); break;
      case 'save': {
        const r = sceneSchema.safeParse({ ...b.scene, id: b.scene?.id || newId(), lines: Array.isArray(b.scene?.lines) ? b.scene.lines.map((l: any) => ({ ...l, id: l?.id || newId() })) : undefined });
        if (!r.success) throw no(400, `That scene can’t be saved. ${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}`);
        const x = r.data;
        if (!x.title && !x.text && !x.image && !x.lines?.length) throw no(400, 'Give it a title, some text, a picture or a score first.');
        if (x.image && !fs.existsSync(path.join(this.dir, x.image))) throw no(400, 'Add the picture again.');
        const had = this.s.scenes.some((y) => y.id === x.id);
        if (!had && this.s.scenes.length >= LIMITS.scenes) throw no(400, 'That’s the most scenes there can be. Delete some first.');
        const next = { ...x, name: x.name || x.title || x.text?.slice(0, 40) || 'Scene' };
        await this.change((s) => ({ ...s, scenes: had ? s.scenes.map((y) => (y.id === x.id ? next : y)) : [...s.scenes, next], ...(b.show ? { mode: 'scene' as const, scene: x.id } : {}) }));
        break;
      }
      case 'delete': scene(b.id); await this.change((s) => ({ ...s, scenes: s.scenes.filter((y) => y.id !== b.id), ...(s.scene === b.id ? { mode: 'auto' as const, scene: undefined } : {}) })); break;
      case 'score': { scene(b.id); const n = Math.trunc(Number(b.by)); if (!Number.isFinite(n)) throw no(400, 'Enter a number.'); await line(b.line, (l) => ({ ...l, value: Math.max(l.max ? 0 : -1_000_000, Math.min(l.max ?? 1_000_000, l.value + n)) })); break; }
      case 'hide': scene(b.id); await line(b.line, (l) => ({ ...l, hidden: b.on ? true : undefined })); break;
      case 'fx': {
        const r = fxSchema.safeParse(b.fx);
        if (!r.success) throw no(400, 'Unknown effect.');
        const f: Fx = r.data;
        if (f.kind === 'words' && !f.text) throw no(400, 'Write the words first.');
        if (f.kind === 'die') { f.sides ??= 20; f.result = randomInt(1, f.sides + 1); }
        this.w.tell('fx', f, this.s.phones);
        return { ...this.view(me), fx: f };
      }
      case 'pick': {
        const l = scene(b.id).lines?.filter((x) => !x.hidden) ?? [];
        if (!l.length) throw no(400, 'There is nobody to pick from.');
        const f: Fx = { kind: 'words', text: l[randomInt(l.length)].name };
        this.w.tell('fx', f, this.s.phones);
        return { ...this.view(me), fx: f };
      }
      default: throw no(400, 'Unknown request.');
    }
    return this.view(me);
  }
}
