/** Makes a character out of a sheet from somewhere else: a PDF, a Word file or plain text. For everyone. */
import { readDocx } from '../docx.ts';
import { HttpError } from '../http.ts';
import { PdfError, readPdf } from '../pdf.ts';
import { newId } from '../shelf.ts';
import { decode } from '../../shared/import/decode.ts';
import { detectFormat } from '../../shared/import/blocks.ts';
import { plainText, toBlocks } from '../../shared/import/index.ts';
import { checkCharacter } from '../../shared/schema.ts';
import { fromFields } from '../../shared/sheetfile/fields.ts';
import { enough, fill, type Found, weight } from '../../shared/sheetfile/found.ts';
import { editionOf, makeCharacter } from '../../shared/sheetfile/make.ts';
import { fromLines, fromPage, linesOf } from '../../shared/sheetfile/text.ts';
import type { Edition } from '../../shared/types.ts';
import { edition, type Route } from './call.ts';

export function readSheet(file: Buffer, name: string): Found {
  if (file.subarray(0, 1024).includes('%PDF-')) {
    const pdf = readPdf(file);
    const typed = Object.values(pdf.fields).filter(Boolean).length;
    const form = fromFields(pdf.fields);
    if (enough(form) && weight(form) >= 8) return form;
    // names that say nothing, or no fields at all: go by what is written where
    const placed = [...pdf.text, ...pdf.boxes];
    const page = fill(fromPage(placed), fromLines(linesOf(placed)));
    const found = weight(page) > weight(form) ? fill(page, form) : fill(form, page);
    if (enough(found)) return found;
    if (Object.keys(pdf.fields).length > 20 && !typed)
      throw new HttpError(400, `${name} is an empty sheet: nothing is filled in.`);
    if (!placed.length)
      throw new HttpError(
        400,
        `${name} has no text that can be read. It may be a scan or a photo, or the file may be damaged. Only sheets that were filled in on a computer work.`,
      );
  } else if (file.subarray(0, 2).toString() === 'PK') {
    const lines = readDocx(file);
    if (!lines)
      throw new HttpError(400, `${name} can’t be read. Save the sheet as a PDF or a Word file (.docx) first.`);
    const found = fromLines(lines);
    if (enough(found)) return found;
  } else {
    if (/^(\x89PNG|\xff\xd8\xff|GIF8|RIFF)/.test(file.subarray(0, 4).toString('latin1')))
      throw new HttpError(
        400,
        `${name} is a picture. Only sheets that were filled in on a computer can be read, such as a PDF.`,
      );
    if (file.subarray(0, 4000).includes(0) && !(file[0] === 0xff && file[1] === 0xfe))
      throw new HttpError(400, `${name} isn’t a kind of file that can be read. Save the sheet as a PDF first.`);
    const text = decode(new Uint8Array(file));
    const f = detectFormat(text, name);
    if (f === 'json')
      throw new HttpError(400, `${name} is JSON, but not a Loreforge character. Export the sheet as a PDF instead.`);
    const found = fromLines((f === 'html' ? plainText(toBlocks(text, f).blocks) : text).split(/\r\n?|\n/));
    if (enough(found)) return found;
  }
  throw new HttpError(400, `${name} doesn’t look like a character sheet: too little of one could be found in it.`);
}

/** POST sheets/<2014, 2024 or auto>/<file name>: the new character, or { ask } when it could be made by either rules. */
export const sheets: Route = async ({ m, me, ok, parts, file }, app) => {
  const [a, how, name = 'The file'] = parts;
  if (a !== 'sheets' || m !== 'POST') return false;
  const chosen: Edition | undefined = how === 'auto' ? undefined : edition(how);
  const bytes = await file(25_000_000);
  let found: Found;
  try {
    found = readSheet(bytes, name.slice(0, 200));
  } catch (e) {
    if (e instanceof PdfError) throw new HttpError(400, `${name.slice(0, 200)}: ${e.message}`);
    throw e;
  }
  const library = { '2014': app.store.content('2014').content, '2024': app.store.content('2024').content };
  const sure = editionOf(found, library);
  const by = chosen ?? sure ?? me.rules;
  // it is made for other rules than the only ones this person sees, or it could be either
  if (!by || (!chosen && me.rules && sure && sure !== me.rules)) return ok({ ask: { name: found.name ?? '', sure } });
  const c = checkCharacter(makeCharacter(found, library[by], { owner: me.id, id: newId(), file: name }));
  return ok({ character: await app.store.saveCharacter(c, true) });
};
