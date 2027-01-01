// The checks every game passes before it is published. The build and the server
// both run these.

import type { Strength } from '../api';
import {
  CompileError,
  compileTest,
  type GameSource,
  type KitBuild,
  type PackedGame,
  packGame,
} from '../compile';
import {
  type CheckReport,
  type CheckResult,
  entryOf,
  isTestFile,
  type Problem,
  type TestResult,
} from '../platform/editor';
import { check, isInt, isObject } from '../runtime/check';
import { dayOfKey } from '../runtime/data';
import { sampleGroups } from '../runtime/group';
import type { Manifest, Match } from '../runtime/protocol';
import {
  checkAdvanced,
  type DataFiles,
  type Executor,
  loaderOf,
  type Rules,
  RulesError,
  sandboxRules,
} from '../runtime/rules';
import { splitSummary } from '../runtime/summary';
import { play, type TestOptions } from '../test';
import { type Budget, createMeter, type Meter, type Metered, OutOfTime } from './clock';
import { type ScanOptions, scanGame, Warning } from './scan';

export interface CheckLimits {
  /** Most tests run across all files. */
  tests: number;
  /** Most moves in one self-play. */
  moves: number;
  /** Time the game's own runs may take in tests and self-play together. */
  ms: number;
  /** Wall-clock time for the same, waits included. Past it the executor counts as busy. */
  waitMs?: number;
}

export const CHECK_LIMITS: CheckLimits = { tests: 100, moves: 1000, ms: 20_000 };

/**
 * Sandbox work allowed for one test, the same as for one move. More would
 * outlast the server's time limit for a run and keep live moves waiting.
 */
export const TEST_TICKS = 2000;

/** An extra check another feature adds, such as a cross-engine comparison. */
export interface ExtraCheck {
  id: string;
  title: string;
  /**
   * Returns a detail line, or throws to fail. Return false to skip. `meter`
   * runs rules for these checks and counts their time.
   */
  run(
    game: PackedGame,
    files: GameSource,
    owner: string | undefined,
    meter: Meter,
  ): Promise<string | false | undefined>;
}

export interface CheckOptions {
  /** Runs tests, which get `TEST_TICKS` of work each. */
  testExecutor?: Metered;
  limits?: Partial<CheckLimits>;
  extra?: readonly ExtraCheck[];
  /** Whose game this is, passed to extra checks. */
  owner?: string;
  /** Names the rankings in a manifest that the platform doesn't offer. */
  unknownRankings?: (m: Manifest) => string[];
  /** Largest built frame allowed. */
  frameBytes?: number;
  /** Also runs the stricter checks for review. */
  scan?: ScanOptions;
  /** Called once all compiling is done. */
  compiled?: () => Promise<void>;
  /** The game's data files. See `PackOptions.data`. */
  data?: DataFiles;
}

const kindOf = (e: unknown) => (e as { kind?: string }).kind;
const isBusy = (e: unknown) => kindOf(e) === 'busy';

/** Plain words for a failure from the rules or the sandbox. */
export function explain(e: unknown): string {
  const message = (e as Error)?.message ?? String(e);
  switch (kindOf(e)) {
    case 'budget':
      return 'This ran too long. Look for an endless loop or do less work at once.';
    case 'memory':
      return /recursed/.test(message) ? 'This recursed too deeply.' : 'This used too much memory.';
    case 'engine':
      return /too long/.test(message) ? 'This ran too long.' : message;
  }
  return message.slice(0, 400);
}

/** Turns a compile failure into problems. Other failures are rethrown. */
export function problemsOf(e: unknown, files?: GameSource): Problem[] {
  if (!(e instanceof CompileError)) throw e;
  const entry = files && entryOf(files);
  return e.problems.slice(0, 30).map((p) => {
    const missing = /No matching export in "game:([^"]+)" for import "([^"]+)"/.exec(p.message);
    if (missing && !p.file) {
      const [, file, name] = missing;
      return {
        file,
        message:
          name === 'default'
            ? /^summary\.[jt]s$/.test(file)
              ? `Export defineSummary() as the default export of ${file}`
              : `Export a view component as the default export of ${file}`
            : name === 'widget'
              ? `Export defineWidget() as \`widget\` from ${file}`
              : `Export \`game\` made with defineGame() from ${file}`,
      };
    }
    return p.file || !entry ? p : { ...p, file: entry };
  });
}

