/** Resting: what came back, what ended, and what may be changed. */
import { describe, expect, it } from 'vitest';
import * as K from '../shared/combat.ts';
import { compute, mergePacks } from '../shared/engine.ts';
import { recoverable, restChanges, type RestKind, restSays, restSeen } from '../shared/rest.ts';
import { checkCharacter } from '../shared/schema.ts';
import type { Character, Feature, Pack } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24, make } from './helpers.ts';

const at = (c: Character) => (c.edition === '2024' ? c24 : c14);
const sheet = (c: Character) => compute(c, at(c));
const can = (c: Character, k: RestKind) => restChanges(c, sheet(c), k);
const used = (c: Character, p: Partial<Character['play']>): Character => ({ ...c, play: { ...c.play, ...p } });
const abil = [10, 14, 14, 16, 14, 14];
const back = (c: Character) => Object.fromEntries(c.play.rest!.back.map((b) => [b.name, [b.from, b.to]]));

describe('what came back', () => {
  it('is kept on the sheet until it was read', () => {
    const c = used(make('2014', 'wizard', 5, abil), {
      hp: 12,
      temp: 4,
      slotsUsed: { 1: 2, 3: 2 },
      hitDiceUsed: { d6: 4 },
      exhaustion: 2,
      resourcesUsed: { 'arcane-recovery': 1 },
      concentration: { spell: 'fly', name: 'Fly' },
      buffs: ['mage-armor'],
    });
    const s = sheet(c);
    const long = K.longRest(c, s);
    expect(back(long)).toEqual({
      'Hit points': [12, s.hp.value],
      'Level 1 spell slots': [2, 4],
      'Level 3 spell slots': [0, 2],
      'Arcane Recovery': [0, 1],
      'Hit Dice (d6)': [1, 3],
      Exhaustion: [2, 1],
    });
    expect(long.play.rest).toMatchObject({
      kind: 'long',
      gone: ['Fly (concentration)', expect.stringMatching(/mage armor/i), 'Temporary hit points'],
    });
    expect(checkCharacter(long).play.rest).toEqual(long.play.rest);
    expect(restSeen(long).play).not.toHaveProperty('rest');
    // nothing used up, nothing to say
    expect(K.longRest(restSeen(long), s).play.rest!.back).toEqual([
      { name: 'Hit Dice (d6)', from: 3, to: 5 },
      { name: 'Exhaustion', from: 1, to: 0 },
    ]);
  });
  it('counts the Hit Dice of a short rest as part of it', () => {
    const c = used(make('2014', 'fighter', 5, abil), { hp: 10, resourcesUsed: { 'second-wind': 1 } });
    const s = sheet(c);
    const rolled = K.spendHitDie(c, s, 10, 9);
    expect(back(K.shortRest(rolled, s, 10))).toEqual({
      'Hit points': [10, K.currentHp(rolled, s)],
      'Second Wind': [0, 1],
    });
    expect(back(K.shortRest(rolled, s))).not.toHaveProperty('Hit points');
  });
});

