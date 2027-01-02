// Totals of one day of play across every player. Nothing here names a player.
import { createHash } from 'node:crypto';
import { traitsOf } from 'zolvery/browse';
import { endingOf, type GameSummary, lineupOf, secondsOf, type Traits } from 'zolvery/platform';
import { addDays, daysBetween, periodEnd } from 'zolvery/runtime';
import type { ServerEvent } from '../flags/posthog';
import type { MatchOutline } from '../matches/service';
import { kindOf } from '../telemetry';
import type { Played } from '../usage/score';

export const DAY_EVENT = 'zolvery daily players';
export const GAME_EVENT = 'zolvery daily game';
export const MATCHES_EVENT = 'zolvery daily matches';

/** Days of play a report looks back over. */
export const LOOKBACK = 60;
/** Days the running figures cover. */
export const WINDOW = 28;

const rate = (n: number, of: number) => Math.round((n / of) * 1000) / 1000;

/** When a platform day begins. */
export const dayStart = (day: string) =>
  periodEnd('day', Date.parse(`${day}T00:00:00Z`))! - 86_400_000;

/** The same UUID for the same name, so a report sent twice counts once. */
export function uuidOf(name: string) {
  const h = createHash('sha256').update(name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** For each player, how many days before the report's day they played. */
type Ages = Map<string, Set<number>>;

function agesOf(rows: readonly Played[], day: string, by: (r: Played) => string) {
  const out = new Map<string, Ages>();
  for (const r of rows) {
    const age = daysBetween(r.day, day);
    if (age < 0 || age >= LOOKBACK) continue;
    const k = by(r);
    let ages = out.get(k);
    if (!ages) {
      ages = new Map();
      out.set(k, ages);
    }
    let mine = ages.get(r.player);
    if (!mine) {
      mine = new Set();
      ages.set(r.player, mine);
    }
    mine.add(age);
  }
  return out;
}

const within = (ages: Set<number>, from: number, to: number) => {
  for (const a of ages) if (a >= from && a <= to) return true;
  return false;
};

/** Who played and who came back. `least` is the smallest group a return rate is given for. */
export function returns(ages: Ages, least: number): Traits {
  let players = 0;
  let fresh = 0;
  let week = 0;
  let month = 0;
  let repeat = 0;
  let days = 0;
  let d1 = 0;
  let d1Back = 0;
  let w1 = 0;
  let w1Back = 0;
  let m1 = 0;
  let m1Back = 0;
  for (const a of ages.values()) {
    const first = Math.max(...a);
    if (a.has(0)) {
      players++;
      if (first === 0) fresh++;
    }
    if (within(a, 0, 6)) week++;
    const n = [...a].filter((x) => x < WINDOW).length;
    if (n) {
      month++;
      days += n;
      if (n > 1) repeat++;
    }
    // Each cohort is counted once, on the day its wait ends.
    if (first === 1) {
      d1++;
      if (a.has(0)) d1Back++;
    } else if (first === 7) {
      w1++;
      if (a.size > 1) w1Back++;
    } else if (first === 30) {
      m1++;
      if (within(a, 0, 6)) m1Back++;
    }
  }
  const cohort = (name: string, size: number, back: number): Traits =>
    size >= least
      ? { [`${name}_cohort`]: size, [`${name}_returned`]: back, [`${name}_rate`]: rate(back, size) }
      : {};
  return {
    players,
    new_players: fresh,
    returning_players: players - fresh,
    week_players: week,
    month_players: month,
    player_days: days,
    repeat_players: repeat,
    repeat_rate: month ? rate(repeat, month) : 0,
    days_per_player: month ? Math.round((days / month) * 100) / 100 : 0,
    ...cohort('d1', d1, d1Back),
    ...cohort('d7', w1, w1Back),
    ...cohort('d30', m1, m1Back),
  };
}

/** Counts matches that went the same way. */
function tally(list: readonly MatchOutline[], teams?: number): Traits {
  const done = list.filter((m) => m.status === 'finished' && m.result);
  const out: Traits = {
    started: list.length,
    finished: done.length,
    forfeits: done.filter((m) => m.result!.forfeit !== undefined).length,
    moves: list.reduce((n, m) => n + m.moves, 0),
    seconds: done.reduce((n, m) => n + secondsOf((m.endedAt ?? m.startedAt) - m.startedAt), 0),
  };
  // Whether the one person in a match won.
  const alone = done.filter((m) => m.seats - m.bots === 1);
  if (alone.length) {
    out.decided = alone.length;
    out.won = alone.filter((m) => endingOf(m.result!, m.person, m.seats, teams) === 'won').length;
  }
  return out;
}

export interface DayInput {
  day: string;
  /** Public games. */
  games: readonly GameSummary[];
  /** Play over the `LOOKBACK` days ending on `day`. */
  rows: readonly Played[];
  /** Matches started on `day`. */
  matches: readonly MatchOutline[];
  /** More about each game, such as its ratings. */
  more?: ReadonlyMap<string, Traits>;
  /** The plan of each player, when plans are told apart. */
  plans?: ReadonlyMap<string, string>;
  /** Smallest number of players a figure is given for. */
  least: number;
  /** Most games, and most groups of matches, reported one by one. */
  most: number;
}

/** The first day of play a report on `day` reads. */
export const lookbackFrom = (day: string) => addDays(day, 1 - LOOKBACK);

export function dayReport({ day, games, rows, matches, more, plans, least, most }: DayInput) {
  const at = dayStart(day) + 12 * 3600_000;
  const events: ServerEvent[] = [];
  const add = (event: string, key: string, properties: Traits) =>
    events.push({
      event,
      at,
      uuid: uuidOf(`${event} ${day} ${key}`),
      properties: { app: 'zolvery-server', day, ...properties },
    });

  const known = new Map(games.map((g) => [g.slug, g]));
  const traits = new Map<string, Traits>();
  const of = (slug: string) => {
    let t = traits.get(slug);
    if (!t) {
      t = traitsOf(known.get(slug)!);
      traits.set(slug, t);
    }
    return t;
  };
  const counted = rows.filter((r) => known.has(r.game));
  const played = matches.filter((m) => known.has(m.game));

  const everyone = agesOf(counted, day, () => 'all').get('all') ?? new Map();
  const tried = new Map<string, number>();
  for (const r of counted) if (r.day === day) tried.set(r.player, (tried.get(r.player) ?? 0) + 1);
  add(DAY_EVENT, 'all', {
    segment: 'all',
    ...returns(everyone, least),
    games_per_player: tried.size
      ? Math.round(([...tried.values()].reduce((a, b) => a + b, 0) / tried.size) * 100) / 100
      : 0,
    games_played: new Set(counted.filter((r) => r.day === day).map((r) => r.game)).size,
  });
  if (plans)
    for (const [plan, ages] of agesOf(
      counted.filter((r) => plans.has(r.player)),
      day,
      (r) => plans.get(r.player)!,
    ))
      if (ages.size >= least)
        add(DAY_EVENT, `plan ${plan}`, { segment: plan, ...returns(ages, least) });

  const byGame = new Map<string, MatchOutline[]>();
  for (const m of played) {
    const list = byGame.get(m.game);
    if (list) list.push(m);
    else byGame.set(m.game, [m]);
  }
  const perGame = [...agesOf(counted, day, (r) => r.game)]
    .map(([slug, ages]) => ({ slug, figures: returns(ages, least) }))
    .filter((g) => (g.figures.month_players as number) >= least)
    .sort((a, b) => (b.figures.player_days as number) - (a.figures.player_days as number))
    .slice(0, most);
  for (const { slug, figures } of perGame) {
    const list = byGame.get(slug) ?? [];
    add(GAME_EVENT, slug, {
      ...of(slug),
      ...more?.get(slug),
      ...figures,
      ...(list.length >= least ? tally(list, known.get(slug)!.manifest.teams?.length) : {}),
    });
  }

  // Every match, by how it was played, so games too small to report alone still count.
  const groups = new Map<string, { about: Traits; list: MatchOutline[] }>();
  for (const m of played) {
    const { category, has_leaderboard, realtime } = of(m.game);
    const { seats: _, bots: __, ...lineup } = lineupOf(m);
    const about: Traits = {
      kind: kindOf(m),
      ...lineup,
      matched: m.matched,
      online: !m.solo,
      category,
      has_leaderboard,
      realtime,
    };
    const key = JSON.stringify(about);
    const g = groups.get(key);
    if (g) g.list.push(m);
    else groups.set(key, { about, list: [m] });
  }
  const largest = [...groups].sort((a, b) => b[1].list.length - a[1].list.length).slice(0, most);
  for (const [key, g] of largest) add(MATCHES_EVENT, key, { ...g.about, ...tally(g.list) });
  return events;
}
