// Seats players who have nobody to play with. See docs/matchmaking.md.
import { randomBytes, randomInt } from 'node:crypto';
import {
  type Actor,
  billingOn,
  can,
  type FoundGame,
  MATCHMAKING_LIMITS as L,
  MATCHMAKING_FLAG,
  MATCHMAKING_PATH,
  type MatchAnswer,
  type MatchGame,
  type MatchSearch,
  type MatchWishes,
  matchGame,
  pacesOf,
  readWishes,
  type SearchEnd,
  type TablePace,
  usedUpWords,
  type WaitingRoom,
} from 'zolvery/platform';
import { ExecError } from 'zolvery/runtime';
import { BLOCKS, billing, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, usedUp } from '../core/http';
import { limiter, serial } from '../core/limit';
import { body, cache } from '../core/shared';
import { inBatches } from '../core/store';
import { FLAGS_SERVICE } from '../flags/contract';
import { NOTIFICATIONS } from '../notifications/service';
import { TABLES } from '../tables/events';
import { findGroups, type Group, type Seeker, seatsFor } from './matcher';
import { MATCHMAKING } from './service';

/** One row for each player: the search under way, or how the last one ended. */
const SQL = `
CREATE TABLE match_searches (
  player TEXT PRIMARY KEY,
  wishes TEXT NOT NULL,
  since INTEGER NOT NULL,
  state TEXT NOT NULL,
  tbl TEXT,
  touched INTEGER NOT NULL
);
CREATE INDEX match_searches_touched ON match_searches (touched);
`;

interface Row {
  player: string;
  wishes: string;
  since: number;
  state: 'waiting' | 'matched' | SearchEnd;
  tbl: string | null;
  touched: number;
}

interface Offer extends Group {
  id: string;
  until: number;
  accepted: Set<string>;
}

interface Waiting extends Seeker {
  apart: Set<string>;
  /** When the player's page was last heard from. */
  seen: number;
  offer?: Offer;
  again?: boolean;
  /** Set when the search began where paid plans don't hold finding players back. */
  ungated?: boolean;
}

interface Listed extends MatchGame {
  found: FoundGame;
}

const IDLE: MatchSearch = { wishes: null, state: { kind: 'idle' } };
const lifeOf = (w: MatchWishes) => (w.pace === 'live' ? L.liveMs : L.unhurriedMs);

