import type { Json, Move, Observation, Outcome, Result, Seat } from '../api';
import { checkPoint, movedTo, type RunLink, type RunPoint } from '../realtime/link';
import { checkTape, replayTape, startOf, type Tape } from '../realtime/tape';
import { prepareTurn, stateSeen } from './ahead';
import { checkMove } from './check';
import { isVersus } from './manifest';
import { type BotDelay, botWait } from './prefer';
import { CARRY_ON, type LoggedMove, type Manifest, type Match, type MatchConfig } from './protocol';
import { type Rules, replayMoves } from './rules';
import { teamOf } from './teams';

/**
 * One match as a device sees it. Local play, live matches, and tables all
 * implement this, and the UI talks only to it.
 */
export interface MatchHost {
  /** Names a match that outlives this page, so unsent drafts can be kept for it. */
  id?: string;
  /** The latest observation. The same object until something changes. */
  get(): Observation;
  subscribe(listener: () => void): () => void;
  /** Sends a move for the seat this device acts for. */
  move(move: Move): Promise<Outcome>;
  /** Present for real-time matches. */
  run?: RunHost;
  close(): void;
}

/** How a device that simulates a real-time match reports to its host. */
export interface RunHost {
  /** Marks the run as started. */
  begin(): Promise<void>;
  /** Hands in a finished run. A refusal may be retried with the same tape. */
  finish(tape: Tape, marks?: string[]): Promise<Outcome>;
  /** Takes the end of a casual match for several seats, as the device played it. */
  end?(at: RunPoint): Promise<Outcome>;
  /** Present when a match for several seats is played across devices. */
  link?: RunLink;
  /** Hears why a sample run failed. */
  fail?(why: string): void;
}

export interface LocalHost extends MatchHost {
  readonly match: Match;
  readonly log: readonly LoggedMove[];
  /** Present when created with `history`. */
  readonly history?: History;
}

/** Lets a maker step through the moves of a local match. */
export interface History {
  /** Moves applied so far. */
  readonly at: number;
  /** Moves recorded, including those ahead of `at`. */
  readonly length: number;
  /** True while bots wait because the match was rewound. */
  readonly paused: boolean;
  /** Goes to the state after `at` moves and pauses bots. */
  seek(at: number): Promise<void>;
  /** Lets bots play again. */
  resume(): void;
}

export interface LocalOptions {
  /** Pause before each bot move. */
  botDelayMs?: BotDelay;
  /** Called when the rules themselves fail. */
  onError?: (error: Error) => void;
  /** Keeps every state so the match can be rewound. */
  history?: boolean;
  /** Moves to play again before the first observation. Stops at the first that fails. */
  replay?: readonly LoggedMove[];
  /**
   * Lets one person play every seat even when the game hides information.
   * Only for makers and reviewers trying a game out.
   */
  everySeat?: boolean;
}

/** What players are told when the rules themselves fail. */
export const RULES_FAILED = 'Something went wrong in this game';

/** Builds what one device may see of a match. `state` supplies a view already worked out. */
export async function observe(
  rules: Rules,
  match: Match,
  me: Seat | null,
  local: readonly Seat[],
  state: Json | Promise<Json> = rules.call('view', { match, seat: me }),
): Promise<Observation> {
  return {
    state: await state,
    me,
    seats: match.seats.map((s, seat) => ({
      seat,
      name: s.name,
      bot: s.bot !== null,
      local: local.includes(seat),
    })),
    turn: match.turn,
    result: match.result,
    settings: match.settings,
    ...(match.group ? { group: match.group } : {}),
    ...(match.hold ? { hold: match.hold } : {}),
    day: match.day,
    daily: match.daily === true,
    seq: match.seq,
  };
}

/**
 * Ends a match because `seat` gave up. The other seats win, or the other
 * teams, or nobody in a cooperative game.
 */
export function forfeit(
  match: Match,
  seat: Seat,
  { teams, coop }: Partial<Pick<Manifest, 'teams' | 'coop'>> = {},
): Match {
  const n = teams?.length;
  const lost = (i: Seat) => (n ? teamOf(i, n) === teamOf(seat, n) : i === seat);
  const result: Result = coop
    ? { winners: [], coop: 'lost', forfeit: seat }
    : { winners: match.seats.flatMap((_, i) => (lost(i) ? [] : [i])), forfeit: seat };
  return { ...match, turn: [], result, seq: match.seq + 1 };
}

/** Plays every pending bot move. Shared by local and server hosts. */
export async function playBot(
  rules: Rules,
  match: Match,
): Promise<{ match: Match; played: LoggedMove } | null> {
  const seat = match.turn.find((s) => match.seats[s].bot);
  if (seat === undefined) return null;
  const move = await rules.call('bot', { match, seat });
  if (!move) return null;
  const step = await rules.call('move', { match, seat, move });
  if (!step.ok) throw new Error(`The bot made an illegal move: ${step.reason}`);
  return { match: step.match, played: { seat, move } };
}

