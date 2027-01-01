// The checks every game passes before it is published. The build and the server
// both run these.

import type { Move, Seat, Settings, SettingValue, Strength } from '../api';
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
import { stateSeen } from '../runtime/ahead';
import { check, isInt, isObject } from '../runtime/check';
import { dayOfKey } from '../runtime/data';
import { sampleGroups } from '../runtime/group';
import { hasTables, seatsFor, tableMinimum } from '../runtime/manifest';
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
import { widgetMoves } from '../runtime/widget';
import { play, type TestOptions } from '../test';
import { type ScanOptions, scanGame, Warning, warn } from './scan';

export interface CheckLimits {
  /** Most tests run across all files. */
  tests: number;
  /** Most moves in one self-play. */
  moves: number;
  /** Wall-clock time for tests and self-play together. */
  ms: number;
}

export const CHECK_LIMITS: CheckLimits = { tests: 100, moves: 1000, ms: 20_000 };

/** Sandbox work allowed for one test, which may play several whole matches. */
export const TEST_TICKS = 20_000;

/** An extra check another feature adds, such as a cross-engine comparison. */
export interface ExtraCheck {
  id: string;
  title: string;
  /** Returns a detail line, or throws to fail. Return false to skip. */
  run(game: PackedGame, files: GameSource, owner?: string): Promise<string | false | undefined>;
}

