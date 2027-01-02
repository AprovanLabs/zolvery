// What the privacy, terms, support, and account pages share.
import type { PrivacyContact } from 'zolvery/platform';
import { api, useLoad } from '../app/api';
import { recall, remember } from '../app/memory';
import './privacy.css';

type Contact = PrivacyContact['contact'];

/** What this server adds to the privacy page. The last contact seen stands in offline. */
export function usePrivacy(): {
  contact: Contact | undefined;
  plans: boolean;
  widgets: boolean;
  friends: boolean;
  matchmaking: boolean;
  friendsOnWeb?: boolean;
  matchmakingOnWeb?: boolean;
  watch: boolean;
  firebase?: boolean;
  /** Undefined until the server has answered. */
  feedbackSent?: boolean;
  /** Whether feedback sent from here goes on. Undefined until the server has answered. */
  feedbackSentHere?: boolean;
  emailStays: boolean;
  voice?: PrivacyContact['voice'];
  voiceTotals?: boolean;
  screening?: boolean;
  voiceNavigation?: boolean;
  voiceNavigationOnWeb?: boolean;
  analytics?: PrivacyContact['analytics'];
  telemetry?: boolean;
  webTelemetry?: boolean;
  insights?: boolean;
  insightsPlatforms?: boolean;
  insightsPlans?: boolean;
} {
  const loaded = useLoad('privacy', async () => {
    const got = await api<PrivacyContact>('/privacy');
    remember('privacy.contact', got.contact);
    return got;
  });
  if (loaded.status === 'ready')
    return {
      contact: loaded.data.contact,
      plans: !!loaded.data.plans,
      widgets: !!loaded.data.widgets,
      friends: !!loaded.data.friends,
      matchmaking: !!loaded.data.matchmaking,
      friendsOnWeb: !!loaded.data.friendsOnWeb,
      matchmakingOnWeb: !!loaded.data.matchmakingOnWeb,
      watch: !!loaded.data.watch,
      firebase: !!loaded.data.firebase,
      feedbackSent: !!loaded.data.feedbackSent,
      feedbackSentHere: !!loaded.data.feedbackSent && !loaded.data.feedbackKept,
      emailStays: !!loaded.data.emailStays,
      voice: loaded.data.voice,
      voiceTotals: !!loaded.data.voiceTotals,
      voiceNavigation: !!loaded.data.voiceNavigation,
      voiceNavigationOnWeb: !!loaded.data.voiceNavigationOnWeb,
      analytics: loaded.data.analytics,
      telemetry: !!loaded.data.telemetry,
      webTelemetry: !!loaded.data.webTelemetry,
      insights: !!loaded.data.insights,
      insightsPlatforms: !!loaded.data.insightsPlatforms,
      insightsPlans: !!loaded.data.insightsPlans,
      screening: !!loaded.data.screening,
    };
  return {
    contact: recall<Contact>('privacy.contact') ?? (loaded.status === 'loading' ? undefined : null),
    plans: false,
    widgets: false,
    friends: false,
    matchmaking: false,
    watch: false,
    emailStays: false,
  };
}

/** The site's private contact. */
export const useContact = (): Contact | undefined => usePrivacy().contact;

/** "email a@b.c" or "contact us at example.com". */
export function Reach({ contact: c }: { contact: NonNullable<Contact> }) {
  return (
    <>
      {c.email ? 'email' : 'contact us at'}{' '}
      <a href={c.href} rel="noopener noreferrer">
        {c.label}
      </a>
    </>
  );
}

/**
 * How to reach whoever runs the site. `lead` opens the sentence that `<Reach>` ends,
 * and `otherwise` the one shown when no contact is set.
 */
export function Questions({
  title = 'Questions',
  about = 'your privacy',
  lead = `For questions or requests about ${about},`,
  otherwise = 'For questions about this page,',
}: {
  title?: string;
  about?: string;
  lead?: string;
  otherwise?: string;
}) {
  const c = useContact();
  if (c === undefined) return null;
  return (
    <>
      <h3>{title}</h3>
      {c ? (
        <p>
          {lead} <Reach contact={c} />.
        </p>
      ) : (
        <p>
          {otherwise} open an issue on{' '}
          <a href="https://github.com/AprovanLabs/zolvery/issues" rel="noopener noreferrer">
            GitHub
          </a>
          . Issues are public, so leave out personal details.
        </p>
      )}
    </>
  );
}
