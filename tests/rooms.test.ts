import { expect, it } from 'vitest';
import { act, newEncounter, SETTINGS } from '../shared/fight/index.ts';
import {
  type BattleMap,
  isWay,
  lineOf,
  newRooms,
  roomNumber,
  roomWalls,
  type Rooms,
  setWay,
} from '../shared/map/index.ts';
import { checkEncounter, checkOp } from '../shared/schema.ts';

const world = { people: {}, settings: SETTINGS, id: () => `n${Math.random()}`, d: () => 10, now: () => 0 };
const start = (put?: Partial<Rooms>) => {
  let e = newEncounter('e', 'Maze', '2014');
  const go = (map: any) => {
    e = act(e, checkOp({ do: 'map', map }), world).e;
    return e.map!;
  };
  go({ m: 'new', cols: 12, rows: 12 });
  e = act(e, { do: 'add-quick', name: 'Ann', hp: 5, ac: 10, init: 5, side: 'foe' }, world).e;
  const id = e.combatants[0].id;
  go({ m: 'rooms', put: { ...newRooms({ cols: 12, rows: 12 }, 4), ...put } });
  go({ m: 'place', at: { [id]: [1, 0] } });
  go({ m: 'ground', at: [2], to: 'd' });
  go({ m: 'walls', set: { '1,1,h': 'wall', '1,1,v': 'door' } });
  go({ m: 'lamps', lamps: [{ id: 'l', x: 3, y: 0, bright: 5, dim: 5 }] });
  go({ m: 'area', put: { id: 'gold', name: 'Gold', color: '#c9a91c', at: [0, 1, 12] } });
  go({ m: 'thing', put: { id: 'k', name: 'Key', color: '#c9a91c', x: 0, y: 3 } });
  return { go, id, e: () => e };
};
const plain = (m: BattleMap) => ({ ...m, start: undefined, home: undefined });

it('slides a row with everyone and everything in it, and the last room comes back in at the other end', () => {
  const t = start();
  const before = plain(t.e().map!);
  let m = t.go({ m: 'slide', line: 'row', n: 0, by: 1 });
  expect(m.tokens[t.id]).toMatchObject({ x: 5, y: 0 });
  expect(m.ground[6]).toBe('d');
  expect(m.ground[2]).toBe('.');
  expect(m.walls['5,1,h']).toBe('wall');
  expect(m.walls['5,1,v']).toBe('door');
  expect(m.lamps[0]).toMatchObject({ x: 7, y: 0 });
  expect(m.areas![0].at).toEqual([4, 5, 16]);
  expect(m.things![0]).toMatchObject({ x: 4, y: 3 });
  t.go({ m: 'slide', line: 'row', n: 0, by: 1 });
  m = t.go({ m: 'slide', line: 'row', n: 0, by: 1 });
  expect(plain(m)).toEqual(before);
  // the way back is the same as never having gone
  t.go({ m: 'slide', line: 'col', n: 0, by: -1 });
  expect(t.e().map!.tokens[t.id]).toMatchObject({ x: 1, y: 8 });
  expect(plain(t.go({ m: 'slide', line: 'col', n: 0, by: 1 }))).toEqual(before);
});

it('turns one room to the right, and four turns bring it back', () => {
  const t = start({ doors: ['n', 'nesw', 'nesw', 'nesw', 'nesw', 'nesw', 'nesw', 'nesw', 'nesw'] });
  const before = plain(t.e().map!);
  const m = t.go({ m: 'turn-room', room: 0 });
  expect(m.tokens[t.id]).toMatchObject({ x: 3, y: 1 }); // from the top edge to the right one
  expect(m.rooms!.doors[0]).toBe('e');
  expect(m.walls['3,1,v']).toBe('wall'); // the top of a square becomes its right side
  expect(m.walls['2,1,h']).toBe('door'); // and its left side becomes its top
  t.go({ m: 'turn-room', room: 0 });
  t.go({ m: 'turn-room', room: 0 });
  expect(plain(t.go({ m: 'turn-room', room: 0 }))).toEqual(before);
});

it('joins two rooms when either has a doorway there, and closes the outside', () => {
  const m = { cols: 12, rows: 12 };
  const w = roomWalls(m, { size: 4, doors: ['e', '', '', '', '', '', '', '', ''] });
  expect(w['4,1,v']).toBeUndefined();
  expect(w['4,2,v']).toBeUndefined();
  expect(w['4,0,v']).toBe('wall');
  expect(w['8,1,v']).toBe('wall');
  for (let i = 0; i < 12; i++)
    expect([w[`${i},0,h`], w[`0,${i},v`], w[`${i},12,h`], w[`12,${i},v`]]).toEqual(Array(4).fill('wall'));
  expect(roomWalls(m, { size: 3, doors: Array(16).fill('nesw') })['3,1,v']).toBeUndefined();
  expect(lineOf({ w: 3, h: 3 }, 'col', 2)).toEqual([2, 5, 8]);
});

