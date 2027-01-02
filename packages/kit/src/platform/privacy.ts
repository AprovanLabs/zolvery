import type { AnalyticsConsent } from './analytics';
import type { VoiceReader } from './voice';

/** `GET /api/privacy` */
export interface PrivacyContact {
  /** A private way to reach whoever runs the site, when one is configured. */
  contact: { href: string; label: string; email: boolean } | null;
  /** True when the reader should see how paid plans handle data. */
  plans?: true;
  /** True while widgets can show players' turn-based matches. */
  widgets?: true;
  /** True while players can keep friends lists. */
  friends?: true;
  /** True while the server delivers notifications through Firebase Cloud Messaging. */
  firebase?: true;
  /** True while players can look for others to play with. */
  matchmaking?: true;
  /** True while friends lists are offered on the website alone. */
  friendsOnWeb?: true;
  /** True while finding players is offered on the website alone. */
  matchmakingOnWeb?: true;
  /** True while everyone can play the games offered in the Apple Watch app. */
  watch?: true;
  /** Present while players can play by voice: who reads their words. */
  voice?: VoiceReader;
  /** True with `voice` when totals of its use go to PostHog. */
  voiceTotals?: true;
  /** True with `voice` while players can also move around the app by voice. */
  voiceNavigation?: true;
  /** True while voice navigation is offered on the website alone. */
  voiceNavigationOnWeb?: true;
  /** Present while the website sends analytics to PostHog: how visitors come to take part. */
  analytics?: AnalyticsConsent;
  /** True while new feedback goes to an automated service the operator connected. */
  feedbackSent?: true;
  /** True with `feedbackSent` when feedback from this client stays with moderators. */
  feedbackKept?: true;
  /** True while the server sends totals of its work over OTLP. */
  telemetry?: true;
  /** True with `analytics` when browsers that take part also send such totals. */
  webTelemetry?: true;
  /** True while the server sends PostHog totals of how games are played. */
  insights?: true;
  /** True with `insights` when those totals tell platforms apart and count chat games. */
  insightsPlatforms?: true;
  /** True with `insights` when those totals tell paid plans apart. */
  insightsPlans?: true;
  /** True while an AI model checks entries players submit. */
  screening?: true;
  /** True when the sign-in service keeps the email of an account deleted without its owner. */
  emailStays?: true;
}
