/** Shops, free supplies, and things lying on the map: nothing is made or lost, whoever is quicker. */
import { describe, expect, it } from 'vitest';
import { compute } from '../shared/engine.ts';
import type { MapView } from '../shared/map/index.ts';
import {
  type Coins,
  COIN,
  gain,
  money,
  pay,
  type Stalls,
  stow,
  type Supply,
  unstow,
  valueOf,
  worth,
} from '../shared/supplies.ts';
import { fill, stocks } from '../shared/stock.ts';
import { type Character, newCharacter } from '../shared/types.ts';
import { testApp } from './app.ts';
import { c14, c24 } from './helpers.ts';

const purse = (p: Partial<Coins>): Coins => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...p });

describe('money', () => {
  it('pays exactly, breaks a coin only when it must, and never goes below nothing', () => {
    expect(pay(purse({ gp: 10 }), 250)).toEqual(purse({ gp: 7, sp: 5 }));
    expect(pay(purse({ pp: 1 }), 1)).toEqual(purse({ gp: 9, sp: 9, cp: 9 }));
    expect(pay(purse({ sp: 4 }), 50)).toBeNull();
    let seed = 7;
    const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 3000; i++) {
      const have = purse(Object.fromEntries(COIN.map(([k]) => [k, r(6)])));
      const cost = r(3000);
      const left = pay(have, cost);
      if (worth(have) < cost) expect(left).toBeNull();
      else {
        expect(worth(left!)).toBe(worth(have) - cost);
        expect(Math.min(...Object.values(left!))).toBeGreaterThanOrEqual(0);
      }
      expect(worth(gain(have, cost))).toBe(worth(have) + cost);
    }
  });
  it('knows what things usually cost', () => {
    expect(valueOf(c14.items.longsword)).toBe(1500);
    expect(valueOf(c14.items['potion-of-healing-common'])).toBe(5000);
    // twenty arrows for a gold piece
    expect(valueOf({ id: 'x', name: 'Arrows', kind: 'gear', cost: '1 gp for 20' })).toBe(5);
    expect(valueOf({ id: 'x', name: 'Odd ring', kind: 'magic', rarity: 'Rarity Varies' })).toBeUndefined();
    expect(money(1255)).toBe('12 gp 5 sp 5 cp');
    expect(money(0)).toBe('free');
  });
  it('puts more of the same together, and takes back only what is there', () => {
    const c = { ...newCharacter('2014', 'me', 'x'), inventory: [{ id: 'a', item: 'torch', qty: 2 }] };
    const more = stow(c, { item: 'torch', name: 'Torch' }, 3, 'b');
    expect(more.inventory).toEqual([{ id: 'a', item: 'torch', qty: 5 }]);
    expect(unstow(more, { item: 'torch', name: 'Torch' }, 5, 'b')!.inventory).toEqual([]);
    expect(unstow(more, { item: 'torch', name: 'Torch' }, 6, 'b')).toBeNull();
    expect(stow(c, { name: 'A purse', cp: 150 }, 2, 'x').coins.gp).toBe(3);
  });
});

describe('ready-made stock', () => {
  for (const k of [c14, c24])
    it(`holds the ordinary things, each once, and nothing magic (${k.edition})`, () => {
      const sets = stocks(k);
      const all = sets.flatMap((s) => s.items);
      expect(new Set(all).size).toBe(all.length);
      expect(sets.every((s) => s.items.length)).toBe(true);
      const basic = fill(
        sets.filter((s) => s.basic),
        [],
      );
      expect(basic.length).toBeGreaterThan(130);
      expect(basic.length).toBeLessThan(400);
      expect(all.length).toBeLessThanOrEqual(400);
      expect(basic.filter((i) => i.rarity || i.kind === 'magic' || i.attunement)).toEqual([]);
      expect(all.every((i) => valueOf(i) !== undefined)).toBe(true);
      const names = basic.map((i) => i.name).join();
      for (const x of ['Dagger', 'Shield', 'Rope', 'Torch', 'Backpack', 'Thieves']) expect(names).toContain(x);
      expect(names).not.toMatch(/Pistol|Warhorse|Potion|Acid/);
      // every ordinary thing with a price is in one of them
      const left = Object.values(k.items).filter(
        (i) => !i.rarity && i.kind !== 'magic' && valueOf(i) !== undefined && !all.includes(i),
      );
      expect(left.map((i) => i.name)).toEqual([]);
    });
  it('adds nothing twice, and nothing above the limit', () => {
    const sets = stocks(c14).filter((s) => s.id === 'armor');
    const l = fill(sets, [{ item: 'shield' }], 10000);
    expect(l.map((i) => i.id)).not.toContain('shield');
    expect(l.map((i) => i.id)).not.toContain('plate-armor');
    expect(l.map((i) => i.id)).toContain('chain-mail');
    expect(
      fill(
        sets,
        fill(sets, []).map((i) => ({ item: i.id })),
      ),
    ).toEqual([]);
  });
});

