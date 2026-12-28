/** Whole books from Open5e: tick them, sync them, sync again later. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Book, BookJob } from '../../server/books.ts';
import { api, contentChanged } from '../api.ts';
import { errorText, Note, useApp } from '../ui.tsx';

const NAMES: [keyof Book['counts'], string, string][] = [
  ['classes', 'subclass', 'subclasses'],
  ['species', 'species', 'species'],
  ['backgrounds', 'background', 'backgrounds'],
  ['feats', 'feat', 'feats'],
  ['spells', 'spell', 'spells'],
  ['magicitems', 'magic item', 'magic items'],
  ['creatures', 'monster', 'monsters'],
];
const holds = (b: Book) =>
  NAMES.filter(([k]) => b.counts[k])
    .map(([k, one, many]) => `${b.counts[k]!.toLocaleString()} ${b.counts[k] === 1 ? one : many}`)
    .join(', ');
const day = (at: string) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime())
    ? 'earlier'
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export function Books() {
  const { say } = useApp();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [job, setJob] = useState<BookJob | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const here = useRef(true);
  const load = async () => {
    setError('');
    try {
      const r = await api<{ books: Book[]; job: BookJob | null }>('GET', 'books');
      if (!here.current) return;
      setBooks(r.books);
      setJob(r.job);
    } catch (e) {
      if (here.current) setError(errorText(e));
    }
  };
  useEffect(() => {
    here.current = true;
    void load();
    return () => {
      here.current = false;
    };
  }, []);
  // the sync runs on the server, so leaving this page doesn't stop it
  useEffect(() => {
    if (!job?.running) return;
    const t = setTimeout(async () => {
      try {
        const { job: now } = await api<{ job: BookJob | null }>('GET', 'books/job');
        if (!here.current) return;
        if (now?.running) {
          setJob(now);
          return;
        }
        contentChanged();
        await load();
        const bad = now?.results.filter((r) => !r.ok).length ?? 0;
        if (here.current) {
          if (now) say(bad ? `Sync finished. ${bad} of ${now.total} didn’t work.` : 'Sync finished.', !!bad);
          else
            setError('The server restarted, so the sync stopped. Books already done are saved. Sync the rest again.');
        }
      } catch {
        if (here.current) setJob((j) => j && { ...j }); /* not reachable for a moment: ask again */
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [job]);
  const sync = async () => {
    setError('');
    try {
      const r = await api<{ job: BookJob }>('POST', 'books/sync', { books: [...on] });
      setJob(r.job);
      setOn(new Set());
    } catch (e) {
      setError(errorText(e));
    }
  };
  const flip = (k: string) =>
    setOn((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const mine = books?.filter((b) => b.synced) ?? [];
  const busy = !!job?.running;
  return (
    <div class="stack">
      <p class="soft">
        Add whole books at once from{' '}
        <a href="https://open5e.com" target="_blank" rel="noreferrer">
          Open5e
        </a>
        , a free collection of openly licensed books. Everything here is for the 2014 rules. Sync a book again to pick
        up corrections: your own edits are kept, because they live in your Homebrew pack.
      </p>
      {error && (
        <Note bad>
          {error}{' '}
          {!books && (
            <button class="quiet" onClick={() => void load()}>
              Try again
            </button>
          )}
        </Note>
      )}
      {job && (
        <section class="panel stack tight">
          <h2 aria-live="polite">{busy ? `Syncing ${job.now}` : 'Last sync'}</h2>
          {busy && (
            <>
              <progress max={job.total} value={job.done} aria-label="Books synced" style={{ width: '100%' }} />
              <small>
                {job.done} of {job.total} books done. You can leave this page.
              </small>
            </>
          )}
          {!!job.results.length && (
            <details open={busy || job.results.length < 4 || job.results.some((r) => !r.ok)}>
              <summary>{`${job.results.filter((r) => r.ok).length} of ${job.total} books synced`}</summary>
              {job.results.map((r) => (
                <div class="line" key={r.key}>
                  <span class="grow">
                    <b>{r.name}</b>
                    <br />
                    {r.ok ? r.text : <span class="note bad">{r.text}</span>}
                    {r.notes.map((n) => (
                      <>
                        <br />
                        <small>{n}</small>
                      </>
                    ))}
                  </span>
                </div>
              ))}
            </details>
          )}
        </section>
      )}
      {!books ? (
        !error && <p>Asking Open5e what it has…</p>
      ) : (
        <>
          <section class="panel">
            <div class="scroll">
              <table class="data">
                <thead>
                  <tr>
                    <th>
                      <span class="sr">Choose</span>
                    </th>
                    <th>Book</th>
                    <th>What’s in it</th>
                    <th>Synced</th>
                  </tr>
                </thead>
                <tbody>
                  {books.map((b) => (
                    <tr key={b.key}>
                      <td>
                        <input
                          type="checkbox"
                          id={`book-${b.key}`}
                          checked={on.has(b.key)}
                          disabled={busy}
                          onChange={() => flip(b.key)}
                        />
                      </td>
                      <th scope="row">
                        <label for={`book-${b.key}`}>{b.name}</label>
                        <br />
                        <small>
                          {b.publisher}
                          {b.license && `, ${b.license}`}
                          {b.url && (
                            <>
                              {' '}
                              ·{' '}
                              <a href={b.url} target="_blank" rel="noreferrer" aria-label={`About ${b.name}`}>
                                About
                              </a>
                            </>
                          )}
                        </small>
                      </th>
                      <td>
                        {holds(b)}
                        {b.variant && (
                          <>
                            <br />
                            <small>
                              Written for {b.variant}, a variant of the 2014 rules. Some wording won’t match.
                            </small>
                          </>
                        )}
                      </td>
                      <td>{b.synced ? day(b.synced.at) : <span class="soft">Not yet</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Note>
            Nobody reviews synced entries one by one, so only clear, unconditional bonuses are calculated. The rest is
            there to read. To add more to an entry, open it in the <a href="#/library/2014">Library</a> and choose Edit.
            To remove a book, use <a href="#/workshop/packs">Packs</a>.
          </Note>
          <div class="savebar">
            <span class="grow">
              {on.size ? `${on.size} ${on.size === 1 ? 'book' : 'books'} chosen` : 'Choose the books you want'}
            </span>
            {!!mine.length && (
              <button disabled={busy} onClick={() => setOn(new Set(mine.map((b) => b.key)))}>
                Choose synced books
              </button>
            )}
            <button class="primary" disabled={busy || !on.size} onClick={() => void sync()}>
              {busy ? 'Syncing…' : 'Sync'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
