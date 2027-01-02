import { type AskFlagId, type FlagId, hasAccount, linkedPlayer } from 'zolvery/platform';
import { defineFeature, PLAYERS, VISIBLE_FLAGS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { body } from '../core/shared';
import {
  ALL,
  CONFIGS,
  FLAGS,
  FLAGS_SERVICE,
  type FlagInfo,
  places,
  type Rule,
  within,
} from './contract';
import { posthogFrom } from './posthog';
import { createFlags, FLAGS_SQL } from './rules';
import type { FlagSource } from './source';

/**
 * Reads `ZOLVERY_FLAGS`, the flags development turns on for everyone.
 * `zolvery-friends:web+ios` also names the places one reaches.
 */
export function devFlags(raw: string, names: readonly string[]): Map<string, Rule> {
  const rules = new Map<string, Rule>();
  for (const entry of raw.split(',').map((n) => n.trim())) {
    if (!entry) continue;
    const [name, where] = entry.split(':');
    if (!names.includes(name)) throw new Error(`ZOLVERY_FLAGS names no known flag "${name}"`);
    const only = where === undefined ? undefined : places(where.split('+'));
    if (only === null) throw new Error(`ZOLVERY_FLAGS names no known platform in "${entry}"`);
    rules.set(name, within(ALL, only));
  }
  return rules;
}

/** Reads `ZOLVERY_CONFIG`, a JSON object of settings by name for development. */
export function devConfig(raw: string, names: readonly string[]): Map<string, unknown> {
  let all: unknown;
  try {
    all = JSON.parse(raw);
  } catch {
    throw new Error('ZOLVERY_CONFIG is a JSON object');
  }
  if (typeof all !== 'object' || all === null || Array.isArray(all))
    throw new Error('ZOLVERY_CONFIG is a JSON object');
  for (const name of Object.keys(all))
    if (!names.includes(name)) throw new Error(`ZOLVERY_CONFIG names no known setting "${name}"`);
  return new Map(Object.entries(all));
}

/** Builds the feature. Tests pass their own source, list, or rules. */
export const flagsFeature = ({
  source: given,
  list = FLAGS,
  local: preset,
  settings,
  onReady,
}: {
  source?: FlagSource;
  list?: Record<string, FlagInfo>;
  local?: Map<string, Rule>;
  settings?: Map<string, unknown>;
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
      const set = config.env.ZOLVERY_CONFIG?.trim();
      let local = preset;
      let values = settings;
      if (config.dev) {
        if (!values && !source && set) values = devConfig(set, Object.keys(CONFIGS));
        // Development never contacts PostHog.
        if (config.env.POSTHOG_SECRET_KEY?.trim())
          console.warn('Flags: POSTHOG_SECRET_KEY is ignored in development');
        if (!local && !source && asked) local = devFlags(asked, Object.keys(list));
      } else {
        if (asked) console.warn('Flags: ZOLVERY_FLAGS is ignored outside development');
        if (set) console.warn('Flags: ZOLVERY_CONFIG is ignored outside development');
        source ??= posthogFrom(config.env);
      }
      const flags = await createFlags({ store, players, list, source, local, preset: values });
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
          const id = (await players.named(text)) ?? linkedPlayer(text);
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
