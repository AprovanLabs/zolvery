import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  dayRef,
  type EntryRef,
  type GameDetail,
  type LiveMatch,
  type LiveStep,
  type MatchStatus,
  type PlayedMatch,
  type PlayerHistory,
  type Today,
} from 'zolvery/platform';
import {
  allowsDirect,
  BOT_MOVES,
  type BoardEntry,
  botsOwe,
  CARRY_ON,
  checkMove,
  type DeviceReport,
  deriveSeed,
  ExecError,
  forfeit,
  isDaily,
  isVersus,
  type Json,
  type LoggedMove,
  lateMove,
  type Manifest,
  type Match,
  type MatchSeat,
  MOVED_ON,
  type Move,
  newSeed,
  type Observation,
  observe,
  periodEnd,
  platformDay,
  playBots,
  type Result,
  RULES_FAILED,
  type Rules,
  RulesError,
  replayTape,
  resolveSettings,
  runMs,
  type Seat,
  type Settings,
  type Summary,
  seatsFit,
  splitSummary,
  startOf,
  type Tape,
  victors,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { type App, PLAYERS, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { listeners, namer, serializer } from '../core/shared';
import { type Content, createContent, type Trial } from './content';
import { marks, UNLIMITED, wholeAtLeast } from './db';
import { createFill, type Fill } from './fill';
import { createEntries, describeOnly, type Entries } from './series';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
export const MATCH_LIMITS = {
  /** Time after its day ends in which a daily match may finish. */
  graceMs: 15 * MINUTE,
  /** Other matches close after this long without a move. */
  idleMs: 7 * DAY,
  /** Move logs and final state are kept this long. */
  keepMs: 90 * DAY,
  moves: 5000,
  /** Characters of moves logged for one match. */
  logChars: 256 * 1024,
  /** Characters of state and moves kept for one player's ended matches. The oldest go first. */
  keptChars: 8 * 1024 * 1024,
  rulesCacheChars: 4 * 1024 * 1024,
  viewCacheChars: 1024 * 1024,
  /** Wait before scoring a conceded match again. Each later wait doubles. */
  retryMs: 2000,
  /** Tries at scoring a conceded match before it ends unscored. */
  scoreTries: 4,
  /** Most bot moves in a row before a match is closed as endless. */
  botRun: 1000,
  /** Pause between runs of bot moves played in the background. */
  botPauseMs: 250,
  /** Matches whose bots play in the background at once. */
  botLanes: 2,
  /** Failed tries at background bot moves before the match is closed. */
  botTries: 8,
};

export interface Player {
  /** Account id, or null for a bot. */
  player: string | null;
  name: string;
  bot?: MatchSeat['bot'];
  /**
   * Holds this seat of a casual match for someone `Matches.take` seats later.
   * `create` refuses with `NotAhead` unless a seated player may move first.
   */
  vacant?: true;
}

/** Seats of a match held for players yet to come. Deleting an account closes its open matches. */
export const vacantSeats = (r: Pick<MatchRecord, 'seats' | 'solo' | 'casual'>): Seat[] =>
  r.casual && !r.solo ? r.seats.flatMap((s, i) => (!s.player && !s.bot ? [i] : [])) : [];

export interface NewMatch {
  game: GameDetail;
  seats: Player[];
  settings?: Settings;
  /** `replay` matches advance through `advance` and take no moves. Defaults from the manifest. */
  mode?: 'live' | 'replay';
  /** Chooses the daily match when it is optional. Defaults as `isDaily` does. */
  daily?: boolean;
  /** Defaults to true. */
  ranked?: boolean;
  /** Marks a match the HTTP API may resume. */
  solo?: boolean;
  /** A casual live match. Never ranked or daily. */
  casual?: boolean;
  /** Whether a player's device may run a casual match. Defaults to true where the game allows it. */
  direct?: boolean;
  /**
   * Leaves a direct match to players' devices alone. The server runs no
   * rules for it and keeps only what `report` tells it.
   */
  device?: boolean;
  /**
   * Plays this entry of a series, such as a past day's daily match. The rules
   * see the entry's day, seed, and content; the match is never ranked and
   * stays out of history and stats. Callers decide who may play which entry.
   */
  entry?: EntryRef;
}

/** Server-side view of a match. `match` holds secrets; send clients `observe()`. */
export interface MatchRecord {
  id: string;
  game: string;
  version: string;
  frame: string;
  manifest: Manifest;
  mode: 'live' | 'replay';
  day: string;
  status: MatchStatus;
  ranked: boolean;
  solo: boolean;
  daily: boolean;
  casual: boolean;
  /** True in a replay of a series entry, stored as casual and daily. */
  archived: boolean;
  /** The series entry a daily match or replay plays. */
  entry: EntryRef | null;
  /** True when a player's device may run this casual match. */
  direct: boolean;
  /** True when devices run this match alone. `match` then has no seed and a null state. */
  device: boolean;
  /** True while the server still owes this match bot moves. */
  botting: boolean;
  seats: (Player & { bot: MatchSeat['bot'] })[];
  /** Null once retention has dropped it. */
  match: Match | null;
  result: Result | null;
  startedAt: number;
  /** When the last move was made. */
  touchedAt: number;
  endedAt: number | null;
}

export interface Moved {
  ok: boolean;
  reason?: string;
  record: MatchRecord;
}

/** Takes a move sent to the server for a casual match. Null leaves it to the server. */
export type Delegate = (
  record: MatchRecord,
  player: string,
  move: Move,
  seq: number,
) => Promise<Moved | null>;

export interface GameStats {
  started: number;
  finished: number;
  players: number;
}

export type GameChange = 'unranked' | 'dropped';

/** A failure in a game's rules while the server ran it. */
export interface MatchError {
  game: string;
  version: string;
  message: string;
}

export interface Matches {
  create(o: NewMatch): Promise<MatchRecord>;
  get(id: string): Promise<MatchRecord | null>;
  /** The player's latest open solo match of a game, optionally only daily or ordinary ones. */
  current(game: string, player: string, daily?: boolean): Promise<MatchRecord | null>;
  /** The rules of a match's version, for features that run them themselves. */
  rules(version: string): Promise<Rules>;
  /**
   * Moves matches of a version that is gone to the game's current version
   * when both run the same rules, as after a rebuild that changed only the view.
   */
  carryOver(): Promise<void>;
  /** Closes a match whose version is gone and returns any daily attempt it used. */
  abandon(id: string): Promise<void>;
  /**
   * Keeps a game's open matches off its boards once those start over. They
   * can still finish, and any daily attempt they used comes back.
   */
  unrank(game: string): Promise<void>;
  /** Closes the open matches of a deleted game and removes its daily content. */
  drop(game: string): Promise<void>;
  /**
   * Hears `unrank` and `drop`. Runs inside the caller's transaction; a
   * function it returns runs once that transaction is over.
   */
  onGame(
    fn: (game: string, change: GameChange) => Promise<void | (() => void | Promise<void>)>,
  ): () => void;
  /** What `player` may see. Null or a non-player sees the spectator view. */
  observe(record: MatchRecord, player: string | null): Promise<Observation>;
  /**
   * What the game says of a match to everyone, made from the spectator's
   * view. Null when it says nothing or the server holds no state.
   */
  summarize(record: MatchRecord): Promise<Summary | null>;
  /**
   * Applies `player`'s move and any bot replies. With `seq`, a repeated
   * request succeeds without applying twice. A move sent while other seats
   * were moving at the same time still applies if this seat may act.
   */
  move(id: string, player: string, move: unknown, seq?: number): Promise<Moved>;
  /**
   * Carries a match on without the seats holding it up, through the game's
   * `carryOn`, for a waiting `player`. Refuses if the match has moved past
   * `seq`. Callers decide whether enough time has passed.
   */
  carryOn(id: string, player: string, seq: number): Promise<Moved>;
  /** The same for moves players send the server, which a delegate may take. */
  submit(id: string, player: string, move: unknown, seq: number): Promise<Moved>;
  delegate(fn: Delegate): void;
  /**
   * Records where the device running a `device` match says it stands. A
   * result ends the match. Callers check who may report.
   */
  report(id: string, report: DeviceReport): Promise<MatchRecord>;
  /** Players who shared recent matches with `player`, latest first. */
  partners(player: string, limit?: number): Promise<string[]>;
  /** How many matches `player` has a seat in, and how many of those started since `since`. */
  count(player: string, since: number): Promise<{ all: number; recent: number }>;
  /**
   * Gives `from`'s seats in casual matches to `into`, skipping matches `into`
   * played in. With `only`, moves just that match, even while open. Otherwise
   * moves finished ones.
   */
  transfer(from: string, into: string, only?: string): Promise<void>;
  /** Seats `player` in the first vacant seat of an open match and returns that seat. */
  take(id: string, player: string, name: string): Promise<Seat>;
  /**
   * Advances a replay match. `step` guards against applying a batch twice.
   * A tape is a whole run: it must finish the match, is kept in the log, and
   * may be sent again. `between` runs between its chunks.
   */
  advance(
    id: string,
    inputs: Json[][] | Tape,
    step?: number,
    between?: () => void | Promise<void>,
  ): Promise<MatchRecord>;
  /** What `player` may see, as the API sends it. */
  view(record: MatchRecord, player: string | null): Promise<LiveMatch>;
  /**
   * Ends a live match of two or more seats because `player` gave up. With
   * `seq`, refuses if the match has moved on.
   */
  forfeit(id: string, player: string, seq?: number): Promise<MatchRecord>;
  /**
   * The same forfeit, decided at once and safe inside a transaction. The
   * match takes no more moves and ends shortly after, even across a restart.
   * Does nothing when `player` can't forfeit it.
   */
  concede(id: string, player: string): Promise<void>;
  /** Ends a match without a result. */
  close(id: string): Promise<void>;
  log(id: string): Promise<LoggedMove[]>;
  /** The seat of the last move a person made in a match, or null. */
  mover(id: string): Promise<Seat | null>;
  /** Hears every move saved to a match, with the match as it was before. */
  onMove(fn: (after: MatchRecord, before: MatchRecord) => Promise<void>): () => void;
  /** Hears every change to one match. */
  subscribe(id: string, fn: (record: MatchRecord) => Promise<void>): () => void;
  /** Hears every finished match, after boards are updated. */
  onFinish(fn: (record: MatchRecord) => Promise<void>): () => void;
  /** Hears every failure in a game's rules. */
  onError(fn: (error: MatchError) => Promise<void>): () => void;
  today(game: Pick<GameDetail, 'slug' | 'manifest'>, player: string | null): Promise<Today>;
  /** The latest daily match of each game the player started today. */
  playedToday(player: string): Promise<Map<string, MatchStatus>>;
  /**
   * Finished matches, newest first. `only` limits them to these games. Casual
   * matches stay out, since a player's device may have run them. `casual`
   * lists only those instead.
   */
  history(
    player: string,
    o?: { game?: string; only?: string[]; limit?: number; before?: number; casual?: boolean },
  ): Promise<PlayerHistory>;
  stats(game: string, since?: number): Promise<GameStats>;
  /** The same counts for each day from `day` on. */
  daily(game: string, day: string): Promise<{ day: string; started: number; finished: number }[]>;
  content: Content;
  /** What each series entry, today's daily match included, is made of. */
  series: Entries;
  /** Which days may take content, and which entries anyone played. */
  fill: Fill;
  /** Starts a daily match of `day` with its real seed, without keeping it. */
  trial: Trial;
  /** Tells replays of `ref` being started that its content changed. */
  refilled(ref: EntryRef): void;
  /** The latest day whose daily matches can no longer finish, so it may be replayed. */
  settled(): string;
  /** The first day anyone started a daily match of the game. */
  firstDaily(game: string): Promise<string | null>;
  /** The player's latest replay of `key`, or their latest unfinished replay in the series. */
  archived(game: string, series: string, player: string, key?: string): Promise<MatchRecord | null>;
  /** Removes every player's replay of an entry, as when its content is withdrawn. */
  discardArchived(ref: EntryRef): Promise<void>;
  /** The player's finished live matches and replays of these entries, oldest first. */
  progress(
    game: string,
    series: string,
    player: string,
    keys: readonly string[],
  ): Promise<{ key: string; archived: boolean; status: MatchStatus; result: Result | null }[]>;
  /**
   * Removes a player's history and attempts. Runs when an account is deleted.
   * Returns a function that tells watchers of matches it closed.
   */
  forget(player: string): Promise<() => Promise<void>>;
  /** Closes expired matches, drops old logs, ends conceded matches, and resumes bots. Runs hourly. */
  sweep(): Promise<void>;
}

export const MATCHES = serviceKey<Matches>('matches');

/** A failure in the rules as players hear it. The details may hold hidden state. */
export class MatchFault extends HttpError {
  constructor() {
    super(422, RULES_FAILED);
  }
}

/** A match with vacant seats whose first move isn't a seated player's. */
export class NotAhead extends HttpError {
  constructor() {
    super(409, 'This game starts once someone joins');
  }
}

/** The value of `matches.direct` for matches devices run alone. */
const DEVICE = 2;

/** Least that one kept match counts against `keptChars`. */
const KEPT_FLOOR = 2048;

/** Marks replays of series entries. Other casual matches are never daily. */
const ARCHIVED = '(m.casual = 1 AND m.daily = 1)';
const MINE = 'FROM match_seats s JOIN matches m ON m.id = s.match WHERE s.player = ?';

const ADD_VERSION =
  'INSERT INTO match_versions (version, manifest, frame) VALUES (?, ?, ?) ON CONFLICT DO NOTHING';
const ADD_RULES = 'INSERT INTO match_rules (version, digest) VALUES (?, ?) ON CONFLICT DO NOTHING';

const parse = <T>(s: string | null): T | null => (s === null ? null : JSON.parse(s));

export async function createMatches(app: App, now = () => Date.now()): Promise<Matches> {
  const { store } = app;
  const L = MATCH_LIMITS;

  await store.run(
    'INSERT INTO match_secrets (name, value) VALUES (?, ?) ON CONFLICT DO NOTHING',
    'seed',
    newSeed(),
  );
  const secret =
    app.config.env.SEED_SECRET ||
    (await store.get<{ value: string }>("SELECT value FROM match_secrets WHERE name = 'seed'"))!
      .value;

  // Rules programs, bounded by size.
  const cache = new Map<string, { rules: Rules; size: number; digest: string }>();
  // A game's summary plays no part in its rules.
  const digestOf = (program: string) =>
    createHash('sha256').update(splitSummary(program).rules).digest('hex');
  let cached = 0;
  async function rulesFor(version: string): Promise<Rules> {
    const hit = cache.get(version);
    if (hit) return hit.rules;
    const program = await app.catalog.rules(version);
    if (program === null) throw new HttpError(410, 'This game was updated. Start a new one.');
    const rules = app.rules.rules(program, async (key) => {
      const file = await app.catalog.data?.(version, key);
      return file ? JSON.parse(await readFile(file.path, 'utf8')) : null;
    });
    if (!cache.has(version)) {
      cache.set(version, { rules, size: program.length, digest: digestOf(program) });
      cached += program.length;
    }
    for (const [k, v] of cache) {
      if (cached <= L.rulesCacheChars || k === version) break;
      cache.delete(k);
      cached -= v.size;
    }
    return rules;
  }

  // One change at a time per key.
  const locked = serializer();

  const watchers = new Map<string, ReturnType<typeof listeners<[MatchRecord]>>>();
  const finishers = listeners<[MatchRecord]>({ after: store });
  const movers = listeners<[after: MatchRecord, before: MatchRecord]>({ after: store });
  const faults = listeners<[MatchError]>();

  const loggable = limiter(5, MINUTE, now);
  /** Reports failures of the rules and rethrows them without their details. */
  const watched = <T>(
    game: string,
    version: string,
    work: Promise<T>,
    passing?: () => void,
  ): Promise<T> =>
    work.catch(async (e) => {
      if (!(e instanceof RulesError || e instanceof ExecError)) throw e;
      if (e instanceof ExecError && e.kind === 'busy') throw e;
      if (e instanceof ExecError && e.kind === 'engine') passing?.();
      if (!(e instanceof ExecError && e.kind === 'engine'))
        await faults.tell({ game, version, message: e.message });
      try {
        loggable(game);
        console.error(`Rules failed for ${game}: ${JSON.stringify(e.message)}`);
      } catch {}
      throw new MatchFault();
    });

  // What each seat sees at one point of a match. Rules are deterministic, so
  // reading a match again costs no rules run.
  const views = new Map<string, { state: Promise<Json>; size: number }>();
  let viewed = 0;
  const unview = (k: string) => {
    viewed -= views.get(k)?.size ?? 0;
    views.delete(k);
  };
  function stateFor(rules: Rules, r: MatchRecord, m: Match, me: Seat | null) {
    // Without a view, everyone sees the state as it is.
    if (r.manifest.hasView === false) return m.state;
    const k = `${r.id}:${m.seq}:${me}`;
    const hit = views.get(k);
    if (hit) return hit.state;
    const entry = { state: rules.call('view', { match: m, seat: me }), size: 100 };
    views.set(k, entry);
    viewed += entry.size;
    entry.state.then(
      (v) => {
        if (views.get(k) !== entry) return;
        const n = JSON.stringify(v).length;
        entry.size += n;
        viewed += n;
        trimViews();
      },
      () => views.get(k) === entry && unview(k),
    );
    trimViews();
    return entry.state;
  }
  function trimViews() {
    for (const k of views.keys()) {
      if (viewed <= L.viewCacheChars) break;
      unview(k);
    }
  }

  const settled = () => platformDay(now() - L.graceMs - DAY);
  const { fill, past, mark } = createFill(store, now, settled);
  const series = createEntries(
    store,
    now,
    async (game, day) => (await past()?.describe(game, day)) ?? {},
  );
  const discardArchived: Matches['discardArchived'] = async ({ game, series, key }) => {
    await store.run(
      `DELETE FROM matches AS m WHERE m.game = ? AND m.series = ? AND m.entry = ? AND ${ARCHIVED}`,
      game,
      series,
      key,
    );
  };
  // Past entries whose content changed lately, oldest first.
  let refills = 0;
  const refilled = new Map<string, number>();
  const nameOf = ({ game, series, key }: EntryRef) => `${game} ${series} ${key}`;
  const refill = (ref: EntryRef) => {
    refilled.delete(nameOf(ref));
    refilled.set(nameOf(ref), ++refills);
    if (refilled.size > BUDGET.backfill.refills) refilled.delete(refilled.keys().next().value!);
  };
  const trial: Trial = async (game, day, content) => {
    const { seats, hasBot, settings } = game.manifest;
    const rules = await rulesFor(game.version);
    return rules.call('start', {
      seed: await deriveSeed(secret, game.slug, day),
      day,
      daily: true,
      settings: resolveSettings(settings, {}),
      ...(content === undefined ? {} : { content }),
      seats: Array.from({ length: seats.min }, (_, i) => ({
        name: `P${i + 1}`,
        bot: i > 0 && hasBot ? 'medium' : null,
      })),
    });
  };
  const content = createContent(
    app,
    trial,
    series,
    fill,
    past,
    () => platformDay(now()),
    refill,
    async (game, day) => {
      await discardArchived(dayRef(game, day));
      await store.run(
        "DELETE FROM played_entries WHERE game = ? AND series = 'daily' AND key = ?",
        game,
        day,
      );
    },
  );

  const framePath = async (game: { version: string; frame: string }) =>
    (await app.catalog.files?.urls(game.version))
      ? `/f/${game.version}`
      : new URL(game.frame, 'http://x').pathname;
  const expiry = (daily: boolean, day: string) =>
    daily ? periodEnd('day', Date.parse(`${day}T00:00:00Z`))! + L.graceMs : now() + L.idleMs;

  async function get(id: string): Promise<MatchRecord | null> {
    const row = await store.get<any>(
      'SELECT m.*, v.manifest, v.frame FROM matches m JOIN match_versions v USING (version) WHERE m.id = ?',
      id,
    );
    if (!row) return null;
    const expired = row.status === 'open' && row.expires <= now();
    const manifest: Manifest = JSON.parse(row.manifest);
    return {
      id: row.id,
      game: row.game,
      version: row.version,
      frame: (app.config.frameOrigin ?? '') + row.frame,
      manifest,
      mode: row.mode,
      day: row.day,
      status: expired ? 'closed' : row.status,
      ranked: !!row.ranked,
      solo: !!row.solo,
      casual: !!row.casual,
      direct: !!row.casual && !!row.direct && allowsDirect(manifest),
      device: !!row.casual && row.direct === DEVICE,
      archived: !!row.casual && !!row.daily,
      entry: row.series === null ? null : { game: row.game, series: row.series, key: row.entry },
      botting: row.botting !== null && row.status === 'open' && !expired,
      daily: !!row.daily,
      seats: await store.all<any>(
        'SELECT player, name, bot FROM match_seats WHERE match = ? ORDER BY seat',
        id,
      ),
      match: parse(row.state),
      result: parse(row.result),
      startedAt: row.started,
      touchedAt: row.touched,
      endedAt: row.ended,
    };
  }
  const need = async (id: string) => {
    const r = await get(id);
    if (!r) throw new HttpError(404, "We couldn't find that game");
    return r;
  };

  // States passed through while bots answered the latest move, for players to watch.
  const runs = new Map<string, { seq: number; at: number; steps: Match[]; size: number }>();
  let runChars = 0;
  const unrun = (id: string) => {
    runChars -= runs.get(id)?.size ?? 0;
    runs.delete(id);
  };
  function keepRun(id: string, passed: Match[], after: Match) {
    unrun(id);
    const S = BUDGET.steps;
    const between = passed.filter((m) => m.seq < after.seq && !m.result);
    if (!between.length) return;
    const every = Math.ceil(between.length / S.most);
    const steps = between.filter((_, i) => (between.length - 1 - i) % every === 0);
    const size = steps.reduce((n, m) => n + JSON.stringify(m.state).length, 0);
    if (size > S.runChars) return;
    runs.set(id, { seq: after.seq, at: now(), steps, size });
    runChars += size;
    for (const [k, run] of runs) {
      if (runChars <= S.keptChars && now() - run.at <= S.keepMs) break;
      unrun(k);
    }
  }
  async function stepsFor(r: MatchRecord, me: Seat | null): Promise<LiveStep[]> {
    const run = runs.get(r.id);
    if (!run || !r.match || run.seq !== r.match.seq || r.status === 'closed') return [];
    if (now() - run.at > BUDGET.steps.keepMs) {
      unrun(r.id);
      return [];
    }
    try {
      const rules = await rulesFor(r.version);
      return await Promise.all(
        run.steps.map(async (m) => {
          const { seq, turn, state } = await observe(rules, m, me, [], stateFor(rules, r, m, me));
          return { seq, turn, state };
        }),
      );
    } catch {
      return [];
    }
  }

  const bots = (
    rules: Rules,
    match: Match,
    played: LoggedMove[],
    most = BOT_MOVES,
    passed?: Match[],
  ) =>
    playBots(
      rules,
      match,
      (m, p) => {
        played.push(p);
        passed?.push(m);
      },
      most,
    ).catch((e) => {
      throw e instanceof ExecError || e instanceof RulesError ? e : new RulesError(e.message);
    });
  let delegate: Delegate | null = null;

  async function entriesFor(
    rules: Rules,
    r: Pick<MatchRecord, 'ranked' | 'manifest' | 'game' | 'version'>,
    m: Match,
  ) {
    if (!m.result || !r.ranked || !r.manifest.boards.length) return [];
    // Older engines ignore forfeits, so the manifest decides which boards count them.
    const only =
      m.result.forfeit === undefined
        ? null
        : r.manifest.boards.filter((b) => b.kind === 'score' && b.forfeits).map((b) => b.id);
    if (only && !only.length) return [];
    try {
      const all = await rules.call('entries', { match: m });
      return only ? all.filter((e) => only.includes(e.board)) : all;
    } catch (e) {
      if (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) throw e;
      // A broken scoring rule shouldn't trap the player in the match.
      console.error(`Scoring failed for ${r.game}: ${(e as Error).message}`);
      await faults.tell({
        game: r.game,
        version: r.version,
        message: `Scoring: ${(e as Error).message}`,
      });
      return [];
    }
  }

  const refund = async (id: string) => {
    await store.run('DELETE FROM daily_attempts WHERE match = ? AND used <= 1', id);
    await store.run('UPDATE daily_attempts SET used = used - 1 WHERE match = ?', id);
  };
  // The last reset of each game's boards, for matches that were starting then.
  let resets = 0;
  const lastReset = new Map<string, number>();
  const gameWatchers = new Set<Parameters<Matches['onGame']>[0]>();
  const gameChanged = async (game: string, change: GameChange) => {
    for (const fn of gameWatchers) {
      const after = await fn(game, change);
      if (after) store.afterCommit(after);
    }
  };

  async function save(
    r: MatchRecord,
    before: number,
    m: Match,
    played: LoggedMove[],
    entries: BoardEntry[],
    conceded = false,
    botting: number | null = null,
  ) {
    const next = await write(r, before, m, played, entries, conceded, botting);
    await watchers.get(r.id)?.tell(next);
    await movers.tell(next, r);
    if (next.result) await finishers.tell(next);
    if (next.botting) carryOn(r.id);
    return next;
  }

  async function write(
    r: MatchRecord,
    before: number,
    m: Match,
    played: LoggedMove[],
    entries: BoardEntry[],
    conceded = false,
    botting: number | null = null,
  ) {
    const t = now();
    const moves = played.map((p) => JSON.stringify(p.move));
    await store.tx(async () => {
      const { changes } = await store.run(
        `UPDATE matches SET state = ?, seq = ?, touched = ?, expires = ?, status = ?, result = ?, ended = ?,
         logged = logged + ?, botting = ?
         WHERE id = ? AND seq = ? AND status = 'open'${conceded ? '' : ' AND conceded IS NULL'}`,
        JSON.stringify(m),
        m.seq,
        t,
        expiry(r.daily && !r.archived, r.day),
        m.result ? 'finished' : 'open',
        m.result ? JSON.stringify(m.result) : null,
        m.result ? t : null,
        moves.reduce((n, x) => n + x.length, 0),
        m.result ? null : botting,
        r.id,
        before,
      );
      if (!changes) throw new HttpError(409, 'The game moved on. Try again.');
      await sequential.forEach(played, async (p, i) => {
        await store.run(
          'INSERT INTO match_moves (match, seq, seat, move, at) VALUES (?, ?, ?, ?, ?)',
          r.id,
          before + i,
          p.seat,
          moves[i],
          t,
        );
      });
      if (!m.result) return;
      // Read again, since `unrank` may have run while the rules did.
      const ranked = !!(
        await store.get<{ ranked: number }>('SELECT ranked FROM matches WHERE id = ?', r.id)
      )?.ranked;
      if (!ranked && r.daily) await refund(r.id);
      for (const seat of victors(m.result.winners, r.seats.length, r.manifest.teams))
        await store.run('UPDATE match_seats SET won = 1 WHERE match = ? AND seat = ?', r.id, seat);
      const scored = entries.flatMap((e) => {
        const s = r.seats[e.seat];
        return s?.player ? [{ ...e, player: s.player, name: s.name }] : [];
      });
      if (scored.length && ranked)
        await app.services.get(BOARDS).record({
          game: r.game,
          match: r.id,
          manifest: r.manifest,
          day: r.day,
          durationMs: r.manifest.realtime
            ? runMs(m.step, r.manifest.realtime.rate)
            : Math.max(0, t - r.startedAt),
          entries: scored,
        });
      for (const s of r.seats) if (s.player) await trim(s.player);
    });
    return need(r.id);
  }

  const attempts = async (game: string, player: string, day: string) =>
    store.get<{ used: number; match: string }>(
      'SELECT used, match FROM daily_attempts WHERE game = ? AND player = ? AND day = ?',
      game,
      player,
      day,
    );

  async function spend(game: string, player: string, day: string, max: number, id: string) {
    if (((await attempts(game, player, day))?.used ?? 0) >= max)
      throw new HttpError(409, "You've used today's attempts");
    await store.run(
      `INSERT INTO daily_attempts (game, player, day, used, match) VALUES (?, ?, ?, 1, ?)
       ON CONFLICT (game, player, day) DO UPDATE SET used = daily_attempts.used + 1, match = excluded.match`,
      game,
      player,
      day,
      id,
    );
  }

  /** Drops the state and moves of these matches. Results stay. */
  async function strip(ids: string, ...args: (string | number)[]) {
    await store.run(`DELETE FROM match_moves WHERE match IN (${ids})`, ...args);
    await store.run(`UPDATE matches SET state = NULL, logged = 0 WHERE id IN (${ids})`, ...args);
  }

  /** Keeps one player's ended matches within `keptChars`, newest first. */
  async function trim(player: string) {
    const from = `FROM match_seats s JOIN matches m ON m.id = s.match
      WHERE s.player = ? AND m.status != 'open' AND m.state IS NOT NULL`;
    const held = 'm.logged + octet_length(m.state)';
    const size = `CASE WHEN ${held} > ${KEPT_FLOOR} THEN ${held} ELSE ${KEPT_FLOOR} END`;
    const { n } = (await store.get<{ n: number }>(
      `SELECT coalesce(sum(${size}), 0) AS n ${from}`,
      player,
    ))!;
    if (n <= L.keptChars) return;
    // Today's daily matches are shown again to whoever returns.
    const rows = await store.all<{ id: string; size: number; today: number }>(
      `SELECT m.id, ${size} AS size, CASE WHEN EXISTS (SELECT 1 FROM daily_attempts a
         WHERE a.game = m.game AND a.player = s.player AND a.day = m.day AND a.match = m.id AND a.day >= ?) THEN 1 ELSE 0 END AS today
       ${from} ORDER BY m.ended DESC NULLS LAST, m.arrival DESC, m.id DESC`,
      platformDay(now() - DAY),
      player,
    );
    let used = 0;
    const old: string[] = [];
    for (const r of rows) {
      used += r.size;
      if (used > L.keptChars && !r.today && r !== rows[0]) old.push(r.id);
    }
    if (old.length) await strip(marks(old), ...old);
  }

  async function close(id: string) {
    const t = now();
    const { changes } = await store.run(
      "UPDATE matches SET status = 'closed', ended = ? WHERE id = ? AND status = 'open'",
      t,
      id,
    );
    if (!changes) return;
    for (const s of await store.all<{ player: string }>(
      'SELECT player FROM match_seats WHERE match = ? AND player IS NOT NULL',
      id,
    ))
      await trim(s.player);
    if (watchers.has(id)) await watchers.get(id)?.tell(await need(id));
  }

  const open = (r: MatchRecord, mode: MatchRecord['mode']): Match => {
    if (r.mode !== mode) throw new HttpError(400, 'This match is played another way');
    if (r.status !== 'open' || !r.match) throw new HttpError(409, 'This game is over');
    return r.match;
  };

  /** Works out a forfeit's outcome and scores. */
  async function forfeited(r: MatchRecord, before: Match, seat: Seat) {
    const after = forfeit(before, seat, r.manifest.teams);
    const scored = r.manifest.boards.some((b) => b.kind === 'score' && b.forfeits);
    const entries = r.ranked && scored ? await entriesFor(await rulesFor(r.version), r, after) : [];
    return { after, entries };
  }

  const concededBy = async (id: string): Promise<Seat | null> =>
    (await store.get<{ conceded: Seat | null }>('SELECT conceded FROM matches WHERE id = ?', id))
      ?.conceded ?? null;

  // Conceded matches being ended. Each is an open match in the store.
  const settling = new Set<string>();
  const retries = new Set<NodeJS.Timeout>();
  let stopped = false;
  app.onClose(() => {
    stopped = true;
    for (const t of retries) clearTimeout(t);
  });

  function settle(id: string, tries = 1) {
    if (tries === 1) {
      if (settling.has(id)) return;
      settling.add(id);
    }
    let again = false;
    locked(id, async () => {
      if (stopped) return;
      const r = await get(id);
      const seat = await concededBy(id);
      if (r?.status !== 'open' || !r.match || seat === null) return;
      let end: { after: Match; entries: BoardEntry[] };
      try {
        end = await forfeited(r, r.match, seat);
      } catch (e) {
        if (stopped) return;
        const gone = e instanceof HttpError && e.status === 410;
        if (!gone && tries < L.scoreTries) {
          again = true;
          const t = setTimeout(
            () => {
              retries.delete(t);
              settle(id, tries + 1);
            },
            L.retryMs * 2 ** (tries - 1),
          ).unref();
          retries.add(t);
          return;
        }
        // The forfeit stands even when it can't be scored.
        end = { after: forfeit(r.match, seat, r.manifest.teams), entries: [] };
      }
      if (stopped || (await get(id))?.status !== 'open') return;
      await save(r, r.match.seq, end.after, [], end.entries, true);
    })
      .catch((e) => console.error(e))
      .finally(() => again || settling.delete(id));
  }

  // Matches whose bots are playing on in the background. The store marks
  // each one, so `sweep` picks them up after a restart.
  const carrying = new Set<string>();
  let lanes = 0;
  const queued: (() => void)[] = [];
  async function inLane(work: () => Promise<void>) {
    if (lanes >= L.botLanes) await new Promise<void>((go) => queued.push(go));
    else lanes++;
    try {
      await work();
    } finally {
      const go = queued.shift();
      if (go) go();
      else lanes--;
    }
  }
  const loggedBy = async (id: string) =>
    (await store.get<{ logged: number }>('SELECT logged FROM matches WHERE id = ?', id))?.logged ??
    0;

  /** Plays one more run of bot moves. Answers whether more are owed. */
  async function carry(id: string, passing: () => void): Promise<boolean> {
    if (stopped) return false;
    const r = await get(id);
    if (!r?.botting || !r.match || (await concededBy(id)) !== null) return false;
    const before = r.match;
    const ran =
      (await store.get<{ botting: number }>('SELECT botting FROM matches WHERE id = ?', id))
        ?.botting ?? 0;
    const endless = async () => {
      await faults.tell({
        game: r.game,
        version: r.version,
        message: 'Bots played on without end',
      });
      await close(id);
      return false;
    };
    const most = Math.min(BOT_MOVES, L.botRun - ran, L.moves - before.seq);
    const logged = await loggedBy(id);
    if (most <= 0 || logged >= L.logChars) return endless();
    const rules = await rulesFor(r.version);
    const played: LoggedMove[] = [];
    const after = await watched(r.game, r.version, bots(rules, before, played, most), passing);
    const entries = await entriesFor(rules, r, after);
    if (stopped || (await get(id))?.status !== 'open' || (await concededBy(id)) !== null)
      return false;
    const owes = botsOwe(after, played.length, most);
    const size = logged + played.reduce((n, p) => n + JSON.stringify(p.move).length, 0);
    if (owes && (ran + played.length >= L.botRun || after.seq >= L.moves || size >= L.logChars))
      return endless();
    await save(r, before.seq, after, played, entries, false, owes ? ran + played.length : null);
    return owes;
  }

  function carryOn(id: string, tries = 0, wait = L.botPauseMs) {
    if (stopped || (!tries && carrying.has(id))) return;
    carrying.add(id);
    const t = setTimeout(() => {
      retries.delete(t);
      let again = false;
      let passing = false;
      inLane(() =>
        locked(id, async () => {
          try {
            again = await carry(id, () => (passing = true));
            tries = 0;
            wait = L.botPauseMs;
          } catch (e) {
            if (stopped) return;
            const gone = e instanceof HttpError && e.status === 410;
            const broken = e instanceof MatchFault && !passing;
            if (!gone && !broken && !(e instanceof HttpError && e.status === 409)) {
              if (++tries < L.botTries) {
                again = true;
                wait = Math.min(L.retryMs * 2 ** (tries - 1), MINUTE);
                return;
              }
              if (!(e instanceof ExecError || e instanceof MatchFault)) console.error(e);
            }
            if ((await concededBy(id)) === null)
              await store.tx(async () => {
                await close(id);
                if (gone) await refund(id);
              });
          }
        }),
      )
        .catch((e) => console.error(e))
        .finally(() => {
          carrying.delete(id);
          if (again) carryOn(id, tries, wait);
        });
    }, wait).unref();
    retries.add(t);
  }

  /** Keeps one replay per entry and bounds how many one player keeps. */
  async function makeRoom({ game, series, key }: EntryRef, player: string) {
    await store.run(
      `DELETE FROM matches WHERE id IN (SELECT m.id ${MINE} AND m.game = ? AND m.series = ? AND m.entry = ? AND ${ARCHIVED})`,
      player,
      game,
      series,
      key,
    );
    await store.run(
      `DELETE FROM matches WHERE id IN (SELECT m.id ${MINE} AND ${ARCHIVED}
       ORDER BY m.touched DESC, m.arrival DESC, m.id DESC LIMIT ${UNLIMITED} OFFSET ?)`,
      player,
      BUDGET.archive.keptPerPlayer - 1,
    );
  }

  /** Marks a move as the game's `carryOn`. Only `carryOn` below holds it. */
  const PAST = Symbol('carryOn');

  return {
    async create({
      game,
      seats,
      settings,
      mode,
      daily: want,
      ranked = true,
      solo = false,
      casual = false,
      direct = true,
      device = false,
      entry,
    }) {
      const { manifest, slug, version } = game;
      const archived = entry !== undefined;
      const begins = archived ? await series.start(game, entry) : null;
      if (archived) {
        if (!manifest.daily) throw new HttpError(400, 'This is not a daily game');
        if (seats.filter((s) => s.player).length !== 1)
          throw new HttpError(400, 'Replays are for one player');
        ranked = false;
        want = true;
        solo = true;
        casual = true;
        direct = false;
        settings = {};
      } else if (casual) {
        ranked = false;
        want = false;
        if (!allowsDirect(manifest)) direct = false;
      }
      const people = seats.flatMap((s) => (s.player ? [s.player] : []));
      if (!people.length || new Set(people).size !== people.length)
        throw new HttpError(400, 'A match needs distinct players');
      const ahead = seats.some((s) => s.vacant);
      if (ahead && (!casual || archived || seats.some((s) => s.bot || (s.vacant && s.player))))
        throw new HttpError(400, 'Only casual matches hold seats open');
      if (ahead) direct = false;
      if (seats.some((s) => !s.vacant && !s.player === !s.bot))
        throw new HttpError(400, 'Each seat is a player or a bot');
      if (!seatsFit(manifest, seats.length)) throw new HttpError(400, 'Wrong number of seats');
      if (seats.some((s) => s.bot) && !manifest.hasBot)
        throw new HttpError(400, 'This game has no bots');
      let chosen: Settings;
      try {
        chosen = resolveSettings(manifest.settings, settings ?? {});
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      // Real-time matches for several seats run only on players' devices.
      const many = isVersus(manifest);
      if (many && !device) throw new HttpError(400, "This game runs on players' devices");
      const replays = !!manifest.realtime && !many;
      mode ??= replays ? 'replay' : 'live';
      if ((mode === 'replay') !== replays) throw new HttpError(400, 'Wrong mode for this game');
      if (device && !(casual && direct && !solo && mode === 'live'))
        throw new HttpError(400, "Devices can't run this match alone");

      const day = begins?.day ?? platformDay(now());
      let shared: boolean;
      try {
        shared = isDaily(manifest, {
          seats: seats.map((s) => ({ name: s.name, bot: null })),
          daily: want,
        });
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      if (manifest.daily && !shared && !manifest.daily.optional)
        throw new HttpError(400, 'This game can only be played once a day');
      const daily = shared ? manifest.daily : null;
      const limited = archived ? null : daily;
      if (limited && !ranked) throw new HttpError(400, 'Daily matches are always ranked');
      if (limited)
        for (const p of people)
          if (((await attempts(slug, p, day))?.used ?? 0) >= limited.attempts)
            throw new HttpError(409, "You've used today's attempts");

      let extra: Json | undefined;
      const filled = refills;
      const ref = daily ? (entry ?? dayRef(slug, day)) : null;
      if (ref) {
        const found = await series.find(game, ref);
        if (!found)
          throw new HttpError(
            404,
            archived ? "There's nothing to play for that day" : "There's nothing to play today",
          );
        extra = found.content;
      }
      const seen = resets;
      const rules = await rulesFor(version);
      const digest = cache.get(version)?.digest;
      const list = seats.map((s) => ({
        player: s.player,
        name: s.name.slice(0, 40) || 'Player',
        bot: s.bot ?? null,
      }));
      const lineup = list.map(({ name, bot }) => ({ name, bot }));
      let match: Match = device
        ? {
            seed: '',
            cursor: 0,
            day,
            seats: lineup,
            settings: chosen,
            daily: false,
            content: null,
            state: null,
            turn: [],
            result: null,
            seq: 0,
            step: 0,
          }
        : await watched(
            slug,
            version,
            rules.call('start', {
              seed: daily
                ? await deriveSeed(secret, ...(begins?.seedParts ?? [slug, day]))
                : newSeed(),
              day,
              seats: lineup,
              settings: chosen,
              daily: shared,
              ...(extra === undefined ? {} : { content: extra }),
            }),
          );
      if (ahead && (mode !== 'live' || match.result || !match.turn.some((s) => seats[s].player)))
        throw new NotAhead();
      const played: LoggedMove[] = [];
      const passed = [match];
      if (mode === 'live' && !device)
        match = await watched(slug, version, bots(rules, match, played, BOT_MOVES, passed));
      match = { ...match, daily: shared };
      const entries = await entriesFor(rules, { ranked, manifest, game: slug, version }, match);

      const owes = botsOwe(match, played.length);
      const id = randomUUID();
      const t = now();
      const made = await store.tx(async () => {
        const players = app.services.get(PLAYERS);
        if (await sequential.some(people, async (p) => !(await players.get(p))))
          throw new HttpError(404, 'That player is gone');
        if (limited) for (const p of people) await spend(slug, p, day, limited.attempts, id);
        if (entry && (refilled.get(nameOf(entry)) ?? 0) > filled)
          throw new HttpError(409, 'That day just changed. Try again.');
        if (entry) await makeRoom(entry, people[0]);
        if (ref) await mark(ref);
        await store.run(ADD_VERSION, version, JSON.stringify(manifest), await framePath(game));
        if (digest) await store.run(ADD_RULES, version, digest);
        await store.run(
          `INSERT INTO matches (id, game, version, mode, day, status, ranked, solo, daily, seq, state, started, touched, expires, casual, direct, series, entry, arrival)
           VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?,
             (SELECT coalesce(max(arrival), 0) + 1 FROM matches))`,
          id,
          slug,
          version,
          mode,
          day,
          ranked && (lastReset.get(slug) ?? 0) <= seen ? 1 : 0,
          solo ? 1 : 0,
          shared ? 1 : 0,
          JSON.stringify(match),
          t,
          t,
          expiry(shared && !archived, day),
          casual ? 1 : 0,
          device ? DEVICE : casual && direct ? 1 : 0,
          ref?.series ?? null,
          ref?.key ?? null,
        );
        await sequential.forEach(list, async (s, i) => {
          await store.run(
            'INSERT INTO match_seats (match, seat, player, name, bot) VALUES (?, ?, ?, ?, ?)',
            id,
            i,
            s.player,
            s.name,
            s.bot,
          );
        });
        return played.length || match.result
          ? await write(
              await need(id),
              0,
              match,
              played,
              entries,
              false,
              owes ? played.length : null,
            )
          : await need(id);
      });
      if (played.length && !owes) keepRun(id, passed, match);
      if (made.result) await finishers.tell(made);
      if (made.botting) carryOn(id);
      return made;
    },

    get,

    rules: rulesFor,

    async abandon(id) {
      await store.tx(async () => {
        const r = await get(id);
        if (r?.status !== 'open') return;
        await close(id);
        await refund(id);
      });
    },

    async unrank(game) {
      lastReset.delete(game);
      lastReset.set(game, ++resets);
      if (lastReset.size > 100) lastReset.delete(lastReset.keys().next().value!);
      await store.run("UPDATE matches SET ranked = 0 WHERE game = ? AND status = 'open'", game);
      await gameChanged(game, 'unranked');
    },

    async drop(game) {
      await store.tx(async () => {
        await store.run(
          "UPDATE matches SET status = 'closed', ended = ? WHERE game = ? AND status = 'open'",
          now(),
          game,
        );
        await store.run('DELETE FROM daily_content WHERE game = ?', game);
        await store.run('DELETE FROM played_entries WHERE game = ?', game);
        await gameChanged(game, 'dropped');
      });
    },

    async current(game, player, daily) {
      const row = await store.get<{ id: string }>(
        `SELECT m.id FROM match_seats s JOIN matches m ON m.id = s.match
         WHERE s.player = ? AND m.game = ? AND m.solo = 1 AND m.casual = 0 ${daily === undefined ? '' : 'AND m.daily = ? '}AND m.status = 'open' AND m.expires > ?
         ORDER BY m.started DESC LIMIT 1`,
        player,
        game,
        ...(daily === undefined ? [] : [Number(daily)]),
        now(),
      );
      return row ? await get(row.id) : null;
    },

    async view(r, player) {
      const gated = await app.catalog.files?.urls(r.version);
      const info =
        r.archived && r.entry
          ? describeOnly(
              (await series.describe({ slug: r.game, manifest: r.manifest }, r.entry)) ?? {},
            )
          : {};
      const observation = await this.observe(r, player);
      const steps = await stepsFor(r, observation.me);
      return {
        id: r.id,
        game: r.game,
        version: r.version,
        frame: gated?.frame ?? r.frame,
        ...(gated && { rules: gated.rules }),
        ranked: r.ranked,
        daily: r.daily,
        ...(r.archived && { archived: true as const }),
        ...(Object.keys(info).length > 0 && { info }),
        status: r.status,
        observation,
        ...(steps.length > 0 && { steps }),
        ...(r.device && { device: true as const }),
        ...(r.device && isVersus(r.manifest) && { realtime: true as const }),
        ...(r.botting && { botting: true as const }),
        today:
          r.manifest.daily && player
            ? await this.today({ slug: r.game, manifest: r.manifest }, player)
            : null,
      };
    },

    forfeit: (id, player, seq) =>
      locked(id, async () => {
        const r = await need(id);
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat < 0) throw new HttpError(403, "You're not in this game");
        const before = open(r, 'live');
        if ((await concededBy(id)) !== null) throw new HttpError(409, 'This game is over');
        if (before.seats.length < 2) throw new HttpError(400, 'There is no one to forfeit to');
        if (seq !== undefined && seq !== before.seq)
          throw new HttpError(409, 'The game moved on. Try again.');
        const { after, entries } = await forfeited(r, before, seat);
        return save(r, before.seq, after, [], entries);
      }),

    async concede(id, player) {
      const r = await get(id);
      if (r?.status !== 'open' || r.mode !== 'live' || r.seats.length < 2) return;
      const seat = r.seats.findIndex((s) => s.player === player);
      if (seat < 0) return;
      await store.run(
        'UPDATE matches SET conceded = ? WHERE id = ? AND conceded IS NULL',
        seat,
        id,
      );
      // Concessions may happen inside a transaction.
      store.afterCommit(() => settle(id));
    },

    async summarize(r) {
      if (!r.match || r.device) return null;
      const rules = await rulesFor(r.version);
      if (!rules.summarize) return null;
      return rules.summarize(r.match, await stateFor(rules, r, r.match, null));
    },

    async observe(r, player) {
      if (!r.match) throw new HttpError(410, 'This game is too old to show');
      const i = player === null ? -1 : r.seats.findIndex((s) => s.player === player);
      const me = i < 0 ? null : i;
      const rules = await rulesFor(r.version);
      const seen = await watched(
        r.game,
        r.version,
        observe(
          rules,
          r.match,
          me,
          me === null ? [] : [me],
          r.device ? null : stateFor(rules, r, r.match, me),
        ),
      );
      const name = await namer(
        app,
        r.seats.flatMap((s) => (s.player ? [s.player] : [])),
      );
      return {
        ...seen,
        seats: seen.seats.map((s) => {
          const p = r.seats[s.seat].player;
          return p ? { ...s, name: name(p) } : s;
        }),
        daily: r.daily,
        turn: r.status === 'open' ? seen.turn : [],
        // The player's device simulates a replay match, so it gets the seed.
        ...(r.mode === 'replay' && r.status === 'open' && me !== null
          ? { run: startOf(r.match) }
          : {}),
        // A run left early is shown as over, though nothing is scored.
        ...(r.mode === 'replay' && r.status === 'closed' && !seen.result
          ? { result: { winners: [], label: 'This run ended early' } }
          : {}),
      };
    },

    move: (id, player, raw, seq) =>
      locked(id, async (): Promise<Moved> => {
        const r = await need(id);
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat < 0) throw new HttpError(403, "You're not in this game");
        if (r.device) return { ok: false, reason: "This game runs on players' devices", record: r };
        let move: Move;
        if (raw === PAST && (!r.manifest.carryOn || r.direct))
          return { ok: false, reason: "This game can't carry on without them", record: r };
        try {
          move = raw === PAST ? [CARRY_ON] : checkMove(raw);
        } catch (e) {
          return { ok: false, reason: (e as Error).message, record: r };
        }
        const stale: Moved = { ok: false, reason: MOVED_ON, record: r };
        const late = seq !== undefined && !!r.match && seq !== r.match.seq;
        if (late && raw === PAST) return stale;
        if (late) {
          const now = r.match!;
          const since =
            now.seq > seq!
              ? await store.all<{ seat: number; move: string }>(
                  'SELECT seat, move FROM match_moves WHERE match = ? AND seq >= ? ORDER BY seq LIMIT ?',
                  id,
                  seq!,
                  now.seats.length + 1,
                )
              : [];
          const verdict = lateMove(now, seat, move, seq!, since);
          if (verdict === 'again') return { ok: true, record: r };
          if (
            verdict === 'stale' ||
            r.mode !== 'live' ||
            r.status !== 'open' ||
            (await concededBy(id)) !== null
          )
            return stale;
        }
        if ((r.status !== 'open' || (await concededBy(id)) !== null) && r.mode === 'live')
          return { ok: false, reason: 'This game is over', record: r };
        const before = open(r, 'live');
        const logged = await loggedBy(id);
        if (before.seq >= L.moves || logged + JSON.stringify(move).length > L.logChars)
          return { ok: false, reason: 'This game has gone on too long', record: r };
        const rules = await rulesFor(r.version);
        const step = await watched(
          r.game,
          r.version,
          rules.call('move', { match: before, seat, move }),
        );
        if (!step.ok) return late ? stale : { ok: false, reason: step.reason, record: r };
        const played = [{ seat, move }];
        const passed = [step.match];
        const after = await watched(
          r.game,
          r.version,
          bots(rules, step.match, played, BOT_MOVES, passed),
        );
        if (after.result && vacantSeats(r).length && vacantSeats(await need(id)).length)
          return { ok: false, reason: 'Wait for someone to join first', record: r };
        const entries = await entriesFor(rules, r, after);
        if ((await concededBy(id)) !== null)
          return { ok: false, reason: 'This game is over', record: r };
        const ran = played.length - 1;
        const owes = botsOwe(after, ran) ? ran : null;
        if (ran && !owes) keepRun(r.id, passed, after);
        return { ok: true, record: await save(r, before.seq, after, played, entries, false, owes) };
      }),

    carryOn(id, player, seq) {
      return this.move(id, player, PAST, seq);
    },

    async submit(id, player, raw, seq) {
      const r = delegate ? await get(id) : null;
      if (delegate && r?.direct && !r.device && r.status === 'open' && r.match) {
        const seat = r.seats.findIndex((s) => s.player === player);
        // A move slightly behind may still apply, so the delegate judges it too.
        if (seat >= 0 && seq >= r.match.seq - r.seats.length) {
          let move: Move | null = null;
          try {
            move = checkMove(raw);
          } catch {}
          const taken = move && (await delegate(r, player, move, seq));
          if (taken) return taken;
        }
      }
      return this.move(id, player, raw, seq);
    },

    delegate(fn) {
      delegate = fn;
    },
    async report(id, { seq, turn, mover, result }) {
      const r = await need(id);
      if (!r.device) throw new HttpError(400, 'This match is played another way');
      const before = open(r, 'live');
      if ((await concededBy(id)) !== null) throw new HttpError(409, 'This game is over');
      if (mover !== null && !r.seats[mover]?.player) mover = null;
      const after: Match = { ...before, seq, turn: result ? [] : turn, result };
      const moved = seq !== before.seq || !!result;
      if (!moved && JSON.stringify(turn) === JSON.stringify(before.turn)) return r;
      if (!moved) {
        // A first report says whose turn it is without counting as a move.
        await store.run('UPDATE matches SET state = ? WHERE id = ?', JSON.stringify(after), id);
        const next = await need(id);
        await watchers.get(id)?.tell(next);
        return next;
      }
      // Only who moved last is kept, for `mover`.
      const last = mover ?? (await this.mover(id));
      await store.run('DELETE FROM match_moves WHERE match = ?', id);
      await store.run('UPDATE matches SET logged = 0 WHERE id = ?', id);
      const next = await write(
        r,
        before.seq,
        after,
        last === null ? [] : [{ seat: last, move: ['reported'] }],
        [],
      );
      await watchers.get(id)?.tell(next);
      await movers.tell(next, r);
      if (next.result) await finishers.tell(next);
      return next;
    },

    count: async (player, since) =>
      (await store.get<{ all: number; recent: number }>(
        `SELECT count(*) AS "all", coalesce(sum(CASE WHEN m.started >= ? THEN 1 ELSE 0 END), 0) AS recent
         FROM match_seats s JOIN matches m ON m.id = s.match WHERE s.player = ?`,
        since,
        player,
      ))!,

    async transfer(from, into, only) {
      await store.tx(async () => {
        await store.run(
          `UPDATE match_seats SET player = ? WHERE player = ?
           AND EXISTS (SELECT 1 FROM matches m WHERE m.id = match_seats.match AND m.casual = 1 AND m.daily = 0 AND ${only ? 'm.id = ?' : "m.status = 'finished'"})
           AND NOT EXISTS (SELECT 1 FROM match_seats o WHERE o.match = match_seats.match AND o.player = ?)`,
          into,
          from,
          ...(only ? [only] : []),
          into,
        );
        if (!only) await trim(into);
      });
    },

    async take(id, player, name) {
      const r = await need(id);
      open(r, 'live');
      const [seat] = vacantSeats(r);
      if (seat === undefined || (await concededBy(id)) !== null)
        throw new HttpError(409, 'This game has already started');
      if (r.seats.some((s) => s.player === player))
        throw new HttpError(409, "You're already in this game");
      if (!(await app.services.get(PLAYERS).get(player)))
        throw new HttpError(404, 'That player is gone');
      await store.tx(async () => {
        await store.run(
          'UPDATE match_seats SET player = ?, name = ? WHERE match = ? AND seat = ?',
          player,
          name.slice(0, 40) || 'Player',
          id,
          seat,
        );
        // Time to answer counts from now.
        const t = now();
        await store.run(
          'UPDATE matches SET touched = ?, expires = ? WHERE id = ?',
          t,
          t + L.idleMs,
          id,
        );
      });
      return seat;
    },

    partners: async (player, limit = 30) =>
      (
        await store.all<{ player: string }>(
          `SELECT o.player FROM (
             SELECT m.id, m.started FROM match_seats s JOIN matches m ON m.id = s.match
             WHERE s.player = ? AND m.solo = 0 ORDER BY m.started DESC LIMIT 200
           ) mine JOIN match_seats o ON o.match = mine.id
           WHERE o.player IS NOT NULL AND o.player != ?
           GROUP BY o.player ORDER BY max(mine.started) DESC LIMIT ?`,
          player,
          player,
          limit,
        )
      ).map((r) => r.player),

    advance: (id, inputs, step, between) =>
      locked(id, async () => {
        const r = await need(id);
        const whole = !Array.isArray(inputs);
        const played: LoggedMove[] = whole ? [{ seat: 0, move: ['replay', inputs] }] : [];
        if (whole && r.status === 'finished' && r.mode === 'replay') {
          const prior = await store.get<{ move: string }>(
            'SELECT move FROM match_moves WHERE match = ? ORDER BY seq DESC LIMIT 1',
            id,
          );
          if (prior?.move === JSON.stringify(played[0].move)) return r;
        }
        const before = open(r, 'replay');
        if (step !== undefined && step !== before.step)
          throw new HttpError(409, 'The game moved on. Try again.');
        const rules = await rulesFor(r.version);
        const ran = await watched(
          r.game,
          r.version,
          Array.isArray(inputs)
            ? rules.call('advance', { match: before, inputs })
            : replayTape(rules, before, inputs, between),
        );
        if (whole && !ran.result) throw new HttpError(422, "This run isn't over");
        const after = { ...ran, seq: before.seq + 1 };
        const entries = await entriesFor(rules, r, after);
        return save(r, before.seq, after, played, entries);
      }),

    close,

    log: async (id) =>
      (await store.get('SELECT 1 FROM matches WHERE id = ? AND direct = ?', id, DEVICE))
        ? []
        : (
            await store.all<{ seat: number; move: string }>(
              'SELECT seat, move FROM match_moves WHERE match = ? ORDER BY seq',
              id,
            )
          ).map((m) => ({ seat: m.seat, move: JSON.parse(m.move) })),

    mover: async (id) =>
      (
        await store.get<{ seat: number }>(
          `SELECT m.seat FROM match_moves m JOIN match_seats s ON s.match = m.match AND s.seat = m.seat
         WHERE m.match = ? AND s.bot IS NULL ORDER BY m.seq DESC LIMIT 1`,
          id,
        )
      )?.seat ?? null,
    onMove: movers.add,

    subscribe(id, fn) {
      const set = watchers.get(id) ?? listeners<[MatchRecord]>({ after: store });
      watchers.set(id, set);
      const stop = set.add(fn);
      return () => {
        stop();
        if (!set.size && watchers.get(id) === set) watchers.delete(id);
      };
    },
    onGame(fn) {
      gameWatchers.add(fn);
      return () => void gameWatchers.delete(fn);
    },
    onError: faults.add,
    onFinish: finishers.add,

    async today(game, player) {
      const t = now();
      const day = platformDay(t);
      const daily = game.manifest.daily;
      if (!daily) throw new HttpError(404, 'This is not a daily game');
      const a = player ? await attempts(game.slug, player, day) : undefined;
      const r = a ? await get(a.match) : null;
      return {
        day,
        attempts: daily.attempts,
        used: a?.used ?? 0,
        available: await series.has(game, dayRef(game.slug, day)),
        match: r && { id: r.id, status: r.status, result: r.result },
        endsAt: periodEnd('day', t)!,
      };
    },

    playedToday: async (player) =>
      new Map(
        (
          await store.all<{ game: string; status: MatchStatus }>(
            `SELECT a.game, m.status FROM daily_attempts a JOIN matches m ON m.id = a.match
             WHERE a.player = ? AND a.day = ?`,
            player,
            platformDay(now()),
          )
        ).map((r) => [r.game, r.status]),
      ),

    async history(
      player,
      { game, only, limit = 20, before = Number.MAX_SAFE_INTEGER, casual = false } = {},
    ) {
      const from = `FROM match_seats s JOIN matches m ON m.id = s.match
        WHERE s.player = ? AND m.status = 'finished' AND ${casual ? 'm.casual = 1 AND m.daily = 0' : 'm.casual = 0'}${game == null ? '' : ' AND m.game = ?'}${only ? ` AND m.game IN (${marks(only)})` : ''}`;
      const args = [player, ...(game == null ? [] : [game]), ...(only ?? [])];
      const rows = await store.all<any>(
        `SELECT m.id, m.game, m.day, m.status, m.ranked, m.daily, m.direct, m.result, m.ended, m.version, s.won, s.seat
         ${from} AND m.ended < ? ORDER BY m.ended DESC LIMIT ?`,
        ...args,
        wholeAtLeast(before),
        limit,
      );
      const versions = [...new Set<string>(rows.map((m) => m.version))];
      const titles = new Map<string, string>(
        versions.length
          ? (
              await store.all<{ version: string; manifest: string }>(
                `SELECT version, manifest FROM match_versions WHERE version IN (${marks(versions)})`,
                ...versions,
              )
            ).map((v) => [v.version, (JSON.parse(v.manifest) as Manifest).name])
          : [],
      );
      const sum = (await store.get<{ played: number; won: number }>(
        `SELECT count(*) AS played, coalesce(sum(s.won), 0) AS won ${from}`,
        ...args,
      ))!;
      const days = await store.all<{ day: string }>(
        `SELECT DISTINCT m.day ${from} ORDER BY m.day DESC LIMIT 1000`,
        ...args,
      );
      let streak = 0;
      let at = now();
      if (days[0] && days[0].day !== platformDay(at)) at -= DAY;
      for (const d of days) {
        if (d.day !== platformDay(at)) break;
        streak++;
        at -= DAY;
      }
      const others =
        casual && rows.length
          ? await store.all<{
              match: string;
              player: string | null;
              name: string;
              bot: string | null;
            }>(
              `SELECT match, player, name, bot FROM match_seats
             WHERE match IN (${marks(rows)}) AND player IS DISTINCT FROM ? ORDER BY seat`,
              ...rows.map((m) => m.id),
              player,
            )
          : [];
      const name = casual
        ? await namer(
            app,
            others.flatMap((o) => (o.player ? [o.player] : [])),
          )
        : null;
      const matches: PlayedMatch[] = rows.map((m) => ({
        ...(name
          ? {
              with: others
                .filter((o) => o.match === m.id)
                .map((o) => (o.player ? name(o.player) : o.name)),
            }
          : {}),
        ...(parse<Result>(m.result)?.forfeit === m.seat ? { forfeited: true as const } : {}),
        ...(m.direct === DEVICE && parse<Result>(m.result)?.forfeit === undefined
          ? { unverified: true as const }
          : {}),
        id: m.id,
        game: m.game,
        title: titles.get(m.version)!,
        day: m.day,
        status: m.status,
        ranked: !!m.ranked,
        daily: !!m.daily,
        result: parse(m.result),
        won: !!m.won,
        endedAt: m.ended,
      }));
      return { matches, played: sum.played, won: sum.won, streak };
    },

    stats: async (game, since = 0) =>
      (await store.get<GameStats>(
        `SELECT count(DISTINCT m.id) AS started,
           count(DISTINCT CASE WHEN m.status = 'finished' THEN m.id END) AS finished,
           count(DISTINCT s.player) AS players
         FROM matches m JOIN match_seats s ON s.match = m.id WHERE m.game = ? AND m.started >= ? AND NOT ${ARCHIVED}`,
        game,
        since,
      ))!,

    daily: async (game, day) =>
      store.all(
        `SELECT day, count(*) AS started, sum(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) AS finished
         FROM matches m WHERE game = ? AND day >= ? AND NOT ${ARCHIVED} GROUP BY day ORDER BY day`,
        game,
        day,
      ),

    content,
    series,
    fill,
    trial,
    refilled: refill,

    settled,

    firstDaily: async (game) =>
      (
        await store.get<{ day: string | null }>(
          'SELECT min(day) AS day FROM matches WHERE game = ? AND daily = 1 AND casual = 0',
          game,
        )
      )?.day ?? null,

    async archived(game, series, player, key) {
      const row = await store.get<{ id: string }>(
        key === undefined
          ? `SELECT m.id ${MINE} AND m.game = ? AND m.series = ? AND ${ARCHIVED} AND m.status = 'open' AND m.expires > ?
             ORDER BY m.touched DESC LIMIT 1`
          : `SELECT m.id ${MINE} AND m.game = ? AND m.series = ? AND ${ARCHIVED} AND m.entry = ?
             ORDER BY m.started DESC, m.arrival DESC, m.id DESC LIMIT 1`,
        player,
        game,
        series,
        key ?? now(),
      );
      return row ? await get(row.id) : null;
    },

    discardArchived,

    progress: async (game, series, player, keys) =>
      (
        await store.all<any>(
          `SELECT m.entry, m.casual, m.status, m.result, m.expires ${MINE} AND m.game = ?
           AND m.series = ? AND m.entry IN (${marks(keys)})
           AND (m.casual = 1 OR m.status = 'finished')
           ORDER BY m.started, m.arrival, m.id`,
          player,
          game,
          series,
          ...keys,
        )
      ).map((r) => ({
        key: r.entry,
        archived: !!r.casual,
        status: r.status === 'open' && r.expires <= now() ? 'closed' : r.status,
        result: parse<Result>(r.result),
      })),

    async forget(player) {
      const mine = 'SELECT match FROM match_seats WHERE player = ?';
      const open = await store.all<{ id: string }>(
        `SELECT id FROM matches WHERE status = 'open' AND id IN (${mine})`,
        player,
      );
      await store.tx(async () => {
        await store.run(
          `DELETE FROM matches WHERE id IN (${mine}) AND NOT EXISTS
           (SELECT 1 FROM match_seats o WHERE o.match = matches.id AND o.player IS NOT NULL AND o.player != ?)`,
          player,
          player,
        );
        await store.run(
          `UPDATE matches SET status = 'closed', ended = ? WHERE status = 'open' AND id IN (${mine})`,
          now(),
          player,
        );
        // Shared matches keep their result but lose the state that names the player.
        await store.run(`DELETE FROM match_moves WHERE match IN (${mine})`, player);
        await store.run(`UPDATE matches SET state = NULL WHERE id IN (${mine})`, player);
        await store.run(
          "UPDATE match_seats SET player = NULL, name = 'Former player' WHERE player = ?",
          player,
        );
        await store.run('DELETE FROM daily_attempts WHERE player = ?', player);
      });
      return async () => {
        for (const { id } of open) {
          const r = watchers.has(id) ? await get(id) : null;
          if (r) await watchers.get(id)?.tell(r);
        }
      };
    },

    async carryOver() {
      const used = await store.all<{ game: string; version: string; digest: string | null }>(
        `SELECT DISTINCT m.game, m.version, r.digest FROM matches m
         LEFT JOIN match_rules r USING (version) WHERE m.state IS NOT NULL`,
      );
      for (const { game: slug, version, digest } of used) {
        const program = await app.catalog.rules(version);
        if (program !== null) {
          if (!digest) await store.run(ADD_RULES, version, digestOf(program));
          continue;
        }
        const game = digest && (await app.catalog.get(slug));
        if (!game) continue;
        const next = await app.catalog.rules(game.version);
        if (next === null || digestOf(next) !== digest) continue;
        await store.tx(async () => {
          await store.run(
            ADD_VERSION,
            game.version,
            JSON.stringify(game.manifest),
            await framePath(game),
          );
          await store.run(ADD_RULES, game.version, digest);
          await store.run(
            'UPDATE matches SET version = ? WHERE game = ? AND version = ?',
            game.version,
            slug,
            version,
          );
        });
      }
    },

    async sweep() {
      const t = now();
      await store.tx(async () => {
        const idle = await store.all<{ player: string }>(
          `SELECT DISTINCT s.player FROM matches m JOIN match_seats s ON s.match = m.id
           WHERE m.status = 'open' AND m.expires <= ? AND s.player IS NOT NULL`,
          t,
        );
        await store.run(
          "UPDATE matches SET status = 'closed', ended = expires WHERE status = 'open' AND expires <= ?",
          t,
        );
        for (const s of idle) await trim(s.player);
        await strip(
          "SELECT id FROM matches WHERE status != 'open' AND state IS NOT NULL AND ended < ?",
          t - L.keepMs,
        );
        await store.run('DELETE FROM daily_attempts WHERE day < ?', platformDay(t - L.keepMs));
      });
      for (const { id } of await store.all<{ id: string }>(
        "SELECT id FROM matches WHERE conceded IS NOT NULL AND status = 'open'",
      ))
        settle(id);
      for (const { id } of await store.all<{ id: string }>(
        "SELECT id FROM matches WHERE botting IS NOT NULL AND status = 'open'",
      ))
        carryOn(id);
    },
  } satisfies Matches;
}
