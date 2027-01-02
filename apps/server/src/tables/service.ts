import { randomInt } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  allowance,
  BOT_STRENGTHS,
  billingOn,
  botName,
  botsFor,
  can,
  type FlagClient,
  GAME_GONE,
  type GameDetail,
  inForce,
  isPace,
  type LiveMatch,
  lineup,
  lineupSeats,
  MATCHMAKING_LIMITS,
  matchBots,
  movesAhead,
  nameKey,
  type OpenTable,
  type Partner,
  type PeerAction,
  peopleNeeded,
  TABLE_BARRED,
  TABLE_ELSEWHERE,
  TABLE_GONE,
  type Table,
  type TableAction,
  type TableBots,
  type TableBrief,
  type TableInvite,
  type TablePace,
  type TableSummary,
  UNHURRIED_DAYS,
  UNHURRIED_KEEP_DAYS,
  UNKNOWN_CLIENT,
  unheldGrant,
  usedUpWords,
} from 'zolvery/platform';
import {
  dealTeams,
  ExecError,
  fits,
  hasTables,
  isVersus,
  type Manifest,
  moveToTeam,
  mustTrade,
  ranks,
  resolveSettings,
  type Settings,
  seatsFit,
  seatsFor,
  shuffleTeams,
  teamOf,
} from 'zolvery/runtime';
import { ACCESS, type App, BLOCKS, billing, GUEST_PLAYERS, PLAYERS, seenBy } from '../core/app';
import { BUDGET } from '../core/config';
import { usedUp as exhausted, HttpError, noRoom, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { cache, gameFor, listeners, namer, serializer } from '../core/shared';
import type { LiveSocket } from '../core/socket';
import { inBatches, insertRows, isStoreError } from '../core/store';
import { FRIENDS } from '../friends/service';
import { MATCHES, type MatchRecord, type Player, vacantSeats } from '../matches/service';
import { LISTINGS } from '../publish/service';
import {
  type Gathering,
  type Happening,
  type RecentTable,
  type TableEvent,
  type TableSetup,
  type Tables,
  upNow,
} from './events';
import { createInvites, INVITE_LIMITS } from './invites';
import { createPeers, type Endpoint } from './peers';

const MINUTE = 60_000;
const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** About 60 random bits, in letters and digits that every messenger links whole. */
const newId = () => Array.from({ length: 10 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('');
export const TABLE_LIMITS = {
  /** How long a player may hold up a match before the others can claim a forfeit. */
  claimMs: 3 * MINUTE,
  /** Tables without a match in progress last this long after their last change. */
  idleMs: 24 * 60 * MINUTE,
  /** Tables one player may be waiting or playing at. */
  perPlayer: 8,
  /** The same three at unhurried tables, which are counted apart. */
  unhurried: {
    claimMs: UNHURRIED_DAYS * 1440 * MINUTE,
    idleMs: UNHURRIED_KEEP_DAYS * 1440 * MINUTE,
    perPlayer: unheldGrant('table.unhurried') as number,
  },
  /** Open sockets, leaving the rest of the connection budget to requests. */
  sockets: 120,
  guestSockets: 20,
  /** Guest sockets from one client address. */
  guestSocketsPerClient: 6,
  socketsPerPlayer: 4,
  /** Watchers at one table who aren't seated there. */
  watchers: 10,
  /** Tables deleted in one transaction, since each takes its players and invitations along. */
  batch: 20,
  /** Most tables `recent` lists. */
  recent: 50,
};

export const TABLES_SQL = `
CREATE TABLE tables (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  host TEXT NOT NULL,
  settings TEXT NOT NULL,
  match TEXT,
  touched INTEGER NOT NULL
);
CREATE INDEX tables_touched ON tables (touched);
CREATE INDEX tables_game ON tables (game);
CREATE INDEX tables_match ON tables (match);
CREATE TABLE table_players (
  tbl TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
  player TEXT NOT NULL,
  pos INTEGER NOT NULL,
  ready INTEGER NOT NULL,
  PRIMARY KEY (tbl, player)
);
CREATE INDEX table_players_player ON table_players (player);
`;

/** Casual tables, whether devices may run their matches, and the bots that fill their seats. */
export const CASUAL_TABLES_SQL = `
ALTER TABLE tables ADD COLUMN casual INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tables ADD COLUMN direct INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tables ADD COLUMN bots TEXT;
`;

/** Set once the host removed a guest, after which no new guest joins. */
export const GUEST_TABLES_SQL = `
ALTER TABLE tables ADD COLUMN closed_to_guests INTEGER NOT NULL DEFAULT 0;
`;

/** Set at tables where each turn may wait days. */
export const PACE_SQL = `
ALTER TABLE tables ADD COLUMN unhurried INTEGER NOT NULL DEFAULT 0;
`;

/** Set while a guest hosts the table, to count such tables cheaply. */
export const GUEST_HOSTS_SQL = `
ALTER TABLE tables ADD COLUMN guest_host INTEGER NOT NULL DEFAULT 0;
CREATE INDEX tables_guest_host ON tables (guest_host) WHERE guest_host = 1;
`;

/** How many people an invitation's first match waits for. Null at other tables. */
export const INVITATION_SQL = `
ALTER TABLE tables ADD COLUMN size INTEGER;
`;

/** The team a player chose in a game with teams. */
export const TEAMS_SQL = `
ALTER TABLE table_players ADD COLUMN team INTEGER;
`;

/** Deleted games whose tables are still being removed. */
export const DROPPED_SQL = `
CREATE TABLE dropped_games (game TEXT PRIMARY KEY);
`;

/** Set at tables Zolvery filled with players who were looking for a game. */
export const MATCHED_SQL = `
ALTER TABLE tables ADD COLUMN matched INTEGER;
`;

const clampSeats = (m: Manifest, n: number) => seatsFor(m, Math.max(2, n));

type Sitter = { id: string; ready: boolean; team?: number };

interface Row {
  id: string;
  game: string;
  host: string;
  settings: Settings;
  match: string | null;
  /** The match as stored, which outlasts a lapsed invitation. */
  held: string | null;
  touched: number;
  casual: boolean;
  direct: boolean;
  bots: TableBots | null;
  closed_to_guests: number;
  unhurried: boolean;
  /** What the host chose for `direct`, which unhurried tables set aside. */
  wired: boolean;
  size: number | null;
  matched: boolean;
  /** Seats of the match in progress that wait for someone to accept. */
  vacant: number[];
  players: Sitter[];
  record: MatchRecord | null;
  status: Table['status'];
}

interface Watcher {
  actor: Actor;
  socket: LiveSocket;
  since: number;
  /** Whether the session that opened the socket still stands. */
  valid?: () => boolean | Promise<boolean>;
  /** True while the page is out of sight. */
  away?: boolean;
  /** Set when this device can connect to others directly. */
  peer?: Endpoint;
}

interface Room {
  watchers: Set<Watcher>;
  /** The table's game, once read. */
  game?: string;
  /** The match being followed. */
  match: string | null;
  stop?: () => void;
  busy: boolean;
  again: boolean;
}

/** Someone left a table between reading it and writing to it. */
class Shifted extends HttpError {
  constructor() {
    super(409, 'A player left. Try again.');
  }
}

export async function createTables(app: App, now = () => Date.now()) {
  const { store } = app;
  const L = TABLE_LIMITS;
  const G = BUDGET.guests;
  const matches = app.services.get(MATCHES);
  const accounts = app.services.get(PLAYERS);
  const blocks = app.services.get(BLOCKS);
  const serial = serializer();
  /** One opening at a time for each player. Taken before `serial`, never inside it. */
  const opening = serializer();
  const rooms = new Map<string, Room>();
  let sockets = 0;
  let rev = now();
  const invites = createInvites(store, now);
  const paceOf = (unhurried: boolean) => (unhurried ? L.unhurried : L);
  const guestOpens = limiter(G.opensPerHour, 60 * MINUTE);
  const guestMatches = limiter(G.onlyMatchesPerHour, 60 * MINUTE);
  const acts = limiter(90, MINUTE);
  const guestActs = app.clientLimit(G.actionsPerClient, MINUTE);
  /** Counts an action against the player's limits, and with `req` a guest's address. */
  const pace = (actor: Actor, req?: IncomingMessage) => {
    acts(actor.id!);
    if (actor.guest && req) guestActs(req);
  };
  const paced = (t: Row) => (t.unhurried ? { pace: 'unhurried' as const } : {});

  /** A table and who sits at it, read together. */
  async function stored(id: string) {
    const rows = await store.all<any>(
      `SELECT t.*, p.player AS sitter, p.ready, p.team FROM tables t
       LEFT JOIN table_players p ON p.tbl = t.id WHERE t.id = ? ORDER BY p.pos`,
      id,
    );
    if (!rows.length) return null;
    const { sitter: _, ready: __, team: ___, ...row } = rows[0];
    const sitters = rows.flatMap((r) =>
      r.sitter === null ? [] : [{ player: r.sitter as string, ready: r.ready, team: r.team }],
    );
    return { row, sitters };
  }

  async function get(id: string): Promise<Row | null> {
    const found = await stored(id);
    if (!found) return null;
    const { row, sitters } = found;
    let record = row.match ? await matches.get(row.match) : null;
    const last = Math.max(row.touched, record?.endedAt ?? record?.touchedAt ?? 0);
    const vacant = record && row.size ? vacantSeats(record) : [];
    // An invitation nobody accepted before its match closed waits again.
    const lapsed = vacant.length > 0 && record!.status !== 'open';
    if (lapsed) record = null;
    const match = lapsed ? null : row.match;
    const status = !match ? 'waiting' : record?.status === 'open' ? 'playing' : 'over';
    if (status !== 'playing' && last < now() - paceOf(!!row.unhurried).idleMs) return null;
    return {
      ...row,
      match,
      held: row.match,
      vacant: record ? vacant : [],
      settings: JSON.parse(row.settings),
      casual: !!row.casual,
      direct: !!row.direct && !row.unhurried,
      wired: !!row.direct,
      unhurried: !!row.unhurried,
      matched: !!row.matched,
      bots: row.bots ? JSON.parse(row.bots) : null,
      players: sitters
        // Players of a lapsed match are ready for the next.
        .map((p) => ({
          id: p.player,
          ready: lapsed || !!p.ready,
          ...(p.team === null ? {} : { team: p.team as number }),
        })),
      record,
      status,
    };
  }
  const need = async (id: string) => {
    const t = await get(id);
    if (!t) throw new HttpError(404, 'This table has closed');
    return t;
  };

  /** Settings that still fit, in case the game was republished. */
  const settingsFor = (game: GameDetail, saved: Settings): Settings => {
    const out = resolveSettings(game.manifest.settings);
    for (const [k, def] of Object.entries(game.manifest.settings))
      if (Object.hasOwn(saved, k) && fits(def, saved[k])) out[k] = saved[k];
    return out;
  };
  const checked = (game: GameDetail, given: unknown): Settings => {
    try {
      return resolveSettings(game.manifest.settings, (given ?? {}) as Settings);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  };

  /** Casual unless ranked play was asked for and the game has it. */
  const casualFor = (game: GameDetail, want: unknown) => {
    if (want !== undefined && typeof want !== 'boolean')
      throw new HttpError(400, 'casual is true or false');
    return want !== false || !ranks(game.manifest, 'online');
  };
  /** Whether the owner's plan decides where live casual tables run. */
  const planned = () => billing(app).enabled;
  /** Whether an owner may have the server run their live casual tables. */
  const privy = async (owner: string) => {
    const a = await accounts.get(owner);
    return !!a && can(a, 'table.private');
  };
  const directFor = (game: GameDetail, want: unknown, fallback = true) => {
    if (want !== undefined && typeof want !== 'boolean')
      throw new HttpError(400, 'direct is true or false');
    if (isVersus(game.manifest)) {
      if (want === false) throw new HttpError(409, "This game always runs on players' devices");
      return true;
    }
    return want ?? fallback;
  };
  /** Whether the next match here runs on players' devices. */
  const directAt = async (t: Row, game: GameDetail) =>
    isVersus(game.manifest) ||
    (!t.matched && t.casual && (t.direct || (!t.unhurried && planned() && !(await privy(t.host)))));
  /** Whether devices run the next match here alone. */
  const aloneAt = async (t: Row, game: GameDetail) =>
    isVersus(game.manifest) || (planned() && (await directAt(t, game)));

  /** Server-run matches an owner may still start today, or null without a limit. */
  async function left(owner: string) {
    const a = await accounts.get(owner);
    return a ? await billing(app).left(a, 'table.matches') : null;
  }
  const usedUp = (owner: string, me: string | undefined) =>
    owner === me
      ? usedUpWords('table.matches', 0)
      : "This table's host has started all of today's games that Zolvery runs.";
  const spent = (owner: string, me: string | undefined) =>
    owner === me ? exhausted('table.matches', 0) : new HttpError(429, usedUp(owner, me), 'limit');
  /** Whether the asked pace is unhurried. */
  const unhurriedFor = (game: GameDetail, want: unknown, fallback = false) => {
    if (want !== undefined && !isPace(want)) throw new HttpError(400, 'pace is live or unhurried');
    if (isVersus(game.manifest)) {
      if (want === 'unhurried') throw new HttpError(409, 'This game is played live');
      return false;
    }
    return want === undefined ? fallback : want === 'unhurried';
  };
  /** Bots that still fit, in case the game was republished. */
  const botsOf = (t: Row, { manifest: m }: GameDetail): TableBots | null => {
    if (!t.casual || !m.hasBot) return null;
    // Teams are always even, so bots fill whatever seats people leave.
    if (m.teams)
      return { strength: t.bots?.strength ?? 'medium', seats: clampSeats(m, t.bots?.seats ?? 0) };
    return t.bots ? { strength: t.bots.strength, seats: clampSeats(m, t.bots.seats) } : null;
  };
  // Team games round an odd count up to even teams.
  const seatsIn = (m: GameDetail['manifest'], n: number) =>
    n === clampSeats(m, n) || (!!m.teams && n >= m.seats.min && n <= m.seats.max);
  const checkedBots = ({ manifest: m }: GameDetail, given: any): TableBots | null => {
    if (given === null) return null;
    if (!m.hasBot) throw new HttpError(400, 'This game has no bots');
    if (typeof given !== 'object' || !BOT_STRENGTHS.includes(given.strength))
      throw new HttpError(400, 'Unknown bot strength');
    const seats = given.seats ?? m.seats.max;
    if (!Number.isInteger(seats) || !seatsIn(m, seats))
      throw new HttpError(400, 'Wrong number of seats');
    return { strength: given.strength, seats: clampSeats(m, seats) };
  };

  /** How many people an invitation's first match waits for, or null. */
  const sizeOf = (t: Row, game: GameDetail) =>
    t.size && t.unhurried ? clampSeats(game.manifest, t.size) : null;
  const checkedSize = ({ manifest: m }: GameDetail, given: unknown, unhurried: boolean) => {
    if (given === undefined || given === null) return null;
    if (!unhurried) throw new HttpError(400, 'Only turn-based games wait for a number of players');
    if (typeof given !== 'number' || !Number.isInteger(given) || !seatsIn(m, given))
      throw new HttpError(400, 'Wrong number of players');
    return clampSeats(m, given);
  };
  const setSize = async (id: string, size: number | null) =>
    store.run('UPDATE tables SET size = ? WHERE id = ?', size, id);
  /** Seats free for someone new. */
  function freeAt(t: Row, game: GameDetail) {
    if (t.matched) return 0;
    if (t.status === 'playing') return t.vacant.length;
    const most = (t.status === 'waiting' && sizeOf(t, game)) || game.manifest.seats.max;
    return Math.max(0, most - t.players.length);
  }

  const touch = async (id: string) =>
    store.run('UPDATE tables SET touched = ? WHERE id = ?', now(), id);

  /** The teams of the next match, in a game that has them. */
  const teamsAt = (t: Row, game: GameDetail, players = t.players) =>
    lineup(
      game.manifest,
      players,
      botsOf(t, game),
      (t.status === 'waiting' && sizeOf(t, game)) || 0,
    );
  /** The bots a table shows. With teams, `seats` is how many the next match has. */
  function shownBots(t: Row, game: GameDetail): TableBots | null {
    const bots = botsOf(t, game);
    return bots && game.manifest.teams ? { ...bots, seats: teamsAt(t, game).seats } : bots;
  }
  /** Players with the team each will play for. */
  function teamed(t: Row, game: GameDetail): Sitter[] {
    if (!game.manifest.teams) return t.players.map(({ id, ready }) => ({ id, ready }));
    const { teams } = teamsAt(t, game);
    return t.players.map((p) => ({ ...p, team: teams.findIndex((x) => x.includes(p)) }));
  }

  async function seat(id: string, players: Row['players']) {
    await store.tx(async () => {
      await store.run('DELETE FROM table_players WHERE tbl = ?', id);
      await insertRows(
        store,
        'table_players',
        players.map((p, i) => ({
          tbl: id,
          player: p.id,
          pos: i,
          ready: +p.ready,
          team: p.team ?? null,
        })),
      );
      await touch(id);
    });
  }

  /**
   * Writes what was decided from `t`. Hiding, blocking, and deleting players change
   * tables outside `serial`, so this throws unless the same people still sit there.
   */
  const change = <T>(t: Row, work: () => Promise<T>) =>
    store.tx(async () => {
      // Writing first makes overlapping transactions on this table conflict.
      await touch(t.id);
      const found = await stored(t.id);
      if (!found) throw new HttpError(404, 'This table has closed');
      const { row, sitters } = found;
      if (
        row.host !== t.host ||
        row.match !== t.held ||
        sitters.length !== t.players.length ||
        sitters.some((p, i) => p.player !== t.players[i].id)
      )
        throw new Shifted();
      return work();
    });

  const isGuest = async (id: string) => !!(await accounts.get(id))?.guest;
  /** What `can()` needs to know about joining this table. */
  const at = (t: Row, game: GameDetail) => ({ ...game, casual: t.casual });
  const takesGuests = (t: Row) => t.casual && !t.closed_to_guests && !t.matched;
  const shut = async (id: string) =>
    store.run('UPDATE tables SET closed_to_guests = 1, touched = ? WHERE id = ?', now(), id);

  /** What `can()` needs to know about hosting this table. */
  const hosting = (t: Row) => ({ ownerId: t.host, casual: t.casual, unhurried: t.unhurried });
  const markHost = async (id: string, guest: boolean) =>
    store.run('UPDATE tables SET guest_host = ? WHERE id = ?', +guest, id);

  /**
   * Removes a player. The next account holder in line hosts. Without one, the
   * next guest hosts a casual unhurried table, and any other table closes.
   */
  async function drop(id: string, player: string) {
    await store.tx(async () => {
      await store.run('DELETE FROM table_players WHERE tbl = ? AND player = ?', id, player);
      await invites.withdraw(id, player);
      const left = await store.all<{ player: string }>(
        'SELECT player FROM table_players WHERE tbl = ? ORDER BY pos',
        id,
      );
      const held = !!(await store.get(
        'SELECT 1 FROM tables WHERE id = ? AND casual = 1 AND unhurried = 1',
        id,
      ));
      const next =
        (await sequential.find(left, async (p) => !(await isGuest(p.player)))) ??
        (held ? left[0] : undefined);
      if (!next) {
        await store.run('DELETE FROM tables WHERE id = ?', id);
        return;
      }
      if (
        (
          await store.run(
            'UPDATE tables SET host = ? WHERE id = ? AND host = ?',
            next.player,
            id,
            player,
          )
        ).changes
      )
        await markHost(id, await isGuest(next.player));
      await touch(id);
    });
  }

  /** Why `viewer` may not be at this table, or null when they may. */
  async function barred(t: Row, viewer: string | null): Promise<string | null> {
    if (!viewer) return null;
    // Read again, since a socket outlives the actor it opened with.
    if ((await accounts.get(viewer))?.hidden)
      return 'Online tables are off while your account is hidden.';
    const other = await sequential.find(
      t.players,
      async (p) => p.id !== viewer && (await blocks.apart(viewer, p.id)),
    );
    if (!other) return null;
    return (await blocks.blocked(viewer)).has(other.id)
      ? 'You blocked someone at this table. Unblock them from your account to join.'
      : "You can't join this table.";
  }
  const admit = async (t: Row, viewer: string | null) => {
    const why = await barred(t, viewer);
    if (why) throw new HttpError(403, why);
    return t;
  };

  /**
   * Takes a player out of a table at once. They forfeit a match in progress
   * when `forfeits` is set; otherwise it ends without a result.
   */
  async function evict(id: string, player: string, forfeits = false) {
    await store.tx(async () => {
      const match = (
        await store.get<{ match: string | null }>('SELECT match FROM tables WHERE id = ?', id)
      )?.match;
      // Closing a match tells watchers, so the seat goes first.
      await drop(id, player);
      const r = match ? await matches.get(match) : null;
      if (r?.status !== 'open') return;
      await store.run('UPDATE table_players SET ready = 0 WHERE tbl = ?', id);
      if (forfeits && !vacantSeats(r).length) await matches.concede(r.id, player);
      else await matches.close(r.id);
    });
  }

  const recentOf = async (player: string) =>
    store.all<{ tbl: string; unhurried: number }>(
      `SELECT p.tbl, t.unhurried FROM table_players p JOIN tables t ON t.id = p.tbl
       WHERE p.player = ? ORDER BY t.touched DESC LIMIT 100`,
      player,
    );
  const tablesOf = async (player: string) =>
    await sequential.flatMap(await recentOf(player), async ({ tbl }) => (await get(tbl)) ?? []);

  /** Whether a moderator unlisted the table's game and `player` can't reach it now. */
  const away = async (t: Row, player: string, actor?: Actor) => {
    const game = await app.services.find(LISTINGS)?.withheld(t.game);
    if (!game) return false;
    const a = actor ?? (await accounts.get(player));
    return !a || !can(a, 'game.view', game);
  };
  const active = async (player: string, actor?: Actor) =>
    await sequential.filter(
      await tablesOf(player),
      async (t) => t.status !== 'over' && !(await away(t, player, actor)),
    );
  /** How many tables at this pace the player may be at, and whether their plan decides. */
  async function mostFor(player: string, unhurried: boolean) {
    const a = await accounts.get(player);
    if (a?.guest) return { most: unhurried ? G.unhurriedTables : G.tables, by: null };
    if (unhurried && a && inForce(a, 'table.unhurried'))
      return { most: allowance(a, 'table.unhurried')!, by: a };
    return { most: paceOf(unhurried).perPlayer, by: null };
  }
  async function held(player: string, unhurried: boolean, most: number) {
    let n = 0;
    for (const r of await recentOf(player)) {
      if (n >= most) break;
      if (!!r.unhurried !== unhurried) continue;
      const t = await get(r.tbl);
      if (t && t.status !== 'over' && !(await away(t, player))) n++;
    }
    return n;
  }
  async function full(player: string, unhurried: boolean) {
    const { most } = await mostFor(player, unhurried);
    return (await held(player, unhurried, most)) >= most;
  }
  const room = async (player: string, unhurried: boolean) => {
    const { most, by } = await mostFor(player, unhurried);
    if ((await held(player, unhurried, most)) < most) return;
    const why = 'You have too many tables open. Finish or leave one first.';
    throw by ? noRoom(by, 'table.unhurried', most, why) : new HttpError(409, why);
  };
  app.onStart(() => {
    billing(app).provide('table.matches', { counted: true });
    billing(app).provide('table.unhurried', { used: (a, most) => held(a.id!, true, most) });
  });
  const guardRoom = (player: string) => store.guard(`tables:${player}`);
  /** `room` inside the transaction that adds a table for `player`. */
  const makeRoom = async (player: string, unhurried: boolean) => {
    await guardRoom(player);
    await room(player, unhurried);
  };
  /** Throws inside a transaction unless `player` may still sit down at `t`. */
  async function mayJoin(t: Row, player: string) {
    if (!(await accounts.get(player))) throw new HttpError(401, 'Sign in first');
    await admit(t, player);
  }

  /** Other tables rank every match that can count, so this one outlived a reset of the boards. */
  const outlived = (r: MatchRecord | null) =>
    !!r && !r.ranked && !r.casual && ranks(r.manifest, 'online');
  /** Whether players may ask for the next match. */
  const renewable = (t: Row) =>
    t.status === 'over' || (t.status === 'playing' && outlived(t.record));

  /** The player the viewer is waiting on, and from when they may claim. */
  function claimFor(
    r: MatchRecord | null,
    viewer: string | null,
    wait = L.claimMs,
  ): Table['claim'] {
    if (!viewer || r?.status !== 'open' || !r.match) return null;
    const me = r.seats.findIndex((s) => s.player === viewer);
    if (me < 0 || r.match.turn.includes(me)) return null;
    const n = r.manifest.teams?.length;
    // A teammate's forfeit would cost the claimer the game.
    const rival = (s: number) => !n || teamOf(s, n) !== teamOf(me, n);
    const slow = r.match.turn
      .filter(rival)
      .map((s) => r.seats[s].player)
      .find((p) => p);
    if (!slow) return null;
    const past = r.manifest.carryOn;
    if (past) {
      // Unhurried tables keep their own, longer wait.
      const after = wait === L.claimMs ? past * 1000 : wait;
      return { player: slow, at: r.touchedAt + after, carryOn: true };
    }
    return { player: slow, at: r.touchedAt + wait };
  }

  /** `claimFor` at this table. Someone matched who never moves is waited for less long. */
  async function claimAt(t: Row, viewer: string | null): Promise<Table['claim']> {
    const r = t.record;
    if (r && t.matched && r.device) return peers.claim(r.id, viewer);
    const claim = claimFor(r, viewer, paceOf(t.unhurried).claimMs);
    if (!claim || !r || !t.matched || (await matches.mover(r.id)) !== null) return claim;
    const soon = r.touchedAt + MATCHMAKING_LIMITS.noShowMs[t.unhurried ? 'unhurried' : 'live'];
    return { ...claim, at: Math.min(claim.at, soon) };
  }

  async function look(t: Row, game: GameDetail, viewer: string | null, at = ++rev) {
    let match: LiveMatch | null = null;
    if (t.record?.match && t.record.status !== 'closed') {
      try {
        match = await matches.view(t.record, viewer);
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 410)) throw e;
        await matches.abandon(t.record.id);
        t = await need(t.id);
      }
    }
    const here = new Set([...(rooms.get(t.id)?.watchers ?? [])].map((w) => w.actor.id));
    const gone = (t.record?.seats ?? []).filter(
      (s, i) => !s.bot && !t.vacant.includes(i) && !t.players.some((p) => p.id === s.player),
    );
    const name = await namer(app, [
      ...t.players.map((p) => p.id),
      ...gone.flatMap((s) => (s.player ? [s.player] : [])),
    ]);
    const table: Table = {
      id: t.id,
      game: t.game,
      version: game.version,
      rev: at,
      status: t.status,
      host: t.host,
      settings: settingsFor(game, t.settings),
      players: await sequential.map(teamed(t, game), async (p) => ({
        ...p,
        name: name(p.id),
        here: here.has(p.id),
        ...(t.casual && (await isGuest(p.id)) ? { guest: true as const } : {}),
      })),
      left: gone.map((s) => (s.player ? name(s.player) : s.name)),
      match,
      ranked: t.record ? t.record.ranked : !t.casual && ranks(game.manifest, 'online'),
      reset: outlived(t.record),
      claim: await claimAt(t, viewer),
      casual: t.casual,
      direct: t.status === 'playing' && t.record ? t.record.direct : await directAt(t, game),
      bots: shownBots(t, game),
    };
    if (t.status === 'playing' ? t.record?.device : await aloneAt(t, game)) table.device = true;
    if (t.status === 'over' && t.record?.device && (await peers.disputed(t.record.id)))
      table.disputed = true;
    if (t.matched) table.matched = true;
    if (viewer === t.host && !table.device && !t.matched) {
      const quota = await left(t.host);
      if (quota) table.allowance = quota;
    }
    if (takesGuests(t)) table.guests = true;
    if (t.unhurried) {
      table.pace = 'unhurried';
    }
    const mover = match && t.record ? await matches.mover(t.record.id) : null;
    if (mover !== null) table.mover = mover;
    const size = sizeOf(t, game);
    if (t.vacant.length)
      table.invitation = { players: t.players.length + t.vacant.length, open: t.vacant };
    else if (size && t.status === 'waiting') table.invitation = { players: size };
    const direct = await peers.of(t.record, viewer);
    if (direct) table.peers = direct;
    if (viewer && !t.players.some((p) => p.id === viewer)) {
      const from = await invites.from(t.id, viewer);
      if (from) table.invitedBy = (await namer(app, [from]))(from);
    }
    return table;
  }

  // Pushing changes to watchers.

  function follow(id: string, r: Room, match: string | null) {
    if (r.match === match) return;
    r.stop?.();
    r.match = match;
    r.stop = match ? matches.subscribe(match, async () => changed(id)) : undefined;
  }

  async function push(id: string, r: Room) {
    const t = await get(id);
    const game = t && (await app.catalog.get(t.game));
    // Everyone left meanwhile, and this room is gone.
    if (!r.watchers.size) return;
    if (t) r.game = t.game;
    if (!t || !game) {
      for (const w of r.watchers) w.socket.close(t ? GAME_GONE : TABLE_GONE);
      return;
    }
    follow(id, r, t.match);
    await peers.settle(id, t.record);
    const at = ++rev;
    // Everyone outside the match sees the same thing.
    const sent = new Map<string | null, string>();
    for (const w of [...r.watchers]) {
      if (w.valid && !(await w.valid())) {
        // Reconnecting identifies the viewer again.
        w.socket.close();
        continue;
      }
      if (!can(w.actor, 'game.view', await seenBy(app, w.actor, game))) {
        w.socket.close(TABLE_GONE);
        continue;
      }
      if (await barred(t, w.actor.id)) {
        w.socket.close(TABLE_BARRED);
        continue;
      }
      const who =
        t.record?.seats.some((s) => s.player && s.player === w.actor.id) ||
        // The host alone hears what is left of their allowance.
        (w.actor.id === t.host && planned())
          ? w.actor.id
          : null;
      let text = sent.get(who);
      if (!text) {
        text = JSON.stringify(await look(t, game, who, at));
        sent.set(who, text);
      }
      if (r.watchers.has(w)) w.socket.send(text);
    }
  }

  /** Sends every watcher the latest state. Changes during a push are folded into one more. */
  function changed(id: string) {
    const r = rooms.get(id);
    if (!r) return;
    if (r.busy) {
      r.again = true;
      return;
    }
    r.busy = true;
    void (async () => {
      do {
        r.again = false;
        await push(id, r).catch((e) => {
          if (!(e instanceof ExecError || e instanceof HttpError)) console.error(e);
          // Reconnecting fetches a fresh copy.
          for (const w of r.watchers) w.socket.close(1013);
        });
      } while (r.again && r.watchers.size);
      r.busy = false;
    })();
  }

  // Telling other features what happens.

  async function brief(t: Row, game: GameDetail): Promise<TableBrief> {
    const r = t.record && t.record.status !== 'closed' ? t.record : null;
    const name = await namer(app, [
      t.host,
      ...t.players.map((p) => p.id),
      ...(r?.seats ?? []).flatMap((s) => s.player ?? []),
    ]);
    const pace: TablePace = t.unhurried ? 'unhurried' : 'live';
    return {
      id: t.id,
      game: t.game,
      title: game.manifest.name,
      pace,
      status: t.status,
      host: { id: t.host, name: name(t.host) },
      players: t.players.map((p) => ({ id: p.id, ready: p.ready, name: name(p.id) })),
      free: freeAt(t, game),
      match: r && {
        id: r.id,
        seq: r.match?.seq ?? 0,
        seats: r.seats.map((s, i) => ({
          player: s.player,
          name: s.player ? name(s.player) : s.name,
          bot: !!s.bot,
          ...(t.vacant.includes(i) ? { open: true as const } : {}),
        })),
        turn: r.status === 'open' ? [...(r.match?.turn ?? [])] : [],
        mover: await matches.mover(r.id),
        at: r.endedAt ?? r.touchedAt,
        winners: r.result ? [...r.result.winners] : null,
        ...(r.result?.forfeit !== undefined ? { forfeit: r.result.forfeit } : {}),
        ...(r.manifest.coop || r.result?.coop ? { coop: true as const } : {}),
        ...(r.result?.coop ? { outcome: r.result.coop } : {}),
      },
    };
  }

  const heard = listeners<[TableEvent, TableSetup]>();
  let telling = true;
  let told: Promise<unknown> = Promise.resolve();
  /** The player acting at each table now. */
  const acting = new Map<string, string>();
  async function happened(id: string, what: Happening, before: number | null = null) {
    if (!telling || !heard.size) return;
    // Read now, so the event shows the table as it stood, and tell in the order asked.
    const read = get(id);
    read.catch(() => {});
    told = told.then(async () => {
      try {
        const t = await read;
        const game = t && (await app.catalog.get(t.game));
        if (!t || !game || !telling) return;
        await heard.tell({ ...what, table: await brief(t, game) } as TableEvent, {
          ranked: !t.casual,
          startedAt: t.record?.startedAt ?? null,
          before,
        });
      } catch (e) {
        console.error(e);
      }
    });
    await read;
  }
  matches.onMove(async (after, before) => {
    if (after.solo || !heard.size) return;
    const id = (await store.get<{ id: string }>('SELECT id FROM tables WHERE match = ?', after.id))
      ?.id;
    if (!id) return;
    if (after.result) {
      const seat = after.result.forfeit ?? (await matches.mover(after.id));
      return happened(
        id,
        { kind: 'over', by: seat === null ? null : after.seats[seat].player },
        before.touchedAt,
      );
    }
    const was = upNow(before);
    const players = upNow(after).filter((p) => !was.includes(p));
    if (players.length) await happened(id, { kind: 'turn', players }, before.touchedAt);
  });

  /** Throws when a guest has played enough for now. True for a guest. */
  async function guestMay(t: Row, id: string) {
    if (!(await isGuest(id))) return false;
    if (!t.casual) throw new HttpError(409, 'Ranked games need everyone here to have an account');
    const n = await matches.count(id, now() - 60 * MINUTE);
    if (n.all >= G.matches || n.recent >= G.matchesPerHour)
      throw new HttpError(
        429,
        `${(await accounts.get(id))!.name} has played a lot as a guest. Create an account to keep playing.`,
      );
    return true;
  }

  /** Whose allowance a match at a matched table counts against: whoever has the most left. */
  async function payerAt(t: Row, players: Row['players']) {
    if (!planned() || (await left(t.host)) === null) return t.host;
    let best = t.host;
    let most = -1;
    for (const p of players) {
      const n = (await left(p.id))?.left ?? Infinity;
      if (n > most) [best, most] = [p.id, n];
    }
    return best;
  }

  /** Starts a match. `ahead` holds that many more seats for people yet to accept. */
  async function begin(t: Row, game: GameDetail, players: Row['players'], ahead = 0) {
    if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
    const bots = botsOf(t, game);
    const min = peopleNeeded(game.manifest, bots, players.length + ahead, t.matched);
    if (players.length + ahead < min) throw new HttpError(409, `This game needs ${min} players`);
    if (players.length > game.manifest.seats.max)
      throw new HttpError(409, 'There are too many players for this game');
    const guests = (await sequential.filter(players, async (p) => guestMay(t, p.id))).length;
    if (guests === players.length) {
      try {
        guestMatches('all');
      } catch {
        throw new HttpError(
          429,
          'Guests are starting a lot of games. Try again later or create an account.',
        );
      }
    }
    // Each rematch moves the first seat along, within each team where there are teams.
    const turn = <T>(list: T[]) => (t.match && list.length ? [...list.slice(1), list[0]] : list);
    const split = game.manifest.teams ? teamsAt(t, game, players) : null;
    if (split) split.teams = split.teams.map(turn);
    const order = split
      ? lineupSeats({
          ...split,
          teams: split.teams.map((x, team) => x.map((p) => ({ ...p, team }))),
        }).filter((p) => !!p)
      : turn(players);
    const name = await namer(
      app,
      order.map((p) => p.id),
    );
    const settings = settingsFor(game, t.settings);
    const extra = split ? split.seats - order.length : botsFor(order.length, bots);
    const person = (p: Sitter): Player => ({ player: p.id, name: name(p.id) });
    const bot = (i: number): Player => ({
      player: null,
      name: botName(i, extra),
      bot: bots!.strength,
    });
    let added = 0;
    const seats: Player[] = split
      ? lineupSeats(split).map((p) => (p ? person(p) : bot(++added)))
      : order.map(person);
    for (let i = 0; i < ahead; i++)
      seats.push({
        player: null,
        name: game.manifest.coop ? 'Teammate' : 'Opponent',
        vacant: true,
      });
    if (!split) for (let i = 1; i <= extra; i++) seats.push(bot(i));
    const many = isVersus(game.manifest);
    if (many && ahead) throw new HttpError(409, 'This game starts once everyone is here');
    const direct = planned() || many ? await directAt(t, game) : t.direct;
    const device = (planned() || many) && direct;
    const relayed = many && t.matched;
    if (device && (peers.full() || (relayed && peers.realtimeRoom() <= 0)))
      throw new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
    const create = () =>
      matches.create({
        game,
        seats,
        settings,
        daily: false,
        ranked: !t.casual && ranks(game.manifest, 'online'),
        casual: t.casual,
        matched: t.matched,
        direct,
        device,
      });
    const payer = t.matched ? await payerAt(t, players) : t.host;
    const owner = device ? null : await accounts.get(payer);
    const me = acting.get(t.id);
    const made = await (owner
      ? billing(app)
          .spend(owner, 'table.matches', create)
          .catch((e) => {
            throw e instanceof HttpError && e.entitlement === 'table.matches'
              ? spent(payer, me)
              : e;
          })
      : create());
    try {
      await change(t, async () => {
        if (!(await get(t.id))) throw new HttpError(404, 'This table has closed');
        for (const p of order) {
          const a = await accounts.get(p.id);
          if (!a || a.hidden) throw new HttpError(409, 'A player left. Try again.');
          if (t.matched && !t.match) await admit(t, p.id);
        }
        await seat(
          t.id,
          order.map((p) => ({ ...p, ready: false })),
        );
        await store.run(
          'UPDATE tables SET match = ?, settings = ? WHERE id = ?',
          made.id,
          JSON.stringify(settings),
          t.id,
        );
        // Each rematch hands the running of the game to the next player.
        if (relayed && t.match) {
          const i = order.findIndex((p) => p.id === t.host);
          await store.run(
            'UPDATE tables SET host = ? WHERE id = ?',
            order[(i + 1) % order.length].id,
            t.id,
          );
        }
        // An invitation is for its first match only.
        if (t.size && !ahead) await setSize(t.id, null);
        if (t.record) await matches.close(t.record.id);
      });
    } catch (e) {
      if (!isStoreError(e, 'unknown'))
        await matches.close(made.id).catch((err) => console.error(err));
      // The match was made and paid for, so the action isn't tried again.
      throw e instanceof Shifted ? new HttpError(409, e.message) : e;
    }
    if (relayed && t.match) rematches.set(t.id, true);
    // Nobody may be connected, and a match no device takes up still has to close.
    if (device) await peers.settle(t.id, made);
    if (!ahead) await happened(t.id, { kind: 'started', by: acting.get(t.id) ?? null });
  }

  /** Lets the lone host of an invitation move first, where that works. */
  async function beginAhead(id: string, game: GameDetail) {
    const t = await get(id);
    if (t?.status !== 'waiting' || t.players.length !== 1 || botsOf(t, game)) return;
    if (game.manifest.teams) return;
    const size = sizeOf(t, game);
    if (!size || !movesAhead(size, t.casual, game.private)) return;
    try {
      await begin(t, game, t.players, size - 1);
    } catch (e) {
      // The invitation still works, and the match starts once someone accepts.
      if (!(e instanceof HttpError || e instanceof ExecError)) console.error(e);
    }
  }

  /** Starts by itself when a waiting table fills or everyone wants a rematch. */
  async function maybeBegin(id: string, game: GameDetail) {
    const t = await get(id);
    if (!t || (t.status === 'playing' && !renewable(t))) return;
    const n = t.players.length;
    // A full table of teams waits for its host, so the last to join can choose.
    const filled = n === game.manifest.seats.max && !game.manifest.teams;
    const go =
      t.status === 'waiting'
        ? filled || n >= (sizeOf(t, game) ?? Infinity)
        : n >= peopleNeeded(game.manifest, botsOf(t, game), n, t.matched) &&
          t.players.every((p) => p.ready);
    if (!go) return;
    // Whoever joins stays seated when the host has no games left today.
    if (
      (await left(t.matched ? await payerAt(t, t.players) : t.host))?.left === 0 &&
      !(await aloneAt(t, game))
    )
      return;
    await begin(t, game, t.players);
  }

  /** The friends `me` can reach now on `client`. */
  async function friendsOf(me: string, client: FlagClient): Promise<string[]> {
    const friends = app.services.find(FRIENDS);
    const actor = friends?.offered() ? await accounts.get(me) : null;
    return actor ? friends!.of(actor, client) : [];
  }

  /**
   * Friends and people `me` has played with who could join this table, those
   * played with lately first. `only` asks about one player.
   */
  async function partnersOf(
    t: Row,
    game: GameDetail,
    me: string,
    client: FlagClient,
    o: { only?: string; friends?: string[] } = {},
  ): Promise<string[]> {
    const access = game.private ? app.services.find(ACCESS) : undefined;
    const host = access && (await accounts.get(me));
    const friends = new Set(o.friends ?? (await friendsOf(me, client)));
    const played = await matches.partners(me);
    const ids = [
      ...new Set([...(access ? await access.players(game.slug) : []), ...played, ...friends]),
    ].filter((id) => o.only === undefined || id === o.only);
    const fits = async (id: string) => {
      if (id === me || t.players.some((p) => p.id === id)) return false;
      const a = await accounts.get(id);
      if (!a) return false;
      // The maker of a private game can bring in someone new from the table.
      const theirs =
        host && (await access.canGrant(game.slug, host, id))
          ? { ...game, invited: true as const }
          : await seenBy(app, a, game);
      return (
        !a.hidden &&
        can({ ...a, terms: undefined }, 'table.join', { ...theirs, casual: takesGuests(t) }) &&
        !(await barred(t, id))
      );
    };
    const room = { friends: INVITE_LIMITS.friends, others: INVITE_LIMITS.partners };
    const out: string[] = [];
    for (const id of ids) {
      const kind = friends.has(id) ? 'friends' : 'others';
      if (!room.friends && !room.others) break;
      if (room[kind] > 0 && (await fits(id))) {
        out.push(id);
        room[kind]--;
      }
    }
    return out;
  }

  /** Throws unless someone new may sit down. */
  function open(t: Row, game: GameDetail) {
    if (t.matched) throw new HttpError(409, 'This table is only for the players matched here');
    if (freeAt(t, game) > 0) return;
    if (t.status === 'playing') throw new HttpError(409, 'This game has already started');
    throw new HttpError(409, 'This table is full');
  }
  function welcome(t: Row) {
    if (!t.casual) throw new HttpError(403, 'Ranked tables need an account');
    if (!takesGuests(t)) throw new HttpError(403, 'This table needs an account now');
  }

  async function act(
    t: Row,
    game: GameDetail,
    actor: Actor,
    action: TableAction,
    o: any,
    client: FlagClient,
  ) {
    const me = actor.id!;
    const mine = t.players.find((p) => p.id === me);
    if (action === 'join') {
      if (mine) return;
      if (actor.guest) welcome(t);
      requireCan(actor, 'table.join', at(t, game));
      open(t, game);
      if (actor.guest) {
        const name = await namer(
          app,
          t.players.map((p) => p.id),
        );
        if (t.players.some((p) => nameKey(name(p.id)) === nameKey(actor.name)))
          throw new HttpError(409, 'Someone at this table has that name');
      }
      if (t.vacant.length && t.record) {
        const r = t.record;
        await change(t, async () => {
          await mayJoin(t, me);
          await makeRoom(me, t.unhurried);
          await guestMay(t, me);
          await matches.take(r.id, me, (await namer(app, [me]))(me));
          await seat(t.id, [...t.players, { id: me, ready: false }]);
          if (t.vacant.length === 1) await setSize(t.id, null);
          await invites.close(t.id, me);
        });
        await happened(t.id, { kind: 'joined', player: me });
        if (t.vacant.length === 1) await happened(t.id, { kind: 'started', by: me });
        return;
      }
      const joined = [...teamed(t, game), { id: me, ready: true }];
      const next = teamed({ ...t, players: joined }, game);
      await change(t, async () => {
        await mayJoin(t, me);
        await makeRoom(me, t.unhurried);
        await seat(t.id, next);
        await invites.close(t.id, me);
      });
      await happened(t.id, { kind: 'joined', player: me });
      return maybeBegin(t.id, game);
    }
    if (!mine) throw new HttpError(403, "You're not at this table");
    const live = () => {
      if (t.status !== 'playing' || !t.record || o.match !== t.record.id)
        throw new HttpError(409, 'This game is over');
      return t.record;
    };
    const idle = () => {
      if (t.status === 'playing') throw new HttpError(409, 'A game is in progress');
    };
    if (t.matched && ['settings', 'setup', 'invite', 'team', 'remove'].includes(action))
      throw new HttpError(409, "A matched table can't be changed");
    switch (action) {
      case 'leave':
        if (t.vacant.length) return evict(t.id, me);
        if (t.status === 'playing') throw new HttpError(409, 'Forfeit the game before you leave');
        await drop(t.id, me);
        if (t.status === 'over') await maybeBegin(t.id, game);
        return;
      case 'settings': {
        idle();
        requireCan(actor, 'table.host', hosting(t));
        const settings = JSON.stringify(checked(game, o.settings));
        await change(t, () =>
          store.run('UPDATE tables SET settings = ? WHERE id = ?', settings, t.id),
        );
        return;
      }
      case 'setup': {
        idle();
        requireCan(actor, 'table.host', hosting(t));
        if (actor.guest) guestKind(o.casual, o.direct, o.pace);
        const casual = o.casual === undefined ? t.casual : casualFor(game, o.casual);
        let direct = directFor(game, o.direct, t.direct);
        // While plans are on, only a choice to play between devices is stored.
        const forced =
          billingOn(actor, 'table.private') &&
          !actor.guest &&
          !isVersus(game.manifest) &&
          !can(actor, 'table.private');
        if (forced) {
          const live = casual && !unhurriedFor(game, o.pace, t.unhurried);
          if (live && o.direct === false) requireCan(actor, 'table.private');
          if (live && !(await directAt(t, game)) && t.players.length > 1 && game.manifest.hasView)
            throw new HttpError(409, 'This can only be changed before others join');
          direct = false;
        }
        // Others sat down expecting the server to keep the game's secrets.
        if (
          casual &&
          direct &&
          !(t.casual && t.direct) &&
          t.players.length > 1 &&
          game.manifest.hasView
        ) {
          if (o.direct) throw new HttpError(409, 'This can only be changed before others join');
          direct = false;
        }
        const unhurried = unhurriedFor(game, o.pace, t.unhurried);
        if (unhurried) {
          if (o.direct) throw new HttpError(409, 'Turn-based games always run on Zolvery');
          // The choice for live play waits until the table is live again.
          direct = directFor(game, undefined, t.wired);
        } else if (t.unhurried) {
          // Others sat down expecting days for each turn.
          if (t.players.length > 1)
            throw new HttpError(409, 'This can only be changed before others join');
          direct = directFor(game, o.direct, t.wired);
        }
        if (forced) direct = false;
        const repaced = unhurried !== t.unhurried && t.status === 'waiting';
        if (repaced) await room(me, unhurried);
        let bots = o.bots === undefined ? t.bots : checkedBots(game, o.bots);
        if (!casual) {
          if (await sequential.some(t.players, async (p) => isGuest(p.id)))
            throw new HttpError(409, 'Ranked games need everyone here to have an account');
          if (o.bots) throw new HttpError(400, "Computer players can't join ranked games");
          bots = null;
        }
        const size = !unhurried
          ? checkedSize(game, o.players, false)
          : o.players === undefined
            ? t.size
            : checkedSize(game, o.players, true);
        if (o.players != null && size! < t.players.length)
          throw new HttpError(409, `${t.players.length} players are already here`);
        await change(t, async () => {
          if (repaced) await makeRoom(me, unhurried);
          await store.run('UPDATE tables SET unhurried = ? WHERE id = ?', +unhurried, t.id);
          if (size !== t.size) await setSize(t.id, size);
          await store.run(
            'UPDATE tables SET casual = ?, direct = ?, bots = ?, touched = ? WHERE id = ?',
            +casual,
            +direct,
            bots && JSON.stringify(bots),
            now(),
            t.id,
          );
          // Agreeing to a rematch was agreeing to the other kind.
          const moved =
            casual !== t.casual ||
            unhurried !== t.unhurried ||
            (casual && !unhurried && !forced && direct !== t.direct);
          if (moved && t.status === 'over')
            await store.run('UPDATE table_players SET ready = 0 WHERE tbl = ?', t.id);
        });
        if (size && t.status === 'waiting') {
          await maybeBegin(t.id, game);
          if (o.players != null && t.size === null) await beginAhead(t.id, game);
        }
        return;
      }
      case 'invite': {
        if (!t.vacant.length) idle();
        requireCan(actor, 'table.invite', game);
        if (freeAt(t, game) <= 0) throw new HttpError(409, 'This table is full');
        const who = o.player;
        if (
          typeof who !== 'string' ||
          !(await partnersOf(t, game, me, client, { only: who })).length
        )
          throw new HttpError(404, "You can't invite that player");
        if ((await invites.sent(t.id)).has(who)) return;
        const crowded = () =>
          new HttpError(409, 'Too many invitations are waiting. Send the link instead.');
        if (await invites.full(t.id, who)) throw crowded();
        if (game.private) {
          const a = await accounts.get(who);
          if (!a) throw new HttpError(404, "You can't invite that player");
          if (
            !can(a, 'game.view', await seenBy(app, a, game)) &&
            !(await app.services.find(ACCESS)?.grant(game.slug, actor, who))
          )
            throw new HttpError(409, 'This game has no room for more players');
        }
        await change(t, async () => {
          const a = await accounts.get(who);
          if (!a || a.hidden || (await barred(t, who)))
            throw new HttpError(404, "You can't invite that player");
          if (!(await invites.add(t.id, who, me))) throw crowded();
        });
        await happened(t.id, { kind: 'invited', player: who, from: me });
        return;
      }
      case 'remove': {
        requireCan(actor, 'table.host', hosting(t));
        const who = t.players.find((p) => p.id === o.player);
        if (!who) throw new HttpError(404, "That player isn't at this table");
        if (who.id === me) throw new HttpError(400, 'Leave the table instead');
        if (!(await isGuest(who.id))) throw new HttpError(400, 'Only guests can be removed');
        await change(t, async () => {
          // A guest could come back under a new name.
          await shut(t.id);
          await evict(t.id, who.id);
        });
        if (t.status === 'over') await maybeBegin(t.id, game);
        return;
      }
      case 'team': {
        idle();
        requireCan(actor, 'table.join', at(t, game));
        const names = game.manifest.teams;
        if (!names) throw new HttpError(400, 'This game has no teams');
        let next = teamed(t, game);
        if (o.shuffle === true) {
          requireCan(actor, 'table.host', hosting(t));
          const dealt = shuffleTeams(dealTeams(next.length, names.length), (k) => randomInt(k));
          next = next.map((p, i) => ({ ...p, team: dealt[i] }));
        } else {
          const who = o.player === undefined ? me : o.player;
          if (who !== me) requireCan(actor, 'table.host', hosting(t));
          const p = next.find((x) => x.id === who);
          if (!p) throw new HttpError(404, "That player isn't at this table");
          if (!Number.isInteger(o.team) || o.team < 0 || o.team >= names.length)
            throw new HttpError(400, 'Unknown team');
          if (p.team === o.team) return;
          const split = next.map((x) => x.team!);
          const i = next.indexOf(p);
          const to = o.team as number;
          const room = { most: teamsAt(t, game).most };
          let partner: number | undefined;
          if (o.with !== undefined) {
            partner = next.findIndex((x) => x.id === o.with && x.team === to);
            if (partner < 0) throw new HttpError(409, "That player isn't on that team");
            if (who === me && !mustTrade(split, i, to, room))
              requireCan(actor, 'table.host', hosting(t));
          }
          // A full team trades places with whoever joined it last.
          const after = moveToTeam(split, i, to, room, partner);
          const placed = next.map((x, k) => (after[k] === split[k] ? x : { ...x, team: after[k] }));
          const back = after.findIndex((x, k) => k !== i && x !== split[k]);
          // Whoever moves takes the other's place, or goes last.
          if (back >= 0) {
            [placed[i], placed[back]] = [placed[back], placed[i]];
            next = placed;
          } else next = [...placed.filter((_, k) => k !== i), placed[i]];
        }
        // Agreeing to a rematch was agreeing to the teams as they were.
        if (t.status === 'over') next = next.map((p) => ({ ...p, ready: false }));
        const placed = next;
        await change(t, () => seat(t.id, placed));
        return;
      }
      case 'start':
        idle();
        requireCan(actor, 'table.join', at(t, game));
        if (t.status === 'waiting') requireCan(actor, 'table.host', hosting(t));
        else if (!mine.ready) throw new HttpError(409, 'Ask for a rematch first');
        return begin(
          t,
          game,
          t.players.filter((p) => p.ready),
        );
      case 'rematch': {
        if (!renewable(t)) idle();
        requireCan(actor, 'table.join', at(t, game));
        if (t.status === 'waiting') throw new HttpError(409, 'The first game has not started');
        const again = o.ready !== false && t.status === 'over';
        if (again) await room(me, t.unhurried);
        const payer = t.matched && o.ready !== false ? await payerAt(t, t.players) : t.host;
        if (o.ready !== false && (await left(payer))?.left === 0 && !(await aloneAt(t, game)))
          throw spent(payer, me);
        await change(t, async () => {
          if (again) await makeRoom(me, t.unhurried);
          else if (t.record && (await matches.get(t.record.id))?.status !== 'open')
            throw new Shifted();
          await seat(
            t.id,
            t.players.map((p) => (p.id === me ? { ...p, ready: o.ready !== false } : p)),
          );
        });
        await maybeBegin(t.id, game);
        if (
          o.ready !== false &&
          !mine.ready &&
          t.status === 'over' &&
          (await get(t.id))?.match === t.match
        )
          await happened(t.id, { kind: 'rematch', player: me });
        return;
      }
      case 'forfeit':
        if (t.vacant.length) {
          // Nobody has accepted, so there is no one to lose to.
          await matches.close(live().id);
          await touch(t.id);
          return;
        }
        await matches.forfeit(live().id, me, undefined, t.matched && live().device);
        await touch(t.id);
        return;
      case 'claim': {
        const r = live();
        const claim = await claimAt(t, me);
        if (!claim || now() < claim.at)
          throw new HttpError(
            409,
            r.manifest.carryOn ? "It's too soon to carry on" : "It's too soon to claim a win",
          );
        if (claim.carryOn) {
          const out = await matches.carryOn(r.id, me, r.match!.seq);
          if (!out.ok) throw new HttpError(409, out.reason ?? "This game can't carry on yet");
        } else if (t.matched && r.device)
          await matches.forfeit(r.id, claim.player, undefined, true);
        else await matches.forfeit(r.id, claim.player, r.match!.seq);
        await touch(t.id);
        return;
      }
    }
  }

  // Asking to replace an unranked match isn't asking for a rematch after it.
  matches.onFinish(async (r) => {
    if (!r.solo && outlived(r))
      await store.run(
        'UPDATE table_players SET ready = 0 WHERE tbl IN (SELECT id FROM tables WHERE match = ?)',
        r.id,
      );
  });

  /** Tables of `game` someone watches, with those not read yet when `unread`. */
  const watched = (game: string, unread = true) =>
    [...rooms].flatMap(([id, r]) =>
      r.game === game || (unread && r.game === undefined) ? [id] : [],
    );
  /** Deletes up to `limit` tables of a game. */
  const clear = async (game: string, limit: number) =>
    (
      await store.run(
        'DELETE FROM tables WHERE id IN (SELECT id FROM tables WHERE game = ? LIMIT ?)',
        game,
        limit,
      )
    ).changes;
  const clearAll = async (game: string) => {
    await inBatches(store, (limit) => clear(game, limit), { size: L.batch });
    await store.run('DELETE FROM dropped_games WHERE game = ?', game);
  };

  matches.onGame(async (game, change) => {
    if (change === 'unranked')
      return () => {
        for (const id of watched(game)) changed(id);
      };
    // Most games' tables go at once. The rest go after the commit, or at the next sweep.
    const more = (await clear(game, L.batch)) === L.batch;
    if (more)
      await store.run('INSERT INTO dropped_games (game) VALUES (?) ON CONFLICT DO NOTHING', game);
    return async () => {
      if (more) await clearAll(game);
      for (const id of watched(game, false))
        if (!(await get(id)))
          for (const w of rooms.get(id)?.watchers ?? []) w.socket.close(GAME_GONE);
    };
  });

  const idsOf = async (player: string) =>
    (
      await store.all<{ tbl: string }>('SELECT tbl FROM table_players WHERE player = ?', player)
    ).map((r) => r.tbl);
  /** Tells watchers once the surrounding transaction is over. */
  const later = (ids: Iterable<string>) =>
    store.afterCommit(() => {
      for (const id of ids) changed(id);
    });
  const watchedBy = (...who: string[]) =>
    [...rooms].flatMap(([id, r]) =>
      [...r.watchers].some((w) => w.actor.id && who.includes(w.actor.id)) ? [id] : [],
    );

  accounts.onHide(async (id, hidden) => {
    if (!hidden) return;
    await invites.forget(id);
    const ids = await idsOf(id);
    for (const t of ids) {
      if (await isGuest(id)) await shut(t);
      await evict(t, id);
    }
    later(new Set([...ids, ...watchedBy(id)]));
  });
  // Whoever blocks leaves the tables they share and forfeits any match there.
  blocks.onBlock(async (viewer, player) => {
    await invites.between(viewer, player);
    const theirs = new Set(await idsOf(player));
    const ids = (await idsOf(viewer)).filter((id) => theirs.has(id));
    for (const t of ids) {
      if (await isGuest(player)) await shut(t);
      await evict(t, viewer, true);
    }
    later(new Set([...ids, ...watchedBy(viewer, player)]));
  });

  // Ending a friendship withdraws invitations between the two.
  app.onStart(() => {
    app.services.find(FRIENDS)?.onEnd(invites.between);
  });

  // Tables of an unlisted game wait as they are. Pushing turns away those who can't watch.
  app.onStart(() =>
    app.services.find(LISTINGS)?.onUnlist(async (slug) => {
      store.afterCommit(() => {
        for (const id of watched(slug)) changed(id);
      });
    }),
  );

  // Whoever loses access to a private game leaves its tables.
  app.onStart(() =>
    app.services.find(ACCESS)?.onLose(async (slug) => {
      if (!(await store.get('SELECT 1 FROM tables WHERE game = ? LIMIT 1', slug))) return;
      store.afterCommit(async () => {
        const game = await app.catalog.get(slug).catch(() => null);
        if (!game) return;
        for (let after = ''; ; ) {
          const ids = await store.all<{ id: string }>(
            'SELECT id FROM tables WHERE game = ? AND id > ? ORDER BY id LIMIT ?',
            slug,
            after,
            BUDGET.db.batchRows,
          );
          for (const { id } of ids) {
            if (!game.unlisted)
              await serial(id, async () => {
                for (const p of (await get(id))?.players ?? []) {
                  const a = await accounts.get(p.id);
                  if (a && !can(a, 'game.view', await seenBy(app, a, game))) await evict(id, p.id);
                }
              });
            changed(id);
          }
          if (ids.length < BUDGET.db.batchRows) return;
          after = ids.at(-1)!.id;
        }
      });
    }),
  );

  // A guest who signs in to an existing account keeps seats that account can take.
  app.services.find(GUEST_PLAYERS)?.onMerge(async (guest, account) => {
    const moved: string[] = [];
    await guardRoom(account);
    for (const t of await tablesOf(guest)) {
      const r = t.record;
      if (t.players.some((p) => p.id === account)) continue;
      const played = (id: string) => !!r?.seats.some((s) => s.player === id);
      // A finished match may have moved to the account already.
      if (played(account) && (played(guest) || r!.status !== 'finished')) continue;
      if ((await barred(t, account)) || (await barred(t, guest))) continue;
      if (t.status !== 'over' && (await full(account, t.unhurried))) continue;
      if (r?.seats.some((s) => s.player === guest)) {
        if (!r.casual) continue;
        await matches.transfer(guest, account, r.id);
      }
      await store.run(
        'UPDATE table_players SET player = ? WHERE tbl = ? AND player = ?',
        account,
        t.id,
        guest,
      );
      if (t.host === guest) {
        await store.run('UPDATE tables SET host = ? WHERE id = ?', account, t.id);
        await markHost(t.id, false);
      }
      moved.push(t.id);
    }
    return () => later(moved);
  });

  /** Matched tables playing a rematch, whose players have left the line behind. */
  const rematches = cache<string, true>(500);
  const peers = createPeers(app, {
    changed,
    matched: async (id) =>
      !!(await store.get<{ matched: number | null }>('SELECT matched FROM tables WHERE id = ?', id))
        ?.matched,
    missed: async (id, came) => {
      if (!rematches.get(id)) await happened(id, { kind: 'missed', came });
    },
    async present(id) {
      const host = (await store.get<{ host: string }>('SELECT host FROM tables WHERE id = ?', id))
        ?.host;
      const seated = (
        await store.all<{ player: string }>(
          'SELECT player FROM table_players WHERE tbl = ? ORDER BY pos',
          id,
        )
      ).map((p) => p.player);
      // Each player's newest device speaks for them.
      const newest = new Map<string, Endpoint>();
      for (const w of rooms.get(id)?.watchers ?? []) if (w.peer) newest.set(w.peer.player, w.peer);
      seated.sort((a, b) => +(b === host) - +(a === host));
      return seated.flatMap((p) => newest.get(p) ?? []);
    },
  });

  await peers.restore();
  app.onStart(() => {
    billing(app).onChange(async (player) => {
      for (const id of await idsOf(player)) changed(id);
    });
  });

  async function load(actor: Actor, id: string) {
    const game = await gameFor(app, actor, (await need(id)).game);
    const t = await admit(await need(id), actor.id);
    // Devices hold the state of matches they run, so others get none.
    const record = t.record?.device ? { ...t.record, match: null } : t.record;
    return { brief: await brief(t, game), game, record };
  }
  const read: Tables['read'] = (actor, id) =>
    load(actor, id).catch((e) => {
      if (e instanceof HttpError) return null;
      throw e;
    });

  /** The match `recent` may list at `t` for `me`. */
  function listable(t: Row, me: string): MatchRecord | null {
    const r = t.record;
    if (!t.unhurried || !r?.match || r.direct || r.mode !== 'live') return null;
    if (r.status !== 'open' && r.status !== 'finished') return null;
    return t.players.some((p) => p.id === me) && r.seats.some((s) => s.player === me) ? r : null;
  }
  /** Whether `me` and anyone else in the match blocked each other. Whoever blocks leaves. */
  const apartIn = (r: MatchRecord, me: string) =>
    sequential.some(
      r.seats,
      async (s) => !!s.player && s.player !== me && blocks.apart(me, s.player),
    );
  /** Whether the next match here is of the kind and settings of the one that ended. */
  function repeats(t: Row, game: GameDetail, r: MatchRecord) {
    if (t.status !== 'over' || t.casual !== r.casual) return false;
    const next = settingsFor(game, t.settings);
    const was = settingsFor(game, r.match!.settings ?? {});
    return Object.keys(next).every((k) => next[k] === was[k]);
  }
  async function offersRematch(t: Row, game: GameDetail, r: MatchRecord, actor: Actor) {
    const n = t.players.length;
    return (
      repeats(t, game, r) &&
      !t.players.find((p) => p.id === actor.id)!.ready &&
      can(actor, 'table.join', at(t, game)) &&
      hasTables(game.manifest) &&
      n >= peopleNeeded(game.manifest, botsOf(t, game), n, t.matched) &&
      n <= game.manifest.seats.max &&
      (await left(t.matched ? await payerAt(t, t.players) : t.host))?.left !== 0
    );
  }
  const recent: Tables['recent'] = async (actor, { endedSince, limit }) => {
    const me = actor.id;
    const most = Math.min(Math.floor(limit), L.recent);
    if (!me || !(most > 0) || (await accounts.get(me))?.hidden) return [];
    const rows = await store.all<{ id: string }>(
      `SELECT t.id FROM table_players p JOIN tables t ON t.id = p.tbl
       WHERE p.player = ? AND t.unhurried = 1 AND t.match IS NOT NULL
       ORDER BY t.touched DESC LIMIT 100`,
      me,
    );
    const found: { t: Row; r: MatchRecord; at: number }[] = [];
    for (const { id } of rows) {
      const t = await get(id);
      const r = t && listable(t, me);
      if (!r) continue;
      const when = r.endedAt ?? r.touchedAt;
      if (r.status === 'open' || when >= endedSince) found.push({ t: t!, r, at: when });
    }
    found.sort((a, b) => b.at - a.at);
    const games = new Map<string, GameDetail | null>();
    const out: RecentTable[] = [];
    for (const { t, r, at: when } of found) {
      if (out.length >= most) break;
      if (!games.has(t.game))
        games.set(
          t.game,
          await gameFor(app, actor, t.game).catch((e) => {
            if (e instanceof HttpError) return null;
            throw e;
          }),
        );
      const game = games.get(t.game);
      if (!game || (await barred(t, me)) || (await apartIn(r, me))) continue;
      out.push({
        brief: await brief(t, game),
        game,
        ranked: !r.casual,
        ended: r.status === 'open' ? null : when,
        rematch: await offersRematch(t, game, r, actor),
      });
    }
    return out;
  };

  /** Guests host only casual, unhurried tables, which run on the server. */
  function guestKind(casual: unknown, direct: unknown, pace: unknown) {
    if (casual === false) throw new HttpError(403, 'Create an account to host ranked games');
    if (direct === true || (pace !== undefined && pace !== 'unhurried'))
      throw new HttpError(403, 'Create an account to host live games');
  }
  function guestHosts(game: GameDetail) {
    if (isVersus(game.manifest)) throw new HttpError(403, 'Create an account to host live games');
  }
  async function hostRoom() {
    const { n } = (await store.get<{ n: number }>(
      'SELECT count(*) AS n FROM tables WHERE guest_host = 1',
    ))!;
    if (n >= G.hosted)
      throw new HttpError(503, 'Guests are hosting too many tables. Create an account to host.');
  }
  const playable = (game: GameDetail) => {
    if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
  };

  /** Runs an action. With `still`, does nothing once that no longer holds. */
  function perform<T>(
    actor: Actor,
    id: string,
    action: TableAction,
    o: object,
    then: (t: Row, game: GameDetail) => Promise<T>,
    still?: (t: Row, game: GameDetail) => Promise<boolean>,
    client: FlagClient = UNKNOWN_CLIENT,
  ) {
    return serial(id, async () => {
      if (!actor.id) throw new HttpError(401, 'Sign in first');
      const game = await gameFor(app, actor, (await need(id)).game);
      const seated = async () =>
        !!(await store.get(
          'SELECT 1 FROM table_players WHERE tbl = ? AND player = ?',
          id,
          actor.id,
        ));
      const before = await seated();
      acting.set(id, actor.id);
      try {
        for (let tries = 0; ; tries++) {
          try {
            const t = await admit(await need(id), actor.id);
            if (still && !(await still(t, game))) return null;
            await act(t, game, actor, action, o, client);
            break;
          } catch (e) {
            // `change` is the first write of an action, so deciding again is safe.
            if (!(e instanceof Shifted) || tries >= 2) throw e;
          }
        }
        changed(id);
      } catch (e) {
        // An action that failed partway may still have changed something.
        if (before || (await seated())) changed(id);
        throw e;
      } finally {
        acting.delete(id);
      }
      return action === 'leave' ? null : then(await admit(await need(id), actor.id), game);
    });
  }

  const tables = {
    /** Throws unless a new guest could open this table now. */
    async expectsHost(actor: Actor, o: Partial<OpenTable>) {
      const game = await gameFor(app, actor, o.game, 'game.play');
      if (game.hidden) throw new HttpError(403, "You can't do that here");
      playable(game);
      guestHosts(game);
      guestKind(o.casual, o.direct, o.pace);
      checked(game, o.settings);
      checkedSize(game, o.players, true);
      await hostRoom();
    },

    async open(
      actor: Actor,
      slug: unknown,
      settings: unknown,
      want?: unknown,
      peer?: unknown,
      pace?: unknown,
      players?: unknown,
      meant?: unknown,
      client: FlagClient = UNKNOWN_CLIENT,
    ): Promise<Table> {
      const game = await gameFor(app, actor, slug, actor.guest ? 'game.view' : 'table.open');
      if (actor.guest) {
        guestHosts(game);
        guestKind(want, peer, pace);
        requireCan(actor, 'table.open', { ...game, casual: true, unhurried: true });
      }
      playable(game);
      const me = actor.id!;
      const unhurried = unhurriedFor(game, pace, !!actor.guest);
      const chosen = checked(game, settings);
      const casual = casualFor(game, want);
      let direct = directFor(game, peer, !actor.guest);
      let between = direct;
      if (billingOn(actor, 'table.private') && !actor.guest && !isVersus(game.manifest)) {
        const own = can(actor, 'table.private');
        if (casual && !unhurried && peer === false) requireCan(actor, 'table.private');
        // Stored as the choice of a holder, so a later plan takes effect here too.
        direct = own && peer === true;
        between = direct || !own;
      }
      const size = checkedSize(game, players, unhurried);
      return opening(me, async () => {
        // A table meant for one player isn't one already offered to another.
        const whom =
          typeof meant === 'string' &&
          /^[\w-]+$/.test(meant) &&
          !actor.guest &&
          app.services.find(FRIENDS)?.on(actor, client)
            ? meant
            : null;
        const free =
          whom !== null
            ? await sequential.filter(
                (await active(me)).filter((t) => t.game === game.slug),
                async (t) => [...(await invites.sent(t.id))].every((p) => p === whom),
              )
            : await active(me);
        // Opening it for them again lets an invitation they declined or missed go out anew.
        const renew = async (id: string) => {
          if (whom !== null) await invites.renew(id, whom, me);
        };
        // An invitation nobody has accepted yet is offered again.
        const begun =
          size && casual
            ? free.find(
                (t) =>
                  t.game === game.slug &&
                  t.vacant.length === size - 1 &&
                  JSON.stringify(t.settings) === JSON.stringify(chosen),
              )
            : undefined;
        if (begun) {
          await renew(begun.id);
          return look(begun, game, me);
        }
        if ((unhurried || !casual || !between) && (await left(me))?.left === 0) throw spent(me, me);
        const setPace = async (id: string) => {
          await store.run('UPDATE tables SET unhurried = ? WHERE id = ?', +unhurried, id);
          await setSize(id, size);
        };
        const alone = (t: Row | null): t is Row =>
          !!t &&
          !t.matched &&
          t.game === game.slug &&
          t.status === 'waiting' &&
          t.players.length === 1;
        // Opening twice returns the same empty table.
        const same = free.find(alone);
        let id = same?.id ?? newId();
        const reused =
          same &&
          (await serial(same.id, async () => {
            const t = await get(same.id);
            if (!alone(t) || t.players[0].id !== me) return false;
            const repaced = t.unhurried !== unhurried;
            if (repaced) await room(me, unhurried);
            if (actor.guest) guestOpens(me);
            try {
              await change(t, async () => {
                if (repaced) await makeRoom(me, unhurried);
                await setPace(t.id);
                await renew(t.id);
                await store.run(
                  `UPDATE tables SET settings = ?, casual = ?, direct = ?${casual ? '' : ', bots = NULL'} WHERE id = ?`,
                  JSON.stringify(chosen),
                  +casual,
                  +direct,
                  t.id,
                );
              });
            } catch (e) {
              if (e instanceof Shifted) return false;
              throw e;
            }
            if (size) await beginAhead(t.id, game);
            return true;
          }));
        if (!reused) {
          id = newId();
          await room(me, unhurried);
          if (actor.guest) {
            await hostRoom();
            guestOpens(me);
          }
          await store.tx(async () => {
            const a = await accounts.get(me);
            if (!a) throw new HttpError(401, 'Sign in first');
            if (a.hidden) requireCan(a, 'table.open', { ...game, casual: true, unhurried: true });
            await makeRoom(me, unhurried);
            if (actor.guest) {
              await store.guard('tables:guests');
              await hostRoom();
            }
            await store.run(
              'INSERT INTO tables (id, game, host, settings, touched, casual, direct) VALUES (?, ?, ?, ?, ?, ?, ?)',
              id,
              game.slug,
              me,
              JSON.stringify(chosen),
              now(),
              +casual,
              +direct,
            );
            await setPace(id);
            if (actor.guest) await markHost(id, true);
            await seat(id, [{ id: me, ready: true }]);
          });
          if (size) await serial(id, () => beginAhead(id, game));
        }
        changed(id);
        return look(await need(id), game, me);
      });
    },

    async view(actor: Actor, id: string) {
      const game = await gameFor(app, actor, (await need(id)).game);
      return look(await admit(await need(id), actor.id), game, actor.id);
    },

    brief: async (actor: Actor, id: string) => (await load(actor, id)).brief,

    async list(actor: Actor): Promise<TableSummary[]> {
      const me = actor.id;
      if (!me) return [];
      const all = await active(me, actor);
      const name = await namer(
        app,
        all.flatMap((t) => t.players.map((p) => p.id)),
      );
      return all.map((t) => ({
        id: t.id,
        game: t.game,
        status: t.status as TableSummary['status'],
        others: t.players.filter((p) => p.id !== me).map((p) => name(p.id)),
        myTurn: upNow(t.record).includes(me),
        ...paced(t),
      }));
    },

    pace,

    act: (actor: Actor, id: string, action: TableAction, o: object, client?: FlagClient) =>
      perform(actor, id, action, o, (t, game) => look(t, game, actor.id), undefined, client),

    /** Throws unless a new guest could sit down now. */
    async expectsGuest(actor: Actor, id: string) {
      const game = await gameFor(app, actor, (await need(id)).game);
      requireCan(actor, 'game.play', game);
      if (game.hidden) throw new HttpError(403, "You can't do that here");
      const t = await need(id);
      welcome(t);
      open(t, game);
    },

    async partners(
      actor: Actor,
      id: string,
      client: FlagClient = UNKNOWN_CLIENT,
    ): Promise<Partner[]> {
      const game = await gameFor(app, actor, (await need(id)).game);
      const t = await admit(await need(id), actor.id);
      if (!actor.id || !t.players.some((p) => p.id === actor.id))
        throw new HttpError(403, "You're not at this table");
      if (actor.guest || t.matched) return [];
      const friends = await friendsOf(actor.id, client);
      const ids = await partnersOf(t, game, actor.id, client, { friends });
      const sent = await invites.sent(id);
      const name = await namer(app, ids);
      return ids.map((p) => ({
        id: p,
        name: name(p),
        invited: sent.has(p),
        ...(friends.includes(p) ? { friend: true as const } : {}),
      }));
    },

    async invited(actor: Actor): Promise<TableInvite[]> {
      const me = actor.id;
      if (!me || actor.hidden) return [];
      const out: TableInvite[] = [];
      for (const i of await invites.waiting(me)) {
        const t = await get(i.tbl);
        if (!t || (t.status === 'playing' && !t.vacant.length) || (await barred(t, me))) continue;
        if (actor.guest && !takesGuests(t)) continue;
        const game = await app.catalog.get(t.game);
        if (!game || game.hidden || freeAt(t, game) <= 0) continue;
        if (!can(actor, 'game.view', await seenBy(app, actor, game))) continue;
        out.push({
          table: t.id,
          game: t.game,
          title: game.manifest.name,
          from: { id: i.sender, name: (await namer(app, [i.sender]))(i.sender) },
          at: i.at,
          ...paced(t),
        });
      }
      return out;
    },

    async decline(actor: Actor, id: string) {
      if (actor.id) await invites.close(id, actor.id);
    },

    async peer(actor: Actor, id: string, action: PeerAction, o: object) {
      const game = await gameFor(app, actor, (await need(id)).game);
      requireCan(actor, 'table.join', at(await need(id), game));
      requireCan(actor, 'game.move', game);
      const t = await admit(await need(id), actor.id);
      if (!t.players.some((p) => p.id === actor.id))
        throw new HttpError(403, "You're not at this table");
      return peers.call(id, t.record, actor.id!, action, o);
    },

    /** Whether another socket may watch this table. */
    async admits(actor: Actor, id: string) {
      if (sockets >= L.sockets) return false;
      const seated = new Set(
        (
          await store.all<{ player: string }>('SELECT player FROM table_players WHERE tbl = ?', id)
        ).map((r) => r.player),
      );
      // Counted after reading, and `watch` follows at once, so the limits hold.
      if (sockets >= L.sockets) return false;
      if (!seated.has(actor.id ?? '')) {
        const others = [...(rooms.get(id)?.watchers ?? [])].filter(
          (w) => !seated.has(w.actor.id ?? ''),
        );
        if (others.length >= L.watchers) return false;
      }
      const same = [...rooms.values()].flatMap((r) =>
        [...r.watchers].filter((w) => w.actor.id === actor.id),
      );
      if (!actor.id) return same.length < L.guestSockets;
      if (actor.guest) {
        let n = 0;
        for (const r of rooms.values()) for (const w of r.watchers) if (w.actor.guest) n++;
        if (n >= G.sockets) return false;
      }
      // The newest tab wins.
      if (same.length >= L.socketsPerPlayer)
        same.reduce((a, b) => (a.since < b.since ? a : b)).socket.close(TABLE_ELSEWHERE);
      return true;
    },

    /** Follows a table until the returned function is called. */
    watch(
      actor: Actor,
      id: string,
      socket: LiveSocket,
      valid?: Watcher['valid'],
      peer?: string,
      wire: Pick<Endpoint, 'shield' | 'relayOnly' | 'unplanned'> = {},
    ) {
      const r = rooms.get(id) ?? { watchers: new Set(), match: null, busy: false, again: false };
      rooms.set(id, r);
      const w: Watcher = { actor, socket, since: ++rev, valid };
      if (peer && actor.id) w.peer = { player: actor.id, peer, socket, ...wire };
      r.watchers.add(w);
      sockets++;
      changed(id);
      return async () => {
        if (!r.watchers.delete(w)) return;
        sockets--;
        if (!r.watchers.size) {
          follow(id, r, null);
          if (rooms.get(id) === r) rooms.delete(id);
        }
        try {
          if (w.peer) await peers.left(id);
        } finally {
          changed(id);
        }
      };
    },

    /** Notes whether the page behind a socket is in sight. */
    look(id: string, socket: LiveSocket, sees: boolean) {
      for (const w of rooms.get(id)?.watchers ?? []) {
        if (w.socket !== socket || !!w.away === !sees) continue;
        w.away = !sees;
        if (!w.peer) continue;
        w.peer.hidden = !sees;
        if (w.peer.relayOnly) void peers.left(id).catch((e) => console.error(e));
      }
    },

    /** Passes on a message between two devices of a match. */
    forward(id: string, socket: LiveSocket, text: string) {
      const r = rooms.get(id);
      if (!r) return;
      for (const w of r.watchers)
        if (w.socket === socket && w.peer) return peers.forward(id, r.match, w.peer, text);
    },

    async forget(player: string) {
      const ids = await idsOf(player);
      for (const id of ids) await drop(id, player);
      await invites.forget(player);
      await store.run('DELETE FROM tables WHERE host = ?', player);
      return async () => {
        for (const r of rooms.values())
          for (const w of r.watchers) if (w.actor.id === player) w.socket.close();
        for (const id of ids) changed(id);
      };
    },

    /** Leaves a player's tables one at a time, when all at once is too much. */
    async drain(player: string) {
      for (const id of await idsOf(player)) await drop(id, player);
      await invites.drain(player);
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              'DELETE FROM tables WHERE id IN (SELECT id FROM tables WHERE host = ? LIMIT ?)',
              player,
              limit,
            )
          ).changes,
        { size: L.batch },
      );
    },

    async sweep() {
      await peers.sweep();
      for (const { game } of await store.all<{ game: string }>('SELECT game FROM dropped_games'))
        await clearAll(game);
      // A guest who created an account keeps their id.
      for (let after = ''; ; ) {
        const page = await store.all<{ id: string; host: string }>(
          'SELECT id, host FROM tables WHERE guest_host = 1 AND id > ? ORDER BY id LIMIT ?',
          after,
          BUDGET.db.batchRows,
        );
        for (const { id, host } of page)
          if (!(await isGuest(host)))
            await store.run('UPDATE tables SET guest_host = 0 WHERE id = ? AND host = ?', id, host);
        if (page.length < BUDGET.db.batchRows) break;
        after = page.at(-1)!.id;
      }
      const before = now() - L.idleMs;
      let from = { touched: -1, id: '' };
      for (;;) {
        const page = await store.all<{ id: string; touched: number }>(
          `SELECT id, touched FROM tables WHERE touched < ?
           AND (touched > ? OR (touched = ? AND id > ?)) ORDER BY touched, id LIMIT ?`,
          before,
          from.touched,
          from.touched,
          from.id,
          L.batch,
        );
        const idle = (await sequential.filter(page, async ({ id }) => !(await get(id)))).map(
          (r) => r.id,
        );
        if (idle.length)
          await store.tx(async () => {
            // Someone may have come back meanwhile.
            const gone = await sequential.filter(idle, async (id) => !(await get(id)));
            if (!gone.length) return;
            await store.run('DELETE FROM tables WHERE id IN (?)', gone);
            later(gone);
          });
        if (page.length < L.batch) return;
        from = page.at(-1)!;
      }
    },

    async close() {
      await peers.close();
      for (const r of rooms.values()) {
        r.stop?.();
        for (const w of r.watchers) w.socket.close(1001);
      }
      rooms.clear();
      telling = false;
    },
  };
  const rematch: Tables['rematch'] = async (actor, req, id, match) => {
    requireCan(actor, 'table.join', { casual: true });
    pace(actor, req);
    await perform(
      actor,
      id,
      'rematch',
      {},
      async () => {},
      async (t, game) => {
        const me = actor.id!;
        const mine = t.players.find((p) => p.id === me);
        if (!mine) throw new HttpError(403, "You're not at this table");
        const r = listable(t, me);
        return (
          !!r && r.id === match && !mine.ready && repeats(t, game, r) && !(await apartIn(r, me))
        );
      },
    );
  };
  const refusal: Tables['refusal'] = async (player, pace) => {
    if (await full(player, pace === 'unhurried'))
      return 'You have too many tables open. Finish or leave one first.';
    return (await left(player))?.left === 0 ? usedUp(player, player) : null;
  };

  const gather = async ({ game: slug, players, settings, pace, ranked }: Gathering) => {
    const people: Actor[] = [];
    for (const id of players) {
      const a = await accounts.get(id);
      if (!a) throw new HttpError(409, 'A player left. Try again.');
      people.push(a);
    }
    if (people.length < 2 || new Set(players).size !== players.length)
      throw new HttpError(400, 'Wrong number of players');
    const game = await gameFor(app, people[0], slug, 'table.match');
    playable(game);
    const many = isVersus(game.manifest);
    if (many && players.length !== MATCHMAKING_LIMITS.realtime.people)
      throw new HttpError(400, 'Wrong number of players');
    if (!seatsFit(game.manifest, players.length))
      throw new HttpError(400, 'Wrong number of players');
    for (const a of people) requireCan(a, 'table.match', game);
    const unhurried = !many && pace === 'unhurried';
    const chosen = checked(game, settings);
    const casual = many || casualFor(game, !ranked);
    const bots = matchBots(game.manifest);
    const id = newId();
    const { teams } = lineup(
      game.manifest,
      players.map((p): Sitter => ({ id: p, ready: true })),
      null,
    );
    const sitters = players.map((p) => ({
      id: p,
      ready: true,
      ...(game.manifest.teams ? { team: teams.findIndex((x) => x.some((y) => y.id === p)) } : {}),
    }));
    return serial(id, async () => {
      try {
        await store.tx(async () => {
          for (const p of [...players].sort()) await makeRoom(p, unhurried);
          await store.run(
            `INSERT INTO tables (id, game, host, settings, touched, casual, direct, unhurried, bots, closed_to_guests, matched)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
            id,
            game.slug,
            players[0],
            JSON.stringify(chosen),
            now(),
            +casual,
            +many,
            +unhurried,
            bots ? JSON.stringify(bots) : null,
          );
          await seat(id, sitters);
          const t = await need(id);
          for (const p of players) await mayJoin(t, p);
        });
        const t = await need(id);
        await begin(t, game, t.players);
      } catch (e) {
        if (!isStoreError(e, 'unknown')) await store.run('DELETE FROM tables WHERE id = ?', id);
        throw e;
      }
      return id;
    });
  };

  const service: Tables = {
    gather,
    realtimeRoom: () => Math.max(0, peers.realtimeRoom()),
    refusal,
    read,
    recent,
    rematch,
    told: async () => {
      await told;
    },
    brief: async (actor, id) => (await read(actor, id))?.brief ?? null,
    on: heard.add,
    here: (id, player) =>
      [...(rooms.get(id)?.watchers ?? [])].some((w) => w.actor.id === player && !w.away),
    list: tables.list,
    open: (actor, o: Partial<OpenTable>) =>
      tables.open(actor, o.game, o.settings, o.casual, o.direct, o.pace, o.players, o.with),
  };
  return { ...tables, service };
}
