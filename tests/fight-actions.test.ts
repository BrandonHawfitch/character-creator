/** The smaller things a DM does in a fight, and how they reach characters' own sheets. */
import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { upNext } from '../shared/fight/index.ts';
import { c14 } from './helpers.ts';
import { hero, rolls, table, tableOf } from './table.ts';

const goblin = c14.monsters.goblin;
const zombie = { ...goblin, id: 'z', name: 'Zed', initiative: 0 };

describe('hit points set by hand', () => {
  it('getting up from 0 ends death saves and being unconscious; going down ends concentration', () => {
    const t = table(['Ann']);
    const ann = t.id('Ann');
    t.do({ do: 'hp', ids: [ann], kind: 'damage', amount: 500 });
    t.all.set('Ann', K.toggleCondition(K.toggleCondition(t.all.get('Ann')!, 'Unconscious'), 'Prone'));
    t.do({ do: 'set-hp', id: ann, hp: 5 });
    expect(t.play('Ann')).toMatchObject({ hp: 5, death: { success: 0, fail: 0 }, conditions: ['Prone'] });
    const c = t.all.get('Ann')!;
    t.all.set('Ann', { ...c, play: { ...c.play, concentration: { spell: 'bless', name: 'Bless' }, buffs: ['bless'] } });
    t.do({ do: 'set-hp', id: ann, hp: 0 });
    expect(t.play('Ann')).toMatchObject({ hp: 0, concentration: null, buffs: [] });
  });
  it('a character’s maximum is never passed, and is kept as “full”', () => {
    const t = table(['Ann']);
    t.do({ do: 'set-hp', id: t.id('Ann'), hp: 999 });
    expect(t.play('Ann').hp).toBeNull();
  });
  it('a monster can be given another maximum, and dying ends its concentration', () => {
    const t = tableOf([]).do({ do: 'add-monsters', block: goblin, qty: 1 });
    const g = t.e.combatants[0].id;
    t.do({ do: 'set-hp', id: g, max: 30, hp: 40 });
    expect(t.e.combatants[0]).toMatchObject({ max: 30, hp: 30 });
    t.do({ do: 'concentrate', id: g, on: 'Bless' }).do({ do: 'set-hp', id: g, hp: 0 });
    expect(t.e.combatants[0]).toMatchObject({ hp: 0 });
    expect(t.e.combatants[0].concentration).toBeUndefined();
  });
  it('the whole party back to full, awake', () => {
    const t = table(['Ann', 'Bo']);
    t.do({ do: 'hp', ids: t.ids('Ann', 'Bo'), kind: 'damage', amount: 500 });
    t.all.set('Bo', K.toggleCondition(t.all.get('Bo')!, 'Unconscious'));
    t.do({ do: 'restore-party' });
    for (const n of ['Ann', 'Bo']) expect(t.play(n)).toMatchObject({ hp: null, conditions: [] });
  });
});

