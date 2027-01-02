// What one file in specs/games/ describes: the hook, the captions, and the
// scripted play for a single game's video.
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

/** One part of the video. The format fixes how many there are and how long each lasts. */
export type Part = {
  take?: string;
  from?: At;
  to?: At;
  /** Several stretches of the take joined inside this part: [from, to, relative speed]. Replaces from and to. */
  seg?: [At, At, number?][];
  /** Caption under the board while the footage plays. */
  cap: string;
  /** Play-along only: the prompt beside the countdown, which holds on the first frame. */
  say?: string;
  /** Play-along only: replaces the headline for this round. */
  head?: string;
  cam?: Cam[];
  /** Walkthrough only: true forces a transition in, false forces a straight cut. */
  cut?: boolean;
  /** Crop of the take, [x, y, w, h] in 0-1, or a region's name. */
  crop?: [number, number, number, number] | string;
  /** Forces the board's shape (width / height). Footage fills it and `cam` pans across. */
  aspect?: number;
  /**
   * Sweeps the color out of the board while this part plays, to show that its pieces read by
   * shape alone. `true` holds that until the part ends. [from, to] are moments in the take.
   */
  gray?: true | [At, At?];
  /** Extra catalog sounds, [at, name, force]. */
  sfx?: [At, string, number?][];
};

type Sim = ReturnType<typeof sim>;

/** Everything about one game's video. kit/series.mjs sets its length, format, music, and ending. */
export type Video = {
  /** On screen from the first frame. Two short lines at most. */
  hook: string;
  /** One or two sentences for the post. The toolkit adds the link and hashtags. */
  caption: string;
  takes: Record<string, Take>;
  parts: Part[];
  /** Another music mood from those the category allows in kit/series.mjs, when the usual one doesn't suit the game. */
  mood?: string;
  /** Hide touch rings. */
  quiet?: boolean;
  /** Searches for seeds and moments, run with `pnpm marketing tool find <slug> [name] [args]`. */
  find?: Record<string, (s: Sim, ...args: string[]) => any>;
};

export const video = (v: Video) => v;

/**
 * A single-game video filmed on the whole screen of an iPad, for specs/<set>/<slug>.ts. `base` is
 * usually the game's own video from specs/games. Its crops and camera moves were measured on a
 * cropped board, so they are dropped. `o` replaces any field, and `portrait` holds the iPad upright.
 */
export function ipadVideo(base: Video, { portrait = false, ...o }: Partial<Video> & { portrait?: boolean } = {}) {
  const parts = o.parts ?? base.parts.map(({ crop, cam, aspect, ...p }) => p);
  const used = new Set(parts.map((p) => p.take ?? Object.keys(o.takes ?? base.takes)[0]));
  const takes = Object.fromEntries(Object.entries(o.takes ?? base.takes).filter(([k]) => used.has(k)));
  return { ...base, ...o, takes, parts, on: 'ipad' as const, screen: portrait ? 'ipad-mini-portrait' as const : 'ipad-mini' as const };
}

/** A capture script. `makes` lists the takes and stills it writes when they differ from its own name. */
export type Capture = (() => Promise<any>) & { makes?: string[]; app?: boolean };
export const makes = (names: string[], fn: () => Promise<any>): Capture => Object.assign(fn, { makes: names });
/** A capture on the local app server. These run one at a time. */
export const inApp = (names: string[], fn: () => Promise<any>): Capture => Object.assign(fn, { makes: names, app: true });
