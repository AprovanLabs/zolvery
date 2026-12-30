// The only calls a game view may make to its host.
import type { Json, Move, Outcome } from '../api';
import type { MatchHost } from './host';

export const BRIDGE_NAMESPACE = 'match';
export const BRIDGE_MOVE = 'move';

export type BridgeCall = (
  namespace: string,
  operation: string,
  args: Record<string, unknown>,
) => unknown;

export const encodeMove = ([name, args]: Move): Record<string, unknown> =>
  args === undefined ? { name } : { name, args: args as Json };

/** Host side of the bridge. */
export function bridgeFor(host: MatchHost): BridgeCall {
  return (namespace, operation, { name, args }): Promise<Outcome> | Outcome => {
    if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_MOVE) {
      throw new Error('Unknown call');
    }
    if (typeof name !== 'string') return { ok: false, reason: 'Unknown move' };
    return host.move(args === undefined ? [name] : [name, args]);
  };
}
