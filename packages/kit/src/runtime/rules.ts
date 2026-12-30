import type { Game, Json } from '../api';
import { checkTrace } from '../realtime/trace';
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
import { createGuest } from './engine';
import { normalizeManifest } from './manifest';
import { LIMITS, type Match, type Operation, type Operations } from './protocol';

/** The host's handle on one game's rules. */
export interface Rules {
  call<K extends Operation>(op: K, input: Operations[K]['in']): Promise<Operations[K]['out']>;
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
function keep(before: Match, after: any, seq: number, step: number): Match {
  check(isObject(after), 'The rules returned no match');
  check(isInt(after.cursor, before.cursor, Number.MAX_SAFE_INTEGER), 'Invalid chance cursor');
  const n = before.seats.length;
  const result = checkResult(after.result, n);
  return {
    ...before,
    cursor: after.cursor,
    state: copy(after.state, 'State'),
    turn: result ? [] : checkSeats(after.turn, n, 'turn'),
    result,
    seq,
    step,
  };
}

type Guard<K extends Operation> = (out: any, input: Operations[K]['in']) => Operations[K]['out'];

const guards: { [K in Operation]: Guard<K> } = {
  describe: normalizeManifest,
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
    return keep(base, out, 0, 0);
  },
  move: (out, { match }) => {
    check(isObject(out), 'The rules returned no step');
    if (out.ok === true)
      return { ok: true, match: keep(match, out.match, match.seq + 1, match.step) };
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

function rules(send: (op: Operation, input: unknown) => unknown): Rules {
  return {
    async call(op, input) {
      const reply = await send(op, input);
      if (!isObject(reply)) throw new RulesError('The rules gave no answer');
      if (reply.ok !== true)
        throw new RulesError(String(reply.error ?? 'The rules failed').slice(0, 300));
      try {
        return (guards[op] as Guard<typeof op>)(reply.value, input);
      } catch (e) {
        throw new RulesError((e as Error).message);
      }
    },
  };
}

/** Runs a compiled rules bundle in an executor. */
export const sandboxRules = (executor: Executor, program: string): Rules =>
  rules((op, input) => executor.run(program, [op, input]));

/** Runs trusted rules in this realm, with the same JSON boundary as the sandbox. */
export function directRules(game: Game): Rules {
  const guest = createGuest(game);
  const clone = (v: unknown) => JSON.parse(JSON.stringify(v));
  return rules((op, input) => clone(guest(op, clone(input))));
}

/** Checks a match that a sandbox run advanced by `moves` moves at once. */
export function checkAdvanced(before: Match, after: unknown, moves: number): Match {
  try {
    return keep(before, after, before.seq + moves, before.step);
  } catch (e) {
    throw new RulesError((e as Error).message);
  }
}
