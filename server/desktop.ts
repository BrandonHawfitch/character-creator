/** Starts the download: keeps its data in the user's own folder, finds a free port and opens the browser. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildOf } from './about.ts';
import { assets } from './assets.ts';
import { start } from './start.ts';

/** Where each system keeps what a program saves. */
export function dataFolder(platform = process.platform, env = process.env, home = os.homedir()): string {
  if (env.LOREFORGE_DATA) return env.LOREFORGE_DATA;
  if (platform === 'win32')
    return path.win32.join(env.APPDATA ?? path.win32.join(home, 'AppData', 'Roaming'), 'Loreforge');
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Application Support', 'Loreforge');
  return path.posix.join(env.XDG_DATA_HOME ?? path.posix.join(home, '.local', 'share'), 'loreforge');
}
function browse(url: string) {
  if (process.env.LOREFORGE_OPEN === '0') return;
  const [cmd, ...args] =
    process.platform === 'win32'
      ? ['rundll32', 'url.dll,FileProtocolHandler', url]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  // without a browser to open, the address on the screen still works
  spawn(cmd, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}
/** The window would close with the message in it. */
const wait = () =>
  new Promise<void>((done) => {
    if (!process.stdin.isTTY) return done();
    console.log('\nPress Enter to close this window.');
    process.stdin.once('data', () => done());
  });

export async function main() {
  const { version, build } = buildOf(assets);
  const data = dataFolder();
  console.log(`\n  Loreforge ${version} (${build})\n`);
  try {
    const { url, others, again } = await start({
      data,
      port: Number(process.env.PORT ?? 8080),
      host: process.env.HOST,
      more: 20,
    });
    if (again) {
      console.log(`  Loreforge is running already, so it opens in your browser:\n    ${url}\n`);
      browse(url);
      return;
    }
    process.on('uncaughtException', (e) => {
      const file = path.join(data, 'crash.txt');
      fs.writeFileSync(file, `Loreforge ${version} (${build}), ${new Date().toISOString()}\n${e.stack ?? e}\n`);
      console.error(`\n  Loreforge stopped because of a mistake in it. What happened is written down in:\n    ${file}`);
      void wait().then(() => process.exit(1));
    });
    console.log(`  It opens in your browser. If it doesn't, go to:\n    ${url}\n`);
    if (others.length)
      console.log(
        `  Phones and other computers on the same Wi-Fi can use:\n${others.map((x) => `    ${x}`).join('\n')}\n`,
      );
    console.log(`  Your characters and campaigns are kept in:\n    ${data}\n`);
    console.log('  Leave this window open while you play. Close it to stop Loreforge.\n');
    browse(url);
  } catch (e) {
    console.error(`  Loreforge couldn't start: ${(e as Error).message}`);
    await wait();
    process.exit(1);
  }
}
