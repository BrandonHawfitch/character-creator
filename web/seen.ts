/** In words, why someone who hides or is invisible is seen, or isn't. */
import type { Notice, Watched, Why } from '../shared/map/index.ts';

/** For the DM, who knows everything. */
export const WHY: Record<Why, string> = {
  open: 'In plain view',
  dim: 'Seen in dim light',
  alert: 'Passive Perception is at least their Stealth',
  sense: 'Blindsight, truesight or tremorsense',
  magic: 'Sees what is invisible',
  wall: 'Something blocks the view',
  dark: 'Too dark for them to see',
  stealth: 'Stealth beats their passive Perception',
  gone: 'Invisible, and no special sense',
  away: 'Not here at the moment',
  blind: 'Blinded or unconscious',
};
export const whyOf = (x: Notice, via?: string) =>
  `${x.how === 'hears' ? `${WHY[x.why]}, but near enough to hear` : WHY[x.why]}${via ? `, through ${via}` : ''}`;

/** For whoever hides: what they know about each one they can see. */
export const watchedText = (w: Watched, stealth?: number) =>
  w.how === 'ally'
    ? 'Your ally: always sees where you are'
    : w.how === 'unsure'
      ? stealth
        ? `You can’t tell. It takes a passive Perception of ${stealth}, or a special sense`
        : 'You can’t tell. It takes a special sense, such as blindsight'
      : w.how === 'sees'
        ? w.why === 'open'
          ? 'Sees you: you’re in plain view'
          : `Sees you: ${w.why ? SEEN[w.why] : 'you’re in view'}`
        : `Doesn’t see you: ${w.why ? SEEN[w.why] : 'you’re out of view'}`;
const SEEN: Record<Why, string> = {
  open: 'you’re in plain view',
  dim: 'you’re in dim light, and not hidden from them',
  alert: 'their passive Perception matches your Stealth',
  sense: 'a special sense finds you',
  magic: 'they see what is invisible',
  wall: 'something blocks the view',
  dark: 'it’s too dark for them',
  stealth: 'your Stealth beats their passive Perception',
  gone: 'you’re invisible',
  away: 'you’re not here at the moment',
  blind: 'they can’t see at all',
};
