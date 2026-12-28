/** Gets one public web page for the importer. Addresses inside the home network are refused, at every redirect. */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { decode } from '../shared/import/decode.ts';
import { HttpError } from './http.ts';

const blocked = new net.BlockList();
for (const [a, n] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(a, n, 'ipv4');
const publicV6 = new net.BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const oddV6 = new net.BlockList();
for (const [a, n] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  oddV6.addSubnet(a, n, 'ipv6');

export function isPublic(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return publicV6.check(ip, 'ipv6') && !oddV6.check(ip, 'ipv6');
  return false;
}
const NO = 'That address is inside a private network, so it can’t be fetched.';
/** The connection uses exactly the address that was checked. */
const lookup: net.LookupFunction = (host, opts, cb) => {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err, '', 4);
    const found = list as dns.LookupAddress[];
    if (!found.length || found.some((a) => !isPublic(a.address)))
      return cb(new HttpError(400, NO) as NodeJS.ErrnoException, '', 4);
    if (opts.all) (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, found);
    else cb(null, found[0].address, found[0].family);
  });
};

const MAX = 6_000_000;
export async function fetchPage(address: string): Promise<{ url: string; text: string }> {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`);
  } catch {
    throw new HttpError(400, 'That isn’t a web address.');
  }
  for (let hop = 0; hop < 6; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      throw new HttpError(400, 'Only http and https addresses work.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublic(host)) throw new HttpError(400, NO);
    const r = await get(url);
    if (r.next) {
      url = new URL(r.next, url);
      continue;
    }
    return { url: url.href, text: r.text! };
  }
  throw new HttpError(502, 'That address redirects too many times.');
}

function get(url: URL): Promise<{ next?: string; text?: string }> {
  return new Promise((resolve, reject) => {
    const fail = (e: Error) =>
      reject(
        e instanceof HttpError
          ? e
          : new HttpError(
              502,
              `The page couldn’t be fetched: ${e.message}. You can paste its text or upload a saved copy instead.`,
            ),
      );
    const req = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        lookup,
        agent: false,
        signal: AbortSignal.timeout(20_000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; page-reader)',
          Accept: 'text/html,text/plain,application/json,text/markdown,text/csv;q=0.9,*/*;q=0.5',
          'Accept-Encoding': 'gzip, br, identity',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy();
          return resolve({ next: res.headers.location });
        }
        if (status !== 200) {
          res.destroy();
          return fail(
            new HttpError(
              502,
              `That site answered with an error (${status}). You can paste the text or upload a saved copy instead.`,
            ),
          );
        }
        if (/^(image|audio|video|font)\/|pdf|zip|octet-stream/i.test(res.headers['content-type'] ?? '')) {
          res.destroy();
          return fail(new HttpError(400, 'That address isn’t a text page.'));
        }
        const enc = res.headers['content-encoding'];
        const stream =
          enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
        const parts: Buffer[] = [];
        let size = 0;
        stream.on('data', (d: Buffer) => {
          size += d.length;
          if (size > MAX) {
            req.destroy();
            fail(new HttpError(413, 'That page is too large.'));
          } else parts.push(d);
        });
        stream.on('end', () => resolve({ text: decode(new Uint8Array(Buffer.concat(parts))) }));
        stream.on('error', fail);
        res.on('error', fail);
      },
    );
    req.on('error', fail);
  });
}
