// The engine runs in the same realm as a game's rules. Every operation takes
// plain data and returns plain data, so the same code serves the sandbox,
// native replay, and tests.
import type { BoardDef, Context, Finish, Game, Json, Random, Seat } from '../api';
import { isRefusal } from '../core';
import { type ChanceStream, chance, isSeed, Stream } from './chance';
import {
  check,
  checkExamples,
  checkMove,
  checkResult,
  checkSeats,
  copy,
  fail,
  isDay,
  isInt,
  isNum,
  isObject,
  isText,
  oneOf,
  own,
  resolveSettings,
} from './check';
import { isDaily, normalizeManifest } from './manifest';
import {
  type BoardEntry,
  type Guest,
  LIMITS,
  type Manifest,
  type Match,
  type MatchConfig,
  type Operation,
  type Operations,
  RUNTIME_VERSION,
  type Step,
} from './protocol';
import { reach } from './reach';

const STRENGTHS = ['easy', 'medium', 'hard'] as const;
const isFn = (v: unknown) => typeof v === 'function';

function describe(game: Game): Manifest {
  check(isObject(game) && game['~game'] === true, 'Export `game` made with defineGame()');
  check(isFn(game.setup), 'A game needs setup()');
  check(isObject(game.moves), 'A game needs moves');
  for (const [name, fn] of Object.entries(game.moves))
    check(isFn(fn), `Move ${name} is not a function`);
  for (const key of ['turn', 'view', 'end', 'bot'] as const) {
    check(game[key] === undefined || isFn(game[key]), `${key} must be a function`);
  }
  if (game.realtime) check(isFn(game.realtime.tick), 'realtime needs tick()');
  const made = game.daily?.content;
  check(
    made === undefined || made === 'authored' || isFn(made),
    'daily.content must be a function or authored',
  );
  const seats = game.seats ?? 1;
  const [min, max] = Array.isArray(seats) ? seats : [seats, seats];
  return normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: game.name,
    description: game.description,
    seats: { min, max },
    shared: game.shared ?? !game.view,
    settings: game.settings,
    daily: game.daily && {
      attempts: game.daily.attempts,
      generated: isFn(made),
      seeded: made === undefined,
      optional: game.daily.optional,
    },
    realtime: game.realtime && { rate: game.realtime.rate, maxSteps: game.realtime.maxSteps },
    boards: Object.entries(game.boards ?? {}).map(([id, b]: [string, BoardDef]) => {
      check(isObject(b), `Board ${id} must be an object`);
      if (b.votes) {
        check(isFn(b.entry), `Board ${id} needs entry()`);
        check(
          b.examples === undefined || isFn(b.examples),
          `The examples of ${id} must be a function`,
        );
        const { title, period, votes, format } = b;
        return { id, title, period, kind: 'votes', votes, format };
      }
      check(b.score === 'time' || isFn(b.score), `Board ${id} needs score() or votes`);
      const { title, period, order, keep, format, ranking, forfeits } = b;
      const source = b.score === 'time' ? 'time' : 'score';
      check(
        b.tiebreak === undefined || b.tiebreak === 'time' || isFn(b.tiebreak),
        `The tiebreak of ${id} must be a function or time`,
      );
      const tiebreak = b.tiebreak === 'time' ? 'time' : undefined;
      return {
        id,
        title,
        period,
        kind: 'score',
        source,
        order,
        keep,
        format,
        ranking,
        tiebreak,
        forfeits,
      };
    }),
    moves: Object.keys(game.moves),
    hasBot: isFn(game.bot),
    hasView: isFn(game.view),
  });
}

// Rules get the stream without its cursor.
const hide = ({ next, int, die, pick, shuffle }: ChanceStream): Random => ({
  next,
  int,
  die,
  pick,
  shuffle,
});

