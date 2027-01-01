// Entries of judged boards outside their round: shared links, showcases, and
// challenges. What happens here never changes a ranking.
import {
  challengeBoard,
  dayOfPeriod,
  isJudged,
  lastRound,
  previewOf,
  type ReviewedEntry,
  type Round,
  type RoundInfo,
  readEntryLink,
  roundBefore,
  roundOf,
  type SharedEntry,
  type ShownEntry,
  sealed,
  sharedStanding,
} from 'zolvery/platform';
import type { Json, Manifest, VoteManifest } from 'zolvery/runtime';
import { type App, blockedBy } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { BoardRef, DealtEntry, JudgedRanking, Ranked } from '../core/ranking';
import { cache, namer } from '../core/shared';
import { REVIEW_COLS, type ReviewRow, reviewed } from './oversight';
import { authorLink, KEPT_AWAY, REVIEWER, type Reaction, reactions, unreported } from './reactions';
import { key, SHOWN, WHERE } from './standings';

const L = BUDGET.sharing;
const OPEN = `e.hidden = 0 AND e.house = 0 AND e.${SHOWN}`;
/** A moderator's decision on whether a showcase may show `e`. */
const REVIEW = `SELECT q.value FROM board_reactions q WHERE q.entry = e.id AND q.who = '${REVIEWER}' AND q.kind = 'review'`;
const APPROVED = `EXISTS (${REVIEW} AND q.value = 1)`;
const COLS = 'e.id, e.game, e.board, e.period, e.player, e.entry, e.votes, e.total, e.share_key';

interface Row {
  id: string;
  game: string;
  board: string;
  period: string;
  player: string;
  entry: string;
  votes: number;
  total: number;
  share_key: string | null;
  grp?: string;
  secret?: string | null;
}

type Known = Partial<Record<Reaction | 'vote', number>>;

/** Who looks at shared entries. */
export interface Viewer {
  id: string | null;
  /** Which of these entries of `game` the viewer has played on their own. */
  played?(game: string, ids: string[]): Promise<ReadonlySet<string>>;
}

/** An entry a link opens, before anything is shown of it. */
export interface Opened {
  id: string;
  game: string;
  board: VoteManifest;
  author: string;
  /** True when the link is the one its author shares. */
  keyed: boolean;
  sealed: boolean;
  /** Whether the entry can be played on its own. */
  playable: boolean;
}

export interface Sharing {
  /** The entry `link` opens for `viewer`, or null. */
  open(link: unknown, viewer: string | null): Promise<Opened | null>;
  show(o: Opened, viewer: Viewer): Promise<SharedEntry>;
  like(o: Opened, who: string, on: boolean): Promise<void>;
  /** Answers a split entry outside its round. The first answer stands. */
  answer(o: Opened, who: string, value: unknown): Promise<void>;
  /** Remembers that `who` arrived through the authors' own links. */
  arrived(game: string, who: string, links: unknown): Promise<void>;
  /** What a match that plays only this entry is dealt. Callers check who may play it. */
  challenge(game: string, id: string): Promise<{ day: string; dealt: DealtEntry } | null>;
  /** The best entries of a board's recent finished rounds that a moderator approved. */
  showcase(
    game: string,
    manifest: Manifest,
    board: VoteManifest,
    viewer: Viewer,
  ): Promise<ShownEntry[]>;
  /** Top entries of every showcase that wait for a moderator, newest first. */
  waiting(): Promise<ReviewedEntry[]>;
  /** Forgets which entries showcases chose, after a review. */
  refresh(): void;
  /** Ids among `ids` that `who` reported. */
  reported(who: string, ids: readonly string[]): Promise<ReadonlySet<string>>;
  /** The link the author of entry `id` shares. */
  linkOf(id: string): Promise<string>;
  /** The id of `player`'s entry in the round of `day`, hidden or not. */
  idOf(game: string, board: VoteManifest, player: string, day: string): Promise<string | null>;
  merge(from: string, to: string): Promise<void>;
}

interface Held extends Opened {
  row: Row;
  r: BoardRef;
  round: Round;
}

