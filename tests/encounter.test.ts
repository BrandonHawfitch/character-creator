import { describe, expect, it } from 'vitest';
import { act, howHard, newEncounter, personOf, playerView, SETTINGS, type Encounter, type Op, type Person, type World } from '../shared/encounter.ts';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { mergeCharacters } from '../shared/merge.ts';
import { difficulty, readPower, usesOf } from '../shared/monsters.ts';
import type { Character } from '../shared/types.ts';
import { c14, c24, make } from './helpers.ts';

/** A fight with its characters, as the server keeps them. */
function table(chars: Character[] = [], dice: number[] = [], settings = {}) {
  let n = 0;
  const all = new Map(chars.map((c) => [c.id, c]));
  const t = {
    e: newEncounter('e', 'Test', '2014') as Encounter, notes: [] as string[], all,
    people: (): Record<string, Person> => Object.fromEntries([...all.values()].map((c) => [c.id, personOf(c, compute(c, c14))])),
    do(op: Op) { const w: World = { people: t.people(), settings: { ...SETTINGS, ...settings }, id: () => `i${++n}`, d: () => dice.shift() ?? 10, now: () => n * 1000 }; const r = act(t.e, op, w); t.e = r.e; t.notes = r.notes; for (const x of r.chars) all.set(x.id, x.f(all.get(x.id)!, compute(all.get(x.id)!, c14))); return t; },
    by: (name: string) => t.e.combatants.find((c) => (c.number ? `${c.name} ${c.number}` : c.name) === name)!,
    active: () => { const c = t.e.combatants.find((x) => x.id === t.e.active)!; return c.number ? `${c.name} ${c.number}` : c.name; },
  };
  return t;
}
const goblin = c14.monsters.goblin;
const wiz = () => ({ ...make('2014', 'wizard', 5, [8, 14, 14, 16, 12, 10], {}, { name: 'Wiz' }), id: 'wiz' }); // 32 HP

