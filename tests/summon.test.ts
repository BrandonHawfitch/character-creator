/** Spells that bring creatures: their numbers, their place in a fight, and how they leave it. */
import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { relink } from '../shared/connect.ts';
import { mergeCharacters } from '../shared/merge.ts';
import { readPower } from '../shared/monsters.ts';
import { checkCharacter } from '../shared/schema.ts';
import { bodyOf, called, eligible, picksAt, reach, spiritOf, summonsOf } from '../shared/summon.ts';
import type { Character, Content, Spell } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24, make } from './helpers.ts';

/** Written the way spell pages on the web have it. */
const golem: Spell = {
  id: 'call-kiln-guard',
  name: 'Call Kiln Guard',
  level: 4,
  school: 'Conjuration',
  classes: ['wizard'],
  time: '1 action',
  range: '90 feet',
  components: 'V, S',
  duration: 'Concentration, up to 1 hour',
  concentration: true,
  text: 'You call a guard of clay. When you cast the spell, choose a material: Brick, Glass, or Slag. It obeys you.',
  higher: `Use the higher level in the stat block.

Kiln Spirit
Medium construct
Armor Class: 13 + the level of the spell (natural armor)
Hit Points: 40 + 15 for each spell level above 4th
Speed: 30 ft., fly 20 ft. (Glass only)
STR | DEX | CON | INT | WIS | CHA
18 (+4) | 10 (+0) | 18 (+4) | 14 (+2) | 11 (+0) | 5 (-3)
Damage Resistances: poison
Senses: darkvision 60 ft., passive Perception 10
Languages: understands the languages you speak
Proficiency Bonus: equals your bonus
Glowing Skin (Slag Only). Whoever touches it takes 1d10 fire damage.
Heavy Air (Brick Only). A creature that starts its turn beside it makes a Wisdom saving throw against your spell save DC.
Actions
Multiattack. The guard makes a number of attacks equal to half this spell’s level (rounded down).
Slam. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d8 + 4 + the spell’s level bludgeoning damage.`,
};
const own: Content = { ...c14, spells: { ...c14.spells, [golem.id]: golem } };
const by = { attack: 9, dc: 17, mod: 5, prof: 4, hp: 80 };
const wiz = (o: Partial<Character> = {}) => ({
  ...make('2014', 'wizard', 9, [8, 14, 14, 18, 12, 10], { done: true } as never, { name: 'Wiz', ...o }),
  id: 'wiz',
});

describe('what a spell brings', () => {
  it('reads the stat block in its text, with the caster’s numbers and the slot’s level', () => {
    expect(spiritOf(golem)).toMatchObject({ name: 'Kiln Spirit', kinds: ['Brick', 'Glass', 'Slag'] });
    const m = bodyOf(golem, { slot: 5, kind: 'Brick', with: by }, own)!;
    expect(m).toMatchObject({ name: 'Kiln Spirit (Brick)', ac: 18, hp: 55, speed: '30 ft.', prof: 4 });
    expect(m.actions![0].text).toContain('makes 2 attacks');
    expect(readPower(m.actions![1])).toMatchObject({
      attack: 9,
      damage: [{ dice: '1d8 + 9', type: 'bludgeoning' }],
    });
    expect(m.traits!.map((t) => t.name)).toEqual(['Heavy Air']);
    expect(readPower(m.traits![0])).toMatchObject({ save: 'wis', dc: 17 });
    const glass = bodyOf(golem, { slot: 4, kind: 'Glass', with: by }, own)!;
    expect([glass.ac, glass.hp, glass.speed, glass.traits?.length ?? 0]).toEqual([17, 40, '30 ft., fly 20 ft.', 0]);
  });
  it('reads those of the 2024 rules', () => {
    const steed = c24.spells['find-steed'];
    expect(summonsOf(steed)).toEqual({ stays: true, one: true });
    const m = bodyOf(steed, { slot: 4, kind: 'Fey', with: by }, c24)!;
    expect(m).toMatchObject({ type: 'fey', ac: 14, hp: 45 });
    expect(m.speed).toMatch(/fly 60 ft/i);
    expect(bodyOf(steed, { slot: 2, kind: 'Fey', with: by }, c24)!.speed).toBe('60 ft.');
    expect(bodyOf(c24.spells['summon-dragon'], { slot: 6, with: by }, c24)).toMatchObject({ ac: 20, hp: 60 });
  });
  it('offers more and stronger creatures with higher slots', () => {
    const sp = c14.spells['conjure-animals'];
    const s = summonsOf(sp)!;
    expect(s.from!.map((p) => reach(p, sp, 5).n)).toEqual([2, 4, 8, 16]);
    const wolves = eligible(s.from![3], sp, 3, Object.values(c14.monsters));
    expect(wolves.every((m) => m.type.startsWith('beast') && m.cr <= 0.25)).toBe(true);
    const el = c14.spells['conjure-elemental'];
    expect(reach(summonsOf(el)!.from![0], el, 7)).toEqual({ n: 1, cr: 7 });
    const undead = c14.spells['create-undead'];
    expect(picksAt(summonsOf(undead)!, 6)).toHaveLength(1);
    expect(picksAt(summonsOf(undead)!, 9)).toHaveLength(4);
  });
  it('knows a working creature for every choice of every spell in the rules', () => {
    for (const c of [c14, c24])
      for (const sp of Object.values(c.spells)) {
        const s = summonsOf(sp);
        if (!s) continue;
        for (let slot = sp.level; slot <= 9; slot++) {
          if (!s.from) {
            for (const kind of spiritOf(sp)!.kinds.length ? spiritOf(sp)!.kinds : [undefined]) {
              const m = bodyOf(sp, { slot, kind, with: by }, c)!;
              expect(m.hp, sp.name).toBeGreaterThan(5);
              expect(JSON.stringify(m), `${sp.name} ${slot}`).not.toMatch(
                /spell’s level|spell attack modifier|\bonly\)/i,
              );
            }
            continue;
          }
          expect(picksAt(s, slot).length, sp.name).toBeGreaterThan(0);
          for (const { p, i } of picksAt(s, slot)) {
            const list = eligible(p, sp, slot, Object.values(c.monsters));
            expect(list.length, `${sp.name} ${i}`).toBeGreaterThanOrEqual(p.of?.length ?? 1);
            for (const m of list) {
              const b = bodyOf(sp, { slot, from: i, monster: m.id, with: by }, c)!;
              expect(b.hp, sp.name).toBeGreaterThan(0);
              expect(JSON.stringify(b), sp.name).not.toMatch(/for each spell slot|your spell/i);
            }
          }
        }
      }
  });
});

