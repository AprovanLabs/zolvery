import { crossCheck } from 'zolvery/maker';
import type { TraceUpload } from 'zolvery/platform';
import { checkRecorded, fingerprint, isFingerprint, type Recorded } from 'zolvery/runtime';
import type { App } from '../core/app';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body } from '../matches/shared';
import { PUBLISHING } from '../publish/service';
import { REPLAY_LIMITS as L } from './meter';

/**
 * Adds the cross-engine check to publishing. Makers' code never runs natively
 * here, so the editor or the CLI records the native side and hands it in.
 */
export function addCrossCheck(app: App) {
  const publishing = app.services.get(PUBLISHING);
  // The latest trace of a few makers, kept as text until their next check.
  const held = new Map<string, { rules: string; text: string }>();
  const limit = limiter(L.perMinute, 60_000);

  publishing.addCheck(
    crossCheck(app.rules, (game, _config, owner) => {
      const h = owner === undefined ? undefined : held.get(owner);
      return h && h.rules === fingerprint(game.rules)
        ? (JSON.parse(h.text) as Recorded)
        : undefined;
    }),
  );

  app.route(
    'POST /api/replay/traces',
    async (ctx) => {
      const who = ctx.actor.id!;
      limit(who);
      const { rules, recorded } = body<TraceUpload>(await ctx.body());
      if (!isFingerprint(rules)) throw new HttpError(400, 'Invalid sample run');
      let text: string;
      try {
        text = JSON.stringify(checkRecorded(recorded));
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      held.delete(who);
      held.set(who, { rules, text });
      if (held.size > L.traces) held.delete(held.keys().next().value!);
      return { ok: true };
    },
    { allow: 'game.create', token: true, bodyBytes: L.bodyBytes },
  );
}
