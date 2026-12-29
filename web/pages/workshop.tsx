/** The DM's side: create and edit content, import it, manage packs. Players don't see it, and the server refuses them. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { KIND_LIST, type Kind } from '../../shared/import/index.ts';
import { mergePacks } from '../../shared/engine.ts';
import { slug } from '../../shared/util.ts';
import {
  EDITIONS,
  PACK_LISTS,
  type Content,
  type Edition,
  type Pack,
  type PackList,
  type PackRow,
} from '../../shared/types.ts';
import { api, contentChanged, loadContent } from '../api.ts';
import { useFresh, useNews } from '../live.ts';
import { dots, More } from '../menu.tsx';
import { unfinished } from '../../shared/unfinished.ts';
import { blank, EntryForm, ONE } from '../editor/index.tsx';
import { ReportView, TestDrive, useReport } from '../report.tsx';
import { Confirm, Edition_, errorText, go, Icon, Note, Segmented, useApp, useTabInView, useTitle } from '../ui.tsx';
import { EditionPick, startWith } from '../rules.tsx';
import { Books } from './books.tsx';
import { ToolSwitches } from './dmtools.tsx';
import { GameFilePage, saveFile } from './gamefile.tsx';
import { ImportPage } from './import.tsx';
import { LISTS } from './library/index.tsx';

type Any = Record<string, any>;
const KIND_OF = Object.fromEntries(Object.entries(KIND_LIST).map(([k, l]) => [l, k])) as Partial<
  Record<PackList, Kind>
>;
const ABOUT: Record<PackList, string> = {
  classes: 'Hit die, features by level, spellcasting',
  subclasses: 'Features added to a class',
  species: 'Traits, speed, ability increases',
  subspecies: 'Traits added to a species',
  backgrounds: 'Skills, tools, equipment',
  feats: 'Anything a feat can do',
  spells: 'Lists, dice, saves',
  items: 'Weapons, armor, magic items, gear',
  optionSets: 'Fighting styles, invocations, maneuvers',
  buffs: 'Switches that change numbers in play',
  monsters: 'Stat blocks for the DM screen',
};

export function Workshop({ path }: { path: string[] }) {
  const { me } = useApp();
  const [tab, a, b, c] = path;
  useTitle('Workshop');
  useTabInView(tab);
  if (me.role !== 'dm')
    return (
      <div class="stack">
        <h1>Workshop</h1>
        <Note>
          Only a DM can create, import or change content. A DM can change your role under their name, at the top right.
        </Note>
        <div>
          <a class="btn" href="#/library">
            Open the library
          </a>
        </div>
      </div>
    );
  if (tab === 'edit' && EDITIONS.includes(a as Edition) && PACK_LISTS.includes(b as PackList))
    return (
      <EditPage key={path.join('/')} edition={a as Edition} list={b as PackList} id={decodeURIComponent(c ?? 'new')} />
    );
  const now =
    tab === 'import' || tab === 'books' || tab === 'packs' || tab === 'tools' || tab === 'game' ? tab : 'create';
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>Workshop</h1>
      </div>
      <nav class="tabs plain" aria-label="Workshop">
        {(
          [
            ['create', 'Create and edit', ''],
            ['books', 'Books', 'books'],
            ['import', 'Import', 'import'],
            ['packs', 'Packs', 'packs'],
            ['game', 'Game files', 'game'],
            ['tools', 'Table tools', 'tools'],
          ] as const
        )
          // the free collection only holds books for the 2014 rules
          .filter(([k]) => k !== 'books' || me.rules !== '2024' || now === 'books')
          .map(([k, n, h]) => (
            <a key={k} href={`#/workshop/${h}`} aria-current={now === k ? 'page' : undefined}>
              {n}
            </a>
          ))}
      </nav>
      {now === 'create' ? (
        <Create />
      ) : now === 'books' ? (
        <Books />
      ) : now === 'import' ? (
        <ImportPage />
      ) : now === 'game' ? (
        <GameFilePage />
      ) : now === 'tools' ? (
        <ToolSwitches />
      ) : (
        <Packs />
      )}
    </div>
  );
}
const usePacks = (edition: Edition) => {
  const { say } = useApp();
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const load = () =>
    loadContent(edition).then(
      (x) => setPacks(x.packs),
      (e) => say(errorText(e), true),
    );
  useEffect(() => {
    setPacks(null);
    void load();
  }, [edition]);
  useNews((what) => {
    if (what === 'content') void load();
  });
  return { packs, load };
};

function Create() {
  const { me } = useApp();
  const [edition, setEdition] = useState<Edition>(startWith(me));
  const { packs } = usePacks(edition);
  const [q, setQ] = useState('');
  const own = (packs ?? [])
    .filter((p) => !p.id.startsWith('srd') && !p.synced)
    .flatMap((p) => PACK_LISTS.flatMap((l) => ((p[l] ?? []) as Any[]).map((x) => ({ p, l, x }))));
  const found = own.filter(({ x }) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div class="stack">
      <EditionPick v={edition} set={setEdition} />
      <section class="panel stack tight">
        <h2>Create something new</h2>
        <div class="makegrid">
          {PACK_LISTS.map((l) => (
            <a key={l} class="make" href={`#/workshop/edit/${edition}/${l}/new`}>
              <Icon n="plus" />
              <span>
                <b>{ONE[l]}</b>
                <small>{ABOUT[l]}</small>
              </span>
            </a>
          ))}
        </div>
      </section>
      <section class="panel stack tight">
        <div class="row between">
          <h2>Your content</h2>
          <small>
            To change something built in, open it in the <a href={`#/library/${edition}`}>Library</a> and choose Edit.
          </small>
        </div>
        {own.length > 12 && (
          <input
            type="search"
            placeholder={`Search ${own.length} entries`}
            aria-label="Search your content"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
        )}
        {!packs ? (
          <p>Loading…</p>
        ) : !own.length ? (
          <p class="soft">Nothing yet for the {edition} rules. Create an entry above, or import a page.</p>
        ) : (
          <div class="scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Kind</th>
                  <th>Pack</th>
                  <th>
                    <span class="sr">Change</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {found.slice(0, 100).map(({ p, l, x }) => (
                  <tr key={`${p.id}${l}${x.id}`}>
                    <th scope="row">
                      <a href={`#/library/${edition}/${l}/${encodeURIComponent(x.id)}`}>{x.name}</a>
                    </th>
                    <td>{ONE[l]}</td>
                    <td>{p.name}</td>
                    <td>
                      <a
                        class="btn small"
                        href={`#/workshop/edit/${edition}/${l}/${encodeURIComponent(x.id)}`}
                        aria-label={`Edit ${x.name}`}
                      >
                        Edit
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {found.length > 100 && <Note>{found.length - 100} more. Search to narrow the list.</Note>}
      </section>
    </div>
  );
}

/** Changes not saved yet, kept while you look something up elsewhere. */
const drafts = new Map<string, Any>();
function EditPage({ edition, list, id }: { edition: Edition; list: PackList; id: string }) {
  const { say } = useApp();
  const key = `${edition}/${list}/${id}`;
  const isNew = id === 'new' || id.startsWith('new:') || id.startsWith('copy:');
  const [lib, setLib] = useState<{ packs: Pack[]; content: Content } | null>(null);
  const [e, setE] = useState<Any | null>(drafts.get(key) ?? null);
  const [dirty, setDirty] = useState(drafts.has(key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'edit' | 'check' | 'try'>('edit');
  const [ask, setAsk] = useState<'revert' | 'discard' | 'delete' | null>(null);
  const home = `homebrew-${edition}`;
  const holding = (lib?.packs ?? []).filter((p) => ((p[list] ?? []) as Any[]).some((x) => x.id === id));
  // changes by hand always go in the DM's own pack, so what was built in or imported is never lost
  const target = holding.find((p) => p.id === home);
  const only = holding.length === 1 && !holding[0].id.startsWith('srd') && !holding[0].synced ? holding[0] : undefined;
  const original = target ? holding.filter((p) => p !== target).at(-1) : undefined;
  const start = (l: { packs: Pack[]; content: Content }): Any | null => {
    const from = id.startsWith('copy:') ? id.slice(5) : id;
    if (id === 'new' || id.startsWith('new:')) {
      const b = { id: '', name: '', ...blank(list) };
      const parent = id.slice(4);
      return list === 'subclasses' && parent
        ? { ...b, classId: parent }
        : list === 'subspecies' && parent
          ? { ...b, speciesId: parent }
          : b;
    }
    const raw =
      list === 'optionSets'
        ? l.content.optionSets[from]
        : l.packs.flatMap((p) => ((p[list] ?? []) as Any[]).filter((x) => x.id === from)).at(-1);
    if (!raw) return null;
    // with what the app reads from its text, so that saving a change to something else doesn't lose it
    const read = l.content[list][from] as Any | undefined;
    const x = structuredClone(raw) as Any;
    for (const k of ['features', 'spellcasting', 'choices', 'effects'])
      if (read?.[k] !== undefined) x[k] = structuredClone(read[k]);
    if (id.startsWith('copy:')) {
      x.name = `${x.name} (copy)`;
      x.id = slug(x.name);
      delete x.source;
      delete x.url;
    }
    return x;
  };
  useEffect(() => {
    loadContent(edition).then(
      (l) => {
        setLib(l);
        if (!drafts.has(key)) {
          const x = start(l);
          if (x) setE(x);
          else setError('That entry isn’t in the library any more.');
        }
      },
      (x) => setError(errorText(x)),
    );
  }, []);
  const change = (x: Any) => {
    setE(x);
    setDirty(true);
    drafts.set(key, x);
  };
  const content = useMemo(
    () =>
      lib && e?.id
        ? mergePacks(edition, [
            ...lib.packs,
            {
              format: 'loreforge.pack',
              version: 1,
              id: 'homebrew-now',
              name: 'Unsaved',
              edition,
              [list]: [e],
            } as unknown as Pack,
          ])
        : lib?.content,
    [lib, e],
  );
  const kind = KIND_OF[list];
  const report = useReport(tab === 'check' ? kind : undefined, e, content);
  useTitle(e?.name ? `Edit ${e.name}` : `New ${ONE[list].toLowerCase()}`);
  if (error && !e)
    return (
      <div class="stack">
        <Note bad>{error}</Note>
        <a href="#/workshop">Back to the workshop</a>
      </div>
    );
  if (!lib || !e || !content) return <p>Loading…</p>;
  const trouble = unfinished(list, e, lib.content);
  const cls = list === 'classes' ? e.id : list === 'subclasses' ? e.classId : '';
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      let x = e;
      if (isNew && (lib.content[list] as Any)[x.id]) {
        let n = 2;
        while ((lib.content[list] as Any)[`${x.id}-${n}`]) n++;
        x = { ...x, id: `${x.id}-${n}` };
      }
      const p = !isNew && target ? target : { id: home, name: `Homebrew ${edition}` };
      if (!x.source && p.id === home && isNew) x = { ...x, source: 'Homebrew' };
      await api('POST', 'packs', { id: p.id, name: p.name, edition, [list]: [x] });
      contentChanged();
      drafts.delete(key);
      say(`${x.name} saved.`);
      go(`#/library/${edition}/${list}/${encodeURIComponent(x.id)}`);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };
  const inUse =
    list === 'monsters'
      ? 'Encounters that already have this monster keep their own copy.'
      : 'Characters that already use this change with it.';
  const views: { id: typeof tab; name: string }[] = [
    { id: 'edit', name: 'Edit' },
    ...(kind && !['spells', 'backgrounds', 'monsters'].includes(list)
      ? [{ id: 'check' as const, name: 'What works' }]
      : []),
    ...(cls && content.classes[cls] ? [{ id: 'try' as const, name: 'Try it' }] : []),
  ];
  const back = `#/library/${edition}/${list}${isNew ? '' : `/${encodeURIComponent(id)}`}`;
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <div>
          <p>
            <a href={isNew ? '#/workshop' : back}>{isNew ? 'Workshop' : 'Back to the library'}</a>
          </p>
          <h1>{e.name || `New ${ONE[list].toLowerCase()}`}</h1>
          <p>
            {ONE[list]} <Edition_ e={edition} />
          </p>
        </div>
      </div>
      {!isNew && !target && (
        <Note>
          This is{' '}
          {list === 'optionSets' && holding.length > 1
            ? 'put together from several packs'
            : `from “${holding.at(-1)?.name ?? 'the library'}”`}
          . Saving keeps your version in the “Homebrew {edition}” pack, which is used instead. You can go back to the
          original at any time. {inUse}
        </Note>
      )}
      {original && (
        <Note>
          You’re editing your own version of this.{' '}
          <button class="quiet" onClick={() => setAsk('revert')}>
            Go back to the original
          </button>
        </Note>
      )}
      {!isNew && target && <Note>{inUse}</Note>}
      {views.length > 1 && (
        <div>
          <Segmented label="View" value={tab} onSet={setTab} options={views} />
        </div>
      )}
      <section class="panel">
        {tab === 'edit' ? (
          <EntryForm list={list} e={e} onChange={change} content={content} lockId={!isNew} />
        ) : tab === 'check' ? (
          <ReportView r={report} onFix={() => setTab('edit')} />
        ) : (
          <TestDrive content={content} classId={cls} subclass={list === 'subclasses' ? e.id : undefined} />
        )}
      </section>
      {error && <Note bad>{error}</Note>}
      <div class="savebar">
        <span class="grow">{trouble ? <>To save, {trouble}.</> : dirty ? 'Not saved yet' : 'No changes'}</span>
        {!isNew && only && (
          <button class="danger" onClick={() => setAsk('delete')}>
            Delete
          </button>
        )}
        {dirty && <button onClick={() => setAsk('discard')}>Discard</button>}
        <button class="primary" disabled={busy || !!trouble || (!dirty && !isNew)} onClick={save}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {ask === 'discard' && (
        <Confirm
          title="Discard your changes?"
          yes="Discard"
          onClose={() => setAsk(null)}
          onYes={() => {
            drafts.delete(key);
            go(isNew ? '#/workshop' : back);
          }}
        >
          <p>What you typed since the last save is lost.</p>
        </Confirm>
      )}
      {ask === 'delete' && only && (
        <Confirm
          title={`Delete ${e.name}?`}
          yes="Delete"
          onClose={() => setAsk(null)}
          onYes={async () => {
            try {
              await api('DELETE', `packs/${only.id}/${list}/${encodeURIComponent(id)}`);
              contentChanged();
              drafts.delete(key);
              say(`${e.name} deleted.`);
              go(`#/library/${edition}/${list}`);
            } catch (x) {
              say(errorText(x), true);
            }
          }}
        >
          <p>It’s removed from “{only.name}”. Characters that use it lose what it gave them.</p>
        </Confirm>
      )}
      {ask === 'revert' && (
        <Confirm
          title={`Use the original ${e.name}?`}
          yes="Use the original"
          onClose={() => setAsk(null)}
          onYes={async () => {
            try {
              await api('DELETE', `packs/${target!.id}/${list}/${encodeURIComponent(id)}`);
              contentChanged();
              drafts.delete(key);
              say('Back to the original.');
              go(back);
            } catch (x) {
              say(errorText(x), true);
            }
          }}
        >
          <p>Your version is removed, and the one from {original?.name} is used again.</p>
        </Confirm>
      )}
    </div>
  );
}

