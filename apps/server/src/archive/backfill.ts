// Adding entries to a series after the fact, from the game itself, from
// uploads, or from a generator.
import {
  type Actor,
  type BackfillBatch,
  type BackfilledEntry,
  type BackfillRequest,
  type BackfillResult,
  type BackfillStatus,
  CALENDAR,
  can,
  type GameDetail,
  hasArchive,
} from 'zolvery/platform';
import { ExecError, type Json, RulesError, takesContent } from 'zolvery/runtime';
import type { App } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, serializer } from '../core/shared';
import type { Filling } from '../matches/fill';
import { MATCHES } from '../matches/service';
import { type createCalendar, daysGuard } from './calendar';

const L = BUDGET.backfill;

/** Makes entries in the background, as the generator does. */
export interface BatchMaker {
  /** What it may still make for the game. `room` is absent while it is off. */
  status(
    game: GameDetail,
    series: string,
  ): Promise<{ room?: BackfillStatus['generate']; batches: BackfillBatch[] }>;
  /** Checks a batch and, with `confirm`, starts it. */
  start(
    game: GameDetail,
    series: string,
    o: { count: number; ceiling?: unknown; replace: boolean; confirm: boolean },
  ): Promise<BackfillBatch | null>;
}

export interface Backfill {
  status(actor: Actor, game: GameDetail): Promise<BackfillStatus>;
  /** Previews or adds entries. */
  backfill(actor: Actor, game: GameDetail, request: unknown): Promise<BackfillResult>;
  /** Withdraws an uploaded entry. */
  withdraw(actor: Actor, game: GameDetail, key: string): Promise<void>;
  /** Lets a generator make entries. */
  maker(m: BatchMaker): void;
  /** The `n` newest entries that may take content, newest first. */
  open(game: GameDetail, series: string, n: number, how?: Filling): Promise<string[]>;
  /** Tells the series that content was stored for `key` after the fact. */
  filled(game: string, series: string, key: string): Promise<void>;
}

// Control characters and characters that reorder text.
// biome-ignore lint/suspicious/noControlCharactersInRegex: finding them is the point
const HIDDEN = /[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const LINK = /\b(?:https?:\/\/|www\.)\S|\S@\S+\.[a-z]{2,}/i;

function titleOf(v: unknown, at: string): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `${at}: a title is text`);
  const t = v.trim();
  if (t.length > L.title)
    throw new HttpError(400, `${at}: titles have at most ${L.title} characters`);
  if (HIDDEN.test(t)) throw new HttpError(400, `${at}: the title has hidden characters`);
  if (LINK.test(t)) throw new HttpError(400, `${at}: a title can't contain a link`);
  return t || undefined;
}

function uploadsOf(v: unknown): { content: Json; title?: string }[] {
  if (!Array.isArray(v) || !v.length) throw new HttpError(400, 'Add at least one puzzle');
  if (v.length > L.uploadBatch)
    throw new HttpError(400, `Add at most ${L.uploadBatch} puzzles at a time`);
  let total = 0;
  const out = v.map((e, i) => {
    const at = `Puzzle ${i + 1}`;
    const content = e?.content as Json | undefined;
    if (content === null || content === undefined || content === '')
      throw new HttpError(400, `${at} is empty`);
    const size = JSON.stringify(content).length;
    if (size > L.chars) throw new HttpError(413, `${at} is larger than ${L.chars / 1024} KB`);
    total += size;
    const title = titleOf(e.title, at);
    return { content, ...(title ? { title } : {}) };
  });
  if (total > L.batchChars)
    throw new HttpError(413, 'That is too much for one batch. Add fewer puzzles at a time.');
  return out;
}

/** Up to `n` of `keys`, spread from the first to the last. */
const spread = (keys: string[], n: number) =>
  keys.length <= n
    ? keys
    : Array.from({ length: n }, (_, i) => keys[Math.round((i * (keys.length - 1)) / (n - 1))]);

