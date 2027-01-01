// A stand-in for publishing in tests of features built on it.
import type { CheckReport, Draft, MakerGame, SourceFiles } from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { ACCESS, defineFeature, PLAYERS } from '../core/app';
import type { Store } from '../core/store';
import { sha } from './db';
import { LISTINGS, type Listings, PUBLISHING } from './service';

export const PASSED: CheckReport = { ok: true, checks: [], tests: [], problems: [] };

export function fakePublishing() {
  const games = new Map<string, Draft>();
  const releases = new Map<string, { slug: string; number: number }>();
  const retirers: ((slug: string) => Promise<void>)[] = [];
  const state = {
    check: async (_files: SourceFiles): Promise<CheckReport> => PASSED,
    add(id: string, ownerId: string, o: Partial<Draft> = {}) {
      const d: Draft = {
        id,
        name: id,
        ownerId,
        slug: id,
        icon: null,
        hidden: false,
        updatedAt: 0,
        live: 1,
        changed: false,
        parent: null,
        seq: 1,
        files: { 'game.tsx': "export const game = defineGame({ name: 'Old' });\n" },
        ...o,
      };
      games.set(id, d);
      return d;
    },
    releases,
    retire: async (slug: string) => {
      for (const r of retirers) await r(slug);
    },
    feature: defineFeature({
      name: 'publish',
      setup(app) {
        const find = (k: string) =>
          games.get(k) ?? [...games.values()].find((g) => g.slug === k) ?? null;
        const info = ({ files: _, seq: __, ...g }: Draft): MakerGame => g;
        app.services.provide(PUBLISHING, {
          game: async (k) => {
            const g = find(k);
            return g && info(g);
          },
          games: async (o) => [...games.values()].filter((g) => g.ownerId === o).map(info),
          draft: async (id) => games.get(id) ?? null,
          create: async (actor, files, name = 'New') =>
            state.add(`d${games.size}`, actor.id!, { files, name, slug: null, live: null }),
          async save(id, seq, files) {
            const g = games.get(id);
            if (!g || g.seq !== seq) return null;
            // As in the database, a save inside a transaction counts only once it commits.
            app.store.afterCommit(() => {
              g.files = files;
              g.seq = seq + 1;
            });
            return seq + 1;
          },
          remove: async (id) => void games.delete(id),
          preview: async () => ({ ok: false, problems: [] }),
          previewRules: async () => null,
          check: (_, files) => state.check(files),
          addCheck() {},
          onPublish() {},
          async setHidden(slug, hidden) {
            const g = find(slug);
            if (g) g.hidden = hidden;
            return !!g;
          },
          release: async (v) => releases.get(v) ?? null,
          onRetire: (l) => void retirers.push(l),
        });
      },
    }),
  };
  return state;
}

/** A stand-in for listing that lets every player into private games. */
export function fakeListings(listedAt: (slug: string) => Promise<number | null>) {
  const watchers: ((slug: string, listed: boolean) => Promise<void>)[] = [];
  return {
    change: async (slug: string, listed: boolean) => {
      for (const w of watchers) await w(slug, listed);
    },
    feature: defineFeature({
      name: 'listings',
      setup(app) {
        const part: Pick<
          Listings,
          'listedAt' | 'listedAtAll' | 'onChange' | 'withheld' | 'unlisted' | 'onUnlist'
        > = {
          listedAt,
          async listedAtAll(slugs) {
            const out = new Map<string, number>();
            for (const s of slugs) {
              const at = await listedAt(s);
              if (at !== null) out.set(s, at);
            }
            return out;
          },
          onChange: (fn) => void watchers.push(fn),
          withheld: async () => null,
          unlisted: async () => [],
          onUnlist() {},
        };
        app.services.provide(LISTINGS, part as Listings);
        app.services.provide(ACCESS, {
          invited: async () => true,
          players: async () => [],
          canGrant: async () => false,
          grant: async () => false,
          onLose() {},
        });
      },
    }),
  };
}

/** Stores a released game of the real publish feature without compiling one. */
export async function seedGame(
  store: Store,
  owner: string,
  slug: string,
  manifest: Manifest,
  o: { listed?: number | null } = {},
) {
  const version = sha(slug).slice(0, 32);
  const listed = o.listed ?? null;
  await store.run(
    `INSERT INTO maker_games (id, owner, name, slug, live, files, digest, created, updated, listed)
     VALUES (?, ?, ?, ?, 1, '{}', 'd', 0, 0, ?)`,
    slug,
    owner,
    slug,
    slug,
    listed,
  );
  await store.run(
    `INSERT INTO maker_versions (game, number, version, note, reset, published, digest, source,
     manifest, rules, frame, headers, approved) VALUES (?, 1, ?, '', 0, 0, 'd', ?, ?, ?, ?, '{}', ?)`,
    slug,
    version,
    `${slug}-source`,
    JSON.stringify({ ...manifest, name: slug }),
    `${slug}-rules`,
    `${slug}-frame`,
    listed === null ? 0 : 1,
  );
  return version;
}

/** Collects the drains that features set up after it register. */
export function drainsOf() {
  const drains: ((id: string) => Promise<void>)[] = [];
  return {
    drain: async (id: string) => {
      for (const d of drains) await d(id);
    },
    feature: defineFeature({
      name: 'drains',
      after: ['auth'],
      setup(app) {
        const people = app.services.get(PLAYERS);
        const onDelete = people.onDelete;
        people.onDelete = (hook, o) => {
          if (o?.drain) drains.push(o.drain);
          onDelete(hook, o);
        };
      },
    }),
  };
}
