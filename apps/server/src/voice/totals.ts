// Totals of voice use sent to PostHog. They count commands across every player
// and carry nothing that names one.
import { MICROS } from '../assist/provider';
import { BUDGET } from '../core/config';
import { posthogHost } from '../flags/posthog';

export const TOTALS_EVENT = 'zolvery voice usage';

export interface Totals {
  played: number;
  asked: number;
  missed: number;
  failed: number;
  /** Commands refused by a limit. */
  limited: number;
  /** Micro-dollars. */
  cost: number;
  ms: number;
}

export interface Report {
  model: string;
  totals: Totals;
  today: { calls: number; spent: number; cap: number; accounts: number };
}

export type Reporter = (r: Report) => Promise<void>;

export const noTotals = (): Totals => ({
  played: 0,
  asked: 0,
  missed: 0,
  failed: 0,
  limited: 0,
  cost: 0,
  ms: 0,
});

/** The properties of one event. Sum the first group over time; the `today_` ones are running totals. */
export function propertiesOf({ model, totals: t, today }: Report) {
  const decided = t.played + t.asked + t.missed;
  return {
    model,
    commands: decided,
    played: t.played,
    asked: t.asked,
    missed: t.missed,
    failed: t.failed,
    limited: t.limited,
    spend_usd: t.cost / MICROS,
    avg_ms: decided ? Math.round(t.ms / decided) : 0,
    today_commands: today.calls,
    today_players: today.accounts,
    today_spend_usd: today.spent / MICROS,
    daily_cap_usd: today.cap / MICROS,
    today_cap_used: today.cap ? Math.round((today.spent / today.cap) * 1000) / 1000 : 0,
  };
}

export function posthogTotals({
  token,
  host = 'https://us.i.posthog.com',
  fetcher = fetch,
}: {
  token: string;
  host?: string;
  fetcher?: typeof fetch;
}): Reporter {
  return async (r) => {
    const res = await fetcher(`${host}/i/v0/e/`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(BUDGET.flags.callMs),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: token,
        event: TOTALS_EVENT,
        distinct_id: 'zolvery-server',
        properties: { ...propertiesOf(r), $process_person_profile: false, $geoip_disable: true },
      }),
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`PostHog answered ${res.status}`);
  };
}

/** Reads `POSTHOG_PROJECT_TOKEN`. Development never contacts PostHog. */
export function reporterFrom(env: NodeJS.ProcessEnv, dev: boolean): Reporter | null {
  const token = env.POSTHOG_PROJECT_TOKEN?.trim();
  if (!token || dev) return null;
  if (!token.startsWith('phc_'))
    throw new Error('POSTHOG_PROJECT_TOKEN is a project token starting with phc_');
  return posthogTotals({ token, host: posthogHost(env) });
}
