/** Where others on the same network can reach this computer. */
import fs from 'node:fs';
import os from 'node:os';

/** Adapters of virtual machines and private tunnels: phones on the Wi-Fi can't reach those. */
const VIRTUAL =
  /vethernet|virtual|vmware|vbox|docker|^br-|^veth|wsl|hyper-v|tailscale|zerotier|loopback|^tun|^tap|^utun|bluetooth/i;
const home = (a: string) =>
  a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3;

export function addressesOf(port: number, all = os.networkInterfaces()): string[] {
  return Object.entries(all)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, l]) =>
      (l ?? []).filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')),
    )
    .sort((a, b) => home(a.address) - home(b.address))
    .map((i) => `http://${i.address}:${port}`);
}
/** Inside a container its own address is of no use to anyone: only what it was told counts. */
export const reachable = (port: number): string[] =>
  process.env.PUBLIC_URL ? [process.env.PUBLIC_URL] : fs.existsSync('/.dockerenv') ? [] : addressesOf(port);
