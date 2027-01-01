export type { MiniA11y, MiniIcon, MiniRoom } from '../../mini';
export {
  createMini,
  MINI_LIMITS,
  type MiniSetup,
  type MiniShown,
  runMini,
} from './check';
export {
  describeMini,
  type MiniAction,
  type MiniDescription,
  type MiniGroup,
  type MiniSide,
  type MiniState,
  type MiniThing,
  type MiniWords,
  miniGaps,
  miniInputMove,
  nameSeats,
} from './describe';
export {
  layMini,
  type MiniChrome,
  type MiniFrame,
  type MiniLayout,
  type MiniTool,
  miniRoom,
} from './layout';
export { observedMini } from './observed';
export type { Area as MiniArea } from './parts';
export * from './play';
export { type MiniHeld, miniMoves, tapMini } from './select';
export { type MiniTrial, type MiniTrialOptions, tryMini, tryMiniTables } from './trial';
