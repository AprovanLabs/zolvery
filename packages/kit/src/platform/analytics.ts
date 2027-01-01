// Website analytics, sent from browsers to PostHog.

/**
 * How visitors come to take part. `ask` sends nothing until they agree.
 * `notice` starts at once where the law allows that and tells them how to stop.
 */
export const ANALYTICS_CONSENTS = ['ask', 'notice'] as const;
export type AnalyticsConsent = (typeof ANALYTICS_CONSENTS)[number];

export const isAnalyticsConsent = (v: unknown): v is AnalyticsConsent =>
  ANALYTICS_CONSENTS.includes(v as AnalyticsConsent);

/** What a browser needs to send website analytics. */
export interface WebAnalytics {
  /** PostHog's public project token. */
  token: string;
  /** PostHog's API host. */
  host: string;
  consent: AnalyticsConsent;
  /** Share of sessions recorded, from 0 to 1. */
  replay: number;
}