describe('who is in the list', () => {
  it('a copy starts fresh, with its own number', () => {
    const t = tableOf([]).do({ do: 'add-monsters', block: goblin, qty: 1 });
    const g = t.e.combatants[0].id;
    t.do({ do: 'hp', ids: [g], kind: 'damage', amount: 3 }).do({ do: 'tag', ids: [g], text: 'Prone' });
    t.do({ do: 'duplicate', ids: [g] });
    expect(t.e.combatants.map((c) => [c.number, c.hp === c.max, c.tags.length])).toEqual([
      [1, false, 1],
      [2, true, 0],
    ]);
  });
  it('another encounter can be brought in: monsters get new numbers, and nobody is there twice', () => {
    const other = table(['Ann', 'Bo']).do({ do: 'add-monsters', block: goblin, qty: 2 });
    const t = table(['Ann']).do({ do: 'add-monsters', block: goblin, qty: 2 });
    t.do({ do: 'add-from', combatants: other.e.combatants });
    expect(t.e.combatants.filter((c) => c.character).map((c) => c.character)).toEqual(['Ann', 'Bo']);
    expect(t.e.combatants.filter((c) => c.block).map((c) => c.number)).toEqual([1, 2, 3, 4]);
    expect(new Set(t.e.combatants.map((c) => c.id)).size).toBe(t.e.combatants.length);
  });
  it('linking shares the higher initiative; unlinking one of two leaves no group of one', () => {
    const t = table(['Ann', 'Bo', 'Cy']);
    t.do({ do: 'start', rolls: rolls(t, { Ann: 5, Bo: 12, Cy: 9 }) }).do({ do: 'link', ids: t.ids('Ann', 'Bo') });
    expect(t.order()).toEqual(['Bo', 'Ann', 'Cy']);
    expect(t.by('Ann').initiative).toBe(12);
    t.do({ do: 'unlink', ids: [t.id('Ann')] });
    expect(t.e.combatants.some((c) => c.group)).toBe(false);
  });
  it('says who comes next, and never someone who is out', () => {
    const t = table(['Ann', 'Bo', 'Cy']);
    t.do({ do: 'ffa', on: true }).do({ do: 'start', rolls: rolls(t, { Ann: 15, Bo: 12, Cy: 9 }) });
    expect(upNext(t.e, t.people(), t.settings)?.id).toBe(t.id('Bo'));
    t.do({ do: 'knock-out', ids: [t.id('Bo')] });
    expect(upNext(t.e, t.people(), t.settings)?.id).toBe(t.id('Cy'));
  });
});

describe('removing people from a running fight', () => {
  it('passes the turn to someone still in it, and ends the fight when nobody is', () => {
    const t = table(['Ann', 'Bo', 'Cy', 'Di']);
    t.map({ m: 'new', cols: 6, rows: 6 }).do({ do: 'ffa', on: true });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 15, Bo: 12, Cy: 9, Di: 5 }) });
    t.do({ do: 'fight', ids: [t.id('Bo')], on: false }).do({ do: 'remove', ids: [t.id('Ann')] });
    expect(t.active()).toBe('Cy');
    t.do({ do: 'remove', ids: t.ids('Cy', 'Di') });
    expect(t.e).toMatchObject({ running: false, active: null });
    expect(t.e.combatants.map((c) => c.character)).toEqual(['Bo']);
    expect(t.play('Bo').turn).toBeNull();
  });
  it('linking two of three leaves the third on their own', () => {
    const t = table(['Ann', 'Bo', 'Cy']);
    t.do({ do: 'link', ids: t.ids('Ann', 'Bo', 'Cy') }).do({ do: 'link', ids: t.ids('Ann', 'Bo') });
    expect([t.by('Cy').group, t.by('Ann').group === t.by('Bo').group]).toEqual([undefined, true]);
  });
});

describe('conditions, concentration and notes', () => {
  it('ends one label or one condition, on monsters and on sheets', () => {
    const t = table(['Ann']).do({ do: 'add-monsters', block: zombie, qty: 1 });
    t.do({ do: 'tag', ids: t.ids('Ann', 'Zed'), text: 'poisoned' }).do({
      do: 'tag',
      ids: t.ids('Zed'),
      text: 'On fire',
    });
    expect(t.play('Ann').conditions).toEqual(['Poisoned']);
    t.do({ do: 'untag', id: t.id('Zed'), tag: t.by('Zed').tags.find((x) => x.text === 'On fire')!.id });
    expect(t.by('Zed').tags.map((x) => x.text)).toEqual(['Poisoned']);
    for (const n of ['Ann', 'Zed']) t.do({ do: 'uncondition', id: t.id(n), text: 'Poisoned' });
    expect([t.play('Ann').conditions, t.by('Zed').tags]).toEqual([[], []]);
  });
  it('a monster’s concentration is asked about by its own edition, and can be dropped', () => {
    const t = tableOf([]).do({ do: 'add-monsters', block: { ...zombie, hp: 200 }, qty: 1 });
    const z = t.id('Zed');
    t.do({ do: 'concentrate', id: z, on: 'Hold Person' }).do({ do: 'hp', ids: [z], kind: 'damage', amount: 90 });
    expect(t.e.checks.map((c) => c.dc)).toEqual([45]);
    t.do({ do: 'concentrate', id: z, on: '' });
    expect([t.e.checks, t.by('Zed').concentration]).toEqual([[], undefined]);
    expect(K.concentrationDc('2024', 90)).toBe(30); // the 2024 rules stop at 30
    expect([K.concentrationDc('2014', 5), K.concentrationDc('2014', 23)]).toEqual([10, 11]);
  });
  it('names, folders and notes are trimmed, and a name can’t be emptied', () => {
    const t = table(['Ann']).do({ do: 'about', name: ' The Pit ', folder: ' Finals ', notes: 'Bring dice.' });
    expect(t.e).toMatchObject({ name: 'The Pit', folder: 'Finals', notes: 'Bring dice.' });
    t.do({ do: 'about', name: '  ', folder: '' }).do({ do: 'say', text: 'A bell rings.' });
    expect([t.e.name, t.e.folder, t.e.log[0].text]).toEqual(['The Pit', undefined, 'A bell rings.']);
  });
});

