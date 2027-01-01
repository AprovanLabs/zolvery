// The publish check for real-time games: a sample run recorded natively, as on
// a device, must replay to the same state in the sandbox, within budget.
import type { PackedGame } from '../compile';
import type { ExtraCheck } from '../maker/check';
import { type Meter, OutOfTime } from '../maker/clock';
import { isVersus } from '../runtime/manifest';
import type { Match, MatchConfig } from '../runtime/protocol';
import { loaderOf, type Rules, sandboxRules } from '../runtime/rules';
import { VERSUS } from './link';
import { unsteady } from './scan';
import { REPLAY, replayBots, replayTape, sparring, type Tape } from './tape';
import { checkTrace, markOf, type Recorded, sampleConfig } from './trace';

/**
 * Sandbox work allowed. A tick costs roughly 0.2 to 1 ms, and a live replay
 * must end within a few seconds. A simple arcade game needs about 10 per chunk.
 */
export const SAMPLE_BUDGET = {
  /** Most ticks for one chunk. */
  chunk: 200,
  /** Fewest ticks for one chunk, however long the run. */
  least: 100,
  /** Ticks shared among all chunks of a run. */
  total: 3000,
  /** Most time the runs of one sample may take. */
  ms: 8000,
  /**
   * Most ticks for one short chunk of a match for several seats. Devices
   * predict such matches many times over, so each step must stay cheap.
   */
  versus: 600,
};

export type Recorder = (
  game: PackedGame,
  config: MatchConfig,
  owner?: string,
) => Recorded | undefined | Promise<Recorded | undefined>;

const kindOf = (e: unknown) => (e as { kind?: string }).kind;

function explain(e: unknown): never {
  const kind = kindOf(e);
  if (kind === 'busy' || kind === 'engine' || e instanceof Drift) throw e;
  if (kind === 'budget')
    throw new Error(
      'This game is too slow to replay. Do less work in tick() and end(), lower the rate, or shorten maxSteps.',
    );
  if (kind === 'memory') throw new Error('This game uses too much memory to replay.');
  throw new Error(`The sample run failed: ${(e as Error).message}`);
}

class Drift extends Error {}

const drift = (step: number): never => {
  throw new Drift(
    `This game plays out differently on devices and on the server by step ${step}. Keep everything tick() needs in state, as plain data.`,
  );
};

/** Records a sample in the sandbox, one chunk at a time. */
async function recordHere(rules: Rules, start: Match, guard: () => void): Promise<Tape> {
  const tape: Tape = { steps: 0, inputs: [] };
  let m = start;
  while (!m.result) {
    guard();
    const part = await rules.call('sample', { match: m, steps: REPLAY.chunk });
    for (const [at, input] of part.inputs) tape.inputs.push([tape.steps + at, input]);
    tape.steps += part.steps;
    m = await replayTape(rules, m, part);
  }
  return tape;
}

/**
 * `record` supplies the native side. The server never runs a maker's code
 * natively, so there it comes from the maker's device. Without one, the check
 * still requires a sample run to finish within budget.
 */
export function crossCheck(record: Recorder): ExtraCheck {
  return {
    id: 'replay',
    title: 'Replays the same everywhere',
    async run(game, _files, owner, meter: Meter) {
      const { manifest, rules: program } = game;
      if (!manifest.realtime) return false;
      const bad = unsteady(program);
      if (bad) throw new Error(bad);
      const config = sampleConfig(manifest);
      if (!config) return false;
      const executor = meter.on();
      const budget = meter.budget(SAMPLE_BUDGET.ms);
      const guard = () => {
        try {
          budget.check('The sample run took too long');
        } catch (e) {
          if (e instanceof OutOfTime) explain({ kind: 'budget' });
          throw e;
        }
      };

      if (isVersus(manifest)) {
        const rules = sandboxRules(
          { run: (p, a) => executor.run(p, a, { ticks: SAMPLE_BUDGET.versus }) },
          program,
        );
        const start = await sandboxRules(executor, program).call('start', config).catch(explain);
        if (start.result) throw new Error('This game is over before it starts');
        const recorded = await record(game, config, owner);
        if (recorded && 'error' in recorded)
          throw new Error(`The sample run failed on this device: ${recorded.error}`);
        const most = Math.min(VERSUS.sample, manifest.realtime.maxSteps);
        const trace = recorded ? checkTrace(recorded, most) : null;
        let n = 0;
        const end = await replayBots(
          rules,
          start,
          trace?.steps ?? most,
          sparring(start.seats.length),
          VERSUS.chunk,
          (m) => {
            if (trace && markOf(m) !== trace.marks[n++]) drift(m.step);
            guard();
          },
        ).catch(explain);
        if (trace && n !== trace.marks.length) drift(end.step);
        return trace ? `${end.step} steps match` : `${end.step} steps replayed on the server only`;
      }

      const chunks = Math.ceil(manifest.realtime.maxSteps / REPLAY.chunk);
      const B = SAMPLE_BUDGET;
      const ticks = Math.max(B.least, Math.min(B.chunk, Math.floor(B.total / chunks)));
      const rules = sandboxRules({ run: (p, a) => executor.run(p, a, { ticks }) }, program);

      const full = sandboxRules(executor, program, loaderOf(game.data ?? {}));
      const start = await full.call('start', config).catch(explain);
      if (start.result) throw new Error('This game is over before it starts');
      // The other engine can't load data, so it is handed what this one loaded.
      const given = Object.keys(game.data ?? {}).length
        ? { ...config, content: start.content }
        : config;
      const recorded = await record(game, given, owner);
      if (recorded && 'error' in recorded)
        throw new Error(`The sample run failed on this device: ${recorded.error}`);

      let tape: Tape;
      let marks: string[] = [];
      if (recorded) {
        ({ marks, ...tape } = checkTrace(recorded, manifest.realtime.maxSteps));
      } else {
        // Recording also runs `sample`, so it gets the full allowance.
        tape = await recordHere(full, start, guard).catch(explain);
      }

      let n = 0;
      const compare = (m: Match) => {
        if (recorded && markOf(m) !== marks[n++]) drift(m.step);
      };
      const end = await replayTape(rules, start, tape, (m) => {
        compare(m);
        guard();
      }).catch(explain);
      compare(end);
      if (!end.result || (recorded && n !== marks.length)) drift(end.step);
      await full.call('entries', { match: end }).catch(explain);
      return recorded ? `${end.step} steps match` : `${end.step} steps replayed on the server only`;
    },
  };
}
