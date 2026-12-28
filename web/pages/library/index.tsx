/** Everything a character can be made from, to read and, for DMs, to change. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Content, Edition, Pack, PackList } from '../../../shared/types.ts';
import { loadContent } from '../../api.ts';
import { useNews } from '../../live.ts';
import { EditionPick, startWith } from '../../rules.tsx';
import { origins } from '../../../shared/sources.ts';
import { Entry } from './entry.tsx';
import { type From, isFrom, Source, SourcePick, Sources } from './sources.tsx';
import { type Any, ClassTree, List, type P } from './lists.tsx';
import { errorText, Icon, Note, useApp, useTitle } from '../../ui.tsx';

export const LISTS: Record<PackList, string> = {
  classes: 'Classes',
  subclasses: 'Subclasses',
  species: 'Species',
  subspecies: 'Subspecies',
  backgrounds: 'Backgrounds',
  feats: 'Feats',
  spells: 'Spells',
  items: 'Equipment',
  optionSets: 'Option lists',
  buffs: 'Effects',
  monsters: 'Monsters',
};

export const listName = (l: PackList, e: Edition) =>
  e === '2014' && l === 'species' ? 'Races' : e === '2014' && l === 'subspecies' ? 'Subraces' : LISTS[l];

const HINT: Record<PackList, string> = {
  classes: 'with their subclasses',
  subclasses: 'all in one list',
  species: 'and their variants',
  subspecies: 'all in one list',
  backgrounds: '',
  feats: '',
  spells: 'search and filter',
  items: 'weapons, armor, magic items',
  optionSets: 'invocations, styles…',
  buffs: 'switches used in play',
  monsters: 'only DMs see these',
};

const ORDER: PackList[] = [
  'classes',
  'subclasses',
  'species',
  'subspecies',
  'backgrounds',
  'feats',
  'spells',
  'items',
  'optionSets',
  'buffs',
  'monsters',
];

export function Library({ path }: { path: string[] }) {
  const [year, l, raw] = path;
  const { me } = useApp();
  const edition: Edition = year === '2014' || year === '2024' ? year : startWith(me);
  const list = ORDER.includes(l as PackList) ? (l as PackList) : undefined;
  const id = raw ? decodeURIComponent(raw) : undefined;
  const [content, setContent] = useState<Content | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  // stays while moving between the lists
  const [src, setSrc] = useState('');
  const from: From | null = useMemo(() => content && origins(content, packs), [content, packs]);
  const has = useMemo(
    () => (src && from ? (x: PackList, i: string) => isFrom(from(x, i), src) : undefined),
    [src, from],
  );
  const [error, setError] = useState('');
  useEffect(() => {
    setContent(null);
    setSrc('');
    loadContent(edition).then(
      (x) => {
        setContent(x.content);
        setPacks(x.packs);
      },
      (e) => setError(errorText(e)),
    );
  }, [edition]);
  // added or updated while this page is open
  useNews((what) => {
    if (what === 'content' || what === 'hello')
      loadContent(edition).then(
        (x) => {
          setContent(x.content);
          setPacks(x.packs);
        },
        () => undefined,
      );
  });
  const e = list && id && content ? (content[list] as Any)[id] : undefined;
  const bySource = l === 'sources';
  useTitle(e?.name ?? (list ? listName(list, edition) : bySource ? 'By source' : 'Library'));
  const at = (...p: string[]) => `#/library/${[edition, ...p.map(encodeURIComponent)].join('/')}`;
  const pick = (y: Edition) => {
    location.hash = `#/library/${y}${list ? `/${list}` : ''}`;
  };
  const dm = me.role === 'dm';
  return (
    <div class="stack">
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>Library</h1>
        <div class="row">
          <EditionPick v={edition} set={pick} />
          {dm && (
            <a class="btn onlywide" href="#/workshop">
              <Icon n="edit" />
              DM workshop
            </a>
          )}
        </div>
      </div>
      {error && <Note bad>{error}</Note>}
      {!content || !from ? (
        !error && <p>Loading…</p>
      ) : (
        <div class="lib">
          <nav class={`libnav${list ? ' picked' : ''}`} aria-label="Library sections">
            <a href={at('sources')} aria-current={bySource ? 'page' : undefined}>
              <span>
                By source
                <small>books and packs</small>
              </span>
            </a>
            {ORDER.filter((x) => dm || x !== 'monsters').map((x) => (
              <a key={x} href={at(x)} aria-current={x === list ? 'page' : undefined}>
                <span>
                  {listName(x, edition)}
                  <small>{HINT[x]}</small>
                </span>
                <small class="n">{Object.keys(content[x]).filter((i) => !has || has(x, i)).length}</small>
              </a>
            ))}
          </nav>
          <div class="stack">
            {!id && !bySource && <SourcePick {...{ content, packs, from, dm }} v={src} set={setSrc} />}
            {bySource ? (
              id ? (
                <Source key={id} {...{ content, packs, from, at, dm, edition, id }} />
              ) : (
                <Sources {...{ content, packs, from, at, dm, edition }} />
              )
            ) : !list ? (
              <Front {...{ content, at, has }} />
            ) : id ? (
              e ? (
                <Entry {...{ list, e, content, at, dm, edition }} />
              ) : (
                <Note>That entry isn’t in the {edition} library.</Note>
              )
            ) : (
              <List key={list} {...{ list, content, at, has, edition, dm }} />
            )}
          </div>
        </div>
      )}
      <details class="panel">
        <summary>Sources and license</summary>
        <div class="stack tight">
          <p>
            This work includes material from the System Reference Document 5.1 and the System Reference Document 5.2.1
            by Wizards of the Coast LLC, both available at dndbeyond.com/srd and licensed under the Creative Commons
            Attribution 4.0 International License (creativecommons.org/licenses/by/4.0/legalcode). The text was
            reformatted and mechanics were added.
          </p>
          <p>
            Structured SRD data comes from the 5e-bits project (MIT License). Loreforge is not affiliated with Wizards
            of the Coast.
          </p>
          {packs
            .filter((p) => p.synced && p.license)
            .map((p) => (
              <p key={p.id}>{p.license}</p>
            ))}
        </div>
      </details>
    </div>
  );
}

/** Classes with their subclasses, right on the first page: what people look for most. */
const Front = (p: P) => (
  <div class="stack">
    <h2>Classes</h2>
    <ClassTree {...p} />
  </div>
);
