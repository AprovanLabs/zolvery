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
  setup(app) {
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
    const load = () => {
      shown = new Map(
        store
          .all<Row>(
            "SELECT * FROM discovery_games WHERE slug IS NOT NULL AND (meta != '{}' OR curation IS NOT NULL)",
          )
          .map((r) => [
            r.slug!,
            { meta: tidyMeta(JSON.parse(r.meta)), curation: r.curation && JSON.parse(r.curation) },
          ]),
      );
    };
    load();
    const refresh = () => {
      together = usage.together(L.together, L.togetherEach);
    };
    const part = (slug: string) => {
      together.delete(slug);
      for (const [k, v] of together)
        if (v.includes(slug))
          together.set(
            k,
            v.filter((s) => s !== slug),
          );
    };

    const rowOf = (id: string) => store.get<Row>('SELECT * FROM discovery_games WHERE id = ?', id);
    const ensure = (g: MakerGame) =>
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
    const settle = (id: string, meta: GameMeta) => {
      store.run(
        'UPDATE discovery_games SET meta = ?, proposed = NULL, at = NULL WHERE id = ?',
        JSON.stringify(meta),
        id,
      );
      load();
    };
    const info = (g: MakerGame): ListingInfo => {
      const r = rowOf(g.id);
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
      get(key) {
        const g = publishing.game(key);
        return g && info(g);
      },
      confirm(key, seen) {
        const g = publishing.game(key);
        if (!g) return;
        const next = proposedOf(rowOf(g.id));
        unchanged(seen, next);
        if (next) {
          ensure(g);
          settle(g.id, next);
        }
      },
      refresh,
    });

    const builtIn = (g: GameSummary) =>
      tidyCuration({ featured: g.featured, collections: g.collections });

    const dress = <T extends GameSummary>(g: T, live?: ReadonlySet<string>): T => {
      if (!isPublic(g)) return g;
      const e = shown.get(g.slug);
      const { meta: built, featured: _f, collections: _c, ...rest } = g;
      const meta = g.ownerId === null ? (built ?? {}) : (e?.meta ?? {});
      const c = e?.curation ?? builtIn(g);
      const since = usage.since(g.slug);
      const also = (together.get(g.slug) ?? []).filter((s) =>
        live ? live.has(s) : !listed.withheld(s),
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
        return games.map((g) => dress(g, live));
      },
      async get(slug) {
        const g = await base.get(slug);
        return g && dress(g);
      },
    };

    publishing.onPublish((p) => {
      store.run('UPDATE discovery_games SET slug = ? WHERE id = ?', p.slug, p.game);
      load();
    });
    publishing.onRetire((slug) => {
      store.run('DELETE FROM discovery_games WHERE slug = ?', slug);
      shown.delete(slug);
      part(slug);
    });
    people.onDelete((id) => {
      store.run('DELETE FROM discovery_games WHERE owner = ?', id);
      return load;
    });
    // Drafts deleted before their first release leave no slug behind.
    const sweep = () => {
      for (const { id } of store.all<{ id: string }>(
        'SELECT id FROM discovery_games WHERE slug IS NULL',
      )) {
        const g = publishing.game(id);
        if (!g) store.run('DELETE FROM discovery_games WHERE id = ?', id);
        else if (g.slug) ensure(g);
      }
      load();
    };
    app.onStart(() => {
      listed.onChange((slug, on) => {
        if (!on) part(slug);
      });
      sweep();
      refresh();
    });
    app.every(DAY, () => {
      sweep();
      refresh();
    });

    // ---- Routes

    const houseInfo = (g: GameSummary): ListingInfo => {
      const r = rowOf(houseId(g.slug));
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
      const made = publishing.game(key);
      if (made && (mod || can(actor, 'game.edit', made))) return { made, house: null };
      if (!made && mod) {
        const g = await gameFor(app, actor, key);
        if (g.ownerId === null) return { made: null, house: (await base.get(g.slug))! };
      }
      throw missing();
    };

    app.route('GET /api/discovery/games/:id', async ({ actor, params }) => {
      const { made, house } = await find(actor, params.id);
      return made ? info(made) : houseInfo(house);
    });

    app.route(
      'POST /api/discovery/games/:id',
      async ({ actor, params, body: read, require }) => {
        const meta = validMeta(body<ProposeMeta>(await read()).meta);
        const g = publishing.game(params.id);
        if (!g || g.ownerId !== actor.id) throw missing();
        require('game.publish', g);
        pace(actor.id!);
        store.tx(() => {
          ensure(g);
          const same = JSON.stringify(meta) === JSON.stringify(metaOf(rowOf(g.id)));
          store.run(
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
        const rows = store.all<Row>(
          `SELECT * FROM discovery_games WHERE proposed IS NOT NULL
           AND slug IN (SELECT value FROM json_each(?)) ORDER BY at LIMIT ?`,
          JSON.stringify([...live]),
          L.proposals,
        );
        const name = namer(
          app,
          rows.map((r) => r.owner!),
        );
        const out: Proposal[] = [];
        for (const r of rows) {
          const g = publishing.game(r.id);
          if (g) out.push({ ...info(g), author: name(r.owner!), at: r.at ?? 0 });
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
        const now = made ? info(made) : houseInfo(house!);
        if (b.seen !== undefined) unchanged(b.seen, now.proposed);
        const id = made ? made.id : houseId(house!.slug);
        store.tx(() => {
          if (made) ensure(made);
          else
            store.run(
              'INSERT INTO discovery_games (id, slug) VALUES (?, ?) ON CONFLICT DO NOTHING',
              id,
              house!.slug,
            );
          if (meta) settle(id, meta);
          else if (b.decline === true)
            store.run('UPDATE discovery_games SET proposed = NULL, at = NULL WHERE id = ?', id);
          if (b.curation) {
            const next = tidyCuration({ ...now.curation, ...(b.curation as Curation) });
            store.run(
              'UPDATE discovery_games SET curation = ? WHERE id = ?',
              JSON.stringify(next),
              id,
            );
          }
          load();
        });
        return made ? info(made) : houseInfo(house!);
      },
      mod,
    );
  },
});
