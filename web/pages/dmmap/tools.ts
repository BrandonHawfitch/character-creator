/** The tools beside the map, and what they can be set to. */
import type { Ground } from '../../../shared/map/index.ts';

export type Tab = 'move' | 'build' | 'fog' | 'areas' | 'groups' | 'setup';

export type Tool = 'wall' | 'room' | 'door' | 'erase' | 'ground' | 'lamp';

export const LIGHTS: [string, string, [number, number] | null][] = [
  ['', 'None', null],
  ['5,10', 'Candle (5 ft, dim to 10)', [5, 10]],
  ['20,40', 'Torch or Light spell (20 ft, dim to 40)', [20, 40]],
  ['30,60', 'Lantern (30 ft, dim to 60)', [30, 60]],
  ['60,120', 'Daylight or beacon (60 ft, dim to 120)', [60, 120]],
];
export type Paint = '+' | '-' | '.';
/** who hears of the square the DM points at: '' while not pointing */
export type Aim = '' | 'all' | 'picked' | '30' | '60';
/** What drawing does next. */
export interface Pen {
  tool: Tool;
  wall: 'wall' | 'window' | 'secret';
  door: 'door' | 'locked' | 'open';
  ground: Ground;
  /** bright and dim radius, in feet */
  lamp: string;
}
export const PEN: Pen = { tool: 'wall', wall: 'wall', door: 'door', ground: 'd', lamp: '20,40' };
