import type { Setting } from '../api';
import { VERSUS } from '../realtime/link';
import { check, checkPeriod, checkSetting, isId, isInt, isObject, isText, oneOf } from './check';
import { checkLimits, REGROUP } from './group';
import {
  type BoardEntry,
  CARRY_WAIT,
  LIMITS,
  type Manifest,
  type ManifestBoard,
  type MatchConfig,
  type MatchKind,
  RUNTIME_VERSION,
} from './protocol';
import { areTeams, TEAM_LEAST, TEAMS_RULE } from './teams';

const int = (v: unknown, fallback: number, max: number, what: string): number => {
  if (v === undefined) return fallback;
  check(isInt(v, 1, max), `${what} must be a whole number from 1 to ${max}`);
  return v;
};

const KINDS: readonly MatchKind[] = ['daily', 'solo', 'online'];

function board(b: any): ManifestBoard {
  check(isObject(b) && isId(b.id) && isText(b.title, 60), 'Each board needs an id and a title');
  check(b.only === undefined || Array.isArray(b.only), `Invalid match kinds in ${b.id}`);
  const base = {
    id: b.id,
    title: b.title,
    period: checkPeriod(b.period),
    ...(b.only ? { only: KINDS.filter((k) => b.only.includes(k)) } : {}),
  };
  const ranking = b.ranking ?? (b.kind === 'votes' ? 'votes' : 'points');
  check(isId(ranking), `Invalid ranking in ${b.id}`);
  if (b.kind === 'votes') {
    const v = b.votes;
    check(isObject(v) && Array.isArray(v.range), `${b.id} needs vote rules`);
    const [min, max] = v.range;
    check(isInt(min, -100, 100) && isInt(max, min + 1, 100), `Invalid vote range in ${b.id}`);
    check(v.start === undefined || isInt(v.start, min, max), `Invalid vote start in ${b.id}`);
    check(
      v.entrantsOnly === undefined || typeof v.entrantsOnly === 'boolean',
      `entrantsOnly in ${b.id} must be true or false`,
    );
    return {
      ...base,
      ranking,
      kind: 'votes',
      votes: {
        range: [min, max],
        perPlayer: int(v.perPlayer ?? null, 0, 1000, 'perPlayer'),
        ...(v.perEntry === undefined ? {} : { perEntry: int(v.perEntry, 0, 1e6, 'perEntry') }),
        tally: oneOf(v.tally, ['sum', 'average'] as const, 'sum', 'tally'),
        minimum: int(v.minimum, 1, 1e6, 'minimum'),
        ...(v.batch === undefined ? {} : { batch: int(v.batch, 0, 20, 'batch') }),
        ...(v.start === undefined ? {} : { start: v.start as number }),
        ...(v.entrantsOnly ? { entrantsOnly: true } : {}),
      },
      ...(b.format === undefined
        ? {}
        : {
            format: oneOf(b.format, ['text', 'verse', 'list', 'tags'] as const, 'text', 'format'),
          }),
    };
  }
  check(b.kind === 'score', `Unknown board kind in ${b.id}`);
  const source = oneOf(b.source, ['score', 'time'] as const, 'score', 'source');
  check(b.tiebreak === undefined || b.tiebreak === 'time', `Invalid tiebreak in ${b.id}`);
  return {
    ...base,
    ranking,
    kind: 'score',
    source,
    order: oneOf(b.order, ['asc', 'desc'] as const, source === 'time' ? 'asc' : 'desc', 'order'),
    keep: oneOf(b.keep, ['best', 'first', 'latest', 'sum'] as const, 'best', 'keep'),
    format: oneOf(
      b.format,
      ['number', 'duration'] as const,
      source === 'time' ? 'duration' : 'number',
      'format',
    ),
    ...(b.tiebreak ? { tiebreak: 'time' as const } : {}),
    ...(b.forfeits === true ? { forfeits: true as const } : {}),
  };
}

