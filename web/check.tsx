/** Says which picks don't fit the rules, on every page where they can be made again. */
import { useMemo } from 'preact/hooks';
import { misfits } from '../shared/picked.ts';
import type { Character, Content, Sheet } from '../shared/types.ts';
import { Icon, Note } from './ui.tsx';

export function CheckPicks({
  c,
  sheet,
  content,
  here,
}: {
  c: Character;
  sheet: Sheet;
  content: Content;
  /** the step that is open already */ here?: string;
}) {
  const list = useMemo(() => misfits(c, sheet, content), [c, sheet, content]);
  if (!list.length) return null;
  const steps = [...new Set(list.map((m) => m.step))].filter((s) => s !== here);
  return (
    <Note bad>
      <div class="stack tight" role="status" aria-label="Choices to look at again">
        <b>Please choose some of {c.name || 'this character'}’s spells again</b>
        <span>
          These don’t fit the rules. The rules or the library may have been corrected since you picked them. Nothing was
          taken away, so you can keep playing until you change them.
        </span>
        <ul class="recheck">
          {list.map((m, i) => (
            <li key={i}>
              <b>{m.name}:</b> {m.text}
            </li>
          ))}
        </ul>
        {steps.length > 0 && (
          <div class="row tight">
            {steps.map((s) => (
              <a class="btn" key={s} href={`#/c/${c.id}/build/${s}`}>
                <Icon n="undo" />
                {s === 'spells' ? 'Choose spells again' : `Open the ${s} choices`}
              </a>
            ))}
          </div>
        )}
      </div>
    </Note>
  );
}
