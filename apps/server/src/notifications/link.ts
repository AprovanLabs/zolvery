// Links an app that can't read the session to that session's notifications.
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  type ClaimPush,
  type FcmClient,
  isWidgetKey as isSecret,
  type LinkPush,
  PUSH_LINK,
  type PushClaim,
  type PushLink,
  type PushRefusal,
} from 'zolvery/platform';
import { same } from '../auth/flow';
import { type App, SESSIONS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { body, serializer } from '../core/shared';
import type { Refusal } from './outcomes';
import type { Device, Transport } from './service';

const hashOf = (s: string) => createHash('sha256').update(s).digest('base64url');
/** Names a player to one device, and means nothing to another. */
const ownerOf = (challenge: string, player: string) => hashOf(`push-owner:${challenge}:${player}`);
const REFUSALS: readonly unknown[] = ['declined', 'blocked', 'failed'];

interface Held extends Device {
  session: string;
  player: string;
  transport: string;
}
interface Approval {
  session: string;
  player: string;
  challenge: string;
}
interface Asked extends Approval {
  outcome: PushLink['outcome'];
  taken?: boolean;
  spent?: boolean;
}
type Step = { why: Refusal };

/** Remembers values for a while, dropping the oldest past `max`. */
export function briefly<T>(max: number, lasts = 0) {
  const held = new Map<string, { v: T; until: number }>();
  return {
    get(k: string): T | undefined {
      const h = held.get(k);
      return h && h.until > Date.now() ? h.v : undefined;
    },
    set(k: string, v: T, ms = lasts) {
      held.delete(k);
      held.set(k, { v, until: Date.now() + ms });
      for (const [old, h] of held) {
        if (h.until > Date.now() && held.size <= max) break;
        held.delete(old);
      }
    },
    drop: (k: string) => void held.delete(k),
    dropWhere(which: (v: T) => boolean) {
      for (const [k, h] of held) if (which(h.v)) held.delete(k);
    },
  };
}

/** The challenge a linked device was approved for rides behind its keys. */
const challengeOf = (d: Device) => d.keys.split('.')[2] ?? '';
const bound = (d: Device, challenge: string): Device => ({
  endpoint: d.endpoint,
  keys: `${d.keys}.${challenge}`,
});

export function linking(
  app: App,
  o: {
    name: string;
    via: Transport;
    client: FcmClient;
    mine(ctx: Ctx): Promise<string>;
    /** Counts a change by this player. */
    changes(player: string): void;
    counted<T>(work: (step: Step) => Promise<T>): Promise<T>;
    of(session: string): Promise<Held | undefined>;
    at(endpoint: string): Promise<Held | undefined>;
    add(
      req: IncomingMessage,
      actor: Actor,
      session: string,
      d: Device,
      step: Step,
    ): Promise<unknown>;
    drop(d: Held): Promise<void>;
  },
) {
  const L = BUDGET.notifications;
  const sessions = app.services.get(SESSIONS);
  const asked = briefly<Asked>(L.links, L.linkMs);
  /** Approvals made without asking, and devices ready for one, by challenge. */
  const quiet = briefly<Approval>(L.links, L.quietMs);
  const ready = briefly<{ d: Device; owner: string }>(L.links, L.quietMs);
  const ended = briefly<true>(L.links, L.quietMs);
  const claims = app.clientLimit(L.claimsPerHour, 3600_000);
  const alone = serializer();
  const options = { bodyBytes: 2048 };

  const linked = (d: Held | undefined, challenge: string): d is Held =>
    !!d && d.transport === o.name && same(challengeOf(d), challenge);

  /** Whether an approval made without asking may link this device. */
  const welcome = async (a: Approval, owner: unknown) => {
    if (isSecret(owner) && same(owner, ownerOf(a.challenge, a.player))) return true;
    return (await o.of(a.session))?.transport === 'web';
  };

  const join = async (req: IncomingMessage, a: Approval, d: Device, step: Step) => {
    const s = await sessions.holder(a.session, req);
    if (!s || s.actor.id !== a.player) throw new HttpError(401, 'Sign in first');
    requireCan(s.actor, 'account.notify');
    step.why = 'error';
    await o.add(req, s.actor, a.session, bound(d, a.challenge), step);
    quiet.drop(a.challenge);
    ready.drop(a.challenge);
    ended.drop(a.challenge);
  };

  app.route(
    `POST ${PUSH_LINK.linkPath}`,
    async (ctx): Promise<PushLink> => {
      const session = await o.mine(ctx);
      const { challenge, again, code } = body<LinkPush>(await ctx.body());
      const player = ctx.actor.id!;
      if (code !== undefined) {
        const a = isSecret(code) ? asked.get(code) : undefined;
        if (!a || a.session !== session) return { outcome: 'failed' };
        return a.taken && a.outcome === 'waiting'
          ? { outcome: a.outcome, taken: true }
          : { outcome: a.outcome };
      }
      o.changes(player);
      if (!isSecret(challenge)) throw new HttpError(400, 'Expected a challenge');
      const a: Approval = { session, player, challenge };
      if (again !== true) {
        const fresh = randomBytes(32).toString('base64url');
        asked.set(fresh, { ...a, outcome: 'waiting' });
        return { outcome: 'waiting', code: fresh };
      }
      return alone(challenge, async (): Promise<PushLink> => {
        const now = await o.of(session);
        if (linked(now, challenge)) return { outcome: 'on' };
        const r = ready.get(challenge);
        if (r && (await welcome(a, r.owner))) {
          await o.counted((step) => join(ctx.req, a, r.d, step));
          return { outcome: 'on' };
        }
        const moving = now?.transport === 'web';
        if (moving) ended.drop(challenge);
        quiet.set(challenge, a);
        // Without web push to move from, only the app can say whether it served this player.
        return { outcome: moving ? 'waiting' : 'failed' };
      });
    },
    options,
  );

  const answer = (more: Omit<PushClaim, 'client'>): PushClaim => ({ client: o.client, ...more });
  const on = (challenge: string, player: string) =>
    answer({ on: true, owner: ownerOf(challenge, player) });

  async function collect(ctx: Ctx, c: Partial<ClaimPush>, challenge: string, d?: Device) {
    const code = c.code as string;
    const a = isSecret(code) ? asked.get(code) : undefined;
    if (!a || a.spent || a.outcome !== 'waiting' || !same(a.challenge, challenge))
      throw new HttpError(403, 'That approval has expired');
    if (c.refused !== undefined) {
      if (!REFUSALS.includes(c.refused)) throw new HttpError(400, 'Unknown refusal');
      a.outcome = c.refused as PushRefusal;
      return answer({ on: false });
    }
    a.taken = true;
    if (!d) return answer({ on: false, wanted: true });
    // Spent before the work, so it serves once.
    a.spent = true;
    try {
      await o.counted((step) => join(ctx.req, a, d, step));
    } catch (e) {
      a.outcome = 'failed';
      throw e;
    }
    a.outcome = 'on';
    return on(challenge, a.player);
  }

  async function sync(ctx: Ctx, c: Partial<ClaimPush>, challenge: string, d?: Device) {
    const before = typeof c.was === 'string' ? c.was : d?.endpoint;
    const held = before === undefined ? undefined : await o.at(before);
    if (linked(held, challenge)) {
      if (c.off === true) {
        await o.drop(held);
        return answer({ on: false });
      }
      if (d && (d.endpoint !== held.endpoint || bound(d, challenge).keys !== held.keys))
        await o.counted((step) => join(ctx.req, { ...held, challenge }, d, step));
      return on(challenge, held.player);
    }
    if (c.off === true) {
      ready.drop(challenge);
      return answer({ on: false });
    }
    if (ended.get(challenge)) return answer({ on: false, ended: true });
    const a = quiet.get(challenge);
    if (a && (await welcome(a, c.owner))) {
      if (!d) return answer({ on: false, wanted: true });
      quiet.drop(challenge);
      await o.counted((step) => join(ctx.req, a, d, step));
      return on(challenge, a.player);
    }
    if (d && isSecret(c.owner)) ready.set(challenge, { d, owner: c.owner });
    return answer({ on: false });
  }

  app.route(
    `POST ${PUSH_LINK.claimPath}`,
    async (ctx): Promise<PushClaim> => {
      claims(ctx.req);
      const c = body<ClaimPush>(await ctx.body());
      if (!isSecret(c.verifier)) throw new HttpError(400, 'Expected a verifier');
      const challenge = hashOf(c.verifier);
      let d: Device | undefined;
      if (c.endpoint !== undefined) {
        d = await o.counted(async (step) => {
          step.why = 'device';
          return o.via.accept({ endpoint: c.endpoint, keys: c.keys ?? ({} as never) });
        });
      }
      if (c.code !== undefined) return alone(challenge, () => collect(ctx, c, challenge, d));
      return alone(challenge, () => sync(ctx, c, challenge, d));
    },
    options,
  );

  return {
    /** The player turned notifications off in `session`, which had `held`. */
    off(session: string, held: Held | undefined) {
      quiet.dropWhere((a) => a.session === session);
      if (held?.transport === o.name) ended.set(challengeOf(held), true);
    },
  };
}
