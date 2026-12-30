import { randomUUID } from 'node:crypto';
import type {
  GameDetail,
  LiveMatch,
  MatchStatus,
  PlayedMatch,
  PlayerHistory,
  Today,
} from 'zolvery/platform';
import {
  type BoardEntry,
  checkMove,
  deriveSeed,
  ExecError,
  forfeit,
  isDaily,
  type Json,
  type LoggedMove,
  type Manifest,
  type Match,
  type MatchSeat,
  type Move,
  newSeed,
  type Observation,
  observe,
  periodEnd,
  platformDay,
  playBot,
  type Result,
  type Rules,
  RulesError,
  replayTape,
  resolveSettings,
  runMs,
  type Seat,
  type Settings,
  startOf,
  type Tape,
  takesContent,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { type App, PLAYERS, serviceKey } from '../core/app';
import { HttpError } from '../core/http';
import { type Content, createContent } from './content';
import { namer, serializer } from './shared';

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
  /** Bot moves played in one go. */
  botMoves: 50,
  rulesCacheChars: 4 * 1024 * 1024,
};

export interface Player {
  /** Account id, or null for a bot. */
  player: string | null;
  name: string;
  bot?: MatchSeat['bot'];
}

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
  get(id: string): MatchRecord | null;
  /** The player's latest open solo match of a game, optionally only daily or ordinary ones. */
  current(game: string, player: string, daily?: boolean): MatchRecord | null;
  /** The rules of a match's version, for features that run them themselves. */
  rules(version: string): Promise<Rules>;
  /** Closes a match whose version is gone and returns any daily attempt it used. */
  abandon(id: string): void;
  /**
   * Keeps a game's open matches off its boards once those start over. They
   * can still finish, and any daily attempt they used comes back.
   */
  unrank(game: string): void;
  /** Closes the open matches of a deleted game and removes its daily content. */
  drop(game: string): void;
  /**
   * Hears `unrank` and `drop`. Runs inside the caller's transaction; a
   * function it returns runs once that transaction is over.
   */
  onGame(fn: (game: string, change: GameChange) => void | (() => void)): () => void;
  /** What `player` may see. Null or a non-player sees the spectator view. */
  observe(record: MatchRecord, player: string | null): Promise<Observation>;
  /**
   * Applies `player`'s move and any bot replies. With `seq`, a repeated
   * request succeeds without applying twice.
   */
  move(id: string, player: string, move: unknown, seq?: number): Promise<Moved>;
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
  /** Ends a match without a result. */
  close(id: string): void;
  log(id: string): LoggedMove[];
  /** Hears every change to one match. */
  subscribe(id: string, fn: (record: MatchRecord) => void): () => void;
  /** Hears every finished match, after boards are updated. */
  onFinish(fn: (record: MatchRecord) => void): () => void;
  /** Hears every failure in a game's rules. */
  onError(fn: (error: MatchError) => void): () => void;
  today(game: Pick<GameDetail, 'slug' | 'manifest'>, player: string | null): Today;
  /** The latest daily match of each game the player started today. */
  playedToday(player: string): Map<string, MatchStatus>;
  /** Finished matches, newest first. `only` limits them to these games. */
  history(
    player: string,
    o?: { game?: string; only?: string[]; limit?: number; before?: number },
  ): PlayerHistory;
  stats(game: string, since?: number): GameStats;
  /** The same counts for each day from `day` on. */
  daily(game: string, day: string): { day: string; started: number; finished: number }[];
  content: Content;
  /**
   * Removes a player's history and attempts. Runs when an account is deleted.
   * Returns a function that tells watchers of matches it closed.
   */
  forget(player: string): () => void;
  /** Closes expired matches and drops old logs. Runs hourly. */
  sweep(): void;
}

export const MATCHES = serviceKey<Matches>('matches');

const parse = <T>(s: string | null): T | null => (s === null ? null : JSON.parse(s));