export function createSharing(
  app: App,
  {
    now,
    ref,
    judge,
    info,
    placed,
    total,
    paused,
  }: {
    now: () => number;
    ref: (game: string, board: VoteManifest, day: string) => Promise<BoardRef | null>;
    judge: (board: VoteManifest) => Promise<JudgedRanking | null>;
    info: (r: BoardRef, round: Round) => Promise<RoundInfo>;
    placed: (r: BoardRef, player: string) => Promise<Ranked | null>;
    total: (r: BoardRef) => Promise<number>;
    paused: (game: string) => Promise<boolean>;
  },
): Sharing {
  const { store } = app;
  const reacted = reactions(store, now);
  // The ids of each board's best recent entries. Rows are read again each time.
  const best = cache<string, { until: number; ids: string[] }>(L.cached);
  /** The periods of a board's recent finished rounds, newest first. */
  const recent = async (game: string, board: VoteManifest) => {
    const periods: string[] = [];
    for (
      let r = lastRound(board, now());
      r && periods.length < L.rounds;
      r = roundBefore(board, r)
    ) {
      const at = await ref(game, board, r.day);
      if (at) periods.push(at.period);
    }
    return periods;
  };
  /** The best `each` entries of every round, the best of each round first and newest first. */
  const top = <T>(
    game: string,
    board: VoteManifest,
    periods: string[],
    o: { cols: string; among?: string; only?: string; each: number; limit: number },
  ) =>
    store.all<T>(
      `SELECT * FROM (
         SELECT ${o.cols}, row_number() OVER (PARTITION BY e.period
           ORDER BY e.rank_score, e.rank_tie, e.at, e.player) AS place
         FROM board_entries e
         WHERE e.game = ? AND e.board = ? AND e.period IN (?) AND ${OPEN} AND e.votes >= ?${o.among ?? ''}) b
       WHERE place <= ?${o.only ?? ''} ORDER BY place, period DESC LIMIT ?`,
      game,
      board.id,
      periods,
      board.votes.minimum,
      o.each,
      o.limit,
    );
  const bestOf = async (game: string, board: VoteManifest, most: number) => {
    const periods = await recent(game, board);
    if (!periods.length) return [];
    const k = [game, board.id, periods[0], most].join(' ');
    const had = best.get(k);
    if (had && had.until > now()) return had.ids;
    const rows = await top<{ id: string }>(game, board, periods, {
      cols: 'e.id, e.period',
      among: ` AND ${APPROVED}`,
      each: most + 1,
      limit: most + L.spare,
    });
    const ids = rows.map((x) => x.id);
    if (ids.length) best.set(k, { until: now() + L.cacheMs, ids });
    return ids;
  };

  /** What `who` made of these entries, in their round or after it. */
  const known = async (who: string | null, ids: string[]) => {
    const out = new Map<string, Known>();
    if (!who || !ids.length) return out;
    const rows = await store.all<{ entry: string; kind: Reaction | 'vote'; value: number }>(
      `SELECT entry, kind, value FROM board_reactions WHERE who = ? AND entry IN (?)
       UNION ALL SELECT entry, 'vote' AS kind, value FROM board_votes WHERE voter = ? AND entry IN (?)`,
      who,
      ids,
      who,
      ids,
    );
    for (const r of rows) out.set(r.entry, { ...out.get(r.entry), [r.kind]: r.value });
    return out;
  };

  const shape = (
    row: Row,
    board: VoteManifest,
    o: {
      name: string;
      who: string | null;
      link: string;
      sealed: boolean;
      playable: boolean;
      played: boolean;
      did?: Known;

      /** Whether others may hear how it was judged. */
      told: boolean;
    },
  ): ShownEntry => {
    const whole: Json = JSON.parse(row.entry);
    const own = row.player === o.who;
    const style = board.votes.style;
    const did = o.did ?? {};
    const mine = style === 'split' ? (did.vote ?? did.answer ?? null) : (did.vote ?? null);
    const played = o.playable && (o.played || mine !== null);
    const took = style === 'split' ? mine !== null : played;
    const waits = !own && !took && (style === 'split' || o.playable);
    const entry = waits ? previewOf(whole) : o.sealed ? sealed(whole) : whole;
    // Whoever answers a split entry hears how others did, as on a ballot.
    const told =
      row.votes > 0 && !waits && (o.sealed ? style === 'split' && took : own || took || o.told);
    return {
      id: row.id,
      link: o.link,
      entry,
      player: row.player,
      name: o.name,
      day: dayOfPeriod(row.period),
      ...(told ? { votes: row.votes, sum: row.total } : {}),
      mine,
      ...(o.playable && !own ? { playable: true as const } : {}),
      ...(played && !own ? { played: true as const } : {}),
      ...(did.like ? { liked: true as const } : {}),
    };
  };

  return {
    async open(link, viewer) {
      const read = readEntryLink(link);
      if (!read) return null;
      const apart = viewer ? unreported(viewer) : { sql: '', args: [] };
      const find = () =>
        store.get<Row>(
          `SELECT ${COLS} FROM board_entries e WHERE e.id = ? AND ${OPEN}${apart.sql}`,
          read.id,
          ...apart.args,
        );
      let row = await find();
      if (!row) return null;
      const game = await app.catalog.get(row.game);
      const board = game?.manifest.boards.find((b) => b.id === row!.board);
      if (!game || !isJudged(board)) return null;
      const round = roundOf(board, dayOfPeriod(row.period));
      const r = round && (await ref(row.game, board, round.day));
      if (!round || !r || r.period !== row.period) return null;
      const keyed = !!read.key && read.key === row.share_key;
      const shut = round.closes > now();
      if (shut && !keyed && row.player !== viewer) return null;
      if ((await blockedBy(app, viewer, true)).has(row.player)) return null;
      // A pause keeps entries of open rounds with their authors.
      if (shut && row.player !== viewer && (await paused(row.game))) return null;
      if (board.deal && !shut) {
        if (!(await judge(board))) return null;
        row = (await find()) ?? row;
      }
      const held: Held = {
        id: row.id,
        game: row.game,
        board,
        author: row.player,
        keyed,
        sealed: shut,
        playable: challengeBoard(game.manifest)?.id === board.id,
        row,
        r,
        round,
      };
      return held;
    },

    async show(o, viewer) {
      const { row, r, round, board } = o as Held;
      const own = row.player === viewer.id;
      const did = (await known(viewer.id, [row.id])).get(row.id);
      const played =
        o.playable && !own && viewer.id && did?.vote === undefined
          ? !!(await viewer.played?.(row.game, [row.id]))?.has(row.id)
          : false;
      const at = o.sealed ? null : await placed(r, row.player);
      const count = at ? await total(r) : 0;
      const place =
        at && sharedStanding(at.rank, count) ? { rank: at.rank, total: count } : undefined;
      const { small, top } = BUDGET.judging;
      // Low places in a large round stay with their author.
      const listed = !!at && (count < small || at.rank <= top);
      const name = await namer(app, [row.player]);
      return {
        ...shape(row, board, {
          name: name(row.player),
          who: viewer.id,
          link: own || o.sealed ? authorLink(row) : row.id,
          sealed: o.sealed,
          playable: o.playable,
          played,
          did,
          told: listed,
        }),
        game: row.game,
        board,
        round: await info(r, round),
        ...(own ? { own: true as const, likes: await reacted.count(row.id, 'like') } : {}),
        ...(place ? { place } : {}),
      };
    },

    async like(o, who, on) {
      if (!on) return reacted.drop(o.id, who, 'like');
      await store.tx(async () => {
        await store.guard(`likes:${o.id}`);
        if ((await reacted.count(o.id, 'like')) < L.likes) await reacted.put(o.id, who, 'like');
      });
    },

    async answer(o, who, value) {
      if (o.board.votes.style !== 'split') throw new HttpError(400, "This entry can't be answered");
      if (value !== 0 && value !== 1) throw new HttpError(400, 'Choose one of the two');
      const did = (await known(who, [o.id])).get(o.id);
      if (did?.vote === undefined) await reacted.put(o.id, who, 'answer', value);
    },

    arrived: reacted.arrived,

    async challenge(game, id) {
      const row = await store.get<Row>(
        `SELECT ${COLS}, e.grp, e.secret FROM board_entries e
         WHERE e.id = ? AND e.game = ? AND ${OPEN}`,
        id,
        game,
      );
      if (!row) return null;
      return {
        day: dayOfPeriod(row.period),
        dealt: {
          id: row.id,
          entry: JSON.parse(row.entry),
          secret: row.secret == null ? null : JSON.parse(row.secret),
          group: row.grp ?? '',
        },
      };
    },

    async showcase(game, manifest, board, viewer) {
      const most = board.votes.showcase ?? 0;
      if (!most || !(await judge(board))) return [];
      const found = await bestOf(game, board, most);
      if (!found.length) return [];
      const apart = viewer.id ? unreported(viewer.id) : { sql: '', args: [] };
      const rows = (
        await store.all<Row>(
          `SELECT ${COLS} FROM board_entries e
           WHERE e.id IN (?) AND ${OPEN} AND ${APPROVED} AND e.player != ? AND e.player NOT IN (?)${apart.sql}`,
          found,
          viewer.id ?? '',
          [...(await blockedBy(app, viewer.id, true))],
          ...apart.args,
        )
      )
        .sort((x, y) => found.indexOf(x.id) - found.indexOf(y.id))
        .slice(0, most);
      if (!rows.length) return [];
      const ids = rows.map((x) => x.id);
      const playable = challengeBoard(manifest)?.id === board.id;
      const did = await known(viewer.id, ids);
      const played = playable && viewer.id ? await viewer.played?.(game, ids) : undefined;
      const name = await namer(
        app,
        rows.map((x) => x.player),
      );
      return rows.map((row) =>
        shape(row, board, {
          name: name(row.player),
          who: viewer.id,
          link: row.id,
          sealed: false,
          playable,
          played: !!played?.has(row.id),
          did: did.get(row.id),
          told: true,
        }),
      );
    },

    async waiting() {
      const found: { row: ReviewRow; name: string; board: VoteManifest }[] = [];
      for (const g of await app.catalog.list()) {
        for (const board of g.manifest.boards) {
          if (!isJudged(board) || !board.votes.showcase || !(await judge(board))) continue;
          const periods = await recent(g.slug, board);
          if (!periods.length) continue;
          const rows = await top<ReviewRow>(g.slug, board, periods, {
            cols: `${REVIEW_COLS}, (CASE WHEN EXISTS (${REVIEW}) THEN 1 ELSE 0 END) AS seen`,
            only: ' AND seen = 0',
            each: L.perRound,
            limit: L.review,
          });
          for (const row of rows) found.push({ row, name: g.manifest.name, board });
        }
      }
      const page = found
        .sort((x, y) => dayOfPeriod(y.row.period).localeCompare(dayOfPeriod(x.row.period)))
        .slice(0, L.review);
      const name = await namer(
        app,
        page.map((f) => f.row.player),
      );
      return page.map((f) => reviewed(f.row, f.name, f.board, name(f.row.player)));
    },

    refresh: () => best.clear(),

    async reported(who, ids) {
      if (!ids.length) return new Set();
      const rows = await store.all<{ entry: string }>(
        `SELECT entry FROM board_reactions WHERE who = ? AND kind IN ${KEPT_AWAY} AND entry IN (?)`,
        who,
        ids,
      );
      return new Set(rows.map((r) => r.entry));
    },

    async linkOf(id) {
      const row = await store.get<{ share_key: string | null }>(
        'SELECT share_key FROM board_entries WHERE id = ?',
        id,
      );
      return authorLink({ id, share_key: row?.share_key });
    },

    async idOf(game, board, player, day) {
      const r = await ref(game, board, day);
      if (!r) return null;
      const row = await store.get<{ id: string }>(
        `SELECT id FROM board_entries WHERE ${WHERE} AND player = ?`,
        ...key(r),
        player,
      );
      return row?.id ?? null;
    },

    merge: reacted.merge,
  };
}