describe('what may be changed', () => {
  it('knows whose prepared spells change, and how many', () => {
    const of = (e: '2014' | '2024', k: string, kind: RestKind = 'long') =>
      can(make(e, k, 6, abil), kind).prepare.map((p) => `${p.many}${p.cantrip ? '+cantrip' : ''}`);
    expect(['cleric', 'druid', 'paladin', 'wizard'].flatMap((k) => of('2014', k))).toEqual([
      'any',
      'any',
      'any',
      'any',
    ]);
    expect(['bard', 'sorcerer', 'warlock', 'ranger', 'fighter'].flatMap((k) => of('2014', k))).toEqual([]);
    expect(of('2014', 'wizard', 'short')).toEqual([]);
    expect(['cleric', 'paladin', 'ranger', 'wizard'].map((k) => of('2024', k)[0])).toEqual([
      'any',
      'one',
      'one',
      'any+cantrip',
    ]);
    expect(['bard', 'sorcerer', 'warlock'].flatMap((k) => of('2024', k))).toEqual([]);
    expect(of('2024', 'wizard', 'short')).toEqual(['one']);
  });
  it('offers the choices that features let you make again', () => {
    const labels = (c: Character, k: RestKind) => can(c, k).slots.map((x) => x.choice.label);
    expect(labels(make('2024', 'fighter', 1, abil), 'long')).toEqual(['Weapon mastery']);
    expect(labels(make('2024', 'fighter', 1, abil), 'short')).toEqual([]);
    const hunter = make('2024', 'ranger', 7, abil, { choices: { 'ranger/subclass': ['hunter'] } } as never);
    expect(labels(hunter, 'short')).toEqual(['Hunter’s Prey', 'Defensive Tactics'].map((x) => x.replace('’', "'")));
    // choices made for good aren't among them
    expect(labels(make('2014', 'fighter', 20, abil), 'long')).toEqual([]);
    expect(labels(make('2014', 'rogue', 20, abil), 'long')).toEqual([]);
  });
  it('gives the Fiend’s warlock a resistance to choose', () => {
    const fiend = Object.values(c14.subclasses).find((x) => x.name === 'The Fiend')!;
    const c = make('2014', 'warlock', 10, abil, {
      choices: { 'warlock/subclass': [fiend.id], [`${fiend.id}/fiendish-resilience`]: ['cold'] },
    } as never);
    const [slot] = can(c, 'short').slots;
    expect(slot).toMatchObject({ rest: 'short', chosen: ['cold'], choice: { label: 'Resistance' } });
    expect(sheet(c).defenses).toContainEqual(expect.objectContaining({ kind: 'resistance', value: 'cold' }));
  });
  it('tells permission from limits', () => {
    const say = (t: string) => restSays(t).map((x) => x.at);
    expect(say('You can change it whenever you finish a short or long rest.')).toEqual(['short']);
    expect(say('Whenever you finish a Long Rest, you can replace that option with another.')).toEqual(['long']);
    expect(say('Once you choose, you can’t choose another until you finish a long rest.')).toEqual([]);
    expect(say('You regain all expended uses when you finish a long rest, and choose a target.')).toEqual([]);
    expect(say('When you finish a long rest, you regain it.')).toEqual([]);
    expect(say('When you gain a level, you can replace one spell.')).toEqual([]);
  });
});

describe('features that only texts describe', () => {
  const f = (name: string, text: string, level = 1): Feature => ({
    id: name.toLowerCase().replace(/\W+/g, '-'),
    name,
    level,
    text,
  });
  const pack = {
    format: 'loreforge.pack',
    version: 1,
    id: 'own',
    name: 'Own',
    edition: '2014',
    source: 'Test',
    subclasses: [
      {
        id: 'moth',
        name: 'Moth',
        classId: 'fighter',
        features: [
          f('Whispers of the Dead', 'Whenever you finish a short or long rest, you can choose one skill to know.', 3),
          f(
            'Bestial Soul',
            'When you finish a short or long rest, choose one of these:\n- **Swim.** You swim.\n- **Climb.** You climb.\n- **Jump.** You jump.',
            3,
          ),
          f('Hex Warrior', 'Whenever you finish a long rest, you can touch one weapon and choose it.', 3),
          f('Moth Dust', 'When you finish a long rest, you can choose a scent. It smells.', 3),
        ],
      },
    ],
  } as unknown as Pack;
  const own = mergePacks('2014', [...packs(), pack]);
  function packs(): Pack[] {
    return [
      {
        format: 'loreforge.pack',
        version: 1,
        id: 'srd',
        name: 'SRD',
        edition: '2014',
        source: 'SRD',
        classes: Object.values(c14.classes),
        items: Object.values(c14.items),
      } as unknown as Pack,
    ];
  }
  const c: Character = {
    ...make('2014', 'fighter', 5, [10, 12, 14, 8, 10, 18], {
      choices: {
        'fighter/subclass': ['moth'],
        'moth/whispers-of-the-dead': ['stealth'],
        'moth/bestial-soul': ['climb'],
      },
    } as never),
    inventory: [
      { id: 'a', item: 'longsword', qty: 1, equipped: true },
      { id: 'b', item: 'greatsword', qty: 1 },
    ],
  };
  it('get their choices, and those do something', () => {
    const s = compute(c, own);
    expect(s.skills.stealth.prof).toBe(1);
    expect(s.speeds.climb).toBe(30);
    const x = restChanges(c, s, 'long');
    expect(x.slots.map((y) => [y.choice.label, y.chosen[0]])).toEqual([
      ['Skill or tool from the dead', 'stealth'],
      ['Bestial Soul', 'climb'],
    ]);
    expect(x.makes).toEqual(['Hex Warrior']);
    // what only the text knows is at least said
    expect(x.says).toEqual([{ name: 'Moth Dust', text: 'When you finish a long rest, you can choose a scent.' }]);
  });
  it('lets a hexed weapon use Charisma until the next long rest', async () => {
    const { make: craft, spare } = await import('../shared/craft.ts');
    const s = compute(c, own);
    const m = s.makes[0];
    expect(spare(c, own, m).map((x) => x.name)).toEqual(['Longsword']);
    expect(s.attacks.find((a) => a.name.startsWith('Longsword'))!.toHit.value).toBe(3);
    let n = 0;
    const hexed = craft(c, own, s, m, { entry: 'a' } as never, () => `m${++n}`);
    const h = 'c' in hexed ? (hexed as { c: Character }).c : (hexed as Character);
    const t = compute(h, own);
    expect(t.attacks.find((a) => a.name.startsWith('Longsword'))!.toHit.value).toBe(7);
    const after = K.longRest(h, t);
    expect(after.play.rest!.gone).toContain('Hex Warrior');
    expect(compute(after, own).attacks.find((a) => a.name.startsWith('Longsword'))!.toHit.value).toBe(3);
  });
});

