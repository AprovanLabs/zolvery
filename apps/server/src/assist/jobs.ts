// AI requests and their results, kept so leaving the page or a restart loses nothing.
import { type AssistJob, isRunning, type Suggestion } from 'zolvery/platform';
import { inBatches, type Store } from '../core/store';

export const JOBS_SQL = `
CREATE TABLE assist_jobs (
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  game TEXT NOT NULL,
  title TEXT NOT NULL,
  at INTEGER NOT NULL,
  open INTEGER NOT NULL,
  paid INTEGER NOT NULL,
  view TEXT NOT NULL,
  suggestion TEXT NOT NULL
);
CREATE INDEX assist_jobs_player ON assist_jobs (player, at);
CREATE INDEX assist_jobs_at ON assist_jobs (at);
`;

/**
 * `arrival` orders one player's requests as they were stored, to break ties between
 * equal times. `icon` marks those about icons and is null for requests stored before.
 */
export const JOB_ORDER_SQL = `
ALTER TABLE assist_jobs ADD COLUMN arrival INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assist_jobs ADD COLUMN icon INTEGER;
`;

/** Requests deleted at once. Each can hold a game's worth of changes. */
const SWEEP = 20;

const NEWEST = 'at DESC, arrival DESC, id DESC';
const iconOf = (view: AssistJob) => (view.icon != null ? 1 : 0);

export interface StoredJob {
  owner: string;
  /** The game's name when the request began. */
  title: string;
  paid: boolean;
  view: AssistJob;
  suggestion: Suggestion;
}

interface Row {
  player: string;
  title: string;
  paid: number;
  view: string;
  suggestion: string;
}

const read = (r: Row): StoredJob => ({
  owner: r.player,
  title: r.title,
  paid: !!r.paid,
  view: JSON.parse(r.view),
  suggestion: JSON.parse(r.suggestion),
});

export function createJobs(store: Store, o: { kept: number; keepMs: number }) {
  const put = ({ owner, title, paid, view, suggestion }: StoredJob) =>
    store.tx(async () => {
      await store.guard(`assist:${owner}`);
      if (!(await store.get('SELECT 1 FROM players WHERE id = ?', owner))) return;
      await store.run(
        `INSERT INTO assist_jobs (id, player, game, title, at, open, paid, view, suggestion, icon, arrival)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           (SELECT coalesce(max(arrival), 0) + 1 FROM assist_jobs WHERE player = ?))
         ON CONFLICT (id) DO UPDATE SET open = excluded.open, view = excluded.view,
           suggestion = excluded.suggestion, icon = excluded.icon`,
        view.id,
        owner,
        view.game,
        title,
        view.at,
        isRunning(view) ? 1 : 0,
        paid ? 1 : 0,
        JSON.stringify(view),
        JSON.stringify(suggestion),
        iconOf(view),
        owner,
      );
    });
  const get = async (owner: string, id: string): Promise<StoredJob | null> => {
    const r = await store.get<Row>(
      'SELECT * FROM assist_jobs WHERE id = ? AND player = ?',
      id,
      owner,
    );
    return r ? read(r) : null;
  };
  return {
    put,
    get,
    /** Sets a finished request aside unless it was accepted. */
    discard: (owner: string, id: string) =>
      store.tx(async () => {
        const j = await get(owner, id);
        if (j && !isRunning(j.view) && !j.view.accepted)
          await put({ ...j, view: { ...j.view, discarded: true } });
      }),
    /** Newest first. */
    of: async (owner: string, game: string): Promise<AssistJob[]> =>
      (
        await store.all<{ view: string }>(
          `SELECT view FROM assist_jobs WHERE player = ? AND game = ? ORDER BY ${NEWEST} LIMIT ?`,
          owner,
          game,
          o.kept * 2,
        )
      ).map((r) => JSON.parse(r.view)),
    /** Requests a restart cut off. */
    interrupted: async () =>
      (await store.all<Row>('SELECT * FROM assist_jobs WHERE open = 1')).map(read),
    /** Keeps as many requests about icons as about games, so neither crowds out the other. */
    async trim(owner: string) {
      for (const r of await store.all<{ id: string; view: string }>(
        'SELECT id, view FROM assist_jobs WHERE player = ? AND icon IS NULL',
        owner,
      ))
        await store.run(
          'UPDATE assist_jobs SET icon = ? WHERE id = ?',
          iconOf(JSON.parse(r.view)),
          r.id,
        );
      await store.run(
        `DELETE FROM assist_jobs WHERE player = ? AND open = 0 AND id IN (
           SELECT id FROM (SELECT id, row_number() OVER (
             PARTITION BY icon ORDER BY ${NEWEST}
           ) AS n FROM assist_jobs WHERE player = ?) AS ranked WHERE n > ?)`,
        owner,
        owner,
        o.kept,
      );
    },
    sweep: async () => {
      const before = Date.now() - o.keepMs;
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              'DELETE FROM assist_jobs WHERE id IN (SELECT id FROM assist_jobs WHERE at < ? AND open = 0 LIMIT ?)',
              before,
              limit,
            )
          ).changes,
        { size: SWEEP },
      );
    },
  };
}
