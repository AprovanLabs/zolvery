// The engine runs in the same realm as a game's rules. Every operation takes
// plain data and returns plain data, so the same code serves the sandbox,
// native replay, and tests.
import type {
  BoardDef,
  Context,
  Dealt,
  Finish,
  Game,
  Json,
  MoveContext,
  Seat,
  StartContext,
  VoteBoard,
} from '../api';
import { isRefusal } from '../core';
import { VERSUS } from '../realtime/link';
import { rehearse } from '../realtime/rehearse';
import { checkHeld, hide, simulate, versus } from '../realtime/sim';
import { REPLAY, startOf } from '../realtime/tape';
import { chance, isSeed, Stream } from './chance';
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
import { choices, choose, type Wanted } from './data';
import {
  checkDealt,
  checkEntry,
  checkEntryGroup,
  checkJudged,
  checkSecret,
  entryProblem,
} from './entry';
import { applyRegroup, describeGroup, joinedAfter, REGROUP, resolveGroup } from './group';
import { dealOf, isDaily, isVersus, normalizeManifest, seatsFit } from './manifest';
import {
  type BoardEntry,
  CARRY_ON,
  CARRY_WAIT,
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
import { teamNames, victors } from './teams';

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
  if (game.carryOn !== undefined) {
    check(isObject(game.carryOn) && isFn(game.carryOn.play), 'carryOn needs play()');
    check(isFn(game.turn), 'A game with carryOn needs turn()');
  }
  const made = game.daily?.content;
  check(
    made === undefined || made === 'authored' || isFn(made),
    'daily.content must be a function or authored',
  );
  if (game.data !== undefined) {
    check(game.data === true || isFn(game.data), 'data must be true or a function');
    check(made === undefined, 'A game with data leaves out daily.content');
  }
  const seats = game.seats ?? 1;
  const [min, max] = Array.isArray(seats) ? seats : [seats, seats];
  const rt = game.realtime;
  if (rt) {
    check(isFn(rt.tick), 'realtime needs tick()');
    check(max === 1 || game.data === undefined, 'Real-time games for several players have no data');
    check(rt.sample === undefined || isFn(rt.sample), 'realtime.sample must be a function');
    check(rt.bot === undefined || isFn(rt.bot), 'realtime.bot must be a function');
    check(
      !Object.keys(game.moves).length && !game.view && !game.bot && !game.turn,
      'A real-time game takes inputs in tick() and has no moves, view, bot, or turn',
    );
    check(isInt(rt.rate, 1, REPLAY.rate), `rate must be a whole number from 1 to ${REPLAY.rate}`);
    check(
      isInt(rt.maxSteps, 1, REPLAY.steps),
      `maxSteps must be a whole number from 1 to ${REPLAY.steps}`,
    );
  }
  return normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: game.name,
    description: game.description,
    seats: { min, max },
    shared: game.shared ?? (!game.view && !game.onlineOnly),
    coop: game.coop,
    onlineOnly: game.onlineOnly,
    teams: teamNames(game.teams!),
    carryOn: game.carryOn && (game.carryOn.after ?? CARRY_WAIT.usual),
    orientation: game.orientation,
    group: game.group === undefined ? undefined : describeGroup(game.group),
    settings: game.settings,
    daily: game.daily && {
      attempts: game.daily.attempts,
      generated: isFn(made) || game.data !== undefined,
      seeded: made === undefined && game.data === undefined,
      optional: game.daily.optional,
      distinct: game.daily.distinct,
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
        check(b.prompt === undefined || isFn(b.prompt), `The prompt of ${id} must be a function`);
        const { title, period, votes, format, deal } = b;
        if (deal !== undefined) {
          check(isObject(deal) && isFn(deal.judge), `The deal of ${id} needs judge()`);
          check(
            [deal.secret, deal.group].every((f) => f === undefined || isFn(f)),
            `secret and group in the deal of ${id} must be functions`,
          );
        }
        return {
          id,
          title,
          period,
          kind: 'votes',
          votes,
          format,
          deal: deal && { count: deal.count, each: deal.each },
        };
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
    hasBot: isFn(game.bot) || (!!rt && max > 1 && isFn(rt.bot)),
    hasView: isFn(game.view),
  });
}

