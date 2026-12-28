/** Bring in content: read it, see what works, correct it, then save it. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { mergePacks } from '../../shared/engine.ts';
import { KIND_LIST, type Draft, type ImportResult, type Kind, type PageLink } from '../../shared/import/index.ts';
import { missingSpells, spellPage } from '../../shared/spells.ts';
import { slug } from '../../shared/util.ts';
import type { Content, Edition, Monster, Pack, PackList } from '../../shared/types.ts';
import { api, contentChanged, loadContent } from '../api.ts';
import { unfinished } from '../../shared/unfinished.ts';
import { EntryForm } from '../editor/index.tsx';
import { ReportView, Tally, TestDrive, useReport } from '../report.tsx';
import { StatBlock } from '../statblock.tsx';
import { Dialog, errorText, Field, go, Icon, Note, Segmented, useApp, useTitle } from '../ui.tsx';

export const KINDS: Record<Kind, string> = {
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species or race',
  subspecies: 'Subspecies or subrace',
  background: 'Background',
  feat: 'Feat',
  spell: 'Spell',
  item: 'Item',
  monster: 'Monster',
  options: 'Option list',
};
type Row = Draft & { keep: boolean; n: number };
type Any = Record<string, any>;
type Got = ImportResult & { url?: string };
let count = 0;
const asLists = (rows: Row[]) => {
  const lists: Any = {};
  for (const r of rows) (lists[KIND_LIST[r.kind]] ??= []).push(r.entry);
  return lists;
};

export function ImportPage() {
  const { say } = useApp();
  const [edition, setEdition] = useState<Edition | null>(null);
  const [from, setFrom] = useState<'url' | 'text' | 'file'>('url');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [got, setGot] = useState<Got | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [lib, setLib] = useState<{ content: Content; packs: Pack[] } | null>(null);
  const [pack, setPack] = useState('');
  const [packName, setPackName] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [links, setLinks] = useState<(PageLink & { on: boolean; state?: 'done' | string })[]>([]);
  const [view, setView] = useState('');
  const [tidy, setTidy] = useState(true);
  useTitle('Import');
  useEffect(() => {
    if (edition) loadContent(edition).then(setLib, (e) => setError(errorText(e)));
  }, [edition]);
  const mine = lib?.packs.filter((p) => !p.id.startsWith('srd') && !p.synced) ?? [];
  const homeOf = (d: Draft) =>
    mine.find((p) => (p[KIND_LIST[d.kind]] as { id: string }[] | undefined)?.some((e) => e.id === d.entry.id));
  /** a class page is mostly read for its subclasses: the tested class that came with the app stays unless asked */
  const builtIn = (d: Draft) =>
    !homeOf(d) &&
    !!lib?.packs.some(
      (p) =>
        p.id.startsWith('srd') &&
        (p[KIND_LIST[d.kind]] as { id: string }[] | undefined)?.some((e) => e.id === d.entry.id),
    );
  const toRows = (r: Got): Row[] =>
    r.drafts.map((d) => ({
      ...d,
      keep:
        !!d.entry.id &&
        !(d.have && r.drafts.length > 3 && !homeOf(d)) &&
        !(d.kind === 'class' && !!r.links?.length && builtIn(d)),
      n: ++count,
    }));
  const take = (r: Got) => {
    setGot(r);
    setRows(toRows(r));
    setPackName(r.title.slice(0, 80) || 'My content');
    // read before: the new version takes the old one's place
    const old = r.drafts.map(homeOf).find((p) => p && !/^(homebrew|my-library)-/.test(p.id));
    setPack(old?.id ?? '');
    // what the page can't do without, and what was read along with it last time, is ticked already
    setLinks(
      (r.links ?? []).map((l) => ({
        ...l,
        on:
          !!l.needed ||
          !!(
            l.have &&
            lib?.packs.some((p) => p.id.startsWith('my-library-') && p.subclasses?.some((s) => s.id === l.have))
          ) ||
          !!(l.have && old && [...(old.subclasses ?? []), ...(old.optionSets ?? [])].some((e) => e.id === l.have)),
      })),
    );
    setTimeout(() => document.getElementById('review')?.focus(), 50);
  };
  const read = async () => {
    setBusy('Reading…');
    setError('');
    try {
      const o = { edition, hint: hint || undefined };
      let body: Any;
      if (from === 'url') body = { ...o, fetch: url.trim() };
      else if (from === 'text') body = { ...o, text };
      else {
        const b = new Uint8Array(await file!.arrayBuffer());
        let s = '';
        for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
        body = { ...o, base64: btoa(s), filename: file!.name };
      }
      take(await api('POST', 'import', body));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy('');
  };
  /** The pages this one relies on, one after another, each knowing what was read before it. */
  const follow = async (what: 'pages' | 'spells') => {
    let now = rows;
    // option lists first: subclasses may use them
    const queue = links
      .filter((l) => l.on && l.state !== 'done' && (l.kind === 'spell') === (what === 'spells'))
      .sort((a, b) => Number(b.kind === 'options') - Number(a.kind === 'options'));
    for (const [i, l] of queue.entries()) {
      setBusy(`Reading ${l.label} (${i + 1} of ${queue.length})…`);
      let state = 'done';
      let more: PageLink[] = [];
      try {
        const r = await api<Got>('POST', 'import', {
          edition,
          fetch: l.url,
          hint: l.kind,
          also: asLists(now.filter((x) => x.entry.id)),
        });
        const add = toRows(r).map((x) => ({ ...x, keep: !!x.entry.id }));
        now = [...now.filter((x) => !add.some((y) => y.kind === x.kind && y.entry.id === x.entry.id)), ...add];
        setRows(now);
        more = r.links ?? [];
        if (!add.length) state = r.notes[0] ?? 'Nothing was recognized on that page.';
      } catch (e) {
        state = errorText(e);
      }
      // pages it needs in turn, such as the spells a subclass names
      const known = new Set(now.filter((x) => x.kind === 'spell').map((x) => x.entry.id));
      setLinks((all) => [
        ...all.map((x) => (x.url === l.url ? { ...x, state } : x)),
        ...more
          .filter(
            (x) => x.kind === 'spell' && !known.has(x.url.split(':').at(-1)!) && !all.some((y) => y.url === x.url),
          )
          .map((x) => ({ ...x, on: false })),
      ]);
      // one page at a time, with a pause: it's somebody else's site
      if (i < queue.length - 1) await new Promise((r) => setTimeout(r, 400));
    }
    setBusy('');
  };
  const ready = edition && (from === 'url' ? url.trim() : from === 'text' ? text.trim() : file);
  const keep = rows.filter((r) => r.keep);
  // everything being imported counts as already there, so a class can be tried with its subclass
  const content = useMemo(
    () =>
      lib && edition
        ? mergePacks(edition, [
            ...lib.packs,
            {
              format: 'loreforge.pack',
              version: 1,
              id: 'homebrew-now',
              name: 'This import',
              edition,
              ...asLists(keep.filter((r) => r.entry.id)),
              ...got?.extras,
            } as Pack,
          ])
        : undefined,
    [lib, rows, got],
  );
  const problem = (r: Row) =>
    unfinished(KIND_LIST[r.kind], r.entry, lib?.content, (l: PackList, id: string) =>
      keep.some((x) => KIND_LIST[x.kind] === l && x.entry.id === id),
    );
  const broken = keep.filter(problem);
  const save = async () => {
    setBusy('Saving…');
    setError('');
    try {
      const target = mine.find((p) => p.id === pack);
      let id = target?.id ?? (slug(packName).slice(0, 70) || 'my-content');
      if (!target && (/^(srd|homebrew-)/.test(id) || lib!.packs.some((p) => p.id === id)))
        id = `my-${id}-${Date.now().toString(36)}`;
      // the same pack name may exist for the other edition
      if (!target) id = `${id}-${edition}`.replace(new RegExp(`(-${edition})+$`), `-${edition}`);
      await api('POST', 'packs', {
        id,
        name: target?.name ?? packName,
        edition,
        description: got?.url ? `Imported from ${got.url}` : undefined,
        ...got?.extras,
        ...asLists(keep),
      });
      contentChanged();
      say(`Saved ${keep.length} ${keep.length === 1 ? 'entry' : 'entries'} to the ${edition} library.`);
      const first = keep.find((r) => r.kind === 'class') ?? keep[0];
      go(`#/library/${edition}/${KIND_LIST[first.kind]}/${encodeURIComponent(first.entry.id)}`);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy('');
  };
  /** earlier uploads with nothing in them that this file or the built-in content doesn't have */
  const covered = got?.whole
    ? mine.filter(
        (p) =>
          p.id !== got.whole!.id &&
          !p.id.startsWith('homebrew-') &&
          Object.values(KIND_LIST).every((l) =>
            ((p[l] ?? []) as { id: string }[]).every((e) =>
              l === 'optionSets'
                ? got.extras?.optionSets?.some((x) => x.id === e.id)
                : got.drafts.some((d) => KIND_LIST[d.kind] === l && d.entry.id === e.id) ||
                  lib!.packs.some(
                    (q) => q.id.startsWith('srd') && (q[l] as { id: string }[] | undefined)?.some((x) => x.id === e.id),
                  ),
            ),
          ),
      )
    : [];
  const addWhole = async () => {
    setBusy('Adding…');
    setError('');
    try {
      await api('POST', 'packs/whole', {
        format: 'loreforge.pack',
        version: 1,
        edition,
        ...got!.whole,
        ...got!.extras,
        ...asLists(got!.drafts as Row[]),
      });
      if (tidy) for (const p of covered) await api('DELETE', `packs/${p.id}`);
      contentChanged();
      say(`Added “${got!.whole!.name}” to the ${edition} library.`);
      go('#/workshop/packs');
    } catch (e) {
      setError(errorText(e));
    }
    setBusy('');
  };
  const edit = (n: number, p: Partial<Row>) => setRows((l) => l.map((r) => (r.n === n ? { ...r, ...p } : r)));
  const shown = rows.filter((r) => r.entry.name?.toLowerCase().includes(view.toLowerCase()));
  const waiting = links.filter((l) => l.state !== 'done' && l.kind !== 'spell');
  const spells = links.filter((l) => l.state !== 'done' && l.kind === 'spell');
  const lacking = useMemo(() => (lib ? missingSpells(lib.content) : []), [lib]);
  const offerSpells = () => {
    take({ format: 'text', drafts: [], notes: [], title: 'Spells', links: [] } as Got);
    setLinks(lacking.map((s) => ({ url: spellPage(s.id, edition!), label: s.name, kind: 'spell' as Kind, on: true })));
  };
  return (
    <div class="stack">
      <section class="panel stack">
        <div class="cols">
          <div class="stack tight">
            <h2>1. Which rules is it for?</h2>
            <div>
              <Segmented
                label="Edition"
                value={edition ?? ('' as Edition)}
                onSet={(e) => {
                  setEdition(e);
                  setGot(null);
                  setRows([]);
                }}
                options={[
                  { id: '2014', name: '2014 rules' },
                  { id: '2024', name: '2024 rules' },
                ]}
              />
            </div>
          </div>
          <div class="stack tight">
            <h2>2. Where is it?</h2>
            <div>
              <Segmented
                label="Source"
                value={from}
                onSet={setFrom}
                options={[
                  { id: 'url', name: 'Web page' },
                  { id: 'text', name: 'Paste text' },
                  { id: 'file', name: 'File' },
                ]}
              />
            </div>
          </div>
        </div>
        {from === 'url' && (
          <Field
            label="Address"
            hint="For a class, use its main page. Its subclasses and option lists are offered next. Only add content you’re allowed to use."
          >
            <input type="url" value={url} onInput={(e) => setUrl(e.currentTarget.value)} placeholder="https://" />
          </Field>
        )}
        {from === 'text' && (
          <Field label="Text" hint="Plain text, Markdown, HTML, CSV or JSON.">
            <textarea style={{ minHeight: '14rem' }} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          </Field>
        )}
        {from === 'file' && (
          <Field label="File" hint="A saved web page, text, Markdown, CSV, or JSON from Loreforge or Kammerer’s app.">
            <input
              type="file"
              accept=".html,.htm,.txt,.md,.csv,.tsv,.json"
              onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
            />
          </Field>
        )}
        <div style={{ maxWidth: '20rem' }}>
          <Field label="What is it?">
            <select value={hint} onChange={(e) => setHint(e.currentTarget.value)}>
              <option value="">Work it out</option>
              {Object.entries(KINDS).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div class="row">
          <button class="primary" disabled={!ready || !!busy} onClick={read}>
            {busy || 'Read it'}
          </button>
          <button disabled={!edition} onClick={() => setAiOpen(true)}>
            AI helper for messy pages
          </button>
          {!edition && <small>Choose an edition first.</small>}
        </div>
      </section>
      {lacking.length > 0 && !got && (
        <section class="panel stack tight">
          <h2>Missing spells</h2>
          <p>
            Your {edition} content names {lacking.length}{' '}
            {lacking.length === 1 ? 'spell that isn’t' : 'spells that aren’t'} in the library, so nobody can pick or
            cast {lacking.length === 1 ? 'it' : 'them'} yet:{' '}
            {lacking
              .slice(0, 8)
              .map((s) => s.name)
              .join(', ')}
            {lacking.length > 8 && ` and ${lacking.length - 8} more`}.
          </p>
          <p>
            <small>
              The free rules cover only part of each class’s list. For the rest, read a wiki’s list for the class, such
              as dnd5e.wikidot.com/spells:warlock, as a web page above.
            </small>
          </p>
          <div>
            <button onClick={offerSpells}>Find these spells</button>
          </div>
        </section>
      )}
      {error && <Note bad>{error}</Note>}
      {got && (
        <section class="panel stack" id="review" tabIndex={-1}>
          <h2>3. Review{rows.length > 0 && `: ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} found`}</h2>
          {got.notes.length > 5 ? (
            <details>
              <summary>{got.notes.length} things to know about this import</summary>
              <ul class="log">
                {got.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </details>
          ) : (
            got.notes.map((n, i) => <Note key={i}>{n}</Note>)
          )}
          {got.whole && rows.length > 0 && (
            <div class="linked stack tight">
              <h3>This is a complete content pack</h3>
              <p>
                Add “{got.whole.name}” as it is: all {rows.length} entries with their option lists, exactly as they were
                exported.
                {lib?.packs.some((p) => p.id === got.whole!.id) &&
                  ' It replaces the pack of the same name that’s here now.'}{' '}
                Your own edits stay in use.
              </p>
              {covered.length > 0 && (
                <label class="row">
                  <input type="checkbox" checked={tidy} onChange={() => setTidy(!tidy)} />
                  <span class="grow">
                    Also delete the earlier upload this file replaces: {covered.map((p) => p.name).join(', ')}
                  </span>
                </label>
              )}
              <div>
                <button class="primary" disabled={!!busy || !lib} onClick={addWhole}>
                  {busy || 'Add the whole file'}
                </button>
              </div>
              <p>
                <small>Or choose entries yourself below.</small>
              </p>
            </div>
          )}
          {waiting.length > 0 && (
            <div class="linked stack tight">
              <h3>This page relies on others</h3>
              <p>
                Subclasses and option lists on their own pages aren’t included until you read them.
                {waiting.some((l) => l.needed) && (
                  <>
                    {' '}
                    <b>
                      {waiting
                        .filter((l) => l.needed)
                        .map((l) => l.label)
                        .join(' and ')}
                    </b>{' '}
                    {waiting.filter((l) => l.needed).length === 1 ? 'is' : 'are'} needed for a choice on this page.
                  </>
                )}
                {waiting.some((l) => l.on && l.have) && ' Reading one again replaces your earlier import of it.'}
              </p>
              <div class="chips">
                {waiting.map((l) => (
                  <button
                    key={l.url}
                    class="chip"
                    aria-pressed={l.on}
                    disabled={!!busy}
                    onClick={() => setLinks(links.map((x) => (x === l ? { ...x, on: !x.on } : x)))}
                  >
                    {l.on && <Icon n="check" />}
                    {l.label}
                    {l.have && <small>in the library</small>}
                  </button>
                ))}
              </div>
              {waiting
                .filter((l) => l.state)
                .map((l) => (
                  <Note bad key={l.url}>
                    {l.label}: {l.state}
                  </Note>
                ))}
              <div class="row">
                <button class="primary" disabled={!!busy || !waiting.some((l) => l.on)} onClick={() => follow('pages')}>
                  {busy || 'Read the ticked pages too'}
                </button>
                <button
                  class="quiet"
                  disabled={!!busy}
                  onClick={() => setLinks(links.map((l) => (l.kind === 'spell' ? l : { ...l, on: true })))}
                >
                  Tick all
                </button>
              </div>
            </div>
          )}
          {spells.length > 0 && (
            <div class="linked stack tight">
              <h3>
                {spells.length} {spells.length === 1 ? 'spell isn’t' : 'spells aren’t'} in your library
              </h3>
              <p>
                Nobody can pick {spells.length === 1 ? 'it' : 'them'} until {spells.length === 1 ? 'it’s' : 'they’re'}{' '}
                here. Tick what you want and Loreforge reads each spell’s own page, about one a second. You review them
                before anything is saved.
              </p>
              <div class="chips many">
                {spells.map((l) => (
                  <button
                    key={l.url}
                    class="chip"
                    aria-pressed={l.on}
                    disabled={!!busy}
                    onClick={() => setLinks(links.map((x) => (x === l ? { ...x, on: !x.on } : x)))}
                  >
                    {l.on && <Icon n="check" />}
                    {l.label}
                  </button>
                ))}
              </div>
              {spells
                .filter((l) => l.state)
                .map((l) => (
                  <Note bad key={l.url}>
                    {l.label}: {l.state}
                  </Note>
                ))}
              <div class="row">
                <button class="primary" disabled={!!busy || !spells.some((l) => l.on)} onClick={() => follow('spells')}>
                  {busy ||
                    `Read ${spells.filter((l) => l.on).length || ''} spell ${spells.filter((l) => l.on).length === 1 ? 'page' : 'pages'}`}
                </button>
                <button
                  class="quiet"
                  disabled={!!busy}
                  onClick={() => {
                    const all = spells.every((l) => l.on);
                    setLinks(links.map((l) => (l.kind === 'spell' ? { ...l, on: !all } : l)));
                  }}
                >
                  {spells.every((l) => l.on) ? 'Untick all' : 'Tick all'}
                </button>
              </div>
            </div>
          )}
          {rows.length > 0 && (
            <p>
              Nothing is saved yet. Open an entry to see what works, try it, or correct it. Untick what you don’t want.
            </p>
          )}
          {rows.length > 3 && rows.some((r) => r.have && !r.keep) && (
            <Note>Entries the library already has start unticked. Tick one to replace the version you have.</Note>
          )}
          {rows.length > 12 && (
            <div class="row">
              <input
                class="grow"
                type="search"
                aria-label="Find an entry"
                placeholder="Find an entry"
                value={view}
                onInput={(e) => setView(e.currentTarget.value)}
              />
              <button onClick={() => setRows(rows.map((r) => ({ ...r, keep: true })))}>All</button>
              <button onClick={() => setRows(rows.map((r) => ({ ...r, keep: false })))}>None</button>
            </div>
          )}
          <div class="stack tight">
            {shown.slice(0, 200).map((r) => (
              <DraftRow
                key={r.n}
                r={r}
                edited={
                  !!homeOf(r)?.id.startsWith('homebrew-') ||
                  mine.some(
                    (p) =>
                      p.id.startsWith('homebrew-') &&
                      (p[KIND_LIST[r.kind]] as { id: string }[] | undefined)?.some((x) => x.id === r.entry.id),
                  )
                }
                edit={(p) => edit(r.n, p)}
                content={content}
                trouble={problem(r)}
                rows={rows}
                few={rows.length < 25}
              />
            ))}
            {shown.length > 200 && (
              <Note>{shown.length - 200} more. Search to find one; ticked entries are saved either way.</Note>
            )}
          </div>
          {rows.length > 0 && (
            <div class="stack tight">
              <h2>4. Save</h2>
              <div class="row">
                <select
                  style={{ width: 'auto' }}
                  aria-label="Pack"
                  value={pack}
                  onChange={(e) => setPack(e.currentTarget.value)}
                >
                  <option value="">A new pack</option>
                  {mine.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {!pack && (
                  <input
                    class="grow"
                    aria-label="Pack name"
                    maxLength={80}
                    value={packName}
                    onInput={(e) => setPackName(e.currentTarget.value)}
                  />
                )}
              </div>
              {keep.some((r) => homeOf(r)?.id === pack && pack) && (
                <Note>
                  The versions already in this pack are replaced. Characters that use them pick up the change.
                </Note>
              )}
              {broken.length > 0 && (
                <Note bad>
                  Fix or untick first:{' '}
                  {broken
                    .slice(0, 5)
                    .map((r) => `${r.entry.name || 'unnamed'} (${problem(r)})`)
                    .join('; ')}
                  {broken.length > 5 && ` and ${broken.length - 5} more`}
                </Note>
              )}
              <div class="row">
                <button
                  class="primary"
                  disabled={!!busy || !keep.length || !!broken.length || (!pack && !packName.trim())}
                  onClick={save}
                >
                  Save {keep.length} to the {edition} library
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {aiOpen && edition && (
        <AiDialog
          edition={edition}
          hint={hint}
          url={got?.url}
          text={from === 'text' ? text : (got?.plain ?? '')}
          onResult={(r) => {
            setAiOpen(false);
            take({ ...r, plain: got?.plain ?? text, url: got?.url });
          }}
          onClose={() => setAiOpen(false)}
        />
      )}
    </div>
  );
}

function DraftRow({
  r,
  edit,
  content,
  trouble,
  rows,
  few,
  edited,
}: {
  edited: boolean;
  r: Row;
  edit: (p: Partial<Row>) => void;
  content?: Content;
  trouble: string;
  rows: Row[];
  few: boolean;
}) {
  const [open, setOpen] = useState(rows.length === 1);
  const [tab, setTab] = useState<'check' | 'try' | 'edit'>(trouble ? 'edit' : 'check');
  const e = r.entry as Any;
  const report = useReport(few || open ? r.kind : undefined, r.entry, content);
  const lists = [...JSON.stringify(e).matchAll(/"from":"([\w-]+)"/g)].map((m) => m[1]);
  const cls = r.kind === 'class' ? e.id : r.kind === 'subclass' ? e.classId : '';
  const checks = !['spell', 'background'].includes(r.kind);
  return (
    <div class={`draft${open ? ' open' : ''}`}>
      <div class="row">
        <input
          type="checkbox"
          checked={r.keep}
          aria-label={`Include ${e.name || 'unnamed entry'}`}
          onChange={() => edit({ keep: !r.keep })}
        />
        <button class="rowname grow" style={{ minHeight: '44px' }} aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>{e.name || 'Unnamed'}</b>{' '}
          <small>
            {KINDS[r.kind]}
            {e.features ? `, ${e.features.length} features` : ''}
            {e.options ? `, ${e.options.length} options` : ''}
            {r.kind === 'spell' ? `, ${e.level ? `level ${e.level}` : 'cantrip'}` : ''}
            {e.source && `, ${e.source}`}
            {r.have && ' · already in the library'}
          </small>
        </button>
        {checks && <Tally r={report} />}
        {(!r.sure || trouble) && <b class="flag">CHECK</b>}
      </div>
      {open && content && (
        <div class="stack draftin">
          {trouble && <Note bad>To save this, {trouble}.</Note>}
          {edited && (
            <Note>
              You’ve edited this one by hand. Your edited version stays in use after importing. To use the new import,
              open it in the Library, choose Edit, then “Go back to the original”.
            </Note>
          )}
          {r.notes
            .filter((n) => !/Import that list too/.test(n) || lists.some((l) => !content?.optionSets[l]))
            .map((n, i) => (
              <Note key={i}>{n}</Note>
            ))}
          <div>
            <Segmented
              label="View"
              value={tab}
              onSet={setTab}
              options={[
                ...(checks ? [{ id: 'check' as const, name: r.kind === 'monster' ? 'Stat block' : 'What works' }] : []),
                ...(cls && content.classes[cls] ? [{ id: 'try' as const, name: 'Try it' }] : []),
                { id: 'edit' as const, name: 'Edit' },
              ]}
            />
          </div>
          {tab === 'check' && r.kind === 'monster' && !trouble && <StatBlock m={e as Monster} />}
          {tab === 'check' && checks && r.kind !== 'monster' && <ReportView r={report} onFix={() => setTab('edit')} />}
          {tab === 'try' && cls && (
            <TestDrive content={content} classId={cls} subclass={r.kind === 'subclass' ? e.id : undefined} />
          )}
          {(tab === 'edit' || !checks) && (
            <EntryForm
              list={KIND_LIST[r.kind]}
              e={e}
              content={content}
              onChange={(x) => edit({ entry: x as Row['entry'] })}
              also={rows
                .filter((x) => x.keep && x.n !== r.n && x.entry.id)
                .map((x) => ({ list: KIND_LIST[x.kind], id: x.entry.id, name: x.entry.name ?? '' }))}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the AI helper

interface AiView {
  connected: boolean;
  status: Any | null;
  jobs: {
    id: string;
    type: string;
    model?: string;
    state: string;
    note?: string;
    progress?: number;
    error?: string;
    result?: ImportResult;
  }[];
}
function AiDialog({
  edition,
  hint,
  url,
  text,
  onResult,
  onClose,
}: {
  edition: Edition;
  hint: string;
  url?: string;
  text: string;
  onResult: (r: ImportResult) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState<AiView | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [model, setModel] = useState(() => localStorage.getItem('ai-model') ?? '');
  const [want, setWant] = useState('');
  const [src, setSrc] = useState(text);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        setV(await api('GET', 'ai'));
      } catch (e) {
        setError(errorText(e));
      }
      if (!stop) setTimeout(tick, 1500);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, []);
  const job = v?.jobs[0];
  useEffect(() => {
    if (job && job.id === want && job.type === 'extract' && job.state === 'done' && job.result) onResult(job.result);
  }, [job?.state, want]);
  const send = async (b: Any) => {
    setError('');
    try {
      const r = await api('POST', 'ai/command', b);
      if (b.type === 'extract') setWant(r.id);
      setV(await api('GET', 'ai'));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const choose = (m: string) => {
    setModel(m);
    localStorage.setItem('ai-model', m);
  };
  const s = v?.status;
  const busy = job && (job.state === 'waiting' || job.state === 'running');
  const ready = [
    ...(s?.models ?? []).filter((m: Any) => m.ready && s?.engine).map((m: Any) => ({ id: m.id, label: m.label })),
    ...(s?.ollama ?? []).map((m: Any) => ({ id: `ollama:${m.name}`, label: `${m.name} (Ollama)` })),
  ];
  const pick = ready.some((m) => m.id === model) ? model : (ready[0]?.id ?? '');
  const cmd = `irm ${location.origin}/helper/loreforge-ai.mjs -OutFile loreforge-ai.mjs; node loreforge-ai.mjs ${location.origin} ${code}`;
  const cmdUnix = `curl -O ${location.origin}/helper/loreforge-ai.mjs && node loreforge-ai.mjs ${location.origin} ${code}`;
  return (
    <Dialog wide title="AI helper" onClose={onClose}>
      <p>
        For messy pages the normal reader can’t follow. A language model on <b>this computer</b> works out which
        paragraphs belong together. The wording is still copied from the source, and you review it the same way. It
        doesn’t work out rules any better than the normal reader.
      </p>
      {error && <Note bad>{error}</Note>}
      {!v ? (
        <p>Checking…</p>
      ) : !v.connected ? (
        <div class="stack tight">
          <h3>Connect this computer</h3>
          <p>
            You need{' '}
            <a href="https://nodejs.org" target="_blank" rel="noreferrer">
              Node.js
            </a>{' '}
            20 or newer. The helper only sorts text; it can’t be used to open your files.
          </p>
          {!code ? (
            <div>
              <button
                class="primary"
                onClick={async () => {
                  try {
                    setCode((await api('POST', 'ai/pair', {})).code);
                  } catch (e) {
                    setError(errorText(e));
                  }
                }}
              >
                Get a connection code
              </button>
            </div>
          ) : (
            <>
              <p>Run this in a terminal and leave it open. The code works once, for ten minutes.</p>
              <Field label="Windows (PowerShell)">
                <input readOnly value={cmd} onFocus={(e) => e.currentTarget.select()} />
              </Field>
              <Field label="Mac or Linux">
                <input readOnly value={cmdUnix} onFocus={(e) => e.currentTarget.select()} />
              </Field>
              <p role="status">Waiting for the helper…</p>
            </>
          )}
        </div>
      ) : (
        <>
          <Note>
            Connected to <b>{s?.computer}</b>
            {s?.gpu ? `: ${s.gpu}, ${s.vramGB} GB` : s?.ramGB ? `: ${s.ramGB} GB of memory` : ''}.
          </Note>
          {busy && (
            <div class="stack tight" role="status">
              <p>
                <b>
                  {job.type === 'install'
                    ? 'Installing the engine'
                    : job.type === 'download'
                      ? `Downloading ${s?.models?.find((m: Any) => m.id === job.model)?.label}`
                      : 'Reading your text'}
                </b>{' '}
                {job.note}
              </p>
              {job.progress !== undefined && (
                <div class="bar">
                  <i style={{ width: `${job.progress * 100}%` }} />
                </div>
              )}
              <div>
                <button onClick={() => send({ type: 'cancel' })}>Stop</button>
              </div>
            </div>
          )}
          {job?.state === 'failed' && <Note bad>{job.error}</Note>}
          {s && !s.engine && (
            <div class="stack tight">
              <h3>Install the engine</h3>
              <p>A one-time download of a few hundred MB, kept in {s.folder} on this computer.</p>
              <div>
                <button
                  class={ready.length ? '' : 'primary'}
                  disabled={!!busy}
                  onClick={() => send({ type: 'install' })}
                >
                  Install the engine
                </button>
              </div>
            </div>
          )}
          {s?.engine && (
            <div>
              <h3>Models</h3>
              {s.models?.map((m: Any) => (
                <div class="line" key={m.id}>
                  <span class="grow">
                    <b>{m.label}</b>
                    {m.recommended && <small> · suggested for this computer</small>}
                    <br />
                    <small>
                      {m.sizeGB} GB. {m.notes}{' '}
                      {m.fits === 'slow' ? 'Will be slow here.' : m.fits === 'no' ? 'Too large for this computer.' : ''}
                    </small>
                  </span>
                  {m.ready ? (
                    <b>Downloaded</b>
                  ) : (
                    <button
                      disabled={!!busy || m.fits === 'no'}
                      onClick={() => send({ type: 'download', model: m.id })}
                      aria-label={`Download ${m.label}`}
                    >
                      Download
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {ready.length > 0 && (
            <div class="stack tight">
              <h3>Sort some text</h3>
              <Field label="Model">
                <select value={pick} onChange={(e) => choose(e.currentTarget.value)}>
                  {ready.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Text"
                hint={
                  src.length > 22000
                    ? `${Math.round(src.length / 1000)}k characters: keep it under about 22k.`
                    : 'Keep just the part you need: it’s faster and more accurate.'
                }
              >
                <textarea style={{ minHeight: '10rem' }} value={src} onInput={(e) => setSrc(e.currentTarget.value)} />
              </Field>
              <div>
                <button
                  class="primary"
                  disabled={!!busy || !src.trim()}
                  onClick={() =>
                    send({ type: 'extract', model: pick, edition, hint: hint || undefined, url, text: src })
                  }
                >
                  Sort it
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
