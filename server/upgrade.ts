/**
 * Brings a data folder up to what this version expects, before anything is read from it. Every step can be repeated, so
 * a start that is cut short carries on the next time.
 *
 *   1  everything in one folder, for one group
 *   2  a folder for each campaign; characters say which one they are in
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Campaign } from '../shared/types.ts';
import { newId } from './shelf.ts';

export const FORMAT = 2;
/** What belongs to one campaign. */
const OWN = [
  'encounters',
  'maps',
  'handouts',
  'scenes',
  'handbook',
  'backups',
  'table.json',
  'stage.json',
  'posts.json',
  'tournament.json',
  'tournament.broken.json',
  'kits.json',
  'supplies.json',
  'games.json',
  'handbook.json',
];
/** Pictures only move, so the copy that is made first can do without them. */
const PICTURES = new Set(['maps', 'handouts', 'scenes', 'handbook', 'backups']);

const read = (file: string): any => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};
const write = (file: string, value: unknown) => {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${file}.tmp`, file);
};
const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

export function upgrade(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = path.join(dir, 'version.json');
  const had = read(stamp)?.format;
  if (had > FORMAT)
    throw new Error(
      `${dir} was last used by a newer version of Loreforge. Start that version, or choose another data folder.`,
    );
  if (had !== FORMAT) {
    toCampaigns(dir);
    write(stamp, { format: FORMAT });
  }
}

function toCampaigns(dir: string) {
  const marker = path.join(dir, 'campaigns', '.moving.json');
  const from = OWN.filter((x) => (PICTURES.has(x) ? list(path.join(dir, x)).length : fs.existsSync(path.join(dir, x))));
  const characters = list(path.join(dir, 'characters')).filter((f) => f.endsWith('.json'));
  const profiles = read(path.join(dir, 'profiles.json'));
  const people: any[] = Array.isArray(profiles) ? profiles : [];
  if (!fs.existsSync(marker)) {
    if (!from.length && !characters.length && !people.length) return;
    const copy = path.join(dir, 'before-campaigns');
    for (const x of ['profiles.json', 'characters', 'packs', ...OWN.filter((x) => !PICTURES.has(x))])
      if (fs.existsSync(path.join(dir, x))) fs.cpSync(path.join(dir, x), path.join(copy, x), { recursive: true });
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    write(marker, { id: newId() });
  }
  const { id } = read(marker) ?? {};
  if (typeof id !== 'string') throw new Error(`${marker} is damaged. Everything from before is in before-campaigns.`);
  const to = path.join(dir, 'campaigns', id);
  fs.mkdirSync(path.join(to, 'trash'), { recursive: true });
  for (const x of from) if (!fs.existsSync(path.join(to, x))) fs.renameSync(path.join(dir, x), path.join(to, x));
  for (const f of list(path.join(dir, 'trash')))
    if (/^(encounters|tournament)-/.test(f)) fs.renameSync(path.join(dir, 'trash', f), path.join(to, 'trash', f));
  for (const f of characters) {
    const file = path.join(dir, 'characters', f);
    const { mtime } = fs.statSync(file);
    const c = read(file);
    // a damaged one is left as it is: the app names it when it starts
    if (!c || typeof c !== 'object' || c.campaign) continue;
    write(file, { ...c, campaign: id });
    fs.utimesSync(file, mtime, mtime);
  }
  const info: Campaign = {
    id,
    name: 'My campaign',
    about: '',
    color: '#4a5d8c',
    created: new Date().toISOString(),
    members: Object.fromEntries(people.map((p) => [String(p.id), p.role === 'dm' ? 'dm' : 'player'])),
    open: true,
    off: [],
  };
  // roles leave the profiles next, so this is only worked out once
  if (!fs.existsSync(path.join(to, 'campaign.json'))) write(path.join(to, 'campaign.json'), info);
  if (people.some((p) => p.role)) {
    const host = people.find((p) => p.role === 'dm') ?? people[0];
    write(
      path.join(dir, 'profiles.json'),
      people.map(({ role, ...p }) =>
        p.id === host.id ? { ...p, host: true } : role === 'dm' ? { ...p, runs: true } : p,
      ),
    );
  }
  fs.rmSync(marker);
}