// Plays several bot moves inside one sandbox run, which saves reparsing the program.
const BATCH = `;(function (run) {
  return function (match, strength, max) {
    var played = 0;
    var call = function (op, input) {
      var r = run(op, input);
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    try {
      while (played < max && !match.result) {
        var moved = false;
        for (var i = 0; i < match.turn.length && !moved; i++) {
          var seat = match.turn[i];
          var move = call('bot', { match: match, seat: seat, strength: strength });
          if (!move) continue;
          var step = call('move', { match: match, seat: seat, move: move });
          if (!step.ok) throw new Error('The bot made an illegal move: ' + step.reason);
          match = step.match;
          played++;
          moved = true;
        }
        if (!moved) throw new Error('No bot had a move');
      }
      return { match: match, played: played };
    } catch (e) {
      return { error: String(e && e.message || e).slice(0, 300), played: played };
    }
  };
})(globalThis.__run);`;

/** Roughly how long one batch of self-play should take. Live moves wait behind a batch. */
const BATCH_MS = 200;
/** Most moves in one batch. */
const BATCH_MOVES = 64;
/**
 * Self-play starts with hard bots and moves to weaker, cheaper ones once a
 * match has spent this much time. A costly bot still plays the opening moves.
 */
const EASING: [number, Strength][] = [
  [400, 'hard'],
  [1200, 'medium'],
];
const eased = (spent: number): Strength => EASING.find(([until]) => spent < until)?.[1] ?? 'easy';

async function selfPlay(
  executor: Executor,
  program: string,
  start: Match,
  max: number,
  meter: Meter,
  budget: Budget,
  /** Without one, bots ease off as the match grows costly. */
  strength?: Strength,
  /** Hears the match once, after its first few moves. */
  midway?: (m: Match) => Promise<void>,
): Promise<Match> {
  const batch = splitSummary(program).rules + BATCH;
  const opened = meter.now();
  let match = start;
  // Small at first, so a costly bot doesn't waste a full budget.
  let size = 2;
  let ceiling = BATCH_MOVES;
  let calm = 0;
  let level = strength ?? eased(0);
  while (!match.result) {
    if (match.seq >= max) throw new RulesError(`The game did not end in ${max} moves`);
    budget.check('Self-play took too long');
    const began = meter.now();
    const next = strength ?? eased(began - opened);
    if (next !== level) {
      level = next;
      ceiling = BATCH_MOVES;
    }
    const n = Math.min(size, max - match.seq);
    let out: any;
    try {
      out = await executor.run(batch, [match, level, n]);
    } catch (e) {
      if (kindOf(e) === 'budget' && n > 1) {
        // Each overrun wastes a full budget, so later batches stay well below this size.
        size = Math.max(1, Math.floor(n / 4));
        ceiling = Math.max(1, Math.floor(n / 2));
        calm = 0;
        continue;
      }
      throw e;
    }
    if (!isObject(out)) throw new RulesError('The rules gave no answer');
    if (out.error !== undefined)
      throw new RulesError(
        `${String(out.error).slice(0, 300)} (after ${match.seq + (Number(out.played) || 0)} moves)`,
      );
    try {
      check(isInt(out.played, 0, n), 'The rules gave an invalid answer');
    } catch (e) {
      throw new RulesError((e as Error).message);
    }
    const took = Math.max(1, meter.now() - began);
    match = checkAdvanced(match, out.match, out.played);
    if (!out.played && !match.result) throw new RulesError('Self-play made no progress');
    if (midway && !match.result && match.seq - start.seq >= 8) {
      await midway(match);
      midway = undefined;
    }
    if (++calm >= 6) {
      ceiling = Math.min(BATCH_MOVES, ceiling * 2);
      calm = 0;
    }
    // Short batches rarely overrun. Every run pays to load the program, so a
    // batch gets at least that long again to play.
    const load = Math.min(meter.least(), took);
    const each = Math.max(took - load, took / 4) / out.played;
    const fits = Math.max(1, Math.floor(Math.max(BATCH_MS - load, load) / each));
    size = Math.min(ceiling, size * 2, fits);
  }
  return match;
}

