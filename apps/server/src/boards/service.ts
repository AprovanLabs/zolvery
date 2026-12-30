import type { BoardOverview, Leaderboard, Standing, VoteSheet } from 'zolvery/platform';
import {
  type Manifest,
  type ManifestBoard,
  periodEnd,
  periodKey,
  platformDay,
} from 'zolvery/runtime';
import { type App, serviceKey } from '../core/app';
import { HttpError } from '../core/http';
import {
  type BoardRef,
  type Finished,
  isVoteRanking,
  type Ranked,
  type Ranking,
} from '../core/ranking';
import { namer } from '../matches/shared';

export const EPOCHS_SQL = `
CREATE TABLE board_epochs (
  game TEXT NOT NULL, board TEXT NOT NULL, epoch INTEGER NOT NULL,
  PRIMARY KEY (game, board)
);`;

export type Settled = Omit<Finished, 'board' | 'period'> & { manifest: Manifest; day: string };

export interface Boards {
  /** Applies a finished match to every board of its game. Call inside a transaction. */
  record(result: Settled): void;
  list(
    game: string,
    board: ManifestBoard,
    o?: { day?: string; limit?: number; viewer?: string | null },
  ): Leaderboard;
  overview(game: string, manifest: Manifest, viewer?: string | null): BoardOverview[];
  /** One player's current place on a board. */
  standing(game: string, board: ManifestBoard, player: string, day?: string): Standing | null;
  sheet(game: string, board: ManifestBoard, viewer: string | null, review?: boolean): VoteSheet;
  vote(game: string, board: ManifestBoard, voter: string, entry: string, value: number): void;
  hide(game: string, board: ManifestBoard, player: string, hidden: boolean, day?: string): void;
  /** Hides or restores one entry of a vote board by its id. */
  hideEntry(game: string, board: ManifestBoard, entry: string, hidden: boolean): void;
  /** Starts a board over. Earlier results are kept but no longer shown. */
  reset(game: string, board: string): void;
  /** Removes a player's results and votes everywhere. */
  forget(player: string): void;
  /** Names of rankings no one registered, for publish checks. */
  unknown(manifest: Manifest): string[];
}

export const BOARDS = serviceKey<Boards>('boards');

const SHEET = 30;

export function createBoards(app: App, now = () => Date.now()): Boards {
  const { store, rankings } = app;

  const ranking = (b: ManifestBoard): Ranking | undefined => rankings.get(b.ranking);
  const ref = (game: string, board: ManifestBoard, day = platformDay(now())): BoardRef | null => {
    const period = periodKey(board.period, day);
    if (period === null) return null;
    const epoch = store.get<{ epoch: number }>(
      'SELECT epoch FROM board_epochs WHERE game = ? AND board = ?',
      game,
      board.id,
    )?.epoch;
    return { game, board, period: epoch ? `${period}~${epoch}` : period };
  };
  const need = (game: string, board: ManifestBoard, day?: string) => {
    const r = ref(game, board, day);
    if (!r || !ranking(board)) throw new HttpError(404, 'That board is not running');
    return r;
  };
  const ballot = (b: ManifestBoard) => {
    const r = ranking(b);
    if (b.kind !== 'votes' || !r || !isVoteRanking(r))
      throw new HttpError(400, 'This board has no voting');
    return r;
  };

  const named = (rows: Ranked[]): Standing[] => {
    const name = namer(
      app,
      rows.filter((r) => !r.example).map((r) => r.player),
    );
    return rows.map((r) => ({ ...r, name: r.example ? (r.name ?? 'Example') : name(r.player) }));
  };
  const place = (r: BoardRef | null, player?: string | null): Standing | null => {
    if (!r || !player) return null;
    const rk = ranking(r.board);
    const row = rk?.standing
      ? rk.standing(r, player)
      : rk?.list({ ...r, limit: 100, around: player }).find((x) => x.player === player);
    return row ? named([row])[0] : null;
  };
  const total = (r: BoardRef | null, shown?: Ranked[]) => {
    if (!r) return 0;
    const rk = ranking(r.board);
    return rk?.count?.(r) ?? (shown ?? rk?.list({ ...r, limit: 100 }) ?? []).length;
  };
  // Any instant inside `day` works for finding its period's end.
  const ends = (b: ManifestBoard, day?: string) =>
    periodEnd(b.period, day ? Date.parse(`${day}T00:00:00Z`) : now());

  return {
    record({ manifest, day, entries, ...rest }) {
      for (const board of manifest.boards) {
        const mine = entries.filter(
          (e) => e.board === board.id && (e.kind === 'votes') === (board.kind === 'votes'),
        );
        const r = mine.length ? ref(rest.game, board, day) : null;
        if (r) ranking(board)?.apply({ ...rest, ...r, entries: mine });
      }
    },

    list(game, board, { day, limit = 10, viewer } = {}) {
      const r = ref(game, board, day);
      const rows = r
        ? (ranking(board)?.list({ ...r, limit, around: viewer ?? undefined }) ?? [])
        : [];
      return {
        board,
        period: periodKey(board.period, day ?? platformDay(now())),
        endsAt: r ? ends(board, day) : null,
        total: total(r, rows),
        rows: named(rows),
        me: place(r, viewer),
      };
    },

    overview: (game, manifest, viewer) =>
      manifest.boards.map((board) => {
        const r = ref(game, board);
        return { board, total: total(r), me: place(r, viewer) };
      }),

    standing: (game, board, player, day) => place(ref(game, board, day), player),

    sheet(game, board, viewer, review) {
      const v = ballot(board);
      const r = ref(game, board);
      if (!r) return { board, endsAt: null, open: false, left: 0, own: null, entries: [] };
      return { board, endsAt: ends(board), open: true, ...v.ballot(r, viewer, SHEET, review) };
    },

    vote: (game, board, voter, entry, value) =>
      ballot(board).vote(need(game, board), voter, entry, value),

    hide(game, board, player, hidden, day) {
      if (!ranking(board)?.hide?.(need(game, board, day), player, hidden))
        throw new HttpError(404, 'No such entry');
    },

    hideEntry(game, board, entry, hidden) {
      const v = ballot(board);
      const r = need(game, board);
      const player = v.owner?.(r, entry);
      if (!player || !v.hide?.(r, player, hidden)) throw new HttpError(404, 'No such entry');
    },

    reset(game, board) {
      store.run(
        `INSERT INTO board_epochs VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET epoch = epoch + 1`,
        game,
        board,
      );
    },

    forget(player) {
      store.tx(() => {
        for (const r of rankings.values()) r.forget?.(player);
      });
    },

    unknown: (m) => m.boards.filter((b) => !ranking(b)).map((b) => b.ranking),
  };
}
