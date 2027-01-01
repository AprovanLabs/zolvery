// A shared match run on one player's device. Other players send it moves and
// receive only their own view. A referee, such as the server, replays each
// move and alone decides how the match ends. Without a referee (`alone`) the
// device starts and ends the match itself; see `device.ts`.
import type { Json, Move, Observation, Outcome, Result, Seat } from '../api';
import { checkLive, movedTo, type RunPoint } from '../realtime/link';
import { type PreparedRules, prepareTurn, stateSeen, type TurnPlan, thinSteps } from './ahead';
import { isSeed, type Seed } from './chance';
import {
  check,
  checkMove,
  checkPlayed,
  checkResult,
  checkSeats,
  copy,
  isCarryOn,
  isInt,
  isObject,
  isText,
} from './check';
import { BOT_MOVES, botsAlone, botsOwe, lateMove, playBots, RULES_FAILED } from './host';
import { type BotDelay, botWait, runLimit } from './prefer';
import { CARRY_ON, LIMITS, type LoggedMove, type Match } from './protocol';
import type { Rules } from './rules';

export const PEER_LIMITS = {
  /** Characters of one message between devices. */
  chars: LIMITS.stateBytes + 4096,
  /** Characters of one piece of a message on the wire. */
  part: 16 * 1024,
  /** How far ahead of the referee a device may run. */
  ahead: 200,
  /** Moves a device may have waiting. */
  waiting: 8,
  reason: 200,
  /** Moves in one batch sent to devices that check them. */
  batch: 100,
  /** Characters of moves in one such batch. */
  batchChars: 64 * 1024,
  /** Moves, and characters of them, in one match run without a referee. */
  moves: 5000,
  logChars: 80 * 1024,
  /** Bot moves in a row before such a match is given up as endless. */
  botRun: 1000,
} as const;

/** The part of an observation that changes as a match goes on. */
export interface PeerView {
  seq: number;
  turn: Seat[];
  state: Json;
  /** Present on the last view of a match run without a referee. */
  result?: Result;
}

/** Moves from `from` on, with a digest of the match after them when the host has one. */
export interface PeerMoves {
  from: number;
  moves: LoggedMove[];
  digest: string | null;
}

/** Traffic of a real-time match, which the views on either end read. */
export interface PeerLive {
  t: 'live';
  m: Record<string, Json>;
}

/** What a guest sends the device running the match. */
export type ToHost =
  { t: 'move'; id: number; seq: number; move: Move } | PeerLive | { t: 'ping' } | { t: 'pong' };

/**
 * What the device running the match sends a guest. `start`, `moves`, and
 * `end` belong to matches run without a referee.
 */
export type ToGuest =
  | ({ t: 'view' } & PeerView)
  /** Opens a link. `at` is where the match stands, and `seed` lets the guest check it. */
  | { t: 'start'; at: number; seed?: Seed }
  | ({ t: 'moves' } & PeerMoves)
  | ({ t: 'end'; result: Result } & PeerView)
  | { t: 'reply'; id: number; ok: true }
  | { t: 'reply'; id: number; ok: false; reason: string }
  | PeerLive
  | { t: 'ping' }
  | { t: 'pong' };

const isCount = (v: unknown): v is number => isInt(v, 0, Number.MAX_SAFE_INTEGER);

function parse(text: string): Record<string, any> {
  check(text.length <= PEER_LIMITS.chars, 'Message too large');
  const m = JSON.parse(text);
  check(isObject(m), 'Expected an object');
  return m;
}

const beat = (m: Record<string, any>): PeerLive | { t: 'ping' | 'pong' } | null =>
  m.t === 'live'
    ? { t: 'live', m: checkLive(m.m) }
    : m.t === 'ping' || m.t === 'pong'
      ? ({ t: m.t } as { t: 'ping' | 'pong' })
      : null;

/** Reads a guest's message, or throws. */
export function readToHost(text: string): ToHost {
  check(text.length <= LIMITS.moveBytes + 256, 'Message too large');
  const m = parse(text);
  const b = beat(m);
  if (b) return b;
  check(m.t === 'move' && isCount(m.id) && isCount(m.seq), 'Unknown message');
  return { t: 'move', id: m.id, seq: m.seq, move: checkMove(m.move) };
}

