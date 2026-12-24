/** The DM's table: fights, the party, what players see, and telling every open screen when something changed. */
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import * as K from '../shared/combat.ts';
import { act, checksOf, howHard, newEncounter, personOf, playerView, SETTINGS, type CharChange, type Encounter, type Op, type Person, type Suggestion, type TableSettings, type World } from '../shared/encounter.ts';
import { compute } from '../shared/engine.ts';
import { mergeCharacters } from '../shared/merge.ts';
import { checkEncounter, checkOp, settingsSchema } from '../shared/schema.ts';
import { EDITIONS, type Character, type Profile } from '../shared/types.ts';
import { HttpError } from './http.ts';
import { newId, writeJson, type Store } from './store.ts';

interface Saved { settings: TableSettings; /** the fight players see */ shown: string | null; token: string; /** characters who aren't at the table */ away: string[] }
interface Step { was: Encounter; chars: { before: Character; after: Character }[]; what: string }
interface Listener { res: ServerResponse; me: Profile | null }

const d = (sides: number) => randomInt(1, sides + 1);
const NAMES: Partial<Record<Op['do'], string>> = { hp: 'hit points', next: 'next turn', previous: 'previous turn', tag: 'condition', untag: 'condition', uncondition: 'condition', remove: 'removal', clean: 'clearing the fallen', clear: 'clearing', start: 'starting the fight', end: 'ending the fight', initiative: 'initiative', 'roll-initiative': 'initiative' };

export class Table {
  private saved: Saved;
  private suggestions = new Map<string, Suggestion[]>();
  private past = new Map<string, Step[]>();
  private listeners = new Set<Listener>();
  private people = new Map<string, { rev: number; tag: string; p: Person }>();
  private store: Store;
  private file: string;

