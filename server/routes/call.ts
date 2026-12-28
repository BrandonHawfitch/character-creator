/** One request to the API, taken apart, and what the routes need to answer it. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EDITIONS, type Edition, type Profile } from '../../shared/types.ts';
import type { AiLink } from '../ai.ts';
import type { Auth } from '../auth.ts';
import type { Books } from '../books.ts';
import type { Connected } from '../connected.ts';
import type { GameFiles } from '../game.ts';
import type { Games } from '../games.ts';
import type { Handbook } from '../handbook.ts';
import type { Kits } from '../kits.ts';
import { HttpError, readBody, readJson, send, sendJson } from '../http.ts';
import type { Pictures } from '../pictures.ts';
import type { Posts } from '../posts.ts';
import type { Stage } from '../stage.ts';
import type { Store } from '../store.ts';
import type { Table } from '../table.ts';
import type { Tourney } from '../tourney.ts';

/** Everything the server keeps. */
export interface App {
  store: Store;
  auth: Auth;
  ai: AiLink;
  pictures: Pictures;
  table: Table;
  stage: Stage;
  posts: Posts;
  tourney: Tourney;
  books: Books;
  connected: Connected;
  kits: Kits;
  handbook: Handbook;
  game: GameFiles;
  games: Games;
}
/** A route answers, or returns false when the request isn't for it. */
export type Route = (c: Call & { me: Profile }, app: App) => Promise<void | false>;

export class Call {
  req: IncomingMessage;
  res: ServerResponse;
  m: string;
  parts: string[];
  /** who is asking, or whose view a DM is looking at */
  me: Profile | null = null;
  /** a DM looking through a player's eyes */
  ghost = false;
  constructor(req: IncomingMessage, res: ServerResponse, parts: string[]) {
    this.req = req;
    this.res = res;
    this.m = req.method ?? 'GET';
    this.parts = parts;
  }
  ok = (v: unknown = { ok: true }, h?: Record<string, string>) => sendJson(this.req, this.res, 200, v, h);
  bytes = (b: Buffer, type = 'application/octet-stream') =>
    send(this.req, this.res, 200, b, { 'Content-Type': type, 'Cache-Control': 'private, no-store' });
  picture = (p: { body: Buffer; type: string }) => this.bytes(p.body, p.type);
  json = () => readJson(this.req);
  /** A file from the browser. No plain web form can send this type, so other sites can't post here. */
  file = async (limit: number) => {
    if (this.req.headers['content-type'] !== 'application/octet-stream')
      throw new HttpError(415, 'Send the file itself.');
    return readBody(this.req, limit);
  };
  dmOnly = () => {
    if (this.me?.role !== 'dm') throw new HttpError(403, 'Only a DM can do that.');
  };
}
export const lost = () => new HttpError(404, 'Not found.');
export const edition = (v: unknown): Edition => {
  if (!EDITIONS.includes(v as Edition)) throw new HttpError(400, 'Choose an edition: 2014 or 2024.');
  return v as Edition;
};
