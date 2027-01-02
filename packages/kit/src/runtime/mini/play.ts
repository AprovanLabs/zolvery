// Plays a game in mini mode: one person against bots, or any seat of a match.
import type { Json, Move, Seat, Strength } from '../../api';
import type { MiniRoom } from '../../mini';
import { prepareTurn, stateSeen } from '../ahead';
import type { Seed } from '../chance';
import { isInt } from '../check';
import type { Draft } from '../drafts';
import { botsAlone, playBots } from '../host';
import { seatsFor } from '../manifest';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import { coopVerdict, victors } from '../teams';
import { WIDGET_SEAT } from '../widget';
import { voiceDraft } from './answer';
import {
  isDrafting,
  MINI_LIMITS,
  type MiniSetup,
  type MiniShown,
  miniOfWidget,
  VOICE_ONLY_LIMITS,
} from './check';
import type { MiniFrame } from './layout';
import {
  draftIn,
  type MiniHeld,
  mended,
  moved,
  offered,
  offers,
  opened,
  settleMini,
  tapMini,
} from './select';

/** Whether rules can be shown in mini mode, through a mini view or a widget. */
export const hasMiniView = (rules: Rules) => !!(rules.mini || rules.widget);

/** Where a host keeps views between taps. */
export interface MiniMemory {
  get(match: Match, me: Seat, room: MiniRoom, watching: boolean): MiniShown | undefined;
  set(match: Match, me: Seat, room: MiniRoom, watching: boolean, shown: MiniShown): void;
}
// Kept by the function that shows views, which copies made by `prepareTurn` share.
const memories = new WeakMap<object, MiniMemory>();

/** Rules whose remembered views are answered without asking for the state behind them. */
export function rememberMini(rules: Rules, memory: MiniMemory): Rules {
  const out = { ...rules };
  if (rules.mini) out.mini = (...a) => rules.mini!(...a);
  else if (rules.widget) out.widget = (...a) => rules.widget!(...a);
  else return rules;
  memories.set((out.mini ?? out.widget)!, memory);
  return out;
}

/** The state a seat sees, or a way to get it only when it is needed. */
type Seen = Json | (() => Promise<Json>);

/** What seat `me` is shown. A game with only a widget shows its board. */
export async function showMini(
  rules: Rules,
  m: Manifest,
  match: Match,
  me: Seat,
  o: {
    room?: MiniRoom;
    setup?: boolean;
    watching?: boolean;
    view?: Seen;
    draft?: Draft;
    voice?: boolean;
  } = {},
): Promise<MiniShown> {
  if (!hasMiniView(rules)) throw new RulesError('This game has no mini mode');
  const watching = !!o.watching;
  const room = o.room ?? 'square';
  const memory = memories.get((rules.mini ?? rules.widget)!);
  const seen = async (): Promise<Json> =>
    typeof o.view === 'function'
      ? await o.view()
      : o.view !== undefined
        ? o.view
        : await stateSeen(rules, match, watching ? null : me, m.hasView);
  const { draft } = o;
  if (o.voice && rules.mini && !watching)
    return rules.mini(match, await seen(), me, room, !!o.setup, false, voiceDraft(draft));
  // Views with a draft belong to one player, so only those without are remembered.
  const drafted = async (shown: MiniShown, view?: Json) =>
    draft && rules.mini && shown.draft?.name === draft.name && shown.draft.key === draft.key
      ? rules.mini(match, view ?? (await seen()), me, room, !!o.setup, watching, draft)
      : shown;
  const kept = o.setup ? undefined : memory?.get(match, me, room, watching);
  if (kept) return drafted(kept);
  const view = await seen();
  const shown = rules.mini
    ? await rules.mini(match, view, me, room, !!o.setup, watching)
    : miniOfWidget(await rules.widget!(match, view, me, !!o.setup, watching));
  if (!rules.mini && match.daily && !watching) shown.daily = {};
  if (memory) {
    const { setup: _, ...rest } = shown;
    memory.set(match, me, room, watching, rest);
  }
  return drafted(shown, view);
}

/** The name of each seat in a game against computers. */
export const botNames = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    i === WIDGET_SEAT ? 'You' : n > 2 ? `Bot ${i + 1}` : 'Computer',
  );

