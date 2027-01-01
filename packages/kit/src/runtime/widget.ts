// Plays a game through its widget by tapping cells: one person against bots,
// or any seat of a match that others play in.
import type { Json, Move, Seat, Settings, Strength } from '../api';
import { inArtBox, readPath } from '../play/outline';
import type { Summarizer } from '../summary';
import {
  createWidget,
  type PieceArt,
  type PieceLayer,
  type Widget,
  type WidgetBoard,
  type WidgetCell,
  type WidgetContext,
  type WidgetMove,
  type WidgetPiece,
} from '../widget';
import { prepareTurn, stateSeen } from './ahead';
import type { Seed } from './chance';
import { check, checkMove, copy, isId, isInt, isNum, isObject, oneOf } from './check';
import { botsAlone, playBots, playsLocally } from './host';
import { seatsFor } from './manifest';
import { pickCell } from './pick';
import type { Manifest, Match } from './protocol';
import { type Rules, RulesError } from './rules';
import { checkSummary, piece, SUMMARY_LIMITS, sketch, summaryInput, words } from './summary';
import { coopVerdict, victors } from './teams';

export { createWidget };

export const WIDGET_LIMITS = {
  /** Cells along each side. Smaller ones are too hard to tap. */
  side: 10,
  moves: 400,
  /** Characters of a cell's label. */
  label: 48,
  /** Drawings, and layers in each. */
  arts: 32,
  layers: 16,
  /** Bot moves played after one tap. */
  botMoves: 12,
  /** Sides shown under the board. */
  sides: 4,
} as const;

/** The seat a person holds in every widget game against bots. */
export const WIDGET_SEAT: Seat = 0;

/** What a widget keeps the same through every match. */
export interface WidgetSetup {
  art: Record<string, PieceArt>;
  settings: Settings;
  order?: number;
  /** Whether the game suits a watch, or its place in the watch's list. */
  watch?: boolean | number;
  /** Whether the summary's scores are worth showing. */
  scored?: true;
}

/** A widget's checked view of one match, in the game's own cell order. */
export interface WidgetShown {
  board: WidgetBoard;
  moves: WidgetMove[];
  flip: boolean;
  note?: string;
  /** One piece for each seat. */
  sides: WidgetPiece[];
  scores?: number[];
  setup?: WidgetSetup;
}

export function widgetInput(m: Match, view: Json, me: Seat, setup: boolean) {
  const { ctx } = summaryInput(m, view);
  return { view, ctx: { ...ctx, me } satisfies WidgetContext, ask: 'widget', art: setup };
}

function numbers(v: unknown, least: number, most: number, what: string): number[] {
  check(
    Array.isArray(v) && v.length >= least && v.length <= most && v.every(inArtBox),
    `Invalid ${what} in a drawing`,
  );
  return v.slice();
}

function layer(l: any): PieceLayer {
  check(isObject(l), 'A layer of a drawing must be an object');
  const out: PieceLayer = {};
  if (l.d != null)
    out.d = readPath(l.d)
      .map(([c, ...n]) => c + n.join(' '))
      .join('');
  else if (l.rect != null) out.rect = numbers(l.rect, 4, 5, 'rect') as PieceLayer['rect'];
  else if (l.circle != null) out.circle = numbers(l.circle, 3, 3, 'circle') as never;
  else check(false, 'A layer needs d, rect, or circle');
  if (l.paint != null)
    out.paint = oneOf(l.paint, ['body', 'detail', 'seam'] as const, 'body', 'paint');
  if (l.stroke != null) {
    check(isNum(l.stroke) && l.stroke > 0 && l.stroke <= 30, 'stroke is a width up to 30');
    out.stroke = l.stroke;
  }
  return out;
}

