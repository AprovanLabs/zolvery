import {
  type Actor,
  type CurateGame,
  type Curation,
  can,
  curationProblem,
  type GameMeta,
  type GameSummary,
  hasMeta,
  isPublic,
  type ListingInfo,
  type MakerGame,
  metaProblem,
  type Proposal,
  type ProposeMeta,
  tidyCuration,
  tidyMeta,
} from 'zolvery/platform';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor, namer } from '../core/shared';
import { PUBLISHING } from '../publish/service';
import { listing } from '../usage/listing';
import { USAGE } from '../usage/service';
import { DISCOVERY } from './service';

// `id` is a draft id, or `/slug` for a first-party game.
const SQL = `
CREATE TABLE discovery_games (
  id TEXT PRIMARY KEY, owner TEXT, slug TEXT,
  meta TEXT NOT NULL DEFAULT '{}', proposed TEXT, at INTEGER, curation TEXT
);
CREATE INDEX discovery_games_slug ON discovery_games (slug);
CREATE INDEX discovery_games_owner ON discovery_games (owner);`;

const DAY = 86_400_000;

interface Row {
  id: string;
  owner: string | null;
  slug: string | null;
  meta: string;
  proposed: string | null;
  at: number | null;
  curation: string | null;
}

interface Entry {
  meta: GameMeta;
  curation: Required<Curation> | null;
}

const houseId = (slug: string) => `/${slug}`;

function validMeta(v: unknown): GameMeta {
  const bad = metaProblem(v);
  if (bad) throw new HttpError(400, bad);
  return tidyMeta(v as GameMeta);
}

