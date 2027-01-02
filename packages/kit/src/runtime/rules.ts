import type { Game, Json, Seat } from '../api';
import type { Mini, MiniRoom } from '../mini';
import { checkTrace } from '../realtime/trace';
import type { Summarizer, Summary } from '../summary';
import type { Widget } from '../widget';
import { AHEAD, batchAhead, type PreparedRules, type TurnPlan } from './ahead';
import {
  check,
  checkExamples,
  checkMove,
  checkResult,
  checkSeats,
  copy,
  isId,
  isInt,
  isNum,
  isObject,
} from './check';
import { checkWanted, gather, type LoadData } from './data';
import type { Draft } from './drafts';
import { checkEntry, checkEntryGroup, checkJudged, checkSecret } from './entry';
import { checkGroup, isRegroup, joinedAfter } from './group';
import { normalizeManifest } from './manifest';
import { checkMini, createMini, type MiniShown, miniInput, miniOfWidget } from './mini/check';
import {
  LIMITS,
  type LoggedMove,
  type Match,
  type Operation,
  type Operations,
  type Step,
} from './protocol';
import { withSquad } from './squad';
import { createSquadGuest } from './squad-engine';
import { nameSquad } from './squad-names';
import {
  checkSummary,
  createSummary,
  hasMini,
  hasWidget,
  onlyMini,
  splitSummary,
  summaryInput,
} from './summary';
import { checkWidget, createWidget, type WidgetShown, widgetInput } from './widget';

/** The host's handle on one game's rules. */
export interface Rules {
  call<K extends Operation>(op: K, input: Operations[K]['in']): Promise<Operations[K]['out']>;
  /** Plays several moves in one run, when these rules can. See `replayMoves`. */
  replay?(match: Match, moves: readonly LoggedMove[], before?: () => void): Promise<Replayed>;
  /** Works out a turn's calls in one run, when these rules can. See `prepareTurn`. */
  ahead?(plan: TurnPlan): Promise<PreparedRules>;
  /**
   * The game's own summary of a match, when it has one. `view` is what a
   * spectator sees of `match`, and is all of its state the summary reads.
   */
  summarize?(match: Match, view: Json): Promise<Summary | null>;
  /**
   * The game's widget for seat `me`, when it has one. `view` is what that
   * seat sees. `setup` adds what stays the same through every match. With
   * `watch`, `view` is what spectators see and no moves come back.
   */
  widget?(
    match: Match,
    view: Json,
    me: Seat,
    setup?: boolean,
    watch?: boolean,
  ): Promise<WidgetShown>;
  /** The game's mini view for seat `me`, when it has one. As `widget`, for a `room`. */
  mini?(
    match: Match,
    view: Json,
    me: Seat,
    room?: MiniRoom,
    setup?: boolean,
    watching?: boolean,
    draft?: Draft,
  ): Promise<MiniShown>;
  /**
   * The summary and the mini view of what spectators see, for link previews,
   * when the game has a mini view or a widget. `shown` comes with its setup,
   * and is null when the view fails.
   */
  preview?(match: Match, view: Json): Promise<{ summary: Summary | null; shown: MiniShown | null }>;
}

/** How far a replay got. */
export interface Replayed {
  match: Match;
  played: number;
  /** Why the move after those played didn't go through. */
  refused?: string;
}

/** Anything that can run a compiled program. `@aprovan/rules-sandbox` fits. */
export interface Executor {
  /** `limits.ticks` overrides the work budget of this one run. */
  run(
    program: string,
    args: readonly unknown[],
    limits?: { ticks?: number },
  ): unknown | Promise<unknown>;
}

/** A failure of the executor that ran the rules. `kind` says why, such as `budget` or `busy`. */
export class ExecError extends Error {
  readonly kind: string;
  constructor(kind: string, message: string) {
    super(message);
    this.name = 'ExecError';
    this.kind = kind;
  }
}

export class RulesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RulesError';
  }
}