export function widgetSetup(v: any): WidgetSetup {
  check(isObject(v.art) && isObject(v.settings), 'art and settings must be objects');
  const names = Object.keys(v.art);
  check(names.length <= WIDGET_LIMITS.arts, `A widget has at most ${WIDGET_LIMITS.arts} drawings`);
  const art: Record<string, PieceArt> = {};
  for (const name of names) {
    const layers = v.art[name];
    check(isId(name), `Invalid drawing name ${name.slice(0, 40)}`);
    check(
      Array.isArray(layers) && layers.length <= WIDGET_LIMITS.layers,
      `A drawing is a list of at most ${WIDGET_LIMITS.layers} layers`,
    );
    art[name] = layers.map(layer);
  }
  const settings = copy<Settings>(v.settings, 'settings', 4000);
  const out: WidgetSetup = { art, settings };
  if (isNum(v.order)) out.order = v.order;
  if (v.watch != null) out.watch = isNum(v.watch) ? v.watch : !!v.watch;
  if (v.scored) out.scored = true;
  return out;
}

function drawn(given: any, seats: number): WidgetPiece {
  const out: WidgetPiece = piece(given, seats);
  if (given.art != null) {
    check(isId(given.art), 'A piece names an invalid drawing');
    out.art = given.art;
  }
  return out;
}

/** Rebuilds a widget's view from untrusted output. Throws when it doesn't fit. */
export function checkWidget(
  v: any,
  m: Match,
  me: Seat,
  setup: boolean,
  watch = false,
): WidgetShown {
  check(isObject(v), 'A widget must return an object');
  check(v.board != null, 'A widget needs a board, its own or the summary’s');
  const board: WidgetBoard = sketch(v.board, m.seats.length);
  const most = WIDGET_LIMITS.side;
  check(
    board.rows <= most && board.cols <= most,
    `A widget's board has at most ${most} cells a side`,
  );
  board.cells = board.cells.map((c, i) => {
    if (!c) return c;
    const given = v.board.cells[i];
    const out: WidgetCell = c;
    if (out.piece && given.piece.art != null) {
      check(isId(given.piece.art), 'A piece names an invalid drawing');
      out.piece.art = given.piece.art;
    }
    if (given.alert) out.alert = true;
    const label = given.label == null ? '' : words(given.label, WIDGET_LIMITS.label, 'A label');
    if (label) out.label = label;
    return out;
  });
  check(!(v.flip && board.cells.some((c) => c?.span)), "A board with spans can't flip");
  check(
    watch || (Array.isArray(v.moves) && v.moves.length <= WIDGET_LIMITS.moves),
    `moves is a list of at most ${WIDGET_LIMITS.moves}`,
  );
  const last = board.cells.length - 1;
  const moves: WidgetMove[] = [];
  if (!watch && !m.result && m.turn.includes(me))
    for (const g of v.moves) {
      check(isObject(g) && isInt(g.to, 0, last), 'A widget move needs a cell `to` on the board');
      const one: WidgetMove = { to: g.to, move: checkMove(g.move) };
      if (g.from != null) {
        check(isInt(g.from, 0, last), 'A widget move starts off the board');
        one.from = g.from;
      }
      if (g.unmarked) one.unmarked = true;
      moves.push(one);
    }
  const seats = m.seats.length;
  let sides: WidgetPiece[];
  if (v.sides != null) {
    check(
      Array.isArray(v.sides) && v.sides.length === seats,
      'sides needs one piece for each seat',
    );
    sides = v.sides.map((p: unknown) => drawn(p, seats));
  } else
    sides = m.seats.map((_, seat) => {
      const found = board.cells.find((c) => c?.piece?.seat === seat)?.piece;
      const plain: WidgetPiece = { seat, ...found };
      delete plain.crowned;
      delete plain.label;
      return plain;
    });
  const out: WidgetShown = { board, moves, flip: v.flip === true, sides };
  const note = v.note == null ? '' : words(v.note, SUMMARY_LIMITS.note, 'note');
  if (note) out.note = note;
  if (v.scores != null) out.scores = checkSummary({ scores: v.scores }, seats)!.scores;
  if (setup) {
    out.setup = widgetSetup(v);
    for (const p of [...sides, ...board.cells.map((c) => c?.piece)])
      if (p?.art) check(Object.hasOwn(out.setup.art, p.art), `No drawing named ${p.art}`);
  }
  return out;
}

/** Runs a trusted widget in this realm, for tests. */
export function runWidget(fn: Summarizer, w: Widget, m: Match, view: Json, me: Seat) {
  const r = createWidget(fn, w)(JSON.parse(JSON.stringify(widgetInput(m, view, me, true))));
  check(r.ok, (r as { error?: string }).error ?? '');
  return checkWidget((r as { value?: unknown }).value, m, me, true);
}

