// Tells browsers where to send website analytics. See README.md.
import { ANALYTICS_CONSENTS, GUEST, isAnalyticsConsent, type WebAnalytics } from 'zolvery/platform';
import { defineFeature, WEB_ANALYTICS } from '../core/app';
import { type Config, isLoopback } from '../core/config';
import { FLAGS, FLAGS_SERVICE, type FlagName } from '../flags/contract';
import { posthogHost, posthogOrigins, posthogToken } from '../flags/posthog';
import { telemetryFrom } from '../telemetry/config';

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
  const t = telemetryFrom({ env, dev, origin });
  const config: WebAnalytics = { token, host: posthogHost(env), consent, replay };
  // Browsers measure only alongside the server, and only to PostHog.
  if (t?.posthog && t.sample > 0)
    config.telemetry = { sample: t.sample, ...(t.release ? { release: t.release } : {}) };
  return config;
}

export default defineFeature({
  name: 'analytics',
  setup(app) {
    const config = analyticsFrom(app.config);
    if (!config) return;
    const connect = posthogOrigins(config.host);
    const { telemetry } = config;
    if (!telemetry) return app.services.provide(WEB_ANALYTICS, { config, connect });
    const shown = (Object.keys(FLAGS) as FlagName[]).filter((n) => FLAGS[n].client);
    app.services.provide(WEB_ANALYTICS, {
      config,
      connect,
      now() {
        const f = app.services.find(FLAGS_SERVICE);
        if (!f) return config;
        // Asked as a visitor, so the answer is the same for everyone and singles nobody out.
        const anyone = f.subject(GUEST, { platform: 'web' });
        const flags = shown.filter((n) => f.on(n, anyone));
        return flags.length ? { ...config, telemetry: { ...telemetry, flags } } : config;
      },
    });
  },
});
