import type { Setting } from '../api';
import { VERSUS } from '../realtime/link';
import { check, checkPeriod, checkSetting, isId, isInt, isObject, isText, oneOf } from './check';
import { periodKey } from './day';
import {
  type BoardEntry,
  CARRY_WAIT,
  LIMITS,
  type Manifest,
  type ManifestBoard,
  type MatchConfig,
  type MatchKind,
  RUNTIME_VERSION,
  type VoteManifest,
} from './protocol';
import { TEAM_NAMES } from './teams';

const int = (v: unknown, fallback: number, max: number, what: string): number => {
  if (v === undefined) return fallback;
  check(isInt(v, 1, max), `${what} must be a whole number from 1 to ${max}`);
  return v;
};

const KINDS: readonly MatchKind[] = ['daily', 'solo', 'online'];

const STYLES = ['pick', 'rate', 'split', 'play'] as const;
const LABELS = ['Meh', 'Good', 'Great'];

/** Vote rules of a board with a style. */
function styled(id: string, v: any, period: unknown, deal: any): VoteManifest['votes'] {
  const style = oneOf(v.style, STYLES, 'pick', 'style');
  check(period !== 'all', `${id} needs a period such as day or week`);
  check(v.tally === undefined || v.tally === 'average', `${id} ranks by average`);
  check(v.start === undefined, `${id} takes no start with a style`);
  let labels: string[] | undefined;
  let range: [number, number] = [0, 1];
  if (style === 'rate') {
    labels = v.labels ?? LABELS;
    check(
      Array.isArray(labels) && isInt(labels.length, 2, 5) && labels.every((l) => isText(l, 16)),
      `${id} needs 2 to 5 labels of at most 16 characters`,
    );
    labels = labels.slice();
    range = [1, labels.length];
  } else check(v.labels === undefined, `Only rate takes labels in ${id}`);
  if (v.range !== undefined) {
    check(Array.isArray(v.range) && v.range.length === 2, `Invalid vote range in ${id}`);
    const [min, max] = v.range;
    if (style === 'play') {
      check(isInt(min, -100, 100) && isInt(max, min + 1, 100), `Invalid vote range in ${id}`);
      range = [min, max];
    } else check(min === range[0] && max === range[1], `${style} in ${id} sets its own range`);
  }
  check(v.ask === undefined || isText(v.ask, 80), `ask in ${id} is at most 80 characters`);
  check(
    v.unit === undefined || (style === 'play' && isText(v.unit, 20)),
    `unit in ${id} is a short word for play`,
  );
  const j = v.judging ?? {};
  check(
    isObject(j) && (j.after === undefined || typeof j.after === 'boolean'),
    `Invalid judging in ${id}`,
  );
  const hours = j.hours ?? (j.after ? 24 : style === 'play' ? 0 : 12);
  check(isInt(hours, j.after ? 1 : 0, 168), `judging.hours in ${id} is from 0 to 168`);
  let batch = 1;
  if (style === 'pick') {
    batch = v.batch ?? 2;
    check(isInt(batch, 2, 4), `batch in ${id} is from 2 to 4`);
  } else if (style === 'play') batch = deal.count;
  else check(v.batch === undefined || v.batch === 1, `${style} in ${id} shows one entry at a time`);
  const entrantsOnly = v.entrantsOnly ?? style !== 'play';
  check(typeof entrantsOnly === 'boolean', `entrantsOnly in ${id} must be true or false`);
  return {
    style,
    range,
    perPlayer: style === 'play' ? batch : int(v.perPlayer, 8, 100, 'perPlayer'),
    ...(v.perEntry === undefined ? {} : { perEntry: int(v.perEntry, 0, 1e6, 'perEntry') }),
    tally: 'average',
    minimum: int(v.minimum, style === 'split' ? 4 : 2, 1000, 'minimum'),
    batch,
    entrantsOnly,
    ...(v.ask === undefined ? {} : { ask: v.ask as string }),
    ...(labels ? { labels } : {}),
    ...(v.unit === undefined ? {} : { unit: v.unit as string }),
    judging: { ...(j.after ? { after: true } : {}), hours },
    ...(v.showcase === undefined ? {} : { showcase: int(v.showcase, 0, 20, 'showcase') }),
  };
}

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
    const format =
      b.format === undefined
        ? {}
        : {
            format: oneOf(b.format, ['text', 'verse', 'list', 'tags'] as const, 'text', 'format'),
          };
    check(
      (v?.style === 'play') === (b.deal !== undefined),
      `${b.id} needs both deal and style play`,
    );
    if (isObject(v) && v.style !== undefined) {
      let deal: VoteManifest['deal'];
      if (b.deal !== undefined) {
        check(isObject(b.deal), `Invalid deal in ${b.id}`);
        const count = int(b.deal.count ?? null, 0, LIMITS.dealt, 'deal.count');
        deal = {
          count,
          ...(b.deal.each === undefined ? {} : { each: int(b.deal.each, 0, count, 'deal.each') }),
        };
      }
      return {
        ...base,
        ranking,
        kind: 'votes',
        votes: styled(b.id, v, base.period, deal),
        ...format,
        ...(deal ? { deal } : {}),
      };
    }
    check(isObject(v) && Array.isArray(v.range), `${b.id} needs vote rules`);
    check(
      ['ask', 'labels', 'unit', 'judging', 'showcase'].every((k) => v[k] === undefined),
      `${b.id} needs a style for ask, labels, unit, judging, or showcase`,
    );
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
      ...format,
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
  const dealing = boards.filter((b) => b.kind === 'votes' && b.deal);
  check(
    !dealing.length || (dealing.length === 1 && max === 1 && !m.realtime),
    'A game deals entries on one board, for one seat, in turns',
  );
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
    check(
      Array.isArray(m.teams) &&
        isInt(m.teams.length, 2, TEAM_NAMES.length) &&
        m.teams.every((n: unknown) => isText(n, 20)),
      `A game has 2 to ${TEAM_NAMES.length} teams, each with a name of at most 20 characters`,
    );
    const n = m.teams.length;
    check(
      min % n === 0 && max % n === 0 && max >= n * 2,
      `With ${n} teams, seats must start and end on multiples of ${n} and reach at least ${n * 2}`,
    );
    check(!m.daily, 'A game with teams has no daily match');
    check(!m.coop, 'A cooperative game has one side, so it has no teams');
  }

  check(Array.isArray(m.moves) && m.moves.length <= LIMITS.moves, 'Invalid moves');
  check(m.moves.every(isId), 'Move names must be short identifiers');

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