  constructor(store: Store, dir: string) {
    this.store = store;
    this.file = path.join(dir, 'table.json');
    let have: Partial<Saved> = {};
    try { have = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') store.problems.push('table.json couldn’t be read, so the table’s settings are back to normal.'); }
    const s = settingsSchema.safeParse({ ...SETTINGS, ...have.settings });
    this.saved = { settings: s.success ? s.data : SETTINGS, shown: typeof have.shown === 'string' ? have.shown : null, token: typeof have.token === 'string' ? have.token : '', away: Array.isArray(have.away) ? have.away.filter((x) => typeof x === 'string') : [] };
    store.onCharacter = (c) => { this.tell('character', { id: c.id, rev: c.rev }, (l) => l.me?.role === 'dm' || l.me?.id === c.ownerId); if (this.shown()?.combatants.some((x) => x.character === c.id)) this.tell('table'); };
  }
  private save() { return this.store.lock('table', () => writeJson(this.file, this.saved)); }
  private shown() { return this.saved.shown ? this.store.encounters.get(this.saved.shown) : undefined; }

  // ---- open screens
  listen(res: ServerResponse, me: Profile | null) {
    const l = { res, me };
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\nevent: hello\ndata: {}\n\n');
    const beat = setInterval(() => res.write(': still here\n\n'), 20_000);
    this.listeners.add(l);
    res.on('close', () => { clearInterval(beat); this.listeners.delete(l); });
  }
  private tell(event: string, data: unknown = {}, who: (l: Listener) => boolean = () => true) { for (const l of this.listeners) if (who(l)) l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
  private changed(e: Encounter) { this.tell('fight', { id: e.id }, (l) => l.me?.role === 'dm'); if (this.saved.shown === e.id) this.tell('table'); }

  checkToken(t: string | undefined) { if (!this.saved.token || t !== this.saved.token) throw new HttpError(404, 'This link no longer works. Ask the DM for the current one.'); }

  // ---- people
  person(id: string): Person | undefined {
    const c = this.store.characters.get(id);
    if (!c) return undefined;
    const k = this.store.content(c.edition);
    const hit = this.people.get(id);
    if (hit && hit.rev === c.rev && hit.tag === k.tag) return hit.p;
    let p: Person;
    try { p = personOf(c, compute(c, k.content)); } catch { return undefined; }
    this.people.set(id, { rev: c.rev, tag: k.tag, p });
    return p;
  }
  private world(ids: string[]): World { const people: Record<string, Person> = {}; for (const id of ids) { const p = this.person(id); if (p) people[id] = p; } return { people, settings: this.saved.settings, id: newId, d, now: Date.now }; }
  private cast(e: Encounter) { return this.world(e.combatants.flatMap((c) => c.character ?? [])).people; }
  private changePerson(id: string, f: CharChange) { return this.store.changeCharacter(id, (c) => f(c, compute(c, this.store.content(c.edition).content))); }

  view(me?: Profile) { const e = this.shown(); return e ? { ...playerView(e, this.cast(e), this.saved.settings, me?.id, this.suggestions.get(e.id)), now: Date.now() } : null; }
  private full(id: string, notes: string[] = []) {
    const e = this.fight(id);
    const people = this.cast(e);
    return { e: { ...e, checks: checksOf(e, people) }, people, hard: howHard(e, people), suggestions: this.suggestions.get(id) ?? [], undo: this.past.get(id)?.at(-1)?.what ?? null, shown: this.saved.shown === id, settings: this.saved.settings, notes, now: Date.now() };
  }
  private fight(id: string): Encounter { const e = this.store.encounters.get(id); if (!e) throw new HttpError(404, 'That encounter doesn’t exist.'); return e; }

  /** Applies one change to a fight and to the characters in it. */
  run(id: string, op: Op, guard?: (e: Encounter) => void): Promise<string[]> {
    return this.store.lock(`f/${id}`, async () => {
      const was = this.fight(id);
      guard?.(was);
      const w = this.world([...was.combatants.flatMap((c) => c.character ?? []), ...(op.do === 'add-characters' ? op.ids : []), ...(op.do === 'add-from' ? op.combatants.flatMap((c) => c.character ?? []) : [])]);
      const out = act({ ...was, checks: checksOf(was, w.people) }, op, w);
      if (out.e.combatants.length > 300) throw new HttpError(400, 'An encounter can hold 300 combatants.');
      const next = await this.store.putEncounter(out.e);
      const chars: Step['chars'] = [];
      for (const x of out.chars) { const r = await this.changePerson(x.id, x.f); if (r) chars.push(r); }
      if (op.do !== 'about' && op.do !== 'say') this.past.set(id, [...(this.past.get(id) ?? []), { was, chars, what: NAMES[op.do] ?? 'last change' }].slice(-40));
      if (op.do === 'start' && next.running && this.saved.shown !== id) { this.saved.shown = id; await this.save(); }
      if (!next.running) this.suggestions.delete(id);
      this.changed(next);
      return out.notes;
    });
  }
  private undo(id: string) {
    return this.store.lock(`f/${id}`, async () => {
      const now = this.fight(id);
      const step = this.past.get(id)?.pop();
      if (!step) throw new HttpError(400, 'There is nothing to undo.');
      const next = await this.store.putEncounter({ ...step.was, rev: now.rev, name: now.name, folder: now.folder, notes: now.notes, turnAt: step.was.running ? Date.now() : undefined });
      const stuck: string[] = [];
      // take back only what this step did, whatever the player has changed since
      for (const x of [...step.chars].reverse()) await this.changePerson(x.after.id, (c, s) => { const back = mergeCharacters(x.after, x.before, c, s.hp.value); if (!back) stuck.push(c.name); return back ?? c; });
      this.changed(next);
      return stuck.map((n) => `${n} has changed since, so check their sheet.`);
    });
  }

  async handle(me: Profile, m: string, parts: string[], b: any): Promise<unknown> {
    const [a, id, sub, subId] = parts;
    const dm = me.role === 'dm';
    if (a === 'table' && !id && m === 'GET') return this.view(me);
    if (a === 'table' && !id && m === 'POST') return this.player(me, b);
    if (!dm) throw new HttpError(403, 'Only a DM can do that.');

    if (a === 'table' && id === 'settings') {
      if (m === 'GET') return { settings: this.saved.settings, token: this.saved.token, shown: this.saved.shown };
      if (m === 'PUT') { const r = settingsSchema.safeParse({ ...this.saved.settings, ...b }); if (!r.success) throw new HttpError(400, 'Unknown setting.'); this.saved.settings = r.data; await this.save(); this.tell('table'); return { settings: r.data }; }
    }
    if (a === 'table' && id === 'link' && m === 'POST') { if (b.off || b.renew || !this.saved.token) this.saved.token = b.off ? '' : newId() + newId(); await this.save(); if (b.off || b.renew) for (const l of this.listeners) if (!l.me) l.res.end(); return { token: this.saved.token }; }
    if (a === 'table' && id === 'show' && m === 'POST') { if (b.id) this.fight(String(b.id)); this.saved.shown = b.id ? String(b.id) : null; await this.save(); this.tell('table'); this.tell('fight', {}, (l) => l.me?.role === 'dm'); return { shown: this.saved.shown }; }

    if (a === 'party') {
      if (m === 'GET') return { people: [...this.store.characters.values()].filter((c) => c.build.done).flatMap((c) => this.person(c.id) ?? []), away: this.saved.away };
      if (id === 'away' && m === 'PUT') { this.saved.away = (Array.isArray(b.away) ? b.away : []).filter((x: unknown) => typeof x === 'string' && this.store.characters.has(x)); await this.save(); this.tell('party', {}, (l) => l.me?.role === 'dm'); return { away: this.saved.away }; }
      if (id === 'do' && m === 'POST') return this.party(b);
    }
    if (a === 'fights') {
      if (!id && m === 'GET') return [...this.store.encounters.values()].map((e) => { const people = this.cast(e); return { id: e.id, name: e.name, folder: e.folder, edition: e.edition, updated: e.updated, running: e.running, round: e.round, shown: this.saved.shown === e.id, hard: howHard(e, people).word, who: [...e.combatants.reduce((n, c) => { const k = c.character ? people[c.character]?.name ?? c.name : c.name; return n.set(k, (n.get(k) ?? 0) + 1); }, new Map<string, number>())].map(([k, n]) => (n > 1 ? `${n} × ${k}` : k)) }; });
      if (!id && m === 'POST') {
        if (!EDITIONS.includes(b.edition) && !b.encounter && !b.copy) throw new HttpError(400, 'Choose an edition: 2014 or 2024.');
        const nid = newId();
        const from = b.copy ? this.fight(String(b.copy)) : b.encounter ? checkEncounter(b.encounter) : undefined;
        const at = new Date().toISOString();
        let e = from ? { ...from, id: nid, rev: 0, created: at, name: (b.copy ? `${from.name} (copy)` : from.name).slice(0, 200) } : newEncounter(nid, String(b.name ?? '').trim().slice(0, 200) || 'New encounter', b.edition);
        // a copy starts fresh. Resetting must not touch the characters, who may be in the middle of the original
        if (from) e = act({ ...e, running: false, active: null, turnAt: undefined, checks: [], combatants: b.encounter ? e.combatants.filter((c) => !c.character || this.store.characters.get(c.character)?.edition === e.edition) : e.combatants }, { do: 'reset' }, this.world([])).e;
        if (b.folder) e = { ...e, folder: String(b.folder).slice(0, 200) };
        await this.store.lock(`f/${nid}`, () => this.store.putEncounter(e));
        this.tell('fight', { id: nid }, (l) => l.me?.role === 'dm');
        return { id: nid };
      }
      this.fight(id);
      if (!sub && m === 'GET') return this.full(id);
      if (!sub && m === 'DELETE') {
        if (this.fight(id).running) await this.run(id, { do: 'end' });
        await this.store.lock(`f/${id}`, () => this.store.dropEncounter(id));
        this.past.delete(id); this.suggestions.delete(id);
        if (this.saved.shown === id) { this.saved.shown = null; await this.save(); this.tell('table'); }
        this.tell('fight', { id }, (l) => l.me?.role === 'dm');
        return { ok: true };
      }
      if (sub === 'do' && m === 'POST') return this.full(id, await this.run(id, checkOp(b)));
      if (sub === 'undo' && m === 'POST') return this.full(id, await this.undo(id));
      if (sub === 'suggestions' && m === 'POST') {
        const s = this.suggestions.get(id)?.find((x) => x.id === subId);
        if (!s) throw new HttpError(404, 'That suggestion was already answered.');
        this.suggestions.set(id, this.suggestions.get(id)!.filter((x) => x !== s));
        const amount = b.answer === 'half' ? Math.floor((s.amount ?? 0) / 2) : s.amount ?? 0;
        let notes: string[] = [];
        if (b.answer === 'full' || b.answer === 'half') notes = await this.run(id, s.kind === 'tag' ? { do: 'tag', ids: s.targets, text: s.text ?? '' } : { do: 'hp', ids: s.targets, kind: s.kind, amount, from: s.from });
        this.changed(this.fight(id));
        return this.full(id, notes);
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  /** What a player may do from their own device. */
  private async player(me: Profile, b: any): Promise<unknown> {
    const e = this.shown();
    if (!e) throw new HttpError(400, 'There is no fight at the table right now.');
    const target = e.combatants.find((c) => c.id === b.id);
    const own = (x = target) => { if (!x?.character || this.store.characters.get(x.character)?.ownerId !== me.id) throw new HttpError(403, 'That isn’t your character.'); return x; };
    if (b.do === 'initiative') { const c = own(); const n = Math.trunc(Number(b.value)); if (b.roll) await this.run(e.id, { do: 'roll-initiative', ids: [c.id] }); else { if (!Number.isFinite(n) || Math.abs(n) > 99) throw new HttpError(400, 'Enter a number.'); await this.run(e.id, { do: 'initiative', set: { [c.id]: n } }); } } else if (b.do === 'end-turn') {
      const c = own();
      await this.run(e.id, { do: 'next' }, (now) => { if (!now.running || now.active !== c.id) throw new HttpError(409, 'It’s no longer your turn.'); });
    } else if (b.do === 'check') {
      const k = e.checks.find((x) => x.id === b.check);
      if (!k) throw new HttpError(409, 'That was already answered.');
      const c = own(e.combatants.find((x) => x.id === k.who));
      let kept = !!b.kept;
      let said = '';
      if (b.roll) { const bonus = this.person(c.character!)?.saves.con ?? 0; const r = d(20); kept = r + bonus >= k.dc; said = `Rolled ${r} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)} = ${r + bonus} against DC ${k.dc}: ${kept ? 'you keep' : 'you lose'} ${k.spell}.`; }
      await this.run(e.id, { do: 'check', id: k.id, kept });
      return { view: this.view(me), said };
    } else if (b.do === 'suggest') {
      const v = this.view(me);
      if (!v?.suggest) throw new HttpError(403, 'The DM isn’t taking suggestions right now.');
      const targets = (Array.isArray(b.targets) ? b.targets : []).filter((t: unknown) => v.combatants.some((c) => c.id === t));
      const amount = Math.trunc(Number(b.amount));
      const kind = b.kind === 'tag' ? 'tag' : b.kind === 'heal' ? 'heal' : 'damage';
      const text = String(b.text ?? '').trim().slice(0, 200);
      if (!targets.length || (kind === 'tag' ? !text : !(amount > 0 && amount < 10_000))) throw new HttpError(400, 'Choose a target, and an amount or a condition.');
      const have = this.suggestions.get(e.id) ?? [];
      if (have.filter((x) => x.by === me.id).length >= 10) throw new HttpError(429, 'The DM still has ten of your suggestions to answer.');
      this.suggestions.set(e.id, [...have, { id: newId(), from: me.name, by: me.id, targets, kind, ...(kind === 'tag' ? { text } : { amount }) }]);
      this.changed(e);
    } else throw new HttpError(400, 'Unknown request.');
    return { view: this.view(me) };
  }

  /** The same change to one or more characters, in or out of a fight. */
  private async party(b: any) {
    const n = Math.max(0, Math.min(10_000, Math.trunc(Number(b.amount) || 0)));
    const cond = K.CONDITIONS.find((x) => x === b.condition);
    const notes: string[] = [];
    const f: CharChange | undefined = b.do === 'damage' ? (c, s) => { const r = K.damage(c, s, n); if (r.concentration) notes.push(`${c.name}: Constitution save DC ${r.concentration} to keep ${c.play.concentration?.name}.`); else if (r.note) notes.push(`${c.name}: ${r.note}`); return r.c; }
      : b.do === 'heal' ? (c, s) => K.heal(c, s, n) : b.do === 'temp' ? (c) => K.gainTemp(c, n) : b.do === 'short' ? K.shortRest : b.do === 'long' ? K.longRest : b.do === 'inspiration' ? (c) => ({ ...c, play: { ...c.play, inspiration: !!b.on } })
        : b.do === 'condition' && cond ? (c) => (c.play.conditions.includes(cond) === !!b.on ? c : K.toggleCondition(c, cond)) : b.do === 'exhaustion' ? (c) => ({ ...c, play: { ...c.play, exhaustion: Math.max(0, Math.min(6, c.play.exhaustion + (b.by > 0 ? 1 : -1))) } }) : undefined;
    if (!f || !Array.isArray(b.ids)) throw new HttpError(400, 'Unknown request.');
    for (const id of b.ids.slice(0, 200)) await this.changePerson(String(id), f);
    return { notes };
  }
}
