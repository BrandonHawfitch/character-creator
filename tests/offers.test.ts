import { beforeAll, describe, expect, it } from 'vitest';
import { mergeCharacters } from '../shared/merge.ts';
import { receive } from '../shared/gear.ts';
import { testApp } from './app.ts';
import { c14, make } from './helpers.ts';

describe('offering items', () => {
  const { app, call, join, fighter } = testApp('offers');
  let dm = '';
  let ann = '';
  let ben = '';
  let aria = '';
  let bo = '';
  let modern = '';
  const post = (b: unknown, who = dm) => call('POST', 'posts', b, who);
  const items = ['chain-mail', 'longsword', 'cloak-of-protection'];
  const offer = async (o: object = {}, more: object = {}) => {
    const r = await post({
      do: 'send',
      post: { tool: 'offer', offer: { edition: '2014', items, chars: [aria, bo], once: true, ...o }, ...more },
    });
    return { r, id: r.body.all?.at(-1).id as string };
  };
  const sees = async (who: string, id: string) =>
    (await call('GET', 'posts', undefined, who)).body.posts.find((p: any) => p.id === id);
  const bag = async (c: string) => (await call('GET', `characters/${c}`, undefined, dm)).body.inventory as any[];
  beforeAll(async () => {
    dm = (await join('Dee')).cookie;
    const [a, b] = [await join('Ann'), await join('Ben')];
    [ann, ben] = [a.cookie, b.cookie];
    [aria, bo] = [await fighter(a, 'Aria'), await fighter(b, 'Bo')];
    modern = await fighter(b, 'Nova', { edition: '2024' });
    for (const i of items) expect(app.store.content('2014').content.items[i], i).toBeTruthy();
  });

  it('puts what a player takes on their sheet, in use, and only one of each', async () => {
    const { id } = await offer();
    const seen = await sees(ann, id);
    expect(seen.offer.items.map((i: any) => i.name)).toEqual(['Chain Mail', 'Longsword', 'Cloak of Protection']);
    expect(seen.offer.chars).toEqual([{ id: aria, name: 'Aria' }]);
    expect(JSON.stringify(seen)).not.toMatch(/Bo"/);
    expect((await post({ do: 'answer', id, who: bo, value: 1 }, ann)).status).toBe(403);
    expect((await post({ do: 'answer', id, who: aria, value: 9 }, ann)).status).toBe(400);
    expect((await post({ do: 'answer', id, who: aria, value: '1' }, ann)).status).toBe(400);
    expect((await post({ do: 'answer', id, who: aria, value: 1 }, ann)).status).toBe(200);
    expect(await bag(aria)).toMatchObject([{ item: 'longsword', qty: 1, equipped: true }]);
    expect((await post({ do: 'answer', id, who: aria, value: 0 }, ann)).status).toBe(409);
    expect((await sees(ben, id)).offer.gone).toEqual([1]);
    expect((await post({ do: 'answer', id, who: bo, value: 1 }, ben)).status).toBe(409);
    expect(await bag(bo)).toEqual([]);
    expect((await post({ do: 'answer', id, who: bo, value: 2 }, ben)).status).toBe(200);
    // everyone has chosen, so it closes
    expect(await sees(ann, id)).toMatchObject({ open: false, offer: { chars: [{ took: 1 }] } });
  });
  it('gives two people who press at once one item each at most', async () => {
    const { id } = await offer();
    const before = [(await bag(aria)).length, (await bag(bo)).length];
    const l = await Promise.all([
      post({ do: 'answer', id, who: aria, value: 0 }, ann),
      post({ do: 'answer', id, who: bo, value: 0 }, ben),
      post({ do: 'answer', id, who: aria, value: 2 }, ann),
    ]);
    expect(l.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect((await bag(aria)).length + (await bag(bo)).length).toBe(before[0] + before[1] + 1);
  });
  it('lets the DM choose for someone and take it back', async () => {
    const { id } = await offer({ chars: [aria] });
    const n = (await bag(aria)).length;
    expect((await post({ do: 'choose', id, who: aria, value: 2 }, ann)).status).toBe(403);
    expect((await post({ do: 'choose', id, who: aria, value: 2 })).status).toBe(200);
    expect(await bag(aria)).toHaveLength(n + 1);
    expect(await sees(ann, id)).toMatchObject({ unread: true, open: false });
    expect((await post({ do: 'again', id, who: aria })).status).toBe(200);
    expect(await bag(aria)).toHaveLength(n);
    expect(await sees(ann, id)).toMatchObject({ open: true, offer: { chars: [{ name: 'Aria' }], gone: [] } });
    expect((await post({ do: 'answer', id, who: aria, value: 0 }, ann)).status).toBe(200);
    await post({ do: 'delete', id });
    expect(await bag(aria)).toHaveLength(n + 1);
  });
  it('refuses what makes no sense, and keeps a draft without any characters', async () => {
    expect((await offer({ items: [] })).r.status).toBe(400);
    expect((await offer({ items: ['longsword', 'longsword'] })).r.status).toBe(400);
    expect((await offer({ items: ['no-such-thing', 'longsword'] })).r.status).toBe(400);
    expect((await offer({ chars: [] })).r.status).toBe(400);
    expect((await offer({ chars: [modern] })).r.status).toBe(400);
    expect((await offer({ items: ['longsword'] })).r.status).toBe(400); // two people, one sword
    expect((await offer({ items: ['longsword'], once: false })).r.status).toBe(200);
    const r = await post({
      do: 'keep',
      post: { tool: 'offer', text: 'Later', offer: { edition: '2014', items, chars: [], once: true } },
    });
    expect(r.status).toBe(200);
    expect((app as any).posts?.kept().at(-1)).toMatchObject({ tool: 'offer', offer: { items, chars: [] } });
    expect(JSON.stringify((await call('GET', 'posts', undefined, ann)).body)).not.toMatch(/Later/);
    await post({ do: 'tools', tool: 'offer', on: false });
    expect((await offer()).r.status).toBe(409);
    await post({ do: 'tools', tool: 'offer', on: true });
  });
  it('shows on the table who took what, only when the DM puts it there', async () => {
    const { id } = await offer({ chars: [aria] });
    const shown = async () =>
      (await call('GET', 'shown/posts', undefined, ben)).body.posts.find((p: any) => p.id === id);
    expect(await shown()).toBeUndefined();
    await post({ do: 'screen', id, on: true });
    expect(await shown()).toMatchObject({
      got: [0, 1],
      shown: { items: ['Chain Mail', 'Longsword', 'Cloak of Protection'], took: [] },
    });
    await post({ do: 'answer', id, who: aria, value: 2 }, ann);
    expect((await shown()).shown.took).toEqual([['Aria', 'Cloak of Protection']]);
  });
});

it('a new suit of armor waits when one is already worn', () => {
  const c = receive(make('2014', 'fighter', 1, [16, 12, 14, 8, 10, 10]), c14, 'chain-mail', 'a');
  expect(c.inventory.at(-1)).toMatchObject({ item: 'chain-mail', equipped: true });
  expect(receive(c, c14, 'plate-armor', 'b').inventory.at(-1)).toEqual({ id: 'b', item: 'plate-armor', qty: 1 });
  expect(receive(c, c14, 'chain-mail', 'a')).toBe(c);
});
it('an item given while the sheet is being changed gets in nobody’s way', () => {
  const base = receive(make('2014', 'fighter', 1, [16, 12, 14, 8, 10, 10]), c14, 'longsword', 'a');
  const theirs = { ...receive(base, c14, 'cloak-of-protection', 'gift'), rev: 2 };
  const mine = receive(
    { ...base, inventory: base.inventory.map((e) => ({ ...e, equipped: false })) },
    c14,
    'rope-hempen-50-feet',
    'r',
  );
  const out = mergeCharacters(base, mine, theirs, 10)!;
  const l = Object.fromEntries(out.inventory.map((e) => [e.id, e.equipped]));
  expect(l).toMatchObject({ a: false, gift: true });
  expect(mergeCharacters(base, { ...base, inventory: [] }, theirs, 10)!.inventory.map((e) => e.id)).toEqual(['gift']);
});