export function createMatches(app: App, now = () => Date.now()): Matches {
  const { store } = app;
  const L = MATCH_LIMITS;

  store.run('INSERT OR IGNORE INTO match_secrets VALUES (?, ?)', 'seed', newSeed());
  const secret =
    app.config.env.SEED_SECRET ||
    store.get<{ value: string }>("SELECT value FROM match_secrets WHERE name = 'seed'")!.value;

  // Rules programs, bounded by size.
  const cache = new Map<string, { rules: Rules; size: number }>();
  let cached = 0;
  async function rulesFor(version: string): Promise<Rules> {
    const hit = cache.get(version);
    if (hit) return hit.rules;
    const program = await app.catalog.rules(version);
    if (program === null) throw new HttpError(410, 'This version of the game is gone');
    const rules = app.rules.rules(program);
    if (!cache.has(version)) {
      cache.set(version, { rules, size: program.length });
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

  const watchers = new Map<string, Set<(r: MatchRecord) => void>>();
  const finishers = new Set<(r: MatchRecord) => void>();
  const faults = new Set<(e: MatchError) => void>();
  const tell = <T>(fns: Iterable<(r: T) => void> | undefined, r: T) => {
    for (const fn of fns ?? []) {
      try {
        fn(r);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const fault = (game: string, version: string, e: unknown) => {
    if (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) return;
    if (e instanceof RulesError || e instanceof ExecError)
      tell(faults, { game, version, message: e.message });
  };
  /** Reports failures of the rules, then rethrows. */
  const watched = <T>(game: string, version: string, work: Promise<T>): Promise<T> =>
    work.catch((e) => {
      fault(game, version, e);
      throw e;
    });

  const content = createContent(app, rulesFor, now);

  const framePath = (url: string) => new URL(url, 'http://x').pathname;
  const expiry = (daily: boolean, day: string) =>
    daily ? periodEnd('day', Date.parse(`${day}T00:00:00Z`))! + L.graceMs : now() + L.idleMs;

  function get(id: string): MatchRecord | null {
    const row = store.get<any>(
      'SELECT m.*, v.manifest, v.frame FROM matches m JOIN match_versions v USING (version) WHERE m.id = ?',
      id,
    );
    if (!row) return null;
    const expired = row.status === 'open' && row.expires <= now();
    return {
      id: row.id,
      game: row.game,
      version: row.version,
      frame: (app.config.frameOrigin ?? '') + row.frame,
      manifest: JSON.parse(row.manifest),
      mode: row.mode,
      day: row.day,
      status: expired ? 'closed' : row.status,
      ranked: !!row.ranked,
      solo: !!row.solo,
      daily: !!row.daily,
      seats: store.all<any>(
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
  const need = (id: string) => {
    const r = get(id);
    if (!r) throw new HttpError(404, 'No such match');
    return r;
  };

  async function bots(rules: Rules, match: Match, played: LoggedMove[]) {
    // Without turns every seat may always act, so each bot answers once.
    const answered = new Set<Seat>();
    for (let i = 0; i < L.botMoves && !match.result; i++) {
      const turn = match.turn.filter((s) => !answered.has(s));
      const r = await playBot(rules, { ...match, turn }).catch((e) => {
        throw e instanceof ExecError || e instanceof RulesError ? e : new RulesError(e.message);
      });
      if (!r) break;
      match = r.match;
      played.push(r.played);
      if (match.turn.length > 1 || turn.length > 1) answered.add(r.played.seat);
    }
    return match;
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
      tell(faults, {
        game: r.game,
        version: r.version,
        message: `Scoring: ${(e as Error).message}`,
      });
      return [];
    }
  }

  const refund = (id: string) => {
    store.run('DELETE FROM daily_attempts WHERE match = ? AND used <= 1', id);
    store.run('UPDATE daily_attempts SET used = used - 1 WHERE match = ?', id);
  };
  // The last reset of each game's boards, for matches that were starting then.
  let resets = 0;
  const lastReset = new Map<string, number>();
  const gameWatchers = new Set<(game: string, change: GameChange) => void | (() => void)>();
  const gameChanged = (game: string, change: GameChange) => {
    for (const fn of gameWatchers) {
      const after = fn(game, change);
      // Transactions are synchronous, so this runs after the caller's.
      if (after) queueMicrotask(() => tell([after], null));
    }
  };

  function save(
    r: MatchRecord,
    before: number,
    m: Match,
    played: LoggedMove[],
    entries: BoardEntry[],
  ) {
    const next = write(r, before, m, played, entries);
    tell(watchers.get(r.id), next);
    if (next.result) tell(finishers, next);
    return next;
  }

  function write(
    r: MatchRecord,
    before: number,
    m: Match,
    played: LoggedMove[],
    entries: BoardEntry[],
  ) {
    const t = now();
    store.tx(() => {
      const { changes } = store.run(
        `UPDATE matches SET state = ?, seq = ?, touched = ?, expires = ?, status = ?, result = ?, ended = ?
         WHERE id = ? AND seq = ? AND status = 'open'`,
        JSON.stringify(m),
        m.seq,
        t,
        expiry(r.daily, r.day),
        m.result ? 'finished' : 'open',
        m.result ? JSON.stringify(m.result) : null,
        m.result ? t : null,
        r.id,
        before,
      );
      if (!changes) throw new HttpError(409, 'This match has moved on');
      played.forEach((p, i) => {
        store.run(
          'INSERT INTO match_moves VALUES (?, ?, ?, ?, ?)',
          r.id,
          before + i,
          p.seat,
          JSON.stringify(p.move),
          t,
        );
      });
      if (!m.result) return;
      // Read again, since `unrank` may have run while the rules did.
      const ranked = !!store.get<{ ranked: number }>(
        'SELECT ranked FROM matches WHERE id = ?',
        r.id,
      )?.ranked;
      if (!ranked && r.daily) refund(r.id);
      if (m.result.winners.length === 1)
        store.run(
          'UPDATE match_seats SET won = 1 WHERE match = ? AND seat = ?',
          r.id,
          m.result.winners[0],
        );
      const scored = entries.flatMap((e) => {
        const s = r.seats[e.seat];
        return s?.player ? [{ ...e, player: s.player, name: s.name }] : [];
      });
      if (scored.length && ranked)
        app.services.get(BOARDS).record({
          game: r.game,
          match: r.id,
          manifest: r.manifest,
          day: r.day,
          durationMs: r.manifest.realtime
            ? runMs(m.step, r.manifest.realtime.rate)
            : Math.max(0, t - r.startedAt),
          entries: scored,
        });
    });
    return need(r.id);
  }

  const attempts = (game: string, player: string, day: string) =>
    store.get<{ used: number; match: string }>(
      'SELECT used, match FROM daily_attempts WHERE game = ? AND player = ? AND day = ?',
      game,
      player,
      day,
    );

  function spend(game: string, player: string, day: string, max: number, id: string) {
    if ((attempts(game, player, day)?.used ?? 0) >= max)
      throw new HttpError(409, "You've used today's attempts");
    store.run(
      `INSERT INTO daily_attempts VALUES (?, ?, ?, 1, ?)
       ON CONFLICT DO UPDATE SET used = used + 1, match = excluded.match`,
      game,
      player,
      day,
      id,
    );
  }

  function close(id: string) {
    const t = now();
    const { changes } = store.run(
      "UPDATE matches SET status = 'closed', ended = ? WHERE id = ? AND status = 'open'",
      t,
      id,
    );
    if (changes && watchers.has(id)) tell(watchers.get(id), need(id));
  }

  const open = (r: MatchRecord, mode: MatchRecord['mode']): Match => {
    if (r.mode !== mode) throw new HttpError(400, 'This match is played another way');
    if (r.status !== 'open' || !r.match) throw new HttpError(409, 'This match is over');
    return r.match;
  };

  return {
    async create({ game, seats, settings, mode, daily: want, ranked = true, solo = false }) {
      const { manifest, slug, version } = game;
      const people = seats.flatMap((s) => (s.player ? [s.player] : []));
      if (!people.length || new Set(people).size !== people.length)
        throw new HttpError(400, 'A match needs distinct players');
      if (seats.some((s) => !s.player === !s.bot))
        throw new HttpError(400, 'Each seat is a player or a bot');
      if (seats.length < manifest.seats.min || seats.length > manifest.seats.max)
        throw new HttpError(400, 'Wrong number of seats');
      if (seats.some((s) => s.bot) && !manifest.hasBot)
        throw new HttpError(400, 'This game has no bots');
      let chosen: Settings;
      try {
        chosen = resolveSettings(manifest.settings, settings ?? {});
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      mode ??= manifest.realtime ? 'replay' : 'live';
      if ((mode === 'replay') !== !!manifest.realtime)
        throw new HttpError(400, 'Wrong mode for this game');

      const day = platformDay(now());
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
        throw new HttpError(400, 'This game has only a daily match');
      const daily = shared ? manifest.daily : null;
      if (daily && !ranked) throw new HttpError(400, 'Daily matches are always ranked');
      if (daily)
        for (const p of people)
          if ((attempts(slug, p, day)?.used ?? 0) >= daily.attempts)
            throw new HttpError(409, "You've used today's attempts");

      let extra: Json | undefined;
      if (daily) {
        extra = takesContent(manifest) ? (content.get(slug, day) ?? undefined) : undefined;
        if (extra === undefined && !daily.generated)
          throw new HttpError(404, "There's nothing to play today");
      }
      const seen = resets;
      const rules = await rulesFor(version);
      const list = seats.map((s) => ({
        player: s.player,
        name: s.name.slice(0, 40) || 'Player',
        bot: s.bot ?? null,
      }));
      let match = await watched(
        slug,
        version,
        rules.call('start', {
          seed: daily ? await deriveSeed(secret, slug, day) : newSeed(),
          day,
          seats: list.map(({ name, bot }) => ({ name, bot })),
          settings: chosen,
          daily: shared,
          ...(extra === undefined ? {} : { content: extra }),
        }),
      );
      const played: LoggedMove[] = [];
      if (mode === 'live') match = await watched(slug, version, bots(rules, match, played));
      match = { ...match, daily: shared };
      const entries = await entriesFor(rules, { ranked, manifest, game: slug, version }, match);

      const id = randomUUID();
      const t = now();
      const made = store.tx(() => {
        const players = app.services.get(PLAYERS);
        if (people.some((p) => !players.get(p))) throw new HttpError(404, 'That player is gone');
        if (daily) for (const p of people) spend(slug, p, day, daily.attempts, id);
        store.run(
          'INSERT OR IGNORE INTO match_versions VALUES (?, ?, ?)',
          version,
          JSON.stringify(manifest),
          framePath(game.frame),
        );
        store.run(
          `INSERT INTO matches (id, game, version, mode, day, status, ranked, solo, daily, seq, state, started, touched, expires)
           VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, 0, ?, ?, ?, ?)`,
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
          expiry(shared, day),
        );
        list.forEach((s, i) => {
          store.run(
            'INSERT INTO match_seats (match, seat, player, name, bot) VALUES (?, ?, ?, ?, ?)',
            id,
            i,
            s.player,
            s.name,
            s.bot,
          );
        });
        return played.length || match.result
          ? write(need(id), 0, match, played, entries)
          : need(id);
      });
      if (made.result) tell(finishers, made);
      return made;
    },

    get,

    rules: rulesFor,

    abandon(id) {
      store.tx(() => {
        const r = get(id);
        if (r?.status !== 'open') return;
        close(id);
        refund(id);
      });
    },

    unrank(game) {
      lastReset.delete(game);
      lastReset.set(game, ++resets);
      if (lastReset.size > 100) lastReset.delete(lastReset.keys().next().value!);
      store.run("UPDATE matches SET ranked = 0 WHERE game = ? AND status = 'open'", game);
      gameChanged(game, 'unranked');
    },

    drop(game) {
      store.tx(() => {
        store.run(
          "UPDATE matches SET status = 'closed', ended = ? WHERE game = ? AND status = 'open'",
          now(),
          game,
        );
        store.run('DELETE FROM daily_content WHERE game = ?', game);
        gameChanged(game, 'dropped');
      });
    },

    current(game, player, daily) {
      const d = daily === undefined ? null : Number(daily);
      const row = store.get<{ id: string }>(
        `SELECT m.id FROM match_seats s JOIN matches m ON m.id = s.match
         WHERE s.player = ? AND m.game = ? AND m.solo = 1 AND (? IS NULL OR m.daily = ?) AND m.status = 'open' AND m.expires > ?
         ORDER BY m.started DESC LIMIT 1`,
        player,
        game,
        d,
        d,
        now(),
      );
      return row ? get(row.id) : null;
    },

    async view(r, player) {
      return {
        id: r.id,
        game: r.game,
        version: r.version,
        frame: r.frame,
        ranked: r.ranked,
        daily: r.daily,
        status: r.status,
        observation: await this.observe(r, player),
        today:
          r.manifest.daily && player
            ? this.today({ slug: r.game, manifest: r.manifest }, player)
            : null,
      };
    },

    forfeit: (id, player, seq) =>
      locked(id, async () => {
        const r = need(id);
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat < 0) throw new HttpError(403, "You're not in this match");
        const before = open(r, 'live');
        if (before.seats.length < 2) throw new HttpError(400, 'There is no one to forfeit to');
        if (seq !== undefined && seq !== before.seq)
          throw new HttpError(409, 'The game moved on. Try again.');
        const after = forfeit(before, seat);
        const scored = r.manifest.boards.some((b) => b.kind === 'score' && b.forfeits);
        const entries =
          r.ranked && scored ? await entriesFor(await rulesFor(r.version), r, after) : [];
        return save(r, before.seq, after, [], entries);
      }),

    async observe(r, player) {
      if (!r.match) throw new HttpError(410, 'This match is too old to show');
      const i = player === null ? -1 : r.seats.findIndex((s) => s.player === player);
      const me = i < 0 ? null : i;
      const seen = await watched(
        r.game,
        r.version,
        observe(await rulesFor(r.version), r.match, me, me === null ? [] : [me]),
      );
      const name = namer(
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
        const r = need(id);
        const seat = r.seats.findIndex((s) => s.player === player);
        if (seat < 0) throw new HttpError(403, "You're not in this match");
        let move: Move;
        try {
          move = checkMove(raw);
        } catch (e) {
          return { ok: false, reason: (e as Error).message, record: r };
        }
        if (seq !== undefined && r.match && seq !== r.match.seq) {
          const prior = store.get<{ seat: number; move: string }>(
            'SELECT seat, move FROM match_moves WHERE match = ? AND seq = ?',
            id,
            seq,
          );
          if (prior?.seat === seat && prior.move === JSON.stringify(move))
            return { ok: true, record: r };
          return { ok: false, reason: 'The game moved on. Try again.', record: r };
        }
        if (r.status !== 'open' && r.mode === 'live')
          return { ok: false, reason: 'This match is over', record: r };
        const before = open(r, 'live');
        if (before.seq >= L.moves)
          return { ok: false, reason: 'This match is too long', record: r };
        const rules = await rulesFor(r.version);
        const step = await watched(
          r.game,
          r.version,
          rules.call('move', { match: before, seat, move }),
        );
        if (!step.ok) return { ok: false, reason: step.reason, record: r };
        const played = [{ seat, move }];
        const after = await watched(r.game, r.version, bots(rules, step.match, played));
        const entries = await entriesFor(rules, r, after);
        return { ok: true, record: save(r, before.seq, after, played, entries) };
      }),

    advance: (id, inputs, step, between) =>
      locked(id, async () => {
        const r = need(id);
        const whole = !Array.isArray(inputs);
        const played: LoggedMove[] = whole ? [{ seat: 0, move: ['replay', inputs] }] : [];
        if (whole && r.status === 'finished' && r.mode === 'replay') {
          const prior = store.get<{ move: string }>(
            'SELECT move FROM match_moves WHERE match = ? ORDER BY seq DESC LIMIT 1',
            id,
          );
          if (prior?.move === JSON.stringify(played[0].move)) return r;
        }
        const before = open(r, 'replay');
        if (step !== undefined && step !== before.step)
          throw new HttpError(409, 'This match has moved on');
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

    log: (id) =>
      store
        .all<{ seat: number; move: string }>(
          'SELECT seat, move FROM match_moves WHERE match = ? ORDER BY seq',
          id,
        )
        .map((m) => ({ seat: m.seat, move: JSON.parse(m.move) })),

    subscribe(id, fn) {
      const set = watchers.get(id) ?? new Set();
      watchers.set(id, set.add(fn));
      return () => {
        set.delete(fn);
        if (!set.size && watchers.get(id) === set) watchers.delete(id);
      };
    },
    onGame(fn) {
      gameWatchers.add(fn);
      return () => void gameWatchers.delete(fn);
    },
    onError(fn) {
      faults.add(fn);
      return () => void faults.delete(fn);
    },
    onFinish(fn) {
      finishers.add(fn);
      return () => void finishers.delete(fn);
    },

    today(game, player) {
      const t = now();
      const day = platformDay(t);
      const daily = game.manifest.daily;
      if (!daily) throw new HttpError(404, 'This is not a daily game');
      const a = player ? attempts(game.slug, player, day) : undefined;
      const r = a ? get(a.match) : null;
      return {
        day,
        attempts: daily.attempts,
        used: a?.used ?? 0,
        available: daily.generated || content.get(game.slug, day) !== null,
        match: r && { id: r.id, status: r.status, result: r.result },
        endsAt: periodEnd('day', t)!,
      };
    },

    playedToday: (player) =>
      new Map(
        store
          .all<{ game: string; status: MatchStatus }>(
            `SELECT a.game, m.status FROM daily_attempts a JOIN matches m ON m.id = a.match
             WHERE a.player = ? AND a.day = ?`,
            player,
            platformDay(now()),
          )
          .map((r) => [r.game, r.status]),
      ),

    history(player, { game, only, limit = 20, before = Number.MAX_SAFE_INTEGER } = {}) {
      const from = `FROM match_seats s JOIN matches m ON m.id = s.match
        WHERE s.player = ? AND m.status = 'finished' AND (? IS NULL OR m.game = ?)
        AND (? IS NULL OR m.game IN (SELECT value FROM json_each(?)))`;
      const some = only ? JSON.stringify(only) : null;
      const args = [player, game ?? null, game ?? null, some, some];
      const rows = store.all<any>(
        `SELECT m.id, m.game, m.day, m.status, m.ranked, m.daily, m.result, m.ended, s.won, s.seat,
           (SELECT json_extract(manifest, '$.name') FROM match_versions v WHERE v.version = m.version) AS title
         ${from} AND m.ended < ? ORDER BY m.ended DESC LIMIT ?`,
        ...args,
        before,
        limit,
      );
      const sum = store.get<{ played: number; won: number }>(
        `SELECT count(*) AS played, coalesce(sum(s.won), 0) AS won ${from}`,
        ...args,
      )!;
      const days = store.all<{ day: string }>(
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
      const matches: PlayedMatch[] = rows.map((m) => ({
        ...(parse<Result>(m.result)?.forfeit === m.seat ? { forfeited: true as const } : {}),
        id: m.id,
        game: m.game,
        title: m.title,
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

    stats: (game, since = 0) =>
      store.get<GameStats>(
        `SELECT count(DISTINCT m.id) AS started,
           count(DISTINCT CASE WHEN m.status = 'finished' THEN m.id END) AS finished,
           count(DISTINCT s.player) AS players
         FROM matches m JOIN match_seats s ON s.match = m.id WHERE m.game = ? AND m.started >= ?`,
        game,
        since,
      )!,

    daily: (game, day) =>
      store.all(
        `SELECT day, count(*) AS started, sum(status = 'finished') AS finished
         FROM matches WHERE game = ? AND day >= ? GROUP BY day`,
        game,
        day,
      ),

    content,

    forget(player) {
      const mine = 'SELECT match FROM match_seats WHERE player = ?';
      const open = store.all<{ id: string }>(
        `SELECT id FROM matches WHERE status = 'open' AND id IN (${mine})`,
        player,
      );
      store.tx(() => {
        store.run(
          `DELETE FROM matches WHERE id IN (${mine}) AND NOT EXISTS
           (SELECT 1 FROM match_seats o WHERE o.match = matches.id AND o.player IS NOT NULL AND o.player != ?)`,
          player,
          player,
        );
        store.run(
          `UPDATE matches SET status = 'closed', ended = ? WHERE status = 'open' AND id IN (${mine})`,
          now(),
          player,
        );
        // Shared matches keep their result but lose the state that names the player.
        store.run(`DELETE FROM match_moves WHERE match IN (${mine})`, player);
        store.run(`UPDATE matches SET state = NULL WHERE id IN (${mine})`, player);
        store.run(
          "UPDATE match_seats SET player = NULL, name = 'Former player' WHERE player = ?",
          player,
        );
        store.run('DELETE FROM daily_attempts WHERE player = ?', player);
      });
      return () => {
        for (const { id } of open) {
          const r = watchers.has(id) ? get(id) : null;
          if (r) tell(watchers.get(id), r);
        }
      };
    },

    sweep() {
      const t = now();
      store.tx(() => {
        store.run(
          "UPDATE matches SET status = 'closed', ended = expires WHERE status = 'open' AND expires <= ?",
          t,
        );
        const old =
          "SELECT id FROM matches WHERE status != 'open' AND state IS NOT NULL AND ended < ?";
        store.run(`DELETE FROM match_moves WHERE match IN (${old})`, t - L.keepMs);
        store.run(
          "UPDATE matches SET state = NULL WHERE status != 'open' AND state IS NOT NULL AND ended < ?",
          t - L.keepMs,
        );
        store.run('DELETE FROM daily_attempts WHERE day < ?', platformDay(t - L.keepMs));
      });
    },
  };
}
