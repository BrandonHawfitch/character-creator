/** The guide, to read and search without leaving the app. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import text from '../../docs/GUIDE.md?raw';
import { parse, parts, search } from '../../shared/markdown.ts';
import { useTitle } from '../ui.tsx';
import { Contents, Markdown } from './handbook.tsx';

const BASE = '#/guide';
export default function GuidePage({ path }: { path: string[] }) {
  const [q, setQ] = useState('');
  const doc = useMemo(() => {
    const blocks = parse(text);
    return { id: '', title: 'Guide', blocks, parts: parts(blocks) };
  }, []);
  useTitle('Guide');
  const [spot] = path;
  useEffect(() => {
    if (!spot || q) return;
    const t = setTimeout(() => document.getElementById(`h-${spot}`)?.scrollIntoView(), 30);
    return () => clearTimeout(t);
  }, [spot, q]);
  const hits = useMemo(() => search([doc], q), [q]);
  return (
    <div class="handbook reading">
      <div class="pagehead">
        <h1>Guide</h1>
      </div>
      <div class="hbfind" role="search">
        <input
          type="search"
          aria-label="Search the guide"
          placeholder="Search the guide"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
      </div>
      <div class="hbcols">
        <div class="hbside">
          <nav class="hblist" aria-label="Contents">
            <div class="on">
              <Contents doc={doc} base={BASE} onGo={() => setQ('')} />
            </div>
          </nav>
        </div>
        <section class="hbmain">
          {q.trim() ? (
            <ul class="hits">
              {hits.map((h) => (
                <li key={h.part}>
                  <a href={h.part ? `${BASE}/${h.part}` : BASE} onClick={() => setQ('')}>
                    <b>{h.title}</b>
                    <span>{h.around.map((a) => (a.hit ? <mark>{a.text}</mark> : a.text))}</span>
                  </a>
                </li>
              ))}
              {!hits.length && <li>Nothing about “{q.trim()}”. Try fewer or shorter words.</li>}
            </ul>
          ) : (
            <Markdown blocks={doc.blocks} doc="" title="Guide" base={BASE} />
          )}
        </section>
      </div>
    </div>
  );
}