export interface CheckOptions {
  /** Runs tests, which do more work in one run than a single move. */
  testExecutor?: Executor;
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

class OutOfTime extends Error {}

/** Roughly how long one batch of self-play should take. */
const BATCH_MS = 400;

async function selfPlay(
  executor: Executor,
  program: string,
  start: Match,
  max: number,
  deadline: number,
  strength: Strength = 'hard',
  /** Hears the match once, after its first few moves. */
  midway?: (m: Match) => Promise<void>,
): Promise<Match> {
  const batch = splitSummary(program).rules + BATCH;
  let match = start;
  let size = 16;
  let ceiling = 64;
  let calm = 0;
  while (!match.result) {
    if (match.seq >= max) throw new RulesError(`The game did not end in ${max} moves`);
    if (Date.now() > deadline) throw new OutOfTime('Self-play took too long');
    const n = Math.min(size, max - match.seq, midway ? 9 : size);
    let out: any;
    const began = Date.now();
    try {
      out = await executor.run(batch, [match, strength, n]);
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
    match = checkAdvanced(match, out.match, out.played);
    if (!out.played && !match.result) throw new RulesError('Self-play made no progress');
    if (midway && !match.result) await midway(match);
    midway = undefined;
    if (++calm >= 6) {
      ceiling = Math.min(64, ceiling * 2);
      calm = 0;
    }
    // Time only picks how moves are grouped. Short batches rarely overrun.
    const took = Math.max(1, Date.now() - began);
    const fits = Math.max(1, Math.floor((out.played * BATCH_MS) / took));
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

const named = (e: unknown): never => {
  if (e instanceof RulesError) throw new RulesError(`summary.ts: ${e.message}`);
  throw e;
};

class Refused extends RulesError {}

/** Tries a sample of the moves a widget offers, since there can be hundreds. */
async function tryMoves(rules: Rules, match: Match, seat: Seat, moves: Move[], most: number) {
  const step = Math.max(1, Math.ceil(moves.length / most));
  for (let i = 0; i < moves.length; i += step) {
    const r = await rules.call('move', { match, seat, move: moves[i] });
    if (!r.ok) throw new Refused(`The widget offers seat ${seat} a refused move: ${r.reason}`);
  }
}

async function summarize(rules: Rules, match: Match) {
  if (!rules.summarize) return;
  const view = await rules.call('view', { match, seat: null });
  await rules.summarize(match, view).catch(named);
  if (!rules.widget) return;
  for (let me = 0; me < match.seats.length; me++) {
    const seen = await rules.call('view', { match, seat: me });
    const shown = await rules.widget(match, seen, me, true).catch(named);
    await tryMoves(rules, match, me, widgetMoves(shown), 8).catch(named);
  }
}

/** How much of a widget's play at tables is tried. */
const TABLE_TRIES = { settings: 8, moves: 12, seats: 4, sample: 3 };

/** Each other value of each setting, one at a time. */
function otherSettings(m: Manifest): Settings[] {
  const out: Settings[] = [];
  for (const [id, s] of Object.entries(m.settings)) {
    const values: SettingValue[] =
      s.type === 'choice'
        ? s.options.map((o) => o.value)
        : s.type === 'number'
          ? [s.min, s.max]
          : [!s.default];
    for (const v of new Set(values)) if (v !== s.default) out.push({ [id]: v });
  }
  const step = Math.max(1, Math.ceil(out.length / TABLE_TRIES.settings));
  return out.filter((_, i) => i % step === 0);
}

/** Plays a few moves from every seat through the widget, as people at a table would. */
async function playWidget(rules: Rules, m: Manifest, start: Match, deadline: number) {
  let match = start;
  const n = match.seats.length;
  const tried = new Set<Seat>();
  const look = async (seat: Seat, setup = false) =>
    rules.widget!(match, await stateSeen(rules, match, seat, m.hasView), seat, setup);
  // Seats spread around a large table, and whoever moves first.
  const shown = new Set(match.turn.slice(0, 1));
  const few = Math.min(n, TABLE_TRIES.seats);
  for (let i = 0; i < few; i++) shown.add(Math.floor((i * n) / few));
  for (const seat of shown) await look(seat, true);
  const most = Math.max(TABLE_TRIES.moves, 2 * n);
  for (let i = 0; i < most && !match.result && match.turn.length; i++) {
    if (Date.now() > deadline) throw new OutOfTime('Trying the widget took too long');
    const seat = match.turn.find((s) => !tried.has(s)) ?? match.turn[i % match.turn.length];
    const moves = widgetMoves(await look(seat));
    if (!tried.has(seat)) await tryMoves(rules, match, seat, moves, TABLE_TRIES.sample);
    tried.add(seat);
    // Spread over the moves on offer, the same way each time.
    const move =
      moves[(i * 7 + 3) % Math.max(1, moves.length)] ??
      (m.hasBot ? await rules.call('bot', { match, seat, strength: 'easy' }) : null);
    if (!move) break;
    const r = await rules.call('move', { match, seat, move });
    if (!r.ok)
      throw moves.length
        ? new Refused(`The widget offers seat ${seat} a refused move: ${r.reason}`)
        : new RulesError(`The bot made an illegal move: ${r.reason}`);
    match = r.match;
  }
  for (const seat of shown) await look(seat);
}

/**
 * Plays the widget from every seat of a table and across its settings. The
 * widget may leave out other settings, which then open the full game.
 */
async function tryTables(rules: Rules, m: Manifest, deadline: number) {
  const seats = seatsFor(m, tableMinimum(m));
  const begin = async (settings?: Settings) =>
    (await play(rules, { seats, settings, daily: false })).match;
  const first = await begin();
  await playWidget(rules, m, first, deadline).catch(named);
  const unfit: string[] = [];
  let others = 0;
  for (const settings of otherSettings(m)) {
    const [[id, value]] = Object.entries(settings);
    const said = `${id} = ${value}`;
    // Settings the rules refuse on their own are no fault of the widget.
    const start = await begin(settings).catch((e) => {
      if (e instanceof RulesError) return null;
      throw e;
    });
    if (!start) continue;
    try {
      await playWidget(rules, m, start, deadline);
      others++;
    } catch (e) {
      if (e instanceof OutOfTime) break;
      if (e instanceof Refused) named(new RulesError(`${e.message} (${said})`));
      if (!(e instanceof RulesError)) throw e;
      unfit.push(`${said} (${e.message})`);
    }
  }
  if (unfit.length) warn(`summary.ts: The widget can't show tables with ${unfit.join(', ')}`);
  if (m.hasView)
    await rules.widget!(
      first,
      await rules.call('view', { match: first, seat: null }),
      0,
      false,
      true,
    ).catch((e) => {
      if (!(e instanceof RulesError)) throw e;
      warn(`summary.ts: The widget can't show what spectators see: ${e.message}`);
    });
  return `${seats} seats${others ? `, ${others} other setting${others === 1 ? '' : 's'}` : ''}`;
}

/** Lets bots finish one match in the sandbox and returns its length in moves. */
export async function autoplayInSandbox(
  executor: Executor,
  program: string,
  {
    seats,
    max = CHECK_LIMITS.moves,
    deadline = Infinity,
    data,
  }: { seats?: number; max?: number; deadline?: number; data?: DataFiles } = {},
): Promise<number> {
  const rules = sandboxRules(executor, program, data && loaderOf(data));
  const manifest = await rules.call('describe', {});
  const m = await play(rules, { seats, daily: mode(manifest) });
  const midway = rules.summarize && ((at: Match) => summarize(rules, at));
  const end = await selfPlay(executor, program, m.match, max, deadline, 'hard', midway);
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
    for (let s = 0; s < seats; s++) await t.view(s);
    if (m.realtime)
      await t.advance(Array.from({ length: Math.min(30, m.realtime.maxSteps) }, () => []));
  }
}

/** Matches started to try a game's data files. */
const TRIES = 16;

/** Starts matches on several days and with each choice of each setting. */
async function tryData(rules: Rules, m: Manifest, data: DataFiles, deadline: number) {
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
    if (Date.now() > deadline) throw new OutOfTime('Trying the data took too long');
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
  deadline: number,
  problems: Problem[],
  data?: DataFiles,
): Promise<TestResult[]> {
  const results: TestResult[] = [];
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
    if (Date.now() > deadline) {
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
      if (Date.now() > deadline) {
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
  executor: Executor,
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
    game = await packGame(files, kit, executor, {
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

  const deadline = Date.now() + limits.ms;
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
  const rules = sandboxRules(executor, game.rules, data && loaderOf(data));

  const started = await step('start', 'Starts', async () => {
    if (needsContent(m)) return false;
    await startAll(rules, m);
    return undefined;
  });

  if (data) await step('data', 'Loads its data', () => tryData(rules, m, data, deadline));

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
      o.testExecutor ?? executor,
      limits.tests,
      deadline,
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
    const opts = { max: limits.moves, deadline, data };
    const moves = await autoplayInSandbox(executor, game.rules, opts);
    if (m.seats.max > m.seats.min)
      await autoplayInSandbox(executor, game.rules, { ...opts, seats: m.seats.max });
    return `${moves} moves`;
  });

  if (rules.widget && hasTables(m) && !m.realtime)
    await step('widget', 'Widget plays from every seat', async () => {
      if (!started) return false;
      return tryTables(rules, m, deadline);
    });

  for (const x of o.extra ?? []) await step(x.id, x.title, () => x.run(game, files, o.owner));
  if (o.scan && checks.every((c) => c.status !== 'fail'))
    await scanGame(game, executor, o.scan, {
      step,
      play: (start, until, strength) =>
        selfPlay(executor, game.rules, start, limits.moves, until, strength),
      outOfTime: (e) => e instanceof OutOfTime,
      kindOf,
      files,
    });
  return done(game);
}
