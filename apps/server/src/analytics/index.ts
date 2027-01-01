// Tells browsers where to send website analytics. See README.md.
import { ANALYTICS_CONSENTS, isAnalyticsConsent, type WebAnalytics } from 'zolvery/platform';
import { defineFeature, WEB_ANALYTICS } from '../core/app';
import { type Config, isLoopback } from '../core/config';
import { posthogHost, posthogOrigins, posthogToken } from '../flags/posthog';

/** Share of sessions recorded unless set otherwise. */
export const REPLAY_SHARE = 0.5;

/**
 * Reads `ZOLVERY_ANALYTICS`. The project token alone turns nothing on, since
 * the server uses it for other things. Development and local servers stay off.
 */
export function analyticsFrom({ env, dev, origin }: Pick<Config, 'env' | 'dev' | 'origin'>) {
  const consent = env.ZOLVERY_ANALYTICS?.trim();
  if (!consent || consent === 'off') return null;
  if (!isAnalyticsConsent(consent))
    throw new Error(`ZOLVERY_ANALYTICS is one of off, ${ANALYTICS_CONSENTS.join(', ')}`);
  const raw = env.ZOLVERY_ANALYTICS_REPLAY?.trim();
  const replay = raw ? Number(raw) : REPLAY_SHARE;
  if (!(replay >= 0 && replay <= 1))
    throw new Error('ZOLVERY_ANALYTICS_REPLAY is a share of sessions from 0 to 1');
  if (dev || isLoopback(new URL(origin).hostname)) return null;
  const token = posthogToken(env);
  if (!token) throw new Error('ZOLVERY_ANALYTICS needs POSTHOG_PROJECT_TOKEN');
  return { token, host: posthogHost(env), consent, replay } satisfies WebAnalytics;
}

export default defineFeature({
  name: 'analytics',
  setup(app) {
    const config = analyticsFrom(app.config);
    if (config)
      app.services.provide(WEB_ANALYTICS, { config, connect: posthogOrigins(config.host) });
  },
});
