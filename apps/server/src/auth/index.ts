import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  type AuthRedirect,
  can,
  GUEST,
  HANDOFF,
  IOS_AGENT,
  type SignInProvider,
  safeNext,
  suspendedUntil,
} from 'zolvery/platform';
import {
  billing,
  defineFeature,
  GUEST_PLAYERS,
  OFFERED_PROVIDERS,
  PLAYERS,
  SESSIONS,
} from '../core/app';
import { FAKE_PREFIX, fakeIssuer, type Identity, type Issuer } from '../core/auth';
import { BUDGET, checkDev, isLoopback } from '../core/config';
import { type Ctx, type Handler, HttpError, Reply } from '../core/http';
import { openJournal } from '../core/journal';
import { crowded, limiter } from '../core/limit';
import { appleConfig, appleRelease } from './apple';
import {
  adminCredentials,
  CALLBACK_PATH,
  cognitoConfig,
  cognitoIssuer,
  signInProviders,
  UnverifiedEmail,
} from './cognito';
import {
  cookies,
  FLOW_MS,
  type Flow,
  HANDOFF_MS,
  type Handoff,
  holding,
  isLocal,
  type Purpose,
  same,
  sealer,
} from './flow';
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
  Suspended,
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
    const providers = signInProviders(config.env.SIGN_IN_PROVIDERS);
    const apple = appleConfig(config.env);
    if (!dev && providers.length) {
      if (!cognito?.socialId) throw new Error('SIGN_IN_PROVIDERS needs COGNITO_SOCIAL_CLIENT_ID');
      if (providers.includes('apple') && !apple)
        throw new Error('SIGN_IN_PROVIDERS with apple needs the APPLE_SIGNIN_ settings');
    }
    app.issuer = dev
      ? { ...fakeIssuer('/signin/dev'), providers }
      : cognito &&
        cognitoIssuer(cognito, undefined, {
          providers,
          apple: apple ? appleRelease(apple) : undefined,
          admin: adminCredentials(config.env),
        });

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
    /** Removes identities left at the issuer, where the server may do that alone. */
    const settleOwed = async () => {
      const forget = app.issuer?.forget;
      if (!forget) return;
      const n = await players.settleOwed(forget, BUDGET.auth.forgets);
      if (n) console.log(`Removed ${n} sign-in identities of deleted accounts`);
    };
    const removeSuspended = players.service.removeSuspended;
    players.service.removeSuspended = async (before, limit, perDay) => {
      const n = await removeSuspended(before, limit, perDay);
      if (n) await settleOwed();
      return n;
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
      await settleOwed();
    });

    const jar = cookies(secure);
    const flows = sealer<Flow>();
    const tickets = sealer<{ purpose: Purpose; from: string }>();
    const waiting = holding<Identity>(FLOW_MS);
    const collected = holding<Handoff & { purpose: Purpose; outcome: Outcome }>(HANDOFF_MS);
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
    type Extra = Pick<Flow, 'retried' | 'plain' | 'handoff' | 'held'>;
    const purposeOf = ({ next, remove, finish, leave, guest }: Purpose): Purpose => ({
      next,
      remove,
      ...(guest ? { guest } : {}),
      ...(finish ? { finish } : {}),
      ...(leave ? { leave } : {}),
    });
    const removes = (p: Purpose) => !!(p.remove || p.finish || p.leave);
    const fresh = (p: Purpose, extra: Extra = {}): Flow => ({
      state: token(),
      verifier: token(),
      nonce: token(),
      ...purposeOf(p),
      ...extra,
    });
    const carried = ({ plain, handoff }: Flow): Extra => ({
      ...(plain ? { plain } : {}),
      ...(handoff ? { handoff } : {}),
    });
    const keep = (ctx: Ctx, flow: Flow) => jar.set(ctx.res, 'flow', flows.seal(flow), FLOW_MS);
    /** Starts a trip to the issuer. */
    const start = (ctx: Ctx, flow: Flow, email = '', provider?: SignInProvider) => {
      const from = issuer();
      keep(ctx, flow);
      return from.authorizeUrl({
        state: flow.state,
        challenge: hash(flow.verifier),
        redirectUri: callback,
        nonce: flow.nonce,
        remove: removes(flow) ? { email } : undefined,
        provider,
        plain: flow.plain,
      });
    };

    const offered = () => !!app.issuer?.providers?.length;
    const agent = (req: IncomingMessage) => req.headers['user-agent'] ?? '';
    const canHand = (req: IncomingMessage) => agent(req).split(' ').includes(HANDOFF.agent);
    /** Whether this phone app signs in through the system's browser sheet. */
    const hands = (req: IncomingMessage) => offered() && canHand(req);
    /**
     * A phone app that can't open that sheet stays with the issuer, also after outside
     * providers are turned off. Its web view sends other sites to the browser.
     */
    const plainFor = (req: IncomingMessage) => agent(req).includes(IOS_AGENT) && !canHand(req);
    app.services.provide(OFFERED_PROVIDERS, (req) =>
      plainFor(req) ? [] : [...(app.issuer?.providers ?? [])],
    );
    const sessionOf = (req: IncomingMessage) => hash(jar.get(req, 'session') ?? '');

    const begin = (ctx: Ctx, purpose: Purpose, email = '') => {
      issuer();
      // Deleting may visit Apple even after outside providers are turned off.
      const outside = !!apple && removes(purpose);
      if (hands(ctx.req) || (outside && canHand(ctx.req)))
        return `${HANDOFF.start}?${new URLSearchParams({
          ticket: tickets.seal({ purpose, from: sessionOf(ctx.req) }),
        })}`;
      return start(ctx, fresh(purpose, plainFor(ctx.req) ? { plain: true } : {}), email);
    };
    const failed = (error: string, next = '/') =>
      `/signin?${new URLSearchParams({ error, ...(next === '/' ? {} : { next }) })}`;
    const fail = (error: string, next = '/') => redirect(failed(error, next));
    const toApp = (q: Record<string, string>) =>
      redirect(`${HANDOFF.callback}?${new URLSearchParams(q)}`);

    route('GET /api/auth/signin', async (ctx) => {
      const next = safeNext(ctx.url.searchParams.get('next'));
      if (!app.issuer) return fail('unavailable');
      const guest = ctx.actor.guest ? ctx.actor.id! : (await visitor(ctx.req))?.id;
      return redirect(begin(ctx, { next, guest }));
    });
    // Only removes an identity whose owner already deleted their account.
    route('GET /api/auth/finish', (ctx) =>
      app.issuer ? redirect(begin(ctx, { next: '/', finish: true })) : fail('unavailable'),
    );
    // A suspended account has no session, so its owner proves who they are to delete it.
    route(
      'POST /api/auth/leave',
      async (ctx): Promise<AuthRedirect> => {
        await fields(ctx);
        return { to: begin(ctx, { next: '/', leave: true }) };
      },
      small,
    );
    const settle = async (who: Identity) => {
      try {
        if (!who.remove) throw new Error('The issuer offered no removal');
        await who.remove();
      } catch (e) {
        console.error('Removing the sign-in identity failed:', (e as Error).message);
        // The owner is asked to try again, which can also end an Apple connection.
        await players
          .awaitOwner(who.subject)
          .catch((e) => console.error('Recording an owed identity failed:', e.message));
        return redirect('/signin?done=partial');
      }
      try {
        await players.settled(who.subject);
      } catch (e) {
        console.error('Recording a removed identity failed:', (e as Error).message);
      }
      // The owner is told how to end a connection the server couldn't.
      const left = who.release ? `&left=${who.release.provider}` : '';
      return redirect(`/signin?done=deleted${left}`);
    };

    /** `kept` lets a removal go ahead without the trip its `release` asks for. */
    type Outcome = { who: Identity; kept?: true } | { error: string };
    const refusal = (flow: Purpose, error: string) =>
      flow.remove ? `/account?error=${error}` : failed(error, flow.next);

    /** Hands the outcome of a trip to whoever began it. */
    const deliver = (ctx: Ctx, flow: Flow, outcome: Outcome) => {
      if (flow.handoff) {
        const purpose = purposeOf(flow);
        return toApp({ code: collected.put({ ...flow.handoff, purpose, outcome }) });
      }
      return conclude(ctx, flow, outcome);
    };

    /** The player deleting their account. The browser sheet holds no session to ask. */
    const remover = async (ctx: Ctx, flow: Flow) => {
      const p = flow.handoff ? await players.row(flow.remove!) : await current(ctx.req);
      return p && p.id === flow.remove ? p : undefined;
    };
    /** Whether a removal that came back may go ahead. */
    const removable = async (ctx: Ctx, flow: Flow, who: Identity) => {
      if (flow.remove) return (await remover(ctx, flow))?.subject === who.subject;
      if (!flow.finish && !flow.leave) return false;
      try {
        await players.finish(who.subject);
      } catch {
        return false;
      }
      if (flow.leave && (await players.suspendedId(who.subject))) return true;
      return players.owes(who.subject);
    };

    /** Runs an exchange within the limits, or says why it can't. */
    async function limited<T>(
      ctx: Ctx,
      work: () => Promise<T>,
    ): Promise<{ value: T } | { error: string }> {
      if (exchanging >= BUDGET.auth.exchanges) return { error: 'busy' };
      try {
        signIns(ctx.req);
      } catch {
        return { error: 'busy' };
      }
      const release = holdExchange(ctx.req);
      if (!release) return { error: 'busy' };
      exchanging++;
      try {
        return { value: await work() };
      } catch (e) {
        if (e instanceof UnverifiedEmail) return { error: 'unverified' };
        console.error('Sign-in failed:', (e as Error).message);
        return { error: 'failed' };
      } finally {
        exchanging--;
        release();
      }
    }

    route(`GET ${CALLBACK_PATH}`, async (ctx) => {
      const q = ctx.url.searchParams;
      const flow = flows.open(jar.get(ctx.req, 'flow'));
      const from = app.issuer;
      if (!flow || !from || !same(q.get('state') ?? '', flow.state)) return fail('expired');
      const code = q.get('code');
      const end = (outcome: Outcome) => {
        jar.set(ctx.res, 'flow', '');
        return deliver(ctx, flow, outcome);
      };
      const back = (error: string) => end({ error });

      if (flow.held) {
        const who = waiting.take(flow.held);
        if (!who?.release) return back('expired');
        if (q.has('error') || !code) return back('cancelled');
        const release = who.release;
        const got = await limited(ctx, () =>
          release.exchange({ code, redirectUri: callback, nonce: flow.nonce }),
        );
        if ('error' in got) return back(got.error);
        const cut = got.value;
        if (!cut) return back('mismatch');
        const remove = who.remove!;
        return end({
          who: {
            ...who,
            release: undefined,
            // The issuer's record goes last, so a failure here can be finished later.
            remove: async () => {
              await cut();
              await remove();
            },
          },
        });
      }

      const why = q.has('error') ? from.explain?.(q.get('error_description') ?? '') : undefined;
      if (why && 'retry' in why && !flow.retried && !flow.plain) {
        const p = flow.remove ? await remover(ctx, flow) : undefined;
        if (flow.remove && !p) {
          if (flow.handoff) return back('expired');
          jar.set(ctx.res, 'flow', '');
          return fail('expired');
        }
        const again = fresh(flow, { ...carried(flow), retried: true });
        return redirect(start(ctx, again, p?.email, why.retry));
      }
      if (why) return back('error' in why ? why.error : 'failed');
      if (q.has('error') || !code) return back('cancelled');
      const got = await limited(ctx, () =>
        from.exchange({
          code,
          verifier: flow.verifier,
          redirectUri: callback,
          nonce: flow.nonce,
          remove: removes(flow),
          plain: flow.plain,
        }),
      );
      if ('error' in got) return back(got.error);
      const who = got.value;
      // The fresh sign-in confirms the removal. Apple asks that deletion go ahead without a token.
      if (who.release && flow.plain) return end({ who, kept: true });
      if (who.release && who.remove && (await removable(ctx, flow, who))) {
        const next = fresh(flow, { ...carried(flow), held: waiting.put(who) });
        keep(ctx, next);
        return redirect(
          who.release.authorizeUrl({ state: next.state, redirectUri: callback, nonce: next.nonce }),
        );
      }
      return end({ who });
    });

    // The phone app opens this in the system's browser sheet.
    route(`GET ${HANDOFF.start}`, async (ctx) => {
      const q = ctx.url.searchParams;
      const ticket = tickets.open(q.get('ticket'));
      const challenge = q.get('challenge') ?? '';
      if (!ticket || !app.issuer || !/^[\w-]{43}$/.test(challenge))
        return toApp({ error: 'expired' });
      const p = ticket.purpose.remove ? await players.row(ticket.purpose.remove) : undefined;
      if (ticket.purpose.remove && !p) return toApp({ error: 'expired' });
      const handoff = { challenge, from: ticket.from };
      return redirect(start(ctx, fresh(ticket.purpose, { handoff }), p?.email));
    });
    // The phone app's web view collects the outcome here.
    route(`GET ${HANDOFF.finish}`, (ctx) => {
      const q = ctx.url.searchParams;
      const got = collected.take(q.get('code'));
      if (
        !got ||
        !same(hash(q.get('verifier') ?? ''), got.challenge) ||
        !same(sessionOf(ctx.req), got.from)
      )
        return fail('expired');
      return conclude(ctx, got.purpose, got.outcome);
    });

    async function conclude(ctx: Ctx, flow: Purpose, outcome: Outcome) {
      const back = (error: string) => redirect(refusal(flow, error));
      if ('error' in outcome) return back(outcome.error);
      const { who } = outcome;
      // Otherwise arrives only when the removal looked refused before the second trip.
      const unreleased = !!who.release && !outcome.kept;

      if (flow.remove) {
        const p = await current(ctx.req);
        if (!p || p.id !== flow.remove) return fail('expired');
        if (p.subject !== who.subject) return back('mismatch');
        if (unreleased) return back('failed');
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
      if (flow.leave) {
        const id = await players.suspendedId(who.subject);
        if (!id && !(await players.owes(who.subject))) return fail('kept');
        if (unreleased) return fail('failed');
        if (id) {
          try {
            await players.remove(id, !!who.remove);
          } catch (e) {
            console.error('Account deletion failed:', (e as Error).message);
            return fail('undeleted');
          }
          if (!who.remove) return redirect('/signin?done=deleted');
        }
        return settle(who);
      }
      if (flow.finish) {
        if (!(await players.owes(who.subject))) return fail('settled');
        return unreleased ? fail('failed') : settle(who);
      }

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
        if (e instanceof Suspended) {
          const until = String(suspendedUntil(e.at));
          return redirect(`/signin?${new URLSearchParams({ error: 'suspended', until })}`);
        }
        if (!(e instanceof BeingDeleted)) throw e;
        return fail('failed', flow.next);
      }
      const { player, token: session } = signed;
      jar.set(ctx.res, 'session', session, SESSION_MS);
      if (player.named) return redirect(flow.next);
      return redirect(`/welcome?${new URLSearchParams({ next: flow.next })}`);
    }

    route(
      'POST /api/auth/signout',
      async (ctx): Promise<AuthRedirect> => {
        await fields(ctx);
        if (ctx.actor.guest)
          throw new HttpError(409, "Guests can't sign out. Delete your guest data instead.");
        await players.signOut(jar.get(ctx.req, 'session'));
        jar.set(ctx.res, 'session', '');
        // The sheet a phone app signs in through keeps nothing.
        if (hands(ctx.req)) return { to: '/' };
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
        return { to: begin(ctx, { next: '/', remove: p.id }, p.email) };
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
