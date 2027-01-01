// Reviewed batches of daily puzzles. Items wait undated until a moderator
// approves them, then fill the next free days through generated storage.
import { createHash } from 'node:crypto';
import {
  batchProblem,
  dayContent,
  type GameDetail,
  pickDay,
  SUPPLY,
  type SupplyBatch,
  type SupplyDay,
  type SupplyDays,
  type SupplyDraft,
  type SupplyGame,
  type SupplyImported,
  type SupplyItem,
  type SupplyPage,
  type SupplyState,
  type SupplyStatus,
} from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { type App, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { chunks } from '../core/db/store';
import { HttpError } from '../core/http';
import * as sequential from '../core/seq';
import { serializer } from '../core/shared';
import { insertRows } from '../core/store';
import { createDropped, deleteInBatches } from '../generate/dropped';
import { GENERATE } from '../generate/service';
import { MATCHES } from '../matches/service';

export const SUPPLY_SQL = `
CREATE TABLE supply_batches (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  title TEXT NOT NULL,
  per INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX supply_batches_game ON supply_batches (game);
CREATE TABLE supply_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  batch TEXT NOT NULL,
  fact TEXT NOT NULL,
  hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting',
  grp TEXT,
  level INTEGER,
  shown TEXT NOT NULL,
  content TEXT NOT NULL,
  day TEXT,
  error TEXT,
  UNIQUE (game, fact),
  UNIQUE (game, hash)
);
CREATE INDEX supply_items_state ON supply_items (game, state, day, id);
CREATE INDEX supply_items_day ON supply_items (game, day) WHERE day IS NOT NULL;
`;

export const BAND_SQL = 'ALTER TABLE supply_items ADD COLUMN band INTEGER;';

/** Large batches being stored in parts, until the last part is in. */
export const LOADING_SQL = 'CREATE TABLE supply_loading (batch TEXT PRIMARY KEY);';

const L = BUDGET.supply;
const STATES: SupplyState[] = ['waiting', 'approved', 'rejected'];
const SHOWN = 'id, batch, state, grp, level, shown, day, error';

interface Row {
  id: number;
  batch: string;
  state: SupplyState;
  grp: string | null;
  level: number | null;
  band: number | null;
  shown: string;
  content: string;
  day: string | null;
  error: string | null;
}

export interface Supply {
  /** Imports a batch of any size. A large one cut off midway is completed by loading it again. */
  load(batch: SupplyBatch): Promise<SupplyImported>;
  /** Schedules approved items. */
  run(): Promise<void>;
}
export const SUPPLIES = serviceKey<Supply>('supply');

const hashOf = (json: string) => createHash('sha256').update(json).digest('hex').slice(0, 32);
const pause = () => new Promise((ok) => setTimeout(ok, L.pauseMs).unref());

export function createSupply(app: App, { manual = false } = {}) {
  const { store } = app;
  const days = app.services.get(GENERATE);
  const matches = app.services.get(MATCHES);
  const turn = serializer();
  const stopped = new Map<string, string>();
  let closed = false;

  const official = async (slug: string) => {
    const game = await app.catalog.get(slug);
    if (!game || game.ownerId !== null) throw new HttpError(404, 'No such game');
    return game;
  };
  const perOf = async (slug: string) =>
    (
      await store.get<{ per: number }>(
        'SELECT per FROM supply_batches WHERE game = ? LIMIT 1',
        slug,
      )
    )?.per;
  const known = async (slug: string) => {
    const per = await perOf(slug);
    if (!per) throw new HttpError(404, 'This game has no batches');
    return per;
  };
  const slugs = async () =>
    store.all<{ game: string }>('SELECT DISTINCT game FROM supply_batches ORDER BY game');

  const titles = async (slug: string) =>
    new Map(
      (
        await store.all<{ id: string; title: string }>(
          'SELECT id, title FROM supply_batches WHERE game = ?',
          slug,
        )
      ).map((b) => [b.id, b.title]),
    );
  const view = (r: Row, names: Map<string, string>): SupplyItem => ({
    ...JSON.parse(r.shown),
    id: r.id,
    batch: names.get(r.batch) ?? r.batch,
    state: r.state,
    ...(r.grp ? { group: r.grp } : {}),
    ...(r.level ? { level: r.level } : {}),
    ...(r.day ? { day: r.day } : {}),
    ...(r.error ? { error: r.error } : {}),
  });

  const count = async (slug: string, state: SupplyState) =>
    (await store.get<{ n: number }>(
      'SELECT count(*) AS n FROM supply_items WHERE game = ? AND state = ? AND day IS NULL',
      slug,
      state,
    ))!.n;

  const summary = async (game: GameDetail): Promise<SupplyGame> => {
    const { ahead, until } = await days.supplied(game.slug);
    const error = stopped.get(game.slug);
    return {
      game: game.slug,
      name: game.manifest.name,
      icon: game.icon,
      per: (await perOf(game.slug)) ?? 0,
      waiting: await count(game.slug, 'waiting'),
      spare: await count(game.slug, 'approved'),
      rejected: await count(game.slug, 'rejected'),
      ahead,
      until,
      low: !!(await perOf(game.slug)) && ahead < L.low,
      ...(error ? { error } : {}),
    };
  };

  const dropped = createDropped(store, 'supply', (slug) =>
    deleteInBatches<number>(
      store,
      slug,
      'SELECT id, length(content) + length(shown) AS size FROM supply_items WHERE game = ? LIMIT ?',
      (ids) => store.run('DELETE FROM supply_items WHERE id IN (?)', ids),
    ),
  );

  /** Refuses a batch that doesn't fit the game's others. */
  async function fits(b: SupplyBatch, slug: string) {
    const had = await store.get<{ game: string }>(
      'SELECT game FROM supply_batches WHERE id = ?',
      b.id,
    );
    if (had && had.game !== slug) throw new HttpError(409, 'Another game has that batch');
    const per = (await perOf(slug)) ?? b.per;
    if (per !== b.per) throw new HttpError(409, `This game takes ${per} items a day`);
    return per;
  }

  /** Refuses more items than a game may keep. */
  async function room(slug: string, items: { content: string }[]) {
    const kept = (await store.get<{ n: number; chars: number }>(
      'SELECT count(*) AS n, coalesce(sum(length(content)), 0) AS chars FROM supply_items WHERE game = ?',
      slug,
    ))!;
    const chars = items.reduce((n, i) => n + i.content.length, kept.chars);
    if (kept.n + items.length > L.items || chars > L.keptChars)
      throw new HttpError(413, 'This game has no room for more puzzles');
  }

  async function load(b: SupplyBatch, limit = Infinity): Promise<SupplyImported> {
    const bad = batchProblem(b);
    if (bad) throw new HttpError(400, bad);
    if (b.items.length > limit) throw new HttpError(413, `Send at most ${limit} items at a time`);
    const game = await official(b.game);
    return turn(game.slug, async () => {
      await dropped.finish(game.slug);
      const per = await fits(b, game.slug);

      const seen = new Set<string>();
      const fresh: { d: SupplyDraft; json: string; hash: string }[] = [];
      const all = b.items.map((d) => {
        const json = JSON.stringify(d.content);
        return { d, json, hash: hashOf(json) };
      });
      for (let i = 0; i < all.length; i += BUDGET.db.batchRows) {
        const part = all.slice(i, i + BUDGET.db.batchRows);
        const had = await store.all<{ fact: string; hash: string }>(
          'SELECT fact, hash FROM supply_items WHERE game = ? AND (fact IN (?) OR hash IN (?))',
          game.slug,
          part.map((p) => p.d.id),
          part.map((p) => p.hash),
        );
        const taken = new Set(had.flatMap((h) => [`i${h.fact}`, `h${h.hash}`]));
        for (const p of part) {
          const [fact, hash] = [`i${p.d.id}`, `h${p.hash}`];
          if (seen.has(fact) || seen.has(hash)) continue;
          seen.add(fact).add(hash);
          if (!taken.has(fact) && !taken.has(hash)) fresh.push(p);
        }
      }
      await room(
        game.slug,
        fresh.map((f) => ({ content: f.json })),
      );

      // Every new item is played once, so reviewers see only what the game accepts.
      const pool = fresh.map((f) => f.d);
      if (pool.length && pool.length < per) {
        const more = await store.all<{ content: string; shown: string; fact: string }>(
          'SELECT content, shown, fact FROM supply_items WHERE game = ? LIMIT ?',
          game.slug,
          per,
        );
        for (const m of more)
          pool.push({ ...JSON.parse(m.shown), id: m.fact, content: JSON.parse(m.content) });
        if (pool.length < per) throw new HttpError(400, `Send at least ${per} items`);
      }
      const end = Date.now() + L.checkMs;
      for (let i = 0; i < fresh.length; i += per) {
        if (limit !== Infinity && Date.now() > end)
          throw new HttpError(503, 'Checking took too long. Send fewer items at a time.');
        const from = Math.min(i, pool.length - per);
        const part = pool.slice(from, from + per);
        try {
          await days.check(
            game,
            dayContent(
              per,
              part.map((d) => d.content),
            ),
          );
        } catch (e) {
          if (e instanceof HttpError && e.status === 422)
            throw new HttpError(422, `${part.map((d) => d.id).join(', ')}: ${e.message}`);
          throw e;
        }
        if (limit === Infinity && !manual) await pause();
        if (closed) throw new HttpError(503, 'The server is stopping');
      }

      const rows = fresh.map(({ d, json, hash }) => ({
        game: game.slug,
        batch: b.id,
        fact: d.id,
        hash,
        grp: d.group?.trim() ?? null,
        level: d.level ?? null,
        band: d.band ?? null,
        shown: JSON.stringify({
          ask: d.ask.trim(),
          answer: d.answer.trim(),
          ...(d.detail ? { detail: d.detail.trim() } : {}),
          sources: d.sources.map(({ label, url }) => ({ label: label.trim(), url })),
        }),
        content: json,
      }));
      // Each part is its own transaction. Until the last is stored the batch
      // doesn't count as loaded, and loading it again adds only what is missing.
      const parts = rows.length ? chunks(rows, Object.keys(rows[0]).length) : [[]];
      let added = 0;
      for (const [i, part] of parts.entries()) {
        if (i > 0 && closed) throw new HttpError(503, 'The server is stopping');
        const last = i === parts.length - 1;
        added += await store.tx(async () => {
          await store.guard(`supply:${game.slug}`);
          await fits(b, game.slug);
          if (i === 0) await room(game.slug, rows);
          else if (!(await store.get('SELECT 1 FROM supply_batches WHERE id = ?', b.id)))
            throw new HttpError(409, 'That batch was removed meanwhile');
          const made = await store.run(
            'INSERT INTO supply_batches (id, game, title, per, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
            b.id,
            game.slug,
            b.title.trim(),
            per,
            Date.now(),
          );
          if (made.changes && !last)
            await store.run('INSERT INTO supply_loading (batch) VALUES (?)', b.id);
          const { changes } = await insertRows(store, 'supply_items', part, { ignore: true });
          if (last) await store.run('DELETE FROM supply_loading WHERE batch = ?', b.id);
          return changes;
        });
      }
      return { added, skipped: b.items.length - added };
    });
  }

  /** Items whose day was withdrawn some other way leave the supply. */
  const reconcile = async (slug: string) => {
    for (const { day } of await store.all<{ day: string }>(
      'SELECT DISTINCT day FROM supply_items WHERE game = ? AND day > ?',
      slug,
      platformDay(),
    ))
      if ((await days.get(slug, day))?.status === 'dropped')
        await store.run(
          "UPDATE supply_items SET state = 'rejected', day = NULL WHERE game = ? AND day = ?",
          slug,
          day,
        );
  };

  async function fill(slug: string) {
    const per = await known(slug);
    const game = await app.catalog.get(slug);
    if (!game || game.ownerId !== null) return;
    await reconcile(slug);
    let clashes = 0;
    while (!closed && clashes < 5 && (await count(slug, 'approved')) >= per) {
      const pool = (
        await store.all<Row>(
          `SELECT id, grp, level, band, content FROM supply_items
           WHERE game = ? AND state = 'approved' AND day IS NULL ORDER BY id LIMIT ?`,
          slug,
          per === 1 ? 1 : L.pool,
        )
      ).map((r) => ({ ...r, group: r.grp }));
      const picked = pickDay(pool, per);
      const content = dayContent(
        per,
        picked.map((p) => JSON.parse(p.content)),
      );
      try {
        const day = await days.schedule(game, content, async (at) => {
          const { changes } = await store.run(
            "UPDATE supply_items SET day = ?, error = NULL WHERE id IN (?) AND state = 'approved' AND day IS NULL",
            at,
            picked.map((p) => p.id),
          );
          if (changes !== picked.length) throw new HttpError(409, 'An item changed meanwhile');
        });
        stopped.delete(slug);
        if (!day) return;
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        if (e.status === 409) {
          clashes++;
          continue;
        }
        if (e.status !== 422) return;
        if (per > 1) {
          stopped.set(slug, e.message);
          return;
        }
        await store.run(
          "UPDATE supply_items SET state = 'rejected', error = ? WHERE id = ?",
          e.message.slice(0, 300),
          picked[0].id,
        );
      }
      if (!manual) await pause();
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
        await dropped.finish();
        for (const { game } of await slugs()) if (!closed) await fill(game);
      } while (again && !closed);
    })().finally(() => {
      running = null;
    });
    return running;
  };
  const kick = () => {
    if (!manual) void run().catch((e) => console.error(e));
  };

  let warned = '';
  /** Says once a day which games are running out. */
  const warn = async () => {
    const today = platformDay();
    if (warned === today) return;
    warned = today;
    for (const { game } of await slugs()) {
      const { ahead } = await days.supplied(game);
      if (ahead < L.low)
        console.warn(
          `Puzzle supply for ${game} is low: ${ahead} days scheduled, ${await count(game, 'waiting')} items waiting for review`,
        );
    }
  };

  matches.onGame(async (slug, change) => {
    if (change !== 'dropped') return;
    await store.run(
      'DELETE FROM supply_loading WHERE batch IN (SELECT id FROM supply_batches WHERE game = ?)',
      slug,
    );
    await store.run('DELETE FROM supply_batches WHERE game = ?', slug);
    await dropped.drop(slug);
  });

  /** Takes an upcoming day off the calendar and returns its items to the pool. */
  const release = async (slug: string, day: string) => {
    await store.tx(async () => {
      await matches.fill.require(slug, day, { lead: 1 });
      if ((await days.get(slug, day))?.status !== 'dropped') await days.drop(slug, day);
      await store.run('UPDATE supply_items SET day = NULL WHERE game = ? AND day = ?', slug, day);
    });
  };

  return {
    load: (b: SupplyBatch) => load(b),
    import: (b: SupplyBatch) => load(b, SUPPLY.chunk),
    /** Whether the whole batch is stored. */
    has: async (id: string) =>
      !!(await store.get(
        `SELECT 1 FROM supply_batches b WHERE b.id = ?
         AND NOT EXISTS (SELECT 1 FROM supply_loading l WHERE l.batch = b.id)`,
        id,
      )),
    run,
    kick,
    warn,
    official,
    async close() {
      closed = true;
      await running?.catch(() => {});
    },

    async status(): Promise<SupplyStatus> {
      const games: SupplyGame[] = [];
      for (const { game: slug } of await slugs()) {
        const game = await app.catalog.get(slug);
        if (game) games.push(await summary(game));
      }
      return { games, low: L.low };
    },

    async page(
      game: GameDetail,
      state: string,
      after: number,
      limit = L.page,
    ): Promise<SupplyPage> {
      if (!STATES.includes(state as SupplyState)) throw new HttpError(400, 'Unknown state');
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > SUPPLY.decide)
        throw new HttpError(400, `Ask for 1 to ${SUPPLY.decide} items`);
      const names = await titles(game.slug);
      // The newest come first among rejected items.
      const back = state === 'rejected';
      const rows = await store.all<Row>(
        `SELECT ${SHOWN} FROM supply_items WHERE game = ? AND state = ? AND day IS NULL
         AND id ${back ? '<' : '>'} ? ORDER BY id ${back ? 'DESC' : ''} LIMIT ?`,
        game.slug,
        state,
        back && !after ? Number.MAX_SAFE_INTEGER : after,
        limit + 1,
      );
      return {
        game: await summary(game),
        items: rows.slice(0, limit).map((r) => view(r, names)),
        after: rows.length > limit ? rows[limit - 1].id : null,
      };
    },

    async decide(game: GameDetail, ids: unknown, state: unknown): Promise<SupplyGame> {
      await known(game.slug);
      if (!STATES.includes(state as SupplyState)) throw new HttpError(400, 'Unknown state');
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > SUPPLY.decide ||
        !ids.every((i) => Number.isSafeInteger(i))
      )
        throw new HttpError(400, `Choose 1 to ${SUPPLY.decide} items`);
      await store.tx(async () => {
        for (const id of ids as number[]) {
          const r = await store.get<Row>(
            'SELECT state, day FROM supply_items WHERE id = ? AND game = ?',
            id,
            game.slug,
          );
          if (!r) throw new HttpError(404, 'No such item');
          if (r.state === state) continue;
          // Taking one item out of an upcoming day frees the others for another day.
          if (r.day) await release(game.slug, r.day);
          await store.run(
            'UPDATE supply_items SET state = ?, error = NULL WHERE id = ?',
            state as string,
            id,
          );
        }
      });
      stopped.delete(game.slug);
      kick();
      return summary(game);
    },

    async days(game: GameDetail, only?: string | null, after?: string | null): Promise<SupplyDays> {
      const names = await titles(game.slug);
      const from =
        only ?? (after ? addDays(after, 1) : addDays(platformDay(), -BUDGET.generate.shownPast));
      const list = await store.all<{ day: string }>(
        'SELECT DISTINCT day FROM supply_items WHERE game = ? AND day BETWEEN ? AND ? ORDER BY day LIMIT ?',
        game.slug,
        from,
        only ?? '9999-12-31',
        L.days + 1,
      );
      const out = await sequential.flatMap(
        list.slice(0, L.days),
        async ({ day }): Promise<SupplyDay[]> => {
          const status = (await days.get(game.slug, day))?.status;
          if (status !== 'stored' && status !== 'failed') return [];
          const items = (
            await store.all<Row>(
              `SELECT ${SHOWN} FROM supply_items WHERE game = ? AND day = ? ORDER BY coalesce(level, 2), id`,
              game.slug,
              day,
            )
          ).map((r) => view(r, names));
          return [
            {
              day,
              items,
              ...(day <= platformDay() && day > matches.settled() ? { live: true as const } : {}),
              ...(status === 'failed' ? { failed: true as const } : {}),
            },
          ];
        },
      );
      return {
        game: await summary(game),
        days: out,
        ...(list.length > L.days ? { after: list[L.days - 1].day } : {}),
      };
    },

    /** Withdraws a day. Its items count as rejected. */
    async drop(game: GameDetail, day: string) {
      await store.tx(async () => {
        if (
          !(await store.get(
            'SELECT 1 FROM supply_items WHERE game = ? AND day = ?',
            game.slug,
            day,
          ))
        )
          throw new HttpError(404, 'Nothing is scheduled for that day');
        await days.drop(game.slug, day);
        await store.run(
          "UPDATE supply_items SET state = 'rejected', day = NULL WHERE game = ? AND day = ?",
          game.slug,
          day,
        );
      });
      kick();
    },
  };
}