describe('on the caster’s sheet', () => {
  const s = compute(wiz(), own);
  const cast = (c: Character, sp: Spell, id: string, o: object = {}) =>
    K.cast(c, s, sp, { slot: sp.level, summon: called(sp, { id, slot: sp.level, ...o }, by) });
  const has = (c: Character) => (c.play.summons ?? []).map((x) => x.id);
  it('is there as long as the spell holds', () => {
    const c = cast(wiz(), golem, 'a');
    expect(checkCharacter(c).play.summons).toMatchObject([{ id: 'a', name: 'Kiln Spirit (Brick)', held: true, n: 1 }]);
    expect(has(K.dropConcentration(c))).toEqual([]);
    expect(has(K.toggleCondition(c, 'Unconscious'))).toEqual([]);
    expect(has(cast(c, golem, 'b'))).toEqual(['b']);
    expect(has(K.longRest(c, s))).toEqual([]);
    expect(has(K.damage(c, s, 500).c)).toEqual([]);
    // sending it away ends the concentration that held it
    expect(K.dismiss(c, 'a').play).toMatchObject({ concentration: null, summons: [] });
  });
  it('keeps what stays, and only one familiar', () => {
    const owl = { from: 0, monster: { id: 'owl', name: 'Owl' } };
    let c = cast(wiz(), c14.spells['find-familiar'], 'owl1', owl);
    c = cast(c, golem, 'g');
    c = cast(c, c14.spells['unseen-servant'], 'u');
    expect(has(K.shortRest(c, s))).toEqual(['owl1', 'g']);
    expect(has(K.longRest(c, s))).toEqual(['owl1']);
    expect(has(cast(c, c14.spells['find-familiar'], 'owl2', owl))).toEqual(['g', 'u', 'owl2']);
  });
  it('turns an elemental loose when concentration breaks, but not when it is ended', () => {
    const c = cast(wiz(), c14.spells['conjure-elemental'], 'e', {
      from: 0,
      monster: { id: 'fire-elemental', name: 'F' },
    });
    expect(has(K.dropConcentration(c))).toEqual([]);
    expect(K.dropConcentration(c, 'Lost').play.summons).toMatchObject([{ id: 'e', loose: true }]);
  });
  it('counts a group down one by one', () => {
    const c = cast(wiz(), c14.spells['conjure-animals'], 'w', { from: 2, monster: { id: 'ape', name: 'Ape' } });
    let x = c;
    for (let i = 0; i < 3; i++) x = K.summonFell(x, 'w');
    expect(x.play.summons).toMatchObject([{ n: 4, lost: 3 }]);
    expect(x.play.concentration).not.toBeNull();
    x = K.summonFell(x, 'w');
    expect(x.play).toMatchObject({ summons: [], concentration: null });
  });
  it('survives changes from two places, and entries that got another id', () => {
    const c = cast(wiz(), golem, 'a');
    const one = K.dismiss(cast(c, c14.spells['unseen-servant'], 'u'), 'a');
    const other = { ...c, name: 'Wizard' };
    const both = mergeCharacters(c, one, other, 40)!;
    expect([both.name, has(both)]).toEqual(['Wizard', ['u']]);
    const { [golem.id]: _, ...rest } = own.spells;
    const later = { ...own, spells: { ...rest, kiln: { ...golem, id: 'kiln' } } };
    const moved = relink(c, own, later);
    expect(moved.play.summons![0].spell).toBe('kiln');
  });
});