/** Bot moves played in a row since a person last moved. */
function streak(match: Match, log: readonly LoggedMove[]) {
  let n = 0;
  while (n < log.length && n < 100 && match.seats[log[log.length - 1 - n].seat]?.bot) n++;
  return n;
}

/** Most bot moves played in one go. */
export const BOT_MOVES = 50;

/** Whether only bots may act in an unfinished match. */
export const botsAlone = (match: Match) =>
  !match.result && match.turn.length > 0 && match.turn.every((s) => !!match.seats[s].bot);

/** Whether a run of `played` bot moves stopped at the limit with only bots left to act. */
export const botsOwe = (match: Match, played: number, most = BOT_MOVES) =>
  played >= most && botsAlone(match);

/**
 * Plays the bot moves that follow a person's move, the same way on the server
 * and on a device that runs a shared match. `each` hears every step. When
 * `botsOwe` holds afterwards, the server plays the rest in later runs. The
 * wrapper in `ahead.ts` follows the same order.
 */
export async function playBots(
  rules: Rules,
  match: Match,
  each?: (match: Match, played: LoggedMove) => void,
  most = BOT_MOVES,
): Promise<Match> {
  // Without turns every seat may always act, so a bot that could go on
  // beside others answers once.
  const answered = new Set<Seat>();
  if (most > 0 && !match.result) rules = await prepareTurn(rules, { match, bots: most });
  for (let i = 0; i < most && !match.result; i++) {
    if (match.turn.length < 2 || match.turn.every((s) => answered.has(s))) answered.clear();
    const turn = match.turn.filter((s) => !answered.has(s));
    const r = await playBot(rules, { ...match, turn });
    if (!r) break;
    match = r.match;
    each?.(match, r.played);
    if (match.turn.length > 1 && match.turn.includes(r.played.seat)) answered.add(r.played.seat);
  }
  return match;
}

const CARRIED_ON = JSON.stringify([CARRY_ON]);

/**
 * Judges a move made from an earlier `seq`. `since` holds the moves played
 * from there on, as JSON. `again` repeats a move already applied, and `late`
 * may still apply because only other seats moved meanwhile, each once, and
 * none of them carried on without this one.
 */
export function lateMove(
  match: Match,
  seat: Seat,
  move: Move,
  seq: number,
  since: { seat: Seat; move: string }[],
): 'again' | 'late' | 'stale' {
  const others = new Set<Seat>();
  for (const p of since) {
    if (p.seat === seat) return p.move === JSON.stringify(move) ? 'again' : 'stale';
    if (p.move === CARRIED_ON) return 'stale';
    if (others.has(p.seat)) break;
    others.add(p.seat);
  }
  const gap = match.seq - seq;
  return gap > 0 && others.size === gap && match.turn.includes(seat) ? 'late' : 'stale';
}

