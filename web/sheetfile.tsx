/** Characters from sheets made elsewhere: choosing the file, and checking what became of it. */
import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { signed } from '../shared/engine.ts';
import { differences, unlisted, unmarked } from '../shared/sheetfile/compare.ts';
import type { Character, Edition, Imported, Sheet } from '../shared/types.ts';
import { readFiles } from '../shared/util.ts';
import { api, ApiError } from './api.ts';
import { asThem } from './as.ts';
import { Dialog, errorText, go, Icon, Note, useApp, useChar } from './ui.tsx';

type Answer = { character: Character } | { ask: { name: string; sure?: Edition } };
const TYPES = '.pdf,.docx,.txt,.md,.html,.htm,.json,application/pdf,application/json,text/plain';

async function send(f: File, edition: Edition | 'auto'): Promise<Answer> {
  let r: Response;
  try {
    r = await fetch(asThem(`/api/sheets/${edition}/${encodeURIComponent(f.name)}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: f,
    });
  } catch {
    throw new ApiError(0, 'Can’t reach Loreforge. Check that it’s running and that you’re on the same network.', null);
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `${f.name} couldn’t be read (${r.status}).`, data);
  return data;
}

/** A button that takes Loreforge's own files as well as sheets from anywhere else. One sheet opens on its review. */
export function ImportCharacters({ children, onDone }: { children: ComponentChildren; onDone: () => void }) {
  const { me, say } = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ file: File; name: string; sure?: Edition; answer: (e?: Edition) => void } | null>(
    null,
  );
  const read = async (files: File[]) => {
    setBusy(true);
    const made: Character[] = [];
    const wrong: string[] = [];
    let own = 0;
    for (const f of files) {
      try {
        if (/\.json$/i.test(f.name)) {
          const not = 'isn’t a Loreforge character. Classes, spells and other content are imported in the Workshop.';
          for (const c of await readFiles([f], 'loreforge.character', not)) {
            await api('POST', 'characters', { ...c, ownerId: me.id });
            own++;
          }
          continue;
        }
        let got = await send(f, 'auto');
        if ('ask' in got) {
          const { name, sure } = got.ask;
          const e = await new Promise<Edition | undefined>((answer) => setAsk({ file: f, name, sure, answer }));
          setAsk(null);
          if (!e) continue;
          got = await send(f, e);
        }
        if ('character' in got) made.push(got.character);
      } catch (e) {
        wrong.push(errorText(e));
      }
    }
    setBusy(false);
    if (own || made.length) onDone();
    if (wrong.length) say(wrong.join(' '), true);
    else if (own + made.length > 1 || (own && !made.length))
      say(made.length > 1 ? 'Imported. Open each one’s Review to check it against its sheet.' : 'Imported.');
    if (made.length === 1 && !own) go(`#/c/${made[0].id}/build/review`);
  };
  return (
    <>
      <button disabled={busy} onClick={() => file.current?.click()}>
        {busy ? 'Reading…' : children}
      </button>
      <input
        ref={file}
        type="file"
        accept={TYPES}
        aria-label="Import character files"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void read(files);
        }}
      />
      {ask && (
        <Dialog title="Which rules is it made with?" onClose={() => ask.answer()}>
          <p>
            {ask.sure ? (
              <>
                {ask.name || ask.file.name} looks like a character for the {ask.sure} rules, and you only see the{' '}
                {me.rules} ones. Which should it use?
              </>
            ) : (
              <>
                The sheet of {ask.name || ask.file.name} could be for either version of the rules. Ask your DM if you’re
                not sure, because this can’t be changed later.
              </>
            )}
          </p>
          <div class="row">
            {(['2014', '2024'] as const).map((e) => (
              <button key={e} class={ask.sure === e ? 'primary' : ''} onClick={() => ask.answer(e)}>
                {e} rules
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}

const KINDS: [Imported['notes'][number]['kind'], string][] = [
  ['missing', 'Missing from the sheet'],
  ['unknown', 'Not in the library'],
  ['left', 'Left out or changed'],
];

/** On the review page: where this character and the sheet it came from don't agree, and what the sheet didn't say. */
export function SheetCheck({ c, sheet }: { c: Character; sheet: Sheet }) {
  const { update } = useChar();
  const from = c.imported;
  const off = useMemo(() => differences(c, sheet), [c, sheet]);
  if (!from) return null;
  const lost = [...unmarked(c, sheet), ...unlisted(c, sheet)];
  const byHand = Object.entries(c.overrides).filter(([k, v]) => from.says[k] === v);
  const settable = off.filter((d) => d.key);
  const guesses = from.notes.filter((n) => n.kind === 'guess');
  const set = (put: Record<string, number>) => update((x) => ({ ...x, overrides: { ...x.overrides, ...put } }));
  const drop = (n: Imported['notes'][number]) =>
    update((x) =>
      x.imported ? { ...x, imported: { ...x.imported, notes: x.imported.notes.filter((y) => y.text !== n.text) } } : x,
    );
  const keep = (l: Imported['rest']) =>
    update((x) => {
      if (!x.imported) return x;
      const text = l.map((r) => `${r.label}\n${r.text}`).join('\n\n');
      const rest = x.imported.rest.filter((r) => !l.some((y) => y.label === r.label && y.text === r.text));
      return {
        ...x,
        details: { ...x.details, notes: [x.details.notes, text].filter(Boolean).join('\n\n').slice(0, 60_000) },
        imported: { ...x.imported, rest },
      };
    });
  const show = (n: number, sign?: boolean) => (sign ? signed(n) : n);
  const fine = !off.length && !lost.length && !from.notes.some((n) => n.kind !== 'guess');
  return (
    <section class="panel sheetcheck" aria-label="Check it against the sheet">
      <h2>{fine ? 'It matches the sheet' : 'Check it against the sheet'}</h2>
      <p class="soft">
        {fine
          ? `Every number found in ${from.from} comes out the same here.`
          : `This character was read from ${from.from}. These are the places to look at.`}
      </p>
      {off.length > 0 && (
        <>
          <h3>Different numbers</h3>
          <ul class="plain">
            {off.map((d) => (
              <li class="diff" key={d.key || d.label}>
                <span class="what">
                  <b>{d.label}</b>
                  {d.hint && <small class="soft">{d.hint}</small>}
                </span>
                <span class="pair">
                  <small>Sheet</small> <b>{show(d.sheet, d.signed)}</b>
                </span>
                <span class="pair">
                  <small>Here</small> <b>{show(d.here, d.signed)}</b>
                </span>
                {d.key && (
                  <button onClick={() => set({ [d.key]: d.sheet })} aria-label={`Use the sheet’s ${d.label}`}>
                    Use {show(d.sheet, d.signed)}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p class="soft">
            Usually a choice or an item is missing, and the number is right once that is put in. Using the sheet’s
            number sets it by hand instead: it then stays the same when the character changes.
          </p>
          {settable.length > 1 && (
            <div class="row">
              <button onClick={() => set(Object.fromEntries(settable.map((d) => [d.key, d.sheet])))}>
                Use all {settable.length} of the sheet’s numbers
              </button>
            </div>
          )}
        </>
      )}
      {byHand.length > 0 && (
        <Note>
          {byHand.length === 1 ? '1 number is' : `${byHand.length} numbers are`} set by hand to what the sheet says.{' '}
          <button
            class="quiet"
            onClick={() =>
              update((x) => ({
                ...x,
                overrides: Object.fromEntries(Object.entries(x.overrides).filter(([k, v]) => from.says[k] !== v)),
              }))
            }
          >
            Go back to the calculated {byHand.length === 1 ? 'one' : 'ones'}
          </button>
        </Note>
      )}
      {lost.length > 0 && (
        <>
          <h3>On the sheet, but nothing here gives it</h3>
          <p>{lost.join(', ')}</p>
        </>
      )}
      {KINDS.map(([kind, title]) => {
        const l = from.notes.filter((n) => n.kind === kind);
        return (
          l.length > 0 && (
            <div key={kind}>
              <h3>{title}</h3>
              <ul class="plain">
                {l.map((n) => (
                  <li class="line" key={n.text}>
                    <span class="grow">{n.text}</span>
                    <button class="quiet" aria-label="Seen, take this off the list" onClick={() => drop(n)}>
                      <Icon n="close" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        );
      })}
      {guesses.length > 0 && (
        <details>
          <summary>What was worked out from the numbers</summary>
          <ul>
            {guesses.map((n) => (
              <li key={n.text}>{n.text}</li>
            ))}
          </ul>
        </details>
      )}
      {from.rest.length > 0 && (
        <details>
          <summary>What else the sheet says</summary>
          <p class="soft">
            Its own words, for anything that was missed. They are gone once you’re done checking, unless you add them to
            the character’s notes.
          </p>
          {from.rest.map((r, i) => (
            <div class="own" key={i}>
              <div class="row">
                <h4 class="grow">{r.label}</h4>
                <button onClick={() => keep([r])}>Add to notes</button>
              </div>
              <p>{r.text}</p>
            </div>
          ))}
          {from.rest.length > 1 && <button onClick={() => keep(from.rest)}>Add all of it to the notes</button>}
        </details>
      )}
      <div class="row">
        <button class={fine ? 'primary' : ''} onClick={() => update(({ imported: _, ...x }) => x as Character)}>
          <Icon n="check" />
          Done checking
        </button>
      </div>
    </section>
  );
}