describe('shops and supplies', () => {
  const { call, raw } = testApp('supplies');
  let dm = '';
  let ann = '';
  let bob = '';
  let a: Character;
  let b: Character;
  const get = async (id: string) => (await call('GET', `characters/${id}`, undefined, dm)).body as Character;
  const op = async (x: object, who = dm) => call('POST', 'supplies', x, who);
  const shop = async (id: string) =>
    ((await call('GET', 'supplies', undefined, dm)).body as Supply[]).find((s) => s.id === id)!;
  const add = async (kind: string, name: string) => {
    const l = (await op({ do: 'new', kind, edition: '2014', name })).body as Supply[];
    return l.at(-1)!.id;
  };
  const seen = async (c: Character, who: string) =>
    (await call('GET', `supplies/for/${c.id}`, undefined, who)).body as Stalls;
  const who = async (cookie: string, name: string) => {
    const c = newCharacter('2014', '', 'new');
    return (
      await call(
        'POST',
        'characters',
        {
          ...c,
          name,
          coins: purse({ gp: 20 }),
          build: { ...c.build, levels: [{ class: 'fighter', hp: 'max' }], done: true },
        },
        cookie,
      )
    ).body as Character;
  };
  it('sells, counts what is left, and keeps to the limits', async () => {
    dm = (await call('POST', 'profiles', { name: 'Dee' })).cookie;
    ann = (await call('POST', 'profiles', { name: 'Ann' })).cookie;
    bob = (await call('POST', 'profiles', { name: 'Bob' })).cookie;
    const mine = (await call('GET', 'state', undefined, ann)).body;
    if (!mine.campaign)
      for (const x of [ann, bob]) await call('POST', `campaigns/${mine.campaigns[0]?.id}/join`, {}, x);
    a = await who(ann, 'Ada');
    b = await who(bob, 'Bo');
    const s = await add('shop', 'The Anvil');
    await op({
      do: 'wares',
      id: s,
      put: [
        { id: 'dag', item: 'dagger', name: 'Dagger', qty: 3, each: 2 },
        { id: 'odd', name: 'Lucky button', price: 5 },
      ],
    });
    // closed: nobody sees it, or can use it
    expect((await seen(a, ann)).stalls).toEqual([]);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'dag', n: 1 }, ann)).status).toBe(409);
    await op({ do: 'set', id: s, put: { open: true } });
    expect((await seen(a, ann)).stalls[0].wares).toEqual([
      { id: 'dag', item: 'dagger', name: 'Dagger', qty: 3, price: 200, most: 2 },
      { id: 'odd', name: 'Lucky button', price: 5, most: 999 },
    ]);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'dag', n: 2 }, ann)).status).toBe(200);
    expect((await get(a.id)).coins.gp).toBe(16);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'dag', n: 1 }, ann)).status).toBe(409);
    // two at once, for the last one
    const both = await Promise.all([
      op({ do: 'take', id: s, char: b.id, ware: 'dag', n: 1 }, bob),
      op({ do: 'take', id: s, char: b.id, ware: 'dag', n: 1 }, bob),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await shop(s)).wares[0].qty).toBe(0);
    expect((await get(b.id)).inventory).toEqual([expect.objectContaining({ item: 'dagger', qty: 1 })]);
    // too dear, or somebody else's purse
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'odd', n: 999 }, ann)).status).toBe(409);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'odd', n: 1 }, bob)).status).toBe(403);
    expect((await op({ do: 'set', id: s, put: { open: false } }, ann)).status).toBe(403);
    expect((await call('GET', 'supplies', undefined, ann)).status).toBe(403);
  });
  it('takes a sale back with its money, once', async () => {
    const [s] = (await call('GET', 'supplies', undefined, dm)).body as Supply[];
    const deal = s.log.find((d) => d.who === a.id)!;
    expect((await op({ do: 'back', id: s.id, deal: deal.id })).status).toBe(200);
    expect((await get(a.id)).inventory).toEqual([]);
    expect(worth((await get(a.id)).coins)).toBe(2000);
    expect((await shop(s.id)).wares[0].qty).toBe(2);
    expect((await op({ do: 'back', id: s.id, deal: deal.id })).status).toBe(409);
    // and they may buy them again
    expect((await seen(a, ann)).stalls[0].wares[0].most).toBe(2);
  });
  it('buys what it is offered, and puts it up for sale', async () => {
    const [s] = (await call('GET', 'supplies', undefined, dm)).body as Supply[];
    const x = await get(b.id);
    const [w] = (await seen(b, bob)).stalls[0].wants;
    expect(w).toMatchObject({ name: 'Dagger', price: 100 });
    expect((await op({ do: 'give', id: s.id, char: b.id, entry: w.id, n: 1 }, bob)).status).toBe(200);
    expect(worth((await get(b.id)).coins)).toBe(worth(x.coins) + 100);
    expect((await get(b.id)).inventory).toEqual([]);
    expect((await shop(s.id)).wares[0].qty).toBe(3);
  });
  it('a supply is free, up to so many things each, and only for whom it is meant', async () => {
    const s = await add('supply', 'Camp stores');
    await op({
      do: 'wares',
      id: s,
      put: [
        { id: 'r', item: 'rations-1-day', name: 'Rations' },
        { id: 't', item: 'torch', name: 'Torch', qty: 10 },
      ],
    });
    await op({ do: 'set', id: s, put: { open: true, most: 3, who: [a.id] } });
    expect((await seen(b, bob)).stalls.some((x) => x.id === s)).toBe(false);
    const before = worth((await get(a.id)).coins);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 't', n: 2 }, ann)).status).toBe(200);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'r', n: 2 }, ann)).status).toBe(409);
    expect((await op({ do: 'take', id: s, char: a.id, ware: 'r', n: 1 }, ann)).status).toBe(200);
    expect(worth((await get(a.id)).coins)).toBe(before);
    await op({ do: 'fresh', id: s });
    expect((await seen(a, ann)).stalls.find((x) => x.id === s)!.left).toBe(3);
  });
  it('on the map: a pile and a counter work only from beside them', async () => {
    const s = (await call('GET', 'supplies', undefined, dm)).body.find(
      (x: Supply) => x.name === 'Camp stores',
    ) as Supply;
    await op({ do: 'set', id: s.id, put: { here: true, who: [], most: 0 } });
    const f = (await call('POST', 'fights', { name: 'Camp', edition: '2014', place: true }, dm)).body.id;
    const run = (x: object) => call('POST', `fights/${f}/do`, x, dm);
    const map = (x: object) => run({ do: 'map', map: x });
    await map({ m: 'new', cols: 12, rows: 12 });
    await run({ do: 'add-characters', ids: [a.id, b.id] });
    const e = (await call('GET', `fights/${f}`, undefined, dm)).body.e;
    const [ca, cb] = [a, b].map((x) => e.combatants.find((y: any) => y.character === x.id).id);
    await map({ m: 'place', at: { [ca]: [1, 1], [cb]: [8, 8] } });
    const thing = { color: '#aa8844', x: 2, y: 1 };
    await map({
      m: 'thing',
      put: {
        ...thing,
        id: 'pile',
        name: 'Old chest',
        items: [
          { id: 'p', item: 'potion-of-healing-common', name: 'Potion of Healing', qty: 2 },
          { id: 'g', name: '25 gp', qty: 1, cp: 2500 },
        ],
      },
    });
    await map({ m: 'thing', put: { ...thing, id: 'desk', name: 'Quartermaster', fixed: true, supply: s.id } });
    expect((await call('POST', 'table/show', { id: f, open: true }, dm)).status).toBe(200);
    const view = async (cookie: string) => (await call('GET', 'table/map', undefined, cookie)).body.map as MapView;
    const [va, vb] = [await view(ann), await view(bob)];
    expect(va.things!.find((t) => t.id === 'pile')!.items).toHaveLength(2);
    expect(va.things!.find((t) => t.id === 'desk')!.supply).toBe(s.id);
    // Bo sees that something is there, but not what
    expect(JSON.stringify(vb)).not.toContain('Potion');
    expect((await seen(a, ann)).stalls.find((x) => x.id === s.id)!.far).toBeUndefined();
    expect((await seen(b, bob)).stalls.find((x) => x.id === s.id)).toMatchObject({ far: true, wares: [] });
    expect((await op({ do: 'take', id: s.id, char: b.id, ware: 't', n: 1 }, bob)).status).toBe(409);
    const loot = (id: string, picks: object[], cookie: string) =>
      call('POST', 'table', { do: 'map', map: { m: 'loot', id, thing: 'pile', picks } }, cookie);
    expect((await loot(cb, [{ id: 'p', n: 1 }], bob)).status).toBe(409);
    const gp = worth((await get(a.id)).coins);
    expect(
      (
        await loot(
          ca,
          [
            { id: 'p', n: 1 },
            { id: 'g', n: 1 },
          ],
          ann,
        )
      ).status,
    ).toBe(200);
    const has = await get(a.id);
    expect(has.inventory.find((x) => x.item === 'potion-of-healing-common')!.qty).toBe(1);
    expect(worth(has.coins)).toBe(gp + 2500);
    expect((await loot(ca, [{ id: 'g', n: 1 }], ann)).status).toBe(409);
    // asking for more than there is takes what is left, and the empty pile is gone
    expect((await loot(ca, [{ id: 'p', n: 9 }], ann)).status).toBe(200);
    expect((await get(a.id)).inventory.find((x) => x.item === 'potion-of-healing-common')!.qty).toBe(2);
    expect((await view(ann)).things!.map((t) => t.id)).toEqual(['desk']);
    expect(compute(await get(a.id), c14).warnings).toBeDefined();
  });
  it('in a fight the DM can undo what was taken from a pile: it is back, and off the sheet', async () => {
    const f = (await call('POST', 'fights', { name: 'Vault', edition: '2014' }, dm)).body.id;
    const run = (x: object) => call('POST', `fights/${f}/do`, x, dm);
    await run({ do: 'map', map: { m: 'new', cols: 6, rows: 6 } });
    await run({ do: 'add-characters', ids: [a.id] });
    const e = (await call('GET', `fights/${f}`, undefined, dm)).body.e;
    const me = e.combatants[0].id;
    await run({ do: 'map', map: { m: 'place', at: { [me]: [1, 1] } } });
    // one of these had another id before an update; the other isn't in the library at all
    const items = [
      { id: 'o', item: 'an-old-id', name: 'Longsword', qty: 1 },
      { id: 'g', item: 'gone-for-good', name: 'Clockwork owl', qty: 1 },
    ];
    await run({ do: 'map', map: { m: 'thing', put: { id: 'v', name: 'Vault', color: '#aa8844', x: 2, y: 1, items } } });
    await run({ do: 'start', rolls: { [me]: 10 } });
    await call('POST', 'table/show', { id: f, open: true }, dm);
    const before = await get(a.id);
    const picks = items.map((x) => ({ id: x.id, n: 1 }));
    const r = await call('POST', 'table', { do: 'map', map: { m: 'loot', id: me, thing: 'v', picks } }, ann);
    expect(r.status).toBe(200);
    const has = (await get(a.id)).inventory;
    expect(has.some((x) => x.item === 'longsword')).toBe(true);
    expect(has.some((x) => !x.item && x.name === 'Clockwork owl')).toBe(true);
    await call('POST', `fights/${f}/undo`, {}, dm);
    expect((await get(a.id)).inventory).toEqual(before.inventory);
    expect((await call('GET', `fights/${f}/map`, undefined, dm)).body.map.things[0].items).toHaveLength(2);
    await run({ do: 'end' });
  });
  it('goes into a game file closed, and the map still finds it afterwards', async () => {
    const rows = (await call('GET', 'game', undefined, dm)).body as { part: string; id: string; name: string }[];
    const picks = rows.filter((r) => r.name === 'Camp stores' || r.name === 'Camp').map((r) => `${r.part}/${r.id}`);
    expect(picks).toHaveLength(2);
    const file = (await call('POST', 'game/make', { name: 'Trip', picks }, dm)).body;
    const [s] = file.supplies as Supply[];
    expect(s).toMatchObject({ open: false, taken: {}, log: [] });
    await call('POST', 'table/show', { id: null }, dm);
    expect((await raw('game/add', JSON.stringify({ file, to: {} }), dm)).status).toBe(200);
    const all = (await call('GET', 'supplies', undefined, dm)).body as Supply[];
    const copy = all.find((x) => x.name === 'Camp stores' && x.id !== s.id)!;
    const fights = (await call('GET', 'fights', undefined, dm)).body as { id: string; name: string }[];
    const maps = await Promise.all(
      fights
        .filter((x) => x.name === 'Camp')
        .map(async (x) => (await call('GET', `fights/${x.id}/map`, undefined, dm)).body.map),
    );
    expect(maps.map((m) => m.things.find((t: any) => t.supply).supply).sort()).toEqual([s.id, copy.id].sort());
  });
});