/** One moment of `match` for seat `me`. */
export function miniFrame(
  m: Manifest,
  match: Match,
  me: Seat,
  shown: MiniShown,
  held: MiniHeld,
  o: { watching?: boolean; still?: boolean } = {},
): MiniFrame {
  const n = match.seats.length;
  const r = match.result;
  const turn = r ? [] : match.turn;
  const w = !r || r.coop ? [] : r.forfeit !== undefined ? r.winners : victors(r, n, m.teams);
  const won = r?.coop ? r.coop === 'won' : w.includes(me);
  const { setup: _, ...kept } = shown;
  const f: MiniFrame = {
    shown: kept,
    held,
    me,
    seats: n,
    turn,
    over: !!r,
    won,
    winners: w,
    stuck: turn.includes(me) && !o.watching && !o.still && !offers(shown),
  };
  if (m.teams?.length) f.teams = m.teams;
  if (m.coop) f.coop = true;
  if (o.watching) f.watching = true;
  if (o.still) f.still = true;
  if (r) {
    const them = w[0];
    const team = m.teams?.length && n > m.teams.length;
    f.verdict = r.coop
      ? coopVerdict(r, n)
      : won
        ? team
          ? 'Your team won'
          : n === 1
            ? (r.label ?? 'You won')
            : 'You won'
        : n === 1
          ? (r.label ?? 'Game over')
          : them === undefined
            ? 'Draw'
            : team
              ? `${m.teams![them % m.teams!.length]} won`
              : match.seats[them].bot
                ? `{${them}} won`
                : 'You lost';
    if (f.verdict.length > 40) f.verdict = won ? 'You won' : 'Game over';
  }
  return f;
}

export interface MiniGame {
  match: Match;
  held: MiniHeld;
}

export interface MiniPlayed {
  game: MiniGame;
  frame: MiniFrame;
  before?: MiniFrame;
  /** How a tap went, when it made no move. */
  feel?: 'select' | 'nope' | 'none';
}

const settle = (rules: Rules, match: Match) =>
  playBots(rules, match, undefined, MINI_LIMITS.botMoves).catch((e) => {
    throw e instanceof Error && e.name === 'Error' ? new RulesError(e.message) : e;
  });

const ahead = (rules: Rules, m: Manifest, plan: Parameters<typeof prepareTurn>[1]) =>
  prepareTurn(rules, {
    ...plan,
    bots: MINI_LIMITS.botMoves,
    ...(m.hasView ? { seats: [WIDGET_SEAT] } : {}),
  });

/** Plays the moves that take no decision, and the bots' answers to them. */
async function onward(rules: Rules, m: Manifest, match: Match, room: MiniRoom, draft?: Draft) {
  let shown = await showMini(rules, m, match, WIDGET_SEAT, { room, draft });
  for (let i = 0; shown.auto && i < MINI_LIMITS.autos; i++) {
    const move = { seat: WIDGET_SEAT, move: shown.auto };
    rules = await ahead(rules, m, { match, move });
    const step = await rules.call('move', { match, ...move });
    if (!step.ok) throw new RulesError(`An automatic move was refused: ${step.reason}`);
    match = await settle(rules, step.match);
    shown = await showMini(rules, m, match, WIDGET_SEAT, { room });
  }
  return { match, shown, rules };
}

/** What a game keeps the same through every match, read from a match with `seed`. */
export async function miniSetup(
  rules: Rules,
  m: Manifest,
  { seed, day }: { seed: Seed; day: string },
): Promise<MiniSetup> {
  const match = await rules.call('start', config(m, seed, day, 2, 'easy'));
  return (await showMini(rules, m, match, WIDGET_SEAT, { setup: true })).setup!;
}

function config(m: Manifest, seed: Seed, day: string, players: number, strength: Strength) {
  const seats = botNames(seatsFor(m, players)).map((name, i) => ({
    name,
    bot: i === WIDGET_SEAT ? null : strength,
  }));
  return { seed, day, seats, daily: false };
}

/** Starts a game against computers. */
export async function startMini(
  rules: Rules,
  m: Manifest,
  {
    seed,
    day,
    strength = 'easy',
    room = 'square',
    setup,
  }: { seed: Seed; day: string; strength?: Strength; room?: MiniRoom; setup?: MiniSetup },
): Promise<MiniPlayed & { setup: MiniSetup }> {
  const known = setup ?? (await miniSetup(rules, m, { seed, day }));
  if (known.voiceOnly) throw new RulesError('This mini view is for voice control only');
  const start = { ...config(m, seed, day, known.players ?? 2, strength), settings: known.settings };
  const ready = await ahead(rules, m, { start });
  const match = await settle(ready, await ready.call('start', start));
  const now = await onward(ready, m, match, room);
  return {
    setup: known,
    game: { match: now.match, held: {} },
    frame: miniFrame(m, now.match, WIDGET_SEAT, now.shown, {}),
  };
}

const same = (a: MiniHeld, b: MiniHeld) => JSON.stringify(a) === JSON.stringify(b);

