import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  CALENDAR,
  dayRef,
  type EntryRef,
  type GameDetail,
  GRACE_MS,
  type LiveMatch,
  type LiveStep,
  type MatchStatus,
  type PlayedMatch,
  type PlayerHistory,
  roundOf,
  type Today,
} from 'zolvery/platform';
import {
  BOT_MOVES,
  type BoardEntry,
  botsOwe,
  CARRY_ON,
  cadenceDay,
  cadenceOf,
  checkMove,
  counts,
  type DeviceReport,
  dealOf,
  deriveSeed,
  ExecError,
  entersVote,
  forfeit,
  isDaily,
  isVersus,
  type Json,
  type LoggedMove,
  lateMove,
  type Manifest,
  type Match,
  type MatchConfig,
  type MatchSeat,
  MOVED_ON,
  type Move,
  newSeed,
  type Observation,
  observe,
  type PreparedRules,
  type Previewed,
  type PreviewKind,
  periodEnd,
  platformDay,
  playBots,
  prepareTurn,
  previewOf,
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
  sandboxRules,
  seatsFit,
  startOf,
  type Tape,
  type TurnPlan,
  thinSteps,
  type VoteManifest,
  victors,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { type App, PLAYERS, serviceKey } from '../core/app';
import { rulesDigest } from '../core/catalog';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { listeners, namer, serializer } from '../core/shared';
import { type Content, createContent, type Trial, trialConfig } from './content';
import { type Change, DEVICE, matchDb, parse, type Stored } from './db';
import { createFill, type Fill } from './fill';
import { createRetention } from './retention';
import { createEntries, describeOnly, type Entries } from './series';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
export const MATCH_LIMITS = {
  /** Time after its day ends in which a daily match may finish. */
  graceMs: GRACE_MS,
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
  /** Today's daily match for someone without an account. Never ranked, even once they sign in. */
  guest?: boolean;
  /** Marks a match the HTTP API may resume. */
  solo?: boolean;
  /** A casual live match. Never ranked or daily. */
  casual?: boolean;
  /** True for a match between players Zolvery brought together. They stay out of `partners`. */
  matched?: boolean;
  /** Whether a player's device may run a casual match. Defaults to true. */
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
  /** True in a daily match started without an account. */
  guest: boolean;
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

/** A match by id, or as `get` just returned it, which saves loading it again. */
export type MatchRef = string | MatchRecord;

export interface Moved {
  ok: boolean;
  reason?: string;
  record: MatchRecord;
  /** True when a strict move found the match past its `seq`, or ended. */
  stale?: true;
}

/** Takes a move sent to the server for a casual match. Null leaves it to the server. */
export type Delegate = (
  record: MatchRecord,
  player: string,
  move: Move,
  seq: number,
) => Promise<Moved | null>;

/** How one match went, without its moves or state. Holds player ids, so only totals may leave. */
export interface MatchOutline
  extends Pick<
    MatchRecord,
    | 'id'
    | 'game'
    | 'mode'
    | 'status'
    | 'ranked'
    | 'guest'
    | 'solo'
    | 'daily'
    | 'casual'
    | 'archived'
    | 'device'
    | 'result'
    | 'startedAt'
    | 'touchedAt'
    | 'endedAt'
  > {
  matched: boolean;
  /** The series of the entry played, if any. */
  series: string | null;
  moves: number;
  seats: number;
  bots: number;
  /** Seats nobody took. */
  vacant: number;
  strength: MatchSeat['bot'];
  /** The first seat a person holds. */
  person: Seat | null;
  players: string[];
}

/** When people moved in one match. */
export interface MoveTimes {
  /** Milliseconds from the start to the first move. */
  first: number;
  /** Milliseconds between later moves, summed, and how many gaps that covers. */
  waited: number;
  gaps: number;
  /** People who moved. */
  movers: number;
}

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
  /** The rules of a match's version, for features that run them themselves. `behind` lets players' moves go first. */
  rules(version: string, behind?: boolean): Promise<Rules>;
  /** Names what a version's rules do, and stays the same when only its view changes. */
  digest(version: string): Promise<string>;
  /** A lasting secret key for one `purpose`, as hex. */
  key(purpose: string): Promise<string>;
  /**
   * Moves matches of a version that is gone to the game's current version
   * when both run the same rules, as after a rebuild that changed only the view
   * or how the compiler bundles the same code.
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
  /** The same summary with the part of `kind` that spectators see in mini mode. */
  preview(record: MatchRecord, kind: PreviewKind): Promise<Previewed>;
  /**
   * Applies `player`'s move and any bot replies. With `seq`, a repeated
   * request succeeds without applying twice. A move sent while other seats
   * were moving at the same time still applies if this seat may act. A
   * `strict` move applies only at exactly `seq`, and otherwise answers
   * `stale` unless it repeats the move applied there.
   */
  move(id: MatchRef, player: string, move: unknown, seq?: number, strict?: boolean): Promise<Moved>;
  /**
   * Carries a match on without the seats holding it up, through the game's
   * `carryOn`, for a waiting `player`. Refuses if the match has moved past
   * `seq`. Callers decide whether enough time has passed. With `relayed`,
   * the delegate that was offered it now hands it back.
   */
  carryOn(id: string, player: string, seq: number, relayed?: boolean): Promise<Moved>;
  /** Like `move`, for moves players send the server, which a delegate may take. */
  submit(id: MatchRef, player: string, move: unknown, seq: number): Promise<Moved>;
  delegate(fn: Delegate): void;
  /**
   * Records where the device running a `device` match says it stands. A
   * result ends the match. Callers check who may report.
   */
  report(id: string, report: DeviceReport): Promise<MatchRecord>;
  /**
   * Which of the games `only` the player had matches in lately, casual and
   * unfinished ones included, latest first. For that player alone.
   */
  recent(player: string, only: string[], limit: number): Promise<string[]>;
  /**
   * Players who shared recent matches with `player`, latest first. Leaves out matches
   * Zolvery brought strangers together for.
   */
  partners(player: string, limit?: number): Promise<string[]>;
  /**
   * How many matches `player` has a seat in, and how many of those started
   * since `since`. `guest` counts only daily matches started as a guest, which
   * are otherwise left out.
   */
  count(player: string, since: number, guest?: boolean): Promise<{ all: number; recent: number }>;
  /**
   * Gives `from`'s seats in casual matches to `into`, skipping matches `into`
   * played in. With `only`, moves just that match, even while open. Otherwise
   * moves finished ones.
   */
  transfer(from: string, into: string, only?: string): Promise<void>;
  /**
   * Keeps the daily matches `from` played as a guest for `into`, the account
   * they signed in to, which may share their id. Matches without a move are
   * dropped, and so are days `into` had already started.
   */
  settleGuest(from: string, into: string): Promise<void>;
  /**
   * Enters the vote with a match its player began as a guest, once they hold
   * an account that may rank. Other matches come back unchanged. Null when a
   * finished match left no entry, which gives its attempt back.
   */
  claim(r: MatchRecord, name: string): Promise<MatchRecord | null>;
  /** Claims entries a guest left on earlier days of a longer round that deals entries. */
  claimEarlier(game: GameDetail, player: string, name: string): Promise<void>;
  /** Seats `player` in the first vacant seat of an open match and returns that seat. */
  take(id: string, player: string, name: string): Promise<Seat>;
  /**
   * Advances a replay match. `step` guards against applying a batch twice.
   * A tape is a whole run: it must finish the match, is kept in the log, and
   * may be sent again. `between` runs between its chunks.
   */
  advance(
    id: MatchRef,
    inputs: Json[][] | Tape,
    step?: number,
    between?: () => void | Promise<void>,
  ): Promise<MatchRecord>;
  /** What `player` may see, as the API sends it. `today` follows `game` when given. */
  view(
    record: MatchRecord,
    player: string | null,
    game?: Pick<GameDetail, 'slug' | 'manifest'>,
  ): Promise<LiveMatch>;
  /**
   * Ends a live match of two or more seats because `player` gave up. With
   * `seq`, refuses if the match has moved on. With `duel`, the one other person
   * in a game without teams wins alone, ahead of any bots.
   */
  forfeit(id: string, player: string, seq?: number, duel?: boolean): Promise<MatchRecord>;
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
  /** The latest daily match of each game the player started today, or this week for weekly `games`. */
  playedToday(
    player: string,
    games?: readonly Pick<GameDetail, 'slug' | 'manifest'>[],
  ): Promise<Map<string, MatchStatus>>;
  /**
   * Finished matches, newest first. `only` limits them to these games. Casual
   * matches stay out, since a player's device may have run them, and so do
   * daily matches started as a guest. `casual` lists only those instead.
   */
  history(
    player: string,
    o?: { game?: string; only?: string[]; limit?: number; before?: number; casual?: boolean },
  ): Promise<PlayerHistory>;
  stats(game: string, since?: number): Promise<GameStats>;
  /** Matches started and finished in each of `games` since `since`. Games without any are left out. */
  counts(
    games: string[],
    since: number,
  ): Promise<{ game: string; started: number; finished: number }[]>;
  /** The same counts for each day from `day` on. */
  daily(game: string, day: string): Promise<{ day: string; started: number; finished: number }[]>;
  /** At most `limit` matches of these games started in `[from, to)`, newest first, of every kind. */
  outlines(
    games: readonly string[],
    from: number,
    to: number,
    limit: number,
  ): Promise<MatchOutline[]>;
  /** When people moved in the first `each` moves of these matches. */
  moveTimes(of: readonly MatchOutline[], each: number): Promise<Map<string, MoveTimes>>;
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
  /** The same in bounded batches, for when `forget` is too much for one transaction. */
  drain(player: string): Promise<void>;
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

/** The match changed between loading and saving. */
class MovedOn extends HttpError {
  constructor() {
    super(409, 'The game moved on. Try again.');
  }
}

const idOf = (ref: MatchRef) => (typeof ref === 'string' ? ref : ref.id);

export async function createMatches(app: App, now = () => Date.now()): Promise<Matches> {
  const { store } = app;
  const L = MATCH_LIMITS;
  const db = matchDb(store);
  const kept = createRetention(store, db, now, L);

  const made = await db.secret(newSeed());
  const secret = app.config.env.SEED_SECRET || made;

  // Rules programs, bounded by size.
  const cache = new Map<
    string,
    { rules: Rules; size: number; digest: string; later: () => Rules }
  >();
  let cached = 0;
  async function rulesFor(version: string, behind = false): Promise<Rules> {
    const hit = cache.get(version);
    if (hit) return behind ? hit.later() : hit.rules;
    const program = await app.catalog.rules(version);
    if (program === null) throw new HttpError(410, 'This game was updated. Start a new one.');
    const load = async (key: string) => {
      const file = await app.catalog.data?.(version, key);
      return file ? JSON.parse(await readFile(file.path, 'utf8')) : null;
    };
    const rules = app.rules.rules(program, load);
    let low: Rules | undefined;
    const later = () => (low ??= sandboxRules(app.rules.behind(), program, load));
    if (!cache.has(version)) {
      cache.set(version, { rules, size: program.length, digest: rulesDigest(program), later });
      cached += program.length;
    }
    for (const [k, v] of cache) {
      if (cached <= L.rulesCacheChars || k === version) break;
      cache.delete(k);
      cached -= v.size;
    }
    return behind ? later() : rules;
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
  function stateFor(
    rules: Rules,
    r: Pick<MatchRecord, 'id' | 'manifest'>,
    m: Match,
    me: Seat | null,
    known?: Json,
  ) {
    // Without a view, everyone sees the state as it is.
    if (r.manifest.hasView === false) return m.state;
    const k = `${r.id}:${m.seq}:${me}`;
    const hit = views.get(k);
    if (hit) return hit.state;
    const state =
      known === undefined ? rules.call('view', { match: m, seat: me }) : Promise.resolve(known);
    const entry = { state, size: 100 };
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
  /** Works out the calls of a turn in one rules run. */
  const planTurn = (
    rules: Rules,
    r: Pick<MatchRecord, 'ranked' | 'manifest' | 'seats'>,
    from: TurnPlan,
    between: number = BUDGET.steps.most,
  ) =>
    prepareTurn(rules, {
      ...from,
      bots: from.bots ?? BOT_MOVES,
      seats: r.manifest.hasView === false ? [] : r.seats.flatMap((s, i) => (s.player ? [i] : [])),
      between,
      entries: r.ranked && r.manifest.boards.length > 0,
    });
  /** Keeps the views a turn worked out, before anyone hears of it. */
  const keepViews = (rules: PreparedRules, r: Pick<MatchRecord, 'id' | 'manifest'>) => {
    for (const v of rules.seen ?? []) stateFor(rules, r, v.match, v.seat, v.state);
  };
  function trimViews() {
    for (const k of views.keys()) {
      if (viewed <= L.viewCacheChars) break;
      unview(k);
    }
  }

  const settled = () => platformDay(now() - L.graceMs - DAY);
  const { fill, past, mark } = createFill(store, now, settled, async (slug) => {
    const day = platformDay(now());
    const game = await app.catalog.get(slug);
    return game ? cadenceDay(game.manifest, day) : day;
  });
  const series = createEntries(
    store,
    now,
    async (game, day) => (await past()?.describe(game, day)) ?? {},
    (game, id) => app.services.get(BOARDS).sharing.challenge(game, id),
  );
  const discardArchived: Matches['discardArchived'] = ({ game, series, key }) =>
    kept.discard(game, series, [key]);
  // Past entries whose content changed lately, oldest first.
  let refills = 0;
  const refilled = new Map<string, number>();
  const nameOf = ({ game, series, key }: EntryRef) => `${game} ${series} ${key}`;
  const refill = (ref: EntryRef) =>
    store.afterCommit(() => {
      refilled.delete(nameOf(ref));
      refilled.set(nameOf(ref), ++refills);
      if (refilled.size > BUDGET.backfill.refills) refilled.delete(refilled.keys().next().value!);
    });
  const trial: Trial = async (game, day, content, behind) => {
    const rules = await rulesFor(game.version, behind);
    const seed = await deriveSeed(secret, game.slug, day);
    return rules.call('start', trialConfig(game.manifest, seed, day, content));
  };
  const content = createContent(app, trial, series, fill, past, refill, async (game, days) => {
    if (!days.length) return;
    await kept.discard(game, CALENDAR, days);
    await db.unplay(game, CALENDAR, days);
  });

  const framePath = async (game: { version: string; frame: string }) =>
    (await app.catalog.files?.urls(game.version))
      ? `/f/${game.version}`
      : new URL(game.frame, 'http://x').pathname;
  const expiry = (daily: boolean, day: string, m: Manifest) =>
    daily ? periodEnd(cadenceOf(m), Date.parse(`${day}T00:00:00Z`))! + L.graceMs : now() + L.idleMs;

  // What each record loaded here was read from.
  const sources = new WeakMap<MatchRecord, Stored>();
  const source = (r: MatchRecord) => sources.get(r)!;

  function record(s: Stored): MatchRecord {
    const expired = s.status === 'open' && s.expires <= now();
    const { manifest } = s.of;
    const r: MatchRecord = {
      id: s.id,
      game: s.game,
      version: s.version,
      frame: (app.config.frameOrigin ?? '') + s.of.frame,
      manifest,
      mode: s.mode,
      day: s.day,
      status: expired ? 'closed' : s.status,
      ranked: s.ranked,
      guest: s.guest,
      solo: s.solo,
      casual: s.casual,
      direct: s.casual && !!s.direct,
      device: s.casual && s.direct === DEVICE,
      archived: s.casual && s.daily,
      entry: s.series === null ? null : { game: s.game, series: s.series, key: s.entry! },
      botting: s.botting !== null && s.status === 'open' && !expired,
      daily: s.daily,
      seats: s.seats,
      match: s.state,
      result: s.result,
      startedAt: s.started,
      touchedAt: s.touched,
      endedAt: s.ended,
    };
    sources.set(r, s);
    return r;
  }
  const found = (s: Stored | null) => (s ? record(s) : null);
  const get = async (id: string) => found(await db.get(id));
  const need = async (id: string) => {
    const r = await get(id);
    if (!r) throw new HttpError(404, "We couldn't find that game");
    return r;
  };
  /** The record given, while nothing has changed its match since. */
  const fresh = (ref: MatchRef) => {
    const s = typeof ref === 'string' ? undefined : sources.get(ref);
    return s && db.current(s) ? record(s) : null;
  };
  const concededBy = (r: MatchRecord) => source(r).conceded;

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
    const steps = thinSteps(between, S.most);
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

  /** Matches a guest finished on earlier days of a longer round that deals entries. */
  async function earlier(
    slug: string,
    manifest: Manifest,
    dealer: VoteManifest,
    player: string,
    day: string,
  ) {
    if (dealer.period === 'day' || !entersVote(manifest)) return [];
    const from = roundOf(dealer, day)?.day;
    if (!from || from >= day) return [];
    const out: MatchRecord[] = [];
    for (const id of await db.unclaimed(slug, player, from, day)) {
      const r = await db.get(id);
      if (r && (await app.catalog.rules(r.version)) !== null) out.push(await need(id));
    }
    return out;
  }

  /** Whether one of those matches holds an entry that signing in would claim. */
  async function leftEntry(...at: Parameters<typeof earlier>) {
    for (const r of await earlier(...at)) {
      if (!r.match) continue;
      const entries = await entriesFor(await rulesFor(r.version), { ...r, ranked: true }, r.match);
      if (entries.some((e) => e.kind === 'votes' && e.entry !== null)) return true;
    }
    return false;
  }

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

  const refund = db.refund;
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

  const seated = (r: MatchRecord) => r.seats.flatMap((s) => (s.player ? [s.player] : []));

  const scored = (r: MatchRecord, entries: BoardEntry[]) =>
    entries.flatMap((e) => {
      const seat = r.seats[e.seat];
      return seat?.player ? [{ ...e, player: seat.player, name: seat.name }] : [];
    });
  /** Screens what a finished match would show others. Call before `save()`. */
  const screen = (r: MatchRecord, entries: BoardEntry[], by?: string) =>
    app.services.get(BOARDS).screening.check(r.game, r.manifest, r.day, scored(r, entries), by);

  async function save(
    r: MatchRecord,
    before: number,
    m: Match,
    played: LoggedMove[],
    entries: BoardEntry[],
    conceded = false,
    botting: number | null = null,
    replace = false,
    ready?: PreparedRules,
  ) {
    const next = await write(r, before, m, played, entries, conceded, botting, replace);
    if (ready) keepViews(ready, r);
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
    replace = false,
  ) {
    const t = now();
    const change: Change = {
      state: m,
      touched: t,
      expires: expiry(r.daily && !r.archived, r.day, r.manifest),
      moves: played,
      botting,
      conceded,
      replace,
    };
    return store.tx(async () => {
      // `ranked` comes back from the store, since `unrank` may have run while the rules did.
      const s = await db.save(source(r), before, change);
      if (!s) throw new MovedOn();
      if (!m.result) return record(s);
      if (!s.ranked && r.daily && !r.guest) await refund(r.id);
      await db.won(r.id, [...victors(m.result, r.seats.length, r.manifest.teams)]);
      const counted = scored(r, entries);
      if (counted.length && s.ranked)
        await app.services.get(BOARDS).record({
          game: r.game,
          match: r.id,
          manifest: r.manifest,
          day: r.day,
          durationMs: r.manifest.realtime
            ? runMs(m.step, r.manifest.realtime.rate)
            : Math.max(0, t - r.startedAt),
          entries: counted,
        });
      await kept.trimSoon(seated(r));
      return record(s);
    });
  }

  async function close(id: string) {
    if (!(await db.close(id, now()))) return;
    await kept.trimSoon(await db.players(id));
    if (watchers.has(id)) await watchers.get(id)?.tell(await need(id));
  }

  const open = (r: MatchRecord, mode: MatchRecord['mode']): Match => {
    if (r.mode !== mode) throw new HttpError(400, 'This match is played another way');
    if (r.status !== 'open' || !r.match) throw new HttpError(409, 'This game is over');
    return r.match;
  };

  /** Works out a forfeit's outcome and scores. */
  async function forfeited(r: MatchRecord, before: Match, seat: Seat) {
    const after = forfeit(before, seat, r.manifest);
    const scored = r.manifest.boards.some((b) => b.kind === 'score' && b.forfeits);
    const entries = r.ranked && scored ? await entriesFor(await rulesFor(r.version), r, after) : [];
    return { after, entries };
  }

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
      const seat = r && concededBy(r);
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
        end = { after: forfeit(r.match, seat, r.manifest), entries: [] };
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
  /** Plays one more run of bot moves. Answers whether more are owed. */
  async function carry(id: string, passing: () => void): Promise<boolean> {
    if (stopped) return false;
    const r = await get(id);
    if (!r?.botting || !r.match || concededBy(r) !== null) return false;
    const before = r.match;
    const { logged } = source(r);
    const ran = source(r).botting ?? 0;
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
    if (most <= 0 || logged >= L.logChars) return endless();
    const rules = await planTurn(await rulesFor(r.version), r, { match: before, bots: most }, 0);
    const played: LoggedMove[] = [];
    const after = await watched(r.game, r.version, bots(rules, before, played, most), passing);
    const entries = await entriesFor(rules, r, after);
    const still = stopped ? null : await get(id);
    if (still?.status !== 'open' || concededBy(still) !== null) return false;
    const owes = botsOwe(after, played.length, most);
    const size = logged + played.reduce((n, p) => n + JSON.stringify(p.move).length, 0);
    if (owes && (ran + played.length >= L.botRun || after.seq >= L.moves || size >= L.logChars))
      return endless();
    await save(
      r,
      before.seq,
      after,
      played,
      entries,
      false,
      owes ? ran + played.length : null,
      false,
      rules,
    );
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
            if ((await db.conceded(id)) === null)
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

  /** Marks a move as the game's `carryOn`. Only `carryOn` below holds it. */
  const PAST = Symbol('carryOn');

  async function tellClosed(ids: string[]) {
    for (const id of ids) {
      const r = watchers.has(id) ? await get(id) : null;
      if (r) await watchers.get(id)?.tell(r);
    }
  }

  async function play(
    r: MatchRecord,
    player: string,
    raw: unknown,
    seq?: number,
    strict = false,
  ): Promise<Moved> {
    const { id } = r;
    const over: Moved = { ok: false, reason: 'This game is over', record: r };
    if (strict) over.stale = true;
    const seat = r.seats.findIndex((s) => s.player === player);
    if (seat < 0) throw new HttpError(403, "You're not in this game");
    if (r.device) return { ok: false, reason: "This game runs on players' devices", record: r };
    let move: Move;
    if (raw === PAST && !r.manifest.carryOn)
      return { ok: false, reason: "This game can't carry on without them", record: r };
    try {
      move = raw === PAST ? [CARRY_ON] : checkMove(raw);
    } catch (e) {
      return { ok: false, reason: (e as Error).message, record: r };
    }
    const stale: Moved = { ok: false, reason: MOVED_ON, record: r };
    const late = seq !== undefined && !!r.match && seq !== r.match.seq;
    if (strict) {
      stale.stale = true;
      if (r.direct) return { ok: false, reason: "This game runs on players' devices", record: r };
      if (late) {
        const [next] = r.match!.seq > seq! ? await db.since(id, seq!, 1) : [];
        return next?.seat === seat && next.move === JSON.stringify(move)
          ? { ok: true, record: r }
          : stale;
      }
    }
    if (late && raw === PAST) return stale;
    if (late) {
      const now = r.match!;
      const since = now.seq > seq! ? await db.since(id, seq!, now.seats.length + 1) : [];
      const verdict = lateMove(now, seat, move, seq!, since);
      if (verdict === 'again') return { ok: true, record: r };
      if (verdict === 'stale' || r.mode !== 'live' || r.status !== 'open' || concededBy(r) !== null)
        return stale;
    }
    if ((r.status !== 'open' || concededBy(r) !== null) && r.mode === 'live') return over;
    const before = open(r, 'live');
    if (before.seq >= L.moves || source(r).logged + JSON.stringify(move).length > L.logChars)
      return { ok: false, reason: 'This game has gone on too long', record: r };
    const rules = await planTurn(await rulesFor(r.version), r, {
      match: before,
      move: { seat, move },
    });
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
    let entries = await entriesFor(rules, r, after);
    if (entries.some((e) => e.kind === 'votes')) {
      const checked = await screen(r, entries, raw === PAST ? undefined : player);
      if (checked.refused) return { ok: false, reason: checked.refused, record: r };
      entries = checked.entries;
    }
    const ran = played.length - 1;
    const owes = botsOwe(after, ran) ? ran : null;
    if (ran && !owes) keepRun(r.id, passed, after);
    try {
      return {
        ok: true,
        record: await save(r, before.seq, after, played, entries, false, owes, false, rules),
      };
    } catch (e) {
      // Someone may have conceded while the rules ran.
      if (e instanceof MovedOn && (await db.conceded(id)) !== null) return over;
      throw e;
    }
  }

  return {
    async create({
      game,
      seats,
      settings,
      mode,
      daily: want,
      ranked = true,
      guest = false,
      solo = false,
      casual = false,
      matched = false,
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

      let shared: boolean;
      try {
        shared = isDaily(manifest, {
          seats: seats.map((s) => ({ name: s.name, bot: null })),
          daily: want,
        });
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      const cadence = cadenceOf(manifest);
      // Everyone in a weekly round plays the match of its first day.
      const day =
        begins?.day ?? (shared ? cadenceDay(manifest, platformDay(now())) : platformDay(now()));
      const spent = `You've used ${cadence === 'day' ? "today's" : `this ${cadence}'s`} attempts`;
      if (manifest.daily && !shared && !manifest.daily.optional)
        throw new HttpError(400, `This game can only be played once a ${cadence}`);
      const daily = shared ? manifest.daily : null;
      const limited = archived ? null : daily;
      if (guest) {
        if (!(limited || begins?.challenge) || people.length !== 1)
          throw new HttpError(400, 'Guests play daily matches alone');
        ranked = false;
        solo = true;
      } else if (limited && !ranked) throw new HttpError(400, 'Daily matches are always ranked');
      if (limited)
        for (const p of people)
          if ((await db.used(slug, p, day)) >= limited.attempts) throw new HttpError(409, spent);

      let extra: Json | undefined;
      const filled = refills;
      const ref = daily ? (entry ?? dayRef(slug, day)) : null;
      if (ref) {
        const found = await series.find(game, ref, begins);
        if (!found)
          throw new HttpError(
            404,
            archived
              ? "There's nothing to play for that day"
              : `There's nothing to play ${cadence === 'day' ? 'today' : `this ${cadence}`}`,
          );
        extra = found.content;
      }
      const seen = resets;
      let rules: PreparedRules = await rulesFor(version);
      const digest = cache.get(version)?.digest;
      const list = seats.map((s) => ({
        player: s.player,
        name: s.name.slice(0, 40) || 'Player',
        bot: s.bot ?? null,
      }));
      const lineup = list.map(({ name, bot }) => ({ name, bot }));
      // Only matches that count are dealt other players' entries.
      const dealer = dealOf(manifest);
      const deals = dealer && ranked && !device && counts(dealer, shared ? 'daily' : 'solo');
      const challenge = begins?.challenge;
      const dealt = challenge
        ? [challenge]
        : deals
          ? await app.services.get(BOARDS).deal(slug, dealer, people[0], day)
          : [];
      // A round that outlasts a day, or a day of several attempts, may hold their entry already.
      const again = !!deals && (dealer.period !== 'day' || (daily?.attempts ?? 2) > 1);
      const entered = again
        ? await app.services.get(BOARDS).entered(slug, dealer, people[0], day)
        : !!guest &&
          !challenge &&
          !!dealer &&
          (await leftEntry(slug, manifest, dealer, people[0], day));
      const begin = async (start: MatchConfig) => {
        if (mode === 'live')
          rules = await planTurn(rules, { ranked, manifest, seats: list }, { start });
        return rules.call('start', start);
      };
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
            begin({
              seed: daily
                ? await deriveSeed(secret, ...(begins?.seedParts ?? [slug, day]))
                : newSeed(),
              day,
              seats: lineup,
              settings: chosen,
              daily: shared,
              ...(extra === undefined ? {} : { content: extra }),
              ...(daily
                ? { personal: await deriveSeed(secret, 'personal', slug, day, people[0]) }
                : {}),
              ...(dealt.length
                ? { dealt: dealt.map(({ entry, secret, group }) => ({ entry, secret, group })) }
                : {}),
              ...(entered ? { entered } : {}),
              ...(challenge ? { challenge: true } : {}),
            }),
          );
      if (dealt.length && !challenge) match = { ...match, dealing: dealt.map((d) => d.id) };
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
      const frame = await framePath(game);
      const made = await store.tx(async () => {
        const players = app.services.get(PLAYERS);
        if (await sequential.some(people, async (p) => !(await players.get(p))))
          throw new HttpError(404, 'That player is gone');
        if (limited)
          for (const p of people)
            if (!(await db.spend(slug, p, day, limited.attempts, id)))
              throw new HttpError(409, spent);
        if (entry && (refilled.get(nameOf(entry)) ?? 0) > filled)
          throw new HttpError(409, 'That day just changed. Try again.');
        if (entry) await kept.makeRoom(entry, people[0]);
        // A challenge keeps the content it borrowed as it was.
        if (ref) await mark(challenge ? dayRef(slug, day) : ref);
        const of = await db.addVersion(version, manifest, frame, digest);
        const added = record(
          await db.add(
            {
              id,
              game: slug,
              version,
              mode,
              day,
              ranked: ranked && (lastReset.get(slug) ?? 0) <= seen,
              guest,
              solo,
              daily: shared,
              casual,
              matched,
              direct: device ? DEVICE : casual && direct ? 1 : 0,
              series: ref?.series ?? null,
              entry: ref?.key ?? null,
              state: match,
              started: t,
              touched: t,
              expires: expiry(shared && !archived, day, manifest),
              seats: list,
            },
            of,
          ),
        );
        return played.length || match.result
          ? await write(added, 0, match, played, entries, false, owes ? played.length : null)
          : added;
      });
      if (played.length && !owes) keepRun(id, passed, match);
      keepViews(rules, { id, manifest });
      if (made.result) await finishers.tell(made);
      if (made.botting) carryOn(id);
      return made;
    },

    get,

    rules: rulesFor,
    async digest(version) {
      await rulesFor(version);
      return cache.get(version)!.digest;
    },
    key: (purpose) => deriveSeed(secret, '~key', purpose),

    async abandon(id) {
      await store.tx(async () => {
        const r = await get(id);
        if (r?.status !== 'open') return;
        await close(id);
        await refund(id);
      });
    },

    async unrank(game) {
      await store.tx(async () => {
        store.afterCommit(() => {
          lastReset.delete(game);
          lastReset.set(game, ++resets);
          if (lastReset.size > 100) lastReset.delete(lastReset.keys().next().value!);
        });
        await kept.unrank(game);
        await gameChanged(game, 'unranked');
      });
    },

    async drop(game) {
      await store.tx(async () => {
        await kept.drop(game);
        await gameChanged(game, 'dropped');
      });
    },

    current: async (game, player, daily) => found(await db.latest(game, player, daily, now())),

    async view(r, player, game = { slug: r.game, manifest: r.manifest }) {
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
        ...(r.guest && { guest: true as const }),
        ...(r.archived && { archived: true as const }),
        ...(Object.keys(info).length > 0 && { info }),
        status: r.status,
        observation,
        ...(steps.length > 0 && { steps }),
        ...(r.device && { device: true as const }),
        ...(r.device && isVersus(r.manifest) && { realtime: true as const }),
        ...(r.botting && { botting: true as const }),
        today: game.manifest.daily && player ? await this.today(game, player) : null,
      };
    },

    forfeit: (id, player, seq, duel) =>
      locked(id, async () => {
        const r = await need(id);
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat < 0) throw new HttpError(403, "You're not in this game");
        const before = open(r, 'live');
        if (concededBy(r) !== null) throw new HttpError(409, 'This game is over');
        if (before.seats.length < 2) throw new HttpError(400, 'There is no one to forfeit to');
        if (seq !== undefined && seq !== before.seq)
          throw new HttpError(409, 'The game moved on. Try again.');
        const { after, entries } = await forfeited(r, before, seat);
        if (duel && !r.manifest.teams && !r.manifest.coop && after.result) {
          const left = r.seats.flatMap((s, i) => (s.player && i !== seat ? [i] : []));
          if (left.length === 1) after.result = { ...after.result, winners: left };
        }
        return save(r, before.seq, after, [], entries);
      }),

    async concede(id, player) {
      const r = await get(id);
      if (r?.status !== 'open' || r.mode !== 'live' || r.seats.length < 2) return;
      const seat = r.seats.findIndex((s) => s.player === player);
      if (seat < 0) return;
      await db.concede(id, seat);
      // Concessions may happen inside a transaction.
      store.afterCommit(() => settle(id));
    },

    async summarize(r) {
      if (!r.match || r.device) return null;
      const rules = await rulesFor(r.version);
      if (!rules.summarize) return null;
      return rules.summarize(r.match, await stateFor(rules, r, r.match, null));
    },

    async preview(r, kind) {
      if (!r.match || r.device) return { summary: null, view: null };
      const rules = await rulesFor(r.version);
      const seen = await stateFor(rules, r, r.match, null);
      return previewOf(rules, r.match, seen, !!r.manifest.hasView, kind);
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

    move: (ref, player, raw, seq, strict) =>
      locked(idOf(ref), async (): Promise<Moved> => {
        const given = fresh(ref);
        if (given)
          try {
            return await play(given, player, raw, seq, strict);
          } catch (e) {
            // Another process or an untracked change got there first.
            if (!(e instanceof MovedOn)) throw e;
          }
        try {
          return await play(await need(idOf(ref)), player, raw, seq, strict);
        } catch (e) {
          if (!strict || !(e instanceof MovedOn)) throw e;
          return { ok: false, reason: MOVED_ON, record: await need(idOf(ref)), stale: true };
        }
      }),

    async carryOn(id, player, seq, relayed = false) {
      const r = !relayed && delegate ? await get(id) : null;
      if (delegate && r?.direct && r.manifest.carryOn && r.status === 'open' && r.match) {
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat >= 0 && seq === r.match.seq) {
          const taken = await delegate(r, player, [CARRY_ON], seq);
          if (taken) return taken;
          if (r.device) return { ok: false, reason: MOVED_ON, record: r };
        }
      }
      return this.move(id, player, PAST, seq);
    },

    async submit(ref, player, raw, seq) {
      const id = idOf(ref);
      const r = delegate ? (fresh(ref) ?? (await get(id))) : null;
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
          // The delegate may have waited a while.
          if (move) return this.move(id, player, raw, seq);
        }
      }
      return this.move(r ?? ref, player, raw, seq);
    },

    delegate(fn) {
      delegate = fn;
    },
    async report(id, { seq, turn, mover, result }) {
      const r = await need(id);
      if (!r.device) throw new HttpError(400, 'This match is played another way');
      const before = open(r, 'live');
      if (concededBy(r) !== null) throw new HttpError(409, 'This game is over');
      if (mover !== null && !r.seats[mover]?.player) mover = null;
      const after: Match = { ...before, seq, turn: result ? [] : turn, result };
      const moved = seq !== before.seq || !!result;
      if (!moved && JSON.stringify(turn) === JSON.stringify(before.turn)) return r;
      if (!moved) {
        // A first report says whose turn it is without counting as a move.
        const next = found(await db.setState(source(r), after));
        if (!next) throw new MovedOn();
        await watchers.get(id)?.tell(next);
        return next;
      }
      // Only who moved last is kept, for `mover`.
      const last = mover ?? (await db.mover(id));
      return save(
        r,
        before.seq,
        after,
        last === null ? [] : [{ seat: last, move: ['reported'] }],
        [],
        false,
        null,
        true,
      );
    },

    count: db.count,

    async transfer(from, into, only) {
      await store.tx(async () => {
        await db.transfer(from, into, only);
        if (!only) await kept.trimSoon([into]);
      });
    },

    async settleGuest(from, into) {
      await store.tx(async () => {
        await db.settleGuest(from, into, BUDGET.guests.daily.kept);
        if (from !== into) await kept.trimSoon([into]);
      });
    },

    async claim(seen, name) {
      if (!seen.guest || seen.archived || !entersVote(seen.manifest)) return seen;
      return locked(seen.id, async () => {
        const r = await need(seen.id);
        const player = r.seats.find((s) => s.player)?.player;
        if (!r.guest || !r.match || !player || r.status === 'closed') return r;
        const entries = await entriesFor(
          await rulesFor(r.version),
          { ...r, ranked: true },
          r.match,
        );
        const made = entries.filter(
          (e): e is Extract<BoardEntry, { kind: 'votes' }> =>
            e.kind === 'votes' && e.entry !== null,
        );
        if (r.match.result && !made.length) {
          await refund(r.id);
          return null;
        }
        const as = name.slice(0, 40) || 'Player';
        // Guests are dealt only examples, so nothing they judged counts.
        const { entries: claimed } = await app.services.get(BOARDS).screening.check(
          r.game,
          r.manifest,
          r.day,
          made.map(({ judged: _, dealing: __, ...e }) => ({ ...e, player, name: as })),
        );
        await store.tx(async () => {
          if (!(await db.claim(r.id, player, as)) || !made.length) return;
          await app.services.get(BOARDS).record({
            game: r.game,
            match: r.id,
            manifest: r.manifest,
            day: r.day,
            durationMs: Math.max(0, (r.endedAt ?? now()) - r.startedAt),
            entries: claimed,
          });
        });
        const next = await need(r.id);
        await watchers.get(r.id)?.tell(next);
        if (next.result) await finishers.tell(next);
        return next;
      });
    },

    async claimEarlier({ slug, manifest }, player, name) {
      const dealer = dealOf(manifest);
      if (!dealer) return;
      for (const r of await earlier(slug, manifest, dealer, player, platformDay(now())))
        await this.claim(r, name);
    },

    take: (id, player, name) =>
      store.tx(async () => {
        const r = await need(id);
        open(r, 'live');
        const [seat] = vacantSeats(r);
        if (seat === undefined || concededBy(r) !== null)
          throw new HttpError(409, 'This game has already started');
        if (r.seats.some((s) => s.player === player))
          throw new HttpError(409, "You're already in this game");
        if (!(await app.services.get(PLAYERS).get(player)))
          throw new HttpError(404, 'That player is gone');
        // Time to answer counts from now.
        const t = now();
        await db.seat(id, seat, player, name.slice(0, 40) || 'Player', t, t + L.idleMs);
        return seat;
      }),

    recent: async (player, only, limit) =>
      only.length && limit > 0 ? db.recent(player, only, limit) : [],
    partners: (player, limit = 30) => db.partners(player, limit),

    advance: (ref, inputs, step, between) =>
      locked(idOf(ref), async () => {
        const id = idOf(ref);
        const r = fresh(ref) ?? (await need(id));
        const whole = !Array.isArray(inputs);
        const played: LoggedMove[] = whole ? [{ seat: 0, move: ['replay', inputs] }] : [];
        if (whole && r.status === 'finished' && r.mode === 'replay') {
          if ((await db.lastMove(id)) === JSON.stringify(played[0].move)) return r;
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

    log: db.log,
    mover: db.mover,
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
      const day = cadenceDay(game.manifest, platformDay(t));
      const daily = game.manifest.daily;
      if (!daily) throw new HttpError(404, 'This is not a daily game');
      const a = player ? await db.attempt(game.slug, player, day) : undefined;
      return {
        day,
        attempts: daily.attempts,
        used: a?.used ?? 0,
        available: await series.has(game, dayRef(game.slug, day)),
        match: a?.id
          ? {
              id: a.id,
              status: a.status === 'open' && a.expires <= now() ? 'closed' : a.status,
              result: parse<Result>(a.result),
            }
          : null,
        endsAt: periodEnd(cadenceOf(game.manifest), t)!,
      };
    },

    async playedToday(player, games = []) {
      const day = platformDay(now());
      const since = new Map<string, string>();
      for (const g of games) {
        const first = cadenceDay(g.manifest, day);
        if (first !== day) since.set(g.slug, first);
      }
      return db.playedOn(player, day, since);
    },

    async history(
      player,
      { game, only, limit = 20, before = Number.MAX_SAFE_INTEGER, casual = false } = {},
    ) {
      const { rows, sum, days, others } = await db.history(player, {
        game,
        only,
        casual,
        before,
        limit,
      });
      const versions = await db.versionsOf(rows.map((m) => m.version));
      let streak = 0;
      let at = now();
      if (days[0] && days[0] !== platformDay(at)) at -= DAY;
      for (const d of days) {
        if (d !== platformDay(at)) break;
        streak++;
        at -= DAY;
      }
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
        title: versions.get(m.version)!.manifest.name,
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

    stats: (game, since = 0) => db.stats(game, since),

    counts: db.perGame,

    daily: db.perDay,

    async outlines(games, from, to, limit) {
      const out: MatchOutline[] = [];
      const t = now();
      let newest: Awaited<ReturnType<typeof db.outlines>> = [];
      for (let i = 0; i < games.length; i += 100) {
        newest = newest.concat(await db.outlines(games.slice(i, i + 100), from, to, limit));
        newest.sort((a, b) => b.started - a.started);
        if (newest.length > limit) newest.length = limit;
      }
      for (let i = 0; i < newest.length; i += 1000) {
        const rows = newest.slice(i, i + 1000);
        const seats = await db.outlineSeats(rows.map((r) => r.id));
        const held = new Map<string, typeof seats>();
        for (const s of seats) {
          const list = held.get(s.match);
          if (list) list.push(s);
          else held.set(s.match, [s]);
        }
        for (const r of rows) {
          const casual = !!r.casual;
          const at = held.get(r.id) ?? [];
          const bots = at.filter((s) => s.bot);
          out.push({
            id: r.id,
            game: r.game,
            mode: r.mode === 'replay' ? 'replay' : 'live',
            status: r.status === 'open' && r.expires <= t ? 'closed' : r.status,
            ranked: !!r.ranked,
            guest: !!r.guest,
            solo: !!r.solo,
            daily: !!r.daily,
            casual,
            archived: casual && !!r.daily,
            device: casual && r.direct === DEVICE,
            matched: !!r.matched,
            series: r.series,
            result: parse(r.result),
            startedAt: r.started,
            touchedAt: r.touched,
            endedAt: r.ended,
            moves: r.seq,
            seats: at.length,
            bots: bots.length,
            vacant: casual && !r.solo ? at.filter((s) => !s.player && !s.bot).length : 0,
            strength: bots[0]?.bot ?? null,
            person: at.find((s) => !s.bot)?.seat ?? null,
            players: at.flatMap((s) => s.player ?? []),
          });
        }
      }
      return out;
    },

    async moveTimes(of, each) {
      const out = new Map<string, MoveTimes>();
      const timed = of.filter((m) => m.mode === 'live' && !m.device && m.moves > 0);
      for (let i = 0; i < timed.length; i += 100) {
        const part = new Map(timed.slice(i, i + 100).map((m) => [m.id, m.startedAt]));
        const last = new Map<string, { at: number; who: Set<number> }>();
        for (const { match, seat, at } of await db.moveTimes([...part.keys()], each)) {
          const was = last.get(match);
          if (!was) {
            last.set(match, { at, who: new Set([seat]) });
            out.set(match, {
              first: Math.max(0, at - part.get(match)!),
              waited: 0,
              gaps: 0,
              movers: 1,
            });
            continue;
          }
          const m = out.get(match)!;
          m.waited += Math.max(0, at - was.at);
          m.gaps++;
          m.movers = was.who.add(seat).size;
          was.at = at;
        }
      }
      return out;
    },

    content,
    series,
    fill,
    trial,
    refilled: refill,

    settled,

    firstDaily: db.firstDaily,

    archived: async (game, series, player, key) =>
      found(await db.archived(game, series, player, key, now())),

    discardArchived,

    progress: async (game, series, player, keys) =>
      (await db.progress(game, series, player, keys)).map((r) => ({
        key: r.entry,
        archived: !!r.casual,
        status: r.status === 'open' && r.expires <= now() ? 'closed' : r.status,
        result: parse<Result>(r.result),
      })),

    async forget(player) {
      const open = await db.openOf(player);
      await kept.forget(player);
      return () => tellClosed(open);
    },

    async drain(player) {
      await this.forget(player).then((tell) => tell());
    },

    async carryOver() {
      for (const { game: slug, version, digest } of await db.inUse()) {
        const program = await app.catalog.rules(version);
        if (program !== null) {
          if (!digest) await db.addRules(version, rulesDigest(program));
          continue;
        }
        const game = digest && (await app.catalog.get(slug));
        if (!game) continue;
        const next = await app.catalog.rules(game.version);
        if (next === null) continue;
        const same = rulesDigest(next);
        if (same !== digest && app.catalog.earlierRules?.(game.version) !== digest) continue;
        const frame = await framePath(game);
        await store.tx(() => db.addVersion(game.version, game.manifest, frame, same));
        await kept.carry(slug, version, game.version);
      }
    },

    async sweep() {
      await kept.resume();
      await kept.sweep(now());
      for (const id of await db.owing('conceded')) settle(id);
      for (const id of await db.owing('botting')) carryOn(id);
    },
  } satisfies Matches;
}
