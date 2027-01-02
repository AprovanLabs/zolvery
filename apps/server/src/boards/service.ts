import {
  type BoardOverview,
  dayOfPeriod,
  dealtRound,
  type EntrySheet,
  GALLERY,
  isJudged,
  type Leaderboard,
  lastRound,
  openRounds,
  type Round,
  type RoundInfo,
  roundNow,
  roundOf,
  type Standing,
  type VoteSheet,
} from 'zolvery/platform';
import {
  type Manifest,
  type ManifestBoard,
  periodEnd,
  periodKey,
  platformDay,
  type VoteManifest,
} from 'zolvery/runtime';
import { type App, blockedBy, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import {
  type Ballot,
  type BallotEntry,
  type BoardRef,
  type DealtEntry,
  type Finished,
  type Held,
  isJudgedRanking,
  isVoteRanking,
  type JudgedRanking,
  type Ranked,
  type Ranking,
} from '../core/ranking';
import * as sequential from '../core/seq';
import { listeners, lookups, namer } from '../core/shared';
import { inBatches, inTransaction, isStoreError } from '../core/store';
import { createOversight, type Oversight } from './oversight';
import { createEntryScreening, type EntryScreening } from './screening';
import { createSharing, type Sharing } from './sharing';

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
  /** Set when no moderator decided: reports hold the entry, or its author withdrew it. */
  cause?: 'held' | 'withdrawn';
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
   * `period` identifies the board's period across resets. On judged boards an
   * id finds its entry in any round, and `day` says which.
   */
  entry(
    game: string,
    board: ManifestBoard,
    o: { player?: string; entry?: string; day?: string },
  ): Promise<(Held & { period: string; day?: string }) | null>;
  /**
   * Takes all of a player's results off every board, or puts them back. Hiding
   * also removes their votes in open rounds for good.
   */
  hidePlayer(player: string, hidden: boolean): Promise<void>;
  /** Hides or restores one entry of a vote board by its id. */
  hideEntry(
    game: string,
    board: ManifestBoard,
    entry: string,
    hidden: boolean,
    by?: string,
  ): Promise<void>;
  /** How others answered a split entry `voter` answered. */
  answered(
    game: string,
    board: ManifestBoard,
    voter: string,
    entry: string,
  ): Promise<BallotEntry | null>;
  /** Entries to deal into a match `player` starts on `day`. */
  deal(game: string, board: VoteManifest, player: string, day: string): Promise<DealtEntry[]>;
  /** Whether `player` already entered the round of `day`. */
  entered(game: string, board: VoteManifest, player: string, day: string): Promise<boolean>;
  /** Entries of judged boards outside their round. */
  sharing: Sharing;
  /** Reports, withdrawal, and review of judged entries. */
  oversight: Oversight;
  /** Checking entries before others see them. */
  screening: EntryScreening;
  /** Every entry of one round of a judged board, for moderators. */
  inspect(game: string, board: ManifestBoard, day?: string): Promise<EntrySheet>;
  /** Stops new entries and judging in a game, or lets them go on. */
  pause(game: string, paused: boolean): Promise<void>;
  paused(game: string): Promise<boolean>;
  /** Drops what closed rounds no longer need. */
  sweep(): Promise<void>;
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
/** A row of `board_epochs` under this board pauses a game. No board id starts with `~`. */
const PAUSED = '~paused';
const pausedIn = (known: Epochs, game: string) => known.has(epochKey(game, PAUSED));

export function createBoards(app: App, now = () => Date.now()): Boards {
  const { store, rankings } = app;
  const hiders = listeners<[HideEvent]>({ strict: true });

  const ranking = (b: ManifestBoard): Ranking | undefined => rankings.get(b.ranking);
  // Every board's epoch under one key. `null` when there are too many to hold.
  const epochs = lookups<Epochs | null>(store, 1);
  const load = async (games?: readonly string[]): Promise<Epochs> => {
    const rows = await store.all<{ game: string; board: string; epoch: number }>(
      games
        ? 'SELECT game, board, epoch FROM board_epochs WHERE game IN (?)'
        : `SELECT game, board, epoch FROM board_epochs LIMIT ${EPOCHS + 1}`,
      ...(games ? [games] : []),
    );
    return new Map(rows.map((r) => [epochKey(r.game, r.board), r.epoch]));
  };
  const epochsOf = async (games: readonly string[]): Promise<Epochs> =>
    (inTransaction(store)
      ? null
      : await epochs.get('all', async () => {
          const all = await load();
          return all.size > EPOCHS ? null : all;
        })) ?? load(games);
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
  const paused = async (game: string) => pausedIn(await epochsOf([game]), game);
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
  /** Whether results of this period are still sealed. */
  const sealedIn = (r: BoardRef) =>
    isJudged(r.board) && (roundOf(r.board, dayOfPeriod(r.period))?.closes ?? 0) > now();
  /** The day a board shows when none is asked for. */
  const usual = (b: ManifestBoard) =>
    isJudged(b) ? (lastRound(b, now())?.day ?? platformDay(now())) : platformDay(now());

  const placed = async (r: BoardRef, player: string): Promise<Ranked | null> => {
    if (sealedIn(r)) return null;
    if (isJudged(r.board) && r.board.deal) await settled(r.board);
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
      const rk = r && !sealedIn(r) && ranking(r.board);
      if (rk) groups.set(rk, [...(groups.get(rk) ?? []), i]);
    });
    for (const [rk, at] of groups) {
      if (isJudgedRanking(rk) && at.some((i) => isJudged(refs[i]!.board))) await rk.settle();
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
    if (!r || sealedIn(r)) return 0;
    if (isJudged(r.board) && r.board.deal) await settled(r.board);
    const rk = ranking(r.board);
    return (await rk?.count?.(r)) ?? (shown ?? (await rk?.list({ ...r, limit: 100 })) ?? []).length;
  };
  // Any instant inside `day` works for finding its period's end.
  const ends = (b: ManifestBoard, day?: string) =>
    periodEnd(b.period, day ? Date.parse(`${day}T00:00:00Z`) : now());

  const judge = (b: ManifestBoard): JudgedRanking | null => {
    const rk = ranking(b);
    return isJudged(b) && isJudgedRanking(rk) ? rk : null;
  };
  /** The ranking of a judged board, with every judgment counted. */
  const settled = async (b: ManifestBoard) => {
    const rk = judge(b);
    if (rk && (b as VoteManifest).deal) await rk.settle();
    return rk;
  };
  const info = async (r: BoardRef, round: Round): Promise<RoundInfo> => {
    const prompt = await judge(r.board)?.prompt(r);
    return {
      ...round,
      ...(prompt == null ? {} : { prompt }),
      ...(round.closes > now() ? { sealed: true as const } : {}),
    };
  };
  /** The round an entry of a judged board is in, unless a reset left it behind. */
  const locate = async (game: string, board: ManifestBoard, entry: string) => {
    const period = await judge(board)?.periodOf(game, board.id, entry);
    const round = period ? roundOf(board as VoteManifest, dayOfPeriod(period)) : null;
    const r = round && (await ref(game, board, round.day));
    return r && round && r.period === period ? { r, round } : null;
  };

  async function results(
    game: string,
    board: VoteManifest,
    rk: JudgedRanking,
    { day, limit = 10, viewer }: { day?: string; limit?: number; viewer?: string | null },
  ): Promise<Leaderboard> {
    const on = day ?? usual(board);
    const round = roundOf(board, on);
    const r = round && (await ref(game, board, on));
    if (!round || !r) return { board, period: null, endsAt: null, total: 0, rows: [], me: null };
    const about = await info(r, round);
    const base = { board, period: periodKey(board.period, on), endsAt: round.ends };
    if (about.sealed) return { ...base, total: 0, rows: [], me: null, round: about };
    const { small, top } = BUDGET.judging;
    const count = await total(r);
    const skip = await blockedBy(app, viewer, true);
    const keep = async (read: (n: number) => Promise<Ranked[]>, n: number) => {
      const some = await read(n + skip.size);
      const ids = (list: Ranked[]) => list.flatMap((x) => x.id ?? []);
      let apart = viewer ? await sharing.reported(viewer, ids(some)) : new Set<string>();
      let all = some;
      if (apart.size) {
        all = await read(n + skip.size + apart.size);
        apart = await sharing.reported(viewer!, ids(all));
      }
      return all.filter((x) => !skip.has(x.player) && !apart.has(x.id ?? '')).slice(0, n);
    };
    const few = count < small;
    const n = Math.min(limit, few ? small : top);
    const rows = await keep((k) => rk.list({ ...r, limit: k }), n);
    const room = Math.min(limit, small) - rows.length;
    let rest =
      few && room > 0
        ? await keep((k) => rk.rest(r, k, viewer ?? undefined), room)
        : few && viewer && !rows.some((x) => x.player === viewer)
          ? (await rk.rest(r, 1, viewer)).filter((x) => x.player === viewer)
          : [];
    const shown = rows.length + rest.length;
    const gap = Math.min(limit, GALLERY) - shown;
    if (count < GALLERY && shown && gap > 0)
      rest = [...rest, ...(await keep((k) => rk.rest(r, k, '', true), gap))];
    const me = await place(r, viewer);
    const mine = me?.id ?? (viewer ? rest.find((x) => x.player === viewer)?.id : undefined);
    return {
      ...base,
      total: count,
      rows: await named(rows),
      me,
      ...(mine ? { ownLink: await sharing.linkOf(mine) } : {}),
      round: { ...about, ...(rest.length ? { rest: await named(rest) } : {}) },
    };
  }

  async function judging(
    game: string,
    board: VoteManifest,
    rk: JudgedRanking,
    viewer: string | null,
    review = false,
  ): Promise<VoteSheet> {
    const t = now();
    const known = await epochsOf([game]);
    const at = (round: Round) => refIn(known, game, board, round.day)!;
    const taking = roundOf(board, platformDay(t));
    const skip = await blockedBy(app, viewer, true);
    const stopped = pausedIn(known, game);
    let round: Round | null = null;
    let got: Ballot | null = null;

    if (board.votes.style === 'play') {
      round = dealtRound(board, platformDay(t)) ?? lastRound(board, t);
      if (round) got = await rk.mine(at(round), viewer, skip);
    } else {
      const open = openRounds(board, t);
      const latest = open.at(-1);
      const current = latest && taking && latest.day === taking.day ? latest : null;
      // Whether today's round is shut to this viewer.
      let shut = !current;
      if (current && viewer && open.length > 1 && board.votes.entrantsOnly && !review) {
        const m = await rk.mine(at(current), viewer);
        shut = m.own === null && !m.ownHidden;
      }
      for (const o of open) {
        const past = o.ends <= t;
        if (!viewer || stopped) break;
        got = await rk.deal(at(o), viewer, {
          anyone: past || review,
          skip,
          needy: past && !shut,
        });
        if (got && (o === latest || got.entries.length)) {
          round = o;
          break;
        }
        got = null;
      }
      if (!round) {
        round = latest ?? taking ?? roundNow(board, t);
        if (round) {
          got = await rk.mine(at(round), viewer);
          if (!viewer && latest && board.votes.entrantsOnly && latest.ends > t)
            got = { ...got, locked: true };
        }
      }
    }
    const halt = stopped ? { paused: true as const } : {};
    if (!round || !got)
      return { board, endsAt: null, open: false, left: 0, own: null, entries: [], ...halt };

    let ownRound: RoundInfo | undefined;
    if (taking && viewer && taking.day !== round.day) {
      const { entries: _, left: __, ...mine } = await rk.mine(at(taking), viewer);
      if (mine.own !== null || mine.ownHidden) {
        got = { entries: got.entries, left: got.left, ...mine };
        ownRound = await info(at(taking), taking);
      }
    }
    const about = await info(at(round), round);
    return {
      board,
      endsAt: round.closes,
      open: !stopped && round.opens <= t && t < round.closes,
      ...got,
      ...halt,
      round: about,
      ...(ownRound ? { ownRound } : {}),
    };
  }

  const sharing = createSharing(app, { now, ref, judge: settled, info, placed, total, paused });
  const oversight = createOversight(app, {
    now,
    taken: async ({ game, board: id, period, player }, cause) => {
      if (!hiders.size) return;
      const board = (await app.catalog.get(game))?.manifest.boards.find((b) => b.id === id);
      if (!board) return;
      const day = dayOfPeriod(period);
      await hiders.tell({ game, board, player, day, period, hidden: true, by: null, cause });
    },
  });

  const hide = async (r: BoardRef, player: string, hidden: boolean, day: string, by?: string) => {
    const { game, board } = r;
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
  };
  const screening = createEntryScreening(app, {
    now,
    clear: oversight.clear,
    hide,
    changed: sharing.refresh,
    async takes(game, board, day) {
      if (isJudged(board))
        return (roundOf(board, day)?.closes ?? 0) > now() && !(await paused(game));
      return periodKey(board.period, day) !== null;
    },
  });

  /** Removes a hidden player's votes from rounds still open. */
  const retract = async (player: string) => {
    const { retract: size, retractMs } = BUDGET.judging;
    const t = now();
    const games = new Map((await app.catalog.list()).map((g) => [g.slug, g.manifest]));
    const open = (game: string, id: string, period: string) => {
      const board = games.get(game)?.boards.find((b) => b.id === id);
      return isJudged(board) && sealedIn({ game, board, period });
    };
    for (const rk of rankings.values()) {
      if (!isJudgedRanking(rk)) continue;
      const some = (n: number) => rk.retract(player, t - retractMs, n, open);
      if ((await some(size)) === size) store.afterCommit(() => inBatches(store, some, { size }));
    }
  };

  return {
    sharing,
    oversight,
    screening,
    paused,

    async pause(game, on) {
      await store.tx(async () => {
        await store.run(
          on
            ? 'INSERT INTO board_epochs (game, board, epoch) VALUES (?, ?, 1) ON CONFLICT DO NOTHING'
            : 'DELETE FROM board_epochs WHERE game = ? AND board = ?',
          game,
          PAUSED,
        );
        epochs.drop('all');
      });
    },

    async inspect(game, board, day) {
      const rk = await settled(board);
      if (!rk || !isJudged(board)) throw new HttpError(404, "We couldn't find that leaderboard");
      const round = day ? roundOf(board, day) : roundNow(board, now());
      const r = round && (await ref(game, board, round.day));
      if (!round || !r) throw new HttpError(404, "This leaderboard isn't open then");
      const prompt = await rk.prompt(r);
      return {
        day: round.day,
        ...(prompt == null ? {} : { prompt }),
        ...(await oversight.sheet(r)),
      };
    },

    async record({ manifest, day, entries, ...rest }) {
      let known: Epochs | undefined;
      for (const board of manifest.boards) {
        const mine = entries.filter(
          (e) => e.board === board.id && (e.kind === 'votes') === (board.kind === 'votes'),
        );
        if (!mine.length) continue;
        known ??= await epochsOf([rest.game]);
        const r = refIn(known, rest.game, board, day);
        const rk = judge(board);
        if (rk && isJudged(board)) {
          if (pausedIn(known, rest.game)) continue;
          const from = board.deal ? dealtRound(board, day) : null;
          const round = roundOf(board, day);
          const dealtFrom =
            from && now() < from.closes
              ? refIn(known, rest.game, board, from.day)!.period
              : undefined;
          const open = !!round && now() < round.closes;
          const kept = open
            ? await screening.guard(rest.game, board, mine)
            : mine.map((e) => (e.kind === 'votes' ? { ...e, entry: null } : e));
          if (r && (open || dealtFrom)) await rk.apply({ ...rest, ...r, entries: kept, dealtFrom });
          continue;
        }
        if (r)
          await ranking(board)?.apply({
            ...rest,
            ...r,
            entries: await screening.guard(rest.game, board, mine),
          });
      }
    },

    async list(game, board, { day, limit = 10, viewer } = {}) {
      const rk = await settled(board);
      if (rk && isJudged(board)) return results(game, board, rk, { day, limit, viewer });
      const r = await ref(game, board, day);
      const skip = await blockedBy(app, viewer, true);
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
      const refs = manifest.boards.map((b) => refIn(known, game, b, isJudged(b) ? usual(b) : day));
      const me = await places(refs, viewer);
      return sequential.map(manifest.boards, async (board, i) => ({
        board,
        total: await total(refs[i]),
        me: me[i] ?? null,
        ...(isJudged(board) && pausedIn(known, game) ? { paused: true as const } : {}),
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
      const rk = await settled(board);
      if (rk && isJudged(board)) return judging(game, board, rk, viewer, review);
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

    async vote(game, board, voter, entry, value) {
      const rk = judge(board);
      if (!rk) return ballot(board).vote(await need(game, board), voter, entry, value);
      if ((board as VoteManifest).votes.style === 'play')
        throw new HttpError(400, 'These entries are judged by playing them');
      const found = await locate(game, board, entry);
      if (!found) throw new HttpError(404, 'That entry is gone');
      if (now() >= found.round.closes) throw new HttpError(409, 'Voting has closed');
      if (await paused(game)) throw new HttpError(409, 'Voting in this game is paused');
      await rk.vote(found.r, voter, entry, value);
    },

    async answered(game, board, voter, entry) {
      if (!isJudged(board) || board.votes.style !== 'split') return null;
      const found = await locate(game, board, entry);
      return found && judge(board)!.answered(found.r, voter, entry);
    },

    async deal(game, board, player, day) {
      const rk = await settled(board);
      const round = rk && board.deal ? dealtRound(board, day) : null;
      if (!rk || !round || now() >= round.closes) return [];
      const known = await epochsOf([game]);
      if (pausedIn(known, game)) return [];
      const r = refIn(known, game, board, round.day);
      return r ? rk.choose(r, player, await blockedBy(app, player, true)) : [];
    },

    async entered(game, board, player, day) {
      const rk = judge(board);
      const r = rk && (await ref(game, board, day));
      return !!r && rk.entered(r, player);
    },

    async sweep() {
      for (const rk of rankings.values()) if (isJudgedRanking(rk)) await rk.sweep(now());
      await screening.sweep();
    },

    async hide(game, board, player, hidden, day = platformDay(now()), by) {
      await store.tx(async () => {
        await hide(await need(game, board, day), player, hidden, day, by);
      });
    },
    onHide: (fn) => void hiders.add(fn),

    async entry(game, board, { player, entry, day }) {
      if (entry !== undefined && judge(board)) {
        const found = await locate(game, board, entry);
        if (!found) return null;
        const rk = judge(board)!;
        const who = await rk.owner?.(found.r, entry);
        const held = who ? await rk.find!(found.r, who) : null;
        return held && { ...held, period: found.r.period, day: found.round.day };
      }
      const r = await ref(game, board, day);
      const rk = ranking(board);
      if (!r || !rk?.find) return null;
      const who =
        entry !== undefined ? (isVoteRanking(rk) ? await rk.owner?.(r, entry) : null) : player;
      const held = who ? await rk.find(r, who) : null;
      return held && { ...held, period: r.period };
    },

    async hidePlayer(player, hidden) {
      if (hidden) await store.tx(() => retract(player));
      await store.run(
        hidden
          ? 'INSERT INTO board_hidden (player) VALUES (?) ON CONFLICT DO NOTHING'
          : 'DELETE FROM board_hidden WHERE player = ?',
        player,
      );
    },

    async hideEntry(game, board, entry, hidden, by) {
      const found = await locate(game, board, entry);
      if (found) {
        const who = await judge(board)!.owner?.(found.r, entry);
        if (who) return this.hide(game, board, who, hidden, found.round.day, by);
      }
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
        epochs.drop('all');
      });
    },

    async forget(player) {
      await store.tx(async () => {
        for (const r of rankings.values()) await r.forget?.(player);
        await store.run('DELETE FROM board_hidden WHERE player = ?', player);
      });
    },

    async drain(player) {
      for (const [name, r] of rankings) {
        if (r.drain) await r.drain(player);
        else
          try {
            await r.forget?.(player);
          } catch (e) {
            if (isStoreError(e, 'limit'))
              console.error(`Ranking "${name}" holds too much for one player and has no drain()`);
            throw e;
          }
      }
      await store.run('DELETE FROM board_hidden WHERE player = ?', player);
    },

    unknown: (m) => m.boards.filter((b) => !ranking(b)).map((b) => b.ranking),
  };
}
