// What one file in specs/games/ describes: the hook, the format, the music, and
// the scripted play for a single game's video.
import type { Cap } from './lib';
import type { sim } from './sim';

/** A moment in a take: seconds, a mark name, or "mark+0.5" / "mark-1", or "40%". "end" is the take's end. */
export type At = number | string;
/** A camera move inside the board: zoom `z` centered on x, y (0-1 of the take) or on a named region. */
export type Cam = { at: At; z?: number; x?: number; y?: number; region?: string; over?: number };

export type Take = {
  /** Options for the harness: seed, settings, level, count, w, h, dpr, css, speed, auto, content... */
  open?: Record<string, any>;
  /** Runs before the game opens. May return more open options, such as a replay. */
  prepare?: (s: ReturnType<typeof sim>, open: Record<string, any>) => Promise<Record<string, any> | void> | Record<string, any>;
  /** Runs after the game opens and before recording. May set the crop. */
  setup?: (c: Cap) => Promise<void>;
  /** CSS selectors to crop around, or one selector. Without it the crop fits the game. */
  crop?: string | string[];
  pad?: number;
  /** Scripted play. `steps` is plain data; `play` is code for anything else. */
  steps?: Step[];
  play?: (c: Cap) => Promise<void>;
};

export type Step =
  | { wait: number }
  | { mark: string }
  | { click: string; nth?: number }
  | { button: string }
  | { cell: number }
  | { key: string }
  | { type: string; pace?: number }
  | { move: any; at?: string | number }
  | { auto: number; gap?: number }
  | { drag: (string | number)[]; sec?: number }
  | { until: 'turn' | 'over' | string; max?: number }
  | { cue: string; force?: number; delay?: number };

/** One stretch of footage in the finished video. */
export type Shot = {
  take?: string;
  from?: At;
  to?: At;
  speed?: number;
  /** Fixed length in seconds. Speed is fitted to it unless `hold` is set. */
  dur?: number;
  /** Freeze on `from` for `dur` seconds. */
  hold?: boolean;
  /** Replaces the headline for this shot. */
  head?: string;
  /** Caption under the board, or several timed to the take. */
  cap?: string | [At, string][];
  /** Play-along countdown of this many seconds while the frame holds. */
  think?: number;
  /** Prompt beside the countdown. */
  say?: string;
  cam?: Cam[];
  /** Cut in with a slide even when the take is unchanged. */
  cut?: boolean;
  /** Crop of the take, [x, y, w, h] in 0-1. */
  crop?: [number, number, number, number];
  /** Forces the board's shape (width / height). Footage fills it and `cam` pans across. */
  aspect?: number;
  /** Extra catalog sounds, [at, name, force]. */
  sfx?: [At, string, number?][];
};

export type Format = 'walkthrough' | 'playalong' | 'highlights';

export type Video = {
  format: Format;
  /** On screen from the first frame. Two short lines at most. */
  hook: string;
  /** A track from audio/tracks.mjs, a style from audio/styles.mjs, or { style, seed, bpm, key }. */
  music: string | { style: string; seed?: string | number; bpm?: number; key?: string };
  /** The post's text. */
  caption: string;
  /** Line under the game's name on the closing logo card. */
  end?: string;
  name?: string;
  takes: Record<string, Take>;
  shots: Shot[];
  /** Hide touch rings. */
  quiet?: boolean;
};

export const video = (v: Video) => v;

/** A capture script. `makes` lists the takes and stills it writes when they differ from its own name. */
export type Capture = (() => Promise<any>) & { makes?: string[]; app?: boolean };
export const makes = (names: string[], fn: () => Promise<any>): Capture => Object.assign(fn, { makes: names });
/** A capture on the local app server. These run one at a time. */
export const inApp = (names: string[], fn: () => Promise<any>): Capture => Object.assign(fn, { makes: names, app: true });
