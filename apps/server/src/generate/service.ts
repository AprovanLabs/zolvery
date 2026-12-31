import { createHash } from 'node:crypto';
import {
  type BackfillBatch,
  CALENDAR,
  dayRef,
  type Effort,
  type GameDetail,
  type GeneratedBatch,
  type GeneratedDay,
  type GeneratedGame,
  type GeneratedStatus,
  type GenerateStatus,
  type Generator,
} from 'zolvery/platform';
import {
  addDays,
  chance,
  daysBetween,
  ExecError,
  isDay,
  type Json,
  type Match,
  newSeed,
  periodEnd,
  platformDay,
  playBots,
  RulesError,
  takesContent,
} from 'zolvery/runtime';
import { ARCHIVE, type Archives } from '../archive';
import { createLedger, type Ledger, ledgerSql, metered } from '../assist/ledger';
import { BadAnswer } from '../assist/prompt';
import { MICROS, type ModelProvider, type ModelRequest } from '../assist/provider';
import { type App, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { Filling } from '../matches/fill';
import { entryTableSql } from '../matches/schema';
import { direction, INFO, type InfoRow, infoOf } from '../matches/series';
import { MATCHES } from '../matches/service';
import { type BatchRow, createBatches } from './batches';
import { DEFAULTS, type GenerateConfig, generatorProblem } from './config';
import { parseAnswer, reviewer, screen, solver, verdict, writer } from './prompt';

export const GENERATE_SQL = `${ledgerSql('generate')}
CREATE TABLE generate_days (
  game TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  content TEXT,
  version TEXT,
  stale TEXT,
  model TEXT,
  next INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (game, day)
);
CREATE INDEX generate_days_day ON generate_days (day);
`;

/** Keys generated content by series entry. */
export const GENERATE_SERIES_SQL = `${entryTableSql(
  'generate_days',
  `status TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  content TEXT,
  version TEXT,
  stale TEXT,
  model TEXT,
  next INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL`,
  'status, tries, error, content, version, stale, model, next, at',
  'at',
)}
CREATE INDEX generate_days_key ON generate_days (series, key);
`;

/** Marks days filled from reviewed batches, which no model made. */
export const SUPPLIED_SQL =
  'ALTER TABLE generate_days ADD COLUMN supplied INTEGER NOT NULL DEFAULT 0;';

const ON_CALENDAR = `series = '${CALENDAR}'`;

const L = BUDGET.generate;
const B = BUDGET.backfill;
/** Live content is made only for days yet to begin. */
const AHEAD: Filling = { lead: 1 };
const hashOf = (json: string) => createHash('sha256').update(json).digest('hex').slice(0, 32);
const REVIEW_OUTPUT = 3000;

type Status = Exclude<GeneratedStatus, 'making' | 'replaced'>;
interface Row {
  game: string;
  series: string;
  key: string;
  title: string | null;
  added: number;
  backfill: number;
  status: Status;
  tries: number;
  error: string | null;
  content: string | null;
  /** The game version that last played `content`. */
  version: string | null;
  /** A game version that refused `content`. */
  stale: string | null;
  model: string | null;
  next: number;
  at: number;
  batch: number | null;
  hash: string | null;
  supplied: number;
}

/** One day of generated content. Holds the solution, so never send it to players. */
export interface Generated {
  game: string;
  day: string;
  status: GeneratedStatus;
  /** What players get, or null unless `status` is `stored`. */
  content: Json | null;
  model: string | null;
  /** When its status last changed. */
  at: number;
}

export interface Generate {
  /** The record of one day, past or future. Matches read the same content through `MATCHES.series`. */
  get(game: string, day: string): Generated | null;
  /** Rechecks upcoming content and fills missing days. Calls made meanwhile share the run. */
  run(): Promise<void>;
  /** Checks content from a reviewed batch as generated content is checked. Throws a 422. */
  check(game: GameDetail, content: unknown): Promise<Json>;
  /**
   * Stores checked content on the game's next free day and returns that day.
   * `then` runs in the same transaction. Null when no day is free.
   */
  schedule(game: GameDetail, content: Json, then: (day: string) => void): Promise<string | null>;
  /** Days after today filled by `schedule`. */
  supplied(game: string): { ahead: number; until: string | null };
  /** Withdraws a day's content. */
  drop(game: string, day: string): void;
}

export const GENERATE = serviceKey<Generate>('generate');

/** The budget ran out before a call. */
class Short extends Error {}
/** The model service or the rules worker couldn't answer. */
class Unavailable extends Error {}
/** The day began or changed while it was being made. */
class Taken extends Error {}

const parse = (c: string | null): Json | null => (c === null ? null : JSON.parse(c));
const micros = (d: number) => Math.round(d * MICROS);
const dollars = (m: number) => m / MICROS;
const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500);