describe('stat blocks', () => {
  it('reads attacks, saves and limits from the words, in both editions', () => {
    const p14 = c14.monsters['adult-black-dragon'];
    const bite = readPower(p14.actions!.find((a) => a.name === 'Bite')!);
    expect(bite).toMatchObject({ attack: 11, damage: [{ dice: '2d10 + 6', type: 'piercing' }, { dice: '1d8', type: 'acid' }] });
    const breath = readPower(p14.actions!.find((a) => a.name.startsWith('Acid Breath'))!);
    expect(breath).toMatchObject({ name: 'Acid Breath', save: 'dex', dc: 18, half: true, uses: { per: 'recharge', on: 5 }, damage: [{ dice: '12d8', type: 'acid' }] });
    expect(usesOf(c14.monsters.mage).find((u) => u.key === 'slot 3')).toMatchObject({ max: 3 });
    expect(usesOf(c24.monsters.mage).map((u) => u.name)).toEqual(expect.arrayContaining(['Fireball', 'Misty Step', 'Protective Magic']));
    // a weapon used two-handed isn't extra damage
    expect(readPower({ name: 'Spear', text: 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack.' }).damage).toEqual([{ dice: '1d6 + 1', type: 'piercing' }]);
  });
  it('rates a fight by each edition’s rules', () => {
    expect(difficulty('2014', [1, 1, 1, 1], [50, 50, 50, 50])).toMatchObject({ adjusted: 400, word: 'Deadly' });
    expect(difficulty('2014', [3, 3, 3, 2], [200, 100, 100, 100])).toMatchObject({ adjusted: 1000, word: 'Hard' });
    expect(difficulty('2024', [3, 3, 3, 3], [700]).word).toBe('Moderate');
    expect(difficulty('2024', [], [700]).word).toBe('');
  });
});

describe('running a fight', () => {
  it('numbers copies, orders by initiative, and counts rounds', () => {
    const t = table([wiz()]).do({ do: 'add-monsters', block: goblin, qty: 2 }).do({ do: 'add-monsters', block: goblin, qty: 1 }).do({ do: 'add-characters', ids: ['wiz', 'wiz', 'nobody'] });
    expect(t.e.combatants.map((c) => c.number ?? c.name)).toEqual([1, 2, 3, 'Wiz']);
    t.do({ do: 'start', rolls: { [t.by('Wiz').id]: 15, [t.by('Goblin 1').id]: 20, [t.by('Goblin 2').id]: 5, [t.by('Goblin 3').id]: 15 } });
    expect(t.active()).toBe('Goblin 1');
    t.do({ do: 'next' }); // both 15 with +2: whoever was listed first
    expect(t.active()).toBe('Goblin 3');
    t.do({ do: 'next' });
    expect(t.active()).toBe('Wiz');
    expect(t.all.get('wiz')!.play.turn).toMatchObject({ round: 1, action: false });
    t.do({ do: 'next' }).do({ do: 'next' });
    expect([t.active(), t.e.round]).toEqual(['Goblin 1', 2]);
    t.do({ do: 'previous' });
    expect([t.active(), t.e.round]).toEqual(['Goblin 2', 1]);
    t.do({ do: 'end' });
    expect(t.e).toMatchObject({ running: false, active: null, stats: { rounds: 1 } });
    expect(t.all.get('wiz')!.play.turn).toBeNull();
  });
  it('damage: temporary HP first, half for some, the fallen are skipped, and characters’ own sheets change', () => {
    const t = table([wiz()]).do({ do: 'add-monsters', block: goblin, qty: 2 }).do({ do: 'add-characters', ids: ['wiz'] });
    const [a, b, w] = t.e.combatants.map((c) => c.id);
    t.do({ do: 'start', rolls: { [a]: 20, [b]: 15, [w]: 10 } }).do({ do: 'hp', ids: [a], kind: 'temp', amount: 3 }).do({ do: 'hp', ids: [a, b, w], kind: 'damage', amount: 8, half: [w] });
    expect(t.e.combatants.map((c) => [c.hp, c.temp])).toEqual([[2, 0], [0, 0], [0, 0]]);
    expect(t.notes).toEqual(['Goblin 2 is down.']);
    expect(t.all.get('wiz')!.play.hp).toBe(28);
    t.do({ do: 'next' });
    expect(t.active()).toBe('Wiz');
    t.do({ do: 'hp', ids: [b, w], kind: 'heal', amount: 100 });
    expect(t.by('Goblin 2').hp).toBe(7);
    expect(t.all.get('wiz')!.play.hp).toBeNull();
    t.do({ do: 'hp', ids: [b], kind: 'damage', amount: 9 }).do({ do: 'clean' });
    expect(t.e.combatants.length).toBe(2);
  });
  it('conditions with a timer end by themselves, on characters too, and come back if the turn is taken back', () => {
    const t = table([wiz()]).do({ do: 'add-monsters', block: goblin, qty: 1 }).do({ do: 'add-characters', ids: ['wiz'] });
    const [g, w] = t.e.combatants.map((c) => c.id);
    t.do({ do: 'start', rolls: { [g]: 20, [w]: 10 } });
    // said on the goblin's own turn: "until the end of its next turn" isn't this turn
    t.do({ do: 'tag', ids: [w], text: 'poisoned', of: g, until: 'end', left: 1 });
    expect(t.all.get('wiz')!.play.conditions).toEqual(['Poisoned']);
    t.do({ do: 'next' }).do({ do: 'next' });
    expect(t.all.get('wiz')!.play.conditions).toEqual(['Poisoned']);
    t.do({ do: 'next' });
    expect(t.all.get('wiz')!.play.conditions).toEqual([]);
    t.do({ do: 'previous' });
    expect(t.all.get('wiz')!.play.conditions).toEqual(['Poisoned']);
    t.do({ do: 'tag', ids: [g], text: 'Marked', of: w, until: 'start', left: 1 }).do({ do: 'next' });
    expect(t.e.combatants[0].tags.every((x) => x.over !== undefined)).toBe(true);
  });
  it('concentration: a save is asked for, and failing it ends the spell', () => {
    const c = wiz();
    const t = table([K.cast(c, compute(c, c14), c14.spells.haste, { slot: 3 })]).do({ do: 'add-characters', ids: ['wiz'] });
    const w = t.e.combatants[0].id;
    t.do({ do: 'hp', ids: [w], kind: 'damage', amount: 24 });
    expect(t.e.checks).toMatchObject([{ dc: 12, spell: 'Haste' }]);
    t.do({ do: 'check', id: t.e.checks[0].id, kept: false });
    expect(t.all.get('wiz')!.play.concentration).toBeNull();
    expect(t.e.checks).toEqual([]);
  });
  it('recharges on a roll, and gives back legendary actions and the reaction', () => {
    const t = table([], [10, 2, 5]).do({ do: 'add-monsters', block: c14.monsters['adult-black-dragon'], qty: 1 });
    const id = t.e.combatants[0].id;
    t.do({ do: 'start' }).do({ do: 'use', id, key: 'Acid Breath (Recharge 5–6)', by: 1 }).do({ do: 'use', id, key: 'legendary', by: 2 }).do({ do: 'set', ids: [id], put: { reaction: true } });
    expect(t.e.combatants[0].used).toEqual({ 'Acid Breath (Recharge 5–6)': 1, legendary: 2 });
    t.do({ do: 'next' });
    expect(t.e.combatants[0]).toMatchObject({ used: { 'Acid Breath (Recharge 5–6)': 1 } });
    expect(t.e.combatants[0].reaction).toBeUndefined();
    t.do({ do: 'next' });
    expect(t.e.combatants[0].used).toEqual({});
  });
  it('someone leaving hands on their turn and their timers', () => {
    const t = table().do({ do: 'add-monsters', block: goblin, qty: 3 });
    const [a, b, c] = t.e.combatants.map((x) => x.id);
    t.do({ do: 'start', rolls: { [a]: 20, [b]: 15, [c]: 10 } }).do({ do: 'tag', ids: [c], text: 'Slowed', of: a, until: 'start', left: 1 }).do({ do: 'remove', ids: [a] });
    expect(t.active()).toBe('Goblin 2');
    expect(t.e.combatants[1].tags[0].of).toBe(b);
    t.do({ do: 'remove', ids: [b, c] });
    expect(t.e).toMatchObject({ running: false, active: null });
  });
  it('linked combatants share an initiative; moving someone by hand sticks', () => {
    const t = table([], [], { group: 'name' }).do({ do: 'add-monsters', block: goblin, qty: 3 }).do({ do: 'add-monsters', block: c14.monsters.ogre, qty: 1 });
    expect(new Set(t.e.combatants.slice(0, 3).map((c) => c.group)).size).toBe(1);
    expect(t.e.combatants[3].group).toBeUndefined();
    const ogre = t.e.combatants[3].id;
    t.do({ do: 'start', rolls: { [ogre]: 12 } });
    expect(new Set(t.e.combatants.filter((c) => c.name === 'Goblin').map((c) => c.initiative)).size).toBe(1);
    t.do({ do: 'move', id: ogre, by: 1 });
    const order = t.e.combatants.map((c) => c.id);
    t.do({ do: 'initiative', set: { [order[0]]: 12 } });
    expect(t.e.combatants.map((c) => c.id)).toEqual(order);
  });
  it('players see nothing they shouldn’t', () => {
    const c = { ...wiz(), ownerId: 'ann' };
    const t = table([c]).do({ do: 'add-monsters', block: { ...goblin, name: 'Assassin' }, qty: 1, hidden: true }).do({ do: 'add-monsters', block: goblin, qty: 1 }).do({ do: 'add-characters', ids: ['wiz'] });
    const [h, g, w] = t.e.combatants.map((x) => x.id);
    t.do({ do: 'set', ids: [g], put: { notes: 'secret plan' } }).do({ do: 'tag', ids: [g], text: 'Charmed', hidden: true });
    expect(playerView(t.e, t.people(), SETTINGS, 'ann').combatants.map((x) => x.name)).toEqual(['Wiz']);
    t.do({ do: 'start', rolls: { [h]: 25, [g]: 20, [w]: 10 } }).do({ do: 'hp', ids: [g], kind: 'damage', amount: 4 });
    const v = playerView(t.e, t.people(), SETTINGS, 'ann');
    expect(v).toMatchObject({ between: true, combatants: [{ name: 'Goblin', health: 'bloodied', tags: [] }, { name: 'Wiz', mine: true, hp: '32/32', active: true }] });
    expect(JSON.stringify(v)).not.toMatch(/Assassin|secret|Charmed|Scimitar|"block"|"max"/);
    expect(playerView(t.e, t.people(), { ...SETTINGS, monsterHp: 'none' }).combatants[0]).not.toHaveProperty('health');
    expect(playerView(t.e, t.people(), { ...SETTINGS, monsterHp: 'taken' }).combatants[0].hp).toBe('−4');
    expect(howHard(t.e, t.people()).xp).toBe(100);
  });
});

describe('two people changing one character', () => {
  const s = () => compute(wiz(), c14);
  it('adds up damage, keeps both conditions and spends both slots', () => {
    const base = wiz();
    const mine = K.toggleCondition(K.cast(K.damage(base, s(), 5).c, s(), c14.spells.haste, { slot: 3 }), 'Prone');
    const theirs = { ...K.toggleCondition(K.damage(base, s(), 7).c, 'Poisoned'), rev: 9 };
    const m = mergeCharacters(base, mine, theirs, 32)!;
    expect(m.play).toMatchObject({ hp: 20, slotsUsed: { 3: 1 }, concentration: { name: 'Haste' } });
    expect(m.play.conditions.sort()).toEqual(['Poisoned', 'Prone']);
    expect(m.rev).toBe(9);
    expect(m.play.log.length).toBe(5);
  });
  it('asks only when both changed the same words', () => {
    const base = wiz();
    expect(mergeCharacters(base, { ...base, name: 'A' }, { ...base, name: 'B' }, 32)).toBeNull();
    expect(mergeCharacters(base, { ...base, name: 'A' }, { ...base, coins: { ...base.coins, gp: 5 } }, 32)).toMatchObject({ name: 'A', coins: { gp: 5 } });
  });
});
