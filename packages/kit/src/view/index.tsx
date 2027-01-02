// Loaded once per frame. Wraps a game's view and connects it to the host.
import { type ComponentType, useCallback, useEffect, useState } from 'react';
import type { Game, MoveSender, Observation, Outcome } from '../api';
import { RunContext, RunStatus } from '../realtime';
import { fixedMath } from '../realtime/math';
import { createRun, sendSample } from '../realtime/run';
import { BRIDGE_MOVE, BRIDGE_NAMESPACE, encodeMove } from '../runtime/bridge';
import { DRAFTS } from '../runtime/drafts';
import { MOVED_ON } from '../runtime/peer';
import { PREFER, type Preferences } from '../runtime/prefer';
import { LANDSCAPE } from '../runtime/room';
import { readWhose, WHOSE } from '../runtime/whose';
import { pending } from '../ui/motion';
import { WhoseAlone } from '../ui/turn';
import { MatchContext, WhoseContext } from './context';
import { DataStatus } from './data';
import { offerRecaps, receiveDrafts } from './drafts';
import { useEnding } from './ending';
import { receive } from './prefer';
import { hearLandscape } from './room';
import { answered, byHand, sound, useMatchSounds } from './sound';

type Tools = Record<string, Record<string, (args: object) => Promise<unknown>>>;

const tell = (operation: string) => (args: object) => {
  const tools = (globalThis as { tools?: Tools }).tools;
  try {
    tools![BRIDGE_NAMESPACE][operation](args).catch(() => undefined);
  } catch {}
};
const keep = tell(PREFER);
const keepDraft = tell(DRAFTS);

export { colorByTeam } from '../ui/base';
export { keepArt } from '../ui/kept';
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
  function MatchView(
    given: Observation & {
      [PREFER]?: Preferences;
      [DRAFTS]?: unknown;
      [LANDSCAPE]?: boolean;
      [WHOSE]?: unknown;
    },
  ) {
    const {
      [PREFER]: preferred,
      [DRAFTS]: drafts,
      [LANDSCAPE]: sideways,
      [WHOSE]: said,
      ...rest
    } = given;
    const props = rest as Observation;
    receive(preferred, keep);
    offerRecaps(keepDraft);
    receiveDrafts(drafts, keepDraft);
    hearLandscape(sideways === true);
    const [run] = useState(() => (game?.realtime ? createRun(game, props) : null));
    useEnding(props);
    const result = props.result;
    useEffect(() => {
      if (result) run?.many?.stop(result, props.state);
    }, [run, result]);
    useMatchSounds(props, pending, !!run);
    const move = useCallback(async (name: string, args?: unknown): Promise<Outcome> => {
      const tools = (globalThis as { tools?: Tools }).tools;
      const asked = byHand();
      answered();
      let out: Outcome;
      try {
        const call = tools![BRIDGE_NAMESPACE][BRIDGE_MOVE];
        out = (await call(encodeMove([name, args]))) as Outcome;
      } catch {
        out = { ok: false, reason: 'That move did not go through' };
      }
      if (asked && out?.ok === false && out.reason !== MOVED_ON) sound('nope');
      return out;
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
          <WhoseContext.Provider value={readWhose(said)}>
            <View {...props} move={move} myTurn={myTurn} />
            {readWhose(said) && <WhoseAlone />}
          </WhoseContext.Provider>
        )}
        <DataStatus />
      </MatchContext.Provider>
    );
  }
  if (!game?.realtime) return MatchView;
  return (props: Observation) =>
    props.run?.sample ? <SampleView {...props} /> : <MatchView {...props} />;
}
