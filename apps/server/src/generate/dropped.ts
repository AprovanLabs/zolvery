// Clearing a dropped game's bulk rows after the drop commits, a batch at a time.
import { BUDGET } from '../core/config';
import { serializer } from '../core/shared';
import { inBatches, type Store } from '../core/store';

/** Games dropped whose rows are still to be cleared. */
export const droppedSql = (name: string) => `CREATE TABLE ${name}_dropped (game TEXT PRIMARY KEY);`;

/**
 * Deletes the rows `select` finds, in transactions of bounded rows and bytes.
 * `select` takes the game and a limit and returns each row's `id` and its
 * characters as `size`. `remove` deletes the rows with those ids.
 */
export async function deleteInBatches<K extends string | number>(
  store: Store,
  game: string,
  select: string,
  remove: (ids: K[]) => Promise<unknown>,
) {
  await inBatches(store, async (limit) => {
    const rows = await store.all<{ id: K; size: number }>(select, game, limit);
    const ids: K[] = [];
    let bytes = 0;
    for (const r of rows) {
      // A character takes up to three bytes.
      bytes += r.size * 3;
      if (ids.length && bytes > BUDGET.db.batchBytes) break;
      ids.push(r.id);
    }
    if (ids.length) await remove(ids);
    return ids.length < rows.length ? limit : ids.length;
  });
}

/** `clear` deletes every row of a game and must be safe to repeat. */
export function createDropped(store: Store, name: string, clear: (game: string) => Promise<void>) {
  const table = `${name}_dropped`;
  const turn = serializer();
  const finish = (game: string) =>
    turn(game, async () => {
      if (!(await store.get(`SELECT 1 FROM ${table} WHERE game = ?`, game))) return;
      await clear(game);
      await store.run(`DELETE FROM ${table} WHERE game = ?`, game);
    });
  return {
    /** Inside the dropping transaction. Rows go once it commits. */
    async drop(game: string) {
      await store.run(`INSERT INTO ${table} (game) VALUES (?) ON CONFLICT DO NOTHING`, game);
      store.afterCommit(() => finish(game));
    },
    /** Finishes clearing `game`, or every game, when that was cut off. */
    async finish(game?: string) {
      if (game !== undefined) return finish(game);
      for (const r of await store.all<{ game: string }>(`SELECT game FROM ${table}`))
        await finish(r.game);
    },
  };
}
