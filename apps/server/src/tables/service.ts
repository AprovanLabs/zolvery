import { randomBytes } from 'node:crypto';
import {
  type Actor,
  can,
  GAME_GONE,
  type GameDetail,
  type LiveMatch,
  TABLE_BARRED,
  TABLE_ELSEWHERE,
  TABLE_GONE,
  type Table,
  type TableAction,
  type TableSummary,
} from 'zolvery/platform';
import {
  ExecError,
  fits,
  hasTables,
  ranks,
  resolveSettings,
  type Settings,
  tableMinimum,
} from 'zolvery/runtime';
import { type App, BLOCKS, PLAYERS } from '../core/app';
import { HttpError, requireCan } from '../core/http';
import type { LiveSocket } from '../core/socket';
import { MATCHES, type MatchRecord } from '../matches/service';
import { gameFor, namer, serializer } from '../matches/shared';

const MINUTE = 60_000;
export const TABLE_LIMITS = {
  /** How long a player may hold up a match before the others can claim a forfeit. */
  claimMs: 3 * MINUTE,
  /** Tables without a match in progress last this long after their last change. */
  idleMs: 24 * 60 * MINUTE,
  /** Tables one player may be waiting or playing at. */
  perPlayer: 8,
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

interface Row {
  id: string;
  game: string;
  host: string;
  settings: Settings;
  match: string | null;
  touched: number;
  players: { id: string; ready: boolean }[];
  record: MatchRecord | null;
  status: Table['status'];
}

interface Watcher {
  actor: Actor;
  socket: LiveSocket;
  since: number;
  /** Whether the session that opened the socket still stands. */
  valid?: () => boolean | Promise<boolean>;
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
  const matches = app.services.get(MATCHES);
  const accounts = app.services.get(PLAYERS);
  const blocks = app.services.get(BLOCKS);
  const serial = serializer();
  const rooms = new Map<string, Room>();
  let sockets = 0;
  let rev = now();

  function get(id: string): Row | null {
    const row = store.get<any>('SELECT * FROM tables WHERE id = ?', id);
    if (!row) return null;
    const record = row.match ? matches.get(row.match) : null;
    const status = !row.match ? 'waiting' : record?.status === 'open' ? 'playing' : 'over';
    const last = Math.max(row.touched, record?.endedAt ?? record?.touchedAt ?? 0);
    if (status !== 'playing' && last < now() - L.idleMs) return null;
    return {
      ...row,
      settings: JSON.parse(row.settings),
      players: store
        .all<{ player: string; ready: number }>(
          'SELECT player, ready FROM table_players WHERE tbl = ? ORDER BY pos',
          id,
        )
        .map((p) => ({ id: p.player, ready: !!p.ready })),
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

  const touch = (id: string) => store.run('UPDATE tables SET touched = ? WHERE id = ?', now(), id);

  function seat(id: string, players: Row['players']) {
    store.tx(() => {
      store.run('DELETE FROM table_players WHERE tbl = ?', id);
      players.forEach((p, i) => {
        store.run('INSERT INTO table_players VALUES (?, ?, ?, ?)', id, p.id, i, +p.ready);
      });
      touch(id);
    });
  }

  /** Removes a player. The next in line hosts, and an empty table closes. */
  function drop(id: string, player: string) {
    store.tx(() => {
      store.run('DELETE FROM table_players WHERE tbl = ? AND player = ?', id, player);
      const next = store.get<{ player: string }>(
        'SELECT player FROM table_players WHERE tbl = ? ORDER BY pos LIMIT 1',
        id,
      );
      if (!next) return void store.run('DELETE FROM tables WHERE id = ?', id);
      store.run('UPDATE tables SET host = ? WHERE id = ? AND host = ?', next.player, id, player);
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
      if (forfeits) matches.concede(match, player);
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

  const active = (player: string) => tablesOf(player).filter((t) => t.status !== 'over');
  const room = (player: string) => {
    if (active(player).length >= L.perPlayer)
      throw new HttpError(409, 'You have too many tables open. Finish or leave one first.');
  };

  /** Tables rank every match that can count, so this one outlived a reset of the boards. */
  const outlived = (r: MatchRecord | null) => !!r && !r.ranked && ranks(r.manifest, 'online');
  /** Whether players may ask for the next match. */
  const renewable = (t: Row) =>
    t.status === 'over' || (t.status === 'playing' && outlived(t.record));

  /** The player the viewer is waiting on, and from when they may claim. */
  function claimFor(r: MatchRecord | null, viewer: string | null): Table['claim'] {
    if (!viewer || r?.status !== 'open' || !r.match) return null;
    const me = r.seats.findIndex((s) => s.player === viewer);
    if (me < 0 || r.match.turn.includes(me)) return null;
    const slow = r.match.turn.map((s) => r.seats[s].player).find((p) => p);
    return slow ? { player: slow, at: r.touchedAt + L.claimMs } : null;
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
    const gone = (t.record?.seats ?? []).filter((s) => !t.players.some((p) => p.id === s.player));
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
      players: t.players.map((p) => ({ ...p, name: name(p.id), here: here.has(p.id) })),
      left: gone.map((s) => (s.player ? name(s.player) : s.name)),
      match,
      ranked: t.record ? t.record.ranked : ranks(game.manifest, 'online'),
      reset: outlived(t.record),
      claim: claimFor(t.record, viewer),
    };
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
    const at = ++rev;
    // Everyone outside the match sees the same thing.
    const sent = new Map<string | null, string>();
    for (const w of [...r.watchers]) {
      if (w.valid && !(await w.valid())) {
        // Reconnecting identifies the viewer again.
        w.socket.close();
        continue;
      }
      if (!can(w.actor, 'game.view', game)) {
        w.socket.close(TABLE_GONE);
        continue;
      }
      if (barred(t, w.actor.id)) {
        w.socket.close(TABLE_BARRED);
        continue;
      }
      const who = t.record?.seats.some((s) => s.player && s.player === w.actor.id)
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

  async function begin(t: Row, game: GameDetail, players: Row['players']) {
    if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
    const min = tableMinimum(game.manifest);
    if (players.length < min) throw new HttpError(409, `This game needs ${min} players`);
    if (players.length > game.manifest.seats.max)
      throw new HttpError(409, 'There are too many players for this game');
    // Each rematch moves the first seat along.
    const order = t.match ? [...players.slice(1), players[0]] : players;
    const name = namer(
      app,
      order.map((p) => p.id),
    );
    const settings = settingsFor(game, t.settings);
    const made = await matches.create({
      game,
      seats: order.map((p) => ({ player: p.id, name: name(p.id) })),
      settings,
      daily: false,
      ranked: ranks(game.manifest, 'online'),
    });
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
        order.map((p) => ({ id: p.id, ready: false })),
      );
      store.run(
        'UPDATE tables SET match = ?, settings = ? WHERE id = ?',
        made.id,
        JSON.stringify(settings),
        t.id,
      );
    });
    if (t.record) matches.close(t.record.id);
  }

  /** Starts by itself when a waiting table fills or everyone wants a rematch. */
  async function maybeBegin(id: string, game: GameDetail) {
    const t = get(id);
    if (!t || (t.status === 'playing' && !renewable(t))) return;
    const n = t.players.length;
    const go =
      t.status === 'waiting'
        ? n === game.manifest.seats.max
        : n >= tableMinimum(game.manifest) && t.players.every((p) => p.ready);
    if (go) await begin(t, game, t.players);
  }

  async function act(t: Row, game: GameDetail, actor: Actor, action: TableAction, o: any) {
    const me = actor.id!;
    const mine = t.players.find((p) => p.id === me);
    if (action === 'join') {
      if (mine) return;
      requireCan(actor, 'table.join', game);
      if (t.status === 'playing') throw new HttpError(409, 'This game has already started');
      if (t.players.length >= game.manifest.seats.max)
        throw new HttpError(409, 'This table is full');
      room(me);
      seat(t.id, [...t.players, { id: me, ready: true }]);
      return maybeBegin(t.id, game);
    }
    if (!mine) throw new HttpError(403, "You're not at this table");
    const live = () => {
      if (t.status !== 'playing' || !t.record || o.match !== t.record.id)
        throw new HttpError(409, 'This match is over');
      return t.record;
    };
    const idle = () => {
      if (t.status === 'playing') throw new HttpError(409, 'A game is in progress');
    };
    switch (action) {
      case 'leave':
        if (t.status === 'playing') throw new HttpError(409, 'Forfeit the game before you leave');
        drop(t.id, me);
        if (t.status === 'over') await maybeBegin(t.id, game);
        return;
      case 'settings':
        idle();
        requireCan(actor, 'table.host', { ownerId: t.host });
        store.run(
          'UPDATE tables SET settings = ?, touched = ? WHERE id = ?',
          JSON.stringify(checked(game, o.settings)),
          now(),
          t.id,
        );
        return;
      case 'start':
        idle();
        requireCan(actor, 'table.join', game);
        if (t.status === 'waiting') requireCan(actor, 'table.host', { ownerId: t.host });
        else if (!mine.ready) throw new HttpError(409, 'Ask for a rematch first');
        return begin(
          t,
          game,
          t.players.filter((p) => p.ready),
        );
      case 'rematch':
        if (!renewable(t)) idle();
        requireCan(actor, 'table.join', game);
        if (t.status === 'waiting') throw new HttpError(409, 'The first game has not started');
        if (o.ready !== false && t.status === 'over') room(me);
        seat(
          t.id,
          t.players.map((p) => (p.id === me ? { id: me, ready: o.ready !== false } : p)),
        );
        return maybeBegin(t.id, game);
      case 'forfeit':
        await matches.forfeit(live().id, me);
        touch(t.id);
        return;
      case 'claim': {
        const r = live();
        const claim = claimFor(r, me);
        if (!claim || now() < claim.at) throw new HttpError(409, "It's too soon to claim a win");
        await matches.forfeit(r.id, claim.player, r.match!.seq);
        touch(t.id);
        return;
      }
    }
  }

  // Asking to replace an unranked match isn't asking for a rematch after it.
  matches.onFinish((r) => {
    if (!r.solo && outlived(r))
      store.run(
        'UPDATE table_players SET ready = 0 WHERE tbl = (SELECT id FROM tables WHERE match = ?)',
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
    const ids = idsOf(id);
    for (const t of ids) evict(t, id);
    later(new Set([...ids, ...watchedBy(id)]));
  });
  // Whoever blocks leaves the tables they share and forfeits any match there.
  blocks.onBlock((viewer, player) => {
    const theirs = new Set(idsOf(player));
    const ids = idsOf(viewer).filter((id) => theirs.has(id));
    for (const t of ids) evict(t, viewer, true);
    later(new Set([...ids, ...watchedBy(viewer, player)]));
  });

  return {
    async open(actor: Actor, slug: unknown, settings: unknown): Promise<Table> {
      const game = await gameFor(app, actor, slug, 'table.join');
      if (!hasTables(game.manifest)) throw new HttpError(400, "This game can't be played online");
      const me = actor.id!;
      const chosen = checked(game, settings);
      // Opening twice returns the same empty table.
      const same = active(me).find(
        (t) => t.game === game.slug && t.status === 'waiting' && t.players.length === 1,
      );
      const id = same?.id ?? randomBytes(9).toString('base64url');
      if (!same) room(me);
      store.tx(() => {
        if (same) {
          store.run(
            'UPDATE tables SET settings = ?, touched = ? WHERE id = ?',
            JSON.stringify(chosen),
            now(),
            id,
          );
          return;
        }
        store.run(
          'INSERT INTO tables VALUES (?, ?, ?, ?, NULL, ?)',
          id,
          game.slug,
          me,
          JSON.stringify(chosen),
          now(),
        );
        seat(id, [{ id: me, ready: true }]);
      });
      changed(id);
      return look(need(id), game, me);
    },

    async view(actor: Actor, id: string) {
      const game = await gameFor(app, actor, need(id).game);
      return look(admit(need(id), actor.id), game, actor.id);
    },

    list(actor: Actor): TableSummary[] {
      const me = actor.id;
      if (!me) return [];
      const all = active(me);
      const name = namer(
        app,
        all.flatMap((t) => t.players.map((p) => p.id)),
      );
      return all.map((t) => ({
        id: t.id,
        game: t.game,
        status: t.status as TableSummary['status'],
        others: t.players.filter((p) => p.id !== me).map((p) => name(p.id)),
        myTurn: !!t.record?.match?.turn.some((s) => t.record!.seats[s].player === me),
      }));
    },

    act: (actor: Actor, id: string, action: TableAction, o: object) =>
      serial(id, async () => {
        if (!actor.id) throw new HttpError(401, 'Sign in first');
        const game = await gameFor(app, actor, need(id).game);
        const seated = () =>
          !!store.get('SELECT 1 FROM table_players WHERE tbl = ? AND player = ?', id, actor.id);
        const before = seated();
        try {
          await act(admit(need(id), actor.id), game, actor, action, o);
          changed(id);
        } catch (e) {
          // An action that failed partway may still have changed something.
          if (before || seated()) changed(id);
          throw e;
        }
        return action === 'leave' ? null : look(admit(need(id), actor.id), game, actor.id);
      }),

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
      // The newest tab wins.
      if (same.length >= L.socketsPerPlayer)
        same.reduce((a, b) => (a.since < b.since ? a : b)).socket.close(TABLE_ELSEWHERE);
      return true;
    },

    /** Follows a table until the returned function is called. */
    watch(actor: Actor, id: string, socket: LiveSocket, valid?: Watcher['valid']) {
      const r = rooms.get(id) ?? { watchers: new Set(), match: null, busy: false, again: false };
      rooms.set(id, r);
      const w = { actor, socket, since: ++rev, valid };
      r.watchers.add(w);
      sockets++;
      changed(id);
      return () => {
        if (!r.watchers.delete(w)) return;
        sockets--;
        if (r.watchers.size) return changed(id);
        follow(id, r, null);
        rooms.delete(id);
      };
    },

    forget(player: string) {
      const ids = idsOf(player);
      for (const id of ids) drop(id, player);
      store.run('DELETE FROM tables WHERE host = ?', player);
      return () => {
        for (const r of rooms.values())
          for (const w of r.watchers) if (w.actor.id === player) w.socket.close();
        for (const id of ids) changed(id);
      };
    },

    sweep() {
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
      for (const r of rooms.values()) {
        r.stop?.();
        for (const w of r.watchers) w.socket.close(1001);
      }
      rooms.clear();
    },
  };
}
