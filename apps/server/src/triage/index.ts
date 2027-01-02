// Lets the operator's triage tool read feedback and hear of new feedback. See README.md.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { TriageFeedback, TriagePage } from 'zolvery/platform';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { type Handler, HttpError, imageReply } from '../core/http';
import { limiter } from '../core/limit';
import { FEEDBACK_INBOX } from '../feedback/service';
import { triageConfig } from './config';
import { TRIAGE } from './service';
import { webhook } from './webhook';

const BASE = '/api/triage/feedback';
const shotPath = (id: number) => `${BASE}/${id}/shot`;
const PARAMS = new Set(['after', 'limit', 'mistakes']);

const digest = (v: string) => createHash('sha256').update(v).digest();

/** Checks `Authorization: Bearer` alone. Hashing first makes both sides equally long. */
export function bearerCheck(token: string) {
  const want = digest(token);
  return (req: IncomingMessage) => {
    const given = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!given || !timingSafeEqual(digest(given), want))
      throw new HttpError(401, 'A valid token is needed');
  };
}

const whole = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : null);

function numberParam(q: URLSearchParams, name: string, fallback: number, min: number) {
  const raw = q.get(name);
  if (raw === null) return fallback;
  const n = whole(raw);
  if (n === null || n < min) throw new HttpError(400, `${name} must be a whole number from ${min}`);
  return n;
}

function flagParam(q: URLSearchParams, name: string) {
  const raw = q.get(name) ?? '0';
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  throw new HttpError(400, `${name} must be 1 or 0`);
}

/** Builds the feature. Tests replace how the webhook reaches its receiver. */
export function triageFeature(fetcher?: typeof fetch) {
  return defineFeature({
    name: 'triage',
    after: ['feedback'],
    setup(app) {
      const L = BUDGET.triage;
      const { token, webhook: to } = triageConfig(app.config.env);
      const inbox = app.services.get(FEEDBACK_INBOX);

      if (to) {
        const hook = webhook(to, fetcher);
        const stop = inbox.onAdded(hook.arrived);
        app.onClose(async () => {
          stop();
          await hook.close();
        });
      }

      // Unregistered while off, so these addresses answer 404 like any unknown one.
      if (!token) return;
      app.services.provide(TRIAGE, { reads: true });
      const check = bearerCheck(token);
      const pace = limiter(L.perMinute, 60_000);
      // The token is the only way in. Sessions, moderators' included, count for nothing here.
      const read = (path: string, handler: Handler, params = new Set<string>()) =>
        app.route(`GET ${path}`, (ctx) => {
          check(ctx.req);
          pace('all');
          const names = [...ctx.url.searchParams.keys()];
          if (names.some((n) => !params.has(n)) || new Set(names).size < names.length)
            throw new HttpError(400, 'Unknown or repeated parameter');
          return handler(ctx);
        });

      read(
        BASE,
        async ({ url }): Promise<TriagePage> => {
          const q = url.searchParams;
          const after = numberParam(q, 'after', 0, 0);
          const limit = Math.min(numberParam(q, 'limit', L.page, 1), L.pageMax);
          const { items, more } = await inbox.after(
            after,
            limit,
            shotPath,
            flagParam(q, 'mistakes'),
          );
          return { items, next: items.at(-1)?.id ?? after, hasMore: more };
        },
        PARAMS,
      );
      read(`${BASE}/:id`, async ({ params }): Promise<TriageFeedback> => {
        const found = await inbox.get(whole(params.id) ?? 0, shotPath);
        if (!found) throw new HttpError(404, 'Not found');
        return found;
      });
      read(`${BASE}/:id/shot`, async ({ params }) =>
        imageReply(
          await inbox.shot(whole(params.id) ?? 0),
          'image/jpeg',
          'private, no-store',
          true,
        ),
      );
    },
  });
}

export default triageFeature();