it('brings back chosen slots once, within the levels allowed', () => {
  const c = used(make('2014', 'wizard', 9, abil), { slotsUsed: { 1: 3, 2: 1, 5: 1 } });
  const s = sheet(c);
  const rested = K.shortRest(c, s);
  const [r] = restChanges(rested, s, 'short').recover;
  expect(r).toMatchObject({ name: 'Arcane Recovery', levels: 5, max: 5 });
  expect(recoverable(rested, s, r)).toEqual([
    { level: 1, spent: 3 },
    { level: 2, spent: 1 },
    { level: 5, spent: 1 },
  ]);
  expect(K.recover(rested, s, r, { 5: 1, 1: 1 })).toBe(rested);
  const out = K.recover(rested, s, r, { 1: 3, 2: 1 });
  expect(out.play).toMatchObject({ slotsUsed: { 5: 1 }, resourcesUsed: { 'arcane-recovery': 1 } });
  expect(back(out)).toMatchObject({ 'Level 1 spell slots': [1, 4], 'Level 2 spell slots': [2, 3] });
  expect(restChanges(out, s, 'short').recover).toEqual([]);
  expect(restChanges(K.longRest(out, s), s, 'long').recover).toEqual([]);
  // slots of 6th level and higher never come back this way
  const old = used(make('2014', 'wizard', 20, abil), { slotsUsed: { 6: 1, 1: 1 } });
  const [q] = restChanges(old, sheet(old), 'short').recover;
  expect(recoverable(old, sheet(old), q)).toEqual([{ level: 1, spent: 1 }]);
  const druid = make('2024', 'druid', 6, abil, { choices: { 'druid/subclass': [land()] } } as never);
  expect(restChanges(druid, sheet(druid), 'short').recover).toMatchObject([{ name: 'Natural Recovery', levels: 3 }]);
  function land() {
    return Object.values(c24.subclasses).find((x) => x.name === 'Circle of the Land')!.id;
  }
});

const { call, join } = testApp('rest');
it('a rest the DM gives everybody waits on each sheet', async () => {
  const dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
  const ann = await join('Ann');
  const c = (
    await call(
      'POST',
      'characters',
      { ...used(make('2014', 'fighter', 3, abil), { hp: 5 }), id: 'new', name: 'Mira' },
      ann.cookie,
    )
  ).body as Character;
  expect((await call('POST', 'party/do', { ids: [c.id], do: 'long' }, dm)).status).toBe(200);
  const after = (await call('GET', `characters/${c.id}`, undefined, ann.cookie)).body as Character;
  expect(after.play.rest).toMatchObject({ kind: 'long', back: [{ name: 'Hit points', from: 5 }] });
});