/** Thrown inside `start` so the host loads the files a match asked for. */
class Needs {
  constructor(readonly data: Wanted) {}
}

/** `keys` names the game's data files. */
export function createGuest(game: Game, keys: readonly string[] = []): Guest {
  let manifest: Manifest | undefined;
  const info = () => (manifest ??= describe(game));

  const context = (m: Match): Context => ({
    seats: m.seats.length,
    settings: m.settings,
    day: m.day,
    daily: m.daily ?? (!!info().daily && !info().daily?.optional),
    content: m.content,
    ...(m.group ? { group: m.group } : {}),
  });

  const settle = (m: Match, state: unknown, random: { cursor: number }): Match => {
    const n = m.seats.length;
    const end = game.end?.(state) ?? (game.realtime ? m.result : null);
    const result = checkResult(end, n, game.coop === true);
    let turn: Seat[] = [];
    const many = !!game.realtime && n > 1;
    // Nobody waits for a turn in a real-time match.
    if (!result && !many) {
      const t = game.turn ? game.turn(state) : m.seats.map((_, i) => i);
      turn = checkSeats(Array.isArray(t) ? t : [t], n, 'turn');
    }
    const max = many ? VERSUS.stateChars : game.realtime ? REPLAY.stateChars : LIMITS.stateBytes;
    const out: Match = {
      ...m,
      state: copy(state, 'State', max),
      cursor: random.cursor,
      turn,
      result,
    };
    if (m.group) {
      const hold = !result && game.group?.hold?.(state);
      if (hold) out.hold = String(hold).slice(0, 200);
      else delete out.hold;
    }
    return out;
  };

  const viewOf = (m: Match, seat: Seat | null): Json =>
    game.view ? copy(game.view(m.state, seat), 'The view') : m.state;

  /** The entries a starting match is dealt, with examples in the gaps. */
  const deal = (ctx: Context, config: MatchConfig, seed: string): Dealt[] | null => {
    const b = dealOf(info());
    if (!b?.deal) return null;
    const { count, each } = b.deal;
    const given = config.dealt ?? [];
    check(Array.isArray(given) && given.length <= count, 'Too many dealt entries');
    const out: Dealt[] = given.map((d) => checkDealt(d));
    const def = game.boards![b.id] as VoteBoard;
    if (config.challenge === true || out.length >= count || !def.examples) return out;
    const spare = def.examples(ctx);
    check(
      Array.isArray(spare) && spare.length <= LIMITS.examples,
      `A board has at most ${LIMITS.examples} examples`,
    );
    for (const x of chance(seed, 0, Stream.personal, 1).shuffle(spare)) {
      if (out.length >= count) break;
      const d = checkDealt(x, true);
      if (each && d.group && out.filter((o) => o.group === d.group).length >= each) continue;
      out.push(d);
    }
    return out;
  };

  /** Why an entry this move would submit can't be shown to others. */
  const screened = (m: Match, seat: Seat): string | null => {
    const boards = info().boards;
    if (!boards.some((b) => b.kind === 'votes' && b.votes.style)) return null;
    let made: BoardEntry[];
    try {
      made = handlers.entries({ match: m });
    } catch {
      // Hosts report broken entries without trapping the player.
      return null;
    }
    for (const e of made) {
      if (e.kind !== 'votes' || e.seat !== seat) continue;
      const b = boards.find((x) => x.id === e.board);
      const why = b?.kind === 'votes' && b.votes.style ? entryProblem(e.entry) : null;
      if (why) return why;
    }
    return null;
  };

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
      check(seatsFit(info(), config.seats.length), 'Every team needs the same number of seats');
      const daily = isDaily(info(), config);
      let content: Json = null;
      const made = game.daily?.content;
      if (game.data !== undefined) {
        if (config.content !== undefined) content = copy(config.content, 'Content');
        else {
          check(keys.length, 'This game loads data, which only first-party games have');
          throw new Needs(
            choose(game.data, {
              seats: config.seats.length,
              settings: resolveSettings(settings, config.settings),
              day: config.day,
              daily,
              random: hide(chance(config.seed, 0, Stream.content)),
              ...choices(keys, config.day, daily),
            }),
          );
        }
        // Practice of a game that is only daily still needs content.
      } else if (made !== undefined && (daily || !info().daily?.optional)) {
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
          check(!bot || info().hasBot, 'This game has no bot');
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
      const limits = info().group;
      if (limits) {
        m.group = resolveGroup(limits, config.group);
        m.joined = joinedAfter(m.group);
      }
      const random = chance(m.seed);
      check(config.personal === undefined || isSeed(config.personal), 'Invalid seed');
      const own = config.personal ?? m.seed;
      const ctx = context(m);
      const dealt = deal(ctx, config, own);
      if (dealt) m.dealt = dealt.length;
      let personal: ReturnType<typeof hide> | undefined;
      const start: StartContext = {
        ...ctx,
        random: hide(random),
        get personal() {
          if (!personal) personal = hide(chance(own, 0, Stream.personal));
          return personal;
        },
        dealt: dealt ?? [],
        challenge: !!dealt && config.challenge === true,
        entered: !!dealt && config.challenge !== true && config.entered === true,
      };
      return settle(m, game.setup(start), random);
    },

    move({ match, seat, move }): Step {
      info();
      if (match.result) return { ok: false, reason: 'The game is over' };
      const absent = match.turn;
      const past = !!game.carryOn && Array.isArray(move) && move[0] === CARRY_ON;
      let play: (state: any, args: any, ctx: MoveContext) => unknown;
      let args: unknown;
      if (past) {
        if (!isInt(seat, 0, match.seats.length - 1) || absent.includes(seat))
          return { ok: false, reason: "It's your turn" };
        play = game.carryOn!.play.bind(game.carryOn);
        args = absent.slice();
      } else {
        if (!absent.includes(seat)) return { ok: false, reason: "It's not your turn" };
        let name: string;
        try {
          [name, args] = checkMove(move);
        } catch (e) {
          return { ok: false, reason: (e as Error).message };
        }
        const limits = info().group;
        if (limits && name === REGROUP && match.group) {
          if (match.hold) return { ok: false, reason: match.hold };
          const before = match.group;
          let after: ReturnType<typeof applyRegroup>;
          try {
            after = applyRegroup(limits, info().settings, { ...match, group: before }, args);
          } catch (e) {
            return { ok: false, reason: (e as Error).message };
          }
          const m: Match = {
            ...match,
            ...after,
            joined: joinedAfter(after.group, match.joined),
            seq: match.seq + 1,
          };
          const random = chance(match.seed, match.cursor);
          try {
            const out = game.group!.change!(
              match.state,
              { before, group: after.group, was: match.settings },
              { ...context(m), seat, random: hide(random) },
            );
            return { ok: true, match: settle(m, out === undefined ? match.state : out, random) };
          } catch (e) {
            if (isRefusal(e)) return { ok: false, reason: String(e.message).slice(0, 200) };
            throw e;
          }
        }
        if (!own(game.moves, name)) return { ok: false, reason: 'Unknown move' };
        play = game.moves[name];
      }
      const random = chance(match.seed, match.cursor);
      let next: unknown;
      try {
        const out = play.call(game.moves, match.state, args, {
          ...context(match),
          seat,
          random: hide(random),
        });
        next = out === undefined ? match.state : out;
      } catch (e) {
        if (isRefusal(e)) return { ok: false, reason: String(e.message).slice(0, 200) };
        throw e;
      }
      const after = settle({ ...match, seq: match.seq + 1 }, next, random);
      const why = after.result && !past && !match.seats[seat].bot ? screened(after, seat) : null;
      return why ? { ok: false, reason: why } : { ok: true, match: after };
    },

    bot({ match, seat, strength }) {
      if (isVersus(info())) return null;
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
      if (move == null) return null;
      check(!info().group || move[0] !== REGROUP, 'Bots leave the group alone');
      return checkMove(move);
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
      const winners = victors(result, match.seats.length, info().teams);
      for (const b of info().boards) {
        const def = game.boards![b.id];
        if (result.forfeit !== undefined && (b.kind !== 'score' || !b.forfeits)) continue;
        const first = out.length;
        match.seats.forEach((s, seat) => {
          if (s.bot || seat === result.forfeit) return;
          const won = winners.includes(seat);
          const finish: Finish = { ...context(match), seat, result, won, humans };
          const at = { board: b.id, seat };
          if (def.votes && b.kind === 'votes' && b.votes.style) {
            const style = b.votes.style;
            const judged =
              def.deal && match.dealt
                ? checkJudged(def.deal.judge(match.state, finish), match.dealt, b.votes.range)
                : undefined;
            const made =
              def.when && !def.when(match.state, finish) ? null : def.entry(match.state, finish);
            if (made == null) {
              if (judged) out.push({ ...at, kind: 'votes', entry: null, judged });
              return;
            }
            const entry = checkEntry(made, style);
            const lead = out.length === first;
            const prompt = lead && def.prompt ? def.prompt(context(match)) : null;
            const secret = def.deal?.secret
              ? checkSecret(def.deal.secret(match.state, finish))
              : null;
            const group = def.deal?.group
              ? checkEntryGroup(def.deal.group(match.state, finish))
              : '';
            out.push({
              ...at,
              kind: 'votes',
              entry,
              ...(lead && def.examples && !def.deal
                ? {
                    examples: checkExamples(def.examples(context(match))).map((x) =>
                      checkEntry(x, style, 'The example'),
                    ),
                  }
                : {}),
              ...(prompt == null ? {} : { prompt: checkEntry(prompt, undefined, 'The prompt') }),
              ...(secret === null ? {} : { secret }),
              ...(group ? { group } : {}),
              ...(judged ? { judged } : {}),
            });
            return;
          }
          if (def.when && !def.when(match.state, finish)) return;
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

    advance({ match, inputs, bots }) {
      const { realtime } = info();
      check(realtime && game.realtime, 'This game is not real time');
      check(Array.isArray(inputs), 'inputs must be a list');
      if (match.result) return match;
      if (isVersus(info())) {
        const v = versus(
          game,
          context(match),
          startOf(match),
          match.state,
          match.seats.map((s, i) => {
            const b = Array.isArray(bots) ? bots[i] : s.bot;
            return b == null ? null : oneOf(b, STRENGTHS, 'medium', 'strength');
          }),
        );
        for (const batch of inputs) {
          if (v.sim.result) break;
          check(Array.isArray(batch), 'Each step needs a list of inputs');
          for (let i = 0; i < v.held.length; i++)
            if (batch[i] != null) v.held[i] = checkHeld(batch[i]);
          v.tick();
        }
        return settle({ ...match, step: v.sim.step, result: v.sim.result }, v.sim.state, v.sim);
      }
      const sim = simulate(game, context(match), startOf(match), match.state);
      for (const batch of inputs) {
        if (sim.result || sim.step >= realtime.maxSteps) break;
        check(Array.isArray(batch), 'Each step needs a list of inputs');
        sim.tick(batch);
      }
      return settle({ ...match, step: sim.step, result: sim.result }, sim.state, sim);
    },

    sample({ match, steps }) {
      check(info().realtime, 'This game is not real time');
      check(!match.result, 'This game is over before it starts');
      check(isInt(steps, 1, REPLAY.steps), 'Invalid number of steps');
      return rehearse(game, context(match), startOf(match), match.state, steps);
    },
  };

  return (op, input) => {
    try {
      check(own(handlers, op), `Unknown operation ${op}`);
      return { ok: true, value: (handlers[op] as (i: unknown) => unknown)(input) };
    } catch (e) {
      if (e instanceof Needs) return { ok: false, error: 'This game needs its data', data: e.data };
      const message = isObject(e) || e instanceof Error ? (e as Error).message : e;
      return { ok: false, error: String(message || 'The rules failed').slice(0, 300) };
    }
  };
}
