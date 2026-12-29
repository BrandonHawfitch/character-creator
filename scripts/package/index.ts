/**
 * Makes the downloads: npm run package
 *
 * Windows gets one program with everything inside. For macOS and Linux it is a folder with the official Node.js
 * program in it, which keeps its signature: macOS doesn't start programs that were changed after signing.
 * Name targets to make only those: npm run package -- windows linux-arm64
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as ResEdit from 'resedit';
import { build } from 'vite';
import { type Entry, fromTarGz, tarGz, zip } from './archive.ts';

const NODE = '26.15.1';
const TARGETS = {
  windows: 'win-x64',
  'mac-apple-silicon': 'darwin-arm64',
  'mac-intel': 'darwin-x64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
} as const;
type Target = keyof typeof TARGETS;

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'release');
const work = path.join(root, 'node_modules/.cache/loreforge');
const { version, description } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const mb = (b: Buffer) => `${(b.length / 1e6).toFixed(0)} MB`;

// ---- Node.js itself, from its own site and checked against the list published there

const site = `https://nodejs.org/dist/v${NODE}`;
async function fetched(name: string): Promise<Buffer> {
  const r = await fetch(`${site}/${name}`);
  if (!r.ok) throw new Error(`${site}/${name}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
let sums: string | undefined;
async function official(name: string): Promise<Buffer> {
  const file = path.join(work, NODE, name.replaceAll('/', '-'));
  if (fs.existsSync(file)) return fs.readFileSync(file);
  console.log(`  getting ${name}`);
  sums ??= (await fetched('SHASUMS256.txt')).toString('utf8');
  const wanted = sums
    .split('\n')
    .find((l) => l.endsWith(`  ${name}`))
    ?.split(' ')[0];
  const data = await fetched(name);
  if (!wanted || sha(data) !== wanted) throw new Error(`${name} isn't what nodejs.org says it should be.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return data;
}
/** The Node.js program for a system. */
async function nodeFor(system: string) {
  if (system.startsWith('win')) return official(`${system}/node.exe`);
  return fromTarGz(await official(`node-v${NODE}-${system}.tar.gz`), '/bin/node')['/bin/node'];
}

// ---- the app

/** Puts the server and its libraries in one file. */
async function bundle(format: 'cjs' | 'es') {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    ssr: { noExternal: true },
    build: {
      ssr: 'server/launch.ts',
      outDir: path.join(work, format),
      emptyOutDir: true,
      target: 'node22',
      minify: false,
      rolldownOptions: { output: { format, entryFileNames: 'loreforge.js', codeSplitting: false } },
    },
  });
  return path.join(work, format, 'loreforge.js');
}
/** Everything the server reads that isn't code, by the name it asks for. */
function files(): string[] {
  const inside = (dir: string) =>
    fs
      .readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => path.relative(root, path.join(f.parentPath, f.name)).replaceAll('\\', '/'));
  return [
    // every browser that can run the app reads .woff2
    ...inside('dist').filter((f) => !f.endsWith('.woff')),
    ...inside('content'),
    'helper/loreforge-ai.mjs',
    'package.json',
  ];
}
const notes = (how: string[]) =>
  Buffer.from(
    [
      `Loreforge ${version}`,
      description,
      '',
      ...how,
      '',
      'Phones and other computers on the same Wi-Fi can join: in Loreforge, open a campaign',
      'and choose "Invite players".',
      '',
      'Your characters and campaigns are kept outside of this folder, so you can replace it',
      'with a newer version at any time. The window shows where they are.',
      '',
      'The licenses of Loreforge and of what it is made with are in LICENSES.txt.',
      '',
    ].join('\r\n'),
  );
/** Our license and those of everything that is inside, as they ask for. */
async function licenses(): Promise<Buffer> {
  const { packages } = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  // the interface is built from development packages, but these parts of them end up in it
  const shown = ['preact', '@fontsource/alegreya-sans', '@fontsource-variable/grenze-gotisch'];
  const used = Object.keys(packages).filter(
    (p) => p && (!packages[p].dev || shown.includes(p.replace('node_modules/', ''))),
  );
  const texts = used.map((p) => {
    const dir = path.join(root, p);
    const file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
    if (!file) throw new Error(`${p} has no license file.`);
    return [p.replace('node_modules/', ''), fs.readFileSync(path.join(dir, file), 'utf8')];
  });
  const node = fromTarGz(await official(`node-v${NODE}-linux-x64.tar.gz`), `linux-x64/LICENSE`);
  return Buffer.from(
    [
      ['Loreforge', read('LICENSE').toString('utf8')],
      ['What Loreforge is made with', read('NOTICE.md').toString('utf8')],
      ['5e-database', read('sources/5e-database/LICENSE.md').toString('utf8')],
      ...texts,
      ['Node.js', node['linux-x64/LICENSE'].toString('utf8')],
    ]
      .map(([name, text]) => `${'='.repeat(80)}\n${name}\n${'='.repeat(80)}\n\n${text.trim()}\n`)
      .join('\n'),
  );
}

