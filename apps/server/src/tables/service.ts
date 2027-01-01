import { randomInt } from 'node:crypto';
import {
  type Actor,
  BOT_STRENGTHS,
  billingOn,
  botName,
  botsFor,
  can,
  GAME_GONE,
  type GameDetail,
  isPace,
  type LiveMatch,
  lineup,
  lineupSeats,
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
} from 'zolvery/platform';
import {
  allowsDirect,
  ExecError,
  fits,
  hasTables,
  isVersus,
  type Manifest,
  ranks,
  resolveSettings,
  type Settings,
  seatsFor,
  teamOf,
} from 'zolvery/runtime';
import { ACCESS, type App, BLOCKS, billing, GUEST_PLAYERS, PLAYERS, seenBy } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import type { LiveSocket } from '../core/socket';
import { MATCHES, type MatchRecord, type Player, vacantSeats } from '../matches/service';
import { gameFor, namer, serializer } from '../matches/shared';
import { LISTINGS } from '../publish/service';
import { type Happening, type TableEvent, type Tables, upNow } from './events';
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
    perPlayer: 20,
  },
  /** Open sockets, leaving the rest of the connection budget to requests. */
  sockets: 120,
  guestSockets: 20,
  /** Guest sockets from one client address. */
  guestSocketsPerClient: 6,
  socketsPerPlayer: 4,
  /** Watchers at one table who aren't seated there. */
  watchers: 10,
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

const clampSeats = (m: Manifest, n: number) => seatsFor(m, Math.max(2, n));

type Sitter = { id: string; ready: boolean; team?: number };

interface Row {
  id: string;
  game: string;
  host: string;
  settings: Settings;
  match: string | null;
  touched: number;
  casual: boolean;
  direct: boolean;
  bots: TableBots | null;
  closed_to_guests: number;
  unhurried: boolean;
  /** What the host chose for `direct`, which unhurried tables set aside. */
  wired: boolean;
  size: number | null;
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
  /** The match being followed. */
  match: string | null;
  stop?: () => void;
  busy: boolean;
  again: boolean;
}