/** Whether one person can play this game against bots, or alone, in a widget. */
export const fitsWidget = (m: Manifest) =>
  !m.realtime && !m.group && !m.onlineOnly && playsLocally(m) && (m.hasBot || seatsFor(m, 2) === 1);

/** One widget game between taps. */
export interface WidgetGame {
  match: Match;
  /** The cell held, in the game's own order. */
  held: number | null;
}

/** A widget game as its player sees it, with cells in the order shown. */
export interface WidgetFrame {
  board: WidgetBoard;
  held: number | null;
  /** Cells to mark as places to tap. */
  targets: number[];
  /** Cells a tap does something on. */
  taps: number[];
  status: string;
  over: boolean;
  won: boolean;
  /** One piece for each side shown, at most `WIDGET_LIMITS.sides`. */
  sides: WidgetPiece[];
  up?: number;
  winner?: number;
  scores?: number[];
  note?: string;
}

const look = async (rules: Rules, m: Manifest, match: Match, setup = false) => {
  check(rules.widget, 'This game has no widget');
  // Without a view, everyone sees the state as it is.
  const view = m.hasView ? await rules.call('view', { match, seat: WIDGET_SEAT }) : match.state;
  return rules.widget(match, view, WIDGET_SEAT, setup);
};

// Everything below that knows how taps map to the board is in `holding`,
// `tap`, and `laid`. Callers treat `held` and `cell` as opaque numbers.

/** What is held, while something can still move from it. */
const holding = (s: WidgetShown, held: number | null) =>
  held !== null && s.moves.some((x) => x.from === held) ? held : null;

/** What tapping `cell`, as shown, does while `held` is held. */
function tap(s: WidgetShown, held: number | null, cell: number | null) {
  if (cell === null || !isInt(cell, 0, s.board.cells.length - 1)) return { held, move: null };
  const picked = pickCell(s.moves, held, place(s, cell));
  return picked.hits.length
    ? { held: null, move: picked.hits[0].move }
    : { held: picked.held, move: null };
}

const place = (s: WidgetShown, i: number) => (s.flip ? s.board.cells.length - 1 - i : i);

/** `own` marks an ending that neither a winner nor a draw describes. */
function ending(
  m: Manifest,
  match: Match,
): { said: string; won: boolean; winner?: Seat; own?: boolean } {
  const r = match.result!;
  const n = match.seats.length;
  if (r.coop) return { said: coopVerdict(r, n), won: r.coop === 'won', own: true };
  const w = victors(r, n, m.teams);
  if (w.includes(WIDGET_SEAT)) return { said: 'You won!', won: true, winner: WIDGET_SEAT };
  if (n === 1) return { said: r.label ?? 'Game over', won: false, own: true };
  if (w.length) return { said: 'Computer won', won: false, winner: w[0] };
  return { said: "It's a draw", won: false };
}

/** The board as shown, with what a tap can do on it. */
function laid(s: WidgetShown, held: number | null) {
  const at = (i: number) => place(s, i);
  const unique = (list: number[]) => [...new Set(list.map(at))].sort((a, b) => a - b);
  const ahead = s.moves.filter((x) => x.from === (held ?? undefined));
  const froms = s.moves.flatMap((x) => (x.from === undefined ? [] : [x.from]));
  const free = s.moves.flatMap((x) => (x.from === undefined ? [x.to] : []));
  const board = s.flip ? { ...s.board, cells: s.board.cells.slice().reverse() } : s.board;
  return {
    board,
    held: held === null ? null : at(held),
    targets: unique(ahead.filter((x) => !x.unmarked).map((x) => x.to)),
    taps: unique([...froms, ...free, ...ahead.map((x) => x.to)]),
  };
}

