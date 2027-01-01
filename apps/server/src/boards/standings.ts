import type { BoardRef, Held, Ranked, RankQuery } from '../core/ranking';
import type { Step, Store, Value } from '../core/store';

export const key = (r: BoardRef) => [r.game, r.board.id, r.period] as const;
export const WHERE = 'game = ? AND board = ? AND period = ?';

export const HIDDEN_SQL = 'CREATE TABLE board_hidden (player TEXT PRIMARY KEY);';
/** Leaves out results of hidden players. */
export const SHOWN = 'player NOT IN (SELECT player FROM board_hidden)';

const ORDER = 'rank_score, rank_tie, at, player';

/**
 * `rank_score` and `rank_tie` hold `score` and `tie` negated, so every column of
 * the rank index sorts the same way, as indexes on DSQL do.
 */
export const rankSql = (table: string, pk: string): Step => {
  const fill = `UPDATE ${table} SET rank_score = 0 - score, rank_tie = 0 - tie`;
  return {
    sql: `
ALTER TABLE ${table} ADD COLUMN rank_score REAL NOT NULL DEFAULT 0;
ALTER TABLE ${table} ADD COLUMN rank_tie REAL NOT NULL DEFAULT 0;
${fill};
DROP INDEX ${table}_rank;
CREATE INDEX ${table}_order ON ${table} (game, board, period, hidden, ${ORDER});
`,
    dsql: [
      {
        batch: `${fill} WHERE (${pk}) IN (SELECT ${pk} FROM ${table}
          WHERE rank_score != 0 - score OR rank_tie != 0 - tie LIMIT ?)`,
      },
    ],
  };
};

/** A table of standings ordered by `score DESC, tie DESC`. */
export interface Table {
  name: string;
  /** Least `votes` a ranked row has. */
  votes?: (ref: BoardRef) => number;
  /** A column that is 0 on every row that may rank. */
  unranked?: string;
  columns: string[];
  shape: (row: any, ref: BoardRef) => Omit<Ranked, 'rank'>;
}

const idOf = (game: string, board: string, period: string) => `${game}\n${board}\n${period}`;

/** Ranking queries shared by every stored ranking. Ties share a rank. */
export function standings(store: Store, t: Table) {
  const least = (r: BoardRef) => Math.trunc(t.votes?.(r) ?? 0);
  const where = (r: BoardRef) =>
    `${WHERE} AND hidden = 0 AND ${SHOWN}${t.votes ? ` AND votes >= ${least(r)}` : ''}${t.unranked ? ` AND ${t.unranked} = 0` : ''}`;
  const names = ['player', 'score', 'tie', 'rank_score', 'rank_tie', 'at', ...t.columns];
  const cols = names.join(', ');
  const mine = names.map((c) => `me.${c}`).join(', ');
  const order = `ORDER BY ${ORDER}`;

  const count = async (r: BoardRef) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM ${t.name} WHERE ${where(r)}`,
      ...key(r),
    ))!.n;
  const ahead = async (r: BoardRef, row: any) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM ${t.name} WHERE ${where(r)} AND (rank_score, rank_tie) < (?, ?)`,
      ...key(r),
      row.rank_score,
      row.rank_tie,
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

  /** The condition on votes of the row `o`, for the board of the row `me`. */
  const enough = (refs: readonly BoardRef[]): [string, Value[]] => {
    if (!t.votes) return ['', []];
    const counts = new Map<number, number>();
    for (const r of refs) counts.set(least(r), (counts.get(least(r)) ?? 0) + 1);
    const usual = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const args: Value[] = [];
    const cases = refs.flatMap((r) => {
      if (least(r) === usual) return [];
      args.push(...key(r));
      return [`WHEN me.game = ? AND me.board = ? AND me.period = ? THEN ${least(r)}`];
    });
    const min = cases.length ? `CASE ${cases.join(' ')} ELSE ${usual} END` : usual;
    return [` AND o.votes >= ${min}`, args];
  };

  const many = async (refs: readonly BoardRef[], player: string): Promise<(Ranked | null)[]> => {
    if (!refs.length) return [];
    const [min, args] = enough(refs);
    const each = (i: number) => [...new Set(refs.map((r) => key(r)[i]))];
    const rows = await store.all<any>(
      `SELECT me.game, me.board, me.period, ${mine},
         (SELECT count(*) FROM ${t.name} o
          WHERE o.game = me.game AND o.board = me.board AND o.period = me.period
            AND o.hidden = 0 AND o.${SHOWN}${min}${t.unranked ? ` AND o.${t.unranked} = 0` : ''}
            AND (o.rank_score, o.rank_tie) < (me.rank_score, me.rank_tie)) AS ahead
       FROM ${t.name} me
       WHERE me.player = ? AND me.hidden = 0 AND me.${SHOWN}${t.unranked ? ` AND me.${t.unranked} = 0` : ''}
         AND me.game IN (?) AND me.board IN (?) AND me.period IN (?)`,
      ...args,
      player,
      each(0),
      each(1),
      each(2),
    );
    const found = new Map(rows.map((r) => [idOf(r.game, r.board, r.period), r]));
    return refs.map((r) => {
      const row = found.get(idOf(...key(r)));
      if (!row || (t.votes && row.votes < least(r))) return null;
      return { rank: row.ahead + 1, ...t.shape(row, r) };
    });
  };

  return {
    count,
    standing: async (r: BoardRef, player: string): Promise<Ranked | null> =>
      (await many([r], player))[0],
    standings: many,
    async list(q: RankQuery): Promise<Ranked[]> {
      const top = await slice(q, 0, q.limit);
      if (!q.around || top.length < q.limit || top.some((r) => r.player === q.around)) return top;
      const row = await find(q, q.around);
      if (!row) return top;
      const before = (await store.get<{ n: number }>(
        `SELECT count(*) AS n FROM ${t.name} WHERE ${where(q)} AND (${ORDER}) < (?, ?, ?, ?)`,
        ...key(q),
        row.rank_score,
        row.rank_tie,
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
