/** Opens the server on a port, says where it is, and closes it without losing anything. */
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import { createApp } from './app.ts';
import { reachable } from './net.ts';

export interface Started {
  url: string;
  /** another copy with the same data was running already */ again?: boolean;
  /** for other devices on the network */ others: string[];
  stop: () => Promise<void>;
}
/** Tells copies with different data apart, without saying where the data is. */
export const markOf = (data: string) => createHash('sha256').update(path.resolve(data)).digest('hex').slice(0, 12);

/** Whether the app that answers on a port keeps its data in the same folder. */
async function same(port: number, mark: string): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(1500) });
    const v = (await r.json()) as { app?: string; mark?: string };
    return v.app === 'loreforge' && v.mark === mark;
  } catch {
    return false;
  }
}

export async function start(o: {
  data: string;
  port: number;
  host?: string;
  hosts?: string[];
  /** how many ports after this one may be tried when it is taken */ more?: number;
}): Promise<Started> {
  const host = o.host ?? '0.0.0.0';
  const mark = markOf(o.data);
  const last = o.port + (o.more ?? 0);
  // two servers must never write to one folder, so look before opening it
  for (let port = o.port; o.more !== undefined && port <= last; port++)
    if (await same(port, mark))
      return { url: `http://localhost:${port}`, again: true, others: [], stop: async () => {} };

  const app = createApp({ data: o.data, hosts: o.hosts, mark });
  for (const p of [...app.hub.problems, ...app.shelf.problems, ...app.hub.all().flatMap((a) => a.store.problems)])
    console.warn(`! ${p}`);
  let { port } = o;
  for (;;)
    try {
      app.server.listen(port, host);
      await once(app.server, 'listening');
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE' && port < last) port++;
      else {
        await app.hub.close();
        throw e;
      }
    }
  const others = host === '0.0.0.0' ? reachable(port) : [];
  app.hub.addresses = others;
  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= new Promise<void>((done) => {
      app.server.close(() => void app.hub.close().finally(done));
      app.server.closeAllConnections();
    }));
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const)
    process.on(s, () => void stop().finally(() => process.exit(0)));
  return { url: `http://localhost:${port}`, others, stop };
}
