/** Help for people who don't know the game well: suggested choices, the quick view, and reminders. */
import { describe, expect, it } from 'vitest';
import {
  around,
  type Around,
  choosable,
  endsCondition,
  everything,
  favorites,
  gist,
  MOST_PINS,
  movePin,
  onlyPins,
  quick,
  togglePin,
} from '../shared/assist/quick.ts';
import { choose, rank, remind, type Said, settle, still, wasOf } from '../shared/assist/remind.ts';
import { classInMind, fill, fillAll, scoresOpen, spellsFor, suggest } from '../shared/assist/suggest.ts';
import { playActions } from '../shared/actions.ts';
import { checkCharacter } from '../shared/schema.ts';
import * as K from '../shared/combat.ts';
import { compute, mergePacks, prune } from '../shared/engine.ts';
import { type Character, type Content, type Edition, newCharacter } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24 } from './helpers.ts';

const books: Record<Edition, Content> = { 2014: c14, 2024: c24 };
const blank = (y: Edition, cls: string, level: number): Character => {
  const c = newCharacter(y, 'me', `id-${cls}`);
  c.build.aim = cls;
  c.build.levels = Array.from({ length: level }, (_, i) => ({
    class: cls,
    hp: i ? ('avg' as const) : ('max' as const),
  }));
  return c;
};
const made = (y: Edition, cls: string, level: number) => {
  const c = fillAll(blank(y, cls, level), books[y]);
  return { c, s: compute(c, books[y]), k: books[y] };
};
const play = (c: Character, p: Partial<Character['play']>): Character => ({ ...c, play: { ...c.play, ...p } });
const foe = { id: 'o', name: 'Ogre', feet: 5, tags: [] };
const fight = (x: Partial<Around> = {}): Around => ({
  fight: true,
  turn: true,
  next: false,
  round: 1,
  map: true,
  left: 30,
  foes: [foe],
  friends: [],
  ...x,
});
const turn = { round: 1, action: false, bonus: false, reaction: false };

describe('the order of choices', () => {
  for (const y of ['2014', '2024'] as const)
    it(`asks for the subclass at its own level, not last (${y})`, () => {
      for (const cls of Object.values(books[y].classes)) {
        const s = compute(blank(y, cls.id, 12), books[y]);
        const mine = s.allSlots;
        const own = mine.filter((x) => x.group === 'class' && x.choice.kind !== 'skill');
        const at = own.findIndex((x) => x.choice.kind === 'subclass');
        expect(at, cls.id).toBeGreaterThan(-1);
        for (const later of own.slice(0, at))
          expect(later.charLevel, `${cls.id} ${later.key}`).toBeLessThanOrEqual(cls.subclassLevel);
        for (const later of own.slice(at + 1))
          expect(later.charLevel, `${cls.id} ${later.key}`).toBeGreaterThanOrEqual(cls.subclassLevel);
      }
    });
});

it('two features that each ask a question under the same name keep their answers apart', () => {
  const pick = (id: string, name: string) => ({
    id,
    name,
    text: '',
    level: 1,
    choices: [
      {
        id: 'pick',
        label: name,
        kind: 'option' as const,
        count: '1',
        options: [`${id}-a`, `${id}-b`].map((o) => ({ id: o, name: o, text: '' })),
      },
    ],
  });
  const pack: any = {
    format: 'loreforge.pack',
    version: 1,
    id: 'x',
    name: 'X',
    edition: '2014',
    classes: [
      { ...c14.classes.fighter, id: 'twice', name: 'Twice', features: [pick('one', 'One'), pick('two', 'Two')] },
    ],
  };
  const k = mergePacks('2014', [pack]);
  const c = blank('2014', 'twice', 1);
  const slots = compute(c, k).allSlots.filter((x) => x.choice.id === 'pick');
  expect(slots.length).toBe(2);
  expect(new Set(slots.map((x) => x.key)).size).toBe(2);
  c.build.choices = { [slots[0].key]: ['one-b'], [slots[1].key]: ['two-a'] };
  const s = compute(prune(c, k), k);
  expect(s.allSlots.filter((x) => x.choice.id === 'pick').map((x) => x.chosen)).toEqual([['one-b'], ['two-a']]);
  expect(s.features.map((f) => f.feature.id)).toEqual(expect.arrayContaining(['one-b', 'two-a']));
});

