import type { BoardRef, Held, Ranked, RankQuery } from '../core/ranking';
import type { Store } from '../core/store';

export const key = (r: BoardRef) => [r.game, r.board.id, r.period] as const;
export const WHERE = 'game = ? AND board = ? AND period = ?';

export const HIDDEN_SQL = 'CREATE TABLE board_hidden (player TEXT PRIMARY KEY);';
/** Leaves out results of hidden players. */
export const SHOWN = 'player NOT IN (SELECT player FROM board_hidden)';

/** A table of standings ordered by `score DESC, tie DESC`. */
export interface Table {
  name: string;
  /** Extra condition for rows that are ranked. */
  filter?: (ref: BoardRef) => string;
  columns: string;
  shape: (row: any, ref: BoardRef) => Omit<Ranked, 'rank'>;
}

/** Ranking queries shared by every stored ranking. Ties share a rank. */
export function standings(store: Store, t: Table) {
  const where = (r: BoardRef) =>
    `${WHERE} AND hidden = 0 AND ${SHOWN}${t.filter ? ` AND ${t.filter(r)}` : ''}`;
  const cols = `player, score, tie, at, ${t.columns}`;
  const order = 'ORDER BY score DESC, tie DESC, at, player';

  const count = async (r: BoardRef) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM ${t.name} WHERE ${where(r)}`,
      ...key(r),
    ))!.n;
  const ahead = async (r: BoardRef, row: any) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM ${t.name} WHERE ${where(r)} AND (score > ? OR (score = ? AND tie > ?))`,
      ...key(r),
      row.score,
      row.score,
      row.tie,
    ))!.n;
  const find = async (r: BoardRef, player: string) =>
    store.get<any>(
      `SELECT ${cols} FROM ${t.name} WHERE ${where(r)} AND player = ?`,
      ...key(r),
      player,
    );

  const slice = async (r: BoardRef, offset: number, limit: number): Promise<Ranked[]> => {
    const rows = await store.all<any>(
      `SELECT ${cols} FROM ${t.name} WHERE ${where(r)} ${order} LIMIT ? OFFSET ?`,
      ...key(r),
      limit,
      offset,
    );
    let rank = rows.length && offset ? (await ahead(r, rows[0])) + 1 : 1;
    return rows.map((row, i) => {
      const prev = rows[i - 1];
      if (prev && (prev.score !== row.score || prev.tie !== row.tie)) rank = offset + i + 1;
      return { rank, ...t.shape(row, r) };
    });
  };

  return {
    count,
    async standing(r: BoardRef, player: string): Promise<Ranked | null> {
      const row = await find(r, player);
      return row ? { rank: (await ahead(r, row)) + 1, ...t.shape(row, r) } : null;
    },
    async list(q: RankQuery): Promise<Ranked[]> {
      const top = await slice(q, 0, q.limit);
      if (!q.around || top.length < q.limit || top.some((r) => r.player === q.around)) return top;
      const row = await find(q, q.around);
      if (!row) return top;
      const before = (await store.get<{ n: number }>(
        `SELECT count(*) AS n FROM ${t.name} WHERE ${where(q)} AND (-score, -tie, at, player) < (?, ?, ?, ?)`,
        ...key(q),
        -row.score,
        -row.tie,
        row.at,
        row.player,
      ))!.n;
      return [...top, ...(await slice(q, Math.max(q.limit, before - 2), 5))];
    },
    async find(r: BoardRef, player: string): Promise<Held | null> {
      const row = await store.get<any>(
        `SELECT ${cols}, hidden FROM ${t.name} WHERE ${WHERE} AND player = ?`,
        ...key(r),
        player,
      );
      if (!row) return null;
      const { value, entry, example } = t.shape(row, r);
      return {
        player,
        value,
        ...(entry === undefined ? {} : { entry }),
        ...(example ? { example } : {}),
        hidden: !!row.hidden,
      };
    },
    async hide(r: BoardRef, player: string, hidden: boolean) {
      return (
        (
          await store.run(
            `UPDATE ${t.name} SET hidden = ? WHERE ${WHERE} AND player = ?`,
            hidden ? 1 : 0,
            ...key(r),
            player,
          )
        ).changes > 0
      );
    },
  };
}
