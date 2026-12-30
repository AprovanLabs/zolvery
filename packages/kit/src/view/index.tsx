// Loaded once per frame. Wraps a game's view and connects it to the host.
import { type ComponentType, useCallback } from 'react';
import type { MoveSender, Observation, Outcome } from '../api';
import { BRIDGE_MOVE, BRIDGE_NAMESPACE, encodeMove } from '../runtime/bridge';
import { MatchContext } from './context';

type Tools = Record<string, Record<string, (args: object) => Promise<unknown>>>;

export function withMatch(View: ComponentType<any>) {
  if (!View) throw new Error('Export a view component as the default export');
  return function MatchView(props: Observation) {
    const move = useCallback(async (name: string, args?: unknown): Promise<Outcome> => {
      const tools = (globalThis as { tools?: Tools }).tools;
      try {
        const call = tools![BRIDGE_NAMESPACE][BRIDGE_MOVE];
        return (await call(encodeMove([name, args]))) as Outcome;
      } catch {
        return { ok: false, reason: 'That move did not go through' };
      }
    }, []) as MoveSender<any>;
    const myTurn = props.me !== null && props.turn.includes(props.me);
    return (
      <MatchContext.Provider value={props}>
        <View {...props} move={move} myTurn={myTurn} />
      </MatchContext.Provider>
    );
  };
}
