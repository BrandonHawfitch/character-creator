import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute } from '../shared/engine.ts';
import { c14, c24, make } from './helpers.ts';

const wiz = () => make('2014', 'wizard', 5, [8, 14, 14, 16, 12, 10]); // 32 HP
describe('at the table', () => {
  it('temporary HP go first, and concentration asks for a save', () => {
    let c = wiz();
    const s = compute(c, c14);
    expect(s.hp.value).toBe(6 + 4 * 4 + 10);
    c = K.gainTemp(c, 5);
    expect(K.gainTemp(c, 3).play.temp).toBe(5);
    c = K.cast(c, s, c14.spells.haste, { slot: 3, self: true });
    expect(c.play.slotsUsed).toEqual({ 3: 1 });
    expect(compute(c, c14).ac.value).toBe(14);
    const r = K.damage(c, s, 27);
    expect(r.c.play).toMatchObject({ temp: 0, hp: 10 });
    expect(r.concentration).toBe(13);
    const ended = K.dropConcentration(r.c);
    expect(ended.play.buffs).toEqual([]);
  });
  it('a new concentration spell replaces the old one and its effect', () => {
    let c = wiz();
    const s = compute(c, c14);
    c = K.cast(c, s, c14.spells.haste, { slot: 3, self: true });
    c = K.cast(c, s, c14.spells.fly, { slot: 3, self: true });
    expect(c.play.concentration!.name).toBe('Fly');
    expect(c.play.buffs).toEqual(['fly']);
    expect(compute(c, c14).speeds.fly).toBe(60);
    expect(K.cast(c, s, c14.spells.fireball, { slot: 3 })).toBe(c); // no slots left
  });
  it('dropping to 0 ends concentration; healing resets death saves', () => {
    let c = K.cast(wiz(), compute(wiz(), c14), c14.spells.haste, { slot: 3 });
    const s = compute(c, c14);
    c = K.damage(c, s, 40).c;
    expect(c.play).toMatchObject({ hp: 0, concentration: null });
    c = K.deathSave(c, 1).c;
    expect(c.play.death.fail).toBe(2);
    expect(K.heal(c, s, 3).play).toMatchObject({ hp: 3, death: { success: 0, fail: 0 } });
    expect(K.damage(wiz(), s, 100).note).toMatch(/kills/);
  });
  it('upcasting', () => {
    expect(K.spellDice(c14.spells.fireball, 5, 9, 3)).toBe('10d6');
    expect(K.spellDice(c24.spells.fireball, 5, 9, 3)).toBe('10d6');
    expect(K.spellDice(c24.spells['fire-bolt'], 0, 11, 3)).toBe('3d10');
    expect(K.spellDice(c24.spells['cure-wounds'], 2, 3, 3)).toBe('4d8 + 3');
  });
  it('rests by edition', () => {
    let c = make('2014', 'fighter', 5, [16, 12, 14, 10, 10, 8]);
    let s = compute(c, c14);
    c = K.useResource(c, s, 'second-wind', 1);
    c = K.useResource(c, s, 'second-wind', 1);
    expect(c.play.resourcesUsed['second-wind']).toBe(1);
    for (let i = 0; i < 5; i++) c = K.spendHitDie(c, s, 10, 5);
    c.play.exhaustion = 1;
    expect(K.shortRest(c, s).play.resourcesUsed).toEqual({});
    expect(K.longRest(c, s).play).toMatchObject({ hitDiceUsed: { d10: 3 }, exhaustion: 0 });
    c = make('2024', 'fighter', 5, [16, 12, 14, 10, 10, 8]);
    s = compute(c, c24);
    c.play.resourcesUsed = { 'second-wind': 3 };
    c.play.hitDiceUsed = { d10: 5 };
    expect(K.shortRest(c, s).play.resourcesUsed).toEqual({ 'second-wind': 2 });
    expect(K.longRest(c, s).play).toMatchObject({ hitDiceUsed: {}, resourcesUsed: {} });
  });
  it('pact slots come back on a short rest', () => {
    let c = make('2014', 'warlock', 3, [8, 14, 14, 10, 10, 16]);
    const s = compute(c, c14);
    expect(K.castingOptions(c, s, c14.spells.hex ?? c14.spells['charm-person'])).toEqual([
      { slot: 2, pact: true, left: 2 },
    ]);
    c = K.cast(c, s, c14.spells['charm-person'], { slot: 2, pact: true });
    expect(c.play.pactUsed).toBe(1);
    expect(K.shortRest(c, s).play.pactUsed).toBe(0);
  });
  it('rage spends a use and refuses when there are none', () => {
    let c = make('2014', 'barbarian', 1, [16, 14, 14, 8, 10, 8]);
    const s = compute(c, c14);
    for (let i = 0; i < 4; i++) c = K.toggleBuff(c, s, c14, 'rage').c;
    expect(c.play.resourcesUsed.rage).toBe(2);
    expect(K.toggleBuff(c, s, c14, 'rage').note).toMatch(/No uses/);
  });
  it('dice stay in range', () => {
    for (let i = 0; i < 300; i++) {
      const r = K.rollDice('2d6 + 3', 'x');
      expect(r.total).toBeGreaterThanOrEqual(5);
      expect(r.total).toBeLessThanOrEqual(15);
    }
    expect(K.rollDice('1d8 + 3', 'x', true).detail).toMatch(/2d8/);
  });
});
