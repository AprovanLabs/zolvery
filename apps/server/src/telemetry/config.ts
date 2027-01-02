import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { otlp, posthogOtlp, type TelemetryClient } from 'zolvery/telemetry';
import { BUDGET, type Config, isLoopback } from '../core/config';
import { posthogHost, posthogToken } from '../flags/posthog';

/** Share of website requests traced and of consenting visits measured, unless set otherwise. */
export const SAMPLE = 0.1;

export interface TelemetryConfig {
  /** True when PostHog receives it, which browsers can reach too. */
  posthog: boolean;
  sample: number;
  /** The release `ZOLVERY_RELEASE` names. */
  release: string | null;
  to: TelemetryClient;
}

/**
 * Reads `ZOLVERY_TELEMETRY`: `posthog`, or the address of an OTLP/HTTP receiver on this
 * machine, such as a collector. The project token alone turns nothing on. Development and
 * local servers never reach PostHog.
 */
export function telemetryFrom({
  env,
  dev,
  origin,
}: Pick<Config, 'env' | 'dev' | 'origin'>): TelemetryConfig | null {
  const where = env.ZOLVERY_TELEMETRY?.trim();
  if (!where || where === 'off') return null;
  const raw = env.ZOLVERY_TELEMETRY_SAMPLE?.trim();
  const sample = raw ? Number(raw) : SAMPLE;
  if (!(sample >= 0 && sample <= 1))
    throw new Error('ZOLVERY_TELEMETRY_SAMPLE is a share from 0 to 1');
  const release = env.ZOLVERY_RELEASE?.trim() || null;
  if (release && !/^[\w.-]{1,64}$/.test(release))
    throw new Error('ZOLVERY_RELEASE is up to 64 letters, digits, dots, dashes, or underscores');
  const timeoutMs = BUDGET.telemetry.callMs;
  if (where === 'posthog') {
    if (dev || isLoopback(new URL(origin).hostname)) return null;
    const token = posthogToken(env);
    if (!token) throw new Error('ZOLVERY_TELEMETRY=posthog needs POSTHOG_PROJECT_TOKEN');
    return {
      posthog: true,
      sample,
      release,
      to: posthogOtlp(posthogHost(env), token, { timeoutMs }),
    };
  }
  const url = URL.parse(where);
  if (
    !url ||
    !/^https?:$/.test(url.protocol) ||
    !isLoopback(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'ZOLVERY_TELEMETRY is off, posthog, or the address of an OTLP receiver on localhost',
    );
  const base = url.href.replace(/\/+$/, '');
  return { posthog: false, sample, release, to: otlp({ base, timeoutMs }) };
}

/** The build the web app carries, so server and browsers name the same release. */
export async function buildOf(distDir: string): Promise<string | null> {
  const html = await readFile(join(distDir, 'web/index.html'), 'utf8').catch(() => '');
  return /<meta name="zolvery-build" content="([\w.-]+)"/.exec(html)?.[1] ?? null;
}