/** Whether bots can finish a match of this game unattended. */
export const canSelfPlay = (m: Manifest) =>
  m.hasBot && !m.realtime && (!m.daily || m.daily.generated || !!m.daily.optional);

/** Whether the only way to play needs content the author uploads. */
const needsContent = (m: Manifest) => !!m.daily && !m.daily.generated && !m.daily.optional;
const mode = (m: Manifest) => (m.daily?.optional && !m.daily.generated ? false : undefined);

async function summarize(rules: Rules, match: Match) {
  if (!rules.summarize) return;
  const view = await rules.call('view', { match, seat: null });
  const named = (e: unknown) => {
    if (e instanceof RulesError) throw new RulesError(`summary.ts: ${e.message}`);
    throw e;
  };
  await rules.summarize(match, view).catch(named);
  if (!rules.widget) return;
  const me = match.turn[0] ?? 0;
  const seen = await rules.call('view', { match, seat: me });
  const shown = await rules.widget(match, seen, me, true).catch(named);
  // A sample of the moves on offer, since a board can offer hundreds.
  const step = Math.max(1, Math.ceil(shown.moves.length / 8));
  for (let i = 0; i < shown.moves.length; i += step) {
    const r = await rules.call('move', { match, seat: me, move: shown.moves[i].move });
    if (!r.ok) named(new RulesError(`The widget offers a refused move: ${r.reason}`));
  }
}

/** Lets bots finish one match in the sandbox and returns its length in moves. */
async function autoplay(
  executor: Executor,
  program: string,
  rules: Rules,
  manifest: Manifest,
  { seats, max, meter, budget }: { seats?: number; max: number; meter: Meter; budget: Budget },
): Promise<number> {
  const m = await play(rules, { seats, daily: mode(manifest) });
  const midway = rules.summarize && ((at: Match) => summarize(rules, at));
  const end = await selfPlay(executor, program, m.match, max, meter, budget, undefined, midway);
  await rules.call('entries', { match: end });
  await summarize(rules, end);
  return end.seq;
}

async function startAll(rules: Rules, m: Manifest) {
  const modes = [...new Set([m.seats.min, m.seats.max])].map(
    (seats): TestOptions & { seats: number } => ({ seats, daily: mode(m) }),
  );
  if (m.daily?.optional && m.daily.generated) modes.push({ seats: 1, daily: false });
  if (m.group)
    for (const group of sampleGroups(m.group)) modes.push({ seats: 1, daily: mode(m), group });
  for (const { seats, daily, group } of modes) {
    const t = await play(rules, { seats, daily, group });
    if (t.result) throw new Error('The game is over before anyone moves. Check setup and end.');
    await t.view(null);
    await summarize(rules, t.match);
    // Without a view every seat sees the same state.
    for (let s = 0; s < (m.hasView === false ? 1 : seats); s++) await t.view(s);
    if (m.realtime)
      await t.advance(Array.from({ length: Math.min(30, m.realtime.maxSteps) }, () => []));
  }
}

/** Matches started to try a game's data files. */
const TRIES = 16;