function frame(m: Manifest, match: Match, s: WidgetShown, held: number | null): WidgetFrame {
  const end = match.result ? ending(m, match) : null;
  const bot = match.turn.find((i) => match.seats[i].bot);
  const score = s.scores?.join(' to ');
  const told = (lead: string | undefined) => [lead, score].filter(Boolean).join(' · ');
  let status: string;
  if (end) status = told([end.said, s.note].filter(Boolean).join(' · '));
  else if (held !== null) status = 'Choose where to move';
  else if (!s.moves.length)
    status = told(s.note) || (bot !== undefined ? 'Computer is thinking…' : 'No moves left');
  else status = told(s.note ?? (score ? 'Your turn' : undefined)) || 'Your turn';
  const most = WIDGET_LIMITS.sides;
  const out: WidgetFrame = {
    ...laid(s, held),
    status,
    over: !!end,
    won: !!end?.won,
    sides: s.sides.slice(0, most),
  };
  const up = end ? undefined : s.moves.length ? WIDGET_SEAT : bot;
  // Sides past the last one shown share its place.
  if (up !== undefined) out.up = Math.min(up, most - 1);
  if (end?.winner !== undefined) out.winner = Math.min(end.winner, most - 1);
  if (s.scores) out.scores = s.scores.slice(0, most);
  const note = end ? (end.own ? end.said : undefined) : s.note;
  if (note) out.note = note;
  return out;
}

const settle = (rules: Rules, match: Match) =>
  playBots(rules, match, undefined, WIDGET_LIMITS.botMoves).catch((e) => {
    throw e instanceof Error && e.name === 'Error' ? new RulesError(e.message) : e;
  });

/** Starts a widget game and lets bots that move first do so. */
export async function startWidget(
  rules: Rules,
  m: Manifest,
  { seed, day, strength = 'easy' }: { seed: Seed; day: string; strength?: Strength },
): Promise<{ game: WidgetGame; frame: WidgetFrame; setup: WidgetSetup }> {
  const seats = Array.from({ length: seatsFor(m, 2) }, (_, i) =>
    i === WIDGET_SEAT ? { name: 'You', bot: null } : { name: 'Computer', bot: strength },
  );
  const config = { seed, day, seats, daily: false };
  let match = await rules.call('start', config);
  const first = await look(rules, m, match, true);
  const setup = first.setup!;
  const custom = Object.keys(setup.settings).length > 0;
  if (custom) match = await rules.call('start', { ...config, settings: setup.settings });
  const ready = await settle(rules, match);
  const shown = custom || ready !== match ? await look(rules, m, ready) : first;
  return { game: { match: ready, held: null }, frame: frame(m, ready, shown, null), setup };
}

/**
 * Taps cell `cell`, counted as shown, or only looks when it is null. `before`
 * is the player's move as it stood until the bots answered.
 */
export async function tapWidget(
  rules: Rules,
  m: Manifest,
  game: WidgetGame,
  cell: number | null,
): Promise<{ game: WidgetGame; frame: WidgetFrame; before?: WidgetFrame }> {
  let { match, held } = game;
  if (botsAlone(match)) match = await settle(rules, match);
  const s = await look(rules, m, match);
  const tapped = tap(s, holding(s, held), cell);
  const { move } = tapped;
  if (!move) {
    held = tapped.held;
    return { game: { match, held }, frame: frame(m, match, s, held) };
  }
  const ready = await prepareTurn(rules, {
    match,
    move: { seat: WIDGET_SEAT, move },
    bots: WIDGET_LIMITS.botMoves,
    ...(m.hasView ? { seats: [WIDGET_SEAT], between: WIDGET_LIMITS.botMoves } : {}),
  });
  const step = await ready.call('move', { match, seat: WIDGET_SEAT, move });
  if (!step.ok) {
    const still = frame(m, match, s, null);
    return {
      game: { match, held: null },
      frame: { ...still, status: step.reason, note: step.reason },
    };
  }
  const after = await settle(ready, step.match);
  const now = frame(m, after, await look(ready, m, after), null);
  const next = { game: { match: after, held: null }, frame: now };
  if (after === step.match) return next;
  const between = frame(m, step.match, await look(ready, m, step.match), null);
  return { ...next, before: { ...between, targets: [], taps: [] } };
}

