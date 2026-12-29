/** Reading pages, files and text into entries, by rule or with the AI helper. For DMs. */
import { fetchPage } from '../fetch-page.ts';
import { HttpError } from '../http.ts';
import { mergePacks } from '../../shared/engine.ts';
import { AI_SCHEMA, AI_SYSTEM, aiPrompt, LIMIT } from '../../shared/import/ai.ts';
import { detectFormat } from '../../shared/import/blocks.ts';
import { decode } from '../../shared/import/decode.ts';
import { type ImportOptions, importText, type Kind, KIND_LIST, toBlocks } from '../../shared/import/index.ts';
import { isOurs } from '../../shared/game.ts';
import { checkPack } from '../../shared/schema.ts';
import { PACK_LISTS } from '../../shared/types.ts';
import { edition, type Route } from './call.ts';

const options = (b: any): ImportOptions => ({
  edition: edition(b.edition),
  hint: Object.hasOwn(KIND_LIST, b.hint ?? '') ? (b.hint as Kind) : undefined,
  title: typeof b.title === 'string' ? b.title.slice(0, 200) : undefined,
  filename: typeof b.filename === 'string' ? b.filename.slice(0, 200) : undefined,
  url: typeof b.url === 'string' && /^https?:/.test(b.url) ? b.url : undefined,
});

export const importing: Route = async ({ m, me, ok, json, dmOnly, parts }, { store, hub }) => {
  const { ai } = hub;
  const [a, id] = parts;
  if (a === 'import' || a === 'ai') dmOnly();
  if (a === 'import' && m === 'POST') {
    const b = await json();
    const o = options(b);
    let text: string;
    if (typeof b.fetch === 'string' && b.fetch) {
      const p = await fetchPage(b.fetch);
      text = p.text;
      o.url = p.url;
    } else if (typeof b.base64 === 'string') text = decode(new Uint8Array(Buffer.from(b.base64, 'base64')));
    else text = String(b.text ?? '');
    if (!text.trim()) throw new HttpError(400, 'There is nothing to read.');
    // made by this app: it goes in as a whole, unless its entries are to be picked one by one
    if (!b.pieces && isOurs(text)) return ok({ file: text });
    // entries read a moment ago and not saved yet: a class's own pages need to know the class
    let library = store.content(o.edition).content;
    if (b.also && typeof b.also === 'object')
      library = mergePacks(o.edition, [
        ...store.packsFor(o.edition),
        checkPack({
          ...Object.fromEntries(PACK_LISTS.map((l) => [l, b.also[l]])),
          format: 'loreforge.pack',
          version: 1,
          id: 'also',
          name: 'Import',
          edition: o.edition,
        }),
      ]);
    const r = importText(text, library, o);
    return ok({ ...r, plain: r.plain?.slice(0, 400_000), url: o.url });
  }
  if (a === 'ai') {
    if (!id && m === 'GET') return ok(ai.view(me.id));
    if (id === 'pair' && m === 'POST') {
      await json();
      return ok({ code: ai.pair(me.id) });
    }
    if (id === 'command' && m === 'POST') {
      const b = await json();
      if (b.type === 'install' || b.type === 'cancel') return ok({ id: ai.command(me.id, { type: b.type }) });
      if (b.type === 'download')
        return ok({ id: ai.command(me.id, { type: 'download', model: String(b.model).slice(0, 200) }) });
      if (b.type === 'extract') {
        const text = String(b.text ?? '');
        const o = options(b);
        const f = detectFormat(text, o.filename);
        const { blocks } = toBlocks(text, f === 'json' || f === 'csv' ? 'text' : f);
        const prompt = aiPrompt(blocks, o.hint);
        if (!blocks.length) throw new HttpError(400, 'There is nothing to read.');
        if (prompt.length > LIMIT)
          throw new HttpError(
            400,
            `That’s too long for a local model (${Math.round(prompt.length / 1000)}k characters; the limit is ${LIMIT / 1000}k). Keep just the part you need.`,
          );
        return ok({
          id: ai.command(
            me.id,
            { type: 'extract', model: String(b.model).slice(0, 200), system: AI_SYSTEM, prompt, schema: AI_SCHEMA },
            { blocks, options: o },
          ),
        });
      }
      throw new HttpError(400, 'Unknown request.');
    }
  }
  return false;
};
