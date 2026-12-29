/** Starting up: which version it is, where it can be reached, and never two servers on one folder. */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { About, buildOf } from '../server/about.ts';
import { fromFolder } from '../server/assets.ts';
import { dataFolder } from '../server/desktop.ts';
import { addressesOf } from '../server/net.ts';
import { start } from '../server/start.ts';
import { testApp } from './app.ts';

const { app, call } = testApp('start');
const folder = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loreforge-start-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const free = async () => {
  const s = http.createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
};

it('says which version it is, and remembers mistakes for whoever looks after it', async () => {
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  expect((await call('GET', 'version')).body).toMatchObject({ app: 'loreforge', version });
  expect((await call('GET', 'about')).status).toBe(401);
  const dm = (await call('POST', 'profiles', { name: 'Dana' })).cookie;
  const ben = (await call('POST', 'profiles', { name: 'Ben' })).cookie;
  app.about.note('GET /api/x', new Error('A gear came off'));
  const seen = (await call('GET', 'about', undefined, dm)).body;
  expect(seen).toMatchObject({ version, node: process.versions.node, profiles: 2, campaigns: 1 });
  expect(seen.errors[0].text).toContain('A gear came off');
  expect((await call('GET', 'about', undefined, ben)).body.errors).toEqual([]);
  for (let i = 0; i < 50; i++) app.about.note('x', i);
  expect(app.about.errors()).toHaveLength(20);
});
it('knows its version without having been built', () => {
  const none = new About(() => undefined);
  expect(none.build).toEqual({ version: '?', build: 'not built', made: '' });
  const files: Record<string, string> = { 'package.json': '{"version":"9.9.9"}', 'dist/build.json': '{broken' };
  expect(buildOf((n) => (files[n] ? Buffer.from(files[n]) : undefined)).version).toBe('9.9.9');
});
it('reads only its own files', () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'secret'), 'x');
  fs.writeFileSync(path.join(dir, 'app', 'page'), 'y');
  const read = fromFolder(path.join(dir, 'app'));
  expect(read('page')?.toString()).toBe('y');
  for (const n of ['../secret', 'none', '.', '..']) expect(read(n), n).toBeUndefined();
});
it('finds the address phones can use, and leaves out virtual machines', () => {
  const v4 = (address: string, internal = false) => [{ family: 'IPv4', address, internal }] as any;
  expect(
    addressesOf(8080, {
      'Loopback Pseudo-Interface 1': v4('127.0.0.1', true),
      'vEthernet (WSL)': v4('172.20.0.1'),
      Ethernet: v4('10.1.2.3'),
      Unplugged: v4('169.254.1.1'),
      'Wi-Fi': v4('192.168.1.20'),
    }),
  ).toEqual(['http://192.168.1.20:8080', 'http://10.1.2.3:8080']);
});
it('keeps its data where each system expects it', () => {
  expect(dataFolder('win32', { APPDATA: 'C:\\U\\R' }, 'C:\\U')).toBe('C:\\U\\R\\Loreforge');
  expect(dataFolder('darwin', {}, '/Users/d')).toBe('/Users/d/Library/Application Support/Loreforge');
  expect(dataFolder('linux', {}, '/home/d')).toBe('/home/d/.local/share/loreforge');
  expect(dataFolder('linux', { LOREFORGE_DATA: '/x' }, '/home/d')).toBe('/x');
});
it('finds itself when it runs already, and another port when something else is there', async () => {
  const [one, two, port] = [folder(), folder(), await free()];
  const a = await start({ data: one, port, host: '127.0.0.1', more: 20 });
  onTestFinished(a.stop);
  expect(a.url).toBe(`http://localhost:${port}`);
  const again = await start({ data: one, port, host: '127.0.0.1', more: 20 });
  expect(again).toMatchObject({ url: a.url, again: true });
  const b = await start({ data: two, port, host: '127.0.0.1', more: 20 });
  onTestFinished(b.stop);
  expect(b.again).toBeUndefined();
  expect(b.url).not.toBe(a.url);
  await expect(start({ data: folder(), port, host: '127.0.0.1' })).rejects.toThrow(/EADDRINUSE/);
});