function Packs() {
  const { me, say, campaigns, campaign } = useApp();
  const [edition, setEdition] = useState<Edition>(startWith(me));
  const f = useFresh<PackRow[]>(
    () => api('GET', `campaigns/${campaign}/packs`),
    (w) => w === 'content' || w === 'character',
  );
  const [gone, setGone] = useState<PackRow | null>(null);
  const [off, setOff] = useState<PackRow | null>(null);
  const here = campaigns.find((c) => c.id === campaign)?.name ?? 'this campaign';
  const run = async (g: () => Promise<unknown>, done: string) => {
    try {
      await g();
      contentChanged();
      f.again();
      say(done);
    } catch (e) {
      say(errorText(e), true);
    }
  };
  const use = (p: PackRow, on: boolean) =>
    void run(
      () => api('PUT', `campaigns/${campaign}/packs/${encodeURIComponent(p.id)}`, { on }),
      on ? `${p.name} is used here now.` : `${p.name} isn’t used here any more.`,
    );
  const rows = f.v?.filter((p) => p.edition === edition);
  return (
    <div class="stack">
      <EditionPick v={edition} set={setEdition} />
      <p class="soft">
        A pack is one JSON file of content, shared by all campaigns. The switch says whether {here} uses it. Where two
        packs have the same entry, the lower one is used. To update a pack, choose its newer file under{' '}
        <a href="#/workshop/import">Import</a>.
      </p>
      {f.error ? <Note bad>{errorText(f.error)}</Note> : null}
      <section class="panel">
        <div class="line">
          <span class="grow">
            <b>The {edition} free rules (SRD)</b>
            <br />
            <small>Built in, and always on.</small>
          </span>
        </div>
        {rows?.map((p) => (
          <div class={`line packrow${p.on ? '' : ' off'}`} key={p.id}>
            <label class="switch" data-tip={p.on ? `${here} uses it` : `${here} doesn’t use it`}>
              <input
                type="checkbox"
                role="switch"
                aria-label={`Use ${p.name} in ${here}`}
                checked={p.on}
                onChange={(e) => {
                  if (p.on && p.by.length) {
                    e.currentTarget.checked = true;
                    setOff(p);
                  } else use(p, !p.on);
                }}
              />
            </label>
            <span class="grow">
              <b>{p.name}</b>
              {p.synced && <small> synced from Open5e</small>}
              <br />
              <small>
                {p.has
                  .map(([l, n]) => `${n} ${(n === 1 ? ONE[l].replace(/ or .*/, '') : LISTS[l]).toLowerCase()}`)
                  .join(', ')}
                {p.addedBy && `. Added by ${p.addedBy}`}
                {p.by.length > 0 && `. Used by ${listed(p.by)}`}
              </small>
            </span>
            <More
              label={dots}
              name={`More for ${p.name}`}
              items={[
                [
                  'Export',
                  () =>
                    void api<Pack>('GET', `packs/${encodeURIComponent(p.id)}`).then(
                      (x) => saveFile(p.id, JSON.stringify(x, null, 2)),
                      (e) => say(errorText(e), true),
                    ),
                ],
                ['Delete…', () => setGone(p)],
              ]}
            />
          </div>
        ))}
        {!rows && !f.error && <p>Loading…</p>}
      </section>
      {off && (
        <Confirm
          title={`Stop using ${off.name} here?`}
          yes="Switch it off"
          onClose={() => setOff(null)}
          onYes={() => use(off, false)}
        >
          <p>
            {listed(off.by)} {off.by.length === 1 ? 'has' : 'have'} something from it, which won’t count until you
            switch it on again. Nothing on their {off.by.length === 1 ? 'sheet' : 'sheets'} is deleted.
          </p>
        </Confirm>
      )}
      {gone && (
        <Confirm
          title={`Delete ${gone.name}?`}
          yes="Delete"
          onClose={() => setGone(null)}
          onYes={() => void run(() => api('DELETE', `packs/${encodeURIComponent(gone.id)}`), 'Deleted.')}
        >
          <p>
            Characters that use it lose what it gave them. The file moves to the server’s trash folder.
            {gone.others > 0 &&
              ` ${gone.others === 1 ? 'Another campaign uses' : `${gone.others} other campaigns use`} it as well. To only stop using it here, turn its switch off instead.`}
          </p>
        </Confirm>
      )}
    </div>
  );
}
const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? ''));
