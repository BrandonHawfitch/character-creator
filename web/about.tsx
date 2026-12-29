/** Which version this is, and what to send along when something goes wrong. */
import { useState } from 'preact/hooks';
import { api } from './api.ts';
import { useFresh } from './live.ts';
import { errorText, useApp } from './ui.tsx';

interface AboutInfo {
  version: string;
  build: string;
  made: string;
  node: string;
  system: string;
  as: string;
  minutes: number;
  profiles: number;
  campaigns: number;
  characters: number;
  packs: number;
  problems: number;
  errors: { at: string; where: string; text: string }[];
}
/** Mistakes on this page since it was opened. */
const slips: string[] = [];
export function noteSlip(e: unknown) {
  const text = e instanceof Error ? (e.stack ?? e.message).split('\n').slice(0, 4).join('\n') : String(e);
  slips.push(`${new Date().toISOString()} ${location.hash.replace(/\/[\w-]{10,}/g, '/…') || '#/'}\n${text}`);
  if (slips.length > 10) slips.shift();
}
addEventListener('error', (e) => noteSlip(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => noteSlip(e.reason));

/** Says a lot about the program and nothing about anyone in it. */
export const report = (a: AboutInfo) =>
  [
    `Loreforge ${a.version} (${a.build}${a.made ? `, ${a.made}` : ''})`,
    `Server: ${a.as}, ${a.system}, Node ${a.node}, running for ${a.minutes} min`,
    `Browser: ${navigator.userAgent}`,
    `Screen: ${innerWidth} × ${innerHeight}, ${devicePixelRatio}x, ${matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'}`,
    `Has: ${a.profiles} profiles, ${a.campaigns} campaigns, ${a.characters} characters, ${a.packs} packs, ${a.problems} damaged files`,
    a.errors.length
      ? `Errors on the server:\n${a.errors.map((e) => `${e.at} ${e.where}\n${e.text}`).join('\n')}`
      : 'Errors on the server: none',
    slips.length ? `Errors on this page:\n${slips.join('\n')}` : 'Errors on this page: none',
  ].join('\n');

export function AboutPanel() {
  const { say } = useApp();
  const f = useFresh<AboutInfo>(
    () => api('GET', 'about'),
    () => false,
  );
  const [shown, setShown] = useState('');
  return (
    <section class="panel stack" id="about">
      <h2>About Loreforge</h2>
      {f.v ? (
        <>
          <p>
            Version <b>{f.v.version}</b>{' '}
            <span class="soft">
              (build {f.v.build}
              {f.v.made && `, ${f.v.made}`})
            </span>
          </p>
          <p>
            Something not working? Send these details along when you report it. They describe the app and your browser,
            not your characters or who plays.
          </p>
          <div>
            <button
              onClick={async () => {
                const text = report(await api<AboutInfo>('GET', 'about'));
                try {
                  await navigator.clipboard.writeText(text);
                  say('Copied.');
                } catch {
                  // only allowed on secure addresses, and a home network has none
                  setShown(text);
                }
              }}
            >
              Copy details
            </button>
          </div>
          {shown && (
            <textarea
              readOnly
              rows={8}
              value={shown}
              aria-label="Details to copy"
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <small>
            Rules content from the System Reference Documents 5.1 and 5.2.1 by Wizards of the Coast, under{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer noopener">
              CC BY 4.0
            </a>
            . Loreforge isn’t affiliated with or endorsed by Wizards of the Coast.
          </small>
        </>
      ) : (
        <p>{f.error ? errorText(f.error) : 'Loading…'}</p>
      )}
    </section>
  );
}
