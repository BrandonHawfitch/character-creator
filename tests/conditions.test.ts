/** Conditions: the common ones and the rest, what they do to a sheet, and being gone from the map for a while. */
import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { CONDITIONS, isCondition, slowed, STATES } from '../shared/conditions.ts';
import { compute } from '../shared/engine.ts';
import { sights, viewMap } from '../shared/map/index.ts';
import type { Character } from '../shared/types.ts';
import { c14, c24 } from './helpers.ts';
import { hero, rolls, table } from './table.ts';

const on = (c: Character, ...names: string[]) => names.reduce((x, n) => K.toggleCondition(x, n), c);
const sheet = (c: Character) => compute(c, c14);

describe('the list', () => {
  it('has the fourteen of the rules first, each name once, and a text for all', () => {
    expect(CONDITIONS).toHaveLength(14);
    expect(STATES.slice(0, 14).map((x) => x.name)).toEqual(CONDITIONS);
    expect(new Set(STATES.map((x) => x.name.toLowerCase())).size).toBe(STATES.length);
    expect(STATES.filter((x) => x.text.length < 12)).toEqual([]);
  });
  it('knows a name whatever its capitals, and leaves other words alone', () => {
    expect(['blinking', ' VANISHED ', 'mirror image', 'on fire'].map(isCondition)).toEqual([
      'Blinking',
      'Vanished',
      'Mirror Image',
      undefined,
    ]);
  });
  it('every buff it points to is in both versions of the rules', () => {
    for (const x of STATES.filter((s) => s.buff))
      expect([x.name, !!c14.buffs[x.buff!], !!c24.buffs[x.buff!]]).toEqual([x.name, true, true]);
  });
});

describe('on a sheet', () => {
  const plain = hero('Ann');
  const base = sheet(plain);
  it('slowed: half speed and worse defenses', () => {
    const s = sheet(on(plain, 'Slowed'));
    expect([s.speed.value, s.ac.value]).toEqual([Math.floor(base.speed.value / 2), base.ac.value - 2]);
    expect(s.saves.dex.value).toBe(base.saves.dex.value - 2);
  });
  it('grappled is still no speed at all, whatever else is on', () => {
    expect(sheet(on(plain, 'Grappled', 'Hasted')).speed.value).toBe(0);
    expect(slowed(30, ['Hampered'])).toBe(20);
    expect(slowed(30, ['Slowed', 'Hampered'])).toBe(5);
    expect(slowed(5, ['Hampered'])).toBe(0);
  });
  it('hasted counts once, as a condition, as the spell, or as both', () => {
    const spell = { ...plain, play: { ...plain.play, buffs: ['haste'] } };
    const got = [on(plain, 'Hasted'), spell, on(spell, 'Hasted')].map((c) => {
      const s = sheet(c);
      return [s.speed.value, s.ac.value];
    });
    expect(got[0]).toEqual([base.speed.value * 2, base.ac.value + 2]);
    expect(got[1]).toEqual(got[0]);
    expect(got[2]).toEqual(got[0]);
  });
  it('casting Blink or Greater Invisibility on oneself puts it on, and losing concentration ends it', () => {
    const blink = K.cast(plain, base, c14.spells.blink, { slot: 3, free: true });
    expect(blink.play.conditions).toEqual(['Blinking']);
    const cast = (self: boolean) =>
      K.cast(plain, base, c14.spells['greater-invisibility'], { slot: 4, free: true, self });
    expect(cast(false).play.conditions).toEqual([]);
    const gone = cast(true);
    expect(gone.play.conditions).toEqual(['Invisible']);
    expect(K.dropConcentration(gone).play.conditions).toEqual([]);
    // another spell that needs concentration ends it too
    expect(K.cast(gone, base, c14.spells.bless, { slot: 1, free: true }).play.conditions).toEqual([]);
  });
  it('a long rest ends what a spell left, and not a curse', () => {
    const c = on(plain, 'Slowed', 'Blinking', 'Cursed', 'Poisoned');
    expect(K.longRest(c, sheet(c)).play.conditions).toEqual(['Cursed', 'Poisoned']);
  });
});

describe('gone for the moment', () => {
  const field = (dice: number[] = []) => {
    const t = table(undefined, {}, dice);
    t.do({ do: 'ffa', on: true } as never)
      .map({ m: 'new', cols: 12, rows: 6 })
      .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [3, 2], [t.id('Cy')]: [9, 2] } });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 15, Cy: 5 }) } as never);
    t.map({ m: 'team', ids: t.ids('Ann', 'Bo', 'Cy'), to: '' });
    const sees = (a: string, b: string) =>
      sights({ combatants: t.e.combatants, map: t.e.map!, ffa: true }, t.people()).sees([t.id(a)], t.by(b));
    return { t, sees };
  };
  it.each(['Vanished', 'Banished', 'Ethereal'])('%s: rivals see nobody there, and nobody is in their way', (what) => {
    const { t, sees } = field();
    expect(sees('Bo', 'Ann')).toBe(true);
    t.do({ do: 'tag', ids: [t.id('Ann')], text: what } as never);
    expect(t.play('Ann').conditions).toContain(what);
    expect([sees('Bo', 'Ann'), sees('Ann', 'Ann')]).toEqual([false, true]);
    // Bo walks through the square Ann left
    t.do({ do: 'next' });
    t.map({ m: 'step', id: t.id('Bo'), dx: -1, dy: 0, from: [3, 2] } as never);
    expect([t.e.map!.tokens[t.id('Bo')].x, t.e.map!.tokens[t.id('Bo')].y]).toEqual([2, 2]);
  });
  it('blinking: a good roll takes them away until their next turn', () => {
    const { t, sees } = field([15]);
    t.do({ do: 'tag', ids: [t.id('Ann')], text: 'Blinking' } as never).do({ do: 'next' });
    expect(t.notes.join()).toContain('rolled 15 for Blink and vanished');
    expect(sees('Bo', 'Ann')).toBe(false);
    t.do({ do: 'next' });
    expect(t.play('Ann').conditions).toEqual(['Blinking', 'Vanished']);
    t.do({ do: 'next' });
    expect(t.active()).toBe('Ann');
    expect(t.play('Ann').conditions).toEqual(['Blinking']);
    expect(sees('Bo', 'Ann')).toBe(true);
  });
  it('blinking: a poor roll leaves them where they are', () => {
    const { t, sees } = field([10]);
    t.do({ do: 'tag', ids: [t.id('Ann')], text: 'Blinking' } as never).do({ do: 'next' });
    expect(t.notes.join()).toContain('is still here');
    expect(sees('Bo', 'Ann')).toBe(true);
  });
  it('outlined undoes invisible, and See Invisibility finds it', () => {
    const { t, sees } = field();
    const put = (who: string, text: string) => t.do({ do: 'tag', ids: [t.id(who)], text } as never);
    put('Ann', 'Invisible');
    expect([sees('Bo', 'Ann'), sees('Cy', 'Ann')]).toEqual([false, false]);
    put('Cy', 'See Invisibility');
    expect([sees('Bo', 'Ann'), sees('Cy', 'Ann')]).toEqual([false, true]);
    put('Ann', 'Outlined');
    expect(sees('Bo', 'Ann')).toBe(true);
  });
});

