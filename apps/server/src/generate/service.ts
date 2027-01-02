import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  type Actor,
  type AssistStatus,
  type BackfillBatch,
  CALENDAR,
  type CodeProof,
  can,
  dayRef,
  type Effort,
  EXAMPLE_MAX,
  type GameDetail,
  type GeneratedBatch,
  type GeneratedDay,
  type GeneratedGame,
  type GeneratedStatus,
  type GenerateRequest,
  type GenerateRequests,
  type GenerateStatus,
  type Generator,
  type GeneratorKind,
  type MakerGeneration,
  type NewMakerGeneration,
  needsPlan,
  PROMPT_MAX,
  type RequestableGame,
} from 'zolvery/platform';
import {
  addDays,
  chance,
  daysBetween,
  ExecError,
  isDay,
  type Json,
  newSeed,
  periodEnd,
  platformDay,
  RulesError,
} from 'zolvery/runtime';
import { ARCHIVE, type Archives, daysGuard } from '../archive';
import { type Outcome, shortOfCredits } from '../assist/credits';
import { metered } from '../assist/metered';
import { BadAnswer } from '../assist/prompt';
import { estimate, MICROS, type ModelProvider, type ModelRequest } from '../assist/provider';
import { PAID_AI, type PaidAi } from '../assist/service';
import { type App, PLAYERS, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { createLedger, ledgerSql, type Wallet } from '../core/ledger';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { isStoreError } from '../core/store';
import type { Filling } from '../matches/fill';
import { entryTableSql } from '../matches/schema';
import { direction, INFO, type InfoRow, infoOf } from '../matches/series';
import { MATCHES } from '../matches/service';
import { type Asked, askedOf, type BatchRow, createBatches, failuresOf } from './batches';
import { type Chargeable, type Charger, type Funding, operatorPays, ownerPays } from './charge';
import { communityGenerator } from './community';
import {
  DEFAULTS,
  type GenerateConfig,
  gameProblem,
  generatorProblem,
  makerProblem,
  requestProblem,
} from './config';
import { createDropped, deleteInBatches } from './dropped';
import { type Made, type Maker, REPEAT, weekday } from './maker';
import { Crowded, type MakerHost, type Makers, Refused } from './makers';
import { parseAnswer, reviewer, screen, solver, verdict, writer } from './prompt';
import { type Proof, prove } from './prove';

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

/** `supplied` of days code made on request. Like supplied days, they stay out of moderators' list. */
const CODED = 2;
/**
 * `supplied` of days made for a maker's game. Their content went where the
 * maker's uploads go, and only the record of the day stays here.
 */
const HANDED = 3;

const ON_CALENDAR = `series = '${CALENDAR}'`;

const L = BUDGET.generate;
const B = BUDGET.backfill;
const R = BUDGET.requests;
/** Live content is made only for days yet to begin. */
const AHEAD: Filling = { lead: 1 };
const hashOf = (json: string) => createHash('sha256').update(json).digest('hex').slice(0, 32);
const REVIEW_OUTPUT = 3000;

type Status = Exclude<GeneratedStatus, 'replaced'>;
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
  get(game: string, day: string): Promise<Generated | null>;
  /** Rechecks upcoming content and works on what was asked for. Calls made meanwhile share the run. */
  run(): Promise<void>;
  /** Checks content from a reviewed batch as generated content is checked. Throws a 422. */
  check(game: GameDetail, content: unknown): Promise<Json>;
  /**
   * Stores checked content on the game's next free day and returns that day.
   * `then` runs in the same transaction. Null when no day is free.
   */
  schedule(
    game: GameDetail,
    content: Json,
    then: (day: string) => Promise<void>,
  ): Promise<string | null>;
  /** Days after today filled by `schedule`. */
  supplied(game: string): Promise<{ ahead: number; until: string | null }>;
  /** Withdraws a day's content. */
  drop(game: string, day: string): Promise<void>;
  /**
   * Asks for `count` new instances of a game, made in the background for its
   * next free days. The caller decides who may ask.
   */
  request(requester: string | null, game: string, count: number): Promise<GenerateRequest>;
  /** Replaces who pays for requests for official games. */
  charge(c: Charger): void;
}

export const GENERATE = serviceKey<Generate>('generate');

/** The budget ran out before a call. */
class Short extends Error {}
/** The model service or the rules worker couldn't answer. */
class Unavailable extends Error {}
/** The day began or changed while it was being made. */
class Taken extends Error {}
/** The request can't go on. */
class Over extends Error {}

const parse = (c: string | null): Json | null => (c === null ? null : JSON.parse(c));
const micros = (d: number) => Math.round(d * MICROS);
const dollars = (m: number) => m / MICROS;
const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500);

/** The day was taken while content for it was made, so it is made again. */
class Moved extends Error {}

/** Who pays for model calls. */
interface Purse {
  ledger: Pick<Wallet, 'reserve' | 'settle'> & Partial<Pick<Wallet, 'short'>>;
  owner: string;
  ref?: string;
  /** Lets players' moves go before the checks. */
  behind?: boolean;
  most?: number;
  cost?(cpuMs: number): number;
  /** What the first call of an instance paid with credits is expected to cost. */
  typical?: number;
  refusal?: NonNullable<Funding['each']>['refusal'];
}

type Span = 'day' | 'week';
const lengthOf = (span: Span) => (span === 'week' ? 7 : 1);
const daysOf = (day: string, span: Span) =>
  Array.from({ length: lengthOf(span) }, (_, i) => addDays(day, i));

/** One game's generator, whether code or a model makes its instances. */
interface Source {
  kind: GeneratorKind;
  span: Span;
  tries: number;
  model: string | null;
  status: 'held' | 'stored';
  /** Most instances in one request. */
  most: number;
  /** Failures in a row that stop a batch. */
  failures?: number;
  open(): Session;
}

/** A generator at work on one batch. */
interface Session {
  /** Makes and checks one instance. */
  make(
    game: GameDetail,
    day: string,
    last: string | null,
    memo: Map<string, any>,
    purse: Purse,
  ): Promise<Made>;
  /** Checks an instance again for another day. */
  again(game: GameDetail, day: string, made: Made): Promise<void>;
  close(): Promise<void>;
}

interface Active {
  g: Generator;
  provider: ModelProvider;
  /** For a maker's game: the content to model on, and how new content is proven. */
  modeled?: { example: Json; proof: Proof };
}