/** The program for Windows: Node.js with the app inside, and our name and icon instead of its own. */
async function windows(): Promise<Buffer> {
  const exe = ResEdit.NtExecutable.from(await nodeFor('win-x64'), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const icons = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(import.meta.dirname, 'loreforge.ico')));
  for (const g of ResEdit.Resource.IconGroupEntry.fromEntries(res.entries))
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      g.id,
      g.lang,
      icons.icons.map((i) => i.data),
    );
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const [major, minor, patch] = version.split('.').map(Number);
  info.setFileVersion(major, minor, patch, 0);
  info.setProductVersion(major, minor, patch, 0);
  for (const lang of info.getAllLanguagesForStringValues())
    info.setStringValues(lang, {
      ProductName: 'Loreforge',
      FileDescription: 'Loreforge',
      CompanyName: '',
      LegalCopyright: 'MIT License. Contains Node.js, copyright Node.js contributors.',
      InternalName: 'loreforge',
      OriginalFilename: 'Loreforge.exe',
    });
  info.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  const base = path.join(work, 'base.exe');
  fs.writeFileSync(base, Buffer.from(exe.generate()));

  const output = path.join(work, 'Loreforge.exe');
  const config = path.join(work, 'sea.json');
  fs.writeFileSync(
    config,
    JSON.stringify({
      main: await bundle('cjs'),
      output,
      executable: base,
      disableExperimentalSEAWarning: true,
      assets: Object.fromEntries(files().map((f) => [f, path.join(root, f)])),
    }),
  );
  // the version that prepares it has to be the version that is in it
  const system = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
  const builder = path.join(work, process.platform === 'win32' ? 'node.exe' : 'node');
  fs.writeFileSync(builder, await nodeFor(system), { mode: 0o755 });
  execFileSync(builder, [`--build-sea=${config}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  return fs.readFileSync(output);
}

const MAC = `#!/bin/bash
# Starts Loreforge. macOS marks everything that was downloaded; once you have allowed this file, its own folder is fine.
cd "$(dirname "$0")" || exit 1
xattr -dr com.apple.quarantine . 2>/dev/null
exec ./app/node ./app/loreforge.mjs
`;
const LINUX = `#!/bin/sh
# Starts Loreforge.
cd "$(dirname "$0")" || exit 1
exec ./app/node ./app/loreforge.mjs
`;
async function folder(target: Target): Promise<Entry[]> {
  const mac = target.startsWith('mac');
  const start = mac ? 'Loreforge.command' : 'loreforge.sh';
  const how = mac
    ? [
        'To start: open "Loreforge.command". Your browser opens by itself.',
        '',
        'The first time, macOS says it could not verify the file. Press Done, then open',
        'System Settings > Privacy & Security, scroll down and choose "Open Anyway".',
      ]
    : ['To start: run ./loreforge.sh in a terminal. Your browser opens by itself.'];
  return [
    { name: `Loreforge/${start}`, data: Buffer.from(mac ? MAC : LINUX), run: true },
    { name: 'Loreforge/READ ME FIRST.txt', data: notes(how) },
    { name: 'Loreforge/LICENSES.txt', data: await licenses() },
    { name: 'Loreforge/app/node', data: await nodeFor(TARGETS[target]), run: true },
    { name: 'Loreforge/app/loreforge.mjs', data: fs.readFileSync(await bundle('es')) },
    ...files().map((f) => ({ name: `Loreforge/app/${f}`, data: read(f) })),
  ];
}

const asked = process.argv.slice(2);
const wrong = asked.find((t) => !Object.hasOwn(TARGETS, t));
if (wrong) throw new Error(`There is no "${wrong}". Choose from: ${Object.keys(TARGETS).join(', ')}`);
console.log(`Loreforge ${version}`);
await build({ configFile: path.join(root, 'vite.config.ts'), logLevel: 'warn' });
fs.mkdirSync(out, { recursive: true });
for (const target of (asked.length ? asked : Object.keys(TARGETS)) as Target[]) {
  const win = target === 'windows';
  const data = win
    ? zip([
        { name: 'Loreforge/Loreforge.exe', data: await windows() },
        {
          name: 'Loreforge/READ ME FIRST.txt',
          data: notes([
            'To start: open Loreforge.exe. Your browser opens by itself.',
            '',
            'The first time, Windows may say it protected your PC, because the program is not',
            'signed by a company it knows. Choose "More info", then "Run anyway". If it asks',
            'about the network, allow private networks, so that phones on your Wi-Fi can join.',
          ]),
        },
        { name: 'Loreforge/LICENSES.txt', data: await licenses() },
      ])
    : tarGz(await folder(target));
  const name = `Loreforge-${version}-${target}.${win ? 'zip' : 'tar.gz'}`;
  fs.writeFileSync(path.join(out, name), data);
  console.log(`  ${name}: ${mb(data)}`);
}
const made = fs.readdirSync(out).filter((f) => f.startsWith(`Loreforge-${version}-`));
fs.writeFileSync(
  path.join(out, 'SHA256SUMS.txt'),
  made.map((f) => `${sha(fs.readFileSync(path.join(out, f)))}  ${f}\n`).join(''),
);
