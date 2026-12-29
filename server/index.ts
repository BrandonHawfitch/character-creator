/** Starts the server from the source code: `npm start`, or in a container. */
import path from 'node:path';
import { buildOf } from './about.ts';
import { assets } from './assets.ts';
import { start } from './start.ts';

const { version, build } = buildOf(assets);
const port = Number(process.env.PORT ?? 8080);
try {
  const { url, others } = await start({
    data: process.env.LOREFORGE_DATA ?? path.join(import.meta.dirname, '..', 'data'),
    port,
    host: process.env.HOST,
    hosts: process.env.LOREFORGE_HOSTS?.toLowerCase()
      .split(',')
      .map((s) => s.trim()),
  });
  console.log([`Loreforge ${version} (${build}) is running:`, url, ...others].join('\n  '));
} catch (e) {
  const { code, message } = e as NodeJS.ErrnoException;
  console.error(
    code === 'EADDRINUSE'
      ? `Something else is using port ${port}. Close it, or choose another one with the PORT setting.`
      : message,
  );
  process.exit(1);
}