export async function createGenerate(
  app: App,
  config: GenerateConfig | null,
  generators: Record<string, Generator>,
  makers: Makers = {},
  { manual = false } = {},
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

  const ledger = await createLedger(store, Date.now, {
    name: 'generate',
    cap: micros(config?.budget ?? 0),
    owner: 'account',
    ownerValue: '?',
    allows: async (slug, used, more) => used + more <= micros(active.get(slug)?.g.budget ?? 0),
  });

  const batches = await createBatches(store, config?.backfill ?? 0);

  const row = async (game: string, day: string) =>
    store.get<Row>(
      `SELECT * FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key = ?`,
      game,
      day,
    );
  /** Runs `work` in a transaction that no other change to the game's days overlaps. */
  const guarded = <T>(game: string, work: () => Promise<T>) =>
    store.tx(async () => {
      await store.guard(daysGuard(game));
      return work();
    });
  const update = (game: string, day: string, set: Partial<Row>) =>
    guarded(game, async () => {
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
        ...(await row(game, day)),
        ...set,
        at: Date.now(),
      };
      r.hash = r.content === null ? null : hashOf(r.content);
      const keys = Object.keys(r) as (keyof Row)[];
      const changed = keys.filter((k) => k !== 'game' && k !== 'series' && k !== 'key');
      await store.run(
        `INSERT INTO generate_days (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})
       ON CONFLICT (game, series, key) DO UPDATE SET ${changed.map((k) => `${k} = excluded.${k}`).join(', ')}`,
        ...keys.map((k) => r[k]),
      );
    });
  const dropped = createDropped(store, 'generate', (game) =>
    deleteInBatches<string>(
      store,
      game,
      'SELECT key AS id, coalesce(length(content), 0) AS size FROM generate_days WHERE game = ? LIMIT ?',
      (keys) => store.run('DELETE FROM generate_days WHERE game = ? AND key IN (?)', game, keys),
    ),
  );
  await dropped.finish();

  // Content kept before hashes were.
  for (const r of await store.all<{ game: string; key: string; content: string }>(
    `SELECT game, key, content FROM generate_days WHERE ${ON_CALENDAR} AND content IS NOT NULL AND hash IS NULL`,
  ))
    await store.run(
      `UPDATE generate_days SET hash = ? WHERE game = ? AND ${ON_CALENDAR} AND key = ?`,
      hashOf(r.content),
      r.game,
      r.key,
    );
  const claimed = (status: string) => async (game: string, day: string) =>
    !!(await store.get(
      `SELECT 1 FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key = ? AND status = ?`,
      game,
      day,
      status,
    ));
  rule.claim({ has: claimed('stored') });
  rule.claim({ has: claimed('held'), waiting: true });

  const keyOf = (slug: string, day: string) => `${slug} ${day}`;

  const statusOf = async (r: Row): Promise<GeneratedStatus> => {
    if (r.status !== 'stored') return r.status;
    if ((await content.get(r.game, r.key)) !== null) return 'replaced';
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

  async function playable(
    game: GameDetail,
    day: string,
    c: Json,
    solve: boolean | Proof,
    behind = false,
  ) {
    const rules = await matches.rules(game.version, behind);
    const how: Proof = typeof solve === 'boolean' ? { proof: solve ? 'win' : 'start' } : solve;
    await tried(async () =>
      prove(rules, game.manifest, await matches.trial(game, day, c, behind), how),
    );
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
  const recentFor = async (slug: string, day: string, span: Span = 'day'): Promise<Json[]> => {
    const [from, to] = [addDays(day, -L.recent * lengthOf(span)), addDays(day, L.ahead)];
    const far = (d: string) => Math.abs(daysBetween(d, day));
    const made = (
      await store.all<{ day: string; content: string }>(
        `SELECT key AS day, content FROM generate_days
         WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ? AND status IN ('stored', 'held')`,
        slug,
        from,
        to,
      )
    ).map((r) => ({ day: r.day, content: JSON.parse(r.content) as Json }));
    const held = (await content.held?.list(slug, from, to)) ?? [];
    const near = [...held, ...(await content.list(slug, from, to)), ...made]
      .filter((d) => d.day !== day)
      .sort((a, b) => far(a.day) - far(b.day));
    const seen = new Set<string>();
    return near
      .filter((d) => {
        if (span === 'day' && !held.length) return true;
        const k = JSON.stringify(d.content);
        return !seen.has(k) && !!seen.add(k);
      })
      .slice(0, L.recent)
      .map((d) => d.content);
  };

  /** Checked content that no day of the game has. */
  const fresh = async (slug: string, made: unknown, builtIn: Json, coded = false) => {
    const c = screen(made, false, coded);
    const json = JSON.stringify(c);
    if (json === JSON.stringify(builtIn) || (await repeats(slug, json)))
      throw new BadAnswer(REPEAT);
    return c;
  };

  /** Whether any day of the game has exactly this content. */
  const repeats = async (slug: string, json: string) =>
    !!(await store.get(
      `SELECT 1 FROM generate_days WHERE game = ? AND hash = ? AND status IN ('stored', 'held') LIMIT 1`,
      slug,
      hashOf(json),
    )) ||
    !!(await store.get(
      'SELECT 1 FROM daily_content WHERE game = ? AND content = ? LIMIT 1',
      slug,
      json,
    ));

  const describe = (slug: string, c: Json) => {
    const g = active.get(slug)?.g;
    try {
      if (g?.describe) return g.describe(c);
    } catch {}
    return typeof c === 'string' ? c : JSON.stringify(c, null, 2);
  };

  // Model calls

  async function ask(
    { ledger, owner, ref, typical, refusal }: Purse,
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
    const most = provider.quote(request);
    const held = await ledger.reserve(owner, most, typical, ref);
    if (held === null)
      throw new Short(
        refusal
          ? refusal[(await ledger.short?.(owner, most, typical)) ?? 'all']
          : "Today's budget is used up",
      );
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
    { g, provider, modeled }: Active,
    day: string,
    last: string | null,
    memo: Map<string, any>,
    purse: Purse = { ledger, owner: game.slug },
  ) {
    const { slug } = game;
    const name = game.manifest.name;
    const builtIn =
      modeled?.example ??
      (await tried(() => matches.trial(game, day, undefined, purse.behind))).content;
    const recent = await recentFor(slug, day);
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
      if (isStoreError(e)) throw new Unavailable(`The database didn't answer: ${message(e)}`);
      throw new BadAnswer(message(e));
    }
    const c = await fresh(slug, made, builtIn);
    judged(() => g.check?.(c, recent));
    await playable(game, day, c, modeled?.proof ?? !!g.solve, purse.behind);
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
  async function keep(
    game: GameDetail,
    day: string,
    c: Json,
    status: 'held' | 'stored',
    how: Filling = AHEAD,
    more: Partial<Row> = {},
    /** Whether the day's record is still as the caller found it. */
    still: (r: Row | undefined) => boolean = () => true,
  ) {
    if (closed()) throw new Taken('The server is stopping');
    await guarded(game.slug, async () => {
      if (!still(await row(game.slug, day))) throw new Taken('That day changed meanwhile');
      const no = await rule.refusal(game.slug, day, how);
      if (no)
        throw new Taken(no.status === 400 && !how.backfill ? 'That day has begun' : no.message);
      if ((await content.get(game.slug, day)) !== null)
        throw new Taken('That day already has content');
      await save(game, day, c, status, more);
      if (how.backfill && status === 'stored') {
        await archive()?.filled(game.slug, CALENDAR, day);
        store.afterCommit(() => matches.refilled(dayRef(game.slug, day)));
      }
    });
  }
  const save = async (game: GameDetail, day: string, c: Json, status: Status, more: Partial<Row>) =>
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

  const checking = new Map<string, Promise<Json | null>>();

  /**
   * Stored content that `game`'s version can play. Content checked against
   * another version is tried once more. A day that fails falls back and keeps
   * its content for a later version, or until a request fills it again.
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
    /** Records the outcome unless the day changed while it was checked. */
    const record = (set: () => Promise<Partial<Row>>) =>
      closed()
        ? false
        : guarded(r.game, async () => {
            const now = await row(r.game, r.key);
            if (now?.status !== 'stored' || now.content !== r.content) return false;
            await update(r.game, r.key, await set());
            return true;
          });
    try {
      await playable(game, r.key, c, false);
    } catch (e) {
      if (e instanceof Unavailable) throw new ExecError('busy', e.message);
      if (!(e instanceof BadAnswer)) throw e;
      const error = message(e);
      const aside = await record(async () => ({ stale: game.version, error }));
      if (aside)
        console.error(`Set aside generated ${r.game} for ${r.key}: ${JSON.stringify(e.message)}`);
      return null;
    }
    if (closed()) return null;
    const { changes } = await store.run(
      `UPDATE generate_days SET version = ?, stale = NULL, error = NULL
       WHERE game = ? AND ${ON_CALENDAR} AND key = ? AND status = 'stored' AND content = ?`,
      game.version,
      r.game,
      r.key,
      r.content,
    );
    return changes ? c : null;
  }

  // Today's match and replays of past days both read here, after uploaded content.
  matches.series.supply({
    async get({ slug }, series, key) {
      if (series !== CALENDAR) return null;
      const r = await row(slug, key);
      if (r?.status !== 'stored') return null;
      const game = await official(slug);
      return game?.manifest.daily?.generated ? usable(game, r) : null;
    },
    list: async ({ slug }, series, from, to, limit, order) =>
      series !== CALENDAR
        ? []
        : (
            await store.all<InfoRow>(
              `SELECT ${INFO} FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ?
               AND status = 'stored' AND stale IS NULL ORDER BY key ${direction(order)} LIMIT ?`,
              slug,
              from,
              to,
              limit,
            )
          ).map(infoOf),
  });
  matches.onGame(async (slug, change) => {
    if (change !== 'dropped') return;
    await dropped.drop(slug);
    await batches.dropAsked(slug);
    // Batches stay, so what they spent still counts.
    await store.run(
      "UPDATE generate_batches SET status = 'stopped' WHERE game = ? AND status = 'running'",
      slug,
    );
  });

  /** Rechecks upcoming days early, so moderators see one that fails in time. */
  async function recheck() {
    const rows = await store.all<Pick<Row, 'game' | 'key' | 'version' | 'stale'>>(
      `SELECT game, key, version, stale FROM generate_days WHERE ${ON_CALENDAR} AND key >= ? AND status = 'stored'`,
      platformDay(),
    );
    for (const { game: slug, key, version, stale } of rows) {
      const game = await official(slug);
      if (closed()) return;
      if (!game || (version === game.version && !stale)) continue;
      const r = await row(slug, key);
      if (r) await usable(game, r).catch(() => null);
    }
  }

  // Batches of past days

  const howOf = (b: BatchRow | undefined, held = false): Filling => ({
    backfill: true,
    replace: !!b?.replace_open,
    held,
  });

  /** Whether a request may fill a day with this record. */
  const vacant = (r: Row | undefined) =>
    !r || (r.status !== 'held' && (r.status !== 'stored' || (r.stale !== null && !r.supplied)));

  /** The first days of up to `most` free stretches ahead, each `span` long. */
  async function openings(slug: string, span: Span = 'day', most = 1): Promise<string[]> {
    const today = platformDay();
    const [from, to] = [addDays(today, 1), addDays(today, BUDGET.supply.ahead)];
    const taken = new Set(await rule.started(slug, from, to));
    for (const d of (await content.held?.list(slug, from, to)) ?? []) taken.add(d.day);
    for (const r of await store.all<{ key: string }>(
      `SELECT key FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ?
       AND (status = 'held' OR (status = 'stored' AND (stale IS NULL OR supplied <> 0)))
       UNION ALL SELECT key FROM daily_content WHERE game = ? AND ${ON_CALENDAR} AND key BETWEEN ? AND ?`,
      slug,
      from,
      to,
      slug,
      from,
      to,
    ))
      taken.add(r.key);
    const out: string[] = [];
    const n = lengthOf(span);
    let day = span === 'week' ? addDays(from, (7 - weekday(from)) % 7) : from;
    for (; out.length < most && addDays(day, n - 1) <= to; day = addDays(day, n))
      if (!daysOf(day, span).some((d) => taken.has(d))) out.push(day);
    return out;
  }

  /** Whether the day's author uploaded nothing for it. */
  const unwritten = async (slug: string, day: string) =>
    (await content.get(slug, day)) === null &&
    !(await content.held?.list(slug, day, day))?.length &&
    (await rule.fillable(slug, day, AHEAD));

  const isOpen = (slug: string, day: string, span: Span) =>
    sequential.every(
      daysOf(day, span),
      async (d) => vacant(await row(slug, d)) && (await unwritten(slug, d)),
    );

  const byModel = (a: Active): Source => ({
    kind: 'model',
    span: 'day',
    tries: a.g.tries ?? DEFAULTS.tries,
    model: a.provider.model,
    ...(a.modeled
      ? { status: 'stored', most: R.makerMost, failures: R.makerFailures }
      : { status: kept(a), most: R.modelMost }),
    open: () => ({
      make: async (game, day, last, memo, purse) => ({
        content: await attempt(game, a, day, last, memo, purse),
      }),
      again: (game, day, { content }) =>
        playable(game, day, content, a.modeled?.proof ?? false, !!a.modeled),
      close: async () => {},
    }),
  });

  /** Tells a generator what the game already has, newest first and a page at a time. */
  async function introduce(maker: Maker, slug: string) {
    let left = R.known;
    for (const [table, where] of [
      ['generate_days', "AND status IN ('stored', 'held')"],
      ['daily_content', ''],
    ]) {
      let before = '9999-12-31';
      let last = '';
      while (left > 0 && !closed()) {
        const rows = await store.all<{ key: string; content: string }>(
          `SELECT key, content FROM ${table} WHERE game = ? AND ${ON_CALENDAR} AND key < ? ${where}
           ORDER BY key DESC LIMIT 50`,
          slug,
          before,
        );
        if (!rows.length) break;
        before = rows[rows.length - 1].key;
        const list: Json[] = [];
        for (const r of rows) {
          if (r.content !== last) list.push(JSON.parse(r.content));
          last = r.content;
        }
        left -= list.length;
        await maker.know(list);
      }
    }
  }

  const nap = (ms: number) => sleep(ms, null, { signal: stop.signal }).catch(() => {});

  /** Waits a while for players' moves to clear. */
  async function yieldToPlay() {
    const until = Date.now() + R.yieldMs;
    while (!closed() && app.rules.stats().waiting > 0 && Date.now() < until) await nap(50);
  }

  const byCode = (host: MakerHost): Source => ({
    kind: 'code',
    span: host.span,
    tries: 1,
    model: null,
    status: 'stored',
    most: host.span === 'week' ? R.weeks : R.most,
    open() {
      let maker: Maker | null = null;
      let over = false;
      const close = async () => {
        const m = maker;
        maker = null;
        await m?.close();
      };
      /** Runs the generator, starting it again after it was stopped. */
      const run = async <T>(slug: string, work: (m: Maker) => Promise<T>): Promise<T> => {
        try {
          if (over) throw new Taken('Stopped');
          if (!maker) {
            maker = await host.open();
            if (over || closed()) throw new Taken('Stopped');
            await introduce(maker, slug);
          }
          if (over || !maker) throw new Taken('Stopped');
          return await work(maker);
        } catch (e) {
          if (e instanceof Refused) throw new BadAnswer(message(e));
          await close();
          if (e instanceof Taken || isStoreError(e)) throw e;
          if (e instanceof Crowded) throw new Unavailable(e.message);
          throw new BadAnswer(message(e));
        }
      };
      return {
        async make(game, day, _last, _memo, purse) {
          await yieldToPlay();
          const most = purse.most ?? 0;
          const held = await purse.ledger.reserve(purse.owner, most, undefined, purse.ref);
          if (held === null) throw new Short('The budget is used up');
          let cpu = 0;
          let cost = 0;
          try {
            const builtIn = (await tried(() => matches.trial(game, day, undefined, true))).content;
            const recent = await recentFor(game.slug, day, host.span);
            const got = await run(game.slug, async (m) => {
              const before = await m.spent();
              const made = await m.make({ day, seed: newSeed(), recent, builtIn });
              cpu = (await m.spent()) - before;
              return made;
            });
            const c = await fresh(game.slug, got.content, builtIn, true);
            await playable(
              game,
              day,
              c,
              { proof: host.proof, moves: got.moves, thorough: true },
              true,
            );
            // Only instances that passed are charged.
            cost = Math.max(0, Math.min(most, Math.round(purse.cost?.(cpu) ?? most)));
            return { ...got, content: c };
          } finally {
            await purse.ledger.settle(held, cost);
          }
        },
        async again() {
          throw new Moved();
        },
        async close() {
          over = true;
          await close();
        },
      };
    },
  });

  const sourceOf = (game: GameDetail): Source | null => {
    if (game.ownerId !== null || requestProblem(game.manifest)) return null;
    if (Object.hasOwn(makers, game.slug)) return byCode(makers[game.slug]);
    const a = active.get(game.slug);
    return a && !generatorProblem(a.g, game.manifest) ? byModel(a) : null;
  };

  /** Where a batch's instances go and who pays. */
  interface Plan {
    how(b: BatchRow): Filling;
    next(b: BatchRow): Promise<string | undefined>;
    open(b: BatchRow, day: string): Promise<boolean>;
    purse: Purse;
    more: Partial<Row>;
    still?(r: Row | undefined): boolean;
    /** Charges each instance on its own. */
    each?: Funding['each'];
    /** Stores an instance elsewhere than `keep`, inside the transaction. */
    hand?(day: string, c: Json, more: Partial<Row>): Promise<void>;
  }

  /** The ref one instance of a request is charged under. */
  const refOf = (b: BatchRow) => `generate:${b.id}:${b.made}:${b.failed}`;

  /** Busy pauses in a row for each request. Bounded by the requests running. */
  const waits = new Map<number, number>();

  /** Works on the next instance of a batch. True when there is more to do now. */
  async function fillBatch(
    game: GameDetail,
    src: Source,
    session: Session,
    id: number,
    plan: Plan,
  ): Promise<boolean> {
    const most = src.tries;
    const memo = new Map<string, any>();
    const failed = (b: BatchRow, day: string, error: string) =>
      store.tx(async () => {
        const fails = b.fails + 1;
        await batches.set(id, {
          fails,
          tries: 0,
          error,
          next: 0,
          ...batches.failure(b, { day, error }),
        });
        if (fails < (src.failures ?? B.failures)) return true;
        const what = b.kind ? 'failures' : 'failed days';
        await batches.stop(id, `Stopped after ${fails} ${what} in a row. ${error}`);
        return false;
      });
    for (;;) {
      const b = await batches.get(id);
      if (closed() || b?.status !== 'running' || b.next > Date.now()) return false;
      const day = await plan.next(b);
      if (!day) {
        await batches.stop(id, 'There are no days left to fill');
        return false;
      }
      const tries = b.tries + 1;
      if (tries > most) return failed(b, day, b.error ?? 'The last try was cut off');
      const ref = refOf(b);
      const purse = plan.each ? { ...plan.purse, ref } : plan.purse;
      const charge = async (outcome: Outcome) => {
        if (plan.each) await batches.credit(id, await plan.each.finish(ref, outcome));
      };
      await batches.set(id, { tries, next: 0 });
      try {
        const got = await session.make(game, day, b.tries ? b.error : null, memo, purse);
        // The date is settled only now, so a failed day leaves no gap.
        let at = day;
        if (!(await plan.open(b, at))) {
          const other = await plan.next(b);
          if (!other) throw new Taken('There are no days left to fill');
          at = other;
          await session.again(game, at, got);
        }
        const made = b.made + 1;
        const going = await guarded(game.slug, async () => {
          if ((await batches.get(id))?.status !== 'running') return false;
          for (const d of daysOf(at, src.span)) {
            if (plan.hand) {
              await plan.hand(d, got.content, { batch: id, tries, model: src.model });
              continue;
            }
            await keep(
              game,
              d,
              got.content,
              src.status,
              plan.how(b),
              { ...plan.more, batch: id, tries, model: src.model, added: Date.now() },
              plan.still,
            );
          }
          await batches.set(id, {
            made,
            fails: 0,
            tries: 0,
            error: null,
            status: made >= b.count ? 'done' : 'running',
          });
          return true;
        });
        waits.delete(id);
        await charge('ok');
        return going && made < b.count;
      } catch (e) {
        if (closed()) return false;
        if ((await batches.get(id))?.status !== 'running') {
          await charge('ok');
          return false;
        }
        const error = message(e);
        if (plan.each && !(e instanceof BadAnswer && tries < most)) {
          const outcome: Outcome =
            e instanceof BadAnswer
              ? 'failed'
              : e instanceof Short || e instanceof Over || e instanceof Taken
                ? 'ok'
                : 'broken';
          await charge(outcome);
          // Whoever pays hears of trouble at once.
          if (outcome === 'broken' || e instanceof Over) {
            console.error(`Generating ${game.slug} for ${day} stopped: ${JSON.stringify(error)}`);
            await batches.stop(
              id,
              e instanceof Over ? error : 'The AI service is unavailable. Try again later.',
            );
            return false;
          }
        }
        // A request moves on to the next free day.
        if (e instanceof Moved || (b.kind && e instanceof Taken && (await plan.next(b)))) {
          await batches.set(id, { tries: b.tries });
          return true;
        }
        if (e instanceof Short) {
          await batches.stop(id, b.kind ? error : 'The spending limit was reached');
          return false;
        }
        if (e instanceof Taken) {
          await batches.stop(id, error);
          return false;
        }
        if (b.kind && src.kind === 'code' && !(e instanceof BadAnswer)) {
          // The server was busy, which says nothing about the generator.
          const n = (waits.get(id) ?? 0) + 1;
          console.error(`Generating ${game.slug} for ${day} waits: ${JSON.stringify(error)}`);
          if (n > R.retries) {
            waits.delete(id);
            await batches.stop(id, `The server stayed busy. ${error}`);
            return false;
          }
          waits.set(id, n);
          await batches.set(id, { tries: 0, error, next: Date.now() + R.retryMs });
          return false;
        }
        console.error(
          `Generating ${game.slug} for ${day} failed (try ${tries} of ${most}): ${JSON.stringify(error)}`,
        );
        if (tries >= most) {
          const more = await failed(b, day, error);
          if (more && b.kind && !(e instanceof BadAnswer))
            await batches.set(id, { next: Date.now() + L.retryMs });
          return more && e instanceof BadAnswer;
        }
        if (e instanceof BadAnswer) {
          await batches.set(id, { error });
          continue;
        }
        await batches.set(id, { error, next: Date.now() + L.retryMs });
        return false;
      }
    }
  }

  const fillPast = (game: GameDetail, a: Active, id: number) => {
    const src = byModel(a);
    return fillBatch(game, src, src.open(), id, {
      how: (b) => howOf(b),
      next: async (b) => (await archive()?.open(game, b.series, 1, howOf(b)))?.[0],
      open: (b, day) => rule.fillable(game.slug, day, howOf(b)),
      purse: { ledger: batches.ledger, owner: String(id) },
      more: { backfill: 1 },
    });
  };

  async function work() {
    await dropped.finish();
    await recheck();
    if (!config?.backfill) return;
    for (const b of await batches.running()) {
      if (closed()) return;
      const a = active.get(b.game);
      const game = a && (await official(b.game));
      if (!a || !game || generatorProblem(a.g, game.manifest)) continue;
      if (await fillPast(game, a, b.id)) {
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

  // Instances requested on demand, made one at a time.

  let officialPays: Charger = operatorPays(ledger);
  const paidAi = () => app.services.find(PAID_AI);

  /** The owner of a maker's game, while they may pay for its puzzles. */
  async function payerOf(game: GameDetail, requester: string | null) {
    const ai = paidAi();
    if (!ai || !game.ownerId || requester !== game.ownerId) return null;
    const who = await app.services.find(PLAYERS)?.get(game.ownerId);
    if (!who || !can(who, 'game.generate', game) || !can(who, 'game.author', game)) return null;
    return ai.allows(who) && (await ai.adult(game.ownerId)) ? { ai, who } : null;
  }

  /** What one instance for a maker typically costs. */
  const typicalFor = (ai: PaidAi, example: Json = '') =>
    estimate(
      ai.model,
      {
        system: '',
        turns: [{ role: 'user', text: ' '.repeat(3000 + 3 * JSON.stringify(example).length) }],
        maxOutput: 8000,
      },
      R.makerTypical,
    );

  const charger = async (r: Chargeable, game: GameDetail, example?: Json) => {
    if (game.ownerId === null) return officialPays(r);
    const payer = await payerOf(game, r.requester);
    return payer && ownerPays(payer.ai, game.ownerId, typicalFor(payer.ai, example));
  };

  let current: { id: number; session: Session } | null = null;
  let serving: Promise<void> | null = null;
  let serveAgain = false;
  let wake: NodeJS.Timeout | undefined;

  const chargeable = (b: BatchRow, game: GameDetail): Chargeable => ({
    id: b.id,
    requester: b.requester,
    game: b.game,
    owner: game.ownerId,
    kind: b.kind!,
    count: b.count,
  });

  /** A purse that also counts what one request spends. */
  const purseOf = (id: number, { wallet, owner, most, cost, each }: Funding): Purse => {
    const held = new Map<number, number>();
    return {
      owner,
      typical: each?.typical,
      refusal: each?.refusal,
      ref: `generate:${id}`,
      behind: true,
      most,
      cost: cost && ((ms) => cost(ms)),
      ledger: {
        short: (who, amount, typical) => wallet.short(who, amount, typical),
        async reserve(who, amount, typical, ref) {
          const r = await wallet.reserve(who, amount, typical, ref);
          if (r !== null) held.set(r, amount);
          return r;
        },
        async settle(r, spent) {
          await wallet.settle(r, spent);
          const paid = spent ?? held.get(r) ?? 0;
          held.delete(r);
          if (paid > 0) await batches.charge(id, paid);
        },
      },
    };
  };

  /** The strictest proof the example passes, so new content must do as well. */
  async function proofFor(game: GameDetail, day: string, example: Json): Promise<Proof> {
    const rules = await matches.rules(game.version, true);
    const m = await tried(() => matches.trial(game, day, example, true));
    const passes = async (proof: CodeProof) => {
      try {
        await tried(() => prove(rules, game.manifest, m, { proof, thorough: true }));
        return true;
      } catch (e) {
        if (e instanceof BadAnswer) return false;
        throw e;
      }
    };
    const proof: CodeProof = (await passes('win'))
      ? 'win'
      : (await passes('finish'))
        ? 'finish'
        : 'start';
    return { proof, thorough: true };
  }

  /** Stores a maker's instance as if they had uploaded it, review included. */
  async function hand(game: GameDetail, who: Actor, day: string, c: Json, more: Partial<Row>) {
    if (closed()) throw new Taken('The server is stopping');
    if (!(await isOpen(game.slug, day, 'day'))) throw new Taken('That day changed meanwhile');
    try {
      if (!(await content.held?.keep(who, game, day, c)) && !(await content.put(game.slug, day, c)))
        throw new Taken('That day changed meanwhile');
    } catch (e) {
      throw e instanceof HttpError ? new Over(e.message) : e;
    }
    await update(game.slug, day, {
      ...more,
      status: 'dropped',
      supplied: HANDED,
      added: Date.now(),
    });
  }

  async function serve(b: BatchRow) {
    const asked = askedOf(b);
    const game = asked ? await app.catalog.get(b.game) : await official(b.game);
    if (asked && game?.ownerId) return serveMaker(b, game, asked);
    const src = game && sourceOf(game);
    if (!game || !src || src.kind !== b.kind) {
      await batches.stop(b.id, "This game's generator is off");
      return;
    }
    const funding = await charger(chargeable(b, game), game);
    if (!funding) {
      await batches.stop(b.id, 'Nothing pays for this request');
      return;
    }
    const only = b.day;
    const free = (day: string) => isOpen(game.slug, day, src.span);
    await carryOut(b, game, src, {
      how: () => AHEAD,
      next: async () =>
        only ? ((await free(only)) ? only : undefined) : (await openings(game.slug, src.span))[0],
      open: (_, day) => free(day),
      purse: purseOf(b.id, funding),
      more: { supplied: src.kind === 'code' ? CODED : 0, backfill: 0 },
      still: vacant,
    });
  }

  async function carryOut(
    b: BatchRow,
    game: GameDetail,
    src: Source,
    plan: Plan,
    ready: () => Promise<boolean> = async () => true,
  ) {
    const session = src.open();
    current = { id: b.id, session };
    try {
      while (await fillBatch(game, src, session, b.id, plan)) {
        if (!manual) await nap(R.pauseMs);
        if (closed() || !(await ready())) break;
      }
    } finally {
      current = null;
      await session.close();
    }
  }

  async function serveMaker(b: BatchRow, game: GameDetail, asked: Asked) {
    const example = asked.example as Json;
    const unpaid = 'Your plan no longer covers AI puzzles for this game';
    if (makerProblem(game.manifest)) {
      await batches.stop(b.id, "Puzzles can't be made for this game");
      return;
    }
    const funding = await charger(chargeable(b, game), game, example);
    const payer = funding && (await payerOf(game, b.requester));
    if (!funding || !payer) {
      await batches.stop(b.id, unpaid);
      return;
    }
    const [first] = await openings(game.slug);
    let proof: Proof = { proof: 'start' };
    try {
      if (first) proof = await proofFor(game, first, example);
    } catch (e) {
      if (e instanceof BadAnswer) {
        await batches.stop(b.id, `The example can't be played. ${e.message}`);
        return;
      }
      if (!(e instanceof Unavailable)) throw e;
      await batches.stop(b.id, 'Zolvery is busy right now. Try again in a moment.');
      return;
    }
    const src = byModel({
      g: communityGenerator(game, asked.prompt, example),
      provider: payer.ai.model,
      modeled: { example, proof },
    });
    let who = payer.who;
    await carryOut(
      b,
      game,
      src,
      {
        how: () => AHEAD,
        next: async () => (await openings(game.slug))[0],
        open: (_, day) => isOpen(game.slug, day, 'day'),
        purse: purseOf(b.id, funding),
        more: {},
        each: funding.each,
        hand: (day, c, more) => hand(game, who, day, c, more),
      },
      async () => {
        const now = await app.catalog.get(game.slug);
        if (!now || (await batches.get(b.id))?.status !== 'running') return false;
        // A new version starts over with checks of its own.
        if (now.version !== game.version) {
          serveAgain = true;
          return false;
        }
        const still = await payerOf(now, b.requester);
        if (!still) await batches.stop(b.id, unpaid);
        else who = still.who;
        return !!still;
      },
    );
  }

  async function serveAll() {
    clearTimeout(wake);
    let soonest = Infinity;
    for (const b of await batches.running(true)) {
      if (closed()) return;
      if (b.next <= Date.now()) await serve(b);
      const now = await batches.get(b.id);
      if (now?.status === 'running') soonest = Math.min(soonest, now.next);
      else waits.delete(b.id);
    }
    if (!manual && !closed() && soonest < Infinity)
      wake = setTimeout(kickRequests, Math.max(R.retryMs / 10, soonest - Date.now())).unref();
  }

  const serveRequests = () => {
    if (serving) {
      serveAgain = true;
      return serving;
    }
    serving = (async () => {
      do {
        serveAgain = false;
        try {
          await serveAll();
        } catch (e) {
          if (!manual && !closed()) wake = setTimeout(kickRequests, R.retryMs).unref();
          throw e;
        }
      } while (serveAgain && !closed());
    })().finally(() => {
      serving = null;
    });
    return serving;
  };
  const kickRequests = () => {
    if (!closed()) void serveRequests().catch((e) => console.error(e));
  };

  const requestView = async (b: BatchRow): Promise<GenerateRequest> => {
    const game = await app.catalog.get(b.game);
    const span = (await store.get<{ first: string | null; last: string | null }>(
      'SELECT min(key) AS first, max(key) AS last FROM generate_days WHERE batch = ?',
      b.id,
    ))!;
    return {
      ...(await batches.view(b)),
      game: b.game,
      name: game?.manifest.name ?? b.game,
      kind: b.kind!,
      span: b.kind === 'code' && Object.hasOwn(makers, b.game) ? makers[b.game].span : 'day',
      active: b.status === 'running' && current?.id === b.id,
      failed: b.failed,
      failures: failuresOf(b),
      from: span.first,
      to: span.last,
      at: b.at,
      // Makers see credits, never what the model cost.
      ...(b.asked ? { spent: 0, credits: b.credits } : {}),
    };
  };

  /** Queues a request once it is known to fit and to be paid for. */
  async function enqueue(
    requester: string | null,
    game: GameDetail,
    src: Pick<Source, 'kind' | 'span' | 'most'>,
    count: number,
    o: { asked?: Asked; day?: string; clear?: () => Promise<void> } = {},
  ): Promise<GenerateRequest> {
    const { slug } = game;
    if (!Number.isInteger(count) || count < 1 || count > src.most)
      throw new HttpError(400, `Ask for 1 to ${src.most}`);
    const room = o.day ? 1 : (await openings(slug, src.span, count)).length;
    if (room < count)
      throw new HttpError(
        409,
        room ? `There is room for only ${room} more` : 'There are no days left to fill',
      );
    const funding = await charger(
      { id: null, requester, game: slug, owner: game.ownerId, kind: src.kind, count },
      game,
      o.asked?.example as Json | undefined,
    );
    if (!funding) throw new HttpError(402, 'Nothing pays for this request');
    const each = funding.each;
    const short = each
      ? await funding.wallet.short(funding.owner, each.typical, each.typical)
      : await funding.wallet.short(funding.owner, Math.max(1, funding.most ?? 0));
    if (short)
      throw each
        ? await shortOfCredits(short, each.refusal, () => paidAi()!.credits(funding.owner))
        : new HttpError(409, "Today's budget is used up");
    const b = await guarded(slug, async () => {
      await store.guard('generate:requests');
      const going = await batches.running(true);
      if (going.some((x) => x.game === slug))
        throw new HttpError(409, 'Puzzles for this game are already being made');
      const paid = going.filter((x) => x.asked);
      if (o.asked && paid.some((x) => x.requester === requester))
        throw new HttpError(409, 'Puzzles for another of your games are being made');
      if (going.length >= R.waiting || (o.asked && paid.length >= R.makerWaiting))
        throw new HttpError(429, 'Too many requests are waiting. Try again later.');
      await o.clear?.();
      const added = await batches.add(slug, CALENDAR, count, 0, false, {
        kind: src.kind,
        requester,
        asked: o.asked,
        day: o.day,
      });
      if (o.asked) await batches.trim(slug);
      if (!manual) store.afterCommit(kickRequests);
      return added;
    });
    return requestView(b);
  }

  async function request(
    requester: string | null,
    slug: string,
    count: number,
  ): Promise<GenerateRequest> {
    const game = typeof slug === 'string' ? await official(slug) : null;
    if (!game) throw new HttpError(404, 'No such game');
    const src = sourceOf(game);
    if (!src) throw new HttpError(400, "Puzzles can't be generated for this game");
    return enqueue(requester, game, src, count);
  }

  // Makers' games

  const pace = limiter(10, 60_000);
  const fits = (c: Json | null | undefined): c is Json =>
    c !== null && c !== undefined && JSON.stringify(c).length <= EXAMPLE_MAX;

  /** The latest content the maker stored for the game. */
  async function latest(slug: string): Promise<Json | null> {
    const held = (await content.held?.list(slug, '', '9999-12-31')) ?? [];
    if (held.length) return held[held.length - 1].content;
    const r = await store.get<{ content: string }>(
      `SELECT content FROM daily_content WHERE game = ? AND ${ON_CALENDAR} ORDER BY key DESC LIMIT 1`,
      slug,
    );
    return r ? JSON.parse(r.content) : null;
  }

  /** Content of the game's own to model new puzzles on. */
  async function exampleOf(game: GameDetail, day: string): Promise<Json | null> {
    if (game.manifest.daily?.generated) {
      try {
        const own = (await tried(() => matches.trial(game, day))).content;
        if (fits(own)) return own;
      } catch (e) {
        if (!(e instanceof BadAnswer)) throw refusal(e);
      }
    }
    const c = await latest(game.slug);
    return fits(c) ? c : null;
  }

  const offers = (game: GameDetail) =>
    game.ownerId !== null && !game.hidden && !game.unlisted && !makerProblem(game.manifest);

  async function standing(actor: Actor, game: GameDetail): Promise<AssistStatus> {
    const ai = paidAi();
    const renewsAt = periodEnd('day', Date.now())!;
    const off = { enabled: false, spent: false, renewsAt };
    if (!ai || !offers(game)) return off;
    if (!ai.allows(actor)) return needsPlan(actor, 'ai.credits') ? { ...off, offer: true } : off;
    const typical = typicalFor(ai);
    const short = await ai.wallet.short(actor.id!, typical, typical);
    return {
      enabled: true,
      spent: !!short,
      ...(short === 'share' ? { share: true as const } : {}),
      renewsAt,
      credits: await ai.credits(actor.id!),
      ...((await ai.adult(actor.id!)) ? {} : { confirm: true as const }),
    };
  }

  async function makerStatus(actor: Actor, game: GameDetail): Promise<MakerGeneration> {
    const ai = await standing(actor, game);
    if (!ai.enabled)
      return { ai, most: 0, needsExample: false, reviewed: false, prompt: '', requests: [] };
    const rows = await batches.requestsOf(game.slug);
    const last = rows[0] && askedOf(rows[0]);
    return {
      ai,
      most: (await openings(game.slug, 'day', R.makerMost)).length,
      needsExample: !game.manifest.daily?.generated && !last && !fits(await latest(game.slug)),
      reviewed: !!content.held && !game.private && !can(actor, 'moderate'),
      prompt: last?.prompt ?? '',
      requests: await sequential.map(rows, requestView),
    };
  }

  async function askFor(actor: Actor, game: GameDetail, o: Partial<NewMakerGeneration>) {
    requireCan(actor, 'game.author', game);
    const ai = paidAi();
    if (!ai) throw new HttpError(503, "AI puzzles aren't available here");
    if (!ai.allows(actor)) {
      requireCan(actor, 'ai.credits', game);
      throw new HttpError(403, 'AI puzzles need AI credits');
    }
    requireCan(actor, 'game.generate', game);
    if (!(await ai.adult(actor.id!)))
      throw new HttpError(403, 'Confirm that you are 18 or older first');
    const bad = makerProblem(game.manifest);
    if (bad) throw new HttpError(400, bad);
    const { prompt = '', count } = o;
    if (typeof prompt !== 'string') throw new HttpError(400, 'Describe what you want');
    if (prompt.length > PROMPT_MAX)
      throw new HttpError(400, `Use ${PROMPT_MAX} characters or fewer`);
    pace(actor.id!);
    const day = addDays(platformDay(), 1);
    let example: Json | null;
    if (o.example !== undefined && o.example !== null) {
      example = o.example as Json;
      if (!fits(example)) throw new HttpError(413, 'That example is too large');
      try {
        await playable(game, day, example, false);
      } catch (e) {
        throw refusal(e);
      }
    } else {
      example = await exampleOf(game, day);
      const [last] = example === null ? await batches.requestsOf(game.slug) : [];
      if (last) example = askedOf(last)!.example as Json;
    }
    if (example === null) throw new HttpError(400, "Give an example of one day's content");
    await enqueue(actor.id, game, { kind: 'model', span: 'day', most: R.makerMost }, count!, {
      asked: { prompt: prompt.trim(), example },
    });
    return makerStatus(actor, game);
  }

  async function requests(): Promise<GenerateRequests> {
    const games: RequestableGame[] = [];
    for (const slug of new Set([...Object.keys(makers), ...active.keys()])) {
      const game = await official(slug);
      const src = game && sourceOf(game);
      if (!game || !src) continue;
      const have = (await store.get<{ ahead: number; until: string | null }>(
        `SELECT count(*) AS ahead, max(key) AS until FROM (
           SELECT key FROM generate_days WHERE game = ? AND ${ON_CALENDAR} AND key > ?
           AND status = 'stored' AND stale IS NULL
           UNION SELECT key FROM daily_content WHERE game = ? AND ${ON_CALENDAR} AND key > ?
         ) ahead`,
        slug,
        platformDay(),
        slug,
        platformDay(),
      ))!;
      games.push({
        game: slug,
        name: game.manifest.name,
        icon: game.icon,
        kind: src.kind,
        span: src.span,
        most: (await openings(slug, src.span, src.most)).length,
        ahead: have.ahead,
        until: have.until,
        builtIn: game.manifest.daily?.distinct ?? null,
        approval: src.status === 'held',
      });
    }
    games.sort((x, y) => x.name.localeCompare(y.name));
    return { games, requests: await sequential.map(await batches.requests(), requestView) };
  }

  // Moderators

  const view = async (r: Row): Promise<GeneratedDay> => {
    const status = await statusOf(r);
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
    const s = await ledger.spend();
    const today = platformDay(Date.now());
    // The past week stays in view, so a moderator can withdraw a day from the archive.
    const rows = await store.all<Row>(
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
      const days = await sequential.map(
        rows.filter((r) => r.game === slug),
        view,
      );
      games.push({
        game: slug,
        name: game?.manifest.name ?? slug,
        active: !!a,
        model: a?.provider.model ?? null,
        budget: a?.g.budget ?? 0,
        spent: dollars(await ledger.used(slug)),
        days,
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

  const find = async (slug: string, day: string) => {
    if (!isDay(day)) throw new HttpError(400, 'Use a day like 2026-01-31');
    const r = await row(slug, day);
    if (!r || r.supplied === HANDED) throw new HttpError(404, 'Nothing was generated for that day');
    return r;
  };
  const ahead = async (slug: string, day: string) => rule.require(slug, day, AHEAD);
  const howFor = async (r: Row) =>
    r.backfill ? howOf(await batches.get(r.batch ?? 0), true) : AHEAD;

  const batchOf = async (id: string) => {
    const b = /^\d{1,12}$/.test(id) ? await batches.get(Number(id)) : undefined;
    if (!b || b.asked) throw new HttpError(404, 'No such batch');
    return b;
  };
  const roomOf = async (game: GameDetail) => {
    const a = active.get(game.slug);
    if (!config?.backfill || !a || game.ownerId !== null || generatorProblem(a.g, game.manifest))
      return undefined;
    const used = await batches.made(game.slug);
    return {
      batch: Math.max(0, Math.min(B.generateBatch, B.generated - used)),
      used,
      most: B.generated,
      ...(await batches.money(game.slug)),
      approval: kept(a) === 'held',
    };
  };

  const offer = () => {
    archive()?.maker({
      async status(game, series) {
        const room = await roomOf(game);
        return {
          ...(room ? { room } : {}),
          batches: await sequential.map(await batches.list(game.slug, series), batches.view),
        };
      },
      async start(
        game,
        series,
        { count, ceiling, replace, confirm },
      ): Promise<BackfillBatch | null> {
        return guarded(game.slug, async () => {
          if (!(await roomOf(game)))
            throw new HttpError(503, "Puzzles aren't generated for this game");
          if ((await batches.running()).some((b) => b.game === game.slug))
            throw new HttpError(409, 'A batch for this game is still running');
          const most = await batches.ceiling(game.slug);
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
          const b = await batches.add(game.slug, series, count, limit, replace);
          store.afterCommit(kick);
          return batches.view(b);
        });
      },
    });
  };
  if (archive()) offer();
  else app.onStart(offer);

  async function approve(slug: string, day: string, trusted = false) {
    const r = await find(slug, day);
    if (r.status !== 'held') throw new HttpError(409, 'Nothing is waiting for approval');
    const how = await howFor(r);
    await rule.require(slug, day, how);
    const game = await official(slug);
    if (!game) throw new HttpError(404, 'No such game');
    const c = parse(r.content)!;
    try {
      // Content this version already played needs no second look in a batch.
      if (!trusted || r.version !== game.version)
        await playable(game, day, c, !!active.get(slug)?.g.solve);
      await keep(
        game,
        day,
        c,
        'stored',
        how,
        {},
        (now) => now?.status === 'held' && now.content === r.content,
      );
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

  return {
    async get(game: string, day: string): Promise<Generated | null> {
      const r = await row(game, day);
      if (!r) return null;
      const status = await statusOf(r);
      return {
        game,
        day,
        status,
        content: status === 'stored' ? parse(r.content) : null,
        model: r.model,
        at: r.at,
      };
    },
    /** Also finishes the requests waiting. */
    run: async () => {
      await run();
      await serveRequests();
    },
    kick,
    kickRequests,
    request,
    requests,
    makerStatus,
    askFor,
    async stopFor(actor: Actor, game: GameDetail, id: string) {
      const b = /^\d{1,12}$/.test(id) ? await batches.get(Number(id)) : undefined;
      if (!b?.asked || b.game !== game.slug) throw new HttpError(404, 'No such request');
      if (!(await batches.stop(b.id, 'You stopped this')))
        throw new HttpError(409, 'That request has already ended');
      const ai = paidAi();
      // One under way counts its credits as it ends.
      if (ai && b.requester && current?.id !== b.id)
        await batches.credit(b.id, await ai.finish(b.requester, refOf(b), 'ok'));
      return makerStatus(actor, game);
    },
    charge(c: Charger) {
      officialPays = c;
    },
    forget: (requester: string) => batches.forget(requester),

    async check(game: GameDetail, c: unknown) {
      const { manifest } = game;
      if (game.ownerId !== null) throw new HttpError(404, 'No such game');
      if (gameProblem(manifest)) throw new HttpError(400, "This game can't take scheduled puzzles");
      try {
        const clean = screen(c, true);
        await playable(game, addDays(platformDay(), 1), clean, false);
        return clean;
      } catch (e) {
        throw refusal(e);
      }
    },

    async schedule(game: GameDetail, c: Json, then: (day: string) => Promise<void>) {
      const [day] = await openings(game.slug);
      if (!day) return null;
      try {
        await playable(game, day, c, false);
        await guarded(game.slug, async () => {
          const r = await row(game.slug, day);
          if (r?.status === 'stored' || r?.status === 'held')
            throw new Taken('That day changed meanwhile');
          await keep(game, day, c, 'stored', AHEAD, {
            supplied: 1,
            model: null,
            tries: 0,
            batch: null,
            added: Date.now(),
          });
          await then(day);
        });
        return day;
      } catch (e) {
        throw refusal(e);
      }
    },

    supplied: async (game: string) =>
      (await store.get<{ ahead: number; until: string | null }>(
        `SELECT count(*) AS ahead, max(key) AS until FROM generate_days
         WHERE game = ? AND ${ON_CALENDAR} AND key > ? AND supplied = 1 AND status = 'stored' AND stale IS NULL`,
        game,
        platformDay(),
      ))!,

    status,
    /** Whether anything stored may need rechecking. */
    pending: async () =>
      !!(await store.get(
        `SELECT 1 FROM generate_days WHERE ${ON_CALENDAR} AND key >= ? AND status = 'stored' LIMIT 1`,
        platformDay(),
      )),
    close: async () => {
      stop.abort();
      clearTimeout(wake);
      await current?.session.close();
      await serving?.catch(() => {});
    },

    async setCap(cap: unknown) {
      if (!config) throw new HttpError(503, 'Generated dailies are off');
      if (typeof cap !== 'number' || !(cap >= 0 && cap <= config.budget))
        throw new HttpError(400, `Choose a cap from $0 to $${config.budget}`);
      const most = Math.min(micros(config.budget), Math.round(cap * 100) * (MICROS / 100));
      await ledger.setCap(most);
    },

    approve: (slug: string, day: string) => approve(slug, day),

    /** One page of a batch's days, newest first. */
    async batch(id: string, before: string | null): Promise<GeneratedBatch> {
      const b = await batchOf(id);
      if (before !== null && !isDay(before)) throw new HttpError(400, 'Use a day like 2026-01-31');
      const rows = await store.all<Row>(
        'SELECT * FROM generate_days WHERE batch = ? AND key < ? ORDER BY key DESC LIMIT ?',
        b.id,
        before ?? '9999-12-31',
        B.page + 1,
      );
      const game = await app.catalog.get(b.game);
      return {
        batch: await batches.view(b),
        game: b.game,
        name: game?.manifest.name ?? b.game,
        days: await sequential.map(rows.slice(0, B.page), view),
        before: rows.length > B.page ? rows[B.page - 1].key : null,
      };
    },

    /** Approves every waiting day of a batch, newest first. */
    async approveBatch(id: string) {
      const b = await batchOf(id);
      const rows = await store.all<{ key: string }>(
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

    async stopBatch(id: string) {
      const b = await batchOf(id);
      if (!(await batches.stop(b.id, 'Stopped by a moderator')))
        throw new HttpError(409, 'That batch has already ended');
      waits.delete(b.id);
      if (current?.id === b.id) await current.session.close();
    },

    /**
     * Withdraws a day's content, which leaves players the built-in content.
     * A day under way keeps its content until its ranked matches are over.
     * Replays of a withdrawn day go with it.
     */
    async drop(slug: string, day: string) {
      await guarded(slug, async () => {
        const r = await find(slug, day);
        if (r.status === 'stored' && day <= platformDay() && day > matches.settled())
          throw new HttpError(409, 'That day is being played. Withdraw it once the day is over.');
        if ((await statusOf(r)) === 'stored') await matches.discardArchived(dayRef(slug, day));
        await update(slug, day, { status: 'dropped', content: null, stale: null, error: null });
      });
    },

    /** Withdraws a day's content and asks for another in its place. */
    async retry(requester: string | null, slug: string, day: string) {
      await find(slug, day);
      const game = await official(slug);
      const src = game && sourceOf(game);
      if (!game || src?.kind !== 'model')
        throw new HttpError(503, "This game isn't being generated");
      await ahead(slug, day);
      if ((await content.get(slug, day)) !== null)
        throw new HttpError(409, 'That day has content a moderator added');
      await enqueue(requester, game, src, 1, {
        day,
        clear: () =>
          update(slug, day, {
            status: 'dropped',
            supplied: 0,
            tries: 0,
            error: null,
            content: null,
            version: null,
            stale: null,
            next: 0,
          }),
      });
    },
  };
}
