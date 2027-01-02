// Ways of showing a player's match in a widget. The first layout that can show
// a match does, so a layout of another shape goes ahead of these.
import type { WidgetAction, WidgetFeel, WidgetPicture } from 'zolvery/platform';
import {
  ExecError,
  hasWidget,
  type Json,
  type Move,
  type Rules,
  seatWidget,
  sidesFrom,
  WIDGET_LIMITS,
  type WidgetFrame,
  type WidgetSetup,
} from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { cache } from '../core/shared';
import type { Matches, MatchRecord } from '../matches/service';
import type { BoardArt } from '../previews';
import { type Boards, remembering } from './boards';
import { endingFor, type Played, standing } from './choose';

/** What the client asking can show. */
export interface Screen {
  /** The level named in the request, which may be higher than any known here. */
  level: number;
  /** Width and height in points, when the client says. */
  room: [number, number] | null;
  /** The kind of device, such as `watch`, when the client names one. */
  surface: string | null;
  /** Whether the client has its own picker. */
  picker: boolean;
  /** Whether the player asking gets games with a mini view. */
  mini?: boolean;
}

/** A selection half made, kept in the token between taps. Null when there is none. */
export type Held = Json;

/** The facts of one moment, before anything is drawn. */
export type Facts = Omit<WidgetPicture, 'image' | 'rows' | 'cols' | 'labels' | 'stage'>;

/** What a layout that draws its own bar needs beside the facts. */
export interface Chrome {
  /** One avatar per side, as base64 PNGs. */
  faces: string[];
  action: WidgetAction | null;
  /** The page that opens the full game. */
  path: string;
  /** The id of each seat's profile picture, by seat. */
  pictures?: (string | null)[];
  /** Passing words, such as why a move was refused. */
  note?: string;
}

/** One look at a match from seat `me`. */
export interface Look {
  record: MatchRecord;
  match: Played;
  me: number;
  /** Draws from what spectators see and offers no moves. */
  watch: boolean;
  /** What this layout handed out before, and the target tapped. */
  held: Held;
  cell: number | null;
  /** True right after a move from here landed. */
  follow?: boolean;
  screen: Screen;
  /** The version whose art stands for the game. */
  art: string;
}

export interface Laid {
  /** The seat behind each side in the bar, `me` first. */
  seats: number[];
  held: Held;
  /**
   * The move the tap makes, or one that needs no decision right after a move
   * was played. The caller plays it and looks again.
   */
  move: Move | null;
  /** What to keep of the selection if the rules refuse `move`. */
  mended?: Held;
  /** How a tap that made no move went. */
  feel?: WidgetFeel;
  /** True when it is `me`'s turn and this layout offers no move. */
  stuck: boolean;
  /** False when part of it is missing for now and should be asked for again. */
  whole: boolean;
  facts: Facts;
  /** Draws the picture. `facts` carries the words and `opens` the caller settled on. */
  draw(facts: Facts, chrome: Chrome): Promise<WidgetPicture>;
}

export interface Layout {
  name: string;
  /** Whether this layout can let players move. */
  plays: boolean;
  /** True when what it draws depends on `screen` and `Chrome`. */
  fits?: boolean;
  /** What of a half-made selection outlives the move it led to. */
  carry?(held: Held): Held;
  /** Null when this layout can't show the match. */
  look(l: Look): Promise<Laid | null>;
}

/** A failure that may pass, such as a full queue or a worker that ran out of time. */
export const passing = (e: unknown) =>
  (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) ||
  (e instanceof HttpError && (e.status === 429 || e.status >= 500));

type Grid = Pick<WidgetFrame, 'board' | 'held' | 'targets'>;

export const factsOf = (f: WidgetFrame): Facts => ({
  taps: f.taps,
  holding: f.held !== null,
  status: f.status,
  over: f.over,
  won: f.won,
  up: f.up,
  winner: f.winner,
  scores: f.scores,
  note: f.note,
});

const gridOf = (draw: BoardArt, g: Grid, art: WidgetSetup['art']) => ({
  image: draw.board(g, art, BUDGET.widgets.side).toString('base64'),
  rows: g.board.rows,
  cols: g.board.cols,
  labels: g.board.cells.map(
    (c, i) =>
      c?.label ?? `Row ${Math.floor(i / g.board.cols) + 1}, column ${(i % g.board.cols) + 1}`,
  ),
});

