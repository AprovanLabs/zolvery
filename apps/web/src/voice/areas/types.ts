// What an area adds to how voice control understands commands.
import type { Json, MiniAction, MiniCueKind, MiniCues } from 'zolvery/runtime';
import type { Choice, Moment } from '../choices';

/**
 * What an area understood. `answer` hands a value to an answer action, which
 * voice control then turns into a move or a choice among moves. `say` only
 * tells the player something.
 */
export type AreaReading =
  | { go: Choice }
  | { ask: Choice[] }
  | { answer: MiniAction; value: Json }
  | { say: string }
  | { miss: true };

/** A step an area holds open between two commands. */
export interface AreaStep {
  area: MiniCueKind;
  /** Shown when the step opens, such as "Where to?". */
  hint: string;
  /** The choices on offer now. The model may choose among them. */
  among: Choice[];
  /** Shows only the hint and the step's own target, for choices the board already labels. */
  quiet?: boolean;
  /** Anything the area wants back with the next command. */
  state?: unknown;
}

export interface Hearing {
  m: Moment;
  /** Every choice of the moment, or those of the open step. */
  list: readonly Choice[];
  heard: string;
  /** This area's cues on the view. */
  cues: MiniCues[MiniCueKind];
}

/**
 * Every hook is optional. Hooks run on the device and must be quick. An area
 * should return null for views that carry neither its cues nor its answers.
 */
export interface VoiceArea {
  name: MiniCueKind;
  /** Adjusts the choices of a moment, such as folding many moves into steps. */
  choices?(m: Moment, list: Choice[], cues: MiniCues[MiniCueKind]): Choice[];
  /** Reads a command before the shared readers do. Exact names of choices go first. */
  read?(h: Hearing): AreaReading | null;
  /** Reads a command after the shared readers found nothing, before the model. */
  fallback?(h: Hearing): AreaReading | null;
  /**
   * The value of a `custom` answer whose `reader` is this area, or null.
   * `asked` is true once the player has opened the answer.
   */
  value?(heard: string, a: MiniAction, m: Moment, asked: boolean): Json | null;
  /** Reads the command after this area opened a step. Null lets it pass as a new command. */
  follow?(step: AreaStep, h: Hearing): AreaReading | null;
  /** Cuts a long list down for the model. `heard` has seat names in place of players'. */
  shortlist?(list: readonly Choice[], heard: string, m: Moment): Choice[] | null;
}
