// Direct connections between the players of a casual match.
import type { Move, Result, Seat } from '../api';
import { check, checkPlayed, isInt, isObject, isText } from '../runtime/check';
import type { DeviceReport, DeviceSetup } from '../runtime/device';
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
  /** Present in a match devices run alone. */
  device?: DevicePeers;
}

export interface DevicePeers {
  /** What the match starts from. */
  setup: DeviceSetup;
  /** Whether every device checks the moves. */
  checked: boolean;
  /** Moves in the save the current host was handed. */
  floor: number;
  /** Players who connect only through the server. */
  relayed: string[];
  /** Present in a real-time match between matched players, which only the server relays. */
  matched?: true;
  /** The end the host reported, while the server waits for another device to check it. */
  ending?: DeviceEnd;
}

export interface DeviceEnd {
  seq: number;
  result: Result;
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
 *   In a match devices run alone it carries `report`, where the match stands now.
 * - `drop`: the host gives the match up.
 *
 * In a match devices run alone, `claim` answers `DeviceClaim`, and:
 * - `report`: `DeviceReport` says where the match stands, and how it ended. A
 *   checked match's end comes with `save`, the copy that proves it.
 * - `save`: `{ seq, save }` leaves an opaque copy for another host.
 * - `proof`: another player fetches the copy behind a reported end. Answers `{ save }`.
 * - `confirm`: `DeviceEnd` from another player agrees with the reported end.
 * - `dispute`: another player found that the host's moves don't hold up.
 */
export type PeerAction =
  | 'claim'
  | 'signal'
  | 'commit'
  | 'answer'
  | 'drop'
  | 'report'
  | 'save'
  | 'proof'
  | 'confirm'
  | 'dispute';

export interface DeviceClaim {
  /** The latest copy a host left, unread by the server. */
  save: string | null;
}

export type PeerReport = PeerCall & DeviceReport;

/** Characters of one saved copy. */
export const SAVE_CHARS = 160 * 1024;
/** Bytes of one saved copy as it travels inside a request. */
export const SAVE_BYTES = 240 * 1024;
/** Least time between two saved copies of one match. */
export const SAVE_MS = 10_000;

/**
 * A piece of a message the server forwards between two devices that can't
 * connect. Clients send it as JSON on `/api/live`.
 */
export interface Forward {
  term: number;
  to: string;
  link: string;
  /** A piece from `splitMessage`, or `FORWARD_OPEN` or `FORWARD_CLOSE`. */
  part: string;
}
/**
 * Messages a second the host sends on each forwarded link of a real-time
 * match. Larger matches get more in all, up to about twice as many.
 */
export const relayPace = (links: number) =>
  links <= 1 ? 14 : Math.max(6, Math.min(10, Math.floor(60 / (2 * links))));
/**
 * The same for each guest. Inputs are small, and sending them sooner spares
 * the guest most corrections.
 */
export const relayInputPace = (links: number) => (links <= 3 ? 20 : 15);
/** Messages a second forwarded in all on the links of one real-time match. */
export const relayLoad = (links: number) =>
  Math.max(1, links) * (relayPace(links) + relayInputPace(links));

/** A player asks to open a link, and the host agrees with the same. */
export const FORWARD_OPEN = 'open';
export const FORWARD_CLOSE = 'close';
/** Characters in one forwarded piece. */
export const FORWARD_PART = 6000;

export function checkForward(v: unknown): Forward {
  check(isObject(v) && isInt(v.term, 0, Number.MAX_SAFE_INTEGER), 'Invalid message');
  check(
    isText(v.to, 64) && isPeerId(v.link) && isText(v.part, FORWARD_PART + 1),
    'Invalid message',
  );
  return { term: v.term, to: v.to, link: v.link, part: v.part };
}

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
  /** A move that reached the server, for the host to apply. `CARRY_ON` travels only this way. */
  | { kind: 'relay'; term: number; id: number; seat: Seat; move: Move; seq: number }
  /** A piece of a message another device sent through the server. */
  | { kind: 'forward'; term: number; from: string; link: string; part: string };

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
    move: checkPlayed(v.move),
    relay: v.relay as number | undefined,
  };
}

export function checkAnswer(v: Record<string, any>) {
  check(isInt(v.relay, 0, Number.MAX_SAFE_INTEGER), 'Invalid answer');
  check(v.reason === undefined || isText(v.reason, SIGNAL_LIMITS.reason), 'Invalid answer');
  return { relay: v.relay as number, reason: v.reason as string | undefined };
}