// The engine shares a realm with untrusted rules, so the host rebuilds every
// answer and keeps the fields only the host may decide.
function keep(before: Match, after: any, seq: number, step: number, regrouped = false): Match {
  check(isObject(after), 'The rules returned no match');
  check(isInt(after.cursor, before.cursor, Number.MAX_SAFE_INTEGER), 'Invalid chance cursor');
  const n = before.seats.length;
  const result = checkResult(after.result, n);
  const out: Match = {
    ...before,
    cursor: after.cursor,
    state: copy(after.state, 'State'),
    turn: result ? [] : checkSeats(after.turn, n, 'turn'),
    result,
    seq,
    step,
  };
  if (before.group) {
    if (regrouped) {
      const g = checkGroup(after.group);
      check(
        g.scoring === before.group.scoring && g.teams.join('\n') === before.group.teams.join('\n'),
        'Invalid group',
      );
      check(isObject(after.settings), 'Invalid settings');
      out.settings = { ...before.settings };
      for (const id of Object.keys(before.settings)) {
        const v = after.settings[id];
        check(typeof v === typeof before.settings[id], 'Invalid settings');
        out.settings[id] = v;
      }
      out.group = g;
      out.joined = Math.max(
        joinedAfter(g, before.joined),
        isInt(after.joined, 0, 10_001) ? after.joined : 0,
      );
    }
    if (!result && typeof after.hold === 'string' && after.hold)
      out.hold = after.hold.slice(0, 200);
    else delete out.hold;
  }
  return out;
}

type Guard<K extends Operation> = (out: any, input: Operations[K]['in']) => Operations[K]['out'];

const guards: { [K in Operation]: Guard<K> } = {
  describe: (out) => nameSquad(withSquad(normalizeManifest(out), out.squad)),
  start: (out, c) => {
    check(isObject(out) && isObject(out.settings), 'The rules returned no match');
    const base: Match = {
      seed: c.seed,
      cursor: 0,
      day: c.day,
      seats: c.seats.map((s) => ({ name: s.name, bot: s.bot ?? null })),
      settings: copy(out.settings, 'Settings'),
      daily: out.daily === true,
      content: copy(out.content ?? null, 'Content'),
      state: null,
      turn: [],
      result: null,
      seq: 0,
      step: 0,
    };
    if (out.dealt !== undefined) {
      check(isInt(out.dealt, c.dealt?.length ?? 0, LIMITS.dealt), 'Invalid dealt entries');
      base.dealt = out.dealt;
    }
    if (out.group !== undefined) {
      base.group = checkGroup(out.group);
      base.joined = joinedAfter(base.group);
    }
    return keep(base, out, 0, 0);
  },
  move: (out, { match, move }) => {
    check(isObject(out), 'The rules returned no step');
    if (out.ok === true)
      return {
        ok: true,
        match: keep(match, out.match, match.seq + 1, match.step, isRegroup(move)),
      };
    return { ok: false, reason: String(out.reason ?? 'Not allowed').slice(0, 200) };
  },
  bot: (out) => (out === null ? null : checkMove(out)),
  view: (out) => copy<Json>(out, 'The view'),
  entries: (out, { match }) => {
    check(Array.isArray(out) && out.length <= LIMITS.boards * LIMITS.seats, 'Invalid entries');
    return out.map((e: any) => {
      check(
        isObject(e) && isId(e.board) && isInt(e.seat, 0, match.seats.length - 1),
        'Invalid entry',
      );
      check(!match.seats[e.seat].bot, 'Bots have no entries');
      check(e.seat !== match.result?.forfeit, 'A forfeiting seat has no entries');
      const at = { board: e.board as string, seat: e.seat as number };
      if (e.kind === 'votes')
        return {
          ...at,
          kind: 'votes',
          entry: copy(e.entry, 'The entry', LIMITS.moveBytes),
          ...(e.examples === undefined ? {} : { examples: checkExamples(e.examples) }),
          ...(e.prompt === undefined ? {} : { prompt: checkEntry(e.prompt) }),
          ...(e.secret === undefined ? {} : { secret: checkSecret(e.secret) }),
          ...(e.group === undefined ? {} : { group: checkEntryGroup(e.group) }),
          ...(e.judged === undefined
            ? {}
            : {
                judged: checkJudged(e.judged, match.dealt ?? 0),
                ...(match.dealing ? { dealing: match.dealing.slice() } : {}),
              }),
        };
      check(isNum(e.tiebreak), 'Invalid tiebreak');
      if (e.kind === 'time') return { ...at, kind: 'time', tiebreak: e.tiebreak };
      check(e.kind === 'score' && isNum(e.value), 'Invalid score');
      return { ...at, kind: 'score', value: e.value, tiebreak: e.tiebreak };
    });
  },
  advance: (out, { match, inputs }) => {
    check(isObject(out) && isInt(out.step, match.step, match.step + inputs.length), 'Invalid step');
    return keep(match, out, match.seq, out.step);
  },
  sample: (out, { steps }) => checkTrace(out, steps),
};