describe('a knockout on your own turn', () => {
  it('scores nothing for the area you stood in, and hands the turn on', () => {
    const begun = () => {
      const t = table(['Ann', 'Bo', 'Cy']);
      t.do({ do: 'tally', put: { id: 'pts', name: 'Points', each: true, from: 0, show: 'all' } });
      const gives = { counter: 'pts', alone: 2, shared: 1 };
      t.map({ m: 'new', cols: 10, rows: 10 });
      t.map({ m: 'area', put: { id: 'hill', name: 'Hill', color: '#aa3300', at: [0, 1, 10, 11], gives } });
      t.map({ m: 'place', at: { [t.id('Ann')]: [0, 0], [t.id('Bo')]: [5, 5], [t.id('Cy')]: [7, 7] } });
      return t.do({ do: 'ffa', on: true }).do({ do: 'start', rolls: rolls(t, { Ann: 15, Bo: 12, Cy: 9 }) });
    };
    const usual = begun().do({ do: 'next' });
    expect(usual.by('Ann').counts?.pts).toBe(2);
    const t = begun();
    t.do({ do: 'knock-out', ids: [t.id('Ann')] });
    expect(t.by('Ann').counts?.pts ?? 0).toBe(0);
    expect(t.active()).toBe('Bo');
    expect(t.e.map!.tokens[t.id('Ann')]).toBeUndefined();
  });
});

describe('a character’s own turn', () => {
  const s = (c: ReturnType<typeof hero>) => compute(c, c14);
  it('counts rounds, and marks what an attack or a spell used', () => {
    let c = K.startTurns(hero('Ann'));
    expect(c.play.turn).toMatchObject({ round: 1, action: false });
    c = K.attack(c, { name: 'Fist' } as any).c;
    expect(c.play.turn!.action).toBe(true);
    c = K.nextTurn(c);
    expect(c.play.turn).toEqual({ round: 2, action: false, bonus: false, reaction: false });
    expect(K.endTurns(c).play.turn).toBeNull();
    expect(K.nextTurn(K.endTurns(c)).play.turn).toBeNull();
  });
  it('Hit Dice heal by the die plus Constitution, and run out', () => {
    let c = K.damage(hero('Ann'), s(hero('Ann')), 30).c; // 14 of 44
    for (let i = 0; i < 7; i++) c = K.spendHitDie(c, s(c), 10, 1);
    expect(c.play.hitDiceUsed.d10).toBe(5);
    expect(c.play.hp).toBe(14 + 5 * 3);
  });
  it('a natural 20 on a death save, healing and a new event all wake someone up', () => {
    const down = K.toggleCondition(K.damage(hero('Ann'), s(hero('Ann')), 50).c, 'Unconscious');
    const up = [
      K.deathSave(down, 20).c,
      K.heal(down, s(down), 1),
      K.newEvent(down, s(down), { heal: true }),
      K.longRest(down, s(down)),
    ];
    for (const c of up) expect(c.play.conditions).not.toContain('Unconscious');
    const bad = K.deathSave(K.deathSave(down, 1).c, 5);
    expect([bad.c.play.death.fail, bad.note]).toEqual([3, 'Three failures.']);
    expect(K.damage(down, s(down), 100).c.play.death.fail).toBe(3); // more than the maximum at once
  });
});
