// Friends lists. Two players become friends when one asks and the other accepts.
import {
  type Actor,
  can,
  type FindFriend,
  type FlagClient,
  FRIEND_REQUEST_DAYS,
  FRIENDS_FLAG,
  FRIENDS_MAX,
  FRIENDS_PAGE,
  type Friend,
  type FriendSettings,
  type FriendTie,
  hasAccount,
  linkedPlayer,
  offered,
} from 'zolvery/platform';
import { BLOCKS, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, cache, listeners } from '../core/shared';
import { inBatches } from '../core/store';
import { FLAGS_SERVICE } from '../flags/contract';
import { MATCHES } from '../matches/service';
import { NOTIFICATIONS } from '../notifications/service';
import { FRIENDS } from './service';

// One row for each pair. `state` is `asked`, `friends`, `declined`, or `withdrawn`.
// A declined request looks open to its sender until it expires, so it can't be
// sent again at once. `withdrawn` is a declined one its sender took back.
const SQL = `
CREATE TABLE friendships (
  pair TEXT PRIMARY KEY,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL,
  state TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX friendships_sender ON friendships (sender);
CREATE INDEX friendships_recipient ON friendships (recipient);
CREATE INDEX friendships_at ON friendships (at);`;
// Accounts that take no friend requests.
const CLOSED_SQL = 'CREATE TABLE friends_closed (player TEXT PRIMARY KEY);';

interface Row {
  pair: string;
  sender: string;
  recipient: string;
  state: 'asked' | 'friends' | 'declined' | 'withdrawn';
  at: number;
}

const DAY = 86_400_000;
const KEEP = FRIEND_REQUEST_DAYS * DAY;
const MINE = '(sender = ? OR recipient = ?)';
const LIVE = "(state = 'friends' OR at > ?)";
const pairOf = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);
const otherOf = (r: Row, me: string) => (r.sender === me ? r.recipient : r.sender);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const unreachable = () => new HttpError(404, "You can't add that player");
const full = () =>
  new HttpError(409, `You can have up to ${FRIENDS_MAX} friends. Remove one to add another.`);
const theirFull = () => new HttpError(409, "That player can't take more friend requests now.");

function tieOf(r: Row | undefined, me: string): FriendTie {
  if (!r) return 'none';
  if (r.state === 'friends') return 'friends';
  if (r.sender === me) return r.state === 'withdrawn' ? 'none' : 'asked';
  return r.state === 'asked' ? 'asking' : 'none';
}