/** Reads a list of logged moves, or throws. */
export function checkLog(v: unknown, seats: number, most: number): LoggedMove[] {
  check(Array.isArray(v) && v.length <= most, 'Invalid moves');
  return (v as unknown[]).map((p) => {
    check(isObject(p) && isInt(p.seat, 0, seats - 1), 'Invalid moves');
    return { seat: p.seat as Seat, move: checkPlayed(p.move) };
  });
}

/** Reads the host's message, or throws. */
export function readToGuest(text: string, seats: number): ToGuest {
  const m = parse(text);
  const b = beat(m);
  if (b) return b;
  if (m.t === 'start') {
    check(isInt(m.at, 0, PEER_LIMITS.moves), 'Invalid seq');
    check(m.seed === undefined || isSeed(m.seed), 'Invalid seed');
    return m.seed === undefined ? { t: 'start', at: m.at } : { t: 'start', at: m.at, seed: m.seed };
  }
  if (m.t === 'moves') {
    const moves = checkLog(m.moves, seats, PEER_LIMITS.batch);
    check(moves.length > 0 && isInt(m.from, 0, PEER_LIMITS.moves - moves.length), 'Invalid seq');
    check(m.digest === null || isText(m.digest, 64), 'Invalid digest');
    return { t: 'moves', from: m.from, moves, digest: m.digest };
  }
  if (m.t === 'view' || m.t === 'end') {
    check(isCount(m.seq), 'Invalid seq');
    const v: PeerView = {
      seq: m.seq,
      turn: checkSeats(m.turn, seats, 'turn'),
      state: copy(m.state, 'The view'),
    };
    if (m.t === 'view') return { t: 'view', ...v };
    const result = checkResult(m.result, seats);
    check(result, 'Invalid result');
    return { t: 'end', ...v, turn: [], result };
  }
  check(m.t === 'reply' && isCount(m.id), 'Unknown message');
  if (m.ok === true) return { t: 'reply', id: m.id, ok: true };
  check(m.ok === false && isText(m.reason, PEER_LIMITS.reason), 'Invalid reply');
  return { t: 'reply', id: m.id, ok: false, reason: m.reason };
}

/** Splits a message into pieces a data channel carries. */
export function splitMessage(text: string, size: number = PEER_LIMITS.part): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + size);
    // Keep both halves of a character together.
    const c = text.charCodeAt(end - 1);
    if (end < text.length && c >= 0xd800 && c < 0xdc00) end--;
    out.push((end >= text.length ? '.' : '+') + text.slice(at, end));
    at = end;
  }
  return out;
}

/** Joins pieces again. Returns the whole message once complete, and throws on misuse. */
export function joinMessages(max: number = PEER_LIMITS.chars) {
  let held = '';
  return (piece: unknown): string | null => {
    check(typeof piece === 'string' && piece.length <= PEER_LIMITS.part + 1, 'Invalid piece');
    const p = piece as string;
    check(p[0] === '+' || p[0] === '.', 'Invalid piece');
    held += p.slice(1);
    check(held.length <= max, 'Message too large');
    if (p[0] === '+') return null;
    const whole = held;
    held = '';
    return whole;
  };
}

/** An observation moved on by a peer. Who sits where and how it ends stay the referee's. */
export const withView = (base: Observation, v: PeerView): Observation => ({
  ...base,
  seq: v.seq,
  turn: v.turn,
  state: v.state,
});

export const MOVED_ON = 'The game moved on. Try again.';

export interface PeerHostOptions {
  rules: Rules;
  match: Match;
  /** The latest moves before `match`, oldest first. */
  recent?: LoggedMove[];
  /** Hands a move to the referee. Rejects when the referee disagrees or is out of reach. */
  commit(seat: Seat, move: Move, seq: number, tag?: number): Promise<void>;
  /** Shows a seat its view. */
  show(seat: Seat, view: PeerView, match: Match): void;
  /** Seats to show views to. */
  audience(): Seat[];
  /** The match can't go on here. */
  fail(error: Error): void;
  /** Pause before each bot move is shown. */
  botDelayMs?: BotDelay;
  /**
   * Present when no referee follows the match. This device then plays every
   * bot move, shows the end, and tells `moved` each change before showing it.
   */
  alone?: {
    moved(match: Match, played: LoggedMove[]): void /** Whether every move is kept. */;
    logs?: boolean;
  };
}