/** Taps `cell`, makes a move from `describeMini()`, or only looks when it is null. */
export async function playMini(
  rules: Rules,
  m: Manifest,
  game: MiniGame,
  cell: number | Move | null,
  room: MiniRoom = 'square',
): Promise<MiniPlayed> {
  let { match } = game;
  if (botsAlone(match)) match = await settle(await ahead(rules, m, { match }), match);
  const here = await onward(rules, m, match, room, draftIn(game.held));
  match = here.match;
  const { s, held } = settleMini(here.shown, game.held);
  const t = Array.isArray(cell) ? { held, move: cell } : tapMini(s, held, cell);
  if (t.move && isDrafting(t.move)) {
    const next = moved(s, t.held, t.move);
    const raw = await showMini(rules, m, match, WIDGET_SEAT, { room, draft: next.draft });
    const now = settleMini(raw, next);
    return {
      game: { match, held: now.held },
      frame: miniFrame(m, match, WIDGET_SEAT, now.s, now.held),
      feel: 'select',
    };
  }
  if (!t.move) {
    const out: MiniPlayed = {
      game: { match, held: t.held },
      frame: miniFrame(m, match, WIDGET_SEAT, s, t.held),
    };
    if (cell !== null) out.feel = same(held, t.held) ? 'none' : 'select';
    return out;
  }
  const next = moved(s, t.held, t.move);
  const move = { seat: WIDGET_SEAT, move: t.move };
  const ready = await ahead(rules, m, {
    match,
    move,
    ...(m.hasView ? { between: MINI_LIMITS.botMoves } : {}),
  });
  const step = await ready.call('move', { match, ...move });
  if (!step.ok) {
    // What was entered stays, so it can be mended.
    const kept = mended(s, held);
    const frame = miniFrame(m, match, WIDGET_SEAT, s, kept);
    return {
      game: { match, held: kept },
      frame: { ...frame, said: step.reason.slice(0, 140) },
      feel: 'nope',
    };
  }
  const after = await settle(ready, step.match);
  const now = await onward(ready, m, after, room, next.draft);
  const then = next.past || next.draft ? settleMini(now.shown, next) : { s: now.shown, held: next };
  const out: MiniPlayed = {
    game: { match: now.match, held: then.held },
    frame: miniFrame(m, now.match, WIDGET_SEAT, then.s, then.held),
  };
  if (after !== step.match) {
    const between = await showMini(ready, m, step.match, WIDGET_SEAT, { room });
    out.before = miniFrame(m, step.match, WIDGET_SEAT, between, next, { still: true });
    out.before.was = miniFrame(m, match, WIDGET_SEAT, s, held);
  }
  return out;
}

export interface MiniSeatLook {
  held?: unknown;
  cell: number | null;
  room?: MiniRoom;
  setup?: boolean;
  /** Draws what spectators see, without taps. */
  watching?: boolean;
  view?: Seen;
  /** True right after this seat moved, when an automatic move may follow at once. */
  follow?: boolean;
  /** Whether voice control reads the view. */
  voice?: boolean;
}

export interface SeatMini {
  frame: MiniFrame;
  held: MiniHeld;
  /** The move this tap makes, or an automatic one with `follow`. The caller plays it and looks again. */
  move: Move | null;
  /** What to keep of the selection if the rules refuse `move`. */
  mended?: MiniHeld;
  /** How a tap went, when it made no move. */
  feel?: MiniPlayed['feel'];
  stuck: boolean;
  setup?: MiniSetup;
}

/** Shows `match` to seat `me`, or works out what a tap does. Plays nothing. */
export async function seatMini(
  rules: Rules,
  m: Manifest,
  match: Match,
  me: Seat,
  { held, cell, room, setup, watching, view, follow, voice }: MiniSeatLook,
): Promise<SeatMini> {
  if (!isInt(me, 0, match.seats.length - 1)) throw new RulesError('No such seat in this match');
  const draft = watching ? undefined : draftIn(held, voice ? VOICE_ONLY_LIMITS.draft : undefined);
  const raw = await showMini(rules, m, match, me, { room, setup, watching, view, draft, voice });
  const { s, held: was } = settleMini(offered(raw), held);
  const t = follow && raw.auto ? { held: was, move: raw.auto } : tapMini(s, was, cell);
  if (t.move && isDrafting(t.move)) {
    const next = moved(s, was, t.move);
    const again = await showMini(rules, m, match, me, { room, view, draft: next.draft, voice });
    const now = settleMini(offered(again), next);
    const frame = miniFrame(m, match, me, now.s, now.held);
    const out: SeatMini = { frame, held: now.held, move: null, feel: 'select', stuck: frame.stuck };
    if (setup && s.setup) out.setup = s.setup;
    return out;
  }
  if (t.move) t.held = moved(s, t.held, t.move);
  const frame = miniFrame(m, match, me, s, t.held, { watching });
  const out: SeatMini = { frame, held: t.held, move: t.move, stuck: frame.stuck };
  if (t.move && (was.order || was.past || was.draft || opened(s, was))) out.mended = mended(s, was);
  if (cell !== null && !t.move) out.feel = same(was, t.held) ? 'none' : 'select';
  if (setup && s.setup) out.setup = s.setup;
  return out;
}