/** Who pays for model calls. */
interface Purse {
  ledger: Ledger;
  owner: string;
}

interface Active {
  g: Generator;
  provider: ModelProvider;
}

export function createGenerate(
  app: App,
  config: GenerateConfig | null,
  generators: Record<string, Generator>,
) {
  const { store } = app;
  const matches = app.services.get(MATCHES);
  const { content, fill: rule } = matches;
  const archive = (): Archives | undefined => app.services.find(ARCHIVE);
  const stop = new AbortController();
  const closed = () => stop.signal.aborted;

  const active = new Map<string, Active>();
  if (config) {
    for (const slug of config.games ?? [])
      if (!Object.hasOwn(generators, slug))
        throw new Error(`ZOLVERY_GENERATE_GAMES names ${slug}, which has no generator`);
    for (const [slug, g] of Object.entries(generators))
      if (!config.games || config.games.has(slug))
        active.set(slug, { g, provider: config.provider(g) });
  }

  const ledger = createLedger(store, Date.now, {
    name: 'generate',
    cap: micros(config?.budget ?? 0),
    owner: 'account',
    ownerValue: '?',
    allows: (slug, used, more) => used + more <= micros(active.get(slug)?.g.budget ?? 0),
  });

  const batches = createBatches(store, config?.backfill ?? 0);

  const row = (game: string, day: string) =>
    store.get<Row>(
      `SELECT * FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key = ?`,
      game,
      day,
    );
  const update = (game: string, day: string, set: Partial<Row>) => {
    const r: Row = {
      game,
      series: CALENDAR,
      key: day,
      title: null,
      added: Date.now(),
      backfill: 0,
      status: 'waiting',
      tries: 0,
      error: null,
      content: null,
      version: null,
      stale: null,
      model: null,
      next: 0,
      batch: null,
      hash: null,
      supplied: 0,
      ...row(game, day),
      ...set,
      at: Date.now(),
    };
    r.hash = r.content === null ? null : hashOf(r.content);
    const keys = Object.keys(r) as (keyof Row)[];
    const changed = keys.filter((k) => k !== 'game' && k !== 'series' && k !== 'key');
    store.run(
      `INSERT INTO generate_days (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})
       ON CONFLICT (game, series, key) DO UPDATE SET ${changed.map((k) => `${k} = excluded.${k}`).join(', ')}`,
      ...keys.map((k) => r[k]),
    );
  };

  // Content kept before hashes were.
  for (const r of store.all<{ game: string; key: string; content: string }>(
    `SELECT game, key, content FROM generate_days WHERE ${ON_CALENDAR} AND content IS NOT NULL AND hash IS NULL`,
  ))
    store.run(
      `UPDATE generate_days SET hash = ? WHERE game = ? AND ${ON_CALENDAR} AND key = ?`,
      hashOf(r.content),
      r.game,
      r.key,
    );
  const claimed = (status: string) => (game: string, day: string) =>
    !!store.get(
      `SELECT 1 FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key = ? AND status = ?`,
      game,
      day,
      status,
    );
  rule.claim({ has: claimed('stored') });
  rule.claim({ has: claimed('held'), waiting: true });

  let making: string | null = null;
  const keyOf = (slug: string, day: string) => `${slug} ${day}`;

  const statusOf = (r: Row): GeneratedStatus => {
    if (making === keyOf(r.game, r.key)) return 'making';
    if (r.status !== 'stored') return r.status;
    if (content.get(r.game, r.key) !== null) return 'replaced';
    return r.stale ? 'failed' : 'stored';
  };

  const official = async (slug: string) => {
    const game = await app.catalog.get(slug);
    return game && game.ownerId === null ? game : null;
  };

  // Rules

  /** Turns failures of the rules into rejections, unless the server was at fault. */
  async function tried<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine'))
        throw new Unavailable(`The rules couldn't run: ${e.message}`);
      if (e instanceof RulesError || e instanceof ExecError)
        throw new BadAnswer(`The game refused it: ${e.message}`);
      throw e;
    }
  }

  async function playable(game: GameDetail, day: string, c: Json, solve: boolean) {
    const rules = await matches.rules(game.version);
    await tried(async () => {
      const m = await matches.trial(game, day, c);
      if (m.result) throw new BadAnswer('The match is over before it starts');
      if (!m.turn.length) throw new BadAnswer('Nobody can move');
      for (let seat = 0; seat < m.seats.length; seat++)
        await rules.call('view', { match: m, seat });
      if (!solve) return;
      const bots: Match = { ...m, seats: m.seats.map((s) => ({ ...s, bot: 'medium' })) };
      const end = await playBots(rules, bots, undefined, L.moves).catch((e) => {
        throw e instanceof RulesError || e instanceof ExecError ? e : new BadAnswer(message(e));
      });
      if (!end.result) throw new BadAnswer("The game's bot couldn't finish it");
      if (!end.result.winners.includes(0)) throw new BadAnswer("The game's bot couldn't solve it");
    });
  }

  /** Runs a generator's own check. */
  const judged = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (e) {
      throw e instanceof BadAnswer ? e : new BadAnswer(message(e));
    }
  };

  /** Content stored, held, or uploaded for nearby days, nearest first. */
  const recentFor = (slug: string, day: string): Json[] => {
    const [from, to] = [addDays(day, -L.recent), addDays(day, L.ahead)];
    const far = (d: string) => Math.abs(daysBetween(d, day));
    const made = store
      .all<{ day: string; content: string }>(
        `SELECT key AS day, content FROM generate_days
         WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ? AND status IN ('stored', 'held')`,
        slug,
        from,
        to,
      )
      .map((r) => ({ day: r.day, content: JSON.parse(r.content) as Json }));
    return [...content.list(slug, from, to), ...made]
      .filter((d) => d.day !== day)
      .sort((a, b) => far(a.day) - far(b.day))
      .slice(0, L.recent)
      .map((d) => d.content);
  };

  /** Whether any day of the game has exactly this content. */
  const repeats = (slug: string, json: string) =>
    !!store.get(
      `SELECT 1 FROM generate_days WHERE game = ? AND hash = ? AND status IN ('stored', 'held') LIMIT 1`,
      slug,
      hashOf(json),
    ) ||
    !!store.get('SELECT 1 FROM daily_content WHERE game = ? AND content = ? LIMIT 1', slug, json);

  const describe = (slug: string, c: Json) => {
    const g = active.get(slug)?.g;
    try {
      if (g?.describe) return g.describe(c);
    } catch {}
    return typeof c === 'string' ? c : JSON.stringify(c, null, 2);
  };

  // Model calls

  async function ask(
    { ledger, owner }: Purse,
    provider: ModelProvider,
    system: string,
    text: string,
    o: { sample: unknown; maxOutput: number; effort: Effort },
  ): Promise<any> {
    stop.signal.throwIfAborted();
    if (text.length + system.length > L.promptChars) throw new BadAnswer('The prompt is too long');
    const request: ModelRequest = {
      system,
      turns: [{ role: 'user', text }],
      maxOutput: Math.min(o.maxOutput, L.maxOutput),
      effort: o.effort,
      sample: JSON.stringify(o.sample),
    };
    const held = ledger.reserve(owner, provider.quote(request));
    if (held === null) throw new Short("Today's budget is used up");
    let reply: Awaited<ReturnType<ModelProvider['complete']>>;
    try {
      reply = await metered(ledger, provider, held, request, stop.signal, closed, L.callMs);
    } catch (e) {
      stop.signal.throwIfAborted();
      throw new Unavailable(`The model didn't answer: ${message(e)}`);
    }
    stop.signal.throwIfAborted();
    if (reply.truncated) throw new BadAnswer('The answer was cut off. Write less.');
    return parseAnswer(reply.text);
  }

  async function attempt(
    game: GameDetail,
    { g, provider }: Active,
    day: string,
    last: string | null,
    memo: Map<string, any>,
    purse: Purse = { ledger, owner: game.slug },
  ) {
    const { slug } = game;
    const name = game.manifest.name;
    const builtIn = (await tried(() => matches.trial(game, day))).content;
    const recent = recentFor(slug, day);
    const effort = g.effort ?? DEFAULTS.effort;
    const feedback = last
      ? `\n\nAn earlier attempt at this day was rejected for this reason. Avoid it:\n${last}`
      : '';
    let calls = 0;
    let made: unknown;
    try {
      made = await g.make({
        day,
        random: chance(newSeed()),
        recent,
        builtIn,
        memo,
        ask: (prompt, o) => {
          if (++calls > L.calls) throw new BadAnswer('Too many model calls in one try');
          return ask(
            purse,
            provider,
            writer(name, g),
            `This is for ${day}.\n\n${prompt}${feedback}`,
            {
              sample: o.sample,
              maxOutput: o.maxOutput ?? g.maxOutput ?? DEFAULTS.maxOutput,
              effort: o.effort ?? effort,
            },
          );
        },
      });
    } catch (e) {
      if (closed() || e instanceof Short || e instanceof Unavailable) throw e;
      throw new BadAnswer(message(e));
    }
    const c = screen(made);
    const json = JSON.stringify(c);
    if (json === JSON.stringify(builtIn) || repeats(slug, json))
      throw new BadAnswer('It repeats content that already exists');
    judged(() => g.check?.(c, recent));
    await playable(game, day, c, !!g.solve);
    verdict(
      await ask(purse, provider, reviewer(name, g), describe(slug, c), {
        sample: { ok: true },
        maxOutput: REVIEW_OUTPUT,
        effort: 'low',
      }),
    );
    const quiz = judged(() => g.quiz?.(c));
    if (quiz) {
      const answer = await ask(purse, provider, solver(name), quiz.prompt, {
        sample: quiz.sample,
        maxOutput: REVIEW_OUTPUT,
        effort: 'low',
      });
      judged(() => quiz.grade(answer));
    }
    return c;
  }

  /**
   * Keeps checked content. Only days yet to begin, or past days nobody was
   * offered, change, so everyone gets the same puzzle.
   */
  function keep(
    game: GameDetail,
    day: string,
    c: Json,
    status: 'held' | 'stored',
    how: Filling = AHEAD,
    more: Partial<Row> = {},
  ) {
    if (closed()) throw new Taken('The server is stopping');
    const no = rule.refusal(game.slug, day, how);
    if (no) throw new Taken(no.status === 400 && !how.backfill ? 'That day has begun' : no.message);
    if (content.get(game.slug, day) !== null) throw new Taken('That day already has content');
    store.tx(() => {
      save(game, day, c, status, more);
      if (how.backfill && status === 'stored') {
        archive()?.filled(game.slug, CALENDAR, day);
        matches.refilled(dayRef(game.slug, day));
      }
    });
  }
  const save = (game: GameDetail, day: string, c: Json, status: Status, more: Partial<Row>) =>
    update(game.slug, day, {
      ...more,
      status,
      error: null,
      content: JSON.stringify(c),
      version: game.version,
      stale: null,
      next: 0,
    });
  const kept = (a: Active) => (a.g.approval || config!.approval ? 'held' : 'stored');

  /** Works on one day. False when the game should wait for a later run. */
  async function fill(game: GameDetail, a: Active, day: string): Promise<boolean> {
    const { slug } = game;
    const most = a.g.tries ?? DEFAULTS.tries;
    const memo = new Map<string, any>();
    for (;;) {
      const r = row(slug, day);
      if (r && r.status !== 'waiting') return true;
      if (content.get(slug, day) !== null) return true;
      if (!rule.fillable(slug, day, AHEAD)) return true;
      const tries = (r?.tries ?? 0) + 1;
      if (tries > most) {
        update(slug, day, { status: 'failed' });
        return true;
      }
      if (r && r.next > Date.now()) return true;
      // Counted first, so a try that crashes the server still counts.
      update(slug, day, { tries, model: a.provider.model, next: 0 });
      making = keyOf(slug, day);
      try {
        const c = await attempt(game, a, day, r?.error ?? null, memo);
        keep(game, day, c, kept(a));
        return true;
      } catch (e) {
        if (closed()) return false;
        const error = message(e);
        if (e instanceof Taken) {
          update(slug, day, { status: 'dropped', error });
          return true;
        }
        if (e instanceof Short) {
          update(slug, day, { tries: tries - 1, next: periodEnd('day', Date.now())! });
          return false;
        }
        const over = tries >= most;
        update(slug, day, {
          status: over ? 'failed' : 'waiting',
          error,
          next: e instanceof BadAnswer ? 0 : Date.now() + L.retryMs,
        });
        console.error(
          `Generating ${slug} for ${day} failed (try ${tries} of ${most}): ${JSON.stringify(error)}`,
        );
        if (!(e instanceof BadAnswer)) return false;
      } finally {
        making = null;
      }
    }
  }

  const checking = new Map<string, Promise<Json | null>>();

  /**
   * Stored content that `game`'s version can play. Content checked against
   * another version is tried once more. A future day that fails is made
   * again; any other day falls back and keeps its content for a later version.
   */
  function usable(game: GameDetail, r: Row): Promise<Json | null> {
    if (r.status !== 'stored' || r.stale === game.version) return Promise.resolve(null);
    const c = parse(r.content)!;
    if (r.version === game.version && !r.stale) return Promise.resolve(c);
    const key = `${keyOf(r.game, r.key)} ${game.version}`;
    let work = checking.get(key);
    if (!work) {
      work = check(game, r, c).finally(() => checking.delete(key));
      checking.set(key, work);
    }
    return work;
  }

  async function check(game: GameDetail, r: Row, c: Json): Promise<Json | null> {
    const same = () => {
      const now = closed() ? undefined : row(r.game, r.key);
      return now?.status === 'stored' && now.content === r.content;
    };
    try {
      await playable(game, r.key, c, false);
    } catch (e) {
      if (e instanceof Unavailable) throw new ExecError('busy', e.message);
      if (!(e instanceof BadAnswer)) throw e;
      if (!same()) return null;
      console.error(`Set aside generated ${r.game} for ${r.key}: ${JSON.stringify(e.message)}`);
      update(
        r.game,
        r.key,
        !r.supplied && rule.fillable(r.game, r.key, AHEAD)
          ? {
              status: 'waiting',
              tries: 0,
              error: message(e),
              content: null,
              version: null,
              stale: null,
              next: 0,
            }
          : { stale: game.version, error: message(e) },
      );
      return null;
    }
    if (!same()) return null;
    store.run(
      `UPDATE generate_days SET version = ?, stale = NULL, error = NULL WHERE game = ? AND ${ON_CALENDAR} AND key = ?`,
      game.version,
      r.game,
      r.key,
    );
    return c;
  }

  // Today's match and replays of past days both read here, after uploaded content.
  matches.series.supply({
    async get({ slug }, series, key) {
      if (series !== CALENDAR) return null;
      const r = row(slug, key);
      if (r?.status !== 'stored') return null;
      const game = await official(slug);
      return game?.manifest.daily?.generated ? usable(game, r) : null;
    },
    list: ({ slug }, series, from, to, limit, order) =>
      series !== CALENDAR
        ? []
        : store
            .all<InfoRow>(
              `SELECT ${INFO} FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ?
               AND status = 'stored' AND stale IS NULL ORDER BY key ${direction(order)} LIMIT ?`,
              slug,
              from,
              to,
              limit,
            )
            .map(infoOf),
  });
  matches.onGame((slug, change) => {
    if (change !== 'dropped') return;
    store.run('DELETE FROM generate_days WHERE game = ?', slug);
    // Batches stay, so what they spent still counts.
    store.run(
      "UPDATE generate_batches SET status = 'stopped' WHERE game = ? AND status = 'running'",
      slug,
    );
  });

  /** Rechecks upcoming days early, so one that fails can be made again in time. */
  async function recheck() {
    const rows = store.all<Pick<Row, 'game' | 'key' | 'version' | 'stale'>>(
      `SELECT game, key, version, stale FROM generate_days WHERE ${ON_CALENDAR} AND key >= ? AND status = 'stored'`,
      platformDay(),
    );
    for (const { game: slug, key, version, stale } of rows) {
      const game = await official(slug);
      if (closed()) return;
      if (!game || (version === game.version && !stale)) continue;
      const r = row(slug, key);
      if (r) await usable(game, r).catch(() => null);
    }
  }

  // Batches of past days

  const howOf = (b: BatchRow | undefined, held = false): Filling => ({
    backfill: true,
    replace: !!b?.replace_open,
    held,
  });

  /** Works on the next day of a batch. True when there is more to do now. */
  async function fillBatch(game: GameDetail, a: Active, id: number): Promise<boolean> {
    const most = a.g.tries ?? DEFAULTS.tries;
    const memo = new Map<string, any>();
    const purse = { ledger: batches.ledger, owner: String(id) };
    const next = (b: BatchRow) => archive()?.open(game, b.series, 1, howOf(b))?.[0];
    const failed = (b: BatchRow, error: string) => {
      const fails = b.fails + 1;
      batches.set(id, { fails, tries: 0, error, next: 0 });
      if (fails < B.failures) return true;
      batches.stop(id, `Stopped after ${fails} failed days in a row. ${error}`);
      return false;
    };
    for (;;) {
      const b = batches.get(id);
      if (closed() || b?.status !== 'running' || b.next > Date.now()) return false;
      const day = next(b);
      if (!day) {
        batches.stop(id, 'There are no days left to fill');
        return false;
      }
      const tries = b.tries + 1;
      if (tries > most) return failed(b, b.error ?? 'The last try was cut off');
      batches.set(id, { tries, next: 0 });
      try {
        const c = await attempt(game, a, day, b.tries ? b.error : null, memo, purse);
        // The date is settled only now, so a failed day leaves no gap.
        let at = day;
        if (!rule.fillable(game.slug, at, howOf(b))) {
          const other = next(b);
          if (!other) throw new Taken('There are no days left to fill');
          at = other;
          await playable(game, at, c, false);
        }
        if (batches.get(id)?.status !== 'running') return false;
        const made = b.made + 1;
        store.tx(() => {
          keep(game, at, c, kept(a), howOf(b), {
            backfill: 1,
            batch: id,
            tries,
            model: a.provider.model,
            added: Date.now(),
          });
          batches.set(id, {
            made,
            fails: 0,
            tries: 0,
            error: null,
            status: made >= b.count ? 'done' : 'running',
          });
        });
        return made < b.count;
      } catch (e) {
        if (closed() || batches.get(id)?.status !== 'running') return false;
        const error = message(e);
        if (e instanceof Short) {
          batches.stop(id, 'The spending limit was reached');
          return false;
        }
        if (e instanceof Taken) {
          batches.stop(id, error);
          return false;
        }
        console.error(
          `Generating ${game.slug} for ${day} failed (try ${tries} of ${most}): ${JSON.stringify(error)}`,
        );
        if (tries >= most) return failed(b, error) && e instanceof BadAnswer;
        if (e instanceof BadAnswer) {
          batches.set(id, { error });
          continue;
        }
        batches.set(id, { error, next: Date.now() + L.retryMs });
        return false;
      }
    }
  }

  async function work() {
    await recheck();
    const games: [GameDetail, Active][] = [];
    for (const [slug, a] of active) {
      const game = await official(slug);
      const bad = game ? generatorProblem(a.g, game.manifest) : 'No such official game';
      if (bad) console.error(`Can't generate for ${slug}: ${bad}`);
      else games.push([game!, a]);
    }
    const today = platformDay(Date.now());
    const resting = new Set<string>();
    // Nearest days first, across all games.
    for (let i = 1; i <= L.ahead; i++)
      for (const [game, a] of games) {
        if (closed()) return;
        if (i > (a.g.ahead ?? DEFAULTS.ahead) || resting.has(game.slug)) continue;
        if (!(await fill(game, a, addDays(today, i)))) resting.add(game.slug);
      }
    if (!config?.backfill) return;
    // One past day at a time, so upcoming days go first again after each.
    for (const b of batches.running()) {
      if (closed()) return;
      const found = games.find(([g]) => g.slug === b.game);
      if (found && (await fillBatch(found[0], found[1], b.id))) {
        again = true;
        return;
      }
    }
  }

  let running: Promise<void> | null = null;
  let again = false;
  const run = () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await work();
      } while (again && !closed());
    })().finally(() => {
      running = null;
    });
    return running;
  };
  const kick = () => void run().catch((e) => console.error(e));

  // Moderators

  const view = (r: Row): GeneratedDay => {
    const status = statusOf(r);
    const shown = status === 'held' || status === 'stored' ? parse(r.content) : null;
    return {
      day: r.key,
      status,
      tries: r.tries,
      error: r.error,
      model: r.model,
      ...(shown === null ? {} : { preview: describe(r.game, shown) }),
    };
  };

  async function status(): Promise<GenerateStatus> {
    const s = ledger.spend();
    const today = platformDay(Date.now());
    // The past week stays in view, so a moderator can withdraw a day from the archive.
    const rows = store.all<Row>(
      `SELECT * FROM generate_days WHERE ${ON_CALENDAR} AND backfill = 0 AND supplied = 0
       AND (key >= ? OR (key >= ? AND status IN ('stored', 'dropped')))
       ORDER BY key LIMIT 500`,
      today,
      addDays(today, -L.shownPast),
    );
    const slugs = new Set([...active.keys(), ...rows.map((r) => r.game)]);
    const games: GeneratedGame[] = [];
    for (const slug of slugs) {
      const a = active.get(slug);
      const game = await app.catalog.get(slug);
      const days = new Map(rows.filter((r) => r.game === slug).map((r) => [r.key, view(r)]));
      for (let i = 1; a && i <= (a.g.ahead ?? DEFAULTS.ahead); i++) {
        const day = addDays(today, i);
        if (!days.has(day) && content.get(slug, day) === null)
          days.set(day, { day, status: 'waiting', tries: 0, error: null, model: null });
      }
      games.push({
        game: slug,
        name: game?.manifest.name ?? slug,
        active: !!a,
        model: a?.provider.model ?? null,
        budget: a?.g.budget ?? 0,
        spent: dollars(ledger.used(slug)),
        days: [...days.values()].sort((x, y) => (x.day < y.day ? -1 : 1)),
      });
    }
    return {
      enabled: !!config,
      model: [...active.values()][0]?.provider.model ?? null,
      cap: dollars(s.cap),
      max: config?.budget ?? 0,
      spent: dollars(s.spent),
      reserved: dollars(s.reserved),
      calls: s.calls,
      renewsAt: periodEnd('day', Date.now())!,
      games,
    };
  }

  const find = (slug: string, day: string) => {
    if (!isDay(day)) throw new HttpError(400, 'Use a day like 2026-01-31');
    const r = row(slug, day);
    if (!r) throw new HttpError(404, 'Nothing was generated for that day');
    if (making === keyOf(slug, day)) throw new HttpError(409, 'That day is being generated');
    return r;
  };
  const ahead = (slug: string, day: string) => rule.require(slug, day, AHEAD);
  const howFor = (r: Row) => (r.backfill ? howOf(batches.get(r.batch ?? 0), true) : AHEAD);

  const batchOf = (id: string) => {
    const b = /^\d{1,12}$/.test(id) ? batches.get(Number(id)) : undefined;
    if (!b) throw new HttpError(404, 'No such batch');
    return b;
  };
  const roomOf = (game: GameDetail) => {
    const a = active.get(game.slug);
    if (!config?.backfill || !a || game.ownerId !== null || generatorProblem(a.g, game.manifest))
      return undefined;
    const used = batches.made(game.slug);
    return {
      batch: Math.max(0, Math.min(B.generateBatch, B.generated - used)),
      used,
      most: B.generated,
      ...batches.money(game.slug),
      approval: kept(a) === 'held',
    };
  };

  const offer = () => {
    archive()?.maker({
      status(game, series) {
        const room = roomOf(game);
        return {
          ...(room ? { room } : {}),
          batches: batches.list(game.slug, series).map(batches.view),
        };
      },
      start(game, series, { count, ceiling, replace, confirm }): BackfillBatch | null {
        if (!roomOf(game)) throw new HttpError(503, "Puzzles aren't generated for this game");
        if (batches.running().some((b) => b.game === game.slug))
          throw new HttpError(409, 'A batch for this game is still running');
        const most = batches.ceiling(game.slug);
        if (most <= 0) throw new HttpError(409, 'The budget for generated past days is used up');
        let limit = most;
        if (ceiling !== undefined) {
          if (typeof ceiling !== 'number' || !(ceiling > 0) || micros(ceiling) > most)
            throw new HttpError(
              400,
              `Choose a limit up to $${(Math.floor(most / 10_000) / 100).toFixed(2)}`,
            );
          limit = micros(ceiling);
        }
        if (!confirm) return null;
        const b = batches.add(game.slug, series, count, limit, replace);
        kick();
        return batches.view(b);
      },
    });
  };
  if (archive()) offer();
  else app.onStart(offer);

  async function approve(slug: string, day: string, trusted = false) {
    const r = find(slug, day);
    if (r.status !== 'held') throw new HttpError(409, 'Nothing is waiting for approval');
    const how = howFor(r);
    rule.require(slug, day, how);
    const game = await official(slug);
    if (!game) throw new HttpError(404, 'No such game');
    const c = parse(r.content)!;
    try {
      // Content this version already played needs no second look in a batch.
      if (!trusted || r.version !== game.version)
        await playable(game, day, c, !!active.get(slug)?.g.solve);
      if (row(slug, day)?.status !== 'held') throw new Taken('That day changed meanwhile');
      keep(game, day, c, 'stored', how);
    } catch (e) {
      throw refusal(e);
    }
  }
  const refusal = (e: unknown) => {
    if (e instanceof Taken) return new HttpError(409, e.message);
    if (e instanceof BadAnswer) return new HttpError(422, e.message);
    if (e instanceof Unavailable)
      return new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
    return e;
  };

  const free = (slug: string) => {
    const today = platformDay();
    for (let i = 1; i <= BUDGET.supply.ahead; i++) {
      const day = addDays(today, i);
      const r = row(slug, day);
      if (r && r.status !== 'dropped' && !(r.status === 'waiting' && !r.tries)) continue;
      if (making === keyOf(slug, day) || content.get(slug, day) !== null) continue;
      if (rule.fillable(slug, day, AHEAD)) return day;
    }
    return null;
  };

  return {
    get(game: string, day: string): Generated | null {
      const r = row(game, day);
      if (!r) return null;
      const status = statusOf(r);
      return {
        game,
        day,
        status,
        content: status === 'stored' ? parse(r.content) : null,
        model: r.model,
        at: r.at,
      };
    },
    run,
    kick,

    async check(game: GameDetail, c: unknown) {
      const { manifest } = game;
      if (game.ownerId !== null) throw new HttpError(404, 'No such game');
      if (!takesContent(manifest) || !manifest.daily?.generated || manifest.realtime)
        throw new HttpError(400, "This game can't take scheduled puzzles");
      try {
        const clean = screen(c, true);
        await playable(game, addDays(platformDay(), 1), clean, false);
        return clean;
      } catch (e) {
        throw refusal(e);
      }
    },

    async schedule(game: GameDetail, c: Json, then: (day: string) => void) {
      const day = free(game.slug);
      if (!day) return null;
      try {
        await playable(game, day, c, false);
        store.tx(() => {
          const r = row(game.slug, day);
          if (r?.status === 'stored' || r?.status === 'held' || making === keyOf(game.slug, day))
            throw new Taken('That day changed meanwhile');
          keep(game, day, c, 'stored', AHEAD, {
            supplied: 1,
            model: null,
            tries: 0,
            batch: null,
            added: Date.now(),
          });
          then(day);
        });
        return day;
      } catch (e) {
        throw refusal(e);
      }
    },

    supplied: (game: string) =>
      store.get<{ ahead: number; until: string | null }>(
        `SELECT count(*) AS ahead, max(key) AS until FROM generate_days
         WHERE game = ? AND ${ON_CALENDAR} AND key > ? AND supplied = 1 AND status = 'stored' AND stale IS NULL`,
        game,
        platformDay(),
      )!,

    status,
    /** Whether anything stored may need rechecking. */
    pending: () =>
      !!store.get(
        `SELECT 1 FROM generate_days WHERE ${ON_CALENDAR} AND key >= ? AND status = 'stored' LIMIT 1`,
        platformDay(),
      ),
    close: () => stop.abort(),

    setCap(cap: unknown) {
      if (!config) throw new HttpError(503, 'Generated dailies are off');
      if (typeof cap !== 'number' || !(cap >= 0 && cap <= config.budget))
        throw new HttpError(400, `Choose a cap from $0 to $${config.budget}`);
      ledger.setCap(Math.min(micros(config.budget), Math.round(cap * 100) * (MICROS / 100)));
      store.run(
        `UPDATE generate_days SET next = 0 WHERE ${ON_CALENDAR} AND status = 'waiting' AND key > ?`,
        platformDay(Date.now()),
      );
      kick();
    },

    approve: (slug: string, day: string) => approve(slug, day),

    /** One page of a batch's days, newest first. */
    async batch(id: string, before: string | null): Promise<GeneratedBatch> {
      const b = batchOf(id);
      if (before !== null && !isDay(before)) throw new HttpError(400, 'Use a day like 2026-01-31');
      const rows = store.all<Row>(
        'SELECT * FROM generate_days WHERE batch = ? AND key < ? ORDER BY key DESC LIMIT ?',
        b.id,
        before ?? '9999-12-31',
        B.page + 1,
      );
      const game = await app.catalog.get(b.game);
      return {
        batch: batches.view(b),
        game: b.game,
        name: game?.manifest.name ?? b.game,
        days: rows.slice(0, B.page).map(view),
        before: rows.length > B.page ? rows[B.page - 1].key : null,
      };
    },

    /** Approves every waiting day of a batch, newest first. */
    async approveBatch(id: string) {
      const b = batchOf(id);
      const rows = store.all<{ key: string }>(
        "SELECT key FROM generate_days WHERE batch = ? AND status = 'held' ORDER BY key DESC",
        b.id,
      );
      if (!rows.length) throw new HttpError(409, 'Nothing is waiting for approval');
      const end = Date.now() + B.checkMs;
      for (const { key } of rows) {
        if (Date.now() > end)
          throw new HttpError(503, 'Some days are still waiting. Approve again to finish.');
        try {
          await approve(b.game, key, true);
        } catch (e) {
          if (e instanceof HttpError && e.status < 500)
            throw new HttpError(e.status, `${key}: ${e.message}`);
          throw e;
        }
      }
    },

    stopBatch(id: string) {
      const b = batchOf(id);
      if (b.status !== 'running') throw new HttpError(409, 'That batch has already ended');
      batches.stop(b.id, 'Stopped by a moderator');
    },

    /**
     * Withdraws a day's content, which leaves players the built-in content.
     * A day under way keeps its content until its ranked matches are over.
     * Replays of a withdrawn day go with it.
     */
    drop(slug: string, day: string) {
      const r = find(slug, day);
      if (r.status === 'stored' && day <= platformDay() && day > matches.settled())
        throw new HttpError(409, 'That day is being played. Withdraw it once the day is over.');
      store.tx(() => {
        if (statusOf(r) === 'stored') matches.discardArchived(dayRef(slug, day));
        update(slug, day, { status: 'dropped', content: null, stale: null, error: null });
      });
    },

    /** Starts a day over with fresh tries. */
    retry(slug: string, day: string) {
      find(slug, day);
      if (!active.has(slug)) throw new HttpError(503, "This game isn't being generated");
      ahead(slug, day);
      if (content.get(slug, day) !== null)
        throw new HttpError(409, 'That day has content a moderator added');
      update(slug, day, {
        status: 'waiting',
        supplied: 0,
        tries: 0,
        error: null,
        content: null,
        version: null,
        stale: null,
        next: 0,
      });
      kick();
    },
  };
}
