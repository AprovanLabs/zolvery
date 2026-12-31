// The only calls a game view may make to its host.
import type { Json, Move, Outcome } from '../api';
import { checkLive, checkPoint, type RunPoint } from '../realtime/link';
import { checkTape, REPLAY, type Tape } from '../realtime/tape';
import { checkMarks } from '../realtime/trace';
import type { MatchHost } from './host';

export const BRIDGE_NAMESPACE = 'match';
export const BRIDGE_MOVE = 'move';
export const BRIDGE_RUN = 'run';

export type BridgeCall = (
  namespace: string,
  operation: string,
  args: Record<string, unknown>,
) => unknown;

export const encodeMove = ([name, args]: Move): Record<string, unknown> =>
  args === undefined ? { name } : { name, args: args as Json };

/** Sends text in parts small enough for a frame, until the host refuses one. */
export async function sendParts(
  call: (args: { at: number; part: string; last: boolean }) => Promise<unknown>,
  text: string,
  size: number = REPLAY.partChars,
) {
  let out: unknown;
  for (let at = 0; at < text.length; at += size) {
    const part = text.slice(at, at + size);
    out = await call({ at, part, last: at + size >= text.length });
    if ((out as Outcome)?.ok !== true) break;
  }
  return out as Outcome;
}

/** Sends a tape in parts small enough for a frame. */
export const sendTape = (call: (args: object) => Promise<unknown>, tape: Tape) =>
  sendParts(call, JSON.stringify(tape));

function runFor(host: MatchHost) {
  let text = '';
  let busy = false;
  return async ({
    begin,
    at,
    part,
    last,
    failed,
    end,
    live,
    term,
  }: Record<string, unknown>): Promise<Outcome> => {
    const run = host.run;
    if (!run) return { ok: false, reason: 'This game takes no inputs' };
    if (live !== undefined) {
      if (!run.link || typeof term !== 'number') return { ok: false, reason: 'Not connected' };
      try {
        run.link.send(term, checkLive(live));
        return { ok: true };
      } catch {
        return { ok: false, reason: 'Invalid message' };
      }
    }
    if (end !== undefined) {
      if (!run.end) return { ok: false, reason: 'This game takes no result' };
      let point: RunPoint;
      try {
        point = checkPoint(end, host.get().seats.length);
      } catch (e) {
        return { ok: false, reason: (e as Error).message };
      }
      return run.end(point);
    }
    if (run.fail && typeof failed === 'string') {
      run.fail(failed.slice(0, 300));
      return { ok: true };
    }
    if (begin === true) {
      await run.begin();
      return { ok: true };
    }
    if (at === 0) text = '';
    if (busy || at !== text.length || typeof part !== 'string' || !part)
      return { ok: false, reason: 'The inputs arrived out of order' };
    if (text.length + part.length > REPLAY.tapeChars + 1024) {
      text = '';
      return { ok: false, reason: 'This run has too many inputs' };
    }
    text += part;
    if (last !== true) return { ok: true };
    let tape: Tape;
    let marks: string[] | undefined;
    try {
      const sent = JSON.parse(text);
      tape = checkTape(sent);
      if (run.fail) marks = checkMarks(sent.marks);
    } catch (e) {
      return { ok: false, reason: (e as Error).message.slice(0, 200) };
    } finally {
      text = '';
    }
    busy = true;
    try {
      return await (marks ? run.finish(tape, marks) : run.finish(tape));
    } finally {
      busy = false;
    }
  };
}

/** Host side of the bridge. */
export function bridgeFor(host: MatchHost): BridgeCall {
  const run = runFor(host);
  return (namespace, operation, args): Promise<Outcome> | Outcome => {
    if (namespace === BRIDGE_NAMESPACE && operation === BRIDGE_RUN) return run(args);
    const { name, args: arg } = args;
    if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_MOVE) {
      throw new Error('Unknown call');
    }
    if (typeof name !== 'string') return { ok: false, reason: 'Unknown move' };
    return host.move(arg === undefined ? [name] : [name, arg]);
  };
}