it('subspecies that another book adds to a complete species are extras', () => {
  const base = { source: 'x', text: '', features: [] };
  const pack = (id: string, x: object): any => ({
    format: 'loreforge.pack',
    version: 1,
    id,
    name: id,
    edition: '2014',
    ...x,
  });
  const k = mergePacks('2014', [
    pack('a', {
      species: [
        { ...base, id: 'orcish', name: 'Orcish' },
        { ...base, id: 'elfish', name: 'Elfish' },
      ],
      subspecies: [{ ...base, id: 'high', name: 'High', speciesId: 'elfish' }],
    }),
    pack('b', {
      subspecies: [
        { ...base, id: 'marked', name: 'Marked', speciesId: 'orcish' },
        { ...base, id: 'deep', name: 'Deep', speciesId: 'elfish' },
      ],
    }),
  ]);
  expect(k.species.orcish.subspeciesOptional).toBe(true);
  expect(k.species.elfish.subspeciesOptional).toBeUndefined();
});

describe('suggested choices', () => {
  for (const y of ['2014', '2024'] as const)
    it(`fills in every class completely, at several levels (${y})`, () => {
      const k = books[y];
      for (const cls of Object.keys(k.classes))
        for (const level of [1, 4, 11, 20]) {
          const { c, s } = made(y, cls, level);
          const what = `${y} ${cls} ${level}`;
          expect(
            s.allSlots.filter((x) => !x.complete).map((x) => x.key),
            what,
          ).toEqual([]);
          expect(scoresOpen(c), what).toBe(false);
          expect(c.build.species && c.build.background, what).toBeTruthy();
          expect(c.inventory.length, what).toBeGreaterThan(0);
          expect(prune(c, k), what).toEqual(c);
          for (const x of s.casters) {
            const mine = c.spells[x.id];
            const cantrips = mine.known.filter((id) => k.spells[id].level === 0);
            expect(cantrips.length, `${what} cantrips`).toBeGreaterThanOrEqual(x.cantrips);
            if (x.mode !== 'known') expect(mine.prepared.length, `${what} prepared`).toBeGreaterThan(0);
          }
          // the shield and the great sword aren't both in hand
          const held = c.inventory.filter((i) => i.equipped).map((i) => k.items[i.item!]);
          if (held.some((i) => i?.kind === 'shield'))
            expect(
              held.some((i) => i?.weapon?.properties?.some((p) => /two-handed/i.test(p))),
              what,
            ).toBe(false);
        }
    });
  it('leaves alone what was chosen already', () => {
    const c = blank('2014', 'cleric', 3);
    c.build.species = 'dwarf';
    c.build.abilities.base = { wis: 14 };
    const subclass = compute(c, c14).allSlots.find((x) => x.choice.kind === 'subclass')!;
    c.build.choices = { [subclass.key]: ['life-domain'] };
    const skills = compute(c, c14).allSlots.find((x) => x.choice.kind === 'skill' && x.group === 'class')!;
    c.build.choices[skills.key] = ['history'];
    const d = fillAll(c, c14);
    expect(d.build.species).toBe('dwarf');
    expect(d.build.choices[skills.key]).toContain('history');
    expect(d.build.choices[skills.key].length).toBe(skills.count);
    expect(d.build.choices[subclass.key]).toEqual(['life-domain']);
  });
  it('fills only the step it was asked for', () => {
    const d = fill(blank('2014', 'wizard', 1), c14, 'background');
    expect(d.build.background).toBeTruthy();
    expect(d.build.species).toBeUndefined();
    expect(scoresOpen(d)).toBe(true);
  });
  it('goes by the class someone has in mind until there is one', () => {
    const c = newCharacter('2014', 'me', 'x');
    expect(classInMind(c)).toBeUndefined();
    c.build.aim = 'rogue';
    expect(classInMind(c)).toBe('rogue');
    c.build.levels = [{ class: 'bard', hp: 'max' }];
    expect(classInMind(c)).toBe('bard');
  });
  it('only suggests what may be picked, with a reason', () => {
    const c = blank('2014', 'fighter', 4);
    const s = compute(c, c14);
    for (const slot of s.allSlots) {
      const x = suggest(slot, c, c14, s);
      if (slot.choice.kind !== 'asi') expect(new Set(x.ids).size, slot.key).toBe(x.ids.length);
      for (const id of x.ids) expect(x.why[id], `${slot.key} ${id}`).toBeTruthy();
    }
    const { c: w, s: ws } = made('2014', 'wizard', 5);
    const sp = spellsFor(ws.casters[0], w, c14, ws);
    for (const id of [...sp.known, ...sp.prepared]) expect(c14.spells[id].classes).toContain('wizard');
  });
});