export default defineFeature({
  name: 'friends',
  after: ['auth', 'flags', 'matches', 'moderation'],
  migrations: [SQL, CLOSED_SQL],
  setup(app) {
    const { store } = app;
    const L = BUDGET.friends;
    const flags = app.services.get(FLAGS_SERVICE);
    const people = app.services.get(PLAYERS);
    const blocks = app.services.get(BLOCKS);
    const matches = app.services.get(MATCHES);
    /** Whether `a` has friends lists on the client asking. */
    const on = (a: Actor, from: Parameters<typeof flags.subject>[1]) =>
      flags.on(FRIENDS_FLAG, flags.subject(a, from));
    /** Whether `a`'s account has them anywhere. */
    const has = (a: Actor) => flags.granted(FRIENDS_FLAG, flags.subject(a));
    const ended = listeners<[string, string]>({ strict: true });
    const pace = limiter(L.perMinute, 60_000);
    const finds = limiter(L.findsPerMinute, 60_000);
    const asks = limiter(L.asksPerHour, 3600_000);
    /** When each pair last led to a notification, so asking over and over stays quiet. */
    const told = cache<string, number>(5000);

    const since = () => Date.now() - KEEP;
    const get = (a: string, b: string) =>
      store.get<Row>(`SELECT * FROM friendships WHERE pair = ? AND ${LIVE}`, pairOf(a, b), since());
    const all = (me: string) =>
      store.all<Row>(
        `SELECT * FROM friendships WHERE ${MINE} AND ${LIVE} ORDER BY at DESC, pair`,
        me,
        me,
        since(),
      );
    const count = async (where: string, ...args: (string | number)[]) =>
      (await store.get<{ n: number }>(
        `SELECT count(*) AS n FROM friendships WHERE ${where}`,
        ...args,
      ))!.n;
    const held = (id: string) => count(`${MINE} AND state = 'friends'`, id, id);
    const drop = (a: string, b: string) =>
      store.run('DELETE FROM friendships WHERE pair = ?', pairOf(a, b));
    const mark = (r: Row, state: Row['state'], at = r.at) =>
      store.run('UPDATE friendships SET state = ?, at = ? WHERE pair = ?', state, at, r.pair);
    const guard = async (a: string, b: string) => {
      for (const id of [a, b].sort()) await store.guard(`friends:${id}`);
    };

    // Cleanup works whatever the flag says.
    people.onDelete(
      async (id) => {
        await store.guard(`friends:${id}`);
        await store.run(`DELETE FROM friendships WHERE ${MINE}`, id, id);
        await store.run('DELETE FROM friends_closed WHERE player = ?', id);
      },
      {
        drain: async (id) => {
          for (const col of ['sender', 'recipient'])
            await inBatches(
              store,
              async (limit) =>
                (
                  await store.run(
                    `DELETE FROM friendships WHERE pair IN
                     (SELECT pair FROM friendships WHERE ${col} = ? LIMIT ?)`,
                    id,
                    limit,
                  )
                ).changes,
            );
        },
      },
    );
    // Friendships wait out of sight while a player is hidden. Requests don't.
    people.onHide(async (id, hidden) => {
      if (!hidden) return;
      await store.guard(`friends:${id}`);
      await store.run(`DELETE FROM friendships WHERE ${MINE} AND state != 'friends'`, id, id);
    });
    blocks.onBlock(
      async (a, b) => {
        await guard(a, b);
        await drop(a, b);
      },
      { late: true },
    );
    app.every(3600_000, async () => {
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM friendships WHERE pair IN
               (SELECT pair FROM friendships WHERE at <= ? AND state != 'friends' LIMIT ?)`,
              since(),
              limit,
            )
          ).changes,
      );
    });

    /** Those of `ids` whom `me` can reach now, with their names. */
    async function reachable(me: string, ids: string[]): Promise<Map<string, string>> {
      const out = new Map<string, string>();
      if (!ids.length) return out;
      const apart = await blocks.apartFrom(me);
      let open = [...(await people.joined(ids.filter((id) => id !== me && !apart.has(id)))).keys()];
      if (!flags.everyone(FRIENDS_FLAG))
        open = await sequential.filter(open, async (id) => {
          const a = await people.get(id);
          return !!a && has(a);
        });
      if (!open.length) return out;
      const names = await people.names(open);
      for (const id of ids) {
        const name = names.get(id);
        if (name !== undefined) out.set(id, name);
      }
      return out;
    }
    /** The other player, when `me` may befriend them now. */
    async function other(me: Actor, id: unknown): Promise<Actor> {
      const a = isId(id) && id !== me.id ? await people.get(id) : null;
      if (!a || !hasAccount(a) || a.hidden || !has(a) || (await blocks.apart(me.id!, a.id!)))
        throw unreachable();
      requireCan(me, 'account.befriend', { ownerId: a.id });
      return a;
    }
    const shown = (id: string, name: string, r: Row | undefined, me: string): Friend => {
      const tie = tieOf(r, me);
      return tie === 'none' ? { id, name, tie } : { id, name, tie, at: r!.at };
    };
    /** Those of `ids` who take no friend requests. */
    const closed = async (ids: string[]) =>
      new Set(
        ids.length
          ? (
              await store.all<{ player: string }>(
                'SELECT player FROM friends_closed WHERE player IN (?)',
                ids,
              )
            ).map((r) => r.player)
          : [],
      );
    const isClosed = async (id: string) => (await closed([id])).has(id);
    /** One player the viewer looked up. */
    const looked = async (id: string, name: string, me: string): Promise<Friend> => {
      const f = shown(id, name, await get(me, id), me);
      return f.tie === 'none' && (await isClosed(id)) ? { ...f, closed: true } : f;
    };
    /** Only so many declines are remembered. */
    const trim = (me: string) =>
      store.run(
        `DELETE FROM friendships WHERE pair IN (SELECT pair FROM friendships
         WHERE recipient = ? AND state IN ('declined', 'withdrawn')
         ORDER BY at DESC, pair LIMIT ? OFFSET ?)`,
        me,
        L.declined,
        L.declined,
      );

    app.services.provide(FRIENDS, {
      offered: () => flags.anyone(FRIENDS_FLAG),
      webOnly: (reader) => flags.webOnly(FRIENDS_FLAG, reader),
      on,
      async of(actor, client) {
        const me = actor.id;
        if (!me || !on(actor, client) || !can(actor, 'account.friends')) return [];
        const rows = await store.all<Row>(
          `SELECT * FROM friendships WHERE ${MINE} AND state = 'friends' ORDER BY at DESC, pair`,
          me,
          me,
        );
        return [
          ...(
            await reachable(
              me,
              rows.map((r) => otherOf(r, me)),
            )
          ).keys(),
        ];
      },
      onEnd: ended.add,
    });

    /** Tells `to` what `by` did, if it still holds when the notification goes out. */
    function tell(to: string, by: string, tie: 'asking' | 'friends') {
      const key = `${pairOf(to, by)} ${tie} ${to}`;
      const now = Date.now();
      if ((told.get(key) ?? 0) > now - DAY) return;
      told.set(key, now);
      app.services.find(NOTIFICATIONS)?.tell({
        kind: 'friend',
        to,
        by,
        path: FRIENDS_PAGE,
        tag: `friend-${by}`,
        reaches: (actor: Actor, client: FlagClient) => on(actor, client),
        webOnly: flags.webOnly(FRIENDS_FLAG),
        async words(actor) {
          if (!has(actor) || tieOf(await get(to, by), to) !== tie) return null;
          const name = (await reachable(to, [by])).get(by);
          if (!name) return null;
          return tie === 'asking'
            ? { title: `${name} sent you a friend request`, body: 'Open your friends to answer.' }
            : {
                title: `${name} accepted your friend request`,
                body: 'You can now invite each other to games.',
              };
        },
      });
    }

    async function befriend(r: Row, me: string) {
      const them = otherOf(r, me);
      if ((await held(me)) >= FRIENDS_MAX) throw full();
      if ((await held(them)) >= FRIENDS_MAX)
        throw new HttpError(409, "That player can't add more friends now.");
      const at = Date.now();
      await mark(r, 'friends', at);
      store.afterCommit(() => tell(them, me, 'friends'));
      return { ...r, state: 'friends' as const, at };
    }

    const room = async (me: string) => {
      if ((await held(me)) >= FRIENDS_MAX) throw full();
      const sent = await count(
        "sender = ? AND state IN ('asked', 'declined') AND at > ?",
        me,
        since(),
      );
      if (sent >= L.sent)
        throw new HttpError(409, 'You have too many requests waiting. Cancel one to send another.');
    };

    /** Changes what is between the caller and another player, and answers with the result. */
    const change =
      (work: (me: string, them: string, r: Row | undefined) => Promise<Row | undefined>) =>
      async ({ actor, params }: Ctx): Promise<Friend> => {
        const me = actor.id!;
        pace(me);
        return store.tx(async () => {
          if (isId(params.id)) await guard(me, params.id);
          const self = await people.get(me);
          if (!self) throw new HttpError(401, 'Sign in first');
          const them = await other(self, params.id);
          const r = await work(me, them.id!, await get(me, them.id!));
          return shown(them.id!, them.name, r, me);
        });
      };

    const reads = { shown: on, allow: 'account.friends', bodyBytes: L.bodyBytes } as const;
    const shares = { ...reads, allow: 'account.befriend' } as const;

    app.route(
      'GET /api/friends',
      async ({ actor }): Promise<Friend[]> => {
        const me = actor.id!;
        const rows = new Map(
          (await all(me)).filter((r) => tieOf(r, me) !== 'none').map((r) => [otherOf(r, me), r]),
        );
        const names = await reachable(me, [...rows.keys()]);
        return [...names].map(([id, name]) => shown(id, name, rows.get(id), me));
      },
      reads,
    );

    app.route(
      'GET /api/friends/recent',
      async ({ actor }): Promise<Friend[]> => {
        const me = actor.id!;
        if (!offered(actor, 'account.befriend')) return [];
        const known = new Set(
          (await all(me)).filter((r) => tieOf(r, me) !== 'none').map((r) => otherOf(r, me)),
        );
        const ids = (await matches.partners(me)).filter((id) => !known.has(id));
        const names = await reachable(me, ids);
        const shut = await closed([...names.keys()]);
        return [...names]
          .filter(([id]) => !shut.has(id))
          .slice(0, L.recent)
          .map(([id, name]) => shown(id, name, undefined, me));
      },
      reads,
    );

    app.route(
      'GET /api/friends/settings',
      async ({ actor }): Promise<FriendSettings> => ({ requests: !(await isClosed(actor.id!)) }),
      reads,
    );
    app.route(
      'POST /api/friends/settings',
      async (ctx): Promise<FriendSettings> => {
        const me = ctx.actor.id!;
        pace(me);
        const { requests } = body<FriendSettings>(await ctx.body());
        if (typeof requests !== 'boolean') throw new HttpError(400, 'Choose on or off');
        await store.tx(async () => {
          await store.guard(`friends:${me}`);
          if (!(await people.get(me))) throw new HttpError(401, 'Sign in first');
          if (requests) {
            await store.run('DELETE FROM friends_closed WHERE player = ?', me);
            return;
          }
          await store.run(
            'INSERT INTO friends_closed (player) VALUES (?) ON CONFLICT DO NOTHING',
            me,
          );
          await store.run(
            "UPDATE friendships SET state = 'declined' WHERE recipient = ? AND state = 'asked'",
            me,
          );
          await trim(me);
        });
        return { requests };
      },
      reads,
    );

    app.route(
      'POST /api/friends/find',
      async (ctx): Promise<Friend> => {
        const me = ctx.actor.id!;
        // Looking someone up shares nothing yet.
        if (!offered(ctx.actor, 'account.befriend')) ctx.require('account.befriend');
        finds(me);
        const { who } = body<FindFriend>(await ctx.body());
        const text = typeof who === 'string' ? who.trim() : '';
        if (!text || text.length > 300 || /\p{Cc}/u.test(text))
          throw new HttpError(400, "Enter a player's name or friend link");
        const id =
          (await people.named(text.replace(/^@/, ''))) ??
          linkedPlayer(text, [`${FRIENDS_PAGE}/add/`, '/players/']);
        if (id === me) throw new HttpError(400, "That's you. Enter someone else's name.");
        const name = isId(id) ? (await reachable(me, [id])).get(id) : undefined;
        if (!id || name === undefined)
          throw new HttpError(404, 'No player found. Check the spelling, or ask for their link.');
        return looked(id, name, me);
      },
      reads,
    );

    app.route(
      'GET /api/friends/:id',
      async ({ actor, params }): Promise<Friend> => {
        const me = actor.id!;
        const { id } = params;
        const name =
          isId(id) && offered(actor, 'account.befriend')
            ? (await reachable(me, [id])).get(id)
            : undefined;
        if (name === undefined) throw unreachable();
        return looked(id, name, me);
      },
      reads,
    );

    app.route(
      'POST /api/friends/:id/ask',
      async (ctx) => {
        let spent = false;
        // Counted once, however often the transaction runs.
        const spend = (me: string) => {
          if (!spent) asks(me);
          spent = true;
        };
        return change(async (me, them, r) => {
          const tie = tieOf(r, me);
          if (tie === 'friends' || tie === 'asked') return r;
          if (tie === 'asking') return befriend(r!, me);
          // Whoever declined may change their mind while the sender still waits.
          if (r?.recipient === me && r.state === 'declined') return befriend(r, me);
          if (await isClosed(them))
            throw new HttpError(403, "That player isn't accepting friend requests");
          await room(me);
          spend(me);
          if (r?.sender === me) {
            await mark(r, 'declined');
            return { ...r, state: 'declined' };
          }
          if ((await held(them)) >= FRIENDS_MAX) throw theirFull();
          if (
            (await count("recipient = ? AND state = 'asked' AND at > ?", them, since())) >=
            L.received
          )
            throw theirFull();
          const next: Row = {
            pair: pairOf(me, them),
            sender: me,
            recipient: them,
            state: 'asked',
            at: Date.now(),
          };
          await drop(me, them);
          await store.run(
            'INSERT INTO friendships (pair, sender, recipient, state, at) VALUES (?, ?, ?, ?, ?)',
            next.pair,
            me,
            them,
            next.state,
            next.at,
          );
          store.afterCommit(() => tell(them, me, 'asking'));
          return next;
        })(ctx);
      },
      shares,
    );

    app.route(
      'POST /api/friends/:id/accept',
      change(async (me, _, r) => {
        const tie = tieOf(r, me);
        if (tie === 'friends') return r;
        if (tie !== 'asking') throw new HttpError(404, 'That friend request is no longer waiting');
        return befriend(r!, me);
      }),
      shares,
    );

    app.route(
      'POST /api/friends/:id/remove',
      async ({ actor, params }): Promise<Friend> => {
        const me = actor.id!;
        const them = params.id;
        pace(me);
        if (!isId(them)) throw new HttpError(404, 'Not found');
        const known = await store.tx(async () => {
          await guard(me, them);
          const r = await get(me, them);
          if (!r) return false;
          const tie = tieOf(r, me);
          if (tie === 'friends') {
            await drop(me, them);
            await ended.tell(me, them);
          } else if (tie === 'asking') {
            await mark(r, 'declined');
            await trim(me);
          } else if (tie === 'asked') {
            if (r.state === 'declined') await mark(r, 'withdrawn');
            else await drop(me, them);
          }
          return tie !== 'none';
        });
        const name = known ? (await reachable(me, [them])).get(them) : undefined;
        return { id: them, name: name ?? '', tie: 'none' };
      },
      reads,
    );
  },
});
