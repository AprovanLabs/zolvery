import type { FigureName } from 'zolvery';

/** What a part is good for. Each day's problem asks for two. */
export const TRAITS = {
  steady: 'Stay put',
  fly: 'Take off',
  swim: 'Swim',
  warm: 'Keep warm',
  cool: 'Keep cool',
  dry: 'Stay dry',
  see: 'See far',
  glow: 'Light up',
  sneak: 'Sneak',
  tough: 'Toughen up',
  reach: 'Reach high',
  quick: 'Go fast',
  carry: 'Carry things',
  loud: 'Be heard',
  charm: 'Look sharp',
  dig: 'Dig in',
  grab: 'Hold on',
  sniff: 'Sniff out',
  cozy: 'Get cozy',
} as const;

export type Trait = keyof typeof TRAITS;
export const isTrait = (t: unknown): t is Trait =>
  typeof t === 'string' && Object.hasOwn(TRAITS, t);

/** The figure that stands for each trait. */
export const MARKS: Record<Trait, FigureName> = {
  steady: 'anchor',
  fly: 'cloud',
  swim: 'fish',
  warm: 'flame',
  cool: 'leaf',
  dry: 'drop',
  see: 'eye',
  glow: 'bulb',
  sneak: 'ghost',
  tough: 'shield',
  reach: 'tower',
  quick: 'bolt',
  carry: 'crate',
  loud: 'flag',
  charm: 'crown',
  dig: 'rock',
  grab: 'key',
  sniff: 'cat',
  cozy: 'heart',
};
