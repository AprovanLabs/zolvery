// Where readers of the support, privacy, and terms pages can reach whoever runs this site.
import { FCM, type PrivacyContact } from 'zolvery/platform';
import { billing, defineFeature, SCREENING, TELEMETRY, WEB_ANALYTICS } from '../core/app';
import { clientOf } from '../core/http';
import { FEEDBACK_WEBHOOK } from '../feedback/webhook';
import { FLAGS_SERVICE } from '../flags/contract';
import { FRIENDS } from '../friends/service';
import { INSIGHTS } from '../insights';
import { MATCHMAKING } from '../matchmaking/service';
import { NOTIFICATIONS } from '../notifications/service';
import { VOICE } from '../voice/service';
import { WIDGET_KEYS } from '../widgetkeys/service';

const EMAIL = /^[^\s@<>()[\]",;:?&#%/\\]+@[^\s@<>()[\]",;:?&#%/\\]+\.[^\s@<>()[\]",;:?&#%/\\.]+$/;

export const isEmail = (v: string) => EMAIL.test(v);

/** Reads an email address or an https link. */
export function contact(raw = ''): PrivacyContact['contact'] {
  const v = raw.trim().replace(/^mailto:/i, '');
  if (!v) return null;
  if (isEmail(v)) return { href: `mailto:${v}`, label: v, email: true };
  const url = URL.parse(v);
  if (url?.protocol === 'https:' && !url.username && !url.password)
    return { href: url.href, label: url.host, email: false };
  throw new Error('PRIVACY_CONTACT must be an email address or an https link');
}

export default defineFeature({
  name: 'privacy',
  setup(app) {
    const body: PrivacyContact = { contact: contact(app.config.env.PRIVACY_CONTACT) };
    app.route('GET /api/privacy', ({ actor, req }): PrivacyContact => {
      const client = clientOf(req);
      const voice = app.services.find(VOICE);
      const reader = voice?.offered();
      const web = app.services.find(WEB_ANALYTICS)?.config;
      const analytics = web?.consent;
      const friends = app.services.find(FRIENDS);
      const matchmaking = app.services.find(MATCHMAKING);
      const insights = app.services.find(INSIGHTS);
      const webhook = app.services.find(FEEDBACK_WEBHOOK);
      return {
        ...body,
        ...(reader ? { voice: reader } : {}),
        ...(reader && voice?.reporting ? { voiceTotals: true as const } : {}),
        ...(reader && voice?.navigates() ? { voiceNavigation: true as const } : {}),
        ...(reader && voice?.navigates() && voice.navigatesOnWeb(client)
          ? { voiceNavigationOnWeb: true as const }
          : {}),
        ...(analytics ? { analytics } : {}),
        ...(app.services.find(TELEMETRY) ? { telemetry: true as const } : {}),
        ...(web?.telemetry ? { webTelemetry: true as const } : {}),
        ...(insights ? { insights: true as const } : {}),
        ...(insights?.platforms ? { insightsPlatforms: true as const } : {}),
        ...(insights?.plans ? { insightsPlans: true as const } : {}),
        ...(app.services.find(SCREENING)?.on() ? { screening: true as const } : {}),
        ...(billing(app).disclosed(actor) ? { plans: true } : {}),
        // Opponents of anyone with the feature can appear in that player's widget.
        ...(app.services.find(WIDGET_KEYS)?.offered() ? { widgets: true } : {}),
        ...(friends?.offered() ? { friends: true } : {}),
        ...(friends?.offered() && friends.webOnly(client) ? { friendsOnWeb: true } : {}),
        ...(app.services.find(NOTIFICATIONS)?.transport(FCM) ? { firebase: true } : {}),
        ...(webhook ? { feedbackSent: true as const } : {}),
        ...(webhook && !webhook.takes(req) ? { feedbackKept: true as const } : {}),
        ...(matchmaking?.offered() ? { matchmaking: true } : {}),
        ...(matchmaking?.offered() && matchmaking.webOnly(client)
          ? { matchmakingOnWeb: true }
          : {}),
        // The watch app ships once mini mode is on for everyone.
        ...(app.services.find(FLAGS_SERVICE)?.everyone('zolvery-mini-mode') ? { watch: true } : {}),
        ...(app.issuer && !app.config.dev && !app.issuer.forget ? { emailStays: true } : {}),
      };
    });
  },
});
