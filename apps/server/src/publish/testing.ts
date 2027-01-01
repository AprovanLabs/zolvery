// A stand-in for publishing in tests of features built on it.
import type { CheckReport, Draft, MakerGame, SourceFiles } from 'zolvery/platform';
import { ACCESS, defineFeature } from '../core/app';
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
        const part: Pick<Listings, 'listedAt' | 'onChange' | 'withheld' | 'unlisted' | 'onUnlist'> =
          {
            listedAt,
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
