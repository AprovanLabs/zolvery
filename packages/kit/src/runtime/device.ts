// A casual match that players' devices run with no referee. The hosting
// device picks the seed and starts the match. In games that hide nothing,
// every other device replays the moves and checks them.
import type { Move, Result, Seat, Settings } from '../api';
import { movedTo, type RunPoint } from '../realtime/link';
import { REPLAY } from '../realtime/tape';
import { isSeed, type Seed } from './chance';
import { check, checkMove, checkResult, checkSeats, copy, isInt, isObject } from './check';
import {
  checkLog,
  createPeerHost,
  PEER_LIMITS,
  type PeerHostOptions,
  type PeerView,
  type ToGuest,
} from './peer';
import type { LoggedMove, Manifest, Match, MatchSeat } from './protocol';
import { type Rules, replayMoves } from './rules';
import { newSeed } from './seed';

/** What the platform fixes about a match devices run. The host adds the seed. */
export interface DeviceSetup {
  day: string;
  seats: MatchSeat[];
  settings: Settings;
}

/** A match as a device keeps it to carry on later. */
export interface Saved {
  match: Match;
  /** Every move when devices check them; otherwise only the latest. */
  log: LoggedMove[];
}

/** Where a match stands, as its host tells the platform. */
export interface DeviceReport {
  seq: number;
  turn: Seat[];
  /** The seat of the last person to move. */
  mover: Seat | null;
  result: Result | null;
}

/** Whether every device checks the moves of a match of this game. Real-time matches have none. */
export const checksMoves = (m: Pick<Manifest, 'hasView'> & Partial<Pick<Manifest, 'realtime'>>) =>
  m.hasView === false && !m.realtime;