function answer<T>(reply: unknown, guard: (value: any) => T): T {
  if (!isObject(reply)) throw new RulesError('The rules gave no answer');
  if (reply.ok !== true)
    throw new RulesError(String(reply.error ?? 'The rules failed').slice(0, 300));
  try {
    return guard(reply.value);
  } catch (e) {
    throw new RulesError((e as Error).message);
  }
}

/** The content a starting match asked for. */
async function wanted(reply: unknown, load?: LoadData): Promise<{ content: Json } | undefined> {
  if (!load || !isObject(reply) || reply.ok === true || !reply.data) return undefined;
  const asked = answer({ ok: true, value: reply.data }, checkWanted);
  const values = await Promise.all(asked.keys.map((k) => load(k)));
  return { content: answer({ ok: true, value: values }, (v) => gather(asked, v)) };
}

const clone = (v: unknown) => JSON.parse(JSON.stringify(v));

function rules(send: (op: Operation, input: unknown) => unknown, load?: LoadData): Rules {
  return {
    async call(op, input) {
      let reply = await send(op, input);
      const more = op === 'start' ? await wanted(reply, load) : undefined;
      if (more) reply = await send(op, { ...input, ...more });
      return answer(reply, (v) => (guards[op] as Guard<typeof op>)(v, input));
    },
  };
}

/** Whether a failure belongs to the game's code, so trying again won't help. */
const lasting = (e: unknown) =>
  e instanceof RulesError || (e instanceof ExecError && e.kind !== 'busy' && e.kind !== 'engine');

/** Adds the summary, widget, and mini view that `summarize` runs. */
function withSides(
  out: Rules,
  summarize: (input: unknown) => unknown,
  widget: boolean,
  mini: false | 'also' | 'only',
): Rules {
  if (mini !== 'only')
    out.summarize = async (match, view) =>
      answer(await summarize(summaryInput(match, view)), (v) =>
        checkSummary(v, match.seats.length),
      );
  if (widget)
    out.widget = async (match, view, me, setup = false, watch = false) =>
      answer(await summarize(widgetInput(match, view, me, setup)), (v) =>
        checkWidget(v, match, me, setup, watch),
      );
  if (mini)
    out.mini = async (match, view, me, room = 'square', setup = false, watching = false, draft) =>
      answer(await summarize(miniInput(match, view, me, room, setup, watching, draft)), (v) =>
        checkMini(v, match, me, setup, watching, view),
      );
  if (mini || widget) {
    // Previews always look from seat 0, so a board keeps facing the same way.
    const both = async (match: Match, view: Json) => {
      if (!mini) {
        const summary = await out.summarize!(match, view);
        try {
          return { summary, shown: miniOfWidget(await out.widget!(match, view, 0, true, true)) };
        } catch (e) {
          if (!lasting(e)) throw e;
          return { summary, shown: null };
        }
      }
      const input = miniInput(match, view, 0, 'square', true, true);
      try {
        const plain = summaryInput(match, view).ctx;
        return answer(await summarize({ ...input, ask: 'preview', plain }), (v) => {
          const summary = mini === 'only' ? null : checkSummary(v?.summary, match.seats.length);
          try {
            return { summary, shown: checkMini(v?.shown, match, 0, true, true, view) };
          } catch {
            return { summary, shown: null };
          }
        });
      } catch (e) {
        // Both together may cost more than one run allows.
        if (!lasting(e)) throw e;
        return { summary: (await out.summarize?.(match, view)) ?? null, shown: null };
      }
    };
    out.preview = both;
  }
  return out;
}

/** Runs a compiled rules bundle in an executor. `load` supplies the game's data. */
export function sandboxRules(executor: Executor, whole: string, load?: LoadData): Rules {
  const { rules: program, summary } = splitSummary(whole);
  const one = rules((op, input) => executor.run(program, [op, input]), load);
  if (summary !== null)
    withSides(
      one,
      (input) => executor.run(summary, [input]),
      hasWidget(whole),
      hasMini(whole) ? (onlyMini(whole) ? 'only' : 'also') : false,
    );
  // Only programs the compiler made expose the entry that batches wrap.
  if (!program.endsWith(';globalThis.__run;')) return one;
  // Joined for each run, since keeping the result would hold the program twice.
  const batch = () => program + BATCH;
  batchAhead(one, {
    run: (args) => executor.run(batch(), args),
    guard: (op, value, input) => (guards[op] as Guard<Operation>)(value, input),
    content: (reply) => wanted(reply, load),
  });
  let size = 32;
  one.replay = async (start, moves, before) => {
    let match = start;
    for (let at = 0; at < moves.length; ) {
      before?.();
      const part = moves.slice(at, at + size);
      let out: any;
      try {
        out = await executor.run(batch(), [match, part]);
      } catch (e) {
        const kind = (e as { kind?: string } | null)?.kind;
        if ((kind === 'budget' || kind === 'memory') && part.length > 1) {
          size = Math.max(1, Math.floor(part.length / 4));
          continue;
        }
        throw e;
      }
      if (!isObject(out)) throw new RulesError('The rules gave no answer');
      if (out.error !== undefined) {
        const played = isInt(out.played, 0, part.length - 1) ? out.played : 0;
        return {
          match: checkAdvanced(match, out.match, played, part.slice(0, played)),
          played: at + played,
          refused: String(out.error).slice(0, 200),
        };
      }
      match = checkAdvanced(match, out.match, part.length, part);
      at += part.length;
    }
    return { match, played: moves.length };
  };
  return one;
}

