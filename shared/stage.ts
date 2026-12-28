/** What the DM puts on the table: a scene, a score, some weather, or nothing at all. The big screen and every player's Table page show the same. */
import type { Seen } from './fight/index.ts';

/** auto follows the game: the map or the turn order when there is one */
export const MODES = ['auto', 'map', 'order', 'party', 'tourney', 'scene', 'blank'] as const;
export type Mode = (typeof MODES)[number];
export const MOODS = ['none', 'rain', 'storm', 'snow', 'embers', 'fog', 'stars'] as const;
export type Mood = (typeof MOODS)[number];
export const MOOD_NAMES: Record<Mood, string> = {
  none: 'None',
  rain: 'Rain',
  storm: 'Storm',
  snow: 'Snow',
  embers: 'Embers',
  fog: 'Fog',
  stars: 'Stars',
};
export const EFFECTS = ['flash', 'shake', 'confetti', 'die', 'words'] as const;
export type Effect = (typeof EFFECTS)[number];
/** Sent once to whoever is watching, and kept nowhere. */
export interface Fx {
  kind: Effect;
  text?: string;
  /** which die, and what it shows */ sides?: number;
  result?: number;
}

export interface Line {
  id: string;
  name: string;
  value: number;
  /** a bar or a row of boxes up to this; none for a plain score */ max?: number;
  /** only the DM sees it for now */ hidden?: boolean;
}
export interface Scene {
  id: string;
  name: string;
  /** shown large; empty for a picture alone */
  title?: string;
  text?: string;
  image?: string;
  /** the whole picture, or filling the screen */ fit?: 'whole' | 'fill';
  lines?: Line[];
  /** highest first */ rank?: boolean;
  /** comes with the scene */
  mood?: Mood;
}
export interface Stage {
  mode: Mode;
  scene?: string;
  mood: Mood;
  scenes: Scene[];
}
export const EMPTY: Stage = { mode: 'auto', mood: 'none', scenes: [] };
export const LIMITS = { scenes: 200, lines: 30 };

/** A scene as everyone may see it. */
export interface ShownScene {
  id: string;
  title?: string;
  text?: string;
  image?: string;
  fit: 'whole' | 'fill';
  lines: { id: string; name: string; value: number; max?: number }[];
}
export interface StageView {
  mode: Mode;
  mood: Mood;
  scene?: ShownScene;
  party?: Seen[];
}
const showScene = (s: Scene): ShownScene => ({
  id: s.id,
  ...(s.title ? { title: s.title } : {}),
  ...(s.text ? { text: s.text } : {}),
  ...(s.image ? { image: s.image } : {}),
  fit: s.fit ?? 'whole',
  lines: (s.rank ? [...(s.lines ?? [])].sort((a, b) => b.value - a.value) : (s.lines ?? []))
    .filter((l) => !l.hidden)
    .map((l) => ({ id: l.id, name: l.name, value: l.value, ...(l.max ? { max: l.max } : {}) })),
});
/** What is on now. Asking for a scene that is gone means following the game again. */
export function stageView(s: Stage, party: () => Seen[]): StageView {
  const scene = s.mode === 'scene' ? s.scenes.find((x) => x.id === s.scene) : undefined;
  const mode = s.mode === 'scene' && !scene ? 'auto' : s.mode;
  return {
    mode,
    mood: s.mood !== 'none' ? s.mood : (scene?.mood ?? 'none'),
    ...(scene ? { scene: showScene(scene) } : {}),
    ...(mode === 'party' ? { party: party() } : {}),
  };
}
