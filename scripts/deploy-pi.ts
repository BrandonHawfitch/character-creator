/**
 * Sends Loreforge to the Prototype Hub on the Raspberry Pi, over one SSH connection.
<<<<<<< HEAD
 *   npm run deploy                 replace projects/loreforge on the Pi, when it isn't a git clone
=======
 *   npm run deploy                 build, then replace projects/loreforge on the Pi
>>>>>>> 1bc31b4af7d0abc8d336995e272ce5d69563fc90
 *   npm run deploy:data            copy this PC's profiles, characters and packs into the running app
 * Options, after `node scripts/deploy-pi.ts`: --host pi-node-1   --dir /path/to/projects   --force (with --data: replace what the Pi has)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
<<<<<<< HEAD
const APP = ['Dockerfile', '.dockerignore', 'hub.json', 'README.md', 'package.json', 'package-lock.json', 'server', 'shared', 'content', 'helper', 'web', 'vite.config.ts', 'tsconfig.json'];
=======
const APP = ['Dockerfile', '.dockerignore', 'hub.json', 'README.md', 'package.json', 'package-lock.json', 'server', 'shared', 'content', 'helper', 'dist'];
>>>>>>> 1bc31b4af7d0abc8d336995e272ce5d69563fc90
const DATA = ['profiles.json', 'characters', 'packs']; // sign-ins and trash stay here
const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

export const remoteApp = (dir = '') => `set -eu
P=${quote(dir)}
if [ -z "$P" ]; then
  for c in $(docker ps -q 2>/dev/null || true); do
    m=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/projects"}}{{.Source}}{{end}}{{end}}' "$c")
    if [ -n "$m" ]; then P=$m; break; fi
  done
fi
if [ -z "$P" ]; then P=$(find "$HOME" /srv /opt -maxdepth 4 -type d -name projects 2>/dev/null | head -n 1); fi
if [ -z "$P" ] || [ ! -d "$P" ]; then echo "Could not find the hub's projects folder. Run: node scripts/deploy-pi.ts --dir /path/to/projects" >&2; exit 1; fi
if [ ! -w "$P" ]; then echo "$(id -un) can't write to $P (owner: $(stat -c %U "$P")). Nothing was changed." >&2; exit 1; fi
D="$P/loreforge"
if [ -e "$D" ] && ! grep -q '"name": "loreforge"' "$D/package.json" 2>/dev/null; then echo "$D exists but isn't Loreforge. Nothing was changed." >&2; exit 1; fi
<<<<<<< HEAD
if [ -e "$D/.git" ]; then echo "$D is a git clone. Update it with git pull there instead. Nothing was changed." >&2; exit 1; fi
N=$(mktemp -d "$P/.loreforge-new-XXXXXX")
trap 'rm -rf "$N"' EXIT
tar -xzf - -C "$N"
[ -f "$N/Dockerfile" ] && [ -f "$N/web/index.html" ] || { echo "The copy was incomplete. Nothing was changed." >&2; exit 1; }
=======
N=$(mktemp -d "$P/.loreforge-new-XXXXXX")
trap 'rm -rf "$N"' EXIT
tar -xzf - -C "$N"
[ -f "$N/Dockerfile" ] && [ -f "$N/dist/index.html" ] || { echo "The copy was incomplete. Nothing was changed." >&2; exit 1; }
>>>>>>> 1bc31b4af7d0abc8d336995e272ce5d69563fc90
chmod -R u=rwX,go=rX "$N"
O="$N.old"
if [ -e "$D" ]; then mv "$D" "$O"; fi
mv "$N" "$D"
rm -rf "$O"
echo "Copied to $D"`;

export const remoteData = (port: number, force = false) => `set -eu
C=$(docker ps -q --filter publish=${port} | head -n 1)
if [ -z "$C" ]; then echo "Loreforge isn't running on port ${port}. Launch it in the hub first, then run this again." >&2; exit 1; fi
if ! docker exec "$C" grep -q '"name": "loreforge"' /app/package.json; then echo "Port ${port} belongs to another app. Nothing was changed." >&2; exit 1; fi
if [ ${force ? 1 : 0} = 0 ] && docker exec "$C" sh -c 'grep -q "\\"id\\"" /app/data/profiles.json 2>/dev/null || ls /app/data/characters/*.json >/dev/null 2>&1'; then
  echo "The Pi already has profiles or characters. Nothing was changed. To overwrite them: node scripts/deploy-pi.ts --data --force" >&2; exit 1
fi
docker exec -i "$C" tar -xzf - --no-same-owner --no-same-permissions -C /app/data
echo "Copied your profiles, characters and packs."`;

/** Files go through the connection itself, so there is one passphrase prompt and nothing left behind on the Pi. */
function sendFiles(host: string, cwd: string, files: string[], script: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const b64 = Buffer.from(script).toString('base64');
    const ssh = spawn('ssh', [host, `bash -c "$(echo ${b64} | base64 -d)"`], { stdio: ['pipe', 'inherit', 'inherit'] });
    const tar = spawn('tar', ['-czf', '-', ...files], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    ssh.stdin.on('error', () => {}); // the Pi stopped early and has said why
    ssh.on('error', reject);
    tar.on('error', reject);
    tar.stdout.pipe(ssh.stdin, { end: false });
    // on a tar failure, cut the connection so the Pi sees a broken archive, not a short one
    tar.on('close', (code) => { if (code) { ssh.kill(); reject(new Error('Could not pack the files.')); } else ssh.stdin.end(); });
    ssh.on('close', (code) => resolve(code ?? 1));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2);
  const opt = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const host = opt('--host') ?? 'pi-node-1';
  const port = JSON.parse(fs.readFileSync(path.join(root, 'hub.json'), 'utf8')).port as number;
  const data = args.includes('--data');
  const cwd = data ? path.join(root, 'data') : root;
  const files = (data ? DATA : APP).filter((f) => fs.existsSync(path.join(cwd, f)));
  if (!data && files.length < APP.length) throw new Error(`Missing: ${APP.filter((f) => !files.includes(f)).join(', ')}`);
  console.log(`Connecting to ${host}. Type your SSH key's passphrase if asked.`);
  const code = await sendFiles(host, cwd, files, data ? remoteData(port, args.includes('--force')) : remoteApp(opt('--dir')));
  if (code) { console.error('\nNot finished. See the message above.'); process.exit(1); }
  console.log(data ? '\nNow press Restart on Loreforge in the hub, so it reads them. Do this before anyone uses it.' : '\nNow open the hub at http://pi-node-1.local:4000 and press Launch on Loreforge. If it was already there, press Rebuild (Admin).');
}