export function createGuest(game: Game): Guest {
  let manifest: Manifest | undefined;
  const info = () => (manifest ??= describe(game));

  const context = (m: Match): Context => ({
    seats: m.seats.length,
    settings: m.settings,
    day: m.day,
    daily: m.daily ?? (!!info().daily && !info().daily?.optional),
    content: m.content,
  });

  const settle = (m: Match, state: unknown, random: ChanceStream): Match => {
    const n = m.seats.length;
    const result = checkResult(game.end?.(state), n);
    let turn: Seat[] = [];
    if (!result) {
      const t = game.turn ? game.turn(state) : m.seats.map((_, i) => i);
      turn = checkSeats(Array.isArray(t) ? t : [t], n, 'turn');
    }
    return { ...m, state: copy(state, 'State'), cursor: random.cursor, turn, result };
  };

  const viewOf = (m: Match, seat: Seat | null): Json =>
    game.view ? copy(game.view(m.state, seat), 'The view') : m.state;

  const handlers: { [K in Operation]: (input: Operations[K]['in']) => Operations[K]['out'] } = {
    describe: () => reach(info(), game.boards),

    start(config: MatchConfig) {
      const { seats, settings } = info();
      check(isSeed(config.seed), 'Invalid seed');
      check(isDay(config.day), 'Invalid day');
      check(
        Array.isArray(config.seats) && isInt(config.seats.length, seats.min, seats.max),
        `This game needs ${seats.min === seats.max ? seats.min : `${seats.min} to ${seats.max}`} seats`,
      );
      const daily = isDaily(info(), config);
      let content: Json = null;
      const made = game.daily?.content;
      // Practice of a game that is only daily still needs content.
      if (made !== undefined && (daily || !info().daily?.optional)) {
        if (config.content !== undefined) content = copy(config.content, 'Content');
        else if (typeof made === 'function') {
          const random = hide(chance(config.seed, 0, Stream.content));
          content = copy(made({ day: config.day, random }), 'Content');
        } else fail('This game needs content for the day');
      }
      const m: Match = {
        seed: config.seed,
        cursor: 0,
        day: config.day,
        seats: config.seats.map((s) => {
          check(isObject(s) && isText(s.name, 40), 'Each seat needs a short name');
          const bot = s.bot == null ? null : oneOf(s.bot, STRENGTHS, 'medium', 'strength');
          check(!bot || game.bot, 'This game has no bot');
          return { name: s.name, bot };
        }),
        settings: resolveSettings(settings, config.settings),
        daily,
        content,
        state: null,
        turn: [],
        result: null,
        seq: 0,
        step: 0,
      };
      const random = chance(m.seed);
      return settle(m, game.setup({ ...context(m), random: hide(random) }), random);
    },

    move({ match, seat, move }): Step {
      info();
      if (match.result) return { ok: false, reason: 'The game is over' };
      if (!match.turn.includes(seat)) return { ok: false, reason: "It's not your turn" };
      let name: string;
      let args: unknown;
      try {
        [name, args] = checkMove(move);
      } catch (e) {
        return { ok: false, reason: (e as Error).message };
      }
      if (!own(game.moves, name)) return { ok: false, reason: 'Unknown move' };
      const random = chance(match.seed, match.cursor);
      let next: unknown;
      try {
        const out = game.moves[name](match.state, args, {
          ...context(match),
          seat,
          random: hide(random),
        });
        next = out === undefined ? match.state : out;
      } catch (e) {
        if (isRefusal(e)) return { ok: false, reason: String(e.message).slice(0, 200) };
        throw e;
      }
      return { ok: true, match: settle({ ...match, seq: match.seq + 1 }, next, random) };
    },

    bot({ match, seat, strength }) {
      info();
      check(game.bot, 'This game has no bot');
      if (match.result || !match.turn.includes(seat)) return null;
      const random = hide(chance(match.seed, 0, Stream.bot, match.seq * LIMITS.seats + seat));
      const level = oneOf(
        strength ?? match.seats[seat].bot ?? undefined,
        STRENGTHS,
        'medium',
        'strength',
      );
      const move = game.bot(viewOf(match, seat), {
        ...context(match),
        seat,
        random,
        strength: level,
      });
      return move == null ? null : checkMove(move);
    },

    view({ match, seat }) {
      info();
      check(seat === null || isInt(seat, 0, match.seats.length - 1), 'Invalid seat');
      return viewOf(match, seat);
    },

    entries({ match }) {
      const { result } = match;
      check(result, 'The game is not over');
      const humans = match.seats.filter((s) => !s.bot).length;
      const out: BoardEntry[] = [];
      for (const b of info().boards) {
        const def = game.boards![b.id];
        if (result.forfeit !== undefined && (b.kind !== 'score' || !b.forfeits)) continue;
        const first = out.length;
        match.seats.forEach((s, seat) => {
          if (s.bot || seat === result.forfeit) return;
          const won = result.winners.length === 1 && result.winners[0] === seat;
          const finish: Finish = { ...context(match), seat, result, won, humans };
          if (def.when && !def.when(match.state, finish)) return;
          const at = { board: b.id, seat };
          if (def.votes) {
            const entry = def.entry(match.state, finish);
            if (entry == null) return;
            const made = def.examples && out.length === first;
            out.push({
              ...at,
              kind: 'votes',
              entry: copy(entry, 'The entry', LIMITS.moveBytes),
              ...(made ? { examples: checkExamples(def.examples!(context(match))) } : {}),
            });
            return;
          }
          const tiebreak =
            typeof def.tiebreak === 'function' ? def.tiebreak(match.state, finish) : 0;
          check(isNum(tiebreak), `The tiebreak of ${b.id} is not a number`);
          if (def.score === 'time') {
            out.push({ ...at, kind: 'time', tiebreak });
            return;
          }
          const value = def.score(match.state, finish);
          if (value == null) return;
          check(isNum(value), `The score of ${b.id} is not a number`);
          out.push({ ...at, kind: 'score', value, tiebreak });
        });
      }
      return out;
    },

    advance({ match, inputs }) {
      const { realtime } = info();
      check(realtime && game.realtime, 'This game is not real time');
      check(Array.isArray(inputs), 'inputs must be a list');
      const random = chance(match.seed, match.cursor);
      const ctx = { ...context(match), random: hide(random) };
      let state: unknown = match.state;
      let step = match.step;
      let over = match.result !== null;
      for (const batch of inputs) {
        if (over || step >= realtime.maxSteps) break;
        check(Array.isArray(batch), 'Each step needs a list of inputs');
        const out = game.realtime.tick(state, batch, { ...ctx, step });
        if (out !== undefined) state = out;
        step++;
        over = game.end?.(state) != null;
      }
      return settle({ ...match, step }, state, random);
    },
  };

  return (op, input) => {
    try {
      check(own(handlers, op), `Unknown operation ${op}`);
      return { ok: true, value: (handlers[op] as (i: unknown) => unknown)(input) };
    } catch (e) {
      const message = isObject(e) || e instanceof Error ? (e as Error).message : e;
      return { ok: false, error: String(message || 'The rules failed').slice(0, 300) };
    }
  };
}