/** A board's picture. */
export const gridPicture = (
  draw: BoardArt,
  f: WidgetFrame,
  art: WidgetSetup['art'],
): WidgetPicture => ({ ...gridOf(draw, f, art), ...factsOf(f) });

/** The game's own widget, played by tapping cells. */
export function gridLayout(
  matches: Matches,
  program: (version: string) => Promise<string | null>,
  draw: BoardArt,
  boards: Boards,
): Layout {
  const L = BUDGET.widgetMatches;
  const has = cache<string, boolean>(BUDGET.widgets.games);
  const setups = cache<string, WidgetSetup>(L.setups);
  const failed = cache<string, true>(L.failed);

  return {
    name: 'grid',
    plays: true,
    async look({ record: r, me, watch, held, cell }) {
      const match = r.match;
      if (!match) return null;
      let known = has.get(r.version);
      if (known === undefined) {
        const p = await program(r.version);
        known = !!p && hasWidget(p);
        has.set(r.version, known);
      }
      if (!known) return null;
      const at = `${r.version}:${r.id}:${match.seq}:${me}:${watch}`;
      if (failed.has(at)) return null;
      try {
        const rules: Rules = remembering(
          await matches.rules(r.version),
          `${r.version}:${r.id}`,
          boards,
        );
        const kept = setups.get(r.version);
        const see = async (watching: boolean) => {
          const view = r.manifest.hasView
            ? (await matches.observe(r, watching ? null : r.seats[me].player)).state
            : undefined;
          return seatWidget(rules, r.manifest, match, me, {
            held: typeof held === 'number' ? held : null,
            cell,
            watch: watching,
            setup: !kept,
            ...(view === undefined ? {} : { view }),
          });
        };
        let s = await see(watch);
        // A board that only opens the app shows what spectators see.
        if (s.stuck && r.manifest.hasView) s = { ...(await see(true)), stuck: true };
        const setup = kept ?? s.setup;
        if (!setup) return null;
        if (!kept) setups.set(r.version, setup);
        return {
          seats: s.seats,
          held: s.held,
          move: s.move,
          stuck: s.stuck,
          whole: true,
          facts: factsOf(s.frame),
          draw: async (facts) => ({ ...gridOf(draw, s.frame, setup.art), ...facts }),
        };
      } catch (e) {
        if (passing(e)) throw e;
        console.error(`No widget for a match of ${r.game}: ${JSON.stringify(String(e))}`);
        failed.set(at, true);
        return null;
      }
    },
  };
}

/** Any match, from what spectators see: the summary's board or the game's art. */
export function glanceLayout(draw: BoardArt): Layout {
  return {
    name: 'glance',
    plays: false,
    async look({ record, match: m, me, art }) {
      const own = await draw.summary(record);
      const end = m.winners ? endingFor(m, me) : null;
      const up = end ? undefined : m.turn.includes(me) ? me : m.turn[0];
      const seats = sidesFrom(me, m.seats.length, up ?? end?.winner);
      const now = standing(m, me);
      const index = (s: number | undefined) => {
        const i = s === undefined ? -1 : seats.indexOf(s);
        return i < 0 ? undefined : i;
      };
      const scores = own?.scores?.length === m.seats.length ? own.scores : null;
      const facts: Facts = {
        taps: [],
        holding: false,
        status: now.said,
        over: !!end,
        won: !!end?.won,
        up: index(up),
        winner: index(end?.winner),
        scores: scores ? seats.map((s) => scores[s]) : undefined,
        note: own?.note,
      };
      const b = own?.board;
      const fits = !!b && b.rows <= WIDGET_LIMITS.side && b.cols <= WIDGET_LIMITS.side;
      return {
        seats,
        held: null,
        move: null,
        stuck: false,
        whole: own !== undefined,
        facts,
        draw: async (told) => {
          if (b && fits)
            return { ...gridOf(draw, { board: b, held: null, targets: [] }, {}), ...told };
          const glance = {
            game: record.manifest.name,
            said: now.short,
            lit: now.mine,
            hint: end || !now.mine ? 'Tap to open' : 'Tap to play',
          };
          return {
            ...told,
            image: draw.glance(glance, await draw.icon(art)).toString('base64'),
            rows: 1,
            cols: 1,
            labels: [now.said],
          };
        },
      };
    },
  };
}