export default defineFeature({
  name: 'discovery',
  after: ['auth', 'publish', 'usage'],
  migrations: [SQL],
  async setup(app) {
    const { store } = app;
    const L = BUDGET.discovery;
    const people = app.services.get(PLAYERS);
    const publishing = app.services.get(PUBLISHING);
    const usage = app.services.get(USAGE);
    const listed = listing(app);
    const base = app.catalog;
    const pace = limiter(L.editsPerMinute, 60_000);

    // What players see, by slug. Bounded by the number of published games.
    let shown = new Map<string, Entry>();
    let together = new Map<string, string[]>();
    // Reads what this transaction wrote and shows it once that commits.
    const load = async () => {
      const next = new Map<string, Entry>(
        (
          await store.all<Row>(
            "SELECT * FROM discovery_games WHERE slug IS NOT NULL AND (meta != '{}' OR curation IS NOT NULL)",
          )
        ).map((r) => [
          r.slug!,
          { meta: tidyMeta(JSON.parse(r.meta)), curation: r.curation && JSON.parse(r.curation) },
        ]),
      );
      store.afterCommit(() => {
        shown = next;
      });
    };
    await load();
    const refresh = async () => {
      together = await usage.together(L.together, L.togetherEach);
    };
    const part = (slug: string) =>
      store.afterCommit(() => {
        together.delete(slug);
        for (const [k, v] of together)
          if (v.includes(slug))
            together.set(
              k,
              v.filter((s) => s !== slug),
            );
      });

    const rowOf = async (id: string) =>
      store.get<Row>('SELECT * FROM discovery_games WHERE id = ?', id);
    const ensure = async (g: MakerGame) =>
      store.run(
        `INSERT INTO discovery_games (id, owner, slug) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET slug = excluded.slug`,
        g.id,
        g.ownerId,
        g.slug,
      );
    // Tidied again on reading, since the canonical order of tags has changed.
    const metaOf = (r: Row | undefined): GameMeta => (r ? tidyMeta(JSON.parse(r.meta)) : {});
    const proposedOf = (r: Row | undefined): GameMeta | null =>
      r?.proposed ? tidyMeta(JSON.parse(r.proposed)) : null;
    const settle = async (id: string, meta: GameMeta) => {
      await store.run(
        'UPDATE discovery_games SET meta = ?, proposed = NULL, at = NULL WHERE id = ?',
        JSON.stringify(meta),
        id,
      );
      await load();
    };
    const info = async (g: MakerGame): Promise<ListingInfo> => {
      const r = await rowOf(g.id);
      return {
        id: g.id,
        slug: g.slug,
        name: g.name,
        meta: metaOf(r),
        proposed: proposedOf(r),
        curation: tidyCuration(r?.curation ? JSON.parse(r.curation) : {}),
        remix: !!g.parent,
        fixed: false,
      };
    };
    const unchanged = (seen: unknown, now: GameMeta | null) => {
      const was = seen === null || seen === undefined ? null : validMeta(seen);
      if (JSON.stringify(was) !== JSON.stringify(now))
        throw new HttpError(409, 'The maker changed these details. Look again.');
    };
    app.services.provide(DISCOVERY, {
      async get(key) {
        const g = await publishing.game(key);
        return g && (await info(g));
      },
      async suggest(id, given) {
        const meta = validMeta(given);
        if (!hasMeta(meta)) return;
        await store.tx(async () => {
          const g = await publishing.game(id);
          if (!g || g.id !== id || g.slug || (await rowOf(id))) return;
          await ensure(g);
          await store.run(
            'UPDATE discovery_games SET proposed = ?, at = ? WHERE id = ?',
            JSON.stringify(meta),
            Date.now(),
            id,
          );
        });
      },
      async confirm(key, seen) {
        await store.tx(async () => {
          const g = await publishing.game(key);
          if (!g) return;
          const next = proposedOf(await rowOf(g.id));
          unchanged(seen, next);
          if (next) {
            await ensure(g);
            await settle(g.id, next);
          }
        });
      },
      refresh,
    });

    const builtIn = (g: GameSummary) =>
      tidyCuration({ featured: g.featured, collections: g.collections });

    const dress = async <T extends GameSummary>(
      g: T,
      all: ReadonlyMap<string, number>,
      live?: ReadonlySet<string>,
    ): Promise<T> => {
      if (!isPublic(g)) return g;
      const e = shown.get(g.slug);
      const { meta: built, featured: _f, collections: _c, ...rest } = g;
      const meta = g.ownerId === null ? (built ?? {}) : (e?.meta ?? {});
      const c = e?.curation ?? builtIn(g);
      const since = all.get(g.slug);
      const also = await sequential.filter(together.get(g.slug) ?? [], async (s) =>
        live ? live.has(s) : !(await listed.withheld(s)),
      );
      return {
        ...rest,
        ...(hasMeta(meta) ? { meta } : {}),
        ...(since ? { listedAt: since } : {}),
        ...(c.featured ? { featured: true } : {}),
        ...(c.standalone && g.parent ? { standalone: true } : {}),
        ...(c.collections.length ? { collections: c.collections } : {}),
        ...(also?.length ? { also } : {}),
      } as T;
    };
    app.catalog = {
      ...base,
      async list() {
        const games = await base.list();
        const live = together.size ? new Set(games.map((g) => g.slug)) : undefined;
        const all = await usage.sinceAll(games.filter(isPublic).map((g) => g.slug));
        return await sequential.map(games, async (g) => dress(g, all, live));
      },
      async get(slug) {
        const g = await base.get(slug);
        if (!g || !isPublic(g)) return g;
        return dress(g, await usage.sinceAll([g.slug]));
      },
    };

    publishing.onPublish(async (p) => {
      await store.run('UPDATE discovery_games SET slug = ? WHERE id = ?', p.slug, p.game);
      await load();
    });
    publishing.onRetire(async (slug) => {
      await store.run('DELETE FROM discovery_games WHERE slug = ?', slug);
      store.afterCommit(() => void shown.delete(slug));
      part(slug);
    });
    people.onDelete(async (id) => {
      await store.run('DELETE FROM discovery_games WHERE owner = ?', id);
      await load();
    });
    // Drafts deleted before their first release leave no slug behind.
    const sweep = async () => {
      for (const { id } of await store.all<{ id: string }>(
        'SELECT id FROM discovery_games WHERE slug IS NULL',
      )) {
        const g = await publishing.game(id);
        if (!g) await store.run('DELETE FROM discovery_games WHERE id = ? AND slug IS NULL', id);
        else if (g.slug) await ensure(g);
      }
      // Inside a transaction, so no write slips between reading and showing.
      await store.tx(load);
    };
    app.onStart(async () => {
      listed.onChange(async (slug, on) => {
        if (!on) part(slug);
      });
      await sweep();
      await refresh();
    });
    app.every(DAY, async () => {
      await sweep();
      await refresh();
    });

    // ---- Routes

    const houseInfo = async (g: GameSummary): Promise<ListingInfo> => {
      const r = await rowOf(houseId(g.slug));
      return {
        id: g.slug,
        slug: g.slug,
        name: g.manifest.name,
        meta: g.meta ?? {},
        proposed: null,
        curation: r?.curation ? tidyCuration(JSON.parse(r.curation)) : builtIn(g),
        remix: false,
        fixed: true,
      };
    };
    const missing = () => new HttpError(404, "That game wasn't found");
    const find = async (actor: Actor, key: string) => {
      const mod = can(actor, 'moderate');
      const made = await publishing.game(key);
      if (made && (mod || can(actor, 'game.edit', made))) return { made, house: null };
      if (!made && mod) {
        const g = await gameFor(app, actor, key);
        if (g.ownerId === null) return { made: null, house: (await base.get(g.slug))! };
      }
      throw missing();
    };

    app.route('GET /api/discovery/games/:id', async ({ actor, params }) => {
      const { made, house } = await find(actor, params.id);
      return made ? await info(made) : await houseInfo(house);
    });

    app.route(
      'POST /api/discovery/games/:id',
      async ({ actor, params, body: read, require }) => {
        const meta = validMeta(body<ProposeMeta>(await read()).meta);
        const g = await publishing.game(params.id);
        if (!g || g.ownerId !== actor.id) throw missing();
        require('game.publish', g);
        pace(actor.id!);
        await store.tx(async () => {
          await ensure(g);
          const same = JSON.stringify(meta) === JSON.stringify(metaOf(await rowOf(g.id)));
          await store.run(
            'UPDATE discovery_games SET proposed = ?, at = ? WHERE id = ?',
            same ? null : JSON.stringify(meta),
            same ? null : Date.now(),
            g.id,
          );
        });
        return info(g);
      },
      { bodyBytes: 4096 },
    );

    const mod = { allow: 'moderate' as const, bodyBytes: 8192 };

    app.route(
      'GET /api/discovery/proposals',
      async (): Promise<Proposal[]> => {
        const live = new Set((await base.list()).filter(isPublic).map((g) => g.slug));
        // Proposals for private games are settled when the game itself is reviewed.
        const rows = await store.all<Row>(
          `SELECT * FROM discovery_games WHERE proposed IS NOT NULL
           AND slug IN (?) ORDER BY at NULLS FIRST, id LIMIT ?`,
          [...live],
          L.proposals,
        );
        const name = await namer(
          app,
          rows.map((r) => r.owner!),
        );
        const out: Proposal[] = [];
        for (const r of rows) {
          const g = await publishing.game(r.id);
          if (g) out.push({ ...(await info(g)), author: name(r.owner!), at: r.at ?? 0 });
        }
        return out;
      },
      mod,
    );

    app.route(
      'POST /api/discovery/curate/:id',
      async ({ actor, params, body: read }) => {
        const b = body<CurateGame>(await read());
        const { made, house } = await find(actor, params.id);
        pace(actor.id!);
        const meta = b.meta === undefined ? undefined : validMeta(b.meta);
        if (b.curation !== undefined) {
          const bad = curationProblem(b.curation);
          if (bad) throw new HttpError(400, bad);
        }
        if (house && meta) throw new HttpError(400, "This game's details come with the app");
        const id = made ? made.id : houseId(house!.slug);
        await store.tx(async () => {
          const now = made ? await info(made) : await houseInfo(house!);
          if (b.seen !== undefined) unchanged(b.seen, now.proposed);
          if (made) await ensure(made);
          else
            await store.run(
              'INSERT INTO discovery_games (id, slug) VALUES (?, ?) ON CONFLICT DO NOTHING',
              id,
              house!.slug,
            );
          if (meta) await settle(id, meta);
          else if (b.decline === true)
            await store.run(
              'UPDATE discovery_games SET proposed = NULL, at = NULL WHERE id = ?',
              id,
            );
          if (b.curation) {
            const next = tidyCuration({ ...now.curation, ...(b.curation as Curation) });
            await store.run(
              'UPDATE discovery_games SET curation = ? WHERE id = ?',
              JSON.stringify(next),
              id,
            );
          }
          await load();
        });
        return made ? await info(made) : await houseInfo(house!);
      },
      mod,
    );
  },
});
