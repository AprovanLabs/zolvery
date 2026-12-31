// Loaded once per frame. Wraps a game's view and connects it to the host.
import { type ComponentType, useCallback, useEffect, useState } from 'react';
import type { Game, MoveSender, Observation, Outcome } from '../api';
import { RunContext, RunStatus } from '../realtime';
import { fixedMath } from '../realtime/math';
import { createRun, sendSample } from '../realtime/run';
import { BRIDGE_MOVE, BRIDGE_NAMESPACE, encodeMove } from '../runtime/bridge';
import { PREFER, type Preferences } from '../runtime/prefer';
import { LANDSCAPE } from '../runtime/room';
import { MatchContext } from './context';
import { DataStatus } from './data';
import { receive } from './prefer';
import { hearLandscape } from './room';

type Tools = Record<string, Record<string, (args: object) => Promise<unknown>>>;

const keep = (p: Preferences) => {
  const tools = (globalThis as { tools?: Tools }).tools;
  try {
    tools![BRIDGE_NAMESPACE][PREFER](p).catch(() => undefined);
  } catch {}
};

/** The `Math` real-time games run with. */
export { fixedMath };

/** `game` is given for real-time games, which simulate inside the view. */
export function withMatch(View: ComponentType<any>, game?: Game) {
  if (!View) throw new Error('Export a view component as the default export');
  function SampleView(props: Observation) {
    useEffect(() => {
      void sendSample(game!, props).catch(() => undefined);
    }, []);
    return null;
  }
  function MatchView(given: Observation & { [PREFER]?: Preferences; [LANDSCAPE]?: boolean }) {
    const { [PREFER]: preferred, [LANDSCAPE]: sideways, ...rest } = given;
    const props = rest as Observation;
    receive(preferred, keep);
    hearLandscape(sideways === true);
    const [run] = useState(() => (game?.realtime ? createRun(game, props) : null));
    const result = props.result;
    useEffect(() => {
      if (result) run?.many?.stop(result, props.state);
    }, [run, result]);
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
        {run ? (
          <RunContext.Provider value={run}>
            <View {...props} move={move} myTurn={myTurn} />
            <RunStatus run={run} />
          </RunContext.Provider>
        ) : (
          <View {...props} move={move} myTurn={myTurn} />
        )}
        <DataStatus />
      </MatchContext.Provider>
    );
  }
  if (!game?.realtime) return MatchView;
  return (props: Observation) =>
    props.run?.sample ? <SampleView {...props} /> : <MatchView {...props} />;
}