describe('who sees someone who hides, and why', () => {
  const room = () => {
    const t = table();
    t.do({ do: 'ffa', on: true } as never)
      .map({ m: 'new', cols: 20, rows: 6 })
      .map({ m: 'place', at: { [t.id('Ann')]: [2, 2], [t.id('Bo')]: [4, 2], [t.id('Cy')]: [9, 2] } });
    t.do({ do: 'start', rolls: rolls(t, { Ann: 20, Bo: 15, Cy: 5 }) } as never);
    t.map({ m: 'team', ids: t.ids('Ann', 'Bo', 'Cy'), to: '' });
    const see = () => sights({ combatants: t.e.combatants, map: t.e.map!, ffa: true }, t.people());
    return {
      t,
      why: (v: string, c: string) => see().look(t.by(v), t.by(c)),
      told: (tell: boolean) => {
        const s = see();
        const me = [t.id('Ann')];
        const v = viewMap(
          { ...t.e, map: t.e.map! } as never,
          t.people(),
          s.any(me),
          (c) => s.sees(me, c),
          (c) => ({ id: c.id, name: c.character!, foe: false, tags: [], mine: c.id === me[0] }) as never,
          me,
          { look: s.look, tell, ears: 30 },
        );
        return v.mine[0].watched?.map(({ name, how, why }) => [name, how, why]);
      },
    };
  };
  it('the reasons', () => {
    const { t, why } = room();
    const put = (who: string, text: string) => t.do({ do: 'tag', ids: [t.id(who)], text } as never);
    expect(why('Bo', 'Ann')).toEqual({ sees: true, why: 'open' });
    put('Ann', 'Invisible');
    expect(why('Bo', 'Ann')).toEqual({ sees: false, why: 'gone' });
    put('Bo', 'See Invisibility');
    expect(why('Bo', 'Ann')).toEqual({ sees: true, why: 'magic' });
    put('Ann', 'Vanished');
    expect(why('Bo', 'Ann')).toEqual({ sees: false, why: 'away' });
    t.do({ do: 'uncondition', id: t.id('Ann'), text: 'Vanished' }).do({
      do: 'uncondition',
      id: t.id('Ann'),
      text: 'Invisible',
    });
    t.map({ m: 'set', put: { light: 'dim' } }).map({ m: 'hide', id: t.id('Ann'), die: 15 });
    expect(why('Cy', 'Ann')).toEqual({ sees: false, why: 'stealth' });
    t.map({ m: 'token', ids: [t.id('Ann')], put: { stealth: 5 } });
    expect(why('Cy', 'Ann')).toEqual({ sees: true, why: 'alert' });
    t.map({ m: 'set', put: { light: 'dark' } });
    expect(why('Cy', 'Ann')).toEqual({ sees: false, why: 'dark' });
    t.map({ m: 'set', put: { light: 'bright' } }).map({
      m: 'walls',
      set: Object.fromEntries([0, 1, 2, 3, 4, 5].map((y) => [`7,${y},v`, 'wall'])) as never,
    });
    expect(why('Cy', 'Ann')).toEqual({ sees: false, why: 'wall' });
  });
  it('a player is told what is plain to see, and not how sharp their rivals’ senses are', () => {
    const { t, told } = room();
    expect(told(false)).toBeUndefined();
    t.map({ m: 'hide', id: t.id('Ann'), die: 15 });
    expect(told(false)).toEqual([
      ['Bo', 'sees', 'open'],
      ['Cy', 'sees', 'open'],
    ]);
    t.do({ do: 'tag', ids: [t.id('Ann')], text: 'Invisible' } as never);
    const before = told(false);
    expect(before).toEqual([
      ['Bo', 'unsure', undefined],
      ['Cy', 'unsure', undefined],
    ]);
    // nothing changes for Ann when Bo gets a sense that finds them
    t.do({ do: 'tag', ids: [t.id('Bo')], text: 'See Invisibility' } as never);
    expect(told(false)).toEqual(before);
    expect(told(true)).toEqual([
      ['Bo', 'sees', 'magic'],
      ['Cy', 'no', 'gone'],
    ]);
  });
});
