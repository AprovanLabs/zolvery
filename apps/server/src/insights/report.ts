// Totals of one day of play across every player. Nothing here names a player.
import { createHash } from 'node:crypto';
import { traitsOf } from 'zolvery/browse';
import { type GameSummary, type PopularityReport, type Traits, tenureOf } from 'zolvery/platform';
import { addDays, daysBetween, periodEnd } from 'zolvery/runtime';
import type { Total } from '../core/totals';
import type { ServerEvent } from '../flags/posthog';
import type { MatchOutline, MoveTimes } from '../matches/service';
import { type Played, playedTogether } from '../usage/score';
import type { Raters } from '../usage/service';
import { type Behind, EVERYONE, type Minimum, minimum } from './minimum';
import { type Around, BROADER, habits, mean, pairs, rate, sitters, tally, wayOf } from './played';
import { popularityOf } from './popularity';

export const DAY_EVENT = 'zolvery daily players';
export const GAME_EVENT = 'zolvery daily game';
export const MATCHES_EVENT = 'zolvery daily matches';
export const GROUP_EVENT = 'zolvery daily group';
export const TOTAL_EVENT = 'zolvery daily total';

/** Days of play a report looks back over. */
export const LOOKBACK = 60;
/** Days the running figures cover. */
export const WINDOW = 28;

/** Days of matches read to tell how each player plays. */
export const WEEK = 7;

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

/** Days from each day to `day`, worked out once. */
function ager(day: string) {
  const known = new Map<string, number>();
  return (d: string) => {
    let n = known.get(d);
    if (n === undefined) {
      n = daysBetween(d, day);
      known.set(d, n);
    }
    return n;
  };
}

/** How many platform days before `day` a moment fell. */
const agesAt = (day: string) => {
  const start = dayStart(day);
  return (at: number) => -Math.floor((at - start) / 86_400_000) || 0;
};

