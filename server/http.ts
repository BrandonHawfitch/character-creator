/** Just enough routing for this app on top of node:http. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** For the common case: refuse, and say why. */
export const no = (status: number, text: string) => new HttpError(status, text);

export async function readBody(req: IncomingMessage, limit = 12_000_000): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const p of req) {
    size += p.length;
    if (size > limit) throw new HttpError(413, 'That is too large.');
    parts.push(p);
  }
  return Buffer.concat(parts);
}
export async function readJson(req: IncomingMessage): Promise<any> {
  // a cross-site form can't send this type, which stops other pages posting here
  if (!/^application\/json/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
  const raw = await readBody(req);
  try {
    return JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'That isn’t valid JSON.');
  }
}
const zip = promisify(zlib.gzip);
const zipped = new Map<string, Promise<Buffer>>();
/** For the big answer everyone gets, which only changes with the library: packed once, and without holding up others. */
export async function sendKept(
  req: IncomingMessage,
  res: ServerResponse,
  tag: string,
  body: string,
  headers: Record<string, string>,
) {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return send(req, res, 200, body, headers);
  let made = zipped.get(tag);
  if (!made) {
    made = zip(body, { level: 6 });
    zipped.set(tag, made);
    made.catch(() => zipped.delete(tag));
    // two editions, for DMs and for players
    if (zipped.size > 4) zipped.delete(zipped.keys().next().value!);
  }
  const data = await made;
  res.writeHead(200, {
    ...headers,
    'Content-Encoding': 'gzip',
    Vary: 'Accept-Encoding',
    'Content-Length': String(data.length),
  });
  res.end(data);
}
export function send(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  body: string | Buffer,
  headers: Record<string, string>,
) {
  let data = Buffer.isBuffer(body) ? body : Buffer.from(body);
  if (
    data.length > 1400 &&
    /json|text|javascript|svg/.test(headers['Content-Type'] ?? '') &&
    /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
  ) {
    data = zlib.gzipSync(data, { level: 6 });
    headers = { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' };
  }
  res.writeHead(status, { ...headers, 'Content-Length': String(data.length) });
  res.end(req.method === 'HEAD' ? undefined : data);
}
export const sendJson = (
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
) =>
  send(req, res, status, JSON.stringify(value), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