function shuffled<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function matchmakingFeature(now = () => Date.now()) {
  return defineFeature({
    name: 'matchmaking',
    after: ['auth', 'flags', 'moderation', 'tables'],
    migrations: [SQL],
    setup(app) {
      const { store } = app;
      const B = BUDGET.matchmaking;
      const flags = app.services.get(FLAGS_SERVICE);
      const players = app.services.get(PLAYERS);
      const blocks = app.services.get(BLOCKS);
      const tables = app.services.get(TABLES);
      const on = (a: Actor, from: Parameters<typeof flags.subject>[1]) =>
        flags.on(MATCHMAKING_FLAG, flags.subject(a, from));
      app.onStart(() => {
        billing(app).provide('table.seek', {
          on: (a, req) => (a ? on(a, req) : flags.anyone(MATCHMAKING_FLAG)),
        });
        billing(app).provide('table.matched', { counted: true });
      });
      app.services.provide(MATCHMAKING, {
        offered: () => flags.anyone(MATCHMAKING_FLAG),
        webOnly: (reader) => flags.webOnly(MATCHMAKING_FLAG, reader),
      });

      /** Every search under way, at most `B.searches`. */
      const line = new Map<string, Waiting>();
      const offers = new Map<string, Offer>();
      /** Changes to the line happen one at a time. */
      const turn = serial();
      const resting = cache<string, number>(200);
      let loaded = false;
      let closed = false;
      let from = 0;

      // Games.

      let games = new Map<string, Listed>();
      let readAt = -Infinity;
      /** Players who want the same share one list of seats. */
      let shared = cache<string, Seeker['seats']>(200);
      const seatsOf = (w: MatchWishes) => {
        const key = JSON.stringify([
          [...w.games].sort(),
          w.pace,
          w.sizes,
          w.lengths,
          w.ranked,
          !!w.realtime,
        ]);
        let s = shared.get(key);
        if (!s) {
          s = seatsFor(w, games);
          shared.set(key, s);
        }
        return s;
      };
      async function refresh() {
        if (now() - readAt < B.gamesMs) return;
        const next = new Map<string, Listed>();
        for (const g of await app.catalog.list()) {
          const m = matchGame(g);
          if (m)
            next.set(g.slug, {
              ...m,
              found: { slug: g.slug, title: g.manifest.name, icon: g.icon },
            });
        }
        games = next;
        readAt = now();
        shared = cache(200);
        for (const w of line.values()) w.seats = seatsOf(w.wishes);
      }

      // The line.

      const rowOf = (player: string) =>
        store.get<Row>('SELECT * FROM match_searches WHERE player = ?', player);
      const forget = (player: string) =>
        store.run('DELETE FROM match_searches WHERE player = ?', player);
      const settle = (player: string, state: Row['state'], tbl: string | null = null) =>
        store.run(
          "UPDATE match_searches SET state = ?, tbl = ?, touched = ? WHERE player = ? AND state = 'waiting'",
          state,
          tbl,
          now(),
          player,
        );

      async function enter(id: string, wishes: MatchWishes, since: number) {
        const apart = new Set(await blocks.apartFrom(id));
        const w: Waiting = { id, wishes, since, apart, seats: seatsOf(wishes), seen: now() };
        line.set(id, w);
        return w;
      }

      async function load() {
        if (loaded) return;
        await refresh();
        const rows = await store.all<Row>(
          "SELECT * FROM match_searches WHERE state = 'waiting' ORDER BY since LIMIT ?",
          B.searches,
        );
        for (const r of rows) {
          const wishes = readWishes(JSON.parse(r.wishes));
          if (wishes) await enter(r.player, wishes, r.since);
          else await forget(r.player);
        }
        loaded = true;
      }

      /** Calls off an offer. Everyone but `gone` keeps their place. */
      function callOff(o: Offer, gone: readonly string[], again = true) {
        offers.delete(o.id);
        for (const p of o.players) {
          const w = line.get(p);
          if (!w) continue;
          w.offer = undefined;
          if (!gone.includes(p)) {
            w.again = again;
            // They were here a moment ago.
            w.seen = Math.max(w.seen, now());
          }
        }
      }
      function take(id: string) {
        const w = line.get(id);
        if (!w) return;
        if (w.offer) callOff(w.offer, [id]);
        line.delete(id);
      }
      async function end(id: string, why: SearchEnd) {
        await settle(id, why);
        take(id);
      }

      const drop = async (id: string) => {
        await forget(id);
        store.afterCommit(() => take(id));
      };
      players.onDelete(drop);
      players.onHide(async (id, hidden) => {
        if (hidden) await drop(id);
      });
      blocks.onBlock(async (a, b) => {
        store.afterCommit(() => {
          const [x, y] = [line.get(a), line.get(b)];
          if (!x || !y) return;
          x.apart.add(b);
          y.apart.add(a);
          if (x.offer && x.offer === y.offer) callOff(x.offer, []);
        });
      });

      const realtime = (slug: string) => !!games.get(slug)?.realtime;
      /** Real-time matches that may still be offered. Each offer holds a place. */
      const room = () =>
        tables.realtimeRoom() - [...offers.values()].filter((o) => realtime(o.game)).length;

      // Whoever came to a game someone else missed goes back to their place in line.
      const unhear = tables.on(async (e) => {
        if (e.kind !== 'missed') return;
        await turn(async () => {
          if (closed) return;
          await load();
          const rows = await store.all<Row>(
            "SELECT * FROM match_searches WHERE state = 'matched' AND tbl = ?",
            e.table.id,
          );
          for (const r of rows) {
            const wishes = readWishes(JSON.parse(r.wishes));
            if (!wishes) continue;
            const back = e.came.includes(r.player) && line.size < B.searches;
            const { changes } = await store.run(
              "UPDATE match_searches SET state = ?, tbl = NULL, touched = ? WHERE player = ? AND state = 'matched' AND tbl = ?",
              back ? 'waiting' : 'absent',
              now(),
              r.player,
              e.table.id,
            );
            if (back && changes) (await enter(r.player, wishes, r.since)).again = true;
          }
        });
      });

      /** Whether this player can still be seated. */
      async function able(id: string, pace: TablePace) {
        const a = await players.get(id);
        return (
          !!a &&
          flags.granted(MATCHMAKING_FLAG, flags.subject(a)) &&
          can(a, 'table.match') &&
          (line.get(id)?.ungated ||
            (can(a, 'table.seek') && (await billing(app).left(a, 'table.matched'))?.left !== 0)) &&
          !(await tables.refusal(id, pace))
        );
      }

      /** Starts the group's match. False when it couldn't. */
      async function start(g: Group): Promise<boolean> {
        const setup = games.get(g.game)?.[g.pace];
        if (!setup) return false;
        const unable: string[] = [];
        for (const p of g.players) if (!(await able(p, g.pace))) unable.push(p);
        if (unable.length) {
          for (const p of unable) await end(p, 'unavailable');
          return false;
        }
        if (g.players.some((p) => !line.has(p))) return false;
        let table: string;
        try {
          table = await tables.gather({
            game: g.game,
            players: shuffled(g.players),
            settings: setup.settings,
            pace: g.pace,
            ranked: g.ranked,
          });
        } catch (e) {
          if (e instanceof ExecError && e.kind === 'busy') return false;
          if (!(e instanceof HttpError)) console.error(e);
          const passing = e instanceof HttpError && (e.status === 409 || e.status === 503);
          resting.set(g.game, now() + (passing ? L.gatherMs.live : B.restMs));
          return false;
        }
        await store.tx(async () => {
          for (const p of g.players) await settle(p, 'matched', table);
        });
        for (const p of g.players) {
          const w = line.get(p);
          if (w) w.offer = undefined;
          take(p);
          if (w?.ungated || !billing(app).anyone) continue;
          try {
            const a = await players.get(p);
            if (a) await billing(app).spend(a, 'table.matched', async () => {});
          } catch (e) {
            if (!(e instanceof HttpError)) console.error(e);
          }
        }
        return true;
      }

      function propose(g: Group) {
        const o: Offer = {
          ...g,
          id: randomBytes(9).toString('base64url'),
          until: now() + L.acceptMs,
          accepted: new Set(),
        };
        offers.set(o.id, o);
        const title = games.get(g.game)!.found.title;
        for (const p of g.players) {
          const w = line.get(p)!;
          w.offer = o;
          w.again = false;
          app.services.find(NOTIFICATIONS)?.tell({
            // Installed apps know this kind, and it asks the same of the player.
            kind: 'invited',
            to: p,
            path: MATCHMAKING_PATH,
            tag: 'find-players',
            ttl: L.acceptMs / 1000,
            reaches: on,
            webOnly: flags.webOnly(MATCHMAKING_FLAG),
            words: async () =>
              offers.has(o.id) && !o.accepted.has(p)
                ? {
                    title: `Players found for ${title}`,
                    body: `Accept within ${L.acceptMs / 1000} seconds to play.`,
                  }
                : null,
          });
        }
      }

      const here = (w: Waiting) => now() - w.seen < L.awayMs;

      async function pass() {
        if (closed) return;
        if (!flags.anyone(MATCHMAKING_FLAG)) {
          for (const o of [...offers.values()]) callOff(o, []);
          return;
        }
        await load();
        if (!line.size) return;
        await refresh();
        for (const o of [...offers.values()])
          if (o.until <= now()) {
            const missed = o.players.filter((p) => !o.accepted.has(p));
            callOff(o, missed);
            for (const p of missed) await end(p, 'missed');
          }
        const free: Seeker[] = [];
        for (const w of [...line.values()]) {
          if (w.offer) continue;
          if (now() - w.since >= lifeOf(w.wishes)) await end(w.id, 'expired');
          else if (!here(w) && w.wishes.pace === 'live') await end(w.id, 'away');
          else if (!w.seats.live.size && !w.seats.unhurried.size) await end(w.id, 'unavailable');
          else free.push(here(w) ? w : { ...w, seats: { ...w.seats, live: new Map() } });
        }
        if (free.length < 2) return;
        let open: ReadonlyMap<string, MatchGame> = games;
        let left = room();
        if (resting.size || left <= 0)
          open = new Map(
            [...games].filter(
              ([slug, g]) => (resting.get(slug) ?? 0) <= now() && (left > 0 || !g.realtime),
            ),
          );
        const groups = findGroups(free, open, now(), {
          anchors: B.anchors,
          most: B.starts,
          from,
        });
        from += B.anchors;
        for (const g of groups) {
          if (closed) return;
          if (g.players.some((p) => !line.has(p))) continue;
          // Those passed over here are matched in the next pass.
          if (realtime(g.game) && left-- <= 0) continue;
          if (g.pace === 'unhurried') {
            await start(g);
            continue;
          }
          // Nobody is asked to accept a match that can't start.
          let ok = true;
          for (const p of g.players)
            if (!(await able(p, 'live'))) {
              await end(p, 'unavailable');
              ok = false;
            }
          if (ok && g.players.every((p) => line.has(p))) propose(g);
        }
      }
      const tick = () => turn(pass);
      app.every(B.tickMs, tick);
      app.every(3600_000, async () => {
        await inBatches(
          store,
          async (limit) =>
            (
              await store.run(
                `DELETE FROM match_searches WHERE player IN
                 (SELECT player FROM match_searches WHERE touched < ? AND state != 'waiting' LIMIT ?)`,
                now() - L.keepMs,
                limit,
              )
            ).changes,
        );
      });
      app.onClose(async () => {
        closed = true;
        unhear();
        await turn(async () => {});
      });

      // Answering players.

      const overlaps = (a: MatchWishes, b: MatchWishes) =>
        a.pace === 'either' || b.pace === 'either' || a.pace === b.pace;

      async function view(actor: Actor): Promise<MatchSearch> {
        const me = actor.id!;
        if (!loaded) await turn(load);
        const w = line.get(me);
        if (w) {
          w.seen = now();
          const o = w.offer;
          const game = o && games.get(o.game)?.found;
          if (o && game)
            return {
              wishes: w.wishes,
              state: {
                kind: 'offer',
                offer: {
                  id: o.id,
                  game,
                  players: o.players.length,
                  ranked: o.ranked,
                  ...(realtime(o.game) ? { realtime: true as const } : {}),
                  leftMs: Math.max(0, o.until - now()),
                  accepted: o.accepted.has(me),
                  ready: o.accepted.size,
                },
              },
            };
          let others = 0;
          for (const x of line.values())
            if (x !== w && !w.apart.has(x.id) && !x.apart.has(me) && overlaps(w.wishes, x.wishes))
              others++;
          return {
            wishes: w.wishes,
            state: {
              kind: 'waiting',
              waitedMs: Math.max(0, now() - w.since),
              others,
              ...(w.again ? { again: true as const } : {}),
              ...(room() <= 0 && [...w.seats.live.keys()].some(realtime)
                ? { busy: true as const }
                : {}),
            },
          };
        }
        const r = await rowOf(me);
        const wishes = r && readWishes(JSON.parse(r.wishes));
        if (!r || !wishes || r.state === 'waiting') return IDLE;
        if (now() - r.touched >= L.keepMs) return IDLE;
        if (r.state !== 'matched') return { wishes, state: { kind: 'idle', ended: r.state } };
        const t = r.tbl ? await tables.brief(actor, r.tbl) : null;
        if (t?.status !== 'playing' || !t.players.some((p) => p.id === me)) {
          // A game called off may be putting this player back in line.
          if (t && realtime(t.game)) {
            await tables.told();
            if ((await rowOf(me))?.state !== 'matched') return view(actor);
          }
          return { wishes, state: { kind: 'idle' } };
        }
        const icon = games.get(t.game)?.found.icon ?? null;
        return {
          wishes,
          state: {
            kind: 'matched',
            table: t.id,
            game: { slug: t.game, title: t.title, icon },
            pace: t.pace,
            others: t.players.filter((p) => p.id !== me).map(({ id, name }) => ({ id, name })),
            ...(realtime(t.game) && now() - r.touched < L.realtime.arriveMs + 3 * L.pollMs
              ? { arriving: true as const }
              : {}),
          },
        };
      }

      async function refusalFor(me: string, paces: TablePace[]) {
        let why: string | null = null;
        for (const p of paces) {
          why = await tables.refusal(me, p);
          if (!why) return null;
        }
        return why;
      }

      const reads = limiter(B.readsPerMinute, 60_000, now);
      const changes = limiter(B.changesPerMinute, 60_000, now);
      const shown = { shown: on };
      const small = { shown: on, bodyBytes: 1024 };

      app.route(
        'GET /api/matchmaking',
        async ({ actor }) => {
          if (!can(actor, 'table.match')) return IDLE;
          reads(actor.id!);
          return view(actor);
        },
        shown,
      );

      app.route(
        'GET /api/matchmaking/room',
        async ({ actor }): Promise<WaitingRoom> => {
          const me = actor.id!;
          reads(me);
          if (!loaded) await turn(load);
          const mine = line.size ? await blocks.apartFrom(me) : new Set<string>();
          const waiting = { live: 0, unhurried: 0 };
          const counts = new Map<string, number>();
          for (const w of line.values()) {
            if (w.id === me || mine.has(w.id)) continue;
            for (const p of pacesOf(w.wishes.pace)) waiting[p]++;
            for (const g of w.wishes.games) counts.set(g, (counts.get(g) ?? 0) + 1);
          }
          const wanted = [...counts]
            .sort((a, b) => b[1] - a[1])
            .slice(0, B.wanted)
            .map(([slug, n]) => ({ slug, players: n }));
          const quota = await billing(app).left(actor, 'table.matched');
          const refusal =
            quota?.left === 0
              ? usedUpWords('table.matched', quota.most)
              : await refusalFor(me, ['live', 'unhurried']);
          return { waiting, wanted, refusal };
        },
        { shown: on, allow: 'table.match' },
      );

      app.route(
        'POST /api/matchmaking',
        async (ctx) => {
          const me = ctx.actor.id!;
          changes(me);
          ctx.require('table.seek');
          const quota = await billing(app).left(ctx.actor, 'table.matched');
          if (quota?.left === 0) throw usedUp('table.matched', quota.most);
          const wishes = readWishes(await ctx.body());
          if (!wishes) throw new HttpError(400, "Those choices don't work. Try again.");
          if (now() - readAt >= B.gamesMs) await turn(refresh);
          for (const g of wishes.games)
            if (!games.has(g))
              throw new HttpError(400, "One of those games can't be played with new players");
          const seats = seatsOf(wishes);
          const paces = pacesOf(wishes.pace).filter((p) => seats[p].size);
          if (!paces.length) throw new HttpError(400, 'No games fit those choices');
          const why = await refusalFor(me, paces);
          if (why) throw new HttpError(409, why);
          await turn(async () => {
            await load();
            const was = line.get(me);
            if (was?.offer) return;
            if (!was && line.size >= B.searches)
              throw new HttpError(503, 'Lots of people are looking right now. Try again soon.');
            // Changing one's mind keeps one's place, unless it changes how long a search lasts.
            const keep = was && lifeOf(was.wishes) === lifeOf(wishes);
            const since = keep ? was.since : now();
            await store.tx(async () => {
              if (!(await players.get(me))) throw new HttpError(401, 'Sign in first');
              await store.run(
                `INSERT INTO match_searches (player, wishes, since, state, tbl, touched)
                 VALUES (?, ?, ?, 'waiting', NULL, ?)
                 ON CONFLICT (player) DO UPDATE SET wishes = excluded.wishes, since = excluded.since,
                 state = excluded.state, tbl = NULL, touched = excluded.touched`,
                me,
                JSON.stringify(wishes),
                since,
                now(),
              );
            });
            if (was) Object.assign(was, { wishes, since, seats: seatsOf(wishes), again: false });
            const w = was ?? (await enter(me, wishes, since));
            w.ungated =
              !billingOn(ctx.actor, 'table.seek') && !billingOn(ctx.actor, 'table.matched');
            await pass();
          });
          return view(ctx.actor);
        },
        { shown: on, allow: 'table.match', bodyBytes: 8 * 1024 },
      );

      app.route(
        'POST /api/matchmaking/answer',
        async (ctx) => {
          const me = ctx.actor.id!;
          changes(me);
          ctx.require('table.seek');
          const { offer, accept } = body<MatchAnswer>(await ctx.body());
          if (typeof offer !== 'string' || typeof accept !== 'boolean')
            throw new HttpError(400, 'Accept or decline');
          await turn(async () => {
            const o = line.get(me)?.offer;
            // An offer that is gone is answered with where the search stands now.
            if (!o || o.id !== offer) return;
            if (o.until <= now()) return pass();
            if (!accept) {
              await forget(me);
              take(me);
              return;
            }
            o.accepted.add(me);
            if (o.accepted.size < o.players.length) return;
            offers.delete(o.id);
            let began = false;
            try {
              began = await start(o);
            } finally {
              if (!began) callOff(o, [], false);
            }
          });
          return view(ctx.actor);
        },
        { ...small, allow: 'table.match' },
      );

      // Leaving, or putting away how the last search ended.
      app.route(
        'POST /api/matchmaking/leave',
        async (ctx) => {
          const me = ctx.actor.id!;
          changes(me);
          ctx.require('table.seek');
          await turn(async () => {
            await forget(me);
            take(me);
          });
          return IDLE;
        },
        { ...small, allow: 'table.leave' },
      );
    },
  });
}

export default matchmakingFeature();
