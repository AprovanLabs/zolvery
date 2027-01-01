import type { BoardOverview, Leaderboard, Standing, VoteSheet } from 'zolvery/platform';
import {
  type Manifest,
  type ManifestBoard,
  periodEnd,
  periodKey,
  platformDay,
} from 'zolvery/runtime';
import { type App, blockedBy, serviceKey } from '../core/app';
import { inTransaction } from '../core/db/store';
import { HttpError } from '../core/http';
import {
  type BoardRef,
  type Finished,
  type Held,
  isVoteRanking,
  type Ranked,
  type Ranking,
} from '../core/ranking';
import * as sequential from '../core/seq';
import { listeners, namer } from '../core/shared';

export const EPOCHS_SQL = `
CREATE TABLE board_epochs (
  game TEXT NOT NULL, board TEXT NOT NULL, epoch INTEGER NOT NULL,
  PRIMARY KEY (game, board)
);`;

export type Settled = Omit<Finished, 'board' | 'period'> & { manifest: Manifest; day: string };

export interface HideEvent {
  game: string;
  board: ManifestBoard;
  player: string;
  day: string;
  period: string;
  hidden: boolean;
  by: string | null;
  example?: true;
}

export interface Boards {
  /** Applies a finished match to every board of its game. Call inside a transaction. */
  record(result: Settled): Promise<void>;
  list(
    game: string,
    board: ManifestBoard,
    o?: { day?: string; limit?: number; viewer?: string | null },
  ): Promise<Leaderboard>;
  overview(game: string, manifest: Manifest, viewer?: string | null): Promise<BoardOverview[]>;
  /** One player's current place on a board. */
  standing(
    game: string,
    board: ManifestBoard,
    player: string,
    day?: string,
  ): Promise<Standing | null>;
  /** One player's current place on each of these boards, in the same order. */
  standings(
    boards: readonly { game: string; board: ManifestBoard }[],
    player: string,
    day?: string,
  ): Promise<(Standing | null)[]>;
  sheet(
    game: string,
    board: ManifestBoard,
    viewer: string | null,
    review?: boolean,
  ): Promise<VoteSheet>;
  vote(
    game: string,
    board: ManifestBoard,
    voter: string,
    entry: string,
    value: number,
  ): Promise<void>;
  hide(
    game: string,
    board: ManifestBoard,
    player: string,
    hidden: boolean,
    day?: string,
    by?: string,
  ): Promise<void>;
  /** Runs inside the transaction that hides or restores a result. */
  onHide(fn: (e: HideEvent) => Promise<void>): void;
  /**
   * One stored result, named by its player or by a ballot entry's id.
   * `period` identifies the board's period across resets.
   */
  entry(
    game: string,
    board: ManifestBoard,
    o: { player?: string; entry?: string; day?: string },
  ): Promise<(Held & { period: string }) | null>;
  /** Takes all of a player's results off every board, or puts them back. */
  hidePlayer(player: string, hidden: boolean): Promise<void>;
  /** Hides or restores one entry of a vote board by its id. */
  hideEntry(
    game: string,
    board: ManifestBoard,
    entry: string,
    hidden: boolean,
    by?: string,
  ): Promise<void>;
  /** Starts a board over. Earlier results are kept but no longer shown. */
  reset(game: string, board: string): Promise<void>;
  /** Removes a player's results and votes everywhere. */
  forget(player: string): Promise<void>;
  /** The same in bounded batches, for when `forget` is too much for one transaction. */
  drain(player: string): Promise<void>;
  /** Names of rankings no one registered, for publish checks. */
  unknown(manifest: Manifest): string[];
}

export const BOARDS = serviceKey<Boards>('boards');

const SHEET = 30;
/** Reset boards whose epochs are kept in memory. Past this they are read each time. */
const EPOCHS = 5000;

type Epochs = Map<string, number>;
const epochKey = (game: string, board: string) => `${game}\n${board}`;

