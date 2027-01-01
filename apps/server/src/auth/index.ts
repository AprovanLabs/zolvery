import type { IncomingMessage } from 'node:http';
import { type Actor, type AuthRedirect, can, GUEST, safeNext } from 'zolvery/platform';
import { billing, defineFeature, GUEST_PLAYERS, PLAYERS, SESSIONS } from '../core/app';
import { FAKE_PREFIX, fakeIssuer, type Identity, type Issuer } from '../core/auth';
import { BUDGET, checkDev, isLoopback } from '../core/config';
import { type Ctx, type Handler, HttpError, Reply } from '../core/http';
import { openJournal } from '../core/journal';
import { crowded, limiter } from '../core/limit';
import { CALLBACK_PATH, cognitoConfig, cognitoIssuer, UnverifiedEmail } from './cognito';
import { cookies, FLOW_MS, type Flow, flowSealer, isLocal, same } from './flow';
import {
  BeingDeleted,
  createPlayers,
  GUEST_MAX_MS,
  GUEST_MS,
  hash,
  isVisitor,
  MIGRATIONS,
  type PlayerRow,
  SESSION_MS,
  toAccount,
  toActor,
  token,
} from './players';
import { bearer, createTokens } from './tokens';

const redirect = (to: string) =>
  new Reply(
    '',
    { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
    303,
  );

const small = { bodyBytes: 2048 };

async function fields(ctx: Ctx): Promise<Record<string, unknown>> {
  const b = await ctx.body();
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Send an object');
  return b;
}

export default defineFeature({
  name: 'auth',
  migrations: MIGRATIONS,
  async setup(app) {
    const { config } = app;
    checkDev(config);
    const cognito = cognitoConfig(config.env);
    const origin = new URL(config.origin);
    const secure = origin.protocol === 'https:';
    if (cognito && (!config.env.ORIGIN || !(secure || isLoopback(origin.hostname))))
      throw new Error('Cognito sign-in needs ORIGIN set to the https address of the app');

    const dev = config.dev;
    if (
      dev &&
      (await app.store.get("SELECT 1 FROM players WHERE substr(subject, 1, 5) != 'fake:' LIMIT 1"))
    )
      throw new Error('ZOLVERY_DEV cannot run against a database with real accounts');
    app.issuer = dev ? fakeIssuer('/signin/dev') : cognito && cognitoIssuer(cognito);

    const journal = openJournal(config.dataDir);
    app.every(3600_000, journal.compact);
    const players = createPlayers(
      app.store,
      journal,
      config.env.ZOLVERY_MODERATOR,
      dev ? `${FAKE_PREFIX}guest:` : 'guest:',
    );
    const get = players.service.get;
    players.service.get = async (id) => {
      const a = await get(id);
      return a && (await billing(app).entitle(a));
    };
    app.services.provide(PLAYERS, players.service);
    players.service.onDelete(async (id) => {
      for (const r of app.rankings.values()) await r.forget?.(id);
    });
    // Every feature's cleanup must be registered first.
    app.onStart(async () => {
      await players.replay();
      await players.bootstrap();
      await players.expireGuests();
    });
    app.every(10 * 60_000, async () => {
      await players.expireGuests();
      await players.tidy();
    });

    const jar = cookies(secure);
    const sealer = flowSealer();
    // Development may be served through Vite on another port, so its addresses stay relative.
    const callback = (dev ? '' : config.origin) + CALLBACK_PATH;
    let exchanging = 0;
    const signIns = app.clientLimit(BUDGET.client.signIns, 60_000);
    const holdExchange = app.clientGauge(BUDGET.auth.exchangesPerClient);

    const allowed = (req: IncomingMessage) => !dev || isLocal(req);
    const current = async (req: IncomingMessage) => {
      if (!allowed(req)) return undefined;
      const p = await players.session(jar.get(req, 'session'));
      return p && p.subject.startsWith(FAKE_PREFIX) === dev ? p : undefined;
    };
    /** The player others may know of. A visitor passes for someone without an id. */
    const known = async (req: IncomingMessage) => {
      const p = await current(req);
      return p && !isVisitor(p) ? p : undefined;
    };
    const visitor = async (req: IncomingMessage) => {
      const p = bearer(req) ? undefined : await current(req);
      return p && isVisitor(p) && p.guest! > Date.now() ? p : undefined;
    };
    app.services.provide(SESSIONS, {
      ...players.sessions,
      of: async (req) =>
        !bearer(req) && (await known(req)) ? hash(jar.get(req, 'session')!) : null,
    });
    const G = BUDGET.guests;
    const HOUR = 3600_000;
    const guestsHourly = app.clientLimit(G.perClientHour, HOUR);
    const guestsDaily = app.clientLimit(G.perClientDay, 24 * HOUR);
    const guestsAll = limiter(G.perHour, HOUR);
    const hostsAll = limiter(G.hostsPerHour, HOUR);
    // The server decides when a guest ends, so the cookie lasts as long as one can.
    const keepCookie = (res: Ctx['res'], p: PlayerRow, session: string) =>
      jar.set(
        res,
        'session',
        session,
        p.created + (isVisitor(p) ? GUEST_MS : GUEST_MAX_MS) - Date.now(),
      );
    const D = G.daily;
    const visitorsHourly = app.clientLimit(D.visitorsPerClientHour, HOUR);
    const visitorsDaily = app.clientLimit(D.visitorsPerClientDay, 24 * HOUR);
    const visitorsAll = limiter(D.visitorsPerHour, HOUR);
    const newcomers = async (ctx: Ctx) => {
      if (!allowed(ctx.req))
        throw new HttpError(403, 'Development sign-in only works on this machine');
      if (ctx.actor.id) throw new HttpError(409, "You're already playing as someone");
      await players.expireGuests(5);
    };
    /** Seats a new guest and hands over their session, or discards them. */
    async function seated<T>(
      ctx: Ctx,
      { player, token: session }: { player: PlayerRow; token: string },
      seat: (guest: Actor) => Promise<T>,
      after?: () => Promise<void>,
    ) {
      try {
        const out = await seat(await billing(app).entitle(toActor(player)));
        await after?.();
        keepCookie(ctx.res, player, session);
        return out;
      } catch (e) {
        await players.remove(player.id, false, true);
        throw e;
      }
    }
    app.services.provide(GUEST_PLAYERS, {
      onMerge: players.onMerge,
      onJoin: players.onJoin,
      played: players.keepGuest,
      async visitor(req) {
        const p = await visitor(req);
        return p ? billing(app).entitle(toActor(p)) : null;
      },
      async visit(ctx, seat) {
        await newcomers(ctx);
        const made = await players.addVisitor(() => {
          try {
            visitorsHourly(ctx.req);
            visitorsDaily(ctx.req);
            visitorsAll('all');
          } catch {
            throw crowded();
          }
        });
        return seated(ctx, made, seat);
      },
      async admit(ctx, name, terms, seat, hosts) {
        await newcomers(ctx);
        const before = await visitor(ctx.req);
        const made = await players.addGuest(name, terms, (alive) => {
          if (hosts && alive >= G.hostsBelow)
            throw new HttpError(503, 'Too many guests are playing. Create an account to host.');
          try {
            guestsHourly(ctx.req);
            guestsDaily(ctx.req);
            if (hosts) hostsAll('all');
            guestsAll('all');
          } catch {
            throw new HttpError(
              429,
              'Too many guests joined lately. Try again later or create an account.',
            );
          }
        });
        return seated(
          ctx,
          made,
          seat,
          before
            ? () =>
                players
                  .absorb(before.id, made.player.id)
                  .catch((e) => console.error('Moving daily results failed:', e.message))
            : undefined,
        );
      },
    });

    const tokens = createTokens(app.store);
    app.identify = async (req, res) => {
      const secret = bearer(req);
      if (secret)
        return tokens.identify(
          secret,
          (p) => allowed(req) && p.subject.startsWith(FAKE_PREFIX) === dev,
        );
      const p = await current(req);
      // Guests from before their time could grow hold shorter cookies.
      if (res && p?.guest && req.url === '/api/session')
        keepCookie(res, p, jar.get(req, 'session')!);
      return p && !isVisitor(p) ? toActor(p) : GUEST;
    };

    const route = (spec: string, handler: Handler, options = {}) =>
      app.route(
        spec,
        (ctx) => {
          if (!allowed(ctx.req))
            throw new HttpError(403, 'Development sign-in only works on this machine');
          return handler(ctx);
        },
        options,
      );
    const self = (ctx: Ctx) => {
      ctx.require('account.edit', { ownerId: ctx.actor.id });
      return ctx.actor.id!;
    };
    const issuer = (): Issuer => {
      if (!app.issuer) throw new HttpError(503, "Sign-in isn't available right now");
      return app.issuer;
    };
    /** With `remove` and no id, the flow finishes a removal the issuer missed. */
    const begin = (
      ctx: Ctx,
      next: string,
      remove?: { id?: string; email: string },
      guest?: string,
    ) => {
      const from = issuer();
      const flow: Flow = {
        state: token(),
        verifier: token(),
        nonce: token(),
        next,
        remove: remove?.id,
        ...(guest ? { guest } : {}),
        ...(remove && !remove.id ? { finish: true as const } : {}),
      };
      jar.set(ctx.res, 'flow', sealer.seal(flow), FLOW_MS);
      return from.authorizeUrl({
        state: flow.state,
        challenge: hash(flow.verifier),
        redirectUri: callback,
        nonce: flow.nonce,
        remove: remove && { email: remove.email },
      });
    };
    const fail = (error: string, next = '/') =>
      redirect(`/signin?${new URLSearchParams({ error, ...(next === '/' ? {} : { next }) })}`);

    route('GET /api/auth/signin', async (ctx) => {
      const next = safeNext(ctx.url.searchParams.get('next'));
      if (!app.issuer) return fail('unavailable');
      const guest = ctx.actor.guest ? ctx.actor.id! : (await visitor(ctx.req))?.id;
      return redirect(begin(ctx, next, undefined, guest));
    });
    // Only removes an identity whose owner already deleted their account.
    route('GET /api/auth/finish', (ctx) =>
      app.issuer ? redirect(begin(ctx, '/', { email: '' })) : fail('unavailable'),
    );
    const settle = async (who: Identity) => {
      try {
        if (!who.remove) throw new Error('The issuer offered no removal');
        await who.remove();
      } catch (e) {
        console.error('Removing the sign-in identity failed:', (e as Error).message);
        return redirect('/signin?done=partial');
      }
      try {
        await players.settled(who.subject);
      } catch (e) {
        console.error('Recording a removed identity failed:', (e as Error).message);
      }
      return redirect('/signin?done=deleted');
    };

    route(`GET ${CALLBACK_PATH}`, async (ctx) => {
      const q = ctx.url.searchParams;
      const flow = sealer.open(jar.get(ctx.req, 'flow'));
      if (!flow || !app.issuer || !same(q.get('state') ?? '', flow.state)) return fail('expired');
      jar.set(ctx.res, 'flow', '');
      const code = q.get('code');
      const back = (error: string) =>
        flow.remove ? redirect(`/account?error=${error}`) : fail(error, flow.next);
      if (q.has('error') || !code) return back('cancelled');
      if (exchanging >= BUDGET.auth.exchanges) return back('busy');
      try {
        signIns(ctx.req);
      } catch {
        return back('busy');
      }
      const release = holdExchange(ctx.req);
      if (!release) return back('busy');

      let who: Identity;
      exchanging++;
      try {
        who = await app.issuer.exchange({
          code,
          verifier: flow.verifier,
          redirectUri: callback,
          nonce: flow.nonce,
          remove: !!flow.remove || !!flow.finish,
        });
      } catch (e) {
        if (e instanceof UnverifiedEmail) return back('unverified');
        console.error('Sign-in failed:', (e as Error).message);
        return back('failed');
      } finally {
        exchanging--;
        release();
      }

      if (flow.remove) {
        const p = await current(ctx.req);
        if (!p || p.id !== flow.remove) return fail('expired');
        if (p.subject !== who.subject) return back('mismatch');
        try {
          await players.remove(p.id, !!who.remove);
        } catch (e) {
          console.error('Account deletion failed:', (e as Error).message);
          return back('undeleted');
        }
        jar.set(ctx.res, 'session', '');
        return who.remove ? settle(who) : redirect('/signin?done=deleted');
      }
      try {
        await players.finish(who.subject);
      } catch (e) {
        console.error('Finishing an account deletion failed:', (e as Error).message);
        return fail('failed', flow.next);
      }
      if (flow.finish) return (await players.owes(who.subject)) ? settle(who) : fail('settled');

      const guest = await current(ctx.req);
      const from = guest?.guest && guest.id === flow.guest ? guest.id : undefined;
      // A guest stays a guest until the sign-in succeeds.
      if (from && (await players.owes(who.subject))) return redirect('/signin?done=partial');
      if (!from) await players.signOut(jar.get(ctx.req, 'session'));
      if (await players.owes(who.subject)) {
        jar.set(ctx.res, 'session', '');
        return redirect('/signin?done=partial');
      }
      let signed: Awaited<ReturnType<typeof players.signIn>>;
      try {
        signed = await players.signIn(who, from);
      } catch (e) {
        if (!(e instanceof BeingDeleted)) throw e;
        return fail('failed', flow.next);
      }
      const { player, token: session } = signed;
      jar.set(ctx.res, 'session', session, SESSION_MS);
      if (player.named) return redirect(flow.next);
      return redirect(`/welcome?${new URLSearchParams({ next: flow.next })}`);
    });

    route(
      'POST /api/auth/signout',
      async (ctx): Promise<AuthRedirect> => {
        await fields(ctx);
        if (ctx.actor.guest)
          throw new HttpError(409, "Guests can't sign out. Delete your guest data instead.");
        await players.signOut(jar.get(ctx.req, 'session'));
        jar.set(ctx.res, 'session', '');
        return { to: app.issuer?.signOutUrl?.(`${config.origin}/`) ?? '/' };
      },
      small,
    );

    route('GET /api/account', async (ctx) => {
      const p = await players.row(self(ctx));
      if (!p) throw new HttpError(401, 'Sign in first');
      return toAccount(p);
    });
    route(
      'POST /api/account/name',
      async (ctx) => {
        const id = self(ctx);
        if (ctx.actor.hidden)
          throw new HttpError(403, "You can't change your name while your account is hidden");
        ctx.require('account.rename', { ownerId: id });
        return toAccount(await players.rename(id, (await fields(ctx)).name));
      },
      small,
    );
    route(
      'POST /api/account/terms',
      async (ctx) => {
        await players.acceptTerms(self(ctx), (await fields(ctx)).version);
        return { ok: true };
      },
      small,
    );
    // Deleting takes a fresh sign-in, which also lets the server remove the issuer's record.
    route(
      'POST /api/account/delete',
      async (ctx): Promise<AuthRedirect> => {
        const id = self(ctx);
        await fields(ctx);
        const p = await players.row(id);
        if (!p) throw new HttpError(401, 'Sign in first');
        if (p.guest) {
          await players.remove(p.id);
          jar.set(ctx.res, 'session', '');
          return { to: '/signin?done=guest' };
        }
        return { to: begin(ctx, '/', p) };
      },
      small,
    );

    route('GET /api/tokens', async (ctx) => tokens.list(self(ctx)));
    route(
      'POST /api/tokens',
      async (ctx) => {
        self(ctx);
        return tokens.create(ctx.actor, await fields(ctx));
      },
      small,
    );
    route(
      'POST /api/tokens/:id/revoke',
      async (ctx) => {
        const id = self(ctx);
        await fields(ctx);
        await tokens.revoke(id, ctx.params.id);
        return { ok: true };
      },
      small,
    );

    route('GET /api/players/:id', async ({ actor, params }) => {
      const p = await players.profile(params.id);
      if (!p || !can(actor, 'player.view', { ownerId: p.id, hidden: p.hidden }))
        throw new HttpError(404, "That player doesn't exist");
      return p;
    });

    const mod = { ...small, allow: 'moderate' as const };
    route('GET /api/invites', async () => players.makers(), mod);
    route(
      'POST /api/invites',
      async (ctx) => players.createInvite(ctx.actor.id!, (await fields(ctx)).note),
      mod,
    );
    route(
      'POST /api/invites/:id/cancel',
      async (ctx) => {
        await fields(ctx);
        await players.cancelInvite(ctx.params.id);
        return { ok: true };
      },
      mod,
    );
    route(
      'POST /api/makers/:id/remove',
      async (ctx) => {
        await fields(ctx);
        if (ctx.params.id === ctx.actor.id)
          throw new HttpError(400, "You can't remove yourself as a maker");
        await players.removeMaker(ctx.params.id);
        return { ok: true };
      },
      mod,
    );
    route(
      'POST /api/invites/check',
      async (ctx) => players.checkInvite((await fields(ctx)).token),
      small,
    );
    route(
      'POST /api/invites/accept',
      async (ctx) =>
        toAccount(await players.acceptInvite(ctx.actor.id!, (await fields(ctx)).token)),
      { ...small, allow: 'invite.accept' },
    );
  },
});
