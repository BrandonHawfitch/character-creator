/** One campaign: its people, and everything that belongs to it, put together. */
import fs from 'node:fs';
import path from 'node:path';
import { receive } from '../shared/gear.ts';
import type { Campaign, Profile } from '../shared/types.ts';
import { GameFiles } from './game.ts';
import { Games } from './games.ts';
import { Handbook } from './handbook.ts';
import type { Hub } from './hub.ts';
import { Kits } from './kits.ts';
import { Pictures } from './pictures.ts';
import { Posts } from './posts.ts';
import { Stage } from './stage.ts';
import { Store } from './store.ts';
import { Supplies } from './supplies.ts';
import { Table } from './table.ts';
import { Tourney } from './tourney.ts';

/** Everything the server keeps for a campaign, and the way to what they all share. */
export interface App {
  hub: Hub;
  /** none for the place of characters that aren't in a campaign */ info?: Campaign;
  /** who is in it, each with the role they have in it */ people: () => Profile[];
  store: Store;
  pictures: Pictures;
  table: Table;
  stage: Stage;
  posts: Posts;
  tourney: Tourney;
  kits: Kits;
  handbook: Handbook;
  supplies: Supplies;
  game: GameFiles;
  games: Games;
}

export function openCampaign(hub: Hub, dir: string, info?: Campaign): App {
  fs.mkdirSync(dir, { recursive: true });
  const store = new Store(dir, hub.shelf, info?.id);
  store.off = new Set(info?.off);
  const app = { hub, info, store } as App;
  app.people = () =>
    hub.auth.list().flatMap((p): Profile[] => {
      const role = app.info ? app.info.members[p.id] : 'player';
      return role ? [{ ...p, role }] : [];
    });
  const { people } = app;

  const pictures = new Pictures(dir);
  // a deleted encounter can still be brought back from the trash, so its picture stays as long as it does
  const trashed = fs
    .readdirSync(path.join(dir, 'trash'))
    .filter((f) => f.startsWith('encounters-'))
    .map((f) => fs.readFileSync(path.join(dir, 'trash', f), 'utf8'));
  if (!store.problems.some((p) => p.startsWith('encounters/')))
    pictures.tidy(
      (id) =>
        [...store.encounters.values()].some((e) => e.map?.image?.id === id || e.map?.image?.source === id) ||
        trashed.some((t) => t.includes(`"${id}"`)),
    );
  const table = new Table(store, dir, pictures);
  table.names = (x) => people().find((p) => p.id === x)?.name ?? '';
  table.runs = (x) => people().find((p) => p.id === x)?.role === 'dm';
  table.build = hub.build;
  table.usualAddress = () => hub.address(app);
  table.addresses = () => hub.addresses;
  const stage = new Stage(store, dir, {
    party: () => table.partyView(),
    tell: (what, data) => table.tell(what, data),
  });
  table.partyChanged = () => stage.partyChanged();
  const posts = new Posts(store, dir, {
    profiles: people,
    people: () => table.playing(),
    person: (x) => table.person(x),
    online: (x) => table.online(x),
    item: (e, x) => store.content(e).content.items[x],
    give: (c, item, entry) =>
      store.changeCharacter(c, (x) => receive(x, store.content(x.edition).content, item, entry)),
    takeBack: (c, entry) =>
      store.changeCharacter(c, (x) =>
        x.inventory.some((e) => e.id === entry) ? { ...x, inventory: x.inventory.filter((e) => e.id !== entry) } : x,
      ),
    tell: (who) => table.tell('posts', {}, (l) => who(l.me)),
  });
  const tourney = new Tourney(store, dir, {
    people: () => table.playing(),
    profiles: people,
    tell: () => table.tell('tourney'),
  });
  const kits = new Kits(store, dir);
  const handbook = new Handbook(store, dir, (who) => table.tell('handbook', {}, (l) => who(l.me)));
  const supplies = new Supplies(store, dir, {
    beside: (c, s) => table.beside(c, s),
    tell: () => table.tell('supplies'),
  });
  Object.assign(app, { pictures, table, stage, posts, tourney, kits, handbook, supplies });
  app.game = new GameFiles(app);
  app.games = new Games(app, dir);
  return app;
}
/** Stops everything that would still write to the folder. */
export async function closeCampaign(app: App) {
  app.table.close();
  app.posts.stop();
  app.tourney.stop();
  await app.store.flush();
  app.store.close();
}
