/** Unpacks the download for this computer into an empty folder, starts it and uses it: npm run package:check */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const targets: Record<string, string> = {
  'win32 x64': 'windows.zip',
  'darwin arm64': 'mac-apple-silicon.tar.gz',
  'darwin x64': 'mac-intel.tar.gz',
  'linux x64': 'linux-x64.tar.gz',
  'linux arm64': 'linux-arm64.tar.gz',
};
const target = targets[`${process.platform} ${process.arch}`];
if (!target) throw new Error(`There is no download for ${process.platform} ${process.arch}.`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-check-'));
const win = process.platform === 'win32';
const archive = path.join(root, 'release', `Loreforge-${version}-${target}`);
// Windows comes with a tar that reads .zip files; the one from Git doesn't
execFileSync(win ? 'C:\\Windows\\System32\\tar.exe' : 'tar', ['-xf', archive, '-C', dir]);
const app = path.join(dir, 'Loreforge');
const program = path.join(app, win ? 'Loreforge.exe' : target.startsWith('mac') ? 'Loreforge.command' : 'loreforge.sh');

const port = 18080 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const run = spawn(program, [], {
  cwd: dir,
  env: { ...process.env, PORT: String(port), LOREFORGE_DATA: path.join(dir, 'data'), LOREFORGE_OPEN: '0' },
});
let said = '';
for (const s of [run.stdout, run.stderr]) s.on('data', (d) => (said += d));
const must = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`${what}\n${said}`);
  console.log(`  ok  ${what}`);
};
try {
  let up: { version?: string } | undefined;
  for (let i = 0; i < 150 && !up; i++) {
    await new Promise((r) => setTimeout(r, 100));
    up = (await fetch(`${base}/api/version`).then(
      (r) => r.json(),
      () => undefined,
    )) as typeof up;
  }
  must(up?.version === version, `it starts, as version ${version}`);
  must((await (await fetch(base)).text()).includes('<title>Loreforge'), 'the interface is there');
  const post = (url: string, body: unknown, cookie = '') =>
    fetch(`${base}/api/${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base, cookie },
      body: JSON.stringify(body),
    });
  const made = await post('profiles', { name: 'Dana' });
  const cookie = made.headers.get('set-cookie')?.split(';')[0] ?? '';
  must(made.ok && cookie, 'a profile can be made');
  must(
    (await post('campaigns', { sample: '2014' }, cookie)).ok,
    'the sample campaign can be made, so the rules are there',
  );
  must(fs.existsSync(path.join(dir, 'data', 'profiles.json')), 'what is saved is in the data folder');
} finally {
  run.kill();
  await new Promise((r) => setTimeout(r, 500));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
