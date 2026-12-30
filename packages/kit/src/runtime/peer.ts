// A shared match run on one player's device. Other players send it moves and
// receive only their own view. A referee, such as the server, replays each
// move and alone decides how the match ends.
import type { Json, Move, Observation, Outcome, Seat } from '../api';
import { check, checkMove, checkSeats, copy, isInt, isObject, isText } from './check';
import { lateMove, playBots, RULES_FAILED } from './host';
import { LIMITS, type LoggedMove, type Match } from './protocol';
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
} as const;

/** The part of an observation that changes as a match goes on. */
export interface PeerView {
  seq: number;
  turn: Seat[];
  state: Json;
}

/** What a guest sends the device running the match. */
export type ToHost =
  { t: 'move'; id: number; seq: number; move: Move } | { t: 'ping' } | { t: 'pong' };

/** What the device running the match sends a guest. */
export type ToGuest =
  | ({ t: 'view' } & PeerView)
  | { t: 'reply'; id: number; ok: true }
  | { t: 'reply'; id: number; ok: false; reason: string }
  | { t: 'ping' }
  | { t: 'pong' };

const isCount = (v: unknown): v is number => isInt(v, 0, Number.MAX_SAFE_INTEGER);

function parse(text: string): Record<string, any> {
  check(text.length <= PEER_LIMITS.chars, 'Message too large');
  const m = JSON.parse(text);
  check(isObject(m), 'Expected an object');
  return m;
}

const beat = (m: Record<string, any>) =>
  m.t === 'ping' || m.t === 'pong' ? ({ t: m.t } as { t: 'ping' | 'pong' }) : null;

/** Reads a guest's message, or throws. */
export function readToHost(text: string): ToHost {
  check(text.length <= LIMITS.moveBytes + 256, 'Message too large');
  const m = parse(text);
  const b = beat(m);
  if (b) return b;
  check(m.t === 'move' && isCount(m.id) && isCount(m.seq), 'Unknown message');
  return { t: 'move', id: m.id, seq: m.seq, move: checkMove(m.move) };
}

/** Reads the host's message, or throws. */
export function readToGuest(text: string, seats: number): ToGuest {
  const m = parse(text);
  const b = beat(m);
  if (b) return b;
  if (m.t === 'view') {
    check(isCount(m.seq), 'Invalid seq');
    return {
      t: 'view',
      seq: m.seq,
      turn: checkSeats(m.turn, seats, 'turn'),
      state: copy(m.state, 'The view'),
    };
  }
  check(m.t === 'reply' && isCount(m.id), 'Unknown message');
  if (m.ok === true) return { t: 'reply', id: m.id, ok: true };
  check(m.ok === false && isText(m.reason, PEER_LIMITS.reason), 'Invalid reply');
  return { t: 'reply', id: m.id, ok: false, reason: m.reason };
}

/** Splits a message into pieces a data channel carries. */
export function splitMessage(text: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + PEER_LIMITS.part);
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
  show(seat: Seat, view: PeerView): void;
  /** Seats to show views to. */
  audience(): Seat[];
  /** The match can't go on here. */
  fail(error: Error): void;
  /** Pause before each bot move is shown. */
  botDelayMs?: number | (() => number);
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
  const viewFor = async (m: Match, seat: Seat): Promise<PeerView> => ({
    seq: m.seq,
    turn: m.turn,
    state: await o.rules.call('view', { match: m, seat }),
  });
  const reveal = async (m: Match) => {
    const seats = o.audience();
    const views = await Promise.all(seats.map((s) => viewFor(m, s)));
    if (closed) return;
    shown = m;
    seats.forEach((s, i) => {
      o.show(s, views[i]);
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
    const move = checkMove(raw);
    const at = match.seq;
    const late = seq !== at;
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
    if (match.result) return { ok: false, reason: 'This match is over' };
    if (unsent >= PEER_LIMITS.waiting) return { ok: false, reason: 'Slow down a little' };
    try {
      const step = await o.rules.call('move', { match, seat, move });
      if (!step.ok) return { ok: false, reason: late ? MOVED_ON : step.reason || 'Not allowed' };
      const steps = [step.match];
      const played = [entry({ seat, move })];
      match = await playBots(o.rules, step.match, (m, p) => {
        steps.push(m);
        played.push(entry(p));
      });
      recent = [...recent, ...played].slice(-keep);
      // The referee announces the end, so the last move waits for it.
      const last = !!match.result;
      let done = last ? null : commit(seat, move, at, tag);
      done?.catch(() => {});
      const delay = typeof o.botDelayMs === 'function' ? o.botDelayMs() : (o.botDelayMs ?? 450);
      const gap = Math.min(delay, 3000 / steps.length);
      for (const [i, m] of steps.entries()) {
        if (i > 0 && gap > 0) await new Promise((r) => setTimeout(r, gap));
        if (closed) break;
        if (!m.result) await reveal(m);
      }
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
     * has it, passing `tag` along.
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
    /** Sends one seat the current view. */
    sync: (seat: Seat) => viewFor(shown, seat).then((v) => !closed && o.show(seat, v), fail),
    close() {
      closed = true;
    },
  };
}

export type PeerHost = ReturnType<typeof createPeerHost>;