/** Starts matches on several days and with each choice of each setting. */
async function tryData(rules: Rules, m: Manifest, data: DataFiles, budget: Budget) {
  const days = Object.keys(data)
    .map(dayOfKey)
    .filter((d) => d !== null);
  const step = Math.max(1, Math.ceil(days.length / (TRIES / 2)));
  const tries: TestOptions[] = days.filter((_, i) => i % step === 0).map((day) => ({ day }));
  for (let i = 0; i < TRIES / 2; i++) {
    tries.push({ seed: `data${i}`, daily: mode(m) });
    if (m.daily?.optional) tries.push({ seed: `data${i}`, daily: false });
  }
  for (const [id, s] of Object.entries(m.settings))
    if (s.type === 'choice')
      for (const o of s.options) tries.push({ settings: { [id]: o.value }, daily: false });
  for (const t of tries) {
    budget.check('Trying the data took too long');
    const match = await play(rules, t);
    await match.view(0);
  }
  return `${Object.keys(data).length} files`;
}

type Compiled = { file: string; program: string } | { file: string; problems: Problem[] };

async function compileTests(
  files: GameSource,
  kit: KitBuild,
  data?: DataFiles,
): Promise<Compiled[]> {
  const out: Compiled[] = [];
  for (const file of Object.keys(files).filter(isTestFile).sort()) {
    try {
      out.push({ file, program: await compileTest(files, file, kit, data) });
    } catch (e) {
      out.push({ file, problems: problemsOf(e).map((p) => ({ file, ...p })) });
    }
  }
  return out;
}

async function runCompiled(
  list: Compiled[],
  executor: Executor,
  max: number,
  budget: Budget,
  problems: Problem[],
  data?: DataFiles,
): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const late = () => {
    try {
      budget.check('The tests took too long');
      return false;
    } catch (e) {
      if (e instanceof OutOfTime) return true;
      throw e;
    }
  };
  for (const t of list) {
    if ('problems' in t) {
      problems.push(...t.problems);
      results.push({ file: t.file, name: t.file, error: t.problems[0].message });
      continue;
    }
    const fail = (name: string, error: string) => {
      results.push({ file: t.file, name, error });
      problems.push({ file: t.file, message: `${name}: ${error}` });
    };
    if (late()) {
      fail(t.file, 'The tests took too long');
      return results;
    }
    let names: unknown;
    try {
      names = await executor.run(t.program, [null]);
    } catch (e) {
      if (isBusy(e)) throw e;
      fail(t.file, explain(e));
      continue;
    }
    if (!Array.isArray(names)) {
      fail(t.file, 'The tests gave no answer');
      continue;
    }
    for (let i = 0; i < names.length; i++) {
      const name = String(names[i]).slice(0, 200);
      if (results.length >= max) {
        fail(name, `A game can run at most ${max} tests`);
        return results;
      }
      if (late()) {
        fail(name, 'The tests took too long');
        return results;
      }
      try {
        const error = await executor.run(t.program, data ? [i, data] : [i]);
        if (error === null) results.push({ file: t.file, name });
        else fail(name, String(error).slice(0, 400));
      } catch (e) {
        if (isBusy(e)) throw e;
        fail(name, explain(e));
      }
    }
  }
  return results;
}

export interface Checked {
  report: CheckReport;
  /** The built game, when every check passed. */
  game: PackedGame | null;
}

