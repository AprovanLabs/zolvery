// Every statement on the tables of matches. `content.ts`, `fill.ts`, and `series.ts`
// keep their own for daily content.
import type { EntryRef, MatchStatus } from 'zolvery/platform';
import type { LoggedMove, Manifest, Match, MatchSeat, Result, Seat } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { cache } from '../core/shared';
import {
  inBatches,
  insertRows,
  inTransaction,
  type Param,
  type Store,
  type Value,
} from '../core/store';

/** The least whole number not below `n`, kept within what an integer column holds. */
export const wholeAtLeast = (n: number) =>
  Math.max(-Number.MAX_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(n)));

/** The value of `matches.direct` for matches devices run alone. */
export const DEVICE = 2;

/** Versions whose manifests stay in memory. */
const VERSIONS = 200;
/** Matches whose latest change is remembered, to tell whether a loaded one is current. */
const CHANGES = 2000;
/** Most matches one batch changes. Each may cascade to a dozen seats. */
const MATCHES_EACH = 25;

/** Marks replays of series entries. Other casual matches are never daily. */
const ARCHIVED = '(m.casual = 1 AND m.daily = 1)';
const MINE = 'FROM match_seats s JOIN matches m ON m.id = s.match WHERE s.player = ?';
const SEATED = 'SELECT match FROM match_seats WHERE player = ?';
const SHARED =
  'EXISTS (SELECT 1 FROM match_seats o WHERE o.match = m.id AND o.player IS NOT NULL AND o.player != ?)';
/** Bytes a match keeps. */
const HELD = '(m.logged + m.apart + coalesce(octet_length(m.state), 0))';

// Bulk changes decided but not yet carried out. Reads and writes honor them.
const job = (kind: JobKind, a = 'm') =>
  `SELECT 1 FROM match_jobs j WHERE j.game = ${a}.game AND j.kind = '${kind}' AND ${a}.arrival <= j.upto` +
  (kind === 'discard'
    ? ` AND (j.match = ${a}.id OR (j.match IS NULL AND j.series = ${a}.series AND j.entry = ${a}.entry AND ${a}.casual = 1 AND ${a}.daily = 1))`
    : '');
const droppedAt = (a = 'm') => `(${job('drop', a).replace('SELECT 1', 'SELECT min(j.at)')})`;
const unranked = (a = 'm') =>
  `(CASE WHEN EXISTS (${job('unrank', a)}) THEN 0 ELSE ${a}.ranked END)`;
const KEPT = `NOT EXISTS (${job('discard')})`;
const LIVE = `NOT EXISTS (${job('drop')}) AND ${KEPT}`;
const STATUS = `CASE WHEN m.status = 'open' AND EXISTS (${job('drop')}) THEN 'closed' ELSE m.status END`;

export type JobKind = 'unrank' | 'drop' | 'discard';
export interface Job {
  id: string;
  kind: JobKind;
  game: string;
  series: string | null;
  entry: string | null;
  match: string | null;
  upto: number;
  at: number;
}

export interface SeatRow {
  player: string | null;
  name: string;
  bot: MatchSeat['bot'];
}

export interface Version {
  manifest: Manifest;
  frame: string;
}

/** A match as stored, with the columns only the service reads. */
export interface Stored {
  id: string;
  game: string;
  version: string;
  of: Version;
  mode: 'live' | 'replay';
  day: string;
  status: MatchStatus;
  ranked: boolean;
  guest: boolean;
  solo: boolean;
  daily: boolean;
  casual: boolean;
  direct: number;
  series: string | null;
  entry: string | null;
  seq: number;
  state: Match | null;
  result: Result | null;
  started: number;
  touched: number;
  ended: number | null;
  expires: number;
  logged: number;
  conceded: Seat | null;
  botting: number | null;
  /** Whether the content lives in `match_content`. */
  apart: boolean;
  seats: SeatRow[];
  /** Orders this copy against later changes. */
  stamp: number;
}

export interface OutlineRow {
  id: string;
  game: string;
  mode: string;
  status: MatchStatus;
  ranked: number;
  solo: number;
  daily: number;
  casual: number;
  direct: number;
  guest: number | null;
  matched: number | null;
  series: string | null;
  seq: number;
  result: string | null;
  started: number;
  touched: number;
  ended: number | null;
  expires: number;
}

export type NewRow = Omit<
  Stored,
  | 'of'
  | 'status'
  | 'seq'
  | 'result'
  | 'ended'
  | 'logged'
  | 'conceded'
  | 'botting'
  | 'apart'
  | 'stamp'
  | 'state'
> & { state: Match; matched?: boolean };

export interface Change {
  state: Match;
  touched: number;
  expires: number;
  moves: LoggedMove[];
  botting: number | null;
  conceded: boolean;
  /** Replaces the log instead of adding to it. */
  replace?: boolean;
}

/** What one transaction may still change. */
export interface Room {
  rows: number;
  bytes: number;
}
export const room = (rows: number = BUDGET.db.batchRows, bytes: number = BUDGET.db.batchBytes) => ({
  rows,
  bytes,
});

/** Matches chosen by a condition on `m`. */
export interface Which {
  where: string;
  args: Param[];
}

export const parse = <T>(s: string | null): T | null => (s === null ? null : JSON.parse(s));

const COLUMNS =
  'id, game, version, mode, day, status, guest, solo, daily, casual, direct, series, entry, seq, started, touched, ended, expires, logged, conceded, botting, apart'
    .split(', ')
    .map((c) => `m.${c}`)
    .join(', ');
