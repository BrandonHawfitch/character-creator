/** A character opened on this page, kept up to date, with everything worked out. */
import { useEffect, useMemo, useReducer, useState } from 'preact/hooks';
import { compute } from '../shared/engine.ts';
import type { Content } from '../shared/types.ts';
import { ApiError, type Live, loadContent, openCharacter } from './api.ts';
import { useNews } from './live.ts';
import { errorText } from './ui.tsx';

export function useCharacter(id: string | undefined) {
  const [live, setLive] = useState<Live | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [error, setError] = useState('');
  const [elsewhere, setElsewhere] = useState('');
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let un = () => {};
    setLive(null);
    setError('');
    setElsewhere('');
    if (!id) return;
    let gone = false;
    (async () => {
      try {
        const l = await openCharacter(id);
        const k = await loadContent(l.c.edition);
        if (gone) return;
        un = l.subscribe(() => bump(0));
        setLive(l);
        setContent(k.content);
      } catch (e) {
        setError(errorText(e));
        if (e instanceof ApiError && e.status === 404) setElsewhere(e.data?.campaign ?? '');
      }
    })();
    return () => {
      gone = true;
      un();
    };
  }, [id]);
  const c = live?.c;
  // the DM may add or correct something while this page is open
  useNews((what) => {
    if ((what === 'content' || what === 'hello') && c && content)
      loadContent(c.edition).then(
        (k) => setContent(k.content),
        () => undefined,
      );
  });
  const sheet = useMemo(() => (c && content ? compute(c, content) : null), [c, content]);
  if (live && sheet) live.max = sheet.hp.value;
  return { live, c, content, sheet, error, /** the campaign they are in, when it isn't this one */ elsewhere };
}