describe('the quick view', () => {
  it('knows which moment it is', () => {
    const { c, s, k } = made('2014', 'fighter', 5);
    const state = (x: Character, a?: Around) => quick(x, s, k, a).state;
    expect(state(c)).toBe('free');
    // nothing chosen yet is not the same as dying
    const none = newCharacter('2014', 'me', 'none');
    expect(quick(none, compute(none, k), k).state).toBe('free');
    expect(remind(none, compute(none, k), k, undefined, undefined)).toEqual([]);
    expect(state(play(c, { turn }))).toBe('turn');
    expect(state(play(c, { turn }), fight())).toBe('turn');
    expect(state(play(c, { turn }), fight({ turn: false }))).toBe('wait');
    expect(state(play(c, { turn, conditions: ['Stunned'] }), fight())).toBe('stuck');
    expect(state(play(c, { hp: 0, conditions: ['Unconscious'] }), fight())).toBe('down');
  });
  it('puts the attack that works from here first, and says how to get there', () => {
    const { c, s, k } = made('2014', 'fighter', 5);
    const at = (feet: number, left = 30) =>
      quick(c, s, k, fight({ left, foes: [{ ...foe, feet }] })).action.filter((x) => x.attack);
    expect(at(5)[0].attack!.range).toBeUndefined();
    expect(at(5)[0].why).toBe('Ogre is in reach');
    expect(at(25)[0].why).toBe('Move 20 ft to reach Ogre');
    expect(at(55, 0)[0].why).not.toContain('reach Ogre');
    expect(quick(c, s, k, fight({ foes: [foe, { ...foe, id: 'g', name: 'Goblin', feet: 30 }] })).near).toBe(
      'Ogre, 5 ft; Goblin, 30 ft',
    );
  });
  it('mixes what it suggests, and leaves out what isn’t for this moment', () => {
    for (const cls of ['cleric', 'wizard', 'druid', 'bard', 'sorcerer']) {
      const { c, s, k } = made('2014', cls, 11);
      const q = quick(play(c, { turn }), s, k, fight());
      const names = q.action.map((x) => x.name);
      expect(names.join(), cls).not.toMatch(/Divine Intervention|Mage Armor|Death Ward|^Aid|,Aid/);
      expect(q.action.filter((x) => x.spell?.spell.level).length, cls).toBeLessThan(4);
      expect(names, cls).not.toContain('Channel Divinity: Turn Undead');
    }
    const { c, s, k } = made('2014', 'cleric', 5);
    const bones = quick(play(c, { turn }), s, k, fight({ foes: [{ ...foe, name: 'Skeleton 2' }] }));
    expect(bones.action.map((x) => x.name)).toContain('Channel Divinity: Turn Undead');
  });
  it('doesn’t suggest a second spell to concentrate on, or one that is running', () => {
    const { c, s, k } = made('2014', 'cleric', 9);
    const held = play(c, { turn, concentration: { spell: 'bless', name: 'Bless', level: 1 } as any });
    const q = quick(held, s, k, fight());
    expect([...q.action, ...q.bonus].filter((x) => x.spell?.spell.concentration)).toEqual([]);
  });
  it('makes an archer step away from someone beside them', () => {
    const { c, s, k } = made('2014', 'ranger', 5);
    const bow = (feet: number) =>
      everything(c, s, k, fight({ foes: [{ ...foe, feet }] })).attacks.find((x) => /bow/i.test(x.name))!;
    expect(bow(5).n).toBeLessThan(bow(40).n);
    expect(bow(5).why).toContain('Harder');
  });
  it('offers only what can still be paid for', () => {
    const { c, s, k } = made('2014', 'wizard', 5);
    const lots = quick(c, s, k, fight());
    expect(lots.action.some((x) => x.spell && x.spell.spell.level > 0)).toBe(true);
    const spent = play(c, { slotsUsed: Object.fromEntries(s.slots.map((n, i) => [i + 1, n])) });
    const none = quick(spent, s, k, fight());
    expect([...none.action, ...none.bonus, ...none.reaction].every((x) => !x.spell?.spell.level)).toBe(true);
    expect(none.action.length).toBeGreaterThan(0);
  });
  it('a warlock’s highest spells have a use of their own', () => {
    const { c, s, k } = made('2014', 'warlock', 15);
    const high = everything(c, s, k).spells.filter((x) => x.spell!.spell.level > 5);
    expect(high.map((x) => x.spell!.spell.level)).toEqual([6, 7, 8]);
    const one = high[0].spell!.from!;
    const spent = K.doAction(c, s, k, one).c;
    expect(everything(spent, s, k).spells.filter((x) => x.spell!.spell.level > 5).length).toBe(2);
    expect(spent.play.pactUsed).toBe(0);
  });
  it('a cleric’s domain spells cost a slot like any other', () => {
    const { c, s, k } = made('2014', 'cleric', 5);
    expect(s.granted.length).toBeGreaterThan(0);
    const spent = play(c, { hp: 5, slotsUsed: Object.fromEntries(s.slots.map((n, i) => [i + 1, n])) });
    expect(everything(spent, s, k).spells.every((x) => x.spell!.spell.level === 0)).toBe(true);
  });
  it('shows healing only to someone who is hurt, or who has a hurt friend', () => {
    const { c, s, k } = made('2014', 'cleric', 5);
    expect(quick(c, s, k, fight()).heal).toEqual([]);
    expect(quick(play(c, { hp: 10 }), s, k, fight()).heal.length).toBeGreaterThan(0);
    const friends = [{ id: 'f', name: 'Tilda', feet: 10, health: 'down' as const, tags: [] }];
    expect(quick(c, s, k, fight({ friends })).heal.length).toBeGreaterThan(0);
    // a fighter's Second Wind does nothing for a friend
    const f = made('2014', 'fighter', 5);
    expect(quick(f.c, f.s, f.k, fight({ friends })).heal).toEqual([]);
  });
  it('finds what ends a condition, and always something plain to do', () => {
    const { c, s, k } = made('2014', 'monk', 7);
    const ways = (x: string) => quick(play(c, { conditions: [x] }), s, k, fight()).conditions[0].ways;
    expect(ways('Frightened')[0].can?.name).toBe('Stillness of Mind');
    expect(ways('Prone')).toEqual([{ text: 'Stand up. It costs half your speed.' }]);
    expect(
      quick(play(c, { conditions: ['Stunned', 'Prone'] }), s, k).conditions.every((x) => x.ways.every((w) => !w.can)),
    ).toBe(true);
  });
  it('keeps a player’s own favorites, in their order, also when they are used up', () => {
    const { c, s, k } = made('2014', 'cleric', 5);
    const keys = choosable(c, s, k).map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    const spell = choosable(c, s, k).find((x) => x.spell && x.spell.spell.level === 1)!.key;
    const names = (x: Character) => favorites(x, s, k).map((y) => y.key);
    let x = togglePin(togglePin(togglePin(c, 'std:Dodge'), spell), keys[0]);
    expect(names(x)).toEqual(['std:Dodge', spell, keys[0]]);
    x = movePin(x, spell, -1, names(x));
    expect(names(x)).toEqual([spell, 'std:Dodge', keys[0]]);
    expect(movePin(x, spell, -1, names(x))).toEqual(x);
    // no slots left: still there, but it can't be cast
    const spent = play(x, { slotsUsed: Object.fromEntries(s.slots.map((n, i) => [i + 1, n])) });
    expect(favorites(spent, s, k)[0]).toMatchObject({ key: spell, off: expect.any(String) });
    // something that is gone leaves no hole, and is remembered
    const lost = { ...x, quick: { pins: ['spell:gone', ...x.quick!.pins] } };
    expect(names(lost)).toEqual([spell, 'std:Dodge', keys[0]]);
    expect(names(movePin(lost, spell, 1, names(lost)))).toEqual(['std:Dodge', spell, keys[0]]);
    // only favorites, saved as it is, and nothing left behind when the last one goes
    expect(checkCharacter(onlyPins(x, true)).quick).toEqual({ pins: x.quick!.pins, only: true });
    expect(names(x).reduce(togglePin, x)).not.toHaveProperty('quick');
    const many = Array.from({ length: MOST_PINS + 5 }, (_, i) => `spell:${i}`).reduce(togglePin, c);
    expect(many.quick!.pins.length).toBe(MOST_PINS);
  });
  it('tells ending a condition from causing one', () => {
    expect(
      endsCondition(
        'You can use your action to end one effect on yourself that is causing you to be charmed or frightened.',
        'Frightened',
      ),
    ).toBe(true);
    expect(endsCondition('You can spend 5 hit points to neutralize one poison affecting it.', 'Poisoned')).toBe(true);
    expect(endsCondition('The target is frightened of you until the end of your next turn.', 'Frightened')).toBe(false);
    expect(
      endsCondition(
        'On a failed save it is frightened for 1 minute. It can repeat the save at the end of each of its turns, ending the effect on a success.',
        'Frightened',
      ),
    ).toBe(false);
    expect(endsCondition('You gain temporary hit points.', 'Poisoned')).toBe(false);
  });
  it('explains everything it lists in a line', () => {
    for (const y of ['2014', '2024'] as const)
      for (const cls of Object.keys(books[y].classes)) {
        const { c, s, k } = made(y, cls, 11);
        const q = quick(play(c, { hp: 5 }), s, k, fight());
        const all = [...q.action, ...q.bonus, ...q.reaction, ...q.extra, ...q.heal];
        expect(q.action.length, `${y} ${cls}`).toBeGreaterThan(0);
        expect(q.action.length, `${y} ${cls}`).toBeLessThan(9);
        for (const x of all) {
          expect(x.why, `${y} ${cls} ${x.name}`).toBeTruthy();
          expect(x.why.length, `${y} ${cls} ${x.name}`).toBeLessThan(125);
        }
        expect(new Set(all.map((x) => x.key)).size, `${y} ${cls} doubles`).toBe(all.length);
        for (const a of playActions(c, s)) expect(gist(a), a.name).not.toMatch(/^\s|undefined|\*\*/);
      }
  });
  it('knows no more than the player’s own turn order and map say', () => {
    const v: any = {
      running: true,
      round: 2,
      next: true,
      combatants: [
        { id: 'a', name: 'Bram', character: 'c1', mine: true, foe: false, active: false, tags: [] },
        { id: 'b', name: 'Tilda', foe: false, active: true, health: 'down', tags: [] },
        { id: 'o', name: 'Ogre', foe: true, active: false, health: 'hurt', tags: [{ text: 'Prone' }] },
        { id: 'g', name: 'Goblin', foe: true, active: false, health: 'down', tags: [] },
      ],
    };
    const m: any = {
      mine: [{ id: 'a', left: 15 }],
      tokens: [
        { id: 'a', x: 1, y: 1, size: 1 },
        { id: 'o', x: 5, y: 1, size: 2 },
      ],
    };
    const a = around('c1', v, m)!;
    expect(a).toMatchObject({ fight: true, turn: false, next: true, round: 2, map: true, left: 15 });
    expect(a.foes).toEqual([{ id: 'o', name: 'Ogre', feet: 20, health: 'hurt', tags: ['Prone'] }]);
    expect(a.friends).toEqual([{ id: 'b', name: 'Tilda', health: 'down', tags: [] }]);
    expect(around('c1', v)!.map).toBe(false);
    expect(around('other', v, m)).toBeUndefined();
    expect(around('c1', null)).toBeUndefined();
  });
});