/** Validates a manifest and fills in its defaults. */
export function normalizeManifest(m: any): Manifest {
  check(isObject(m), 'The manifest must be an object');
  check(m.runtime === RUNTIME_VERSION, `Unsupported runtime ${m.runtime}`);
  check(isText(m.name, 60), 'A game needs a name of at most 60 characters');
  const description = m.description ?? '';
  check(
    typeof description === 'string' && description.length <= 200,
    'The description is too long',
  );
  const { min, max } = m.seats ?? {};
  check(isInt(min, 1, LIMITS.seats) && isInt(max, min, LIMITS.seats), 'Invalid seat count');

  const settings: Record<string, Setting> = {};
  const ids = Object.keys(m.settings ?? {});
  check(ids.length <= LIMITS.settings, 'Too many settings');
  for (const id of ids) settings[id] = checkSetting(id, m.settings[id]);

  const boards: ManifestBoard[] = (Array.isArray(m.boards) ? m.boards : []).map(board);
  check(boards.length <= LIMITS.boards, 'Too many boards');
  check(new Set(boards.map((b) => b.id)).size === boards.length, 'Board ids must be unique');
  const optional = m.daily?.optional === true;
  check(!optional || min === 1, 'A game with an optional daily match needs to allow one seat');

  check(m.coop === undefined || typeof m.coop === 'boolean', 'coop must be true or false');

  check(
    m.onlineOnly === undefined || typeof m.onlineOnly === 'boolean',
    'onlineOnly must be true or false',
  );
  if (m.onlineOnly) {
    check(min >= 2 && !m.daily, 'An online-only game needs two or more seats and no daily match');
    check(m.shared !== true, 'An online-only game cannot share one device');
  }

  check(
    m.serverHosted === undefined || typeof m.serverHosted === 'boolean',
    'serverHosted must be true or false',
  );
  if (m.serverHosted)
    check(
      max >= 2 && !m.realtime && (!m.daily || optional) && m.hasView === true,
      'A server-hosted game needs a view and online tables for two or more seats',
    );

  if (m.carryOn !== undefined) {
    check(m.serverHosted === true, 'A game with carryOn needs serverHosted: true');
    check(
      isInt(m.carryOn, CARRY_WAIT.least, CARRY_WAIT.most),
      `carryOn.after must be a whole number from ${CARRY_WAIT.least} to ${CARRY_WAIT.most}`,
    );
  }
  check(
    m.orientation === undefined || m.orientation === 'portrait' || m.orientation === 'any',
    'orientation must be portrait or any, since every game plays upright',
  );

  if (m.realtime && max > 1) {
    check(
      min >= 2 && max <= VERSUS.seats,
      `A real-time game has one seat, or 2 to ${VERSUS.seats}`,
    );
    check(m.hasBot === true, 'A real-time game for several players needs realtime.bot');
    check(
      !m.daily && !boards.length && m.hasView !== true,
      'A real-time game for several players is casual and has no daily match or boards',
    );
  }

  if (m.teams !== undefined) {
    check(areTeams(m.teams), TEAMS_RULE);
    const n = m.teams.length;
    check(
      min % n === 0 && max % n === 0 && max >= n * TEAM_LEAST,
      `With ${n} teams, seats must start and end on multiples of ${n} and reach at least ${n * TEAM_LEAST}`,
    );
    check(!m.daily, 'A game with teams has no daily match');
    check(!m.coop, 'A cooperative game has one side, so it has no teams');
  }

  check(Array.isArray(m.moves) && m.moves.length <= LIMITS.moves, 'Invalid moves');
  check(m.moves.every(isId), 'Move names must be short identifiers');

  let group: Manifest['group'];
  if (m.group !== undefined) {
    check(
      max === 1 && !m.daily && !boards.length && !m.realtime && m.teams === undefined,
      'A game with a group has one seat and no daily, boards, realtime, or teams outside the group',
    );
    check(!m.moves.includes(REGROUP), `The move name ${REGROUP} is taken in a game with a group`);
    group = checkLimits(m.group, settings);
  }

  return {
    runtime: RUNTIME_VERSION,
    name: m.name,
    description,
    seats: { min, max },
    shared: m.shared === true && !(m.realtime && max > 1),
    ...(m.coop ? { coop: true as const } : {}),
    ...(m.onlineOnly ? { onlineOnly: true as const } : {}),
    ...(m.serverHosted ? { serverHosted: true as const } : {}),
    ...(m.teams ? { teams: m.teams.slice() } : {}),
    ...(m.carryOn !== undefined ? { carryOn: m.carryOn as number } : {}),
    ...(m.orientation === 'any' ? { orientation: 'any' as const } : {}),
    ...(group ? { group } : {}),
    settings,
    daily: m.daily
      ? {
          attempts: int(m.daily.attempts, 1, 100, 'attempts'),
          generated: m.daily.generated === true || m.daily.seeded === true,
          ...(m.daily.seeded === true ? { seeded: true as const } : {}),
          ...(optional ? { optional: true as const } : {}),
          ...(m.daily.distinct === undefined
            ? {}
            : { distinct: int(m.daily.distinct, 1, 1_000_000, 'distinct') }),
        }
      : null,
    boards,
    realtime: m.realtime
      ? {
          rate: int(m.realtime.rate ?? null, 0, 120, 'rate'),
          maxSteps: int(m.realtime.maxSteps ?? null, 0, 1e6, 'maxSteps'),
        }
      : null,
    moves: m.moves.slice(),
    hasBot: m.hasBot === true,
    hasView: m.hasView === true,
  };
}