export function createBackfill(app: App, calendar: ReturnType<typeof createCalendar>): Backfill {
  const { store } = app;
  const matches = app.services.get(MATCHES);
  const { content, series: entries } = matches;
  const pace = limiter(L.perMinute, 60_000);
  const serial = serializer();
  let maker: BatchMaker | null = null;

  const allow = (actor: Actor, game: GameDetail) => {
    requireCan(actor, 'game.author', game);
    if (!hasArchive(game.manifest)) throw new HttpError(404, 'This game has no past days');
  };
  const mayReplace = (actor: Actor, game: GameDetail) =>
    game.ownerId === null &&
    can(actor, 'moderate') &&
    !!game.manifest.daily?.generated &&
    takesContent(game.manifest) &&
    calendar.replaceable();

  const waiting = async (game: string) =>
    ((await content.held?.list(game, '', '9999-12-31')) ?? []).filter((d) => d.backfill);

  const builtinRoom = async (game: GameDetail) => {
    const most = Math.min(game.manifest.daily?.distinct ?? L.builtinDefault, L.builtin);
    const used = await calendar.built(game.slug);
    return { batch: Math.max(0, most - used), used, most };
  };
  const uploadRoom = async (game: GameDetail) => {
    const used =
      (await entries.backfilled(game.slug, CALENDAR)) + (await waiting(game.slug)).length;
    return {
      batch: Math.max(0, Math.min(L.uploadBatch, L.uploads - used)),
      used,
      most: L.uploads,
      chars: L.chars,
      title: L.title,
    };
  };
  const made = async (game: GameDetail) => (await maker?.status(game, CALENDAR)) ?? { batches: [] };

  const countOf = (v: unknown, room: { batch: number; most: number }) => {
    if (!room.batch)
      throw new HttpError(409, `This game has reached its limit of ${room.most} days`);
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > room.batch)
      throw new HttpError(400, `Choose from 1 to ${room.batch} days`);
    return v;
  };
  const take = async (game: GameDetail, n: number, how: Filling) => {
    const keys = await calendar.open(game, n, how);
    if (keys.length < n) throw new HttpError(409, "There aren't that many days left to fill");
    return keys;
  };

  /** Runs checks one by one within the time a request has. */
  async function each<T>(
    items: T[],
    what: (item: T, i: number) => string,
    fn: (item: T, i: number) => Promise<unknown>,
  ) {
    const end = Date.now() + L.checkMs;
    for (const [i, item] of items.entries()) {
      if (Date.now() > end)
        throw new HttpError(422, 'Checking these took too long. Add fewer at a time.');
      try {
        await fn(item, i);
      } catch (e) {
        if (e instanceof ExecError && e.kind === 'busy') throw e;
        if (e instanceof RulesError || e instanceof ExecError)
          throw new HttpError(422, `${what(item, i)}: ${e.message}`);
        throw e;
      }
    }
  }

  const changed = () => new HttpError(409, 'The days to fill changed. Look at them again.');

  async function run(actor: Actor, game: GameDetail, o: Partial<BackfillRequest>) {
    const done = o.confirm === true;
    const replace = o.replace === true;
    if (replace && (o.source === 'builtin' || !mayReplace(actor, game)))
      throw new HttpError(403, "Days already in the archive can't be replaced");
    const how: Filling = { backfill: true, replace };
    const expect = (keys: string[]) => {
      if (o.expect !== undefined && JSON.stringify(o.expect) !== JSON.stringify(keys))
        throw changed();
      return keys;
    };
    const result = (keys: string[], more: Partial<BackfillResult> = {}): BackfillResult => ({
      keys,
      done,
      ...more,
    });

    if (o.source === 'builtin') {
      if (!game.manifest.daily?.generated)
        throw new HttpError(400, "This game doesn't make its own puzzles");
      const n = countOf(o.count, await builtinRoom(game));
      const free = async () => {
        const busy = (await made(game)).batches.some((b) => b.status === 'running' || b.held > 0);
        if (busy || (await waiting(game.slug)).length)
          throw new HttpError(409, 'Finish the days waiting for this game first');
      };
      await free();
      const keys = expect(await calendar.before(game, n));
      await each(
        spread(keys, L.trials),
        (day) => `The game can't start on ${day}`,
        (day) => matches.trial(game, day),
      );
      if (done)
        await store.tx(async () => {
          await store.guard(daysGuard(game.slug));
          await free();
          countOf(n, await builtinRoom(game));
          if ((await calendar.before(game, 1))[0] !== keys[0]) throw changed();
          await calendar.extend(game.slug, keys);
        });
      return result(keys);
    }

    if (o.source === 'upload') {
      if (!takesContent(game.manifest)) throw new HttpError(400, "This game doesn't use content");
      const list = uploadsOf(o.entries);
      const room = await uploadRoom(game);
      if (room.batch && list.length > room.batch)
        throw new HttpError(400, `This game has room for ${room.batch} more days`);
      const n = countOf(list.length, room);
      const keys = expect(await take(game, n, how));
      await each(
        list,
        (_, i) => `Puzzle ${i + 1}`,
        (e, i) => content.check(game, keys[i], e.content, how),
      );
      if (!done) return result(keys);
      const held = await store.tx(async () => {
        await store.guard(daysGuard(game.slug));
        countOf(n, await uploadRoom(game));
        for (const k of keys) await matches.fill.require(game.slug, k, how);
        let held = false;
        await sequential.forEach(list, async (e, i) => {
          const info = { backfill: true as const, ...(e.title ? { title: e.title } : {}) };
          if (await content.held?.keep(actor, game, keys[i], e.content, info)) held = true;
          else if (!(await content.put(game.slug, keys[i], e.content, info, how))) throw changed();
        });
        return held;
      });
      return result(keys, held ? { held: true } : {});
    }

    if (o.source === 'generate') {
      const room = (await made(game)).room;
      if (!maker || !room) throw new HttpError(503, "Puzzles aren't generated for this game");
      const n = countOf(o.count, room);
      const keys = await take(game, n, how);
      const batch = await maker.start(game, CALENDAR, {
        count: n,
        ceiling: o.ceiling,
        replace,
        confirm: done,
      });
      return result(keys, {
        ...(room.approval ? { held: true as const } : {}),
        ...(batch ? { batch } : {}),
      });
    }
    throw new HttpError(400, 'Choose where the puzzles come from');
  }

  return {
    maker(m) {
      maker = m;
    },
    async filled(game, series, key) {
      if (series === CALENDAR) await calendar.filled(game, key);
    },
    open: async (game, series, n, how) =>
      series === CALENDAR ? await calendar.open(game, n, how) : [],
    async status(actor, game) {
      allow(actor, game);
      const { slug, manifest } = game;
      const { room, batches } = await made(game);
      const takes = takesContent(manifest);
      const list: BackfilledEntry[] = takes
        ? [
            ...(await content.pending(slug))
              .filter((d) => d.backfill)
              .map(({ day, ...d }) => ({ key: day, ...d })),
            ...(await waiting(slug)).map(({ day, ...d }) => ({
              key: day,
              ...d,
              held: true as const,
            })),
          ]
            .sort((a, b) => (a.key < b.key ? 1 : -1))
            .slice(0, L.shown)
        : [];
      return {
        first: await calendar.oldest(game, CALENDAR),
        next: (await calendar.open(game, 1))[0] ?? null,
        ...(manifest.daily?.generated ? { builtin: await builtinRoom(game) } : {}),
        ...(takes ? { upload: await uploadRoom(game) } : {}),
        ...(mayReplace(actor, game) ? { replace: true as const } : {}),
        ...(room ? { generate: room } : {}),
        batches,
        entries: list,
      };
    },
    async backfill(actor, game, request) {
      allow(actor, game);
      const o = body<BackfillRequest>(request);
      pace(actor.id!);
      return serial(game.slug, () => run(actor, game, o));
    },
    async withdraw(actor, game, key) {
      allow(actor, game);
      if (
        (await waiting(game.slug)).some((d) => d.day === key) &&
        (await content.held?.drop(game.slug, key))
      )
        return;
      // An open day keeps its puzzle unless a moderator withdraws it.
      requireCan(actor, 'moderate');
      const gone = await store.tx(async () => {
        await store.guard(daysGuard(game.slug));
        return content.withdraw(game.slug, key);
      });
      if (!gone) throw new HttpError(404, 'Nothing was added for that day');
    },
  };
}