/** Runs a shared match on this device for every seat. */
export function createPeerHost(o: PeerHostOptions) {
  let match = o.match;
  /** The state shown now, which trails `match` while bots take their turns. */
  let shown = match;
  let closed = false;
  let queue: Promise<unknown> = Promise.resolve();
  let commits: Promise<unknown> = Promise.resolve();
  let unsent = 0;
  const keep = match.seats.length + 1;
  const entry = (p: LoggedMove) => ({ seat: p.seat, move: JSON.stringify(p.move) });
  /** The latest moves, ending just before `match.seq`. */
  let recent = (o.recent ?? []).slice(-keep).map(entry);

  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  const fail = (e: unknown) => {
    if (closed) return;
    closed = true;
    o.fail(e as Error);
  };
  /** Rules holding what the latest turn worked out ahead. */
  let ready: PreparedRules = o.rules;
  const plan = (from: TurnPlan) =>
    prepareTurn(o.rules, { ...from, bots: BOT_MOVES, seats: o.audience(), between: BOT_MOVES });
  const viewFor = async (m: Match, seat: Seat): Promise<PeerView> => ({
    seq: m.seq,
    turn: m.turn,
    state: await stateSeen(ready, m, seat),
    ...(o.alone && m.result ? { result: m.result } : {}),
  });
  const alone = o.alone;
  const size = (list: readonly LoggedMove[]) =>
    list.reduce((n, p) => n + JSON.stringify(p).length, 0);
  let logged = alone ? size(o.recent ?? []) : 0;

  /** Plays the bot moves owed, keeping each step. */
  async function follow(from: Match, steps: Match[], played: LoggedMove[]) {
    const each = (m: Match, p: LoggedMove) => {
      steps.push(m);
      played.push(p);
    };
    let ran = 0;
    let now = from;
    for (;;) {
      const before = played.length;
      now = await playBots(ready, now, each);
      const n = played.length - before;
      ran += n;
      if (!alone || !botsOwe(now, n, BOT_MOVES)) return now;
      if (ran >= PEER_LIMITS.botRun || now.seq >= PEER_LIMITS.moves)
        throw new Error('Bots played on without end');
    }
  }
  const record = (now: Match, played: LoggedMove[]) => {
    if (!alone) return;
    logged += size(played);
    alone.moved(now, played);
  };
  /** Shows steps one after another. A long run without a referee skips some. */
  async function unfold(all: Match[], wait: boolean) {
    const steps = alone ? thinSteps(all, BOT_MOVES) : all;
    // Moves wait on this, so a run stays well inside the time guests give a reply.
    const most = Math.min(runLimit(o.botDelayMs), 5000) / steps.length;
    for (const [i, m] of steps.entries()) {
      const together = (i > 0 ? steps[i - 1] : shown).turn.length > 1;
      const gap = Math.min(botWait(o.botDelayMs, together, steps.length), most);
      if ((wait || i > 0) && gap > 0) await new Promise((r) => setTimeout(r, gap));
      if (closed) break;
      if (alone || !m.result) await reveal(m);
    }
  }
  const reveal = async (m: Match) => {
    const seats = o.audience();
    const views = await Promise.all(seats.map((s) => viewFor(m, s)));
    if (closed) return;
    shown = m;
    seats.forEach((s, i) => {
      o.show(s, views[i], m);
    });
  };
  const commit = (seat: Seat, move: Move, seq: number, tag?: number) => {
    unsent++;
    const done = commits.then(async () => {
      if (closed) throw new Error('Closed');
      await o.commit(seat, move, seq, tag);
      unsent--;
    });
    commits = done.catch(fail);
    return done;
  };

  async function play(
    seat: Seat,
    raw: Move,
    seq: number,
    tag: number | undefined,
    hold: (done: Promise<unknown>) => void,
  ): Promise<Outcome> {
    if (closed) return { ok: false, reason: MOVED_ON };
    // Only the referee sends the reserved move, and only for the point it saw.
    const past = tag !== undefined && isCarryOn(raw);
    const move: Move = past ? [CARRY_ON] : checkMove(raw);
    const at = match.seq;
    const late = seq !== at;
    if (late && past) return { ok: false, reason: MOVED_ON };
    if (late) {
      const gap = at - seq;
      const since = gap > 0 && gap <= recent.length ? recent.slice(-gap) : [];
      const verdict = lateMove(match, seat, move, seq, since);
      if (verdict === 'again') {
        hold(commits);
        return { ok: true };
      }
      if (verdict === 'stale') return { ok: false, reason: MOVED_ON };
    }
    if (match.result) return { ok: false, reason: 'This game is over' };
    if (unsent >= PEER_LIMITS.waiting) return { ok: false, reason: 'Slow down a little' };
    if (
      alone &&
      (at >= PEER_LIMITS.moves - PEER_LIMITS.botRun - BOT_MOVES ||
        (alone.logs && logged > PEER_LIMITS.logChars))
    )
      return { ok: false, reason: 'This game has gone on too long' };
    try {
      ready = await plan({ match, move: { seat, move } });
      const step = await ready.call('move', { match, seat, move });
      if (!step.ok) return { ok: false, reason: late ? MOVED_ON : step.reason || 'Not allowed' };
      const steps = [step.match];
      const played: LoggedMove[] = [{ seat, move }];
      match = await follow(step.match, steps, played);
      if (alone && closed) return { ok: false, reason: MOVED_ON };
      recent = [...recent, ...played.map(entry)].slice(-keep);
      record(match, played);
      // The referee announces the end, so the last move waits for it.
      const last = !!match.result && !alone;
      let done = last ? null : commit(seat, move, at, tag);
      done?.catch(() => {});
      await unfold(steps, false);
      if (last) {
        done = commit(seat, move, at, tag);
        await done;
      } else hold(done!);
      return { ok: true };
    } catch (e) {
      fail(e);
      return { ok: false, reason: RULES_FAILED };
    }
  }

  return {
    get seq() {
      return match.seq;
    },
    /**
     * Applies a seat's move and shows it at once. Answers once the referee
     * has it, passing `tag` along. Only a move with a `tag`, which the referee
     * relayed, may be `CARRY_ON`.
     */
    async move(seat: Seat, move: Move, seq: number, tag?: number): Promise<Outcome> {
      let held: Promise<unknown> | undefined;
      const r = await serial(() =>
        play(seat, move, seq, tag, (done) => {
          held = done;
        }),
      );
      try {
        await held;
        return r;
      } catch {
        return { ok: false, reason: MOVED_ON };
      }
    },
    /** Without a referee, plays the bot moves owed at the start or after taking over. */
    open: () =>
      serial(async () => {
        if (!alone || closed) return;
        try {
          const steps: Match[] = [];
          const played: LoggedMove[] = [];
          const owed = match.seq === 0 || botsAlone(match);
          if (owed) ready = await plan({ match });
          const now = owed ? await follow(match, steps, played) : match;
          if (closed) return;
          match = now;
          recent = [...recent, ...played.map(entry)].slice(-keep);
          record(now, played);
          await unfold(steps, true);
        } catch (e) {
          fail(e);
        }
      }),
    /** Without a referee, ends a real-time match where this device played it to. */
    finish: (at: RunPoint, seq = match.seq) =>
      serial(async () => {
        if (!alone || closed || match.result || !at.result) return;
        try {
          match = movedTo({ ...match, seq }, at);
          record(match, []);
          await reveal(match);
        } catch (e) {
          fail(e);
        }
      }),
    /** Sends one seat the current view. */
    sync: (seat: Seat) => {
      const m = shown;
      return viewFor(m, seat).then((v) => !closed && o.show(seat, v, m), fail);
    },
    close() {
      closed = true;
    },
  };
}

export type PeerHost = ReturnType<typeof createPeerHost>;