/**
 * Whether a match started with `config` is the day's shared match. Hosts use
 * the day's seed and enforce `attempts` only when this is true. An optional
 * daily match is the default for one seat. `daily: false` always opts out.
 */
export function isDaily(m: Manifest, config: Pick<MatchConfig, 'seats' | 'daily'>): boolean {
  if (!m.daily?.optional) return !!m.daily && config.daily !== false;
  const solo = config.seats.length === 1;
  check(solo || config.daily !== true, 'The daily match has one seat');
  return config.daily ?? solo;
}

/** The kinds of ranked match a game has. */
export function matchKinds({ daily, seats, hasBot, onlineOnly }: Manifest): MatchKind[] {
  if (onlineOnly) return ['online'];
  const kinds: MatchKind[] = daily ? ['daily'] : [];
  if (daily && !daily.optional) return kinds;
  if (seats.min === 1 || hasBot) kinds.push('solo');
  if (seats.max > 1) kinds.push('online');
  return kinds;
}

/**
 * Whether this is a real-time game for several players. Its matches are
 * casual and always run live on players' devices.
 */
export const isVersus = (m: Pick<Manifest, 'realtime' | 'seats'>) =>
  !!m.realtime && m.seats.max > 1;

/** Whether several people can meet online to play this game. */
export const hasTables = (m: Manifest) => matchKinds(m).includes('online');

/** Whether a player's device may run a casual match of this game. */
export const allowsDirect = (m: Pick<Manifest, 'serverHosted'>) => !m.serverHosted;

/** Whether a game also plays on a phone held sideways. */
export const playsSideways = (m: Pick<Manifest, 'orientation'>) => m.orientation === 'any';

/** The fewest people an online match needs. */
export const tableMinimum = (m: Manifest) => Math.max(2, m.seats.min);

/** Whether a match of this game can have `n` seats. */
export const seatsFit = (m: Pick<Manifest, 'seats' | 'teams'>, n: number) =>
  isInt(n, m.seats.min, m.seats.max) && (!m.teams || n % m.teams.length === 0);

/** Every seat count a match of this game can have. */
export function seatCounts(m: Pick<Manifest, 'seats' | 'teams'>): number[] {
  const out: number[] = [];
  for (let n = m.seats.min; n <= m.seats.max; n += m.teams?.length ?? 1) out.push(n);
  return out;
}

/** The fewest seats that hold `n`, or the most the game has. */
export function seatsFor(m: Pick<Manifest, 'seats' | 'teams'>, n: number): number {
  const { min, max } = m.seats;
  const step = m.teams?.length ?? 1;
  return Math.min(max, Math.max(min, Math.ceil(n / step) * step));
}

/** Whether a match of this kind can count on the board. */
export const counts = (b: ManifestBoard, kind: MatchKind) => !b.only || b.only.includes(kind);

/** Whether any of a game's boards can be reached in this kind of match. */
export const ranks = (m: Manifest, kind: MatchKind) =>
  matchKinds(m).includes(kind) && m.boards.some((b) => counts(b, kind));

/** Whether an author can supply content for this game's daily matches. */
export const takesContent = (m: Pick<Manifest, 'daily'>) => !!m.daily && !m.daily.seeded;

/**
 * The numbers a scored entry ranks by, with server-measured time filled in.
 * Both follow `board.order`.
 */
export function rankBy(
  board: ManifestBoard,
  entry: Exclude<BoardEntry, { kind: 'votes' }>,
  durationMs: number,
): { value: number; tiebreak: number } {
  const value = entry.kind === 'time' ? durationMs : entry.value;
  if (board.kind !== 'score' || board.tiebreak !== 'time') {
    return { value, tiebreak: entry.tiebreak };
  }
  return { value, tiebreak: board.order === 'asc' ? durationMs : -durationMs };
}
