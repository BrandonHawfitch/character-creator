/** What a DM sends to players, and what players send back: votes, questions, messages, handouts, rolls, timers and notes. */
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability } from './types.ts';

export const TOOLS = ['vote', 'ask', 'message', 'handout', 'roll', 'timer', 'note'] as const;
export type Tool = (typeof TOOLS)[number];
export const TOOL: Record<Tool, { name: string; about: string }> = {
  vote: {
    name: 'Votes',
    about: 'Put a choice to the players. You always see who chose what, and decide what they see.',
  },
  ask: { name: 'Questions', about: 'Ask for a few words, a number or a pick from a list. Only you see the answers.' },
  message: { name: 'Messages', about: 'Write to everyone or to one player. Replies come to you alone.' },
  handout: { name: 'Handouts', about: 'Send a picture or a page of text. Players can open it again later.' },
  roll: { name: 'Roll requests', about: 'Ask characters for a check or saving throw, and see the results together.' },
  timer: { name: 'Timers', about: 'A countdown at the top of players’ screens.' },
  note: { name: 'Notes to the DM', about: 'Players can write to you privately at any time.' },
};
export interface Answer {
  /** options by number, or words, or a number */ v: number[] | string | number;
  at: number;
  /** for a roll */ total?: number;
  detail?: string;
}
export interface Line {
  /** the player this conversation is with */ who: string;
  by: 'dm' | 'player';
  text: string;
  at: number;
}
export interface Post {
  id: string;
  tool: Tool;
  at: number;
  text: string;
  title?: string;
  /** player profiles; for a roll, the characters are in roll.chars and these are their players */
  to: string[];
  /** kept for later: no player knows of it */
  draft?: boolean;
  closed?: boolean;
  options?: string[];
  multi?: boolean;
  /** what players see of a vote, and when */
  show?: 'none' | 'totals' | 'names';
  when?: 'live' | 'closed';
  kind?: 'text' | 'number' | 'choice';
  roll?: { what: string; dc?: number; tell?: boolean; chars: string[] };
  /** may players answer a message? */
  reply?: boolean;
  /** also on the table, for everyone to see */
  screen?: boolean;
  /** when time runs out; seconds is what it was set to, left what remains while paused (ms) */
  seconds?: number;
  ends?: number;
  left?: number;
  image?: string;
  answers: Record<string, Answer>;
  thread: Line[];
  /** when something new last happened for a player ("dm" for the DMs), and when each person last looked */
  moved: Record<string, number>;
  seen: Record<string, number>;
}
export type Tools = Record<Tool, boolean>;
export const ALL_TOOLS: Tools = {
  vote: true,
  ask: true,
  message: true,
  handout: true,
  roll: true,
  timer: true,
  note: true,
};

export const rollName = (what: string) =>
  what.startsWith('save.')
    ? `${ABILITY_NAMES[what.slice(5) as Ability]} save`
    : what.startsWith('check.')
      ? `${ABILITY_NAMES[what.slice(6) as Ability]} check`
      : (SKILLS[what]?.name ?? what);
export const ROLLS = [
  ...Object.keys(SKILLS),
  ...ABILITIES.map((a) => `check.${a}`),
  ...ABILITIES.map((a) => `save.${a}`),
];
export const isOpen = (p: Post, now: number) => !p.draft && !p.closed && !(p.ends !== undefined && p.ends <= now);
/** Things that wait for an answer. */
export const asks = (t: Tool) => t === 'vote' || t === 'ask' || t === 'roll';
export const unread = (p: Post, who: string, as = who) => (p.moved[as] ?? 0) > (p.seen[who] ?? 0);

export interface Results {
  counts: number[];
  voted: number;
  of: number;
  names?: string[][];
}
export function results(p: Post, name: (id: string) => string, names: boolean): Results {
  const all = Object.entries(p.answers).filter(([, a]) => Array.isArray(a.v));
  const by = (p.options ?? []).map((_, i) =>
    all.filter(([, a]) => (a.v as number[]).includes(i)).map(([id]) => name(id)),
  );
  return { counts: by.map((l) => l.length), voted: all.length, of: p.to.length, ...(names ? { names: by } : {}) };
}
const shows = (p: Post, now: number) =>
  p.tool === 'vote' && !!p.show && p.show !== 'none' && (p.when === 'live' || !isOpen(p, now));