export function createTables(app: App, now = () => Date.now()) {
  const { store } = app;
  const L = TABLE_LIMITS;
  const G = BUDGET.guests;
  const matches = app.services.get(MATCHES);
  const accounts = app.services.get(PLAYERS);
  const blocks = app.services.get(BLOCKS);
  const serial = serializer();
  const rooms = new Map<string, Room>();
  let sockets = 0;
  let rev = now();
  const invites = createInvites(store, now);
  const paceOf = (unhurried: boolean) => (unhurried ? L.unhurried : L);
  const guestOpens = limiter(G.opensPerHour, 60 * MINUTE);
  const guestMatches = limiter(G.onlyMatchesPerHour, 60 * MINUTE);
  const paced = (t: Row) => (t.unhurried ? { pace: 'unhurried' as const } : {});

  function get(id: string): Row | null {
    const row = store.get<any>('SELECT * FROM tables WHERE id = ?', id);
    if (!row) return null;
    let record = row.match ? matches.get(row.match) : null;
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
      vacant: record ? vacant : [],
      settings: JSON.parse(row.settings),
      casual: !!row.casual,
      direct: !!row.direct && !row.unhurried,
      wired: !!row.direct,
      unhurried: !!row.unhurried,
      bots: row.bots ? JSON.parse(row.bots) : null,
      players: store
        .all<{ player: string; ready: number; team: number | null }>(
          'SELECT player, ready, team FROM table_players WHERE tbl = ? ORDER BY pos',
          id,
        )
        // Players of a lapsed match are ready for the next.
        .map((p) => ({
          id: p.player,
          ready: lapsed || !!p.ready,
          ...(p.team === null ? {} : { team: p.team }),
        })),
      record,
      status,
    };
  }
  const need = (id: string) => {
    const t = get(id);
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
  const privy = (owner: string) => {
    const a = accounts.get(owner);
    return !!a && can(a, 'table.private');
  };
  const directFor = (game: GameDetail, want: unknown, fallback = true) => {
    if (want !== undefined && typeof want !== 'boolean')
      throw new HttpError(400, 'direct is true or false');
    if (!allowsDirect(game.manifest)) {
      if (want) throw new HttpError(409, 'This game always runs on Zolvery');
      return false;
    }
    if (isVersus(game.manifest)) {
      if (want === false) throw new HttpError(409, "This game always runs on players' devices");
      return true;
    }
    return want ?? fallback;
  };
  /** Whether the next match here runs on players' devices. */
  const directAt = (t: Row, game: GameDetail) =>
    isVersus(game.manifest) ||
    (t.casual &&
      allowsDirect(game.manifest) &&
      (t.direct || (!t.unhurried && planned() && !privy(t.host))));
  /** Whether devices run the next match here alone. */
  const aloneAt = (t: Row, game: GameDetail) =>
    isVersus(game.manifest) || (planned() && directAt(t, game));

  /** Server-run matches an owner may still start today, or null without a limit. */
  function left(owner: string) {
    const a = accounts.get(owner);
    return a ? billing(app).left(a, 'tableMatches') : null;
  }
  const usedUp = (owner: string, me: string | undefined) =>
    owner === me
      ? "You've started all of today's games that Zolvery runs. More are available tomorrow."
      : "This table's host has started all of today's games that Zolvery runs.";
  const spent = (owner: string, me: string | undefined) =>
    new HttpError(429, usedUp(owner, me), 'limit');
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
  const setSize = (id: string, size: number | null) =>
    store.run('UPDATE tables SET size = ? WHERE id = ?', size, id);
  /** Seats free for someone new. */
  function freeAt(t: Row, game: GameDetail) {
    if (t.status === 'playing') return t.vacant.length;
    const most = (t.status === 'waiting' && sizeOf(t, game)) || game.manifest.seats.max;
    return Math.max(0, most - t.players.length);
  }

  const touch = (id: string) => store.run('UPDATE tables SET touched = ? WHERE id = ?', now(), id);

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

  function seat(id: string, players: Row['players']) {
    store.tx(() => {
      store.run('DELETE FROM table_players WHERE tbl = ?', id);
      players.forEach((p, i) => {
        store.run(
          'INSERT INTO table_players (tbl, player, pos, ready, team) VALUES (?, ?, ?, ?, ?)',
          id,
          p.id,
          i,
          +p.ready,
          p.team ?? null,
        );
      });
      touch(id);
    });
  }

  const isGuest = (id: string) => !!accounts.get(id)?.guest;
  /** What `can()` needs to know about joining this table. */
  const at = (t: Row, game: GameDetail) => ({ ...game, casual: t.casual });
  const takesGuests = (t: Row) => t.casual && !t.closed_to_guests;
  const shut = (id: string) =>
    store.run('UPDATE tables SET closed_to_guests = 1, touched = ? WHERE id = ?', now(), id);

  /** What `can()` needs to know about hosting this table. */
  const hosting = (t: Row) => ({ ownerId: t.host, casual: t.casual, unhurried: t.unhurried });
  const markHost = (id: string, guest: boolean) =>
    store.run('UPDATE tables SET guest_host = ? WHERE id = ?', +guest, id);

  /**
   * Removes a player. The next account holder in line hosts. Without one, the
   * next guest hosts a casual unhurried table, and any other table closes.
   */
  function drop(id: string, player: string) {
    store.tx(() => {
      store.run('DELETE FROM table_players WHERE tbl = ? AND player = ?', id, player);
      invites.withdraw(id, player);
      const left = store.all<{ player: string }>(
        'SELECT player FROM table_players WHERE tbl = ? ORDER BY pos',
        id,
      );
      const held = !!store.get(
        'SELECT 1 FROM tables WHERE id = ? AND casual = 1 AND unhurried = 1',
        id,
      );
      const next = left.find((p) => !isGuest(p.player)) ?? (held ? left[0] : undefined);
      if (!next) return void store.run('DELETE FROM tables WHERE id = ?', id);
      if (
        store.run('UPDATE tables SET host = ? WHERE id = ? AND host = ?', next.player, id, player)
          .changes
      )
        markHost(id, isGuest(next.player));
      touch(id);
    });
  }

  /** Why `viewer` may not be at this table, or null when they may. */
  function barred(t: Row, viewer: string | null): string | null {
    if (!viewer) return null;
    // Read again, since a socket outlives the actor it opened with.
    if (accounts.get(viewer)?.hidden) return 'Online tables are off while your account is hidden.';
    const other = t.players.find((p) => p.id !== viewer && blocks.apart(viewer, p.id));
    if (!other) return null;
    return blocks.blocked(viewer).has(other.id)
      ? 'You blocked someone at this table. Unblock them from your account to join.'
      : "You can't join this table.";
  }
  const admit = (t: Row, viewer: string | null) => {
    const why = barred(t, viewer);
    if (why) throw new HttpError(403, why);
    return t;
  };

  /**
   * Takes a player out of a table at once. They forfeit a match in progress
   * when `forfeits` is set; otherwise it ends without a result.
   */
  function evict(id: string, player: string, forfeits = false) {
    const match = store.get<{ match: string | null }>(
      'SELECT match FROM tables WHERE id = ?',
      id,
    )?.match;
    // Closing a match tells watchers at once, so the seat goes first.
    drop(id, player);
    if (match && matches.get(match)?.status === 'open') {
      store.run('UPDATE table_players SET ready = 0 WHERE tbl = ?', id);
      if (forfeits && !vacantSeats(matches.get(match)!).length) matches.concede(match, player);
      else matches.close(match);
    }
  }

  const tablesOf = (player: string) =>
    store
      .all<{ tbl: string }>(
        `SELECT p.tbl FROM table_players p JOIN tables t ON t.id = p.tbl
         WHERE p.player = ? ORDER BY t.touched DESC LIMIT 100`,
        player,
      )
      .flatMap(({ tbl }) => get(tbl) ?? []);

  /** Whether a moderator unlisted the table's game and `player` can't reach it now. */
  const away = (t: Row, player: string, actor?: Actor) => {
    const game = app.services.find(LISTINGS)?.withheld(t.game);
    if (!game) return false;
    const a = actor ?? accounts.get(player);
    return !a || !can(a, 'game.view', game);
  };
  const active = (player: string, actor?: Actor) =>
    tablesOf(player).filter((t) => t.status !== 'over' && !away(t, player, actor));
  const full = (player: string, unhurried: boolean) =>
    active(player).filter((t) => t.unhurried === unhurried).length >=
    (isGuest(player) ? (unhurried ? G.unhurriedTables : G.tables) : paceOf(unhurried).perPlayer);
  const room = (player: string, unhurried: boolean) => {
    if (full(player, unhurried))
      throw new HttpError(409, 'You have too many tables open. Finish or leave one first.');
  };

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
    if (past && !r.direct && !r.device) {
      // Unhurried tables keep their own, longer wait.
      const after = wait === L.claimMs ? past * 1000 : wait;
      return { player: slow, at: r.touchedAt + after, carryOn: true };
    }
    return { player: slow, at: r.touchedAt + wait };
  }

  async function look(t: Row, game: GameDetail, viewer: string | null, at = ++rev) {
    let match: LiveMatch | null = null;
    if (t.record?.match && t.record.status !== 'closed') {
      try {
        match = await matches.view(t.record, viewer);
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 410)) throw e;
        matches.abandon(t.record.id);
        t = need(t.id);
      }
    }
    const here = new Set([...(rooms.get(t.id)?.watchers ?? [])].map((w) => w.actor.id));
    const gone = (t.record?.seats ?? []).filter(
      (s, i) => !s.bot && !t.vacant.includes(i) && !t.players.some((p) => p.id === s.player),
    );
    const name = namer(app, [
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
      players: teamed(t, game).map((p) => ({
        ...p,
        name: name(p.id),
        here: here.has(p.id),
        ...(t.casual && isGuest(p.id) ? { guest: true as const } : {}),
      })),
      left: gone.map((s) => (s.player ? name(s.player) : s.name)),
      match,
      ranked: t.record ? t.record.ranked : !t.casual && ranks(game.manifest, 'online'),
      reset: outlived(t.record),
      claim: claimFor(t.record, viewer),
      casual: t.casual,
      direct: t.status === 'playing' && t.record ? t.record.direct : directAt(t, game),
      bots: shownBots(t, game),
    };
    if (t.status === 'playing' ? t.record?.device : aloneAt(t, game)) table.device = true;
    if (t.status === 'over' && t.record?.device && peers.disputed(t.record.id))
      table.disputed = true;
    if (viewer === t.host && !table.device) {
      const quota = left(t.host);
      if (quota) table.allowance = quota;
    }
    if (takesGuests(t)) table.guests = true;
    if (t.unhurried) {
      table.pace = 'unhurried';
      table.claim = claimFor(t.record, viewer, L.unhurried.claimMs);
    }
    const mover = match && t.record ? matches.mover(t.record.id) : null;
    if (mover !== null) table.mover = mover;
    const size = sizeOf(t, game);
    if (t.vacant.length)
      table.invitation = { players: t.players.length + t.vacant.length, open: t.vacant };
    else if (size && t.status === 'waiting') table.invitation = { players: size };
    const direct = peers.of(t.record, viewer);
    if (direct) table.peers = direct;
    if (viewer && !t.players.some((p) => p.id === viewer)) {
      const from = invites.from(t.id, viewer);
      if (from) table.invitedBy = namer(app, [from])(from);
    }
    return table;
  }

  // Pushing changes to watchers.

  function follow(id: string, r: Room, match: string | null) {
    if (r.match === match) return;
    r.stop?.();
    r.match = match;
    r.stop = match ? matches.subscribe(match, () => changed(id)) : undefined;
  }

  async function push(id: string, r: Room) {
    const t = get(id);
    const game = t && (await app.catalog.get(t.game));
    // Everyone left meanwhile, and this room is gone.
    if (!r.watchers.size) return;
    if (!t || !game) {
      for (const w of r.watchers) w.socket.close(t ? GAME_GONE : TABLE_GONE);
      return;
    }
    follow(id, r, t.match);
    peers.settle(id, t.record);
    const at = ++rev;
    // Everyone outside the match sees the same thing.
    const sent = new Map<string | null, string>();
    for (const w of [...r.watchers]) {
      if (w.valid && !(await w.valid())) {
        // Reconnecting identifies the viewer again.
        w.socket.close();
        continue;
      }
      if (!can(w.actor, 'game.view', seenBy(app, w.actor, game))) {
        w.socket.close(TABLE_GONE);
        continue;
      }
      if (barred(t, w.actor.id)) {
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
      w.socket.send(text);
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

  function brief(t: Row, game: GameDetail): TableBrief {
    const r = t.record && t.record.status !== 'closed' ? t.record : null;
    const name = namer(app, [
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
        mover: matches.mover(r.id),
        at: r.endedAt ?? r.touchedAt,
        winners: r.result ? [...r.result.winners] : null,
        ...(r.result?.forfeit !== undefined ? { forfeit: r.result.forfeit } : {}),
        ...(r.manifest.coop || r.result?.coop ? { coop: true as const } : {}),
        ...(r.result?.coop ? { outcome: r.result.coop } : {}),
      },
    };
  }

  const listeners = new Set<(e: TableEvent) => void | Promise<void>>();
  let told: Promise<unknown> = Promise.resolve();
  /** The player acting at each table now. */
  const acting = new Map<string, string>();
  function happened(id: string, what: Happening) {
    if (!listeners.size) return;
    const t = get(id);
    if (!t) return;
    told = told.then(async () => {
      try {
        const game = await app.catalog.get(t.game);
        if (!game) return;
        const event = { ...what, table: brief(t, game) } as TableEvent;
        for (const fn of listeners)
          Promise.resolve()
            .then(() => fn(event))
            .catch((e) => console.error(e));
      } catch (e) {
        console.error(e);
      }
    });
  }
  matches.onMove((after, before) => {
    if (after.solo || !listeners.size) return;
    const id = store.get<{ id: string }>('SELECT id FROM tables WHERE match = ?', after.id)?.id;
    if (!id) return;
    if (after.result) {
      const seat = after.result.forfeit ?? matches.mover(after.id);
      return happened(id, { kind: 'over', by: seat === null ? null : after.seats[seat].player });
    }
    const was = upNow(before);
    const players = upNow(after).filter((p) => !was.includes(p));
    if (players.length) happened(id, { kind: 'turn', players });
  });

  /** Throws when a guest has played enough for now. True for a guest. */
  function guestMay(t: Row, id: string) {
    if (!isGuest(id)) return false;
    if (!t.casual) throw new HttpError(409, 'Ranked games need everyone here to have an account');
    const n = matches.count(id, now() - 60 * MINUTE);
    if (n.all >= G.matches || n.recent >= G.matchesPerHour)
      throw new HttpError(
        429,
        `${accounts.get(id)!.name} has played a lot as a guest. Create an account to keep playing.`,
      );
    return true;
  }

  /** Starts a match. `ahead` holds that many more seats for people yet to accept. */
  async function begin(t: Row, game: GameDetail, players: Row['players'], ahead = 0) {
    if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
    const bots = botsOf(t, game);
    const min = peopleNeeded(game.manifest, bots, players.length + ahead);
    if (players.length + ahead < min) throw new HttpError(409, `This game needs ${min} players`);
    if (players.length > game.manifest.seats.max)
      throw new HttpError(409, 'There are too many players for this game');
    const guests = players.filter((p) => guestMay(t, p.id)).length;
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
    const name = namer(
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
    const direct = planned() || many ? directAt(t, game) : t.direct;
    const device = (planned() || many) && direct;
    if (device && peers.full())
      throw new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
    const create = () =>
      matches.create({
        game,
        seats,
        settings,
        daily: false,
        ranked: !t.casual && ranks(game.manifest, 'online'),
        casual: t.casual,
        direct,
        device,
      });
    const owner = device ? null : accounts.get(t.host);
    const made = await (owner
      ? billing(app).spend(owner, 'tableMatches', create, usedUp(t.host, acting.get(t.id)))
      : create());
    if (!get(t.id)) {
      matches.close(made.id);
      throw new HttpError(404, 'This table has closed');
    }
    const seated = new Set(get(t.id)!.players.map((p) => p.id));
    if (order.some((p) => !seated.has(p.id) || !accounts.get(p.id) || accounts.get(p.id)!.hidden)) {
      matches.close(made.id);
      throw new HttpError(409, 'A player left. Try again.');
    }
    store.tx(() => {
      seat(
        t.id,
        order.map((p) => ({ ...p, ready: false })),
      );
      store.run(
        'UPDATE tables SET match = ?, settings = ? WHERE id = ?',
        made.id,
        JSON.stringify(settings),
        t.id,
      );
      // An invitation is for its first match only.
      if (t.size && !ahead) setSize(t.id, null);
    });
    if (t.record) matches.close(t.record.id);
    // Nobody may be connected, and a match no device takes up still has to close.
    if (device) peers.settle(t.id, made);
    if (!ahead) happened(t.id, { kind: 'started', by: acting.get(t.id) ?? null });
  }

  /** Lets the lone host of an invitation move first, where that works. */
  async function beginAhead(id: string, game: GameDetail) {
    const t = get(id);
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
    const t = get(id);
    if (!t || (t.status === 'playing' && !renewable(t))) return;
    const n = t.players.length;
    // A full table of teams waits for its host, so the last to join can choose.
    const filled = n === game.manifest.seats.max && !game.manifest.teams;
    const go =
      t.status === 'waiting'
        ? filled || n >= (sizeOf(t, game) ?? Infinity)
        : n >= peopleNeeded(game.manifest, botsOf(t, game), n) && t.players.every((p) => p.ready);
    if (!go) return;
    // Whoever joins stays seated when the host has no games left today.
    if (left(t.host)?.left === 0 && !aloneAt(t, game)) return;
    await begin(t, game, t.players);
  }

  /** People `me` has played with who could join this table. */
  function partnersOf(t: Row, game: GameDetail, me: string): string[] {
    const access = game.private ? app.services.find(ACCESS) : undefined;
    const host = access && accounts.get(me);
    const ids = access
      ? [...new Set([...access.players(game.slug), ...matches.partners(me)])]
      : matches.partners(me);
    return ids.filter((id) => {
      if (id === me || t.players.some((p) => p.id === id)) return false;
      const a = accounts.get(id);
      if (!a) return false;
      // The maker of a private game can bring in someone new from the table.
      const theirs =
        host && access.canGrant(game.slug, host, id)
          ? { ...game, invited: true as const }
          : seenBy(app, a, game);
      return (
        !a.hidden &&
        can({ ...a, terms: undefined }, 'table.join', { ...theirs, casual: takesGuests(t) }) &&
        !barred(t, id)
      );
    });
  }

  /** Throws unless someone new may sit down. */
  function open(t: Row, game: GameDetail) {
    if (freeAt(t, game) > 0) return;
    if (t.status === 'playing') throw new HttpError(409, 'This game has already started');
    throw new HttpError(409, 'This table is full');
  }
  function welcome(t: Row) {
    if (!t.casual) throw new HttpError(403, 'Ranked tables need an account');
    if (!takesGuests(t)) throw new HttpError(403, 'This table needs an account now');
  }

  async function act(t: Row, game: GameDetail, actor: Actor, action: TableAction, o: any) {
    const me = actor.id!;
    const mine = t.players.find((p) => p.id === me);
    if (action === 'join') {
      if (mine) return;
      if (actor.guest) welcome(t);
      requireCan(actor, 'table.join', at(t, game));
      open(t, game);
      if (actor.guest) {
        const name = namer(
          app,
          t.players.map((p) => p.id),
        );
        if (t.players.some((p) => nameKey(name(p.id)) === nameKey(actor.name)))
          throw new HttpError(409, 'Someone at this table has that name');
      }
      room(me, t.unhurried);
      if (t.vacant.length && t.record) {
        guestMay(t, me);
        const r = t.record;
        store.tx(() => {
          matches.take(r.id, me, namer(app, [me])(me));
          seat(t.id, [...t.players, { id: me, ready: false }]);
          if (t.vacant.length === 1) setSize(t.id, null);
        });
        invites.close(t.id, me);
        happened(t.id, { kind: 'joined', player: me });
        if (t.vacant.length === 1) happened(t.id, { kind: 'started', by: me });
        return;
      }
      const joined = [...teamed(t, game), { id: me, ready: true }];
      seat(t.id, teamed({ ...t, players: joined }, game));
      invites.close(t.id, me);
      happened(t.id, { kind: 'joined', player: me });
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
    switch (action) {
      case 'leave':
        if (t.vacant.length) return evict(t.id, me);
        if (t.status === 'playing') throw new HttpError(409, 'Forfeit the game before you leave');
        drop(t.id, me);
        if (t.status === 'over') await maybeBegin(t.id, game);
        return;
      case 'settings':
        idle();
        requireCan(actor, 'table.host', hosting(t));
        store.run(
          'UPDATE tables SET settings = ?, touched = ? WHERE id = ?',
          JSON.stringify(checked(game, o.settings)),
          now(),
          t.id,
        );
        return;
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
          allowsDirect(game.manifest) &&
          !isVersus(game.manifest) &&
          !can(actor, 'table.private');
        if (forced) {
          const live = casual && !unhurriedFor(game, o.pace, t.unhurried);
          if (live && o.direct === false) requireCan(actor, 'table.private');
          if (live && !directAt(t, game) && t.players.length > 1 && game.manifest.hasView)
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
        if (unhurried !== t.unhurried && t.status === 'waiting') room(me, unhurried);
        let bots = o.bots === undefined ? t.bots : checkedBots(game, o.bots);
        if (!casual) {
          if (t.players.some((p) => isGuest(p.id)))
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
        store.tx(() => {
          store.run('UPDATE tables SET unhurried = ? WHERE id = ?', +unhurried, t.id);
          if (size !== t.size) setSize(t.id, size);
          store.run(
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
            store.run('UPDATE table_players SET ready = 0 WHERE tbl = ?', t.id);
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
        if (typeof who !== 'string' || !partnersOf(t, game, me).includes(who))
          throw new HttpError(404, "You can't invite that player");
        if (invites.sent(t.id).has(who)) return;
        if (invites.full(t.id, who))
          throw new HttpError(409, 'Too many invitations are waiting. Send the link instead.');
        if (game.private) {
          const a = accounts.get(who)!;
          if (
            !can(a, 'game.view', seenBy(app, a, game)) &&
            !app.services.find(ACCESS)?.grant(game.slug, actor, who)
          )
            throw new HttpError(409, 'This game has no room for more players');
        }
        invites.add(t.id, who, me);
        happened(t.id, { kind: 'invited', player: who, from: me });
        return;
      }
      case 'remove': {
        requireCan(actor, 'table.host', hosting(t));
        const who = t.players.find((p) => p.id === o.player);
        if (!who) throw new HttpError(404, "That player isn't at this table");
        if (who.id === me) throw new HttpError(400, 'Leave the table instead');
        if (!isGuest(who.id)) throw new HttpError(400, 'Only guests can be removed');
        store.tx(() => {
          // A guest could come back under a new name.
          shut(t.id);
          evict(t.id, who.id);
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
          const mixed = [...next];
          for (let i = mixed.length - 1; i > 0; i--) {
            const j = randomInt(i + 1);
            [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
          }
          const dealt = mixed.map((p, i) => ({ ...p, team: teamOf(i, names.length) }));
          next = next.map((p) => dealt.find((d) => d.id === p.id)!);
        } else {
          const who = o.player === undefined ? me : o.player;
          if (who !== me) requireCan(actor, 'table.host', hosting(t));
          const p = next.find((x) => x.id === who);
          if (!p) throw new HttpError(404, "That player isn't at this table");
          if (!Number.isInteger(o.team) || o.team < 0 || o.team >= names.length)
            throw new HttpError(400, 'Unknown team');
          if (p.team === o.team) return;
          const there = next.filter((x) => x.team === o.team);
          let other: Sitter | undefined;
          if (o.with !== undefined) {
            other = there.find((x) => x.id === o.with);
            if (!other) throw new HttpError(409, "That player isn't on that team");
          }
          // A full team trades places with whoever joined it last.
          if (there.length >= teamsAt(t, game).most) other ??= there.at(-1);
          else if (other && who === me) requireCan(actor, 'table.host', hosting(t));
          const moved = { ...p, team: o.team as number };
          const back = other && { ...other, team: p.team };
          next = back
            ? next.map((x) => (x === p ? back : x === other ? moved : x))
            : [...next.filter((x) => x !== p), moved];
        }
        // Agreeing to a rematch was agreeing to the teams as they were.
        if (t.status === 'over') next = next.map((p) => ({ ...p, ready: false }));
        seat(t.id, next);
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
      case 'rematch':
        if (!renewable(t)) idle();
        requireCan(actor, 'table.join', at(t, game));
        if (t.status === 'waiting') throw new HttpError(409, 'The first game has not started');
        if (o.ready !== false && t.status === 'over') room(me, t.unhurried);
        if (o.ready !== false && left(t.host)?.left === 0 && !aloneAt(t, game))
          throw spent(t.host, me);
        seat(
          t.id,
          t.players.map((p) => (p.id === me ? { ...p, ready: o.ready !== false } : p)),
        );
        await maybeBegin(t.id, game);
        if (o.ready !== false && !mine.ready && t.status === 'over' && get(t.id)?.match === t.match)
          happened(t.id, { kind: 'rematch', player: me });
        return;
      case 'forfeit':
        if (t.vacant.length) {
          // Nobody has accepted, so there is no one to lose to.
          matches.close(live().id);
          touch(t.id);
          return;
        }
        await matches.forfeit(live().id, me);
        touch(t.id);
        return;
      case 'claim': {
        const r = live();
        const claim = claimFor(r, me, paceOf(t.unhurried).claimMs);
        if (!claim || now() < claim.at)
          throw new HttpError(
            409,
            r.manifest.carryOn ? "It's too soon to carry on" : "It's too soon to claim a win",
          );
        if (claim.carryOn) {
          const out = await matches.carryOn(r.id, me, r.match!.seq);
          if (!out.ok) throw new HttpError(409, out.reason ?? "This game can't carry on yet");
        } else await matches.forfeit(r.id, claim.player, r.match!.seq);
        touch(t.id);
        return;
      }
    }
  }

  // Asking to replace an unranked match isn't asking for a rematch after it.
  matches.onFinish((r) => {
    if (!r.solo && outlived(r))
      store.run(
        'UPDATE table_players SET ready = 0 WHERE tbl IN (SELECT id FROM tables WHERE match = ?)',
        r.id,
      );
  });

  matches.onGame((game, change) => {
    const ids = store.all<{ id: string }>('SELECT id FROM tables WHERE game = ?', game);
    if (change === 'dropped') store.run('DELETE FROM tables WHERE game = ?', game);
    return () => {
      for (const { id } of ids) {
        if (change === 'unranked') changed(id);
        else if (!get(id)) for (const w of rooms.get(id)?.watchers ?? []) w.socket.close(GAME_GONE);
      }
    };
  });

  const idsOf = (player: string) =>
    store
      .all<{ tbl: string }>('SELECT tbl FROM table_players WHERE player = ?', player)
      .map((r) => r.tbl);
  /** Tells watchers once the surrounding transaction is over. */
  const later = (ids: Iterable<string>) =>
    queueMicrotask(() => {
      for (const id of ids) changed(id);
    });
  const watchedBy = (...who: string[]) =>
    [...rooms].flatMap(([id, r]) =>
      [...r.watchers].some((w) => w.actor.id && who.includes(w.actor.id)) ? [id] : [],
    );

  accounts.onHide((id, hidden) => {
    if (!hidden) return;
    invites.forget(id);
    const ids = idsOf(id);
    for (const t of ids) {
      if (isGuest(id)) shut(t);
      evict(t, id);
    }
    later(new Set([...ids, ...watchedBy(id)]));
  });
  // Whoever blocks leaves the tables they share and forfeits any match there.
  blocks.onBlock((viewer, player) => {
    invites.between(viewer, player);
    const theirs = new Set(idsOf(player));
    const ids = idsOf(viewer).filter((id) => theirs.has(id));
    for (const t of ids) {
      if (isGuest(player)) shut(t);
      evict(t, viewer, true);
    }
    later(new Set([...ids, ...watchedBy(viewer, player)]));
  });

  const idsFor = (slug: string) =>
    store.all<{ id: string }>('SELECT id FROM tables WHERE game = ?', slug).map((r) => r.id);
  // Tables of an unlisted game wait as they are. Pushing turns away those who can't watch.
  app.onStart(() => app.services.find(LISTINGS)?.onUnlist((slug) => later(idsFor(slug))));

  // Whoever loses access to a private game leaves its tables.
  app.onStart(() =>
    app.services.find(ACCESS)?.onLose((slug) => {
      const ids = idsFor(slug);
      if (!ids.length) return;
      queueMicrotask(async () => {
        const game = await app.catalog.get(slug).catch(() => null);
        if (!game) return;
        for (const id of ids) {
          for (const p of game.unlisted ? [] : (get(id)?.players ?? [])) {
            const a = accounts.get(p.id);
            if (a && !can(a, 'game.view', seenBy(app, a, game))) evict(id, p.id);
          }
          changed(id);
        }
      });
    }),
  );

  // A guest who signs in to an existing account keeps seats that account can take.
  app.services.find(GUEST_PLAYERS)?.onMerge((guest, account) => {
    const moved: string[] = [];
    for (const t of tablesOf(guest)) {
      const r = t.record;
      if (t.players.some((p) => p.id === account)) continue;
      const played = (id: string) => !!r?.seats.some((s) => s.player === id);
      // A finished match may have moved to the account already.
      if (played(account) && (played(guest) || r!.status !== 'finished')) continue;
      if (barred(t, account) || barred(t, guest)) continue;
      if (t.status !== 'over' && full(account, t.unhurried)) continue;
      if (r?.seats.some((s) => s.player === guest)) {
        if (!r.casual) continue;
        matches.transfer(guest, account, r.id);
      }
      store.run(
        'UPDATE table_players SET player = ? WHERE tbl = ? AND player = ?',
        account,
        t.id,
        guest,
      );
      if (t.host === guest) {
        store.run('UPDATE tables SET host = ? WHERE id = ?', account, t.id);
        markHost(t.id, false);
      }
      moved.push(t.id);
    }
    return () => later(moved);
  });

  const peers = createPeers(app, {
    changed,
    present(id) {
      const host = store.get<{ host: string }>('SELECT host FROM tables WHERE id = ?', id)?.host;
      // Each player's newest device speaks for them.
      const newest = new Map<string, Endpoint>();
      for (const w of rooms.get(id)?.watchers ?? []) if (w.peer) newest.set(w.peer.player, w.peer);
      const seated = store
        .all<{ player: string }>('SELECT player FROM table_players WHERE tbl = ? ORDER BY pos', id)
        .map((p) => p.player);
      seated.sort((a, b) => +(b === host) - +(a === host));
      return seated.flatMap((p) => newest.get(p) ?? []);
    },
  });

  peers.restore();
  app.onStart(() => {
    billing(app).onChange((player) => {
      for (const id of idsOf(player)) changed(id);
    });
  });

  async function load(actor: Actor, id: string) {
    const game = await gameFor(app, actor, need(id).game);
    const t = admit(need(id), actor.id);
    // Devices hold the state of matches they run, so others get none.
    const record = t.record?.device ? { ...t.record, match: null } : t.record;
    return { brief: brief(t, game), game, record };
  }
  const read: Tables['read'] = (actor, id) =>
    load(actor, id).catch((e) => {
      if (e instanceof HttpError) return null;
      throw e;
    });

  /** Guests host only casual, unhurried tables, which run on the server. */
  function guestKind(casual: unknown, direct: unknown, pace: unknown) {
    if (casual === false) throw new HttpError(403, 'Create an account to host ranked games');
    if (direct === true || (pace !== undefined && pace !== 'unhurried'))
      throw new HttpError(403, 'Create an account to host live games');
  }
  function guestHosts(game: GameDetail) {
    if (isVersus(game.manifest)) throw new HttpError(403, 'Create an account to host live games');
  }
  function hostRoom() {
    const { n } = store.get<{ n: number }>(
      'SELECT count(*) AS n FROM tables WHERE guest_host = 1',
    )!;
    if (n >= G.hosted)
      throw new HttpError(503, 'Guests are hosting too many tables. Create an account to host.');
  }
  const playable = (game: GameDetail) => {
    if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
  };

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
      hostRoom();
    },

    async open(
      actor: Actor,
      slug: unknown,
      settings: unknown,
      want?: unknown,
      peer?: unknown,
      pace?: unknown,
      players?: unknown,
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
      if (
        billingOn(actor, 'table.private') &&
        !actor.guest &&
        allowsDirect(game.manifest) &&
        !isVersus(game.manifest)
      ) {
        const own = can(actor, 'table.private');
        if (casual && !unhurried && peer === false) requireCan(actor, 'table.private');
        // Stored as the choice of a holder, so a later plan takes effect here too.
        direct = own && peer === true;
        between = direct || !own;
      }
      const size = checkedSize(game, players, unhurried);
      // An invitation nobody has accepted yet is offered again.
      const begun =
        size && casual
          ? active(me).find(
              (t) =>
                t.game === game.slug &&
                t.vacant.length === size - 1 &&
                JSON.stringify(t.settings) === JSON.stringify(chosen),
            )
          : undefined;
      if (begun) return look(begun, game, me);
      if ((unhurried || !casual || !between) && left(me)?.left === 0) throw spent(me, me);
      // Opening twice returns the same empty table.
      const same = active(me).find(
        (t) => t.game === game.slug && t.status === 'waiting' && t.players.length === 1,
      );
      const id = same?.id ?? newId();
      if (!same || same.unhurried !== unhurried) room(me, unhurried);
      if (actor.guest) {
        if (!same) hostRoom();
        guestOpens(me);
      }
      store.tx(() => {
        const setPace = () => {
          store.run('UPDATE tables SET unhurried = ? WHERE id = ?', +unhurried, id);
          setSize(id, size);
        };
        if (same) {
          setPace();
          store.run(
            `UPDATE tables SET settings = ?, touched = ?, casual = ?, direct = ?${casual ? '' : ', bots = NULL'} WHERE id = ?`,
            JSON.stringify(chosen),
            now(),
            +casual,
            +direct,
            id,
          );
          return;
        }
        store.run(
          'INSERT INTO tables (id, game, host, settings, touched, casual, direct) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id,
          game.slug,
          me,
          JSON.stringify(chosen),
          now(),
          +casual,
          +direct,
        );
        setPace();
        if (actor.guest) markHost(id, true);
        seat(id, [{ id: me, ready: true }]);
      });
      if (size) await serial(id, () => beginAhead(id, game));
      changed(id);
      return look(need(id), game, me);
    },

    async view(actor: Actor, id: string) {
      const game = await gameFor(app, actor, need(id).game);
      return look(admit(need(id), actor.id), game, actor.id);
    },

    brief: async (actor: Actor, id: string) => (await load(actor, id)).brief,

    list(actor: Actor): TableSummary[] {
      const me = actor.id;
      if (!me) return [];
      const all = active(me, actor);
      const name = namer(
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

    act: (actor: Actor, id: string, action: TableAction, o: object) =>
      serial(id, async () => {
        if (!actor.id) throw new HttpError(401, 'Sign in first');
        const game = await gameFor(app, actor, need(id).game);
        const seated = () =>
          !!store.get('SELECT 1 FROM table_players WHERE tbl = ? AND player = ?', id, actor.id);
        const before = seated();
        acting.set(id, actor.id);
        try {
          await act(admit(need(id), actor.id), game, actor, action, o);
          changed(id);
        } catch (e) {
          // An action that failed partway may still have changed something.
          if (before || seated()) changed(id);
          throw e;
        } finally {
          acting.delete(id);
        }
        return action === 'leave' ? null : look(admit(need(id), actor.id), game, actor.id);
      }),

    /** Throws unless a new guest could sit down now. */
    async expectsGuest(actor: Actor, id: string) {
      const game = await gameFor(app, actor, need(id).game);
      requireCan(actor, 'game.play', game);
      if (game.hidden) throw new HttpError(403, "You can't do that here");
      const t = need(id);
      welcome(t);
      open(t, game);
    },

    async partners(actor: Actor, id: string): Promise<Partner[]> {
      const game = await gameFor(app, actor, need(id).game);
      const t = admit(need(id), actor.id);
      if (!actor.id || !t.players.some((p) => p.id === actor.id))
        throw new HttpError(403, "You're not at this table");
      if (actor.guest) return [];
      const ids = partnersOf(t, game, actor.id).slice(0, INVITE_LIMITS.partners);
      const sent = invites.sent(id);
      const name = namer(app, ids);
      return ids.map((p) => ({ id: p, name: name(p), invited: sent.has(p) }));
    },

    async invited(actor: Actor): Promise<TableInvite[]> {
      const me = actor.id;
      if (!me || actor.hidden) return [];
      const out: TableInvite[] = [];
      for (const i of invites.waiting(me)) {
        const t = get(i.tbl);
        if (!t || (t.status === 'playing' && !t.vacant.length) || barred(t, me)) continue;
        if (actor.guest && !takesGuests(t)) continue;
        const game = await app.catalog.get(t.game);
        if (!game || game.hidden || freeAt(t, game) <= 0) continue;
        if (!can(actor, 'game.view', seenBy(app, actor, game))) continue;
        out.push({
          table: t.id,
          game: t.game,
          title: game.manifest.name,
          from: { id: i.sender, name: namer(app, [i.sender])(i.sender) },
          at: i.at,
          ...paced(t),
        });
      }
      return out;
    },

    decline(actor: Actor, id: string) {
      if (actor.id) invites.close(id, actor.id);
    },

    async peer(actor: Actor, id: string, action: PeerAction, o: object) {
      const game = await gameFor(app, actor, need(id).game);
      requireCan(actor, 'table.join', at(need(id), game));
      requireCan(actor, 'game.move', game);
      const t = admit(need(id), actor.id);
      if (!t.players.some((p) => p.id === actor.id))
        throw new HttpError(403, "You're not at this table");
      return peers.call(id, t.record, actor.id!, action, o);
    },

    /** Whether another socket may watch this table. */
    admits(actor: Actor, id: string) {
      if (sockets >= L.sockets) return false;
      const seated = new Set(
        store
          .all<{ player: string }>('SELECT player FROM table_players WHERE tbl = ?', id)
          .map((r) => r.player),
      );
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
      return () => {
        if (!r.watchers.delete(w)) return;
        sockets--;
        if (w.peer) peers.left(id);
        if (r.watchers.size) return changed(id);
        follow(id, r, null);
        rooms.delete(id);
      };
    },

    /** Notes whether the page behind a socket is in sight. */
    look(id: string, socket: LiveSocket, sees: boolean) {
      for (const w of rooms.get(id)?.watchers ?? []) if (w.socket === socket) w.away = !sees;
    },

    /** Passes on a message between two devices of a match. */
    forward(id: string, socket: LiveSocket, text: string) {
      const r = rooms.get(id);
      if (!r) return;
      for (const w of r.watchers)
        if (w.socket === socket && w.peer) return peers.forward(id, r.match, w.peer, text);
    },

    forget(player: string) {
      const ids = idsOf(player);
      for (const id of ids) drop(id, player);
      invites.forget(player);
      store.run('DELETE FROM tables WHERE host = ?', player);
      return () => {
        for (const r of rooms.values())
          for (const w of r.watchers) if (w.actor.id === player) w.socket.close();
        for (const id of ids) changed(id);
      };
    },

    sweep() {
      peers.sweep();
      // A guest who created an account keeps their id.
      for (const { id, host } of store.all<{ id: string; host: string }>(
        'SELECT id, host FROM tables WHERE guest_host = 1',
      ))
        if (!isGuest(host)) markHost(id, false);
      const old = store.all<{ id: string }>(
        'SELECT id FROM tables WHERE touched < ?',
        now() - L.idleMs,
      );
      for (const { id } of old) {
        if (get(id)) continue;
        store.run('DELETE FROM tables WHERE id = ?', id);
        changed(id);
      }
    },

    close() {
      peers.close();
      for (const r of rooms.values()) {
        r.stop?.();
        for (const w of r.watchers) w.socket.close(1001);
      }
      rooms.clear();
      listeners.clear();
    },
  };
  const service: Tables = {
    read,
    brief: async (actor, id) => (await read(actor, id))?.brief ?? null,
    on(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    here: (id, player) =>
      [...(rooms.get(id)?.watchers ?? [])].some((w) => w.actor.id === player && !w.away),
    list: tables.list,
    open: (actor, o: Partial<OpenTable>) =>
      tables.open(actor, o.game, o.settings, o.casual, o.direct, o.pace, o.players),
  };
  return { ...tables, service };
}
