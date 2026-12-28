/** Suggestions while making a character: one tap for a whole step, and an idea to start from. Only for those who want it. */
import { useMemo, useState } from 'preact/hooks';
import { abilityOrder, arrange, fill, fillAll, ideaOf, ideas, type Part } from '../shared/assist/suggest.ts';
import { ABILITIES, ABILITY_NAMES, type Character } from '../shared/types.ts';
import { setBuild, type Editing } from './choices.tsx';
import { useHelp } from './help.tsx';
import { hue, Icon, Note, useChar } from './ui.tsx';

const same = (a: Character, b: Character) =>
  a === b || JSON.stringify([a.build, a.spells, a.inventory]) === JSON.stringify([b.build, b.spells, b.inventory]);

/** Fills in what a step (or everything) still leaves open, and takes it back again. */
export function FillIn({ part, name }: { part: Part | 'all'; name?: string }) {
  const { c, content, live, update } = useChar();
  const help = useHelp('picks');
  const [did, setDid] = useState<Character | null>(null);
  const next = useMemo(
    () => (help ? (part === 'all' ? fillAll(c, content) : fill(c, content, part)) : c),
    [help, c, content, part],
  );
  if (!help) return null;
  const undo = did && live.canUndo && same(did, c);
  if (same(next, c) && !undo) return null;
  return (
    <div class="fillin">
      {undo ? (
        <>
          <span class="grow">
            <Icon n="check" /> Filled in for you. Change anything you like.
          </span>
          <button
            onClick={() => {
              live.undo();
              setDid(null);
            }}
          >
            Undo
          </button>
        </>
      ) : (
        <>
          <span class="grow">
            {part === 'all'
              ? 'Want to play right away? Everything still open can be filled in with good picks.'
              : 'Not sure? Fill in what’s left here with good picks. What you chose stays.'}
          </span>
          <button
            class="primary"
            aria-label={part === 'all' ? 'Fill in the rest for me' : `Fill in ${name} for me`}
            onClick={() => {
              setDid(next);
              update(() => next);
            }}
          >
            {part === 'all' ? 'Fill in the rest for me' : 'Fill in for me'}
          </button>
        </>
      )}
    </div>
  );
}

/** Before anything is chosen: what sounds like fun? Steers what is suggested from then on. */
export function Idea({ e }: { e: Editing }) {
  const { c, content, set } = e;
  const [open, setOpen] = useState(!c.build.aim);
  if (!useHelp('picks') || c.build.levels.length) return null;
  const aim = content.classes[c.build.aim ?? ''];
  if (aim && !open)
    return (
      <p class="row aimed">
        <span>
          You have a <b>{aim.name.toLowerCase()}</b> in mind, so suggestions fit one.
        </span>
        <button class="quiet" onClick={() => setOpen(true)}>
          Change
        </button>
      </p>
    );
  if (!open) return null;
  return (
    <section class="panel stack" aria-label="What sounds like you?">
      <div>
        <h2>What sounds like you?</h2>
        <p class="soft">
          Pick what appeals, and good choices will be marked along the way. You can still choose anything.
        </p>
      </div>
      {ideas(content).map((g) => (
        <div class="stack tight" key={g.name}>
          <h3>{g.name}</h3>
          <div class="ideas">
            {g.classes.map((id) => (
              <button
                key={id}
                class="classcard"
                style={hue(id)}
                aria-pressed={aim?.id === id}
                onClick={() => {
                  set((x) => setBuild(x, { aim: id }));
                  setOpen(false);
                }}
              >
                <b>{content.classes[id].name}</b>
                <small>{ideaOf(id, content)}</small>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div>
        <button class="quiet" onClick={() => setOpen(false)}>
          I’ll decide later
        </button>
      </div>
    </section>
  );
}

/** Scores come before the class, so they can turn out to be in the wrong places for it. */
export function Rearrange({ e }: { e: Editing }) {
  const { c, content, set } = e;
  const { base, method } = c.build.abilities;
  const cls = content.classes[c.build.levels[0]?.class ?? ''];
  if (!cls || method === 'manual' || method === 'points' || ABILITIES.some((a) => base[a] === undefined)) return null;
  const main = abilityOrder(c, content)[0];
  const high = ABILITIES.reduce((x, a) => (base[a]! > base[x]! ? a : x));
  if (base[main] === base[high]) return null;
  return (
    <Note>
      <div class="row between">
        <span>
          Your highest number is on {ABILITY_NAMES[high]}, but a {cls.name.toLowerCase()} relies on{' '}
          <b>{ABILITY_NAMES[main]}</b>.
        </span>
        <button
          onClick={() =>
            set((x) =>
              setBuild(x, {
                abilities: {
                  ...x.build.abilities,
                  base: arrange(
                    x,
                    content,
                    ABILITIES.map((a) => base[a]!),
                  ),
                },
              }),
            )
          }
        >
          Rearrange my scores
        </button>
      </div>
    </Note>
  );
}
