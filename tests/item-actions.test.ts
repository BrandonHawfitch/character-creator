/** Items whose powers are buttons: attacks, saves, effects on whoever uses them, and uses shared between two of them. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playActions } from '../shared/actions.ts';
import * as K from '../shared/combat.ts';
import { compute, mergePacks } from '../shared/engine.ts';
import { checkPack } from '../shared/schema.ts';
import type { Character, Pack } from '../shared/types.ts';
import { testApp } from './app.ts';
import { gear, make } from './helpers.ts';

const pack = (): Pack => ({
  format: 'loreforge.pack',
  version: 1,
  id: 'test-things',
  name: 'Test things',
  edition: '2014',
  items: [
    {
      id: 'storm-ring',
      name: 'Storm Ring',
      text: 'Hums.',
      kind: 'magic',
      resources: [{ id: 'storm', name: 'Storm', max: '3', reset: 'long' }],
      actions: [
        {
          id: 'bolt',
          name: 'Bolt',
          time: 'action',
          attack: 'prof + str + 1',
          roll: '2d10',
          effect: 'damage',
          damageType: 'lightning',
          uses: 'storm',
        },
        { id: 'wave', name: 'Wave', time: 'action', save: 'str', dc: '8 + prof + str', uses: 'storm', cost: '2' },
        { id: 'veil', name: 'Veil', time: 'bonus', condition: 'Invisible' },
        { id: 'ward', name: 'Ward', time: 'reaction', buff: 'warded' },
        { id: 'stance', name: 'Stance', time: 'bonus', buff: 'steady' },
      ],
      buffs: [
        { id: 'warded', name: 'Warded', brief: true, effects: [{ type: 'bonus', target: 'ac', value: '5' }] },
        { id: 'steady', name: 'Steady', effects: [{ type: 'bonus', target: 'speed', value: '10' }] },
      ],
    },
  ],
});
const book = JSON.parse(fs.readFileSync(new URL('../content/srd-2014.json', import.meta.url), 'utf8')) as Pack;
const content = mergePacks('2014', [book, checkPack(pack())]);
const wearer = () =>
  K.startTurns(make('2014', 'fighter', 5, [16, 12, 14, 8, 10, 10], {}, { inventory: gear('storm-ring') }));
const act = (c: Character, name: string) => {
  const a = playActions(c, compute(c, content)).find((x) => x.name === name);
  if (!a) throw new Error(`No button for ${name}`);
  return a;
};
const use = (c: Character, name: string) => K.doAction(c, compute(c, content), content, act(c, name));

describe('what an item can do', () => {
  it('works out the attack bonus and the save from whoever carries it', () => {
    // level 5, Strength 17 for a human: +3 and +3
    expect(act(wearer(), 'Bolt').attack).toBe(7);
    expect(act(wearer(), 'Wave')).toMatchObject({ save: 'str', dc: 14 });
  });
  it('two powers can share one supply, at different prices', () => {
    const once = use(wearer(), 'Bolt');
    expect(once.note).toBeUndefined();
    const twice = use(K.nextTurn(once.c), 'Wave');
    expect(act(twice.c, 'Bolt').uses?.left).toBe(0);
    const none = use(K.nextTurn(twice.c), 'Bolt');
    expect(none.note).toBeTruthy();
    expect(none.c.play.resourcesUsed).toEqual(twice.c.play.resourcesUsed);
  });
  it('puts a condition on whoever uses it', () => {
    expect(use(wearer(), 'Veil').c.play.conditions).toContain('Invisible');
  });
  it('a brief effect ends when their next turn starts, and another stays', () => {
    const before = compute(wearer(), content);
    let c = use(use(wearer(), 'Ward').c, 'Stance').c;
    const s = compute(c, content);
    expect([s.ac.value - before.ac.value, s.speed.value - before.speed.value]).toEqual([5, 10]);
    c = K.nextTurn(c, s.buffs);
    const after = compute(c, content);
    expect([after.ac.value - before.ac.value, after.speed.value - before.speed.value]).toEqual([0, 10]);
  });
  it('a formula with a mistake in it is refused when the pack is read', () => {
    const p = pack();
    p.items![0].actions![0].attack = 'prof +* str';
    expect(() => checkPack(p)).toThrow();
  });
});

const { app, url, call, join, fighter } = testApp('item-actions');

it('at the table: open pages hear of new content, and the DM sees what was used', async () => {
  const dm = await join('Dee');
  const ann = await join('Ann');
  // Ann has a page open
  const stop = new AbortController();
  const live = await fetch(url('live'), { headers: { cookie: ann.cookie }, signal: stop.signal });
  const heard: string[] = [];
  void (async () => {
    const r = live.body!.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await r.read();
      if (done) return;
      heard.push(value);
    }
  })().catch(() => {});
  expect((await call('POST', 'packs/whole', pack(), dm.cookie)).status).toBe(200);
  await expect.poll(() => heard.join('')).toContain('event: content');
  stop.abort();

  const c = await fighter(ann, 'Aria');
  const id = (await call('POST', 'fights', { name: 'Arena', edition: '2014' }, dm.cookie)).body.id;
  const op = (o: unknown) => call('POST', `fights/${id}/do`, o, dm.cookie);
  await op({ do: 'add-characters', ids: [c] });
  await op({ do: 'add-quick', name: 'Wolf', hp: 11, ac: 13, init: 2, side: 'foe' });
  await op({ do: 'start' });
  const full = async () => (await call('GET', `fights/${id}`, undefined, dm.cookie)).body;
  expect((await full()).deeds).toEqual([]);
  // she presses the button on her own sheet
  let sheet: Character = app.store.characters.get(c)!;
  sheet = { ...sheet, inventory: gear('storm-ring') };
  const done = K.doAction(sheet, compute(sheet, content), content, act(sheet, 'Bolt')).c;
  expect((await call('PUT', `characters/${c}`, done, ann.cookie)).status).toBe(200);
  expect((await full()).deeds).toMatchObject([{ text: expect.stringMatching(/^Aria: Used Bolt/) }]);
  // rivals aren't told
  const ben = await join('Ben');
  expect(JSON.stringify((await call('GET', 'table', undefined, ben.cookie)).body)).not.toContain('Bolt');
});