// The heavy columns come once, with the first seat.
const first = (c: string) => `CASE WHEN s.seat IS NULL OR s.seat = 0 THEN ${c} END`;
const LOAD = `SELECT ${COLUMNS}, ${unranked()} AS ranked, ${droppedAt()} AS dropped,
  ${first('m.state')} AS state, ${first('m.result')} AS result, ${first('c.content')} AS content,
  s.seat, s.player, s.name, s.bot
  FROM matches m LEFT JOIN match_seats s ON s.match = m.id
  LEFT JOIN match_content c ON c.match = m.id`;

const encode = (m: Match, apart: boolean) => JSON.stringify(apart ? { ...m, content: null } : m);

/** Repeats `step`, each time in its own transaction, while it answers that more is left. */
export const drainAll = (store: Store, step: (r: Room) => Promise<boolean>) =>
  inBatches(store, async (n) => ((await step(room(n))) ? n : 0));

/** Runs `fn` after the open transaction commits, or now when there is none. */
export async function afterwards(store: Store, fn: () => Promise<unknown>) {
  if (inTransaction(store)) store.afterCommit(fn);
  else await fn();
}

export type MatchDb = ReturnType<typeof matchDb>;

export function matchDb(store: Store) {
  const versions = cache<string, Version>(VERSIONS);
  const ruled = cache<string, true>(VERSIONS);
  const changes = async (sql: string, ...p: Param[]) => (await store.run(sql, ...p)).changes;

  // Stamps of the latest change to each match, and to many at once.
  let clock = 0;
  let everyone = 0;
  const touched = cache<string, number>(CHANGES);
  const order: [string, number][] = [];
  const changed = (id?: string) => {
    const mark = () => {
      clock++;
      if (id === undefined) {
        everyone = clock;
        return;
      }
      touched.set(id, clock);
      order.push([id, clock]);
      while (order.length > CHANGES) everyone = Math.max(everyone, order.shift()![1]);
    };
    // Marked now for this transaction and again once others can see it.
    mark();
    if (inTransaction(store)) store.afterCommit(mark);
  };
  const current = (s: Stored) => s.stamp >= Math.max(everyone, touched.get(s.id) ?? 0);

  const remember = <V>(c: ReturnType<typeof cache<string, V>>, k: string, v: V) => {
    if (inTransaction(store)) store.afterCommit(() => c.set(k, v));
    else c.set(k, v);
  };

  async function versionsOf(list: readonly string[]): Promise<Map<string, Version>> {
    const out = new Map<string, Version>();
    const missing: string[] = [];
    for (const v of new Set(list)) {
      const hit = versions.get(v);
      if (hit) out.set(v, hit);
      else missing.push(v);
    }
    if (missing.length)
      for (const r of await store.all<{ version: string; manifest: string; frame: string }>(
        'SELECT version, manifest, frame FROM match_versions WHERE version IN (?)',
        missing,
      )) {
        const v = { manifest: JSON.parse(r.manifest) as Manifest, frame: r.frame };
        out.set(r.version, v);
        remember(versions, r.version, v);
      }
    return out;
  }
  const version = async (v: string) => (await versionsOf([v])).get(v)!;

  async function load(where: string, ...args: Param[]): Promise<Stored | null> {
    const stamp = clock;
    const rows = await store.all<any>(
      `${LOAD} WHERE m.id = ${where} AND ${KEPT} ORDER BY s.seat`,
      ...args,
    );
    const r = rows[0];
    if (!r) return null;
    const { dropped, content, seat: _, player: _p, name: _n, bot: _b, ...row } = r;
    const state = parse<Match>(r.state);
    if (state && content !== null) state.content = JSON.parse(content);
    const gone = r.status === 'open' && dropped !== null;
    return {
      ...row,
      of: await version(r.version),
      status: gone ? 'closed' : r.status,
      ended: gone ? dropped : r.ended,
      ranked: !!r.ranked,
      guest: !!r.guest,
      solo: !!r.solo,
      daily: !!r.daily,
      casual: !!r.casual,
      apart: r.apart > 0,
      state,
      result: parse(r.result),
      seats: rows
        .filter((s) => s.seat !== null)
        .map((s) => ({ player: s.player, name: s.name, bot: s.bot })),
      stamp,
    };
  }

  const addMoves = (id: string, from: number, moves: LoggedMove[], text: string[], at: number) =>
    insertRows(
      store,
      'match_moves',
      moves.map((p, i) => ({ match: id, seq: from + i, seat: p.seat, move: text[i], at })),
    );

  /** Up to one batch of the chosen matches, and whether others are left. */
  async function some(w: Which, r: Room, most = MATCHES_EACH) {
    const n = Math.max(0, Math.min(most, Math.floor(r.rows / 2)));
    if (!n || r.bytes <= 0) return { ids: [] as string[], more: true };
    const rows = await store.all<{ id: string; size: number }>(
      `SELECT m.id, ${HELD} AS size FROM matches m WHERE ${w.where} LIMIT ?`,
      ...w.args,
      n + 1,
    );
    const ids: string[] = [];
    for (const row of rows.slice(0, n)) {
      if (ids.length && row.size > r.bytes) break;
      ids.push(row.id);
      r.bytes -= row.size;
    }
    return { ids, more: ids.length < rows.length };
  }

  /** Deletes moves of these matches within `r`. True when all are gone. */
  async function unlog(ids: string[], r: Room) {
    const n = Math.max(0, r.rows);
    if (!n) return false;
    const done = await changes(
      `DELETE FROM match_moves WHERE (match, seq) IN
       (SELECT match, seq FROM match_moves WHERE match IN (?) LIMIT ?)`,
      ids,
      n,
    );
    r.rows -= done;
    return done < n;
  }

  const stripNow = async (ids: string[]) => {
    await store.run('DELETE FROM match_content WHERE match IN (?)', ids);
    await store.run('UPDATE matches SET state = NULL, logged = 0, apart = 0 WHERE id IN (?)', ids);
    for (const id of ids) changed(id);
  };

  /** One batch of dropping state and moves. Results stay. True while more is left. */
  async function strip(w: Which, r: Room) {
    const { ids, more } = await some(w, r);
    if (!ids.length) return more;
    if (!(await unlog(ids, r))) return true;
    await stripNow(ids);
    r.rows -= ids.length * 2;
    return more;
  }

  /** One batch of deleting matches. True while more is left. */
  async function remove(w: Which, r: Room) {
    const { ids, more } = await some(w, r);
    if (!ids.length) return more;
    if (!(await unlog(ids, r))) return true;
    await store.run('DELETE FROM matches WHERE id IN (?)', ids);
    for (const id of ids) changed(id);
    r.rows -= ids.length * 4;
    return more;
  }

  /** One batch of changing matches. True while more is left. */
  async function update(w: Which, set: string, args: Value[], r: Room) {
    const { ids, more } = await some(w, r, 200);
    if (!ids.length) return more;
    await store.run(`UPDATE matches SET ${set} WHERE id IN (?)`, ...args, ids);
    r.rows -= ids.length;
    if (ids.length > 8) changed();
    else for (const id of ids) changed(id);
    return more;
  }

  /** One batch of deleting small rows of a keyed table. */
  async function clear(table: string, pk: string, w: Which, r: Room, each = r.rows) {
    const n = Math.max(0, Math.min(each, r.rows));
    if (!n)
      return !!(await store.get(`SELECT 1 FROM ${table} WHERE ${w.where} LIMIT 1`, ...w.args));
    const done = await changes(
      `DELETE FROM ${table} WHERE (${pk}) IN (SELECT ${pk} FROM ${table} WHERE ${w.where} LIMIT ?)`,
      ...w.args,
      n,
    );
    r.rows -= done;
    return done >= n;
  }

  /** One batch of deleting a game's content, which may be large. */
  async function clearContent(game: string, r: Room) {
    const n = Math.max(0, Math.min(100, r.rows));
    const rows = await store.all<{ series: string; key: string; size: number }>(
      'SELECT series, key, octet_length(content) AS size FROM daily_content WHERE game = ? LIMIT ?',
      game,
      n + 1,
    );
    if (!rows.length) return false;
    if (!n || r.bytes <= 0) return true;
    const keys = new Map<string, string[]>();
    let taken = 0;
    for (const row of rows.slice(0, n)) {
      if (taken && row.size > r.bytes) break;
      keys.set(row.series, [...(keys.get(row.series) ?? []), row.key]);
      r.bytes -= row.size;
      taken++;
    }
    r.rows -= taken;
    for (const [series, list] of keys)
      await store.run(
        'DELETE FROM daily_content WHERE game = ? AND series = ? AND key IN (?)',
        game,
        series,
        list,
      );
    return taken < rows.length;
  }

  /** One batch of a player's share of matches. True while more is left. */
  async function forgetSome(player: string, t: number, r: Room) {
    const mine = `m.id IN (${SEATED})`;
    if (await remove({ where: `${mine} AND NOT ${SHARED}`, args: [player, player] }, r))
      return true;
    const { ids, more } = await some({ where: mine, args: [player] }, r);
    if (ids.length) {
      if (!(await unlog(ids, r))) return true;
      await store.run(
        "UPDATE matches SET status = 'closed', ended = ? WHERE status = 'open' AND id IN (?)",
        t,
        ids,
      );
      await stripNow(ids);
      await store.run(
        "UPDATE match_seats SET player = NULL, name = 'Former player' WHERE player = ? AND match IN (?)",
        player,
        ids,
      );
      r.rows -= ids.length * 4;
    }
    if (more) return true;
    return clear('daily_attempts', 'game, player, day', { where: 'player = ?', args: [player] }, r);
  }

  const scope = (j: Job): Which => {
    const base = 'm.game = ? AND m.arrival <= ?';
    const args: Param[] = [j.game, j.upto];
    if (j.kind === 'unrank')
      return { where: `${base} AND m.status = 'open' AND m.ranked = 1`, args };
    if (j.kind === 'drop') return { where: `${base} AND m.status = 'open'`, args };
    if (j.match !== null) return { where: 'm.id = ?', args: [j.match] };
    return {
      where: `${base} AND m.series = ? AND m.entry = ? AND ${ARCHIVED}`,
      args: [...args, j.series, j.entry],
    };
  };

  return {
    current,
    versionsOf,
    get: (id: string) => load('?', id),

    async secret(fresh: string) {
      await store.run(
        'INSERT INTO match_secrets (name, value) VALUES (?, ?) ON CONFLICT DO NOTHING',
        'seed',
        fresh,
      );
      return (await store.get<{ value: string }>(
        "SELECT value FROM match_secrets WHERE name = 'seed'",
      ))!.value;
    },

    /** Stores a version once. */
    async addVersion(v: string, manifest: Manifest, path: string, digest?: string) {
      let of = versions.get(v);
      if (!of) {
        const text = JSON.stringify(manifest);
        const added = await changes(
          'INSERT INTO match_versions (version, manifest, frame) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
          v,
          text,
          path,
        );
        if (added) {
          of = { manifest: JSON.parse(text), frame: path };
          remember(versions, v, of);
        } else of = await version(v);
      }
      if (digest && !ruled.has(v)) {
        await store.run(
          'INSERT INTO match_rules (version, digest) VALUES (?, ?) ON CONFLICT DO NOTHING',
          v,
          digest,
        );
        remember(ruled, v, true);
      }
      return of;
    },

    async add(n: NewRow, of: Version): Promise<Stored> {
      const content = n.state.content == null ? null : JSON.stringify(n.state.content);
      const apart = content !== null;
      const text = encode(n.state, apart);
      const { matched, ...row } = n;
      await store.run(
        `INSERT INTO matches (id, game, version, mode, day, status, ranked, solo, daily, seq, state, started, touched, expires, casual, direct, series, entry, apart, guest, matched, arrival)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           (SELECT coalesce(max(a.n), 0) + 1 FROM (SELECT max(arrival) AS n FROM matches
            UNION ALL SELECT max(upto) AS n FROM match_jobs) a))`,
        n.id,
        n.game,
        n.version,
        n.mode,
        n.day,
        +n.ranked,
        +n.solo,
        +n.daily,
        text,
        n.started,
        n.touched,
        n.expires,
        +n.casual,
        n.direct,
        n.series,
        n.entry,
        content === null ? 0 : Buffer.byteLength(content),
        n.guest ? 1 : null,
        matched ? 1 : null,
      );
      if (apart)
        await store.run('INSERT INTO match_content (match, content) VALUES (?, ?)', n.id, content);
      await insertRows(
        store,
        'match_seats',
        n.seats.map((s, seat) => ({
          match: n.id,
          seat,
          player: s.player,
          name: s.name,
          bot: s.bot,
        })),
      );
      return {
        ...row,
        of,
        status: 'open',
        seq: 0,
        state: { ...JSON.parse(text), ...(apart && { content: JSON.parse(content) }) },
        result: null,
        ended: null,
        logged: 0,
        conceded: null,
        botting: null,
        apart,
        stamp: clock,
      };
    },

    /** Saves a move if the match is still where `s` left it. Null when it isn't. */
    async save(s: Stored, before: number, c: Change): Promise<Stored | null> {
      const m = c.state;
      const text = c.moves.map((p) => JSON.stringify(p.move));
      const state = encode(m, s.apart);
      const result = m.result ? JSON.stringify(m.result) : null;
      const size = text.reduce((n, x) => n + x.length, 0);
      const next = {
        seq: m.seq,
        touched: c.touched,
        expires: c.expires,
        status: (m.result ? 'finished' : 'open') as MatchStatus,
        ended: m.result ? c.touched : null,
        botting: m.result ? null : c.botting,
      };
      const row = await store.get<{
        ranked: number;
        version: string;
        logged: number;
        conceded: number | null;
      }>(
        `UPDATE matches SET state = ?, seq = ?, touched = ?, expires = ?, status = ?, result = ?, ended = ?,
         logged = ${c.replace ? '?' : 'logged + ?'}, botting = ?, ranked = ${unranked('matches')}
         WHERE id = ? AND seq = ? AND status = 'open'${c.conceded ? '' : ' AND conceded IS NULL'}
           AND NOT EXISTS (${job('drop', 'matches')}) AND NOT EXISTS (${job('discard', 'matches')})
         RETURNING ranked, version, logged, conceded`,
        state,
        next.seq,
        next.touched,
        next.expires,
        next.status,
        result,
        next.ended,
        size,
        next.botting,
        s.id,
        before,
      );
      if (!row) return null;
      if (c.replace) await store.run('DELETE FROM match_moves WHERE match = ?', s.id);
      await addMoves(s.id, before, c.moves, text, c.touched);
      changed(s.id);
      const kept: Match = JSON.parse(state);
      if (s.apart) kept.content = s.state!.content;
      return {
        ...s,
        ...next,
        ...row,
        ranked: !!row.ranked,
        of: row.version === s.version ? s.of : await version(row.version),
        state: kept,
        result: parse(result),
        stamp: clock,
      };
    },

    async won(id: string, seats: Seat[]) {
      if (seats.length)
        await store.run(
          'UPDATE match_seats SET won = 1 WHERE match = ? AND seat IN (?)',
          id,
          seats,
        );
    },

    async setState(s: Stored, m: Match): Promise<Stored | null> {
      const state = encode(m, s.apart);
      const done = await changes(
        "UPDATE matches SET state = ? WHERE id = ? AND seq = ? AND status = 'open'",
        state,
        s.id,
        s.seq,
      );
      if (!done) return null;
      changed(s.id);
      return { ...s, state: JSON.parse(state), stamp: clock };
    },

    async close(id: string, t: number) {
      const done = await changes(
        `UPDATE matches SET status = 'closed', ended = ? WHERE id = ? AND status = 'open'
         AND NOT EXISTS (${job('drop', 'matches')})`,
        t,
        id,
      );
      if (done) changed(id);
      return done > 0;
    },
    players: async (id: string) =>
      (
        await store.all<{ player: string }>(
          'SELECT player FROM match_seats WHERE match = ? AND player IS NOT NULL',
          id,
        )
      ).map((s) => s.player),

    async concede(id: string, seat: Seat) {
      await store.run(
        'UPDATE matches SET conceded = ? WHERE id = ? AND conceded IS NULL',
        seat,
        id,
      );
      changed(id);
    },
    conceded: async (id: string): Promise<Seat | null> =>
      (await store.get<{ conceded: Seat | null }>('SELECT conceded FROM matches WHERE id = ?', id))
        ?.conceded ?? null,

    async seat(id: string, seat: Seat, player: string, name: string, t: number, expires: number) {
      await store.run(
        'UPDATE match_seats SET player = ?, name = ? WHERE match = ? AND seat = ?',
        player,
        name,
        id,
        seat,
      );
      await store.run('UPDATE matches SET touched = ?, expires = ? WHERE id = ?', t, expires, id);
      changed(id);
    },

    async transfer(from: string, into: string, only?: string) {
      const done = await changes(
        `UPDATE match_seats SET player = ? WHERE player = ?
         AND EXISTS (SELECT 1 FROM matches m WHERE m.id = match_seats.match AND m.casual = 1 AND m.daily = 0 AND ${only ? 'm.id = ?' : "m.status = 'finished'"})
         AND NOT EXISTS (SELECT 1 FROM match_seats o WHERE o.match = match_seats.match AND o.player = ?)`,
        into,
        from,
        ...(only ? [only] : []),
        into,
      );
      if (done) changed(only);
    },
    /**
     * Settles the daily matches `from` played as a guest once they sign in as
     * `into`, which may be the same id. Matches nobody moved in are dropped
     * with their attempts. The rest move to `into` for every game and day
     * `into` hasn't started.
     */
    async settleGuest(from: string, into: string, most: number) {
      const same = from === into;
      // Challenges begun as a guest become ordinary ones.
      const tried = (
        await store.all<{ id: string }>(
          `SELECT m.id ${MINE} AND m.guest IS NOT NULL AND ${ARCHIVED} LIMIT ?`,
          from,
          most,
        )
      ).map((r) => r.id);
      if (tried.length) {
        await store.run('UPDATE matches SET guest = NULL WHERE id IN (?)', tried);
        if (!same)
          await store.run(
            'UPDATE match_seats SET player = ? WHERE player = ? AND match IN (?)',
            into,
            from,
            tried,
          );
        changed();
      }
      const rows = await store.all<{
        id: string;
        game: string;
        day: string;
        played: number;
        taken: number;
      }>(
        `SELECT m.id, m.game, m.day,
           CASE WHEN m.status = 'finished' OR (m.mode = 'replay' AND m.seq > 0)
             OR EXISTS (SELECT 1 FROM match_moves l WHERE l.match = m.id AND l.seat = s.seat)
             THEN 1 ELSE 0 END AS played,
           CASE WHEN EXISTS (SELECT 1 FROM daily_attempts a
             WHERE a.game = m.game AND a.player = ? AND a.day = m.day) THEN 1 ELSE 0 END AS taken
         ${MINE} AND m.guest IS NOT NULL AND m.casual = 0
         ORDER BY m.started DESC, m.arrival DESC LIMIT ?`,
        into,
        from,
        most,
      );
      // The latest match of each day comes first.
      const days = new Map<string, { last: string | null; idle: number }>();
      const keep: string[] = [];
      const idle: string[] = [];
      for (const r of rows) {
        if (r.taken && !same) continue;
        const k = `${r.game} ${r.day}`;
        const d = days.get(k) ?? { last: null, idle: 0 };
        days.set(k, d);
        if (r.played) {
          d.last ??= r.id;
          keep.push(r.id);
        } else {
          d.idle++;
          idle.push(r.id);
        }
      }
      if (same && !idle.length) return;
      if (!same && !keep.length) return;
      if (!same)
        await store.run(
          'UPDATE match_seats SET player = ? WHERE player = ? AND match IN (?)',
          into,
          from,
          keep,
        );
      const attempts = await store.all<{ game: string; day: string; used: number; match: string }>(
        'SELECT game, day, used, match FROM daily_attempts WHERE player = ?',
        from,
      );
      const moved = attempts.flatMap((a) => {
        const d = days.get(`${a.game} ${a.day}`);
        if (!d || (same && !d.idle)) return [];
        return d.last
          ? [{ ...a, player: into, match: d.last, used: Math.max(1, a.used - d.idle) }]
          : [];
      });
      if (same) {
        await store.run('DELETE FROM daily_attempts WHERE player = ? AND match IN (?)', from, idle);
        await store.run(
          "UPDATE matches SET status = 'closed', ended = touched WHERE status = 'open' AND id IN (?)",
          idle,
        );
      }
      if (moved.length) await insertRows(store, 'daily_attempts', moved, { ignore: true });
      changed();
    },

    /** Makes a guest's match an ordinary ranked one. False when it no longer is a guest's. */
    async claim(id: string, player: string, name: string) {
      const done = await changes(
        "UPDATE matches SET guest = NULL, ranked = 1 WHERE id = ? AND guest IS NOT NULL AND casual = 0 AND status != 'closed'",
        id,
      );
      if (!done) return false;
      await store.run(
        'UPDATE match_seats SET name = ? WHERE match = ? AND player = ?',
        name,
        id,
        player,
      );
      changed(id);
      return true;
    },

    // Moves.
    since: (id: string, seq: number, limit: number) =>
      store.all<{ seat: number; move: string }>(
        'SELECT seat, move FROM match_moves WHERE match = ? AND seq >= ? ORDER BY seq LIMIT ?',
        id,
        seq,
        limit,
      ),
    lastMove: async (id: string) =>
      (
        await store.get<{ move: string }>(
          'SELECT move FROM match_moves WHERE match = ? ORDER BY seq DESC LIMIT 1',
          id,
        )
      )?.move,
    log: async (id: string): Promise<LoggedMove[]> =>
      (
        await store.all<{ seat: number; move: string }>(
          `SELECT l.seat, l.move FROM match_moves l JOIN matches m ON m.id = l.match
           WHERE l.match = ? AND m.direct != ? ORDER BY l.seq`,
          id,
          DEVICE,
        )
      ).map((m) => ({ seat: m.seat, move: JSON.parse(m.move) })),
    mover: async (id: string): Promise<Seat | null> =>
      (
        await store.get<{ seat: number }>(
          `SELECT m.seat FROM match_moves m JOIN match_seats s ON s.match = m.match AND s.seat = m.seat
           WHERE m.match = ? AND s.bot IS NULL ORDER BY m.seq DESC LIMIT 1`,
          id,
        )
      )?.seat ?? null,

    // Daily attempts.
    attempt: (game: string, player: string, day: string) =>
      store.get<{
        used: number;
        match: string;
        id: string | null;
        status: MatchStatus;
        result: string | null;
        expires: number;
      }>(
        `SELECT a.used, a.match, m.id, ${STATUS} AS status, m.result, m.expires
         FROM daily_attempts a LEFT JOIN matches m ON m.id = a.match
         WHERE a.game = ? AND a.player = ? AND a.day = ?`,
        game,
        player,
        day,
      ),
    used: async (game: string, player: string, day: string) =>
      (
        await store.get<{ used: number }>(
          'SELECT used FROM daily_attempts WHERE game = ? AND player = ? AND day = ?',
          game,
          player,
          day,
        )
      )?.used ?? 0,
    /** Spends one of `max` attempts. False when none is left. */
    spend: async (game: string, player: string, day: string, max: number, id: string) =>
      max >= 1 &&
      (await changes(
        `INSERT INTO daily_attempts (game, player, day, used, match) VALUES (?, ?, ?, 1, ?)
         ON CONFLICT (game, player, day) DO UPDATE SET used = daily_attempts.used + 1, match = excluded.match
         WHERE daily_attempts.used < ?`,
        game,
        player,
        day,
        id,
        max,
      )) > 0,
    async refund(id: string) {
      if (await changes('DELETE FROM daily_attempts WHERE match = ? AND used <= 1', id)) return;
      await store.run('UPDATE daily_attempts SET used = used - 1 WHERE match = ?', id);
    },
    /** Finished matches a player began as a guest on days from `from` up to `before`, oldest first. */
    unclaimed: async (game: string, player: string, from: string, before: string) =>
      (
        await store.all<{ id: string }>(
          `SELECT m.id FROM daily_attempts a JOIN matches m ON m.id = a.match
           WHERE a.game = ? AND a.player = ? AND a.day >= ? AND a.day < ?
             AND m.guest IS NOT NULL AND m.status = 'finished' AND m.state IS NOT NULL
           ORDER BY a.day LIMIT 31`,
          game,
          player,
          from,
          before,
        )
      ).map((r) => r.id),
    /** `since` names games whose attempts are kept under an earlier day. */
    playedOn: async (player: string, day: string, since: ReadonlyMap<string, string> = new Map()) =>
      new Map(
        (
          await store.all<{ game: string; day: string; status: MatchStatus }>(
            `SELECT a.game, a.day, ${STATUS} AS status FROM daily_attempts a JOIN matches m ON m.id = a.match
             WHERE a.player = ? AND a.day IN (?)${since.size ? ' AND (a.day = ? OR a.game IN (?))' : ''}`,
            player,
            [...new Set([day, ...since.values()])],
            ...(since.size ? [day, [...since.keys()]] : []),
          )
        )
          .filter((r) => r.day === (since.get(r.game) ?? day))
          .map((r) => [r.game, r.status]),
      ),

    // Finding matches.
    latest: (game: string, player: string, daily: boolean | undefined, t: number) =>
      load(
        `(SELECT m.id ${MINE} AND m.game = ? AND m.solo = 1 AND m.casual = 0 ${daily === undefined ? '' : 'AND m.daily = ? '}AND m.status = 'open' AND m.expires > ? AND ${LIVE}
         ORDER BY m.started DESC, m.arrival DESC LIMIT 1)`,
        player,
        game,
        ...(daily === undefined ? [] : [Number(daily)]),
        t,
      ),
    archived: (game: string, series: string, player: string, key: string | undefined, t: number) =>
      load(
        key === undefined
          ? `(SELECT m.id ${MINE} AND m.game = ? AND m.series = ? AND ${ARCHIVED} AND m.status = 'open' AND m.expires > ? AND ${LIVE}
             ORDER BY m.touched DESC LIMIT 1)`
          : `(SELECT m.id ${MINE} AND m.game = ? AND m.series = ? AND ${ARCHIVED} AND m.entry = ? AND ${KEPT}
             ORDER BY m.started DESC, m.arrival DESC, m.id DESC LIMIT 1)`,
        player,
        game,
        series,
        key ?? t,
      ),
    progress: (game: string, series: string, player: string, keys: readonly string[]) =>
      store.all<{
        entry: string;
        casual: number;
        status: MatchStatus;
        result: string | null;
        expires: number;
      }>(
        `SELECT m.entry, m.casual, ${STATUS} AS status, m.result, m.expires ${MINE} AND m.game = ?
         AND m.series = ? AND m.entry IN (?)
         AND (m.casual = 1 OR m.status = 'finished') AND ${KEPT}
         ORDER BY m.started, m.arrival, m.id`,
        player,
        game,
        series,
        keys,
      ),
    firstDaily: async (game: string) =>
      (
        await store.get<{ day: string | null }>(
          'SELECT min(day) AS day FROM matches WHERE game = ? AND daily = 1 AND casual = 0',
          game,
        )
      )?.day ?? null,
    count: async (player: string, since: number, guest = false) =>
      (await store.get<{ all: number; recent: number }>(
        `SELECT count(*) AS "all", coalesce(sum(CASE WHEN m.started >= ? THEN 1 ELSE 0 END), 0) AS recent
         ${MINE} AND m.guest IS ${guest ? 'NOT NULL' : 'NULL'}`,
        since,
        player,
      ))!,
    recent: async (player: string, only: string[], limit: number) =>
      (
        await store.all<{ game: string }>(
          `SELECT mine.game FROM (
             SELECT m.game, m.touched, m.arrival ${MINE} AND m.game IN (?) AND NOT ${ARCHIVED}
             ORDER BY m.started DESC LIMIT 200
           ) mine GROUP BY mine.game
           ORDER BY max(mine.touched) DESC, max(mine.arrival) DESC LIMIT ?`,
          player,
          only,
          limit,
        )
      ).map((r) => r.game),
    partners: async (player: string, limit: number) =>
      (
        await store.all<{ player: string }>(
          `SELECT o.player FROM (
             SELECT m.id, m.started ${MINE} AND m.solo = 0 AND m.matched IS NULL ORDER BY m.started DESC LIMIT 200
           ) mine JOIN match_seats o ON o.match = mine.id
           WHERE o.player IS NOT NULL AND o.player != ?
           GROUP BY o.player ORDER BY max(mine.started) DESC, o.player LIMIT ?`,
          player,
          player,
          limit,
        )
      ).map((r) => r.player),

    async history(
      player: string,
      o: { game?: string; only?: string[]; casual: boolean; before: number; limit: number },
    ) {
      const from = `${MINE} AND m.status = 'finished' AND ${o.casual ? '((m.casual = 1 AND m.daily = 0) OR (m.guest IS NOT NULL AND m.casual = 0))' : 'm.casual = 0 AND m.guest IS NULL'}${o.game == null ? '' : ' AND m.game = ?'}${o.only ? ' AND m.game IN (?)' : ''}`;
      const args: Param[] = [
        player,
        ...(o.game == null ? [] : [o.game]),
        ...(o.only ? [o.only] : []),
      ];
      const rows = await store.all<any>(
        `SELECT m.id, m.game, m.day, m.status, m.ranked, m.daily, m.direct, m.result, m.ended, m.version, s.won, s.seat
         ${from} AND m.ended < ? ORDER BY m.ended DESC, m.arrival DESC LIMIT ?`,
        ...args,
        wholeAtLeast(o.before),
        o.limit,
      );
      const sum = (await store.get<{ played: number; won: number }>(
        `SELECT count(*) AS played, coalesce(sum(s.won), 0) AS won ${from}`,
        ...args,
      ))!;
      const days = await store.all<{ day: string }>(
        `SELECT DISTINCT m.day ${from} ORDER BY m.day DESC LIMIT 1000`,
        ...args,
      );
      const others =
        o.casual && rows.length
          ? await store.all<SeatRow & { match: string }>(
              `SELECT match, player, name, bot FROM match_seats
               WHERE match IN (?) AND player IS DISTINCT FROM ? ORDER BY seat`,
              rows.map((m) => m.id as string),
              player,
            )
          : [];
      return { rows, sum, days: days.map((d) => d.day), others };
    },

    stats: async (game: string, since: number) =>
      (await store.get<{ started: number; finished: number; players: number }>(
        `SELECT count(DISTINCT m.id) AS started,
           count(DISTINCT CASE WHEN m.status = 'finished' THEN m.id END) AS finished,
           count(DISTINCT s.player) AS players
         FROM matches m JOIN match_seats s ON s.match = m.id WHERE m.game = ? AND m.started >= ? AND m.guest IS NULL AND NOT ${ARCHIVED}`,
        game,
        since,
      ))!,
    perGame: (games: string[], since: number) =>
      store.all<{ game: string; started: number; finished: number }>(
        `SELECT game, count(*) AS started, sum(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) AS finished
         FROM matches m WHERE game IN (?) AND started >= ? AND guest IS NULL AND NOT ${ARCHIVED} GROUP BY game`,
        games,
        since,
      ),
    perDay: (game: string, day: string) =>
      store.all<{ day: string; started: number; finished: number }>(
        `SELECT day, count(*) AS started, sum(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) AS finished
         FROM matches m WHERE game = ? AND day >= ? AND guest IS NULL AND NOT ${ARCHIVED} GROUP BY day ORDER BY day`,
        game,
        day,
      ),

    /** How matches of these games started in `[from, to)` went, without state. */
    outlines: (games: readonly string[], from: number, to: number, limit: number) =>
      store.all<OutlineRow>(
        `SELECT id, game, mode, status, ranked, solo, daily, casual, direct, guest, matched,
           series, seq, result, started, touched, ended, expires
         FROM matches WHERE game IN (?) AND started >= ? AND started < ?
         ORDER BY started DESC, id LIMIT ?`,
        [...games],
        from,
        to,
        limit,
      ),
    /** Who sat in these matches. */
    outlineSeats: (ids: readonly string[]) =>
      store.all<Omit<SeatRow, 'name'> & { match: string; seat: number }>(
        'SELECT match, seat, player, bot FROM match_seats WHERE match IN (?) ORDER BY match, seat',
        [...ids],
      ),
    /** When people made the first `each` moves of these matches. */
    moveTimes: (ids: readonly string[], each: number) =>
      store.all<{ match: string; seat: number; at: number }>(
        `SELECT l.match, l.seat, l.at FROM match_moves l
         JOIN match_seats s ON s.match = l.match AND s.seat = l.seat
         WHERE l.match IN (?) AND l.seq < ? AND s.bot IS NULL ORDER BY l.match, l.seq`,
        [...ids],
        each,
      ),

    // Retention.
    /** Bytes each player's ended matches keep, counting at least `floor` for each. */
    held: async (players: string[], floor: number) =>
      store.all<{ player: string; n: number }>(
        `SELECT s.player, sum(CASE WHEN ${HELD} > ${floor} THEN ${HELD} ELSE ${floor} END) AS n
         FROM match_seats s JOIN matches m ON m.id = s.match
         WHERE s.player IN (?) AND m.status != 'open' AND m.state IS NOT NULL GROUP BY s.player`,
        players,
      ),
    /** A player's kept matches, newest first. `today` marks attempts since `since`. */
    kept: (player: string, since: string, t: number) =>
      store.all<{ id: string; size: number; today: number }>(
        `SELECT m.id, ${HELD} AS size, CASE WHEN EXISTS (SELECT 1 FROM daily_attempts a
           WHERE a.game = m.game AND a.player = s.player AND a.day = m.day AND a.match = m.id AND (a.day >= ? OR m.expires > ?)) THEN 1 ELSE 0 END AS today
         ${MINE} AND m.status != 'open' AND m.state IS NOT NULL
         ORDER BY m.ended DESC NULLS LAST, m.arrival DESC, m.id DESC`,
        since,
        t,
        player,
      ),
    stripIds: (ids: string[], r: Room) =>
      strip({ where: 'm.id IN (?) AND m.state IS NOT NULL', args: [ids] }, r),
    stripBefore: (t: number, r: Room) =>
      strip({ where: "m.status != 'open' AND m.state IS NOT NULL AND m.ended < ?", args: [t] }, r),
    clearAttempts: (day: string, r: Room) =>
      clear('daily_attempts', 'game, player, day', { where: 'day < ?', args: [day] }, r),
    /** Closes one batch of expired matches and adds their players to `players`. */
    async expire(t: number, players: Set<string>, r: Room) {
      const { ids, more } = await some(
        { where: `m.status = 'open' AND m.expires <= ? AND ${LIVE}`, args: [t] },
        r,
        200,
      );
      if (!ids.length) return more;
      for (const s of await store.all<{ player: string }>(
        'SELECT DISTINCT player FROM match_seats WHERE match IN (?) AND player IS NOT NULL',
        ids,
      ))
        players.add(s.player);
      await store.run(
        "UPDATE matches SET status = 'closed', ended = expires WHERE id IN (?) AND status = 'open' AND expires <= ?",
        ids,
        t,
      );
      changed();
      return more;
    },
    owing: async (what: 'conceded' | 'botting') =>
      (
        await store.all<{ id: string }>(
          `SELECT id FROM matches WHERE ${what} IS NOT NULL AND status = 'open'`,
        )
      ).map((r) => r.id),

    /** Replays of `player` that a new one of `ref` pushes out. */
    async crowded({ game, series, key }: EntryRef, player: string, most: number) {
      await store.guard(`replays:${player}`);
      const rows = await store.all<{ id: string; game: string; series: string; entry: string }>(
        `SELECT m.id, m.game, m.series, m.entry ${MINE} AND ${ARCHIVED} AND ${KEPT}
         ORDER BY m.touched DESC, m.arrival DESC, m.id DESC`,
        player,
      );
      const same = (r: (typeof rows)[number]) =>
        r.game === game && r.series === series && r.entry === key;
      return [...rows.filter(same), ...rows.filter((r) => !same(r)).slice(most)];
    },

    // Versions in use.
    inUse: () =>
      store.all<{ game: string; version: string; digest: string | null }>(
        `SELECT DISTINCT m.game, m.version, r.digest FROM matches m
         LEFT JOIN match_rules r ON r.version = m.version WHERE m.state IS NOT NULL`,
      ),
    async addRules(v: string, digest: string) {
      await store.run(
        'INSERT INTO match_rules (version, digest) VALUES (?, ?) ON CONFLICT DO NOTHING',
        v,
        digest,
      );
    },
    carry: (game: string, from: string, to: string, r: Room) =>
      update({ where: 'm.game = ? AND m.version = ?', args: [game, from] }, 'version = ?', [to], r),

    // Bulk changes.
    /** The `arrival` of the newest match. */
    newest: async () =>
      (await store.get<{ n: number }>('SELECT coalesce(max(arrival), 0) AS n FROM matches'))!.n,
    /** One batch of a job. True while more is left. */
    async work(j: Job, r: Room): Promise<boolean> {
      if (j.kind === 'unrank') return update(scope(j), 'ranked = 0', [], r);
      if (j.kind === 'discard') return remove(scope(j), r);
      if (await update(scope(j), "status = 'closed', ended = ?", [j.at], r)) return true;
      const w = { where: 'game = ?', args: [j.game] };
      if (await clearContent(j.game, r)) return true;
      return clear('played_entries', 'game, series, key', w, r);
    },
    async owe(j: Job) {
      await insertRows(store, 'match_jobs', [{ ...j }]);
      changed(j.match ?? undefined);
    },
    jobs: () => store.all<Job>('SELECT * FROM match_jobs ORDER BY at, id'),
    async done(j: Job) {
      await store.run('DELETE FROM match_jobs WHERE id = ?', j.id);
    },
    async unplay(game: string, series: string, keys: string[]) {
      await store.run(
        'DELETE FROM played_entries WHERE game = ? AND series = ? AND key IN (?)',
        game,
        series,
        keys,
      );
    },
    /** Which of these entries have replays. */
    replayed: async (game: string, series: string, keys: string[]) =>
      (
        await store.all<{ entry: string }>(
          `SELECT DISTINCT m.entry FROM matches m WHERE m.game = ? AND m.series = ? AND m.entry IN (?) AND ${ARCHIVED}`,
          game,
          series,
          keys,
        )
      ).map((r) => r.entry),

    // Deleting accounts.
    openOf: async (player: string) =>
      (
        await store.all<{ id: string }>(
          `SELECT id FROM matches WHERE status = 'open' AND id IN (${SEATED})`,
          player,
        )
      ).map((r) => r.id),
    async forget(player: string, t: number) {
      await store.run(
        `DELETE FROM matches WHERE id IN (SELECT m.id FROM matches m WHERE m.id IN (${SEATED}) AND NOT ${SHARED})`,
        player,
        player,
      );
      await store.run(
        `UPDATE matches SET status = 'closed', ended = ? WHERE status = 'open' AND id IN (${SEATED})`,
        t,
        player,
      );
      // Shared matches keep their result but lose the state that names the player.
      await store.run(`DELETE FROM match_moves WHERE match IN (${SEATED})`, player);
      await store.run(`DELETE FROM match_content WHERE match IN (${SEATED})`, player);
      await store.run(`UPDATE matches SET state = NULL, apart = 0 WHERE id IN (${SEATED})`, player);
      await store.run(
        "UPDATE match_seats SET player = NULL, name = 'Former player' WHERE player = ?",
        player,
      );
      await store.run('DELETE FROM daily_attempts WHERE player = ?', player);
      changed();
    },
    forgetSome,
  };
}