it('opens and closes a way for both rooms at once', () => {
  const m = { cols: 12, rows: 12 };
  const all = newRooms(m, 4);
  const shut = { ...all, doors: setWay(m, all, 4, 'e', false) };
  expect([shut.doors[4], shut.doors[5]]).toEqual(['nsw', 'nes']);
  expect([isWay(m, shut, 4, 'e'), isWay(m, shut, 5, 'w'), isWay(m, shut, 4, 'w')]).toEqual([false, false, true]);
  expect(roomWalls(m, shut)['8,5,v']).toBe('wall');
  expect(setWay(m, shut, 5, 'w', true)).toEqual(all.doors);
  // at the edge of the map there is only the one room
  expect(setWay(m, all, 0, 'n', false)[0]).toBe('esw');
});

it('goes again, and what stood there before comes back', () => {
  let e = newEncounter('e', 'Hall', '2014');
  const go = (map: any) => {
    e = act(e, checkOp({ do: 'map', map }), world).e;
    return e.map!;
  };
  go({ m: 'new', cols: 12, rows: 12 });
  // one wall on a line between rooms, one inside a room
  const plan = { '4,1,v': 'door', '4,2,v': 'window', '1,1,h': 'wall' };
  go({ m: 'walls', set: plan });
  go({ m: 'ground', at: [2], to: 'd' });
  const bare = go({ m: 'lamps', lamps: [] });
  go({ m: 'rooms', put: newRooms(bare, 4) });
  go({ m: 'slide', line: 'row', n: 0, by: 1 });
  go({ m: 'turn-room', room: 1 });
  go({ m: 'slide', line: 'col', n: 1, by: -1 });
  const moved = go({ m: 'turn-room', room: 4 });
  expect(roomNumber(moved.rooms!, 7)).toBe(1); // room 1 went right, then up and round
  const saved = checkEncounter(JSON.parse(JSON.stringify(e)));
  expect(saved.map!.rooms).toEqual(JSON.parse(JSON.stringify(moved.rooms)));

  const was = e;
  expect(plain(go({ m: 'rooms-off', home: true }))).toEqual({ ...plain(bare), rooms: undefined });
  e = was;
  const home = go({ m: 'rooms-home' });
  expect([home.rooms!.from, home.rooms!.turns, home.ground]).toEqual([undefined, undefined, bare.ground]);
  // doorways and rooms that stay put can change without losing what stood there
  go({ m: 'rooms', put: { size: 4, doors: Array(9).fill(''), still: [4] } });
  expect(go({ m: 'rooms-off' }).walls).toEqual(plan);
  e = was;
  // another size starts from the bare map, not from the old rooms' walls
  go({ m: 'rooms-home' });
  go({ m: 'rooms', put: newRooms(bare, 3) });
  expect(go({ m: 'rooms-off' }).walls).toEqual(plan);
  e = was;
  const kept = go({ m: 'rooms-off', keep: true });
  expect([kept.rooms, kept.walls]).toEqual([undefined, moved.walls]);
  expect(() => go({ m: 'rooms-off' })).toThrow(/no rooms/);
  for (const bad of [{ from: Array(9).fill(0) }, { turns: [1] }, { before: { '40,1,v': 'wall' } }])
    expect(() =>
      checkEncounter({ ...saved, map: { ...saved.map, rooms: { ...saved.map!.rooms, ...bad } } } as any),
    ).toThrow();
});

it('never moves a room that stays put, and refuses what doesn’t fit', () => {
  const t = start({ still: [4] });
  for (const op of [
    { m: 'slide', line: 'row', n: 1, by: 1 },
    { m: 'slide', line: 'col', n: 1, by: 1 },
    { m: 'turn-room', room: 4 },
    { m: 'slide', line: 'row', n: 3, by: 1 },
    { m: 'rooms', put: { size: 5, doors: Array(9).fill('') } },
    { m: 'rooms', put: { size: 4, doors: Array(8).fill('') } },
  ])
    expect(() => t.go(op), JSON.stringify(op)).toThrow();
  expect(() => t.go({ m: 'rooms', put: { size: 4, doors: Array(9).fill('zz') } })).toThrow();
});

it('is saved, checked, and put back with the walls of its starting point', () => {
  const t = start();
  t.go({ m: 'keep' });
  const doors = t.e().map!.rooms!.doors;
  t.go({ m: 'rooms', put: { size: 4, doors: doors.map(() => 'n') } });
  const saved = checkEncounter(JSON.parse(JSON.stringify(t.e())));
  expect(saved.map!.rooms!.doors[0]).toBe('n');
  const back = t.go({ m: 'return', to: 'start', what: ['build'] });
  expect(back.rooms!.doors).toEqual(doors);
  expect(back.walls['4,1,v']).toBeUndefined();
  expect(t.go({ m: 'size', cols: 13, rows: 12 }).rooms).toBeUndefined();
  expect(() =>
    checkEncounter(
      JSON.parse(JSON.stringify({ ...saved, map: { ...saved.map, rooms: { size: 4, doors: ['', '', '', ''] } } })),
    ),
  ).toThrow();
});

it('says to restart when a page is newer than the server', () => {
  expect(() => checkOp({ do: 'map', map: { m: 'from-the-future' } })).toThrow(/Restart the app/);
  expect(() => checkOp({ do: 'from-the-future' })).toThrow(/Restart the app/);
  expect(() => checkOp({ do: 'map', map: { m: 'slide', line: 'row', n: -1, by: 1 } })).toThrow(/can’t be done/);
});
