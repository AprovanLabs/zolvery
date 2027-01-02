// The last check every event passes before it leaves the browser.
import { recall, remember } from '../app/memory';
import { cleanProps, type Known, pageOf, UNSEEN } from './scrub';

/** Most events, and batches of measurements, one browser sends in a day, so a runaway page can't use up the allowance. */
export const DAILY = { events: 400, errors: 15, batches: 100 };
const COUNT_KEY = 'analytics.count';

/** Events the SDK may send by itself. Anything else it starts sending stays here. */
const SENT = new Set([
  '$pageview',
  '$pageleave',
  '$autocapture',
  '$rageclick',
  '$dead_click',
  '$web_vitals',
  '$exception',
  '$$heatmap',
  '$$client_ingestion_warning',
  '$snapshot',
]);
/** Clicks are followed only on pages that may be recorded. */
const CLICKS = new Set(['$autocapture', '$rageclick', '$dead_click']);
/** Errors that say nothing about Zolvery. */
const NOISE =
  /ResizeObserver loop|^Script error\.?$|Can't reach Zolvery|Failed to fetch dynamically imported|Importing a module script failed|error loading dynamically imported|The play\(\) request was interrupted/;

export interface Outgoing {
  event: string;
  properties: Record<string, any>;
  $set?: unknown;
  $set_once?: unknown;
}

const pathOf = (url: unknown, known: Known) => {
  try {
    return new URL(String(url), known.origin).pathname;
  } catch {
    return '';
  }
};

/** Counts one more event today. False once today's share is used up. */
export function spend(kind: keyof typeof DAILY, day = new Date().toISOString().slice(0, 10)) {
  const kept = recall<{ day: string } & Partial<Record<keyof typeof DAILY, number>>>(COUNT_KEY);
  const now = kept?.day === day ? kept : { day, events: 0, errors: 0 };
  const used = now[kind] ?? 0;
  if (used >= DAILY[kind]) return false;
  now[kind] = used + 1;
  remember(COUNT_KEY, now);
  return true;
}

export function gate<E extends Outgoing>(
  e: E,
  known: Known,
  more: Record<string, unknown>,
  take: (kind: keyof typeof DAILY) => boolean = spend,
): E | null {
  const { event } = e;
  if (event.startsWith('$') && !SENT.has(event)) return null;
  const raw = { ...e.properties };
  const path = pathOf(raw.$current_url ?? '/', known);
  if (UNSEEN.test(path)) return null;
  const page = pageOf(path, known);
  if (CLICKS.has(event) && !page.record) return null;
  if (event === '$$heatmap') {
    const kept = Object.entries(raw.$heatmap_data ?? {}).filter(
      ([url]) => pageOf(pathOf(url, known), known).record,
    );
    if (!kept.length) return null;
    raw.$heatmap_data = Object.fromEntries(kept);
  }
  if (event === '$exception') {
    const first = raw.$exception_list?.[0];
    if (NOISE.test(String(first?.value ?? ''))) return null;
    if (!take('errors')) return null;
  } else if (event !== '$snapshot' && event !== '$$heatmap' && !take('events')) return null;
  const { $set: _s, $set_once: _o, ...rest } = e;
  const properties: Record<string, any> = { ...cleanProps(raw, known), $geoip_disable: true };
  if (event === '$snapshot') return { ...rest, properties } as unknown as E;
  const game: string | undefined = page.slug && known.game(page.slug) ? page.slug : properties.game;
  // Clicks are many and say little about a game.
  const traits = game && !CLICKS.has(event) ? known.traits?.(game) : undefined;
  return {
    ...rest,
    properties: {
      ...traits,
      ...properties,
      ...more,
      route: page.route,
      ...(game ? { game } : {}),
    },
  } as unknown as E;
}