function agesOf(rows: readonly Played[], day: string, by: (r: Played) => string) {
  const out = new Map<string, Ages>();
  const since = ager(day);
  for (const r of rows) {
    const age = since(r.day);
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

/** Who played and who came back. Return rates wait for enough players. */
export function returns(ages: Ages, min: Minimum): Traits {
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
  let r1 = 0;
  let r1Back = 0;
  let r7 = 0;
  let r7Back = 0;
  let before = 0;
  let kept = 0;
  let back = 0;
  let fresh7 = 0;
  let regular = 0;
  let frequent = 0;
  for (const a of ages.values()) {
    let first = 0;
    let n = 0;
    let now = false;
    let then = false;
    for (const x of a) {
      if (x > first) first = x;
      if (x < WINDOW) n++;
      if (x < 7) now = true;
      else if (x < 14) then = true;
    }
    if (a.has(0)) {
      players++;
      if (first === 0) fresh++;
    }
    if (now) week++;
    if (n) {
      month++;
      days += n;
      if (n > 1) repeat++;
      if (n >= 3) regular++;
      if (n >= 8) frequent++;
    }
    if (then) before++;
    if (now && then) kept++;
    else if (now && first < 7) fresh7++;
    else if (now) back++;
    // The same over a week of cohorts, which says something while few players arrive.
    if (first >= 1 && first <= 7) {
      r1++;
      if (a.has(first - 1)) r1Back++;
    }
    if (first >= 7 && first <= 13) {
      r7++;
      if (within(a, first - 7, first - 1)) r7Back++;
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
    min.only(size, {
      [`${name}_cohort`]: size,
      [`${name}_returned`]: back,
      [`${name}_rate`]: rate(back, size),
    });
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
    ...cohort('d1_week', r1, r1Back),
    ...cohort('d7_week', r7, r7Back),
    regular_players: regular,
    frequent_players: frequent,
    stickiness: rate(days / WINDOW, month),
    last_week_players: before,
    kept_players: kept,
    lapsed_players: before - kept,
    week_new_players: fresh7,
    returned_players: back,
  };
}
/** Traits of games that players are grouped by. */
const FACETS = [
  'category',
  'tag',
  'styles',
  'length',
  'maker',
  'players',
  'leaderboard',
  'has_leaderboard',
  'has_daily',
  'has_bots',
  'has_online',
  'realtime',
  'in_person',
  'coop',
  'liked_band',
] as const;

export interface DayInput {
  day: string;
  /** Public games. */
  games: readonly GameSummary[];
  /** Play over the `LOOKBACK` days ending on `day`. */
  rows: readonly Played[];
  /** Matches started on `day`. */
  matches: readonly MatchOutline[];
  /** Matches started in the `WEEK` days ending on `day`, that day's included. */
  week?: readonly MatchOutline[];
  times?: ReadonlyMap<string, MoveTimes>;
  /** Ratings, favorites, and trends of games. */
  popularity?: PopularityReport;
  /** Some of the players who rated each game, to count them once across games. */
  raters?: ReadonlyMap<string, Raters>;
  /** When each game joined the catalog. */
  since?: ReadonlyMap<string, number>;
  /** When each account among players and sitters joined. Others are guests. */
  joined?: ReadonlyMap<string, number>;
  /** Accounts that joined lately, whether or not they played. */
  arrivals?: ReadonlyMap<string, number>;
  /** Totals other features offered. */
  totals?: readonly Total[];
  /** The plan of each player, when plans are told apart. */
  plans?: ReadonlyMap<string, string>;
  /** Smallest number of players a figure is given for. */
  least: number;
  /** Most games, and most groups of matches, reported one by one. */
  most: number;
  /** Most groups of players, and most totals of single games. Defaults to `most`. */
  splits?: number;
}

/** The first day of play a report on `day` reads. */
export const lookbackFrom = (day: string) => addDays(day, 1 - LOOKBACK);
/** Days of new accounts a report reads. */
export const ARRIVALS = 14;

function into<K, V>(map: Map<K, V[]>, k: K, v: V) {
  const list = map.get(k);
  if (list) list.push(v);
  else map.set(k, [v]);
}

/** The value met most often, the first by name among equals. */
function leading(counts: Map<string, number>) {
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
}

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** How many accounts joined and how many of them went on to play. */
function activation(
  arrivals: ReadonlyMap<string, number>,
  everyone: Ages,
  day: string,
  min: Minimum,
) {
  let today = 0;
  let todayPlayed = 0;
  let week = 0;
  let cohort = 0;
  let active = 0;
  let stayed = 0;
  const ageAt = agesAt(day);
  for (const [id, at] of arrivals) {
    const age = ageAt(at);
    const a = everyone.get(id) ?? new Set<number>();
    if (age === 0) {
      today++;
      if (a.has(0)) todayPlayed++;
    }
    if (age >= 0 && age < 7) week++;
    if (age >= 6 && age < 13) {
      cohort++;
      if (within(a, age - 6, LOOKBACK)) active++;
      if ([...a].filter((x) => x >= age - 6).length > 1) stayed++;
    }
  }
  return {
    signups: today,
    signups_played: todayPlayed,
    week_signups: week,
    ...min.only(cohort, {
      signup_cohort: cohort,
      activated: active,
      activation_rate: rate(active, cohort),
      activated_again: stayed,
    }),
  };
}

export function dayReport(input: DayInput) {
  const { day, games, matches, plans, least, most, joined } = input;
  const min = minimum(least);
  const popular = popularityOf(input.popularity, min, input.raters);
  const start = dayStart(day);
  const at = start + 12 * 3600_000;
  const events: ServerEvent[] = [];
  /** Every event says how many players are behind it. Those with too few are dropped. */
  const add = (event: string, key: string, behind: Behind, properties: Traits) => {
    if (min.enough(behind))
      events.push({
        event,
        at,
        uuid: uuidOf(`${event} ${day} ${key}`),
        properties: { app: 'zolvery-server', day, ...properties },
      });
  };

  const known = new Map(games.map((g) => [g.slug, g]));
  const traits = new Map<string, Traits>();
  const of = (slug: string) => {
    let t = traits.get(slug);
    if (!t) {
      t = { ...traitsOf(known.get(slug)!), ...popular.game(slug) };
      traits.set(slug, t);
    }
    return t;
  };
  const counted = input.rows.filter((r) => known.has(r.game));
  const played = matches.filter((m) => known.has(m.game));
  const week = (input.week ?? matches).filter((m) => known.has(m.game));
  const around: Around = {
    teams: (slug) => known.get(slug)?.manifest.teams?.length,
    times: input.times,
    account: joined && ((id) => joined.has(id)),
    min,
  };
  const ago = ager(day);
  const ageAt = agesAt(day);
  const ageOf = (r: Played) => ago(r.day);

  const everyone: Ages = agesOf(counted, day, () => 'all').get('all') ?? new Map();
  const tried = new Map<string, number>();
  const mine = new Map<string, Played[]>();
  let served = 0;
  let recent = 0;
  for (const r of counted) {
    if (r.day === day) bump(tried, r.player);
    into(mine, r.player, r);
    if (ageOf(r) < WINDOW) {
      recent++;
      if (r.served) served++;
    }
  }
  // Streaks of those who played on the day.
  let streak3 = 0;
  let streak7 = 0;
  let yesterday = 0;
  for (const a of everyone.values()) {
    let n = 0;
    while (a.has(n)) n++;
    if (n >= 2) yesterday++;
    if (n >= 3) streak3++;
    if (n >= 7) streak7++;
  }
  const breadth = new Map<string, number>();
  const kinds = new Map<string, number>();
  for (const [p, list] of mine) {
    const g = new Set(list.filter((r) => ageOf(r) < WINDOW).map((r) => r.game));
    if (!g.size) continue;
    breadth.set(p, g.size);
    kinds.set(p, new Set([...g].map((s) => of(s).category)).size);
  }
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  const all = tally(played, around);
  const sitWeek = sitters(week);
  add(DAY_EVENT, 'all', EVERYONE, {
    segment: 'all',
    ...returns(everyone, min),
    games_per_player: mean(sum(tried), tried.size),
    games_played: new Set(counted.filter((r) => r.day === day).map((r) => r.game)).size,
    games_listed: games.length,
    month_games_played: new Set(counted.filter((r) => ageOf(r) < WINDOW).map((r) => r.game)).size,
    month_games_per_player: mean(sum(breadth), breadth.size),
    categories_per_player: mean(sum(kinds), kinds.size),
    device_share: recent ? rate(recent - served, recent) : 0,
    streak_2: yesterday,
    streak_3: streak3,
    streak_7: streak7,
    ...(input.arrivals ? activation(input.arrivals, everyone, day, min) : {}),
    matches_started: all.started,
    matches_finished: all.finished,
    match_players: all.match_players,
    ...(joined ? { match_guests: all.match_guests } : {}),
    week_matches_started: week.length,
    week_match_players: sitWeek.size,
    week_online_players: sitters(week.filter((m) => !m.solo)).size,
    ...pairs(week),
    ...popular.over(known.keys(), everyone.size),
  });
  if (plans)
    for (const [plan, ages] of agesOf(
      counted.filter((r) => plans.has(r.player)),
      day,
      (r) => plans.get(r.player)!,
    )) {
      const figures = returns(ages, min);
      add(DAY_EVENT, `plan ${plan}`, figures.month_players as number, {
        segment: plan,
        ...figures,
      });
    }

  // Groups of players, by what they play and by who they are as players.
  const groups: { by: string; value: string; figures: Traits }[] = [];
  const group = (by: string, value: string, ages: Ages, extra: Traits = {}) => {
    const figures = returns(ages, min);
    // Groups drawn from this week's matches hold only this week's players.
    if (by.startsWith('week_'))
      for (const k of Object.keys(figures)) if (/^d\d/.test(k)) delete figures[k];
    if (min.enough(figures.month_players as number))
      groups.push({ by, value, figures: { ...figures, ...extra } });
  };
  const byGameRows = new Map<string, Played[]>();
  for (const r of counted) into(byGameRows, r.game, r);
  const weekByGame = new Map<string, MatchOutline[]>();
  for (const m of week) into(weekByGame, m.game, m);
  const perGameAges = agesOf(counted, day, (r) => r.game);
  const weekSums = new Map<string, Record<string, number>>();
  for (const [slug, list] of weekByGame) weekSums.set(slug, tally(list, around));
  for (const facet of FACETS) {
    const members = new Map<string, string[]>();
    for (const slug of byGameRows.keys()) {
      const v = of(slug)[facet];
      for (const x of Array.isArray(v) ? v : [v]) into(members, String(x), slug);
    }
    for (const [value, slugs] of members) {
      const ages: Ages = new Map();
      const t: Record<string, number> = { started: 0, finished: 0, seconds: 0, decided: 0, won: 0 };
      const sat = new Set<string>();
      for (const slug of slugs) {
        for (const [p, a] of perGameAges.get(slug) ?? []) {
          const had = ages.get(p);
          if (had) for (const x of a) had.add(x);
          else ages.set(p, new Set(a));
        }
        const w = weekSums.get(slug);
        if (w) for (const k of Object.keys(t)) t[k] += w[k] ?? 0;
        if (!min.enough(sat.size))
          for (const m of weekByGame.get(slug) ?? []) for (const p of m.players) sat.add(p);
      }
      group(facet, value, ages, {
        games: slugs.length,
        ...min.only(sat.size, {
          week_started: t.started,
          week_finished: t.finished,
          week_seconds: t.seconds,
          week_decided: t.decided,
          week_won: t.won,
        }),
        ...popular.over(slugs, ages.size, facet === 'category' ? value : undefined),
      });
    }
  }
  const sorts = new Map<string, Map<string, Ages>>();
  const sort = (by: string, value: string | undefined, p: string) => {
    if (value === undefined) return;
    let m = sorts.get(by);
    if (!m) {
      m = new Map();
      sorts.set(by, m);
    }
    let ages = m.get(value);
    if (!ages) {
      ages = new Map();
      m.set(value, ages);
    }
    ages.set(p, everyone.get(p)!);
  };
  const habit = habits(week);
  const gateways = new Map<string, Ages>();
  for (const [p, list] of mine) {
    const ages = everyone.get(p);
    if (!ages) continue;
    const first = Math.max(...ages);
    const opening = list.filter((r) => ageOf(r) === first);
    const opened = new Map<string, number>();
    for (const r of opening) bump(opened, String(of(r.game).category));
    sort('first_category', leading(opened), p);
    sort('first_has_leaderboard', String(opening.some((r) => of(r.game).has_leaderboard)), p);
    if (opening.length === 1) {
      const g = opening[0].game;
      let m = gateways.get(g);
      if (!m) {
        m = new Map();
        gateways.set(g, m);
      }
      m.set(p, ages);
    }
    const came = joined?.get(p);
    if (came !== undefined) sort('tenure', tenureOf(ageAt(came)), p);
    const n = breadth.get(p);
    if (!n) continue;
    sort('breadth', n === 1 ? '1' : n <= 3 ? '2-3' : n <= 9 ? '4-9' : '10+', p);
    const lately = list.filter((r) => ageOf(r) < WINDOW);
    const on = lately.filter((r) => r.served).length;
    sort('where', !on ? 'device' : on === lately.length ? 'server' : 'both', p);
    const liked = new Map<string, number>();
    for (const r of lately) bump(liked, String(of(r.game).category));
    sort('main_category', leading(liked), p);
    if (within(ages, 0, WEEK - 1)) {
      const h = habit.get(p) ?? new Set<string>();
      sort('week_opponents', h.has('people') ? 'people' : h.has('bots') ? 'bots' : 'solo', p);
      sort('week_daily', String(h.has('daily')), p);
      sort('week_ranked', String(h.has('ranked')), p);
    }
  }
  for (const [by, m] of sorts) for (const [value, ages] of m) group(by, value, ages);
  groups
    .sort((a, b) => (b.figures.player_days as number) - (a.figures.player_days as number))
    .slice(0, input.splits ?? most)
    .forEach(
      (g) =>
        void add(GROUP_EVENT, `${g.by} ${g.value}`, g.figures.month_players as number, {
          by: g.by,
          value: g.value,
          ...g.figures,
        }),
    );

  const byGame = new Map<string, MatchOutline[]>();
  for (const m of played) into(byGame, m.game, m);
  const perGame = [...perGameAges]
    .map(([slug, ages]) => ({ slug, figures: returns(ages, min) }))
    .filter((g) => min.enough(g.figures.month_players as number))
    .sort((a, b) => (b.figures.player_days as number) - (a.figures.player_days as number))
    .slice(0, most);
  const shown = new Set(perGame.map((g) => g.slug));
  const near = playedTogether(
    [...mine].flatMap(([player, list]) =>
      [...new Set(list.map((r) => r.game))]
        .filter((g) => shown.has(g))
        .map((game) => ({ game, player })),
    ),
    Math.max(min.least, 10),
    3,
  );
  for (const { slug, figures } of perGame) {
    const list = byGame.get(slug) ?? [];
    const lately = byGameRows.get(slug)!.filter((r) => ageOf(r) < WINDOW);
    const gate = gateways.get(slug);
    const came = input.since?.get(slug);
    const extra: Traits = {
      player_share: rate(figures.month_players as number, breadth.size),
      device_share: rate(lately.filter((r) => !r.served).length, lately.length),
    };
    if (came) extra.age_days = Math.max(0, Math.floor((start - came) / 86_400_000));
    if (near.get(slug)?.length) extra.played_with = near.get(slug)!;
    if (gate) {
      const { month_players, repeat_rate } = returns(gate, min);
      Object.assign(
        extra,
        min.only(month_players as number, {
          gateway_players: month_players,
          gateway_repeat_rate: repeat_rate,
        }),
      );
    }
    const t = weekSums.get(slug);
    if (input.week && t && min.enough(t.match_players)) {
      for (const k of [
        'started',
        'finished',
        'closed',
        'forfeits',
        'seconds',
        'median_seconds',
        'decided',
        'won',
        'replays',
      ])
        if (t[k] !== undefined) extra[`week_${k}`] = t[k];
    }
    add(GAME_EVENT, slug, figures.month_players as number, {
      ...of(slug),
      ...figures,
      ...extra,
      ...min.only(sitters(list).size, () => tally(list, around)),
    });
  }

  // Every match, by how it was played, so games too small to report alone still count.
  const who = (m: MatchOutline) => m.players;
  const ways = min.split(
    played,
    [
      (m) => {
        const { category, has_leaderboard, realtime } = of(m.game);
        return { ...wayOf(m), category, has_leaderboard, realtime };
      },
      ...BROADER,
    ],
    who,
    most,
  );
  for (const g of ways.groups)
    add(MATCHES_EVENT, g.key, g.players, { ...g.about, ...tally(g.list, around) });

  const total = (what: string, about: Traits, behind: Behind, figures: Record<string, number>) =>
    add(TOTAL_EVENT, `${what} ${JSON.stringify(about)}`, behind, { what, ...about, ...figures });
  // The whole week in fewer groups, so matches that take days are seen finished.
  if (input.week)
    for (const g of min.split(week, [wayOf, ...BROADER], who, most).groups)
      total('week_matches', g.about, g.players, tally(g.list, { ...around, times: undefined }));
  const hours = new Array<number>(24).fill(0);
  for (const m of played) hours[new Date(m.startedAt).getUTCHours()]++;
  total(
    'hours',
    {},
    all.match_players,
    Object.fromEntries(hours.map((n, h) => [`h${String(h).padStart(2, '0')}`, n])),
  );

  // Totals of other features, across all games and for each game with enough players.
  const across = new Map<string, Offered>();
  const each = new Map<string, Offered & { game: string }>();
  for (const t of input.totals ?? []) {
    if (t.game !== undefined && !known.has(t.game)) continue;
    const about = t.about ?? {};
    const key = `${t.what} ${JSON.stringify(about)}`;
    gather(across, key, () => ({ what: t.what, about, parts: new Map() }), t);
    if (t.game !== undefined) {
      const game = t.game;
      gather(each, `${game} ${key}`, () => ({ what: t.what, about, game, parts: new Map() }), t);
    }
  }
  let sent = 0;
  for (const t of each.values()) {
    if (sent >= (input.splits ?? most)) break;
    const figures: Record<string, number> = {};
    let behind = 0;
    for (const p of t.parts.values()) {
      const n = sizeOf(p);
      if (!min.enough(n)) continue;
      Object.assign(figures, p.figures);
      behind = Math.max(behind, n);
    }
    if (!min.enough(behind)) continue;
    sent++;
    total(t.what, { ...t.about, game: t.game, category: of(t.game).category }, behind, figures);
  }
  for (const t of across.values()) {
    const figures: Record<string, number> = {};
    for (const p of t.parts.values())
      Object.assign(
        figures,
        p.plain
          ? min.only(
              sizeOf(p),
              p.figures,
              Object.fromEntries(p.plain.map((k) => [k, p.figures[k] ?? 0])),
            )
          : p.figures,
      );
    total(t.what, { ...t.about, game: 'all' }, EVERYONE, figures);
  }
  return events;
}

/** One part of a total other features offered. */
interface Part {
  figures: Record<string, number>;
  ids: Set<string>;
  /** The largest count given without ids, which never overstates the players of several games. */
  count: number;
  plain?: readonly string[];
}
interface Offered {
  what: string;
  about: Traits;
  parts: Map<string, Part>;
}
const sizeOf = (p: Part) => Math.max(p.ids.size, p.count);

function gather<O extends Offered>(all: Map<string, O>, key: string, make: () => O, t: Total) {
  let o = all.get(key);
  if (!o) {
    o = make();
    all.set(key, o);
  }
  const name = Object.keys(t.figures).sort().join(' ');
  let p = o.parts.get(name);
  if (!p) {
    p = { figures: {}, ids: new Set(), count: 0, plain: t.plain };
    o.parts.set(name, p);
  }
  for (const [k, n] of Object.entries(t.figures)) p.figures[k] = (p.figures[k] ?? 0) + Number(n);
  if (typeof t.players === 'number') p.count = Math.max(p.count, t.players);
  else for (const id of t.players ?? []) p.ids.add(id);
}
