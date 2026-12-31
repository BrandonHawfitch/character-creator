/** Every campaign of this copy of the app, what they share, and who may do what with them. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { SAMPLE, sampleGame, WELCOME } from '../shared/sample.ts';
import type { Campaign, CampaignCard, Character, Edition, Profile } from '../shared/types.ts';
import { AiLink } from './ai.ts';
import type { Assets } from './assets.ts';
import type { Auth } from './auth.ts';
import { Books, type Fetcher } from './books.ts';
import { type App, closeCampaign, openCampaign } from './campaign.ts';
import { Connected, type Did } from './connected.ts';
import { id, words } from './fields.ts';
import { no } from './http.ts';
import { newId, type Shelf, writeJson } from './shelf.ts';

const role = z.enum(['dm', 'player']);
const saved = z.object({
  id,
  name: words(80).min(1),
  about: words(2000),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  created: z.string().max(40),
  members: z.record(z.string(), role),
  open: z.boolean(),
  off: z.array(z.string().max(200)).max(500),
  archived: z.literal(true).optional(),
});
const change = z.object({
  name: saved.shape.name,
  about: saved.shape.about,
  color: saved.shape.color,
  open: z.boolean(),
  archived: z.boolean(),
});
export const COLORS = ['#4a5d8c', '#8c4a3b', '#3f6b57', '#7a5a1f', '#6d4680', '#2f6d7c', '#8a3f5e', '#55612f'];
const MOST = 100;

export class Hub {
  readonly shelf: Shelf;
  readonly auth: Auth;
  readonly ai = new AiLink();
  readonly books: Books;
  readonly connected: Connected;
  readonly build: () => string;
  readonly assets: Assets;
  /** where others on the network reach this, once the server listens */ addresses: string[] = [];
  readonly problems: string[] = [];
  /** by id */ readonly campaigns = new Map<string, App>();
  /** for characters that aren't in a campaign */ readonly loose: App;
  private dir: string;

  constructor(
    dir: string,
    shelf: Shelf,
    auth: Auth,
    { fetcher, build, assets }: { fetcher?: Fetcher; build: () => string; assets: Assets },
  ) {
    this.dir = dir;
    this.shelf = shelf;
    this.auth = auth;
    this.build = build;
    this.assets = assets;
    auth.isDm = (x) => this.dmOf(x).length > 0;
    auth.changed = () => this.told();
    this.connected = new Connected(shelf, () => this.all());
    this.books = new Books(shelf, fetcher);
    this.books.change = (fn) => this.change(fn);
    fs.mkdirSync(path.join(dir, 'campaigns'), { recursive: true });
    for (const f of fs.readdirSync(path.join(dir, 'campaigns'), { withFileTypes: true })) {
      if (!f.isDirectory()) continue;
      const file = path.join(this.folder(f.name), 'campaign.json');
      try {
        const info = saved.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
        if (info.id !== f.name) throw new Error(`its id is "${info.id}", which doesn’t match its folder`);
        this.campaigns.set(info.id, openCampaign(this, this.folder(info.id), info));
      } catch (e) {
        this.problems.push(`campaigns/${f.name} was skipped: ${(e as Error).message}`);
      }
    }
    this.loose = openCampaign(this, path.join(dir, 'unassigned'));
    this.refreshLoose();
    // those who may bring such a character in hear of it as well
    const { onCharacter } = this.loose.store;
    this.loose.store.onCharacter = (c, gone) => {
      onCharacter(c, gone);
      for (const a of this.campaigns.values())
        if (a.info!.members[c.ownerId])
          a.table.tell('character', { id: c.id, rev: c.rev }, (l) => l.me?.role === 'dm' && l.me.id !== c.ownerId);
    };
    // a campaign that is gone doesn't take its characters with it, unless its file is only damaged
    if (!this.problems.length)
      for (const c of [...shelf.characters.values()])
        if (c.campaign && !this.campaigns.has(c.campaign)) void this.moveOut(c.id);
  }
  private folder = (x: string) => path.join(this.dir, 'campaigns', x);
  all = (): App[] => [...this.campaigns.values(), this.loose];
  async close() {
    clearTimeout(this.telling);
    for (const a of this.all()) await closeCampaign(a);
  }

  // ---- who may do what
  private dmOf = (who: string) => [...this.campaigns.values()].filter((a) => a.info!.members[who] === 'dm');
  roleIn = (c: string | undefined, who: string) => (c ? this.campaigns.get(c)?.info?.members[who] : undefined);
  /** To start a campaign is for whoever looks after the app, those they allow it, and DMs. */
  mayRun = (me: Profile) => !!me.host || !!me.runs || this.dmOf(me.id).length > 0;
  mayManage = (me: Profile, a: App) => !!me.host || a.info?.members[me.id] === 'dm';
  /** Seeing and changing a character: whoever plays them, and the DMs of the campaign they are in. */
  mayTouch = (me: Profile, c: Character) => c.ownerId === me.id || this.roleIn(c.campaign, me.id) === 'dm';
  /** Bringing a character into a campaign: also the DM of one its player is in, while it is in none. */
  mayBring = (me: Profile, c: Character) =>
    this.mayTouch(me, c) || (!c.campaign && this.dmOf(me.id).some((a) => a.info!.members[c.ownerId]));
  /** Who plays in each campaign somebody runs. */
  playersOf = (me: Profile) =>
    Object.fromEntries(
      this.dmOf(me.id).map((a) => {
        const { id, members } = a.info!;
        return [id, Object.keys(members).filter((x) => members[x] === 'player')];
      }),
    );
  /** Profiles that aren't in any campaign that is still going. */
  nowhere = () =>
    this.auth
      .list()
      .filter((p) => !this.going(p.id).length)
      .map((p) => p.id);
  private going = (who: string) =>
    [...this.campaigns.values()].filter((a) => a.info!.members[who] && !a.info!.archived);
  /** Setting a new PIN for someone, or removing them: the host, or a DM when all they are in is that DM's. */
  mayReset(me: Profile, who: Profile) {
    if (me.host) return true;
    if (who.host) return false;
    const theirs = [...this.campaigns.values()].filter((a) => a.info!.members[who.id]);
    return theirs.length > 0 && theirs.every((a) => a.info!.members[me.id] === 'dm');
  }

  /** The campaign someone means: the one they name, or the only one they are in. */
  find(me: Profile, named: string | null): App | undefined {
    if (named === 'none') return this.loose;
    const mine = [...this.campaigns.values()].filter((a) => a.info!.members[me.id]);
    if (named) return mine.find((a) => a.info!.id === named);
    const going = mine.filter((a) => !a.info!.archived);
    return going.length === 1 ? going[0] : mine.length === 1 ? mine[0] : this.loose;
  }
  byToken(token: string | undefined): App {
    const a = this.all().find((x) => x.table.opens(token));
    if (!a) throw no(404, 'This link no longer works. Ask the DM for the current one.');
    return a;
  }
  cards(me: Profile): CampaignCard[] {
    const names = new Map(this.auth.list().map((p) => [p.id, p.name]));
    return [...this.campaigns.values()]
      .map((a) => a.info!)
      .filter((i) => i.members[me.id] || me.host || (i.open && !i.archived))
      .map(({ members, off: _, ...i }) => ({
        ...i,
        ...(members[me.id] ? { role: members[me.id] } : {}),
        dms: Object.keys(members).flatMap((x) => (members[x] === 'dm' ? (names.get(x) ?? []) : [])),
        players: Object.keys(members).filter((x) => members[x] === 'player' && names.has(x)).length,
        characters: this.campaigns.get(i.id)!.store.characters.size,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---- campaigns
  private async save(a: App, next: Campaign) {
    await writeJson(path.join(this.folder(next.id), 'campaign.json'), next);
    a.info = next;
    a.store.off = new Set(next.off);
  }
  private edit(a: App, f: (i: Campaign) => Campaign) {
    return this.shelf.lock(`campaign/${a.info!.id}`, async () => {
      if (!a.info || !this.campaigns.has(a.info.id)) throw no(404, 'That campaign is no longer here.');
      await this.save(a, f(a.info));
    });
  }
  private get(x: string) {
    const a = this.campaigns.get(x);
    if (!a) throw no(404, 'That campaign is no longer here.');
    return a;
  }
  /** The campaign, for someone who may change it. */
  managed(me: Profile, x: string) {
    const a = this.get(x);
    if (!this.mayManage(me, a)) throw no(403, 'Only its DM can do that.');
    return a;
  }
  async create(raw: Record<string, unknown>, dm: string): Promise<App> {
    if (this.campaigns.size >= MOST) throw no(400, `There are already ${MOST} campaigns.`);
    const r = change.partial().safeParse(raw);
    const name = r.success ? r.data.name : undefined;
    if (!r.success || !name) throw no(400, 'A campaign needs a name of up to 80 letters.');
    const info: Campaign = {
      id: newId(),
      name,
      about: r.data.about ?? '',
      color: r.data.color ?? COLORS[this.campaigns.size % COLORS.length],
      created: new Date().toISOString(),
      members: { [dm]: 'dm' },
      open: r.data.open ?? true,
      off: [],
    };
    await fsp.mkdir(this.folder(info.id), { recursive: true });
    await writeJson(path.join(this.folder(info.id), 'campaign.json'), info);
    const a = openCampaign(this, this.folder(info.id), info);
    this.campaigns.set(info.id, a);
    this.told();
    return a;
  }
  /** A campaign with a party, two encounters, a map and a document in it, to try things with. */
  async createSample(me: Profile, edition: Edition): Promise<App> {
    // only for whoever is invited: nobody should end up in it instead of the real game
    const a = await this.create({ ...SAMPLE, about: 'A short adventure to try Loreforge with.', open: false }, me.id);
    await a.game.add({ ...me, role: 'dm' }, sampleGame(edition, a.store.content(edition).content), {});
    await a.handbook.putShares({ [WELCOME]: 'all' });
    return a;
  }
  async rename(a: App, raw: Record<string, unknown>) {
    const r = change.partial().safeParse(raw);
    if (!r.success) throw no(400, 'A campaign needs a name of up to 80 letters.');
    const { archived, ...put } = r.data;
    await this.edit(a, ({ archived: was, ...i }) => ({
      ...i,
      ...put,
      ...((archived ?? was) ? { archived: true as const } : {}),
    }));
    this.told();
  }
  /** null: they leave it, and their characters go with them. For their first campaign, those they have come along. */
  async setMember(a: App, who: string, to: Profile['role'] | null) {
    if (!this.auth.list().some((p) => p.id === who)) throw no(404, 'No such profile.');
    const first = to && !a.info!.members[who] && !this.going(who).length;
    await this.edit(a, (i) => {
      const members = { ...i.members };
      if (to) members[who] = to;
      else delete members[who];
      if (i.members[who] === 'dm' && !Object.values(members).includes('dm'))
        throw no(400, 'There has to be at least one DM.');
      return { ...i, members };
    });
    if (!to) for (const c of [...a.store.characters.values()]) if (c.ownerId === who) await this.moveOut(c.id);
    if (first)
      for (const c of [...this.loose.store.characters.values()])
        if (c.ownerId === who) await this.moveIn(c.id, a.info!.id);
    this.told();
  }
  /** A profile that is gone is in no campaign any more. */
  async forget(who: string) {
    for (const a of this.campaigns.values())
      if (a.info!.members[who])
        await this.edit(a, (i) => ({
          ...i,
          members: Object.fromEntries(Object.entries(i.members).filter(([k]) => k !== who)),
        }));
  }
  /** Where a new profile starts: with the code it was given, or the only campaign that is open to anyone. */
  async welcome(p: Profile, code?: unknown) {
    const by = code ? this.byCode(code) : undefined;
    const open = [...this.campaigns.values()].filter((a) => a.info!.open && !a.info!.archived);
    const a = by ?? (open.length === 1 ? open[0] : undefined);
    if (a) await this.setMember(a, p.id, 'player');
    return a;
  }
  byCode(code: unknown) {
    const c = String(code ?? '')
      .trim()
      .toUpperCase();
    return c ? [...this.campaigns.values()].find((a) => a.table.code === c) : undefined;
  }
  /** It moves to the trash folder as a whole. Its characters stay with whoever plays them. */
  async drop(a: App) {
    const { id } = a.info!;
    await this.shelf.lock(`campaign/${id}`, async () => {
      this.get(id);
      this.campaigns.delete(id);
      for (const c of [...a.store.characters.values()]) await this.moveOut(c.id);
      a.table.tell('people');
      await closeCampaign(a);
      await fsp.rename(this.folder(id), path.join(this.dir, 'trash', `campaign-${id}-${Date.now()}`));
    });
    this.told();
  }
  /** Everyone's lists of campaigns may look different now. */
  private told() {
    this.refreshLoose();
    // several changes often come together, and the news is the same
    this.telling ??= setTimeout(() => {
      this.telling = undefined;
      for (const a of this.all()) a.table.tell('people');
    }, 15);
  }
  private telling: ReturnType<typeof setTimeout> | undefined;

  // ---- which packs each one uses
  /** Outside of a campaign, only what all of them use: a pack kept to one may be meant as a surprise. */
  private refreshLoose() {
    this.loose.store.off = new Set([...this.campaigns.values()].flatMap((a) => a.info!.off));
  }
  async usePack(a: App, pack: string, on: boolean) {
    if (!this.shelf.packs.has(pack)) throw no(404, 'That pack doesn’t exist, or is built in.');
    await this.edit(a, (i) => ({ ...i, off: [...i.off.filter((x) => x !== pack), ...(on ? [] : [pack])] }));
    this.refreshLoose();
    a.store.onPacks();
    this.loose.store.onPacks();
  }
  /** New packs that came with a whole game are for its campaign. */
  async keepTo(a: App, packs: string[]) {
    if (!packs.length || !a.info) return;
    for (const other of this.campaigns.values())
      if (other !== a) await this.edit(other, (i) => ({ ...i, off: [...new Set([...i.off, ...packs])] }));
    this.refreshLoose();
  }

  // ---- characters
  private moveOut = (c: string) => this.shelf.changeCharacter(c, ({ campaign: _, ...x }) => x, true);
  private moveIn = (c: string, to: string) => this.shelf.changeCharacter(c, (x) => ({ ...x, campaign: to }), true);
  async moveCharacter(me: Profile, c: Character, to: string | undefined) {
    if (c.campaign === to) return;
    if (!to) return void (await this.moveOut(c.id));
    await this.letIn(me, c, to);
    await this.moveIn(c.id, to);
  }
  /** Before a character, or a copy of one, goes into a campaign: whoever plays them has to be in it. */
  async letIn(me: Profile, c: Character, to: string) {
    const role = this.roleIn(to, me.id);
    const { name } = this.get(to).info!;
    if (!role) throw no(403, `You aren’t in ${name}.`);
    if (!this.roleIn(to, c.ownerId)) {
      if (role !== 'dm') throw no(400, `Whoever plays ${c.name || 'this character'} isn’t in ${name}.`);
      // the DM of both: the player comes with their character
      await this.setMember(this.get(to), c.ownerId, 'player');
    }
  }

  // ---- the library
  /** Every change to it goes through here, one at a time, so that what is connected follows in every campaign. */
  change<T>(fn: () => Promise<T>): Promise<{ value: T; did: Did }> {
    return this.shelf.lock('library', async () => {
      const { did, value, error } = await this.connected.around(fn);
      await this.follow(did);
      if (error) throw error;
      return { value: value as T, did };
    });
  }
  async follow(did: Did) {
    if (did.moved.length) for (const a of this.all()) await a.games.follow(did);
  }
  /** Packs that games in other campaigns brought as well. */
  packsElsewhere = (a: App) => new Set(this.all().flatMap((x) => (x === a ? [] : x.games.packs())));
  /** The address players of another campaign use already. */
  address = (a: App) => this.all().flatMap((x) => (x !== a && x.table.address) || [])[0] ?? '';
}