describe('at the table', () => {
  const app = testApp('summon');
  const { call, join } = app;
  it('goes from the player’s spell to the DM’s prompt to a creature the player runs', async () => {
    const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    const [ann, ben] = [await join('Ann'), await join('Ben')];
    const add = await call('POST', 'packs', { ...pack(), spells: [golem] }, dm);
    expect(add.status, JSON.stringify(add.body)).toBe(200);
    const mk = async (who: { cookie: string }, name: string) =>
      (await call('POST', 'characters', { ...wiz({ name }), id: 'new' }, who.cookie)).body as Character;
    let mira = await mk(ann, 'Mira');
    const rook = await mk(ben, 'Rook');
    const sheet = () => compute(mira, own);
    const save = async (c: Character) => {
      const r = await call('PUT', `characters/${c.id}`, c, ann.cookie);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      mira = r.body;
    };
    const fresh = async () => {
      mira = (await call('GET', `characters/${mira.id}`, undefined, ann.cookie)).body;
      return mira.play;
    };
    const id = (await call('POST', 'fights', { edition: '2014', name: 'Yard' }, dm)).body.id;
    const act = async (op: object) => {
      const r = await call('POST', `fights/${id}/do`, op, dm);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };
    const look = async () => (await call('GET', `fights/${id}`, undefined, dm)).body;
    const answer = (b: object) => call('POST', `fights/${id}/call`, { character: mira.id, ...b }, dm);
    /** what the server does by itself comes a moment later */
    const until = async (f: () => Promise<boolean>) => {
      for (let i = 0; i < 100; i++) {
        if (await f()) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('It never happened.');
    };
    await act({ do: 'add-characters', ids: [mira.id, rook.id] });
    await act({ do: 'map', map: { m: 'new', cols: 12, rows: 12 } });
    const at = (n: string, l: any[]) => l.find((c) => c.name === n || c.character === n);
    let e = (await look()).e;
    await act({ do: 'map', map: { m: 'place', at: { [at(mira.id, e.combatants).id]: [5, 5] } } });
    await call('POST', 'table/show', { id }, dm);
    const [m, r] = [at(mira.id, e.combatants).id, at(rook.id, e.combatants).id];
    await act({ do: 'start', rolls: { [m]: 15, [r]: 10 } });
    await fresh();

    await save(
      K.cast(mira, sheet(), golem, { slot: 5, summon: called(golem, { id: 'k1', slot: 5, kind: 'Slag' }, by) }),
    );
    expect((await look()).calls).toMatchObject([{ caster: 'Mira', spell: 'Call Kiln Guard', x: { id: 'k1' } }]);
    const mine = async () => (await call('GET', `characters/${mira.id}/summons`, undefined, ann.cookie)).body;
    expect(await mine()).toMatchObject([{ id: 'k1', asked: true, placed: false, block: { ac: 18 } }]);
    // only the DM answers
    expect((await call('POST', `fights/${id}/call`, { character: mira.id, call: 'k1' }, ann.cookie)).status).toBe(403);

    // left out, and then added after all
    let full = (await answer({ call: 'k1', no: true })).body;
    expect(full.calls).toMatchObject([{ passed: true }]);
    full = (await answer({ call: 'k1' })).body;
    expect(full.calls).toEqual([]);
    e = full.e;
    expect(e.combatants.map((c: any) => c.character ?? c.name)).toEqual([mira.id, 'Kiln Spirit (Slag)', rook.id]);
    const k = e.combatants[1];
    expect(k).toMatchObject({ initiative: 15, side: 'ally', players: [ann.id], hp: 55, block: { ac: 18 } });
    const [p, q] = [e.map.tokens[k.id], e.map.tokens[m]];
    expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBe(1);
    expect((await answer({ call: 'k1' })).status).toBe(409);

    // the player runs it, on its own turn right after theirs; others can't
    const seen = async (w: { cookie: string }) =>
      at('Kiln Spirit (Slag)', (await call('GET', 'table', undefined, w.cookie)).body.combatants);
    expect(await seen(ann)).toMatchObject({ mine: true, hp: '55/55' });
    expect(await seen(ben)).not.toHaveProperty('block');
    await act({ do: 'next' });
    expect((await look()).e.active).toBe(k.id);
    const step = { do: 'map', map: { m: 'step', id: k.id, dx: 1, dy: 0, from: [p.x, p.y] } };
    expect((await call('POST', 'table', step, ben.cookie)).status).toBe(403);
    expect((await call('POST', 'table', { do: 'end-turn', id: k.id }, ann.cookie)).status).toBe(200);
    expect((await look()).e.active).toBe(r);

    // a new initiative for the caster takes it along
    e = (await act({ do: 'initiative', set: { [m]: 3 } })).e;
    expect(e.combatants.map((c: any) => c.initiative)).toEqual([10, 3, 3]);

    // at 0 hit points it is gone, and so is the spell; undo brings back both
    e = (await act({ do: 'hp', ids: [k.id], kind: 'damage', amount: 99 })).e;
    expect(e.combatants).toHaveLength(2);
    expect(await fresh()).toMatchObject({ summons: [], concentration: null });
    e = (await call('POST', `fights/${id}/undo`, {}, dm)).body.e;
    expect(at('Kiln Spirit (Slag)', e.combatants)).toMatchObject({ hp: 55 });
    expect(await fresh()).toMatchObject({ summons: [{ id: 'k1' }], concentration: { spell: golem.id } });

    // hurt here, it is hurt in the next encounter too
    await act({ do: 'hp', ids: [k.id], kind: 'damage', amount: 20 });
    const two = (await call('POST', 'fights', { edition: '2014', name: 'Road' }, dm)).body.id;
    await call('POST', `fights/${two}/do`, { do: 'add-characters', ids: [mira.id] }, dm);
    const there = (await call('POST', `fights/${two}/call`, { character: mira.id, call: 'k1' }, dm)).body;
    expect(at('Kiln Spirit (Slag)', there.e.combatants)).toMatchObject({ hp: 35, max: 55 });
    // a copy of an encounter doesn't copy what somebody called
    const copy = (await call('POST', 'fights', { copy: id }, dm)).body.id;
    expect((await call('GET', `fights/${copy}`, undefined, dm)).body.e.combatants).toHaveLength(2);

    // the player lets go of the spell, and it leaves both
    await save(K.dropConcentration(mira));
    await until(async () => (await look()).e.combatants.length === 2);
    await until(async () => (await call('GET', `fights/${two}`, undefined, dm)).body.e.combatants.length === 1);
    expect((await look()).calls).toEqual([]);

    // the DM chooses, because the player left it open; losing concentration lets it loose
    const el = c14.spells['conjure-elemental'];
    await save(K.cast(mira, sheet(), el, { slot: 5, free: true, summon: called(el, { id: 'k2', slot: 5 }, by) }));
    expect((await look()).calls).toMatchObject([{ open: true }]);
    expect((await answer({ call: 'k2' })).status).toBe(400);
    e = (await answer({ call: 'k2', monster: 'earth-elemental', from: 0 })).body.e;
    const x = at('Earth Elemental', e.combatants);
    expect(x).toMatchObject({ side: 'ally', players: [ann.id] });
    expect((await fresh()).summons).toMatchObject([{ monster: 'earth-elemental', name: 'Earth Elemental' }]);
    await save(K.dropConcentration(mira, 'Lost'));
    await until(async () => at('Earth Elemental', (await look()).e.combatants).side === 'foe');
    expect(at('Earth Elemental', (await look()).e.combatants).players).toBeUndefined();

    // players choose only among what everybody may look up
    const secret = { ...c14.monsters.wolf, id: 'my-secret-wolf', name: 'Secret Wolf' };
    await call('POST', 'packs', { ...pack('Mine'), id: 'mine', monsters: [secret] }, dm);
    const names = async (cookie: string) =>
      JSON.stringify((await call('GET', `characters/${mira.id}/summons/conjure-animals/3`, undefined, cookie)).body);
    expect(await names(ann.cookie)).toContain('"Wolf"');
    expect(await names(ann.cookie)).not.toContain('Secret');
    expect(await names(dm)).toContain('Secret Wolf');
    const an = c14.spells['conjure-animals'];
    const sly = called(an, { id: 'k3', slot: 3, from: 3, monster: { id: secret.id, name: 'x' } }, by);
    await save(K.cast(mira, sheet(), an, { slot: 3, summon: sly }));
    expect((await mine()).find((y: any) => y.id === 'k3').block).toBeNull();
  });
  const pack = (name = 'Kiln') => ({
    format: 'loreforge.pack',
    version: 1,
    id: name.toLowerCase(),
    name,
    edition: '2014',
    source: 'Test',
  });
});