export interface SeatLook {
  /** What an earlier `SeatWidget` left held, or null. Callers only carry it. */
  held: number | null;
  /** What was tapped, as the client names it, or null to only look. */
  cell: number | null;
  /** Also asks for what the widget keeps the same through every match. */
  setup?: boolean;
  /** Draws what spectators see, without taps, still turned and ordered for this seat. */
  watch?: boolean;
  /**
   * What this seat, or with `watch` a spectator, sees of the match, such as
   * the state of an `Observation`. Worked out here when left out.
   */
  view?: Json;
}

/** A match others play in, as one seat's widget shows it. */
export interface SeatWidget {
  /**
   * `sides`, `up`, `winner`, and `scores` count from this seat, which is 0.
   * Pieces keep the game's own `seat`.
   * `note` is the game's own, also once over, and `status` names nobody.
   */
  frame: WidgetFrame;
  /** The seat behind each of `frame.sides`. */
  seats: Seat[];
  /** What is held after this tap. Carry it to the next look. */
  held: number | null;
  /** The move this tap makes. The caller plays it and looks again. */
  move: Move | null;
  /** True when this seat is to move and the widget offers no move. */
  stuck: boolean;
  setup?: WidgetSetup;
}

/** `me` and then the seats after it, keeping `also` among those shown. */
export function sidesFrom(me: Seat, n: number, also: Seat | undefined): Seat[] {
  const all = Array.from({ length: n }, (_, i) => (me + i) % n);
  const shown = all.slice(0, WIDGET_LIMITS.sides);
  if (also !== undefined && !shown.includes(also)) shown[shown.length - 1] = also;
  return shown;
}

/**
 * Shows `match` to seat `me`, or works out what a tap does. Plays no moves and
 * no bots. Throws a `RulesError` when the widget can't show this match.
 */
export async function seatWidget(
  rules: Rules,
  m: Manifest,
  match: Match,
  me: Seat,
  { held, cell, setup = false, watch = false, view }: SeatLook,
): Promise<SeatWidget> {
  const n = match.seats.length;
  if (!rules.widget) throw new RulesError('This game has no widget');
  if (!isInt(me, 0, n - 1)) throw new RulesError('No such seat in this match');
  const seen =
    view !== undefined ? view : await stateSeen(rules, match, watch ? null : me, m.hasView);
  const shown = await rules.widget(match, seen, me, setup, watch);
  const s = watch ? { ...shown, moves: [] } : shown;
  const tapped = tap(s, holding(s, held), cell);
  const now = tapped.move ? null : tapped.held;

  const r = match.result;
  const turn = r ? [] : match.turn;
  const mine = turn.includes(me);
  const up = mine ? me : turn[0];
  // Whoever is left after a forfeit won, even when several are.
  const w = !r || r.coop ? [] : r.forfeit !== undefined ? r.winners : victors(r, n, m.teams);
  const won = r?.coop ? r.coop === 'won' : w.includes(me);
  const winner = w.includes(me) ? me : w[0];
  const seats = sidesFrom(me, n, up ?? winner);
  const stuck = mine && !watch && !s.moves.length;

  const said = r
    ? r.coop
      ? coopVerdict(r, n)
      : won
        ? 'You won!'
        : n === 1
          ? (r.label ?? 'Game over')
          : w.length
            ? 'You lost'
            : "It's a draw"
    : now !== null
      ? 'Choose where to move'
      : mine
        ? 'Your turn'
        : 'Waiting for others';
  const scores = s.scores && seats.map((i) => s.scores![i]);
  const frame: WidgetFrame = {
    ...laid(s, now),
    status: now !== null ? said : [said, s.note, scores?.join(' to ')].filter(Boolean).join(' · '),
    over: !!r,
    won,
    sides: seats.map((i) => s.sides[i]),
  };
  if (up !== undefined) frame.up = seats.indexOf(up);
  if (winner !== undefined) frame.winner = seats.indexOf(winner);
  if (scores) frame.scores = scores;
  if (s.note) frame.note = s.note;
  const out: SeatWidget = { frame, seats, held: now, move: tapped.move, stuck };
  if (setup && shown.setup) out.setup = shown.setup;
  return out;
}

/** Each distinct move a widget offers, however it is tapped. */
export function widgetMoves(s: WidgetShown): Move[] {
  const seen = new Map<string, Move>();
  for (const { move } of s.moves) seen.set(JSON.stringify(move), move);
  return [...seen.values()];
}