export function checkReport(v: unknown, seats: number): DeviceReport {
  check(isObject(v) && isInt(v.seq, 0, PEER_LIMITS.moves), 'Invalid report');
  const result = checkResult(v.result, seats);
  check(v.mover == null || isInt(v.mover, 0, seats - 1), 'Invalid report');
  return {
    seq: v.seq,
    turn: result ? [] : checkSeats(v.turn, seats, 'turn'),
    mover: v.mover ?? null,
    result,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether two results agree. */
export const sameResult = (a: Result | null | undefined, b: Result | null | undefined) =>
  !!a &&
  !!b &&
  a.label === b.label &&
  a.coop === b.coop &&
  same([...a.winners].sort(), [...b.winners].sort());

/** A short fingerprint of where a match stands. */
export function digestOf(m: Match): string {
  const text = JSON.stringify([m.seq, m.cursor, m.turn, m.result, m.state]);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const begin = (rules: Rules, setup: DeviceSetup, seed: Seed) =>
  rules.call('start', { ...setup, seed, daily: false });

/** Thrown when the host's account of a match doesn't hold up. */
export class Mismatch extends Error {}
const agree = (ok: unknown, why: string) => {
  if (!ok) throw new Mismatch(why);
};

async function replay(rules: Rules, from: Match, moves: readonly LoggedMove[]) {
  // Trouble on this device says nothing about the moves, so it passes through.
  const out = await replayMoves(rules, from, moves);
  if (out.refused !== undefined) throw new Mismatch(`Illegal move: ${out.refused}`);
  return out.match;
}

/** Whether a copy this device played itself leads into `log` of the match with `seed`. */
const leadsTo = (own: Saved | null | undefined, seed: Seed, log: readonly LoggedMove[]) =>
  !!own &&
  own.match.seed === seed &&
  own.log.length === own.match.seq &&
  own.log.length <= log.length &&
  own.log.every((p, i) => same(p, log[i]));

/** Reads a kept match, taking what the platform fixed from `setup`. Throws when unusable. */
export function readSaved(v: unknown, setup: DeviceSetup): Saved {
  check(isObject(v) && isObject(v.match), 'Nothing saved');
  const n = setup.seats.length;
  const m =
    v.match.state === undefined && Array.isArray(v.log)
      ? { ...v.match, day: setup.day, seq: v.log.length, cursor: 0, state: null, turn: [] }
      : v.match;
  check(isSeed(m.seed) && m.day === setup.day, 'Another match');
  check(
    isInt(m.seq, 0, PEER_LIMITS.moves) && isInt(m.cursor, 0, Number.MAX_SAFE_INTEGER),
    'Invalid save',
  );
  const result = checkResult(m.result, n);
  return {
    match: {
      seed: m.seed,
      cursor: m.cursor,
      day: setup.day,
      seats: setup.seats,
      settings: isObject(m.settings) ? copy<Settings>(m.settings, 'Settings') : setup.settings,
      daily: false,
      content: copy(m.content ?? null, 'Content'),
      state: copy(m.state, 'State'),
      turn: result ? [] : checkSeats(m.turn, n, 'turn'),
      result,
      seq: m.seq,
      step: isInt(m.step, 0, REPLAY.steps) ? m.step : 0,
    },
    log: checkLog(v.log, n, PEER_LIMITS.moves),
  };
}

/** A kept match as text. Checked matches need only their seed and moves. */
export const packSaved = (s: Saved, checked: boolean) =>
  JSON.stringify(checked ? { match: { seed: s.match.seed }, log: s.log } : s);

/**
 * Picks where a host carries on: the furthest usable copy, or a new match
 * with a seed of its own. With `checked`, copies are rebuilt from their
 * moves, except `own`, which this device played itself.
 */
export async function resumeMatch(
  rules: Rules,
  setup: DeviceSetup,
  copies: unknown[],
  checked: boolean,
  own?: unknown,
): Promise<Saved> {
  const usable: Saved[] = [];
  let mine: Saved | null = null;
  try {
    if (own) {
      mine = readSaved(own, setup);
      usable.push(mine);
    }
  } catch {}
  for (const c of copies) {
    try {
      if (c) usable.push(readSaved(typeof c === 'string' ? JSON.parse(c) : c, setup));
    } catch {}
  }
  usable.sort((a, b) => b.match.seq - a.match.seq || b.match.step - a.match.step);
  for (const s of usable) {
    if (!checked) return s;
    if (s.log.length !== s.match.seq) continue;
    try {
      const from = leadsTo(mine, s.match.seed, s.log)
        ? mine!
        : { match: await begin(rules, setup, s.match.seed), log: [] };
      return {
        match: await replay(rules, from.match, s.log.slice(from.log.length)),
        log: s.log,
      };
    } catch (e) {
      if (!(e instanceof Mismatch)) throw e;
    }
  }
  return { match: await begin(rules, setup, newSeed()), log: [] };
}

/** The message that carries one view. */
export const viewMessage = (v: PeerView): ToGuest =>
  v.result ? { t: 'end', ...v, result: v.result } : { t: 'view', ...v };

export interface DeviceHostOptions
  extends Pick<PeerHostOptions, 'rules' | 'audience' | 'fail' | 'botDelayMs'> {
  show(seat: Seat, view: PeerView): void;
  saved: Saved;
  /** Whether other devices check moves. They then get moves in place of views. */
  checked: boolean;
  /** The seat of this device. */
  me: Seat;
  send(seat: Seat, m: ToGuest): void;
  /** Hears each change before anyone sees it. */
  changed(saved: Saved, report: DeviceReport): void;
  /** Hears that this device has shown the end, after any bot moves that led to it. */
  ended?(): void;
  /** Whether this is a real-time match, which every device simulates from the seed. */
  live?: boolean;
}

/** Runs a match on this device with no referee. */
export function createDeviceHost(o: DeviceHostOptions) {
  let log = [...o.saved.log];
  let match = o.saved.match;
  let shown = match.seq;
  let over = false;
  const keep = match.seats.length + 1;
  /** The digest after each number of moves this device has passed. */
  const digests = new Map<number, string>([[match.seq, digestOf(match)]]);
  /** How far each checking seat has been told. */
  const told = new Map<Seat, number>();

  const mover = () =>
    o.live ? o.me : (log.findLast((p) => !match.seats[p.seat].bot)?.seat ?? null);
  const tell = (seat: Seat, to: number) => {
    let from = told.get(seat) ?? 0;
    while (from < to) {
      const moves: LoggedMove[] = [];
      let chars = 0;
      while (from + moves.length < to && moves.length < PEER_LIMITS.batch) {
        const p = log[from + moves.length];
        chars += JSON.stringify(p).length;
        if (moves.length && chars > PEER_LIMITS.batchChars) break;
        moves.push(p);
      }
      const end = from + moves.length;
      o.send(seat, { t: 'moves', from, moves, digest: digests.get(end) ?? null });
      from = end;
    }
    told.set(seat, from);
  };

  const host = createPeerHost({
    rules: o.rules,
    match,
    recent: log,
    commit: async () => {},
    fail: o.fail,
    botDelayMs: o.botDelayMs,
    audience: o.audience,
    show(seat, v, m) {
      shown = v.seq;
      if (o.checked && !digests.has(m.seq)) digests.set(m.seq, digestOf(m));
      if (seat === o.me) o.show(seat, v);
      else if (o.checked) tell(seat, v.seq);
      else o.send(seat, viewMessage(v));
      if (v.result && !over) {
        over = true;
        // Once every seat has been sent the end.
        queueMicrotask(() => o.ended?.());
      }
    },
    alone: {
      logs: o.checked,
      moved(next, played) {
        match = next;
        log = [...log, ...played];
        if (!o.checked) log = log.slice(-keep);
        digests.set(next.seq, digestOf(next));
        o.changed(
          { match, log },
          { seq: match.seq, turn: match.turn, mover: mover(), result: match.result },
        );
      },
    },
  });

  return {
    get match() {
      return match;
    },
    move: host.move,
    /** Ends a real-time match. */
    finish: (at: RunPoint) => host.finish(at, match.seq),
    /** Keeps where a real-time match stands, so another host can carry on. */
    mark(at: RunPoint, seq: number, quiet = false) {
      if (!o.live || match.result || at.result || at.step <= match.step) return;
      match = { ...movedTo(match, at), seq: Math.max(match.seq, seq) };
      if (!quiet)
        o.changed({ match, log }, { seq: match.seq, turn: [], mover: mover(), result: null });
    },
    /** Starts play, with any bot moves owed. */
    open: () => host.open(),
    /** Greets a seat that just connected. */
    async join(seat: Seat) {
      if (o.checked && seat !== o.me) {
        told.set(seat, 0);
        o.send(seat, { t: 'start', at: shown, seed: match.seed });
        tell(seat, shown);
        return;
      }
      if (seat !== o.me)
        o.send(
          seat,
          o.live ? { t: 'start', at: host.seq, seed: match.seed } : { t: 'start', at: host.seq },
        );
      await host.sync(seat);
    },
    close: host.close,
  };
}

export interface CheckerOptions {
  rules: Rules;
  setup: DeviceSetup;
  me: Seat;
  /** What this device checked before, if anything. */
  saved?: Saved | null;
  /**
   * Moves before this must match what was checked before. A host that took
   * over from an earlier save may have gone another way since.
   */
  floor?: number;
  /** Moves this device sent, shared across links to one host. */
  asked?: string[];
  /** Hears each checked position once this device has caught up. */
  show(saved: Saved): void;
}

/**
 * Replays a host's moves on another device. `take` rejects with `Mismatch`
 * when they don't hold up.
 */
export function createChecker(o: CheckerOptions) {
  let known: Saved | null = o.saved ?? null;
  let now: Saved | null = null;
  /** Moves heard so far that repeat what this device checked before. */
  let skip: LoggedMove[] | null = null;
  let at = 0;
  let caught = false;
  /** Moves this device asked for and hasn't seen played. */
  const asked = o.asked ?? [];
  let queue: Promise<unknown> = Promise.resolve();
  let broken: unknown = null;

  const arrive = () => {
    if (!now || skip || now.match.seq < at) return;
    caught = true;
    known = now;
    o.show(now);
  };

  async function handle(m: ToGuest) {
    if (m.t === 'start') {
      agree(m.seed, 'No seed');
      agree(!now, 'Started twice');
      // A match keeps the seed it began with, whoever runs it.
      if (known && known.match.seed !== m.seed) {
        agree(o.floor === 0, 'The seed changed');
        known = null;
      }
      at = m.at;
      caught = false;
      const n = known?.log.length ?? 0;
      skip = n > 0 && n === known!.match.seq && n <= at ? [] : null;
      now = skip ? known : { match: await begin(o.rules, o.setup, m.seed!), log: [] };
      arrive();
      return;
    }
    if (m.t === 'view' || m.t === 'end') throw new Mismatch('A view without moves');
    if (m.t !== 'moves') return;
    agree(now, 'Moves before the start');
    if (skip) {
      agree(m.from === skip.length, 'Moves out of order');
      skip.push(...m.moves);
      const had = known!;
      if (skip.length < had.log.length) return;
      const heard = skip;
      skip = null;
      if (!leadsTo(had, had.match.seed, heard))
        now = { match: await begin(o.rules, o.setup, had.match.seed), log: [] };
      return handle({ ...m, from: now!.log.length, moves: heard.slice(now!.log.length) });
    }
    const { match, log } = now!;
    agree(m.from === match.seq, 'Moves out of order');
    for (const [i, p] of m.moves.entries()) {
      const seq = m.from + i;
      // What this device already saw stands, up to where a new host took over.
      const held = !caught && seq < (o.floor ?? Infinity);
      const before = held ? known?.log[seq] : undefined;
      if (before) agree(same(before, p), 'History changed');
      if (caught && p.seat === o.me) {
        const k = asked.indexOf(JSON.stringify(p.move));
        agree(k >= 0, 'A move this device never made');
        asked.splice(0, k + 1);
      }
    }
    const next = await replay(o.rules, match, m.moves);
    agree(m.digest === null || m.digest === digestOf(next), 'The games differ');
    now = { match: next, log: [...log, ...m.moves] };
    arrive();
  }

  return {
    get saved() {
      return known;
    },
    /** Notes a move this device sends. */
    ask(move: Move) {
      asked.push(JSON.stringify(checkMove(move)));
      if (asked.length > 16) asked.shift();
    },
    take(m: ToGuest): Promise<void> {
      const next = queue.then(async () => {
        if (broken) throw broken;
        try {
          await handle(m);
        } catch (e) {
          broken = e;
          throw e;
        }
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

export type Checker = ReturnType<typeof createChecker>;

/** Checks a reported end against the copy of the match behind it. Throws `Mismatch`. */
export async function proveEnd(
  rules: Rules,
  setup: DeviceSetup,
  save: string,
  end: { seq: number; result: Result },
  known: Saved | null,
  floor?: number,
): Promise<Saved> {
  let s: Saved;
  try {
    s = readSaved(JSON.parse(save), setup);
  } catch {
    throw new Mismatch('Unreadable proof');
  }
  agree(s.log.length === end.seq, 'The proof is of another point');
  const checker = createChecker({ rules, setup, me: -1, saved: known, floor, show() {} });
  await checker.take({ t: 'start', at: end.seq, seed: s.match.seed });
  if (s.log.length) await checker.take({ t: 'moves', from: 0, moves: s.log, digest: null });
  const out = checker.saved;
  agree(out?.match.seq === end.seq, 'The proof is of another point');
  agree(out && sameResult(out.match.result, end.result), 'The proof shows another end');
  return out!;
}
