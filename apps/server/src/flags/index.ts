import { type AskFlagId, type FlagId, hasAccount } from 'zolvery/platform';
import { defineFeature, PLAYERS, VISIBLE_FLAGS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { body } from '../core/shared';
import { ALL, FLAGS, FLAGS_SERVICE, type FlagInfo, type Rule } from './contract';
import { posthogFrom } from './posthog';
import { createFlags, FLAGS_SQL } from './rules';
import type { FlagSource } from './source';

/** Reads `ZOLVERY_FLAGS`, the flags development turns on for everyone. */
export function devFlags(raw: string, names: readonly string[]): Map<string, Rule> {
  const rules = new Map<string, Rule>();
  for (const name of raw.split(',').map((n) => n.trim())) {
    if (!name) continue;
    if (!names.includes(name)) throw new Error(`ZOLVERY_FLAGS names no known flag "${name}"`);
    rules.set(name, ALL);
  }
  return rules;
}

/** The account id in a link to a profile. */
function linked(text: string): string | null {
  const m = /\/players\/([^/?#\s]+)/.exec(text);
  try {
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

/** Builds the feature. Tests pass their own source, list, or rules. */
export const flagsFeature = ({
  source: given,
  list = FLAGS,
  local: preset,
  onReady,
}: {
  source?: FlagSource;
  list?: Record<string, FlagInfo>;
  local?: Map<string, Rule>;
  onReady?: (flags: Awaited<ReturnType<typeof createFlags>>) => void;
} = {}) =>
  defineFeature({
    name: 'flags',
    after: ['auth'],
    migrations: [FLAGS_SQL],
    async setup(app) {
      const { store, config } = app;
      const players = app.services.get(PLAYERS);
      const asked = config.env.ZOLVERY_FLAGS?.trim();
      let source = given ?? null;
      let local = preset;
      if (config.dev) {
        // Development never contacts PostHog.
        if (config.env.POSTHOG_SECRET_KEY?.trim())
          console.warn('Flags: POSTHOG_SECRET_KEY is ignored in development');
        if (!local && !source && asked) local = devFlags(asked, Object.keys(list));
      } else {
        if (asked) console.warn('Flags: ZOLVERY_FLAGS is ignored outside development');
        source ??= posthogFrom(config.env);
      }
      const flags = await createFlags({ store, players, list, source, local });
      app.services.provide(FLAGS_SERVICE, flags.service);
      app.services.provide(VISIBLE_FLAGS, flags.visible);
      app.onClose(flags.close);
      onReady?.(flags);

      if (source) {
        app.onStart(async () => {
          let timer: NodeJS.Timeout | undefined;
          const late = new Promise((r) => {
            timer = setTimeout(r, BUDGET.flags.startMs);
          });
          await Promise.race([flags.refresh(), late]);
          clearTimeout(timer);
        });
        app.every(BUDGET.flags.pollMs, flags.refresh);
      }

      const moderate = { allow: 'moderate' } as const;
      app.route('GET /api/flags', async () => flags.status(), moderate);
      app.route(
        'POST /api/flags/id',
        async ({ body: read }): Promise<FlagId> => {
          const { player } = body<AskFlagId>(await read());
          const text = typeof player === 'string' ? player.trim() : '';
          if (!text || text.length > 300)
            throw new HttpError(400, "Enter a player's name or profile link");
          const id = (await players.named(text)) ?? linked(text);
          const who = id ? await players.get(id) : null;
          if (!who || !hasAccount(who))
            throw new HttpError(404, 'No account has that name or profile link');
          return flags.idOf(who);
        },
        moderate,
      );
    },
  });

export default flagsFeature();