/** One post as a player may know it. Built from nothing, so a new field stays private until it is added here. */
export interface Seen {
  id: string;
  tool: Tool;
  at: number;
  text: string;
  title?: string;
  open: boolean;
  unread: boolean;
  alone: boolean;
  mine?: boolean;
  options?: string[];
  multi?: boolean;
  kind?: Post['kind'];
  show?: Post['show'];
  when?: Post['when'];
  results?: Results;
  answer?: Answer['v'];
  roll?: {
    name: string;
    chars: {
      id: string;
      name: string;
      bonus: number;
      lean: 'normal' | 'adv' | 'dis';
      total?: number;
      detail?: string;
      pass?: boolean;
    }[];
  };
  reply?: boolean;
  thread: Omit<Line, 'who'>[];
  ends?: number;
  left?: number;
  image?: boolean;
  /** on the table: how many have answered, of how many */ got?: [number, number];
}
export interface Roller {
  id: string;
  name: string;
  owner: string;
  bonus: number;
  lean: 'normal' | 'adv' | 'dis';
}
export function seenBy(
  p: Post,
  me: string,
  now: number,
  name: (id: string) => string,
  roller: (id: string, what: string) => Roller | undefined,
): Seen | undefined {
  if (p.draft || !p.to.includes(me)) return undefined;
  const open = isOpen(p, now);
  return {
    id: p.id,
    tool: p.tool,
    at: p.at,
    text: p.text,
    open,
    unread: unread(p, me),
    alone: p.to.length === 1,
    thread: p.thread.filter((l) => l.who === me).map(({ by, text, at }) => ({ by, text, at })),
    ...(p.title ? { title: p.title } : {}),
    ...(p.tool === 'note' ? { mine: true } : {}),
    ...(p.options ? { options: p.options, multi: !!p.multi } : {}),
    ...(p.kind ? { kind: p.kind } : {}),
    ...(p.tool === 'vote' ? { show: p.show ?? 'none', when: p.when ?? 'closed' } : {}),
    ...(shows(p, now) ? { results: results(p, name, p.show === 'names') } : {}),
    ...(p.tool !== 'roll' && p.answers[me] ? { answer: p.answers[me].v } : {}),
    ...(p.roll
      ? {
          roll: {
            name: rollName(p.roll.what),
            chars: p.roll.chars.flatMap((c) => {
              const r = roller(c, p.roll!.what);
              if (!r || r.owner !== me) return [];
              const a = p.answers[c];
              return [
                {
                  id: c,
                  name: r.name,
                  bonus: r.bonus,
                  lean: r.lean,
                  ...(a
                    ? {
                        total: a.total,
                        detail: a.detail,
                        ...(p.roll!.tell && p.roll!.dc !== undefined ? { pass: a.total! >= p.roll!.dc } : {}),
                      }
                    : {}),
                },
              ];
            }),
          },
        }
      : {}),
    ...((p.tool === 'message' && p.reply) || p.tool === 'note' ? { reply: true } : {}),
    ...(p.ends !== undefined ? { ends: p.ends } : {}),
    ...(p.left !== undefined ? { left: p.left } : {}),
    ...(p.image ? { image: true } : {}),
  };
}
/** A message leaves the table by itself after this long; it stays in the inbox. */
export const MESSAGE_FOR = 120_000;
/** What the table shows: only posts meant for it. Of a vote only what every player may see, and of answers and rolls only how many are in. */
export function onScreen(p: Post, now: number, name: (id: string) => string): Seen | undefined {
  if (
    p.draft ||
    !p.screen ||
    (p.tool !== 'timer' && p.closed && p.tool !== 'vote') ||
    p.tool === 'note' ||
    (p.tool === 'message' && now - p.at > MESSAGE_FOR)
  )
    return undefined;
  const got = p.tool === 'roll' ? p.roll!.chars : p.tool === 'ask' || p.tool === 'vote' ? p.to : undefined;
  return {
    id: p.id,
    tool: p.tool,
    at: p.at,
    text: p.text,
    open: isOpen(p, now),
    unread: false,
    alone: false,
    thread: [],
    ...(p.title ? { title: p.title } : {}),
    ...(got ? { got: [got.filter((x) => p.answers[x]).length, got.length] as [number, number] } : {}),
    ...(p.roll ? { roll: { name: rollName(p.roll.what), chars: [] } } : {}),
    ...(p.options ? { options: p.options } : {}),
    ...(p.tool === 'vote' ? { show: p.show ?? 'none', when: p.when ?? 'closed' } : {}),
    ...(shows(p, now) ? { results: results(p, name, p.show === 'names') } : {}),
    ...(p.ends !== undefined ? { ends: p.ends } : {}),
    ...(p.left !== undefined ? { left: p.left } : {}),
    ...(p.image ? { image: true } : {}),
  };
}
