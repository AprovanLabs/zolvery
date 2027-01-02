// Matches played on this device, kept so a player can come back to them.
import type { GameDetail } from 'zolvery/platform';
import {
  createLocalHost,
  type Group,
  type LocalHost,
  type LoggedMove,
  type MatchConfig,
  newSeed,
  type Rules,
  type Settings,
} from 'zolvery/runtime';
import { ApiFailure } from '../app/api';
import { fetchRules } from '../app/local';
import { forget, recall, remember } from '../app/memory';
import { botDelay } from '../app/prefer';
import type { HostSource } from '../app/sources';
import { localBlock } from './model';

export const LOCAL = 'local';

/** Most games kept at once, and the most moves and characters kept for one. */
const KEPT = 8;
const MOVES = 1500;
const CHARS = 100_000;

interface Kept {
  version: string;
  config: MatchConfig;
  log: LoggedMove[];
  /** The group and settings after changes made during the match. */
  now?: { group: Group; settings: Settings };
  at: number;
}

const keyOf = (slug: string) => `kept.${slug}`;
const index = () => {
  const all = recall<unknown>('kept');
  return Array.isArray(all) ? all.filter((s): s is string => typeof s === 'string') : [];
};

function kept({ slug, version }: GameDetail): Kept | null {
  const k = recall<Kept>(keyOf(slug));
  return k?.version === version && Array.isArray(k.log) && Array.isArray(k.config?.seats)
    ? k
    : null;
}

export function drop(slug: string) {
  forget(keyOf(slug));
  remember(
    'kept',
    index().filter((s) => s !== slug),
  );
}

function keep({ slug, version }: GameDetail, config: MatchConfig, host: LocalHost) {
  if (host.get().result || host.log.length > MOVES) return drop(slug);
  const { group, settings } = host.match;
  const value: Kept = {
    version,
    config,
    log: [...host.log],
    ...(group ? { now: { group, settings } } : {}),
    at: Date.now(),
  };
  if (JSON.stringify(value).length > CHARS) return drop(slug);
  const all = [slug, ...index().filter((s) => s !== slug)];
  for (const old of all.slice(KEPT)) forget(keyOf(old));
  remember(keyOf(slug), value);
  remember('kept', all.slice(0, KEPT));
}

const moved = (host: LocalHost) => host.log.some((m) => !host.match.seats[m.seat]?.bot);

/** `keeps` is false where matches shouldn't outlive the page, as in embeds. */
export function localSource(day: () => string, keeps = true): HostSource {
  let rules: Promise<Rules> | undefined;
  const load = (game: GameDetail) =>
    (rules ??= fetchRules(game.rules).catch(() => {
      rules = undefined;
      throw new ApiFailure(0, "This game couldn't be downloaded. Check your connection.");
    }));
  return {
    id: LOCAL,
    label: 'Practice',
    offers: (game) => !localBlock(game),
    async unfinished(game) {
      const k = keeps ? kept(game) : null;
      if (!k) return null;
      const setup = { seats: k.config.seats, settings: k.config.settings ?? {}, ...k.now };
      return { setup, at: k.at, discard: async () => drop(game.slug) };
    },
    ahead: async (game) => (keeps && kept(game) ? 'begun' : 'new'),
    prepare: (game) => void load(game).catch(() => {}),
    async open(game, { seats, settings, group, fresh, onError }) {
      const loaded = await load(game);
      const saving = keeps && !game.manifest.realtime;
      const fail = (e: Error) => {
        if (saving) drop(game.slug);
        onError(e);
      };
      const start = (config: MatchConfig, replay?: LoggedMove[]) =>
        createLocalHost(loaded, game.manifest, config, {
          onError: fail,
          replay,
          botDelayMs: botDelay,
        });

      const before = saving && !fresh ? kept(game) : null;
      let config: MatchConfig;
      let host: LocalHost | undefined;
      if (before) {
        config = before.config;
        host = await start(config, before.log).catch(() => undefined);
        if (host && (host.log.length < before.log.length || host.get().result)) {
          host.close();
          host = undefined;
        }
      }
      if (!host) {
        if (saving) drop(game.slug);
        // Practice gets a new puzzle every time.
        config = { seed: newSeed(), day: day(), settings, seats, daily: false };
        if (group) config.group = group;
        host = await start(config);
      }
      const made = host;
      if (saving) made.subscribe(() => moved(made) && keep(game, config, made));
      return { host: made };
    },
  };
}