/** Builds a game and runs every publish check. Rejects only when the executor is busy. */
export async function checkGame(
  files: GameSource,
  kit: KitBuild,
  given: Metered,
  o: CheckOptions = {},
): Promise<Checked> {
  const limits = { ...CHECK_LIMITS, ...o.limits };
  const checks: CheckResult[] = [];
  const problems: Problem[] = [];
  let tests: TestResult[] = [];
  const done = (game: PackedGame | null): Checked => {
    const ok = checks.every((c) => c.status !== 'fail');
    return { report: { ok, checks, tests, problems }, game: ok ? game : null };
  };
  const entry = entryOf(files);

  let game: PackedGame;
  let compiled: Compiled[] = [];
  try {
    game = await packGame(files, kit, given, {
      data: o.data,
      compiled: async () => {
        compiled = await compileTests(files, kit, o.data);
        await o.compiled?.();
      },
    });
    if (o.frameBytes && game.frame.html.length > o.frameBytes)
      throw new CompileError([{ message: 'The built game is too large' }]);
  } catch (e) {
    problems.push(...problemsOf(e, files));
    checks.push({ id: 'build', title: 'Builds', status: 'fail', detail: problems[0]?.message });
    return done(null);
  }
  checks.push({ id: 'build', title: 'Builds', status: 'pass' });

  const meter = createMeter(
    given,
    limits.waitMs === undefined ? undefined : limits.waitMs / limits.ms,
  );
  const executor = meter.on();
  const budget = meter.budget(limits.ms);
  const step = async (
    id: string,
    title: string,
    work: () => Promise<string | false | undefined>,
  ) => {
    try {
      const detail = await work();
      checks.push(
        detail === false
          ? { id, title, status: 'skip' }
          : { id, title, status: 'pass', ...(detail ? { detail } : {}) },
      );
      return true;
    } catch (e) {
      if (isBusy(e)) throw e;
      const detail = explain(e);
      if (e instanceof Warning) {
        checks.push({ id, title, status: 'warn', detail });
        return true;
      }
      checks.push({ id, title, status: 'fail', detail });
      problems.push({ message: `${title}: ${detail}`, ...(entry ? { file: entry } : {}) });
      return false;
    }
  };

  const m = game.manifest;
  const data = o.data && Object.keys(o.data).length ? o.data : undefined;
  const loaded = sandboxRules(executor, game.rules, data && loaderOf(data));
  // Building described the game already.
  const rules: Rules = {
    ...loaded,
    call: (op, input) => (op === 'describe' ? Promise.resolve(m as any) : loaded.call(op, input)),
  };

  const started = await step('start', 'Starts', async () => {
    if (needsContent(m)) return false;
    await startAll(rules, m);
    return undefined;
  });

  if (data) await step('data', 'Loads its data', () => tryData(rules, m, data, budget));

  await step('boards', 'Leaderboards', async () => {
    if (!m.boards.length) return false;
    const unknown =
      o.unknownRankings?.(m) ??
      m.boards.map((b) => b.ranking).filter((r) => r !== 'points' && r !== 'votes');
    const bad = m.boards.find((b) => unknown.includes(b.ranking));
    if (bad) throw new Error(`Unknown ranking "${bad.ranking}" in ${bad.id}`);
    return `${m.boards.length} board${m.boards.length === 1 ? '' : 's'}`;
  });

  if (compiled.length) {
    tests = await runCompiled(
      compiled,
      o.testExecutor ? meter.on(o.testExecutor) : executor,
      limits.tests,
      budget,
      problems,
      data,
    );
    const failed = tests.filter((t) => t.error).length;
    checks.push({
      id: 'tests',
      title: 'Tests',
      status: failed ? 'fail' : 'pass',
      detail: failed ? `${failed} of ${tests.length} failed` : `${tests.length} passed`,
    });
  } else checks.push({ id: 'tests', title: 'Tests', status: 'skip', detail: 'No tests' });

  await step('selfplay', 'Bots finish a game', async () => {
    if (!started || !canSelfPlay(m)) return false;
    const opts = { max: limits.moves, meter, budget };
    const moves = await autoplay(executor, game.rules, rules, m, opts);
    if (m.seats.max > m.seats.min)
      await autoplay(executor, game.rules, rules, m, { ...opts, seats: m.seats.max });
    return `${moves} moves`;
  });

  for (const x of o.extra ?? [])
    await step(x.id, x.title, () => x.run(game, files, o.owner, meter));
  if (o.scan && checks.every((c) => c.status !== 'fail'))
    await scanGame(game, executor, o.scan, {
      step,
      budget: meter.budget,
      play: (start, until, strength) =>
        selfPlay(executor, game.rules, start, limits.moves, meter, until, strength),
      kindOf,
      files,
    });
  return done(game);
}