export function createBoards(app: App, now = () => Date.now()): Boards {
  const { store, rankings } = app;
  const hiders = listeners<[HideEvent]>({ strict: true });

  const ranking = (b: ManifestBoard): Ranking | undefined => rankings.get(b.ranking);
  // Every board's epoch. `null` when there are too many to hold.
  let epochs: Epochs | null | undefined;
  // Counts resets, so a read that overlapped one isn't kept.
  let resets = 0;
  let resetting = false;
  const load = async (games?: readonly string[]): Promise<Epochs> => {
    const rows = await store.all<{ game: string; board: string; epoch: number }>(
      games
        ? 'SELECT game, board, epoch FROM board_epochs WHERE game IN (?)'
        : `SELECT game, board, epoch FROM board_epochs LIMIT ${EPOCHS + 1}`,
      ...(games ? [games] : []),
    );
    return new Map(rows.map((r) => [epochKey(r.game, r.board), r.epoch]));
  };
  const epochsOf = async (games: readonly string[]): Promise<Epochs> => {
    if (resetting) {
      if (inTransaction(store)) return load(games);
      // The reset rolled back, or this read came before its commit, which clears the cache again.
      resetting = false;
    }
    if (epochs === undefined) {
      const seen = resets;
      const all = await load();
      if (seen !== resets) return load(games);
      epochs = all.size > EPOCHS ? null : all;
    }
    return epochs ?? load(games);
  };
  const refIn = (
    known: Epochs,
    game: string,
    board: ManifestBoard,
    day: string,
  ): BoardRef | null => {
    const period = periodKey(board.period, day);
    if (period === null) return null;
    const epoch = known.get(epochKey(game, board.id));
    return { game, board, period: epoch ? `${period}~${epoch}` : period };
  };
  const ref = async (
    game: string,
    board: ManifestBoard,
    day = platformDay(now()),
  ): Promise<BoardRef | null> =>
    periodKey(board.period, day) === null ? null : refIn(await epochsOf([game]), game, board, day);
  const need = async (game: string, board: ManifestBoard, day?: string) => {
    const r = await ref(game, board, day);
    if (!r || !ranking(board)) throw new HttpError(404, "This leaderboard isn't open right now");
    return r;
  };
  const ballot = (b: ManifestBoard) => {
    const r = ranking(b);
    if (b.kind !== 'votes' || !r || !isVoteRanking(r))
      throw new HttpError(400, "This leaderboard doesn't take votes");
    return r;
  };

  const named = async (rows: Ranked[]): Promise<Standing[]> => {
    const name = await namer(
      app,
      rows.filter((r) => !r.example).map((r) => r.player),
    );
    return rows.map((r) => ({ ...r, name: r.example ? (r.name ?? 'Example') : name(r.player) }));
  };
  const placed = async (r: BoardRef, player: string): Promise<Ranked | null> => {
    const rk = ranking(r.board);
    const row = rk?.standing
      ? await rk.standing(r, player)
      : (await rk?.list({ ...r, limit: 100, around: player }))?.find((x) => x.player === player);
    return row ?? null;
  };
  const place = async (r: BoardRef | null, player?: string | null): Promise<Standing | null> => {
    if (!r || !player) return null;
    const row = await placed(r, player);
    return row ? (await named([row]))[0] : null;
  };
  /** One read for each ranking. */
  const places = async (
    refs: readonly (BoardRef | null)[],
    player?: string | null,
  ): Promise<(Standing | null)[]> => {
    const rows: (Ranked | null)[] = refs.map(() => null);
    if (!player) return [];
    const groups = new Map<Ranking, number[]>();
    refs.forEach((r, i) => {
      const rk = r && ranking(r.board);
      if (rk) groups.set(rk, [...(groups.get(rk) ?? []), i]);
    });
    for (const [rk, at] of groups) {
      const asked = at.map((i) => refs[i]!);
      const got = rk.standings
        ? await rk.standings(asked, player)
        : await sequential.map(asked, (r) => placed(r, player));
      at.forEach((i, k) => {
        rows[i] = got[k] ?? null;
      });
    }
    const shown = rows.filter((r) => r !== null);
    const full = shown.length ? await named(shown) : [];
    let k = 0;
    return rows.map((r) => (r ? full[k++] : null));
  };
  const total = async (r: BoardRef | null, shown?: Ranked[]) => {
    if (!r) return 0;
    const rk = ranking(r.board);
    return (await rk?.count?.(r)) ?? (shown ?? (await rk?.list({ ...r, limit: 100 })) ?? []).length;
  };
  // Any instant inside `day` works for finding its period's end.
  const ends = (b: ManifestBoard, day?: string) =>
    periodEnd(b.period, day ? Date.parse(`${day}T00:00:00Z`) : now());

  return {
    async record({ manifest, day, entries, ...rest }) {
      let known: Epochs | undefined;
      for (const board of manifest.boards) {
        const mine = entries.filter(
          (e) => e.board === board.id && (e.kind === 'votes') === (board.kind === 'votes'),
        );
        if (!mine.length) continue;
        known ??= await epochsOf([rest.game]);
        const r = refIn(known, rest.game, board, day);
        if (r) await ranking(board)?.apply({ ...rest, ...r, entries: mine });
      }
    },

    async list(game, board, { day, limit = 10, viewer } = {}) {
      const r = await ref(game, board, day);
      const skip = await blockedBy(app, viewer);
      let rows = r
        ? ((await ranking(board)?.list({ ...r, limit, around: viewer ?? undefined })) ?? [])
        : [];
      const shown = rows;
      if (r && skip.size && rows.some((x) => skip.has(x.player))) {
        // Ask for more, so blocked players don't leave the list short.
        const more = await ranking(board)!.list({
          ...r,
          limit: limit + skip.size,
          around: viewer ?? undefined,
        });
        const kept = more.filter((x) => !skip.has(x.player));
        const top = kept.slice(0, limit);
        const rest = kept.slice(limit);
        const at = rest.findIndex((x) => x.player === viewer);
        rows = at < 0 ? top : [...top, ...rest.slice(Math.max(0, at - 2), Math.max(0, at - 2) + 5)];
      }
      return {
        board,
        period: periodKey(board.period, day ?? platformDay(now())),
        endsAt: r ? ends(board, day) : null,
        total: await total(r, shown),
        rows: await named(rows),
        me: await place(r, viewer),
      };
    },

    async overview(game, manifest, viewer) {
      if (!manifest.boards.length) return [];
      const day = platformDay(now());
      const known = await epochsOf([game]);
      const refs = manifest.boards.map((b) => refIn(known, game, b, day));
      const me = await places(refs, viewer);
      return sequential.map(manifest.boards, async (board, i) => ({
        board,
        total: await total(refs[i]),
        me: me[i] ?? null,
      }));
    },

    standing: async (game, board, player, day) => place(await ref(game, board, day), player),

    async standings(boards, player, day = platformDay(now())) {
      if (!boards.length) return [];
      const known = await epochsOf([...new Set(boards.map((b) => b.game))]);
      return places(
        boards.map((b) => refIn(known, b.game, b.board, day)),
        player,
      );
    },

    async sheet(game, board, viewer, review) {
      const v = ballot(board);
      const r = await ref(game, board);
      if (!r) return { board, endsAt: null, open: false, left: 0, own: null, entries: [] };
      return {
        board,
        endsAt: ends(board),
        open: true,
        ...(await v.ballot(r, viewer, SHEET, review, await blockedBy(app, viewer))),
      };
    },

    vote: async (game, board, voter, entry, value) =>
      ballot(board).vote(await need(game, board), voter, entry, value),

    async hide(game, board, player, hidden, day = platformDay(now()), by) {
      await store.tx(async () => {
        const r = await need(game, board, day);
        const rk = ranking(board);
        if (!rk || !(await rk.hide?.(r, player, hidden)))
          throw new HttpError(404, 'That result is gone');
        if (!hiders.size) return;
        const example = (await rk.find?.(r, player))?.example;
        await hiders.tell({
          game,
          board,
          player,
          day,
          period: r.period,
          hidden,
          by: by ?? null,
          ...(example ? { example } : {}),
        });
      });
    },
    onHide: (fn) => void hiders.add(fn),

    async entry(game, board, { player, entry, day }) {
      const r = await ref(game, board, day);
      const rk = ranking(board);
      if (!r || !rk?.find) return null;
      const who =
        entry !== undefined ? (isVoteRanking(rk) ? await rk.owner?.(r, entry) : null) : player;
      const held = who ? await rk.find(r, who) : null;
      return held && { ...held, period: r.period };
    },

    async hidePlayer(player, hidden) {
      await store.run(
        hidden
          ? 'INSERT INTO board_hidden (player) VALUES (?) ON CONFLICT DO NOTHING'
          : 'DELETE FROM board_hidden WHERE player = ?',
        player,
      );
    },

    async hideEntry(game, board, entry, hidden, by) {
      const player = await ballot(board).owner?.(await need(game, board), entry);
      if (!player) throw new HttpError(404, 'That result is gone');
      await this.hide(game, board, player, hidden, undefined, by);
    },

    async reset(game, board) {
      await store.tx(async () => {
        await store.run(
          `INSERT INTO board_epochs (game, board, epoch) VALUES (?, ?, 1)
           ON CONFLICT (game, board) DO UPDATE SET epoch = board_epochs.epoch + 1`,
          game,
          board,
        );
        // Until this commits, reads inside transactions go to the store and see this reset.
        resets++;
        resetting = true;
        epochs = undefined;
        store.afterCommit(() => {
          resets++;
          resetting = false;
          epochs = undefined;
        });
      });
    },

    async forget(player) {
      await store.tx(async () => {
        for (const r of rankings.values()) await r.forget?.(player);
        await store.run('DELETE FROM board_hidden WHERE player = ?', player);
      });
    },

    async drain(player) {
      for (const r of rankings.values()) await (r.drain ?? r.forget)?.call(r, player);
      await store.run('DELETE FROM board_hidden WHERE player = ?', player);
    },

    unknown: (m) => m.boards.filter((b) => !ranking(b)).map((b) => b.ranking),
  };
}