// Answers several calls inside one sandbox run, which saves reparsing the program.
const BATCH = `;(function (run, ahead) {
  return function (match, moves, plan) {
    if (plan !== undefined) return ahead(run, match, moves, plan);
    for (var i = 0; i < moves.length; i++) {
      var r = run('move', { match: match, seat: moves[i].seat, move: moves[i].move });
      if (!r.ok) return { match: match, error: String(r.error).slice(0, 300), played: i };
      if (!r.value.ok) return { match: match, error: String(r.value.reason).slice(0, 200), played: i };
      match = r.value.match;
    }
    return { match: match };
  };
})(globalThis.__run, ${AHEAD});`;

/**
 * Plays moves in order until one doesn't go through. `before` runs ahead of
 * each sandbox run and may throw to stop.
 */
export async function replayMoves(
  rules: Rules,
  start: Match,
  moves: readonly LoggedMove[],
  before?: () => void,
): Promise<Replayed> {
  if (rules.replay && moves.length > 1) return rules.replay(start, moves, before);
  let match = start;
  for (const [played, p] of moves.entries()) {
    before?.();
    let step: Step;
    try {
      step = await rules.call('move', { match, ...p });
    } catch (e) {
      if (!(e instanceof RulesError)) throw e;
      return { match, played, refused: e.message };
    }
    if (!step.ok) return { match, played, refused: step.reason };
    match = step.match;
  }
  return { match, played: moves.length };
}

/** A game's data files by key, each as JSON text. */
export type DataFiles = Record<string, string>;

export const loaderOf =
  (files: DataFiles): LoadData =>
  (key) =>
    Object.hasOwn(files, key) ? JSON.parse(files[key]) : null;

const attached = new WeakMap<object, () => DataFiles>();
let shared: (() => DataFiles) | null = null;

/** Gives tests the data files of `game`, or of every game in this realm. */
export function attachData<G>(game: G | null, files: () => DataFiles): G {
  if (game) attached.set(game as object, files);
  else shared = files;
  return game as G;
}

/** The data files tests have for `game`. */
export const attachedData = (game?: object): DataFiles =>
  ((game && attached.get(game)) || shared)?.() ?? {};

/**
 * Runs trusted rules in this realm, with the same JSON boundary as the
 * sandbox. Apart from `directRules`, so tests that only play matches compile
 * without the code for summaries, widgets, and mini views.
 */
export function plainRules(game: Game, data?: DataFiles): Rules {
  const files = data ?? (game?.data !== undefined ? attachedData(game) : {});
  const guest = createSquadGuest(game, Object.keys(files).sort());
  return rules((op, input) => clone(guest(op, clone(input))), loaderOf(files));
}

/** Runs trusted rules in this realm, with the same JSON boundary as the sandbox. */
export function directRules(
  game: Game,
  summary?: Summarizer,
  data?: DataFiles,
  widget?: Widget,
  mini?: Mini,
): Rules {
  const out = plainRules(game, data);
  const own = summary && (widget ? createWidget(summary, widget) : createSummary(summary));
  const sum = mini ? createMini(mini, summary, own) : own;
  if (!sum) return out;
  return withSides(
    out,
    (input) => clone(sum(clone(input))),
    !!widget,
    mini ? (summary ? 'also' : 'only') : false,
  );
}

/** Checks a match that a sandbox run advanced by `moves` moves at once. */
export function checkAdvanced(
  before: Match,
  after: unknown,
  moves: number,
  played: readonly LoggedMove[] = [],
): Match {
  try {
    const regrouped = played.some((p) => isRegroup(p.move));
    return keep(before, after, before.seq + moves, before.step, regrouped);
  } catch (e) {
    throw new RulesError((e as Error).message);
  }
}