/** A match played entirely on this device. Never ranked. */
export async function createLocalHost(
  rules: Rules,
  manifest: Manifest,
  config: MatchConfig,
  { botDelayMs, onError, history = false, replay = [], everySeat = false }: LocalOptions = {},
): Promise<LocalHost> {
  const many = isVersus(manifest);
  // One person plays a real-time match on one device, so bots take the other seats.
  if (many) {
    const first = config.seats.findIndex((s) => !s.bot);
    config = {
      ...config,
      seats: config.seats.map((s, i) => (s.bot || i === first ? s : { ...s, bot: 'medium' })),
    };
  }
  const local = config.seats.flatMap((s, i) => (s.bot ? [] : [i]));
  if (local.length > 1 && !manifest.shared && !everySeat) {
    throw new Error('This game hides information, so it needs one person per device');
  }
  // Local play has its own seed, so it is never the day's shared match.
  const begin = { ...config, daily: config.daily ?? false };
  let me: Seat | null = local[0] ?? null;
  /** Asks for the view `look` will want. */
  const viewing = () =>
    manifest.hasView === false
      ? {}
      : { seats: local.length ? local : [null], ...(everySeat ? {} : { one: me }) };
  let ready = await prepareTurn(rules, { start: begin, ...(replay.length ? {} : viewing()) });
  let match = await ready.call('start', begin);
  const log: LoggedMove[] = [];
  const listeners = new Set<() => void>();
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const past: Match[] = [match];
  const ahead: LoggedMove[] = [];
  let paused = false;

  let rest = replay;
  if (rules.replay && !history && replay.length > 1) {
    // A run that fails is played again one move at a time, up to the move that fails.
    const out = await replayMoves(rules, match, replay).catch(() => null);
    if (out) {
      match = out.match;
      log.push(...replay.slice(0, out.played));
      rest = [];
    }
  }
  for (const played of rest) {
    const step = await rules.call('move', { match, ...played }).catch(() => null);
    if (!step?.ok) break;
    match = step.match;
    log.push(played);
    if (history) past.push(match);
  }

  const look = () => {
    const able = match.turn.filter((s) => local.includes(s));
    const last = log.at(-1)?.seat;
    // When several seats may act at once, each gets a turn on the one device.
    const next =
      everySeat && last !== undefined && able.length > 1
        ? (able.find((s) => s > last) ?? able[0])
        : able[0];
    me = next ?? me;
    const seen = observe(rules, match, me, local, stateSeen(ready, match, me, manifest.hasView));
    if (!manifest.realtime || match.result || (me === null && !many)) return seen;
    const run = startOf(match);
    return seen.then((o) => ({ ...o, run }));
  };
  let seen = await look();

  // One change at a time, so moves and bot turns never interleave.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };

  const commit = async (next: Match, played?: LoggedMove) => {
    if (closed) return;
    match = next;
    if (played) log.push(played);
    if (history && played) {
      past.length = log.length;
      past.push(next);
      ahead.length = 0;
      paused = false;
    }
    seen = await look();
    if (closed) return;
    for (const l of listeners) l();
    schedule();
  };

  const schedule = () => {
    clearTimeout(timer);
    if (closed || paused || !match.turn.some((s) => match.seats[s].bot)) return;
    timer = setTimeout(
      () => {
        serial(async () => {
          if (closed || paused) return;
          ready = await prepareTurn(rules, { match, bots: 1, ...viewing() });
          const r = await playBot(ready, match);
          if (r) await commit(r.match, r.played);
        }).catch((e) => !closed && onError?.(e));
      },
      botWait(botDelayMs, match.turn.length > 1, streak(match, log) + 1),
    );
  };
  schedule();

  return {
    get match() {
      return match;
    },
    log,
    history: history
      ? {
          get at() {
            return log.length;
          },
          get length() {
            return log.length + ahead.length;
          },
          get paused() {
            return paused;
          },
          seek: (at) =>
            serial(async () => {
              const all = [...log, ...ahead];
              const to = Math.max(0, Math.min(all.length, at));
              if (closed || to === log.length) return;
              const before = me;
              me = local[0] ?? null;
              for (const m of all.slice(0, to)) if (local.includes(m.seat)) me = m.seat;
              const now = match;
              match = past[to];
              try {
                seen = await look();
              } catch (e) {
                match = now;
                me = before;
                throw e;
              }
              log.splice(0, log.length, ...all.slice(0, to));
              ahead.splice(0, ahead.length, ...all.slice(to));
              paused = true;
              clearTimeout(timer);
              if (!closed) for (const l of listeners) l();
            }),
          resume() {
            paused = false;
            seen = { ...seen };
            for (const l of listeners) l();
            schedule();
          },
        }
      : undefined,
    get: () => seen,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    move: (move) =>
      serial(async (): Promise<Outcome> => {
        if (closed || me === null) return { ok: false, reason: 'You are not playing' };
        let checked: Move;
        try {
          checked = checkMove(move);
        } catch (e) {
          return { ok: false, reason: (e as Error).message };
        }
        try {
          ready = await prepareTurn(rules, {
            match,
            move: { seat: me, move: checked },
            ...viewing(),
          });
          const step = await ready.call('move', { match, seat: me, move: checked });
          if (!step.ok) return step;
          await commit(step.match, { seat: me, move: checked });
          return { ok: true };
        } catch (e) {
          onError?.(e as Error);
          return { ok: false, reason: RULES_FAILED };
        }
      }),
    ...(manifest.realtime && {
      run: {
        begin: async () => {},
        ...(many && {
          end: (at: RunPoint) =>
            serial(async (): Promise<Outcome> => {
              if (closed) return { ok: false, reason: 'You are not playing' };
              if (match.result) return { ok: true };
              try {
                const end = checkPoint(at, match.seats.length, manifest.realtime!.maxSteps);
                if (!end.result) return { ok: false, reason: "This game isn't over" };
                await commit(movedTo(match, end));
                return { ok: true };
              } catch (e) {
                onError?.(e as Error);
                return { ok: false, reason: RULES_FAILED };
              }
            }),
        }),
        finish: (tape: Tape) =>
          serial(async (): Promise<Outcome> => {
            if (closed || me === null) return { ok: false, reason: 'You are not playing' };
            if (many) return { ok: false, reason: 'This game is played another way' };
            if (match.result) return { ok: true };
            try {
              const next = await replayTape(rules, match, checkTape(tape));
              if (!next.result) return { ok: false, reason: "This run isn't over" };
              await commit(next);
              return { ok: true };
            } catch (e) {
              onError?.(e as Error);
              return { ok: false, reason: RULES_FAILED };
            }
          }),
      },
    }),
    close() {
      closed = true;
      clearTimeout(timer);
      listeners.clear();
    },
  };
}

/** Whether a device can run this game by itself. Games fed private daily content can't. */
export const playsLocally = (m: Manifest) => !m.daily || m.daily.generated || !!m.daily.optional;
