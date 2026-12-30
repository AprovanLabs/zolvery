// Direct connections between the players of a casual match.
import type { Move, Seat } from '../api';
import { check, checkMove, isInt, isObject, isText } from '../runtime/check';
import type { LoggedMove, Match } from '../runtime/protocol';

/** Who runs a casual match. Sent only to its players. */
export interface TablePeers {
  /** Changes whenever another device takes over. */
  term: number;
  /** The player whose device runs the match, or null while the server does. */
  host: string | null;
  /** The player in each seat, or null for a bot. */
  seats: (string | null)[];
  /** STUN servers that help devices find each other. */
  ice: string[];
}

export const SIGNAL_LIMITS = { sdp: 12_000, candidate: 600, reason: 200 } as const;

export const isPeerId = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w-]{8,40}$/.test(v);

/** One step of opening a direct connection. `link` names one attempt. */
export type Signal = { link: string } & (
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: string; mid: string | null; index: number | null }
);

/** Reads a signal, or throws. Only data channels are negotiated. */
export function checkSignal(v: unknown): Signal {
  check(isObject(v) && isPeerId(v.link), 'Invalid signal');
  const link: string = v.link;
  if (v.kind === 'offer' || v.kind === 'answer') {
    check(isText(v.sdp, SIGNAL_LIMITS.sdp) && v.sdp.startsWith('v=0'), 'Invalid description');
    const media = (v.sdp as string).split(/\r?\n/).filter((l) => l.startsWith('m='));
    check(
      media.length === 1 && media[0].startsWith('m=application '),
      'Only data channels are allowed',
    );
    return { link, kind: v.kind, sdp: v.sdp };
  }
  check(v.kind === 'ice' && isText(v.candidate, SIGNAL_LIMITS.candidate), 'Invalid signal');
  check(v.candidate.startsWith('candidate:'), 'Invalid candidate');
  const mid = v.mid ?? null;
  const index = v.index ?? null;
  check(mid === null || isText(mid, 40), 'Invalid candidate');
  check(index === null || isInt(index, 0, 8), 'Invalid candidate');
  return { link, kind: 'ice', candidate: v.candidate, mid, index };
}

/** Names the term and the device a request speaks for. */
export interface PeerCall {
  match: string;
  term: number;
  /** The id this device gave when it opened `/api/live?table=<id>&peer=<peer>`. */
  peer: string;
}

/**
 * `POST /api/tables/:id/peer/<call>`
 * - `claim`: the host takes the full match. Answers `PeerClaim`.
 * - `signal`: `{ to, signal }` passes a signal between the host and a player.
 * - `commit`: `{ seat, move, seq, relay? }` hands the server a move the host applied.
 * - `answer`: `{ relay, reason? }` turns down a relayed move, or without a reason says it was already made.
 * - `drop`: the host gives the match up.
 */
export type PeerAction = 'claim' | 'signal' | 'commit' | 'answer' | 'drop';

export interface PeerClaim {
  match: Match;
  /** The latest moves, so the host recognizes retries and late moves. */
  recent: LoggedMove[];
}

export interface PeerCommit extends PeerCall {
  seat: Seat;
  move: Move;
  seq: number;
  relay?: number;
}

/** Sent beside tables on `/api/live` as `{ peer: PeerEvent }`. */
export type PeerEvent =
  | { kind: 'signal'; term: number; from: string; signal: Signal }
  /** A move that reached the server, for the host to apply. */
  | { kind: 'relay'; term: number; id: number; seat: Seat; move: Move; seq: number };

/** Reads the fields every `PeerCall` has, or throws. */
export function checkPeerCall(v: unknown): PeerCall {
  check(isObject(v), 'Expected an object');
  check(isText(v.match, 64) && isInt(v.term, 0, Number.MAX_SAFE_INTEGER), 'Invalid call');
  check(isPeerId(v.peer), 'Invalid call');
  return { match: v.match, term: v.term, peer: v.peer };
}

export function checkCommit(v: Record<string, any>, seats: number) {
  check(isInt(v.seat, 0, seats - 1) && isInt(v.seq, 0, Number.MAX_SAFE_INTEGER), 'Invalid move');
  check(v.relay === undefined || isInt(v.relay, 0, Number.MAX_SAFE_INTEGER), 'Invalid move');
  return {
    seat: v.seat as Seat,
    seq: v.seq as number,
    move: checkMove(v.move),
    relay: v.relay as number | undefined,
  };
}

export function checkAnswer(v: Record<string, any>) {
  check(isInt(v.relay, 0, Number.MAX_SAFE_INTEGER), 'Invalid answer');
  check(v.reason === undefined || isText(v.reason, SIGNAL_LIMITS.reason), 'Invalid answer');
  return { relay: v.relay as number, reason: v.reason as string | undefined };
}
