import type { LiveMatch } from 'zolvery/platform';
import { checkTape, ExecError, RulesError, runMs, type Tape } from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import { type Ctx, HttpError } from '../core/http';
import { MATCHES } from '../matches/service';
import { gameFor, limiter } from '../matches/shared';
import { createMeter, REPLAY_LIMITS as L } from './meter';
import { addCrossCheck } from './traces';

export default defineFeature({
  name: 'replay',
  after: ['matches', 'publish'],
  setup(app) {
    const matches = app.services.get(MATCHES);
    const meter = createMeter();
    const limit = limiter(L.perMinute, 60_000);
    const begins = limiter(L.perMinute, 60_000);
    addCrossCheck(app);

    const mine = async ({ actor, params, require }: Ctx) => {
      if (!actor.id) throw new HttpError(401, 'Sign in first');
      const r = matches.get(params.id);
      if (!r?.seats.some((s) => s.player === actor.id)) throw new HttpError(404, 'No such match');
      require('game.play', await gameFor(app, actor, r.game));
      if (r.mode !== 'replay' || !r.manifest.realtime)
        throw new HttpError(400, 'This match is played another way');
      return { r, player: actor.id, ...r.manifest.realtime };
    };

    // Marks the run as started, so leaving it spends the attempt.
    app.route('POST /api/matches/:id/begin', async (ctx) => {
      const { r, player } = await mine(ctx);
      begins(player);
      if (r.status === 'open' && r.match?.seq === 0) await matches.advance(r.id, [], 0);
      return { ok: true };
    });

    app.route(
      'POST /api/matches/:id/replay',
      async (ctx): Promise<LiveMatch> => {
        const { r, player, rate, maxSteps } = await mine(ctx);
        limit(player);
        let tape: Tape;
        try {
          tape = checkTape(await ctx.body(), maxSteps);
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(400, (e as Error).message);
        }
        if (r.status === 'closed') throw new HttpError(409, 'This run is over');
        const allowed = (Date.now() - r.startedAt) * (1 + L.slack) + L.slackMs;
        if (runMs(tape.steps, rate) > allowed)
          throw new HttpError(422, 'This run finished sooner than it could be played');
        try {
          const done = await meter.run(player, (between) =>
            matches.advance(r.id, tape, 0, between),
          );
          return await matches.view(done, player);
        } catch (e) {
          if (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) throw e;
          if (e instanceof ExecError || e instanceof RulesError) {
            console.error(`Replay failed for ${r.game}: ${e.message}`);
            throw new HttpError(422, "This run couldn't be checked");
          }
          throw e;
        }
      },
      { bodyBytes: L.bodyBytes },
    );
  },
});
