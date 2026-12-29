/** Where gear is worn and held, and what that changes. */
import { describe, expect, it } from 'vitest';
import { compute, mergePacks } from '../shared/engine.ts';
import type { Character, Item, Pack, Spot } from '../shared/types.ts';
import { placeOf, putAway, spots, spotsFor, usualSpot, wear } from '../shared/worn.ts';
import { c14, c24, gear, make } from './helpers.ts';

const who = (...items: string[]) =>
  make('2014', 'fighter', 5, [16, 14, 14, 10, 10, 8], {}, { inventory: gear(...items) });
const at = (c: Character, k = c14) => c.inventory.map((e) => spots(c, k).get(e.id));
const put = (c: Character, n: number, s?: Spot) => wear(c, c14, c.inventory[n].id, s);

describe('where things go', () => {
  it('knows the place of every kind of worn magic item', () => {
    const place = (id: string) => placeOf(c14.items[id]);
    expect(place('ring-of-protection')).toBe('finger');
    expect(place('boots-of-speed')).toBe('feet');
    expect(place('cloak-of-protection')).toBe('back');
    expect(place('gauntlets-of-ogre-power')).toBe('hands');
    expect(place('bracers-of-defense')).toBe('wrists');
    expect(place('belt-of-dwarvenkind')).toBe('waist');
    expect(place('goggles-of-night')).toBe('eyes');
    expect(place('eyes-of-the-eagle')).toBe('eyes');
    expect(place('headband-of-intellect')).toBe('head');
    expect(place('amulet-of-health')).toBe('neck');
    expect(place('robe-of-the-archmagi')).toBe('clothes');
    expect(place('wand-of-fireballs')).toBe('hand');
    expect(place('staff-of-power')).toBe('hand');
    expect(place('bag-of-holding')).toBeUndefined();
    expect(place('gem-of-seeing')).toBeUndefined();
    expect(place('chain-mail')).toBe('armor');
  });
  it('sorts older characters out by itself: a shield keeps its hand, and what doesn’t fit is within reach', () => {
    expect(at(who('longsword', 'shield', 'chain-mail'))).toEqual(['main', 'off', 'armor']);
    expect(at(who('longbow', 'longsword'))).toEqual(['both', 'belt']);
    expect(at(who('longbow', 'longsword', 'shield'))).toEqual(['belt', 'main', 'off']);
    expect(at(who('shortsword', 'dagger'))).toEqual(['main', 'off']);
    expect(at(who('longsword', 'dagger'))).toEqual(['main', 'belt']);
    expect(at(who('ring-of-protection', 'ring-of-jumping', 'ring-of-warmth'))).toEqual(['finger', 'finger2', 'extra']);
  });
  it('never puts two things in one place, whatever is asked', () => {
    let c = who('longsword', 'shield', 'greatsword', 'dagger', 'chain-mail', 'leather-armor', 'boots-of-speed');
    let n = 7;
    const rnd = (m: number) => (n = (n * 7919 + 13) % 10007) % m;
    for (let i = 0; i < 400; i++) {
      const e = c.inventory[rnd(c.inventory.length)];
      const can = spotsFor(c14.items[e.item!]);
      c = rnd(4) ? wear(c, c14, e.id, rnd(3) ? can[rnd(can.length)] : undefined).c : putAway(c, c14, e.id);
      const used = [...spots(c, c14).values()];
      const single = used.filter((s) => s !== 'belt' && s !== 'extra');
      expect(new Set(single).size).toBe(single.length);
      if (used.includes('both')) expect(used.includes('main') || used.includes('off')).toBe(false);
    }
  });
  it('makes room: hands keep things within reach, the body puts them away', () => {
    const c = who('longsword', 'shield', 'greatsword', 'chain-mail', 'leather-armor');
    const two = put(c, 2);
    expect(at(two.c).slice(0, 3)).toEqual(['belt', 'belt', 'both']);
    expect(two.aside).toHaveLength(2);
    const armor = put(c, 4);
    expect(at(armor.c).slice(3)).toEqual([undefined, 'armor']);
    expect(armor.c.inventory[3].equipped).toBeUndefined();
  });
  it('goes to an empty place first', () => {
    const c = who('ring-of-protection', 'ring-of-jumping');
    expect(usualSpot(putAway(c, c14, c.inventory[1].id), c14, c.inventory[1].id)).toBe('finger2');
  });
  it('a pack can say where its item belongs', () => {
    const pack: Pack = {
      format: 'loreforge.pack',
      version: 1,
      id: 'p',
      name: 'P',
      edition: '2014',
      items: [{ id: 'odd', name: 'Ring Boots', kind: 'magic', text: '', place: 'neck' } as Item],
    };
    expect(placeOf(mergePacks('2014', [pack]).items.odd)).toBe('neck');
  });
});

describe('what that changes', () => {
  const sheet = (c: Character, k = c14) => compute(c, k);
  it('a shield within reach protects nobody', () => {
    const c = who('shield', 'longsword');
    expect(sheet(c).ac.value).toBe(14);
    expect(sheet(put(c, 0, 'belt').c).ac.value).toBe(12);
  });
  it('a versatile weapon in both hands hits harder', () => {
    const c = who('longsword');
    expect(sheet(c).attacks[0]).toMatchObject({ damage: '1d8 + 3', versatile: '1d10 + 3', at: 'main' });
    expect(sheet(put(c, 0, 'both').c).attacks[0]).toMatchObject({ damage: '1d10 + 3', at: 'both' });
    expect(sheet(put(c, 0, 'both').c).attacks[0].versatile).toBeUndefined();
    expect(sheet(who('longsword', 'shield')).attacks[0].versatile).toBeUndefined();
  });
  it('the off hand leaves the ability modifier out, unless trained for it', () => {
    const c = who('shortsword', 'dagger');
    expect(sheet(c).attacks[1]).toMatchObject({ at: 'off', damage: '1d4 + 3', second: '1d4' });
    const t = { ...c, build: { ...c.build, choices: { 'fighter/fighting-style': ['two-weapon-fighting'] } } };
    expect(sheet(t).attacks[1].second).toBe('1d4 + 3');
  });
  it('great weapon fighting and the like count for a versatile weapon held in both hands', () => {
    const y = make('2024', 'fighter', 5, [16, 14, 14, 10, 10, 8], {}, { inventory: gear('longsword') });
    expect(sheet(wear(y, c24, y.inventory[0].id, 'both').c, c24).attacks[0].damage).toBe('1d10 + 3');
  });
  it('magic that needs holding stops when it is put on the belt, and the rest doesn’t', () => {
    const c = who('staff-of-power', 'ring-of-protection');
    const on = { ...c, inventory: c.inventory.map((e) => ({ ...e, attuned: true })) };
    const held = sheet(on).ac.value;
    const belt = sheet(put(on, 0, 'belt').c).ac.value;
    expect(held - belt).toBe(2);
    expect(belt).toBe(13);
  });
  it('warns about a second one of something, and doesn’t count a second suit of armor', () => {
    const s = sheet(who('leather-armor', 'plate-armor'));
    expect(s.ac.value).toBe(13);
    expect(s.warnings.join()).toMatch(/one suit of armor/);
  });
});