describe('reminders', () => {
  const tips = (x: ReturnType<typeof made>, c: Character, a?: Around, before?: Character, ba = a) =>
    remind(c, x.s, x.k, a, before && wasOf(before, x.s, ba));
  const kinds = (l: ReturnType<typeof tips>) => l.map((t) => t.kind);

  it('say nothing when nothing has happened', () => {
    for (const cls of Object.keys(c14.classes)) {
      const x = made('2014', cls, 5);
      expect(tips(x, x.c, undefined, x.c), cls).toEqual([]);
      expect(tips(x, play(x.c, { turn }), fight({ turn: false }), play(x.c, { turn })), cls).toEqual([]);
    }
  });
  it('speak up about a condition once it arrives, with what ends it', () => {
    const x = made('2014', 'cleric', 5);
    const c = play(x.c, { conditions: ['Poisoned'], turn });
    x.c.spells[x.s.casters[0].id].prepared.push('lesser-restoration');
    c.spells = x.c.spells;
    const [t] = tips(x, c, fight({ turn: false }), x.c);
    expect(t).toMatchObject({ kind: 'condition Poisoned', title: 'You’re poisoned', now: true });
    expect(t.can?.name).toBe('Lesser Restoration');
    // it was there before: only worth saying again when something can be done about it, on their turn
    expect(tips(x, c, fight({ turn: false }), c)).toEqual([]);
    expect(kinds(tips(x, c, fight(), c))).toContain('condition Poisoned');
  });
  it('suggest starting a rage early, and not once it is on', () => {
    const x = made('2014', 'barbarian', 5);
    const c = play(x.c, { turn });
    expect(kinds(tips(x, c, fight(), c))).toContain('start Rage');
    const rage = playActions(c, x.s).find((a) => a.name === 'Rage')!;
    const on = K.doAction(c, x.s, x.k, rage).c;
    const now = { ...x, s: compute(on, x.k) };
    expect(kinds(tips(now, on, fight(), c))).not.toContain('start Rage');
    expect(kinds(tips(x, c, fight({ round: 6 }), c))).not.toContain('start Rage');
  });
  it('point at healing for someone who is hurt, and for a friend who is down and can be reached', () => {
    const x = made('2014', 'cleric', 5);
    const c = play(x.c, { hp: 5, turn });
    const f = (feet: number) => ({ id: 'f', name: 'Tilda', feet, health: 'down' as const, tags: [] });
    expect(kinds(tips(x, c, fight(), c))).toContain('hurt');
    const ok = tips(x, play(c, { hp: null as any }), fight({ friends: [f(20)] }), c);
    expect(kinds(ok)).toContain('friend down');
    expect(kinds(tips(x, c, fight({ friends: [f(900)] }), c))).not.toContain('friend down');
    expect(kinds(tips(x, c, fight({ turn: false, friends: [f(5)] }), c))).toEqual([]);
  });
  it('mention the reaction for being hit, only when it is still there', () => {
    const x = made('2014', 'rogue', 5);
    const was = play(x.c, { turn });
    const hit = play(x.c, { hp: 10, turn });
    const wait = fight({ turn: false });
    expect(kinds(tips(x, hit, wait, was))).toEqual(['hit Uncanny Dodge']);
    expect(tips(x, play(hit, { turn: { ...turn, reaction: true } }), wait, was)).toEqual([]);
    expect(tips(x, hit, wait, hit)).toEqual([]);
  });
  it('remember the bonus action after the action', () => {
    const x = made('2014', 'bard', 5);
    const c = play(x.c, { turn: { ...turn, action: true } });
    expect(kinds(tips(x, c, fight(), c))).toContain('bonus');
    expect(kinds(tips(x, play(c, { turn: { ...turn, action: true, bonus: true } }), fight(), c))).not.toContain(
      'bonus',
    );
  });
  it('at 0 hit points only the death save counts, and after a fight a rest', () => {
    const x = made('2014', 'fighter', 5);
    const down = play(x.c, { hp: 0, conditions: ['Unconscious'], turn });
    expect(kinds(tips(x, down, fight(), x.c))).toEqual(['down']);
    expect(tips(x, play(down, { death: { success: 3, fail: 0 } }), fight(), down)).toEqual([]);
    const after = play(x.c, { hp: 9, turn: null });
    expect(kinds(tips(x, after, undefined, play(x.c, { hp: 9, turn })))).toEqual(['rest']);
    expect(tips(x, after, undefined, after)).toEqual([]);
    expect(tips(x, play(x.c, { turn: null }), undefined, play(x.c, { turn }))).toEqual([]);
  });
  it('come one at a time: nothing twice, nothing unwanted, and one hint a turn', () => {
    const tip = (kind: string, now?: true) => ({ kind, key: kind, title: '', text: '', now });
    const list = [tip('hurt', true), tip('start Rage'), tip('bonus')];
    const none: Said = { keys: [] };
    expect(choose(list, none, [], 't1')?.kind).toBe('hurt');
    expect(choose(list, { keys: ['hurt'] }, [], 't1')?.kind).toBe('start Rage');
    expect(choose(list, { keys: ['hurt'] }, ['start Rage'], 't1')?.kind).toBe('bonus');
    expect(choose(list, { keys: ['hurt'], quiet: 't1' }, [], 't1')).toBeUndefined();
    expect(choose(list, { keys: [], quiet: 't1' }, [], 't1')?.kind).toBe('hurt');
    expect(choose(list, { keys: ['hurt'], quiet: 't1' }, [], 't2')?.kind).toBe('start Rage');
    expect(rank(tip('down', true))).toBeLessThan(rank(tip('condition Prone', true)));
    expect(rank(tip('hurt', true))).toBeLessThan(rank(tip('bonus')));
  });
  it('forget what is over, and take back a note that no longer fits', () => {
    const x = made('2014', 'cleric', 5);
    const c = play(x.c, { hp: 5, conditions: ['Prone'], turn });
    const said: Said = { keys: ['condition Prone', 'hurt', 'start Rage', 'rest'] };
    expect(settle(said, c, x.s, true).keys).toEqual(['condition Prone', 'hurt', 'start Rage']);
    expect(settle(said, play(x.c, {}), x.s, false).keys).toEqual(['rest']);
    const hurt = tips(x, c, fight(), c).find((t) => t.kind === 'hurt')!;
    expect(still(hurt, c, x.s, fight())).toBe(true);
    expect(still(hurt, play(c, { hp: 30 }), x.s, fight())).toBe(false);
    expect(still(hurt, c, x.s, fight({ turn: false }))).toBe(false);
    expect(still(hurt, play(c, { conditions: ['Stunned'] }), x.s, fight())).toBe(false);
  });
});

describe('on a profile', () => {
  const t = testApp('assist');
  it('says which help someone wants, or that they were never asked', async () => {
    const add = (name: string, help?: unknown) => t.call('POST', 'profiles', { name, help });
    const a = await add('Ann', ['remind', 'picks']);
    expect([...a.body.help].sort()).toEqual(['picks', 'remind']);
    expect((await add('Bo')).body.help).toBeUndefined();
    expect((await add('Cy', [])).body.help).toEqual([]);
    expect((await add('Di', ['everything'])).status).toBe(400);
    expect((await add('Ed', 'picks')).status).toBe(400);
    const mine = async () => (await t.call('GET', 'state', undefined, a.cookie)).body.me.help;
    const set = (b: object) => t.call('PATCH', `profiles/${a.body.id}`, b, a.cookie);
    await set({ name: 'Anna' });
    expect((await mine()).length).toBe(2);
    await set({ help: [] });
    expect(await mine()).toEqual([]);
    expect((await set({ help: ['nope'] })).status).toBe(400);
  });
});