/** The board that deals entries into a game's matches. */
export const dealOf = (m: Pick<Manifest, 'boards'>): VoteManifest | undefined =>
  m.boards.find((b): b is VoteManifest => b.kind === 'votes' && !!b.deal);

/** Whether a game's daily matches only make entries for others to vote on. */
export const entersVote = (m: Pick<Manifest, 'boards'>) => {
  const boards = m.boards.filter((b) => counts(b, 'daily'));
  return boards.length > 0 && boards.every((b) => b.kind === 'votes');
};

/** How often a game's daily match renews. */
export type Cadence = 'day' | 'week' | 'month';

/**
 * A game whose daily matches only make one entry for a weekly or monthly
 * judged round renews with that round. Games that deal entries keep a match
 * each day, so players can try what others added since.
 */
export function cadenceOf(m: Pick<Manifest, 'boards'>): Cadence {
  const boards = m.boards.filter((b) => counts(b, 'daily'));
  const p = boards[0]?.period;
  if (p !== 'week' && p !== 'month') return 'day';
  return boards.every((b) => b.kind === 'votes' && !!b.votes.style && !b.deal && b.period === p)
    ? p
    : 'day';
}

/** The first day of the stretch of `cadenceOf` holding `day`. Matches and attempts are kept under it. */
export function cadenceDay(m: Pick<Manifest, 'boards'>, day: string): string {
  const c = cadenceOf(m);
  return c === 'week' ? periodKey(c, day)!.slice(1) : c === 'month' ? `${day.slice(0, 7)}-01` : day;
}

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
