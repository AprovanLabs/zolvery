import { defineFeature, type Slots } from '../app/features';
import { later } from '../app/ui';

const Status = later(() => import('./status').then((m) => m.Status), null);

const RECORDS =
  'For each request our server sends to OpenRouter, OpenRouter tells PostHog when it happened, which model handled it, how large it was, how long it took, whether it worked, and what it cost. That record leaves out what was asked and what was answered.';

const Privacy = ({ voiceTotals, analytics, telemetry }: Slots['privacy.section']) => (
  <>
    <h3>New features</h3>
    <p>
      We use PostHog to choose who gets new features. To give one to particular players, we may
      store a random identifier for your account with PostHog. That identifier doesn't include your
      name, email, or the identifier Zolvery uses for your account.{' '}
      {analytics
        ? `For this, neither your browser nor the Zolvery app contacts PostHog, and we don't send it anything about how you use Zolvery under that identifier. The website analytics described above is kept apart from it, and so are the request records from OpenRouter${voiceTotals ? ' and the totals described under Voice control' : ''}${telemetry ? `${voiceTotals ? ',' : ''} and the server totals described above` : ''}. ${RECORDS}`
        : `Your browser and the Zolvery app never contact PostHog. PostHog receives only limited information about how Zolvery is used, with nothing that identifies you. ${RECORDS}${voiceTotals ? ' Our server also sends the totals described under Voice control.' : ''}${telemetry ? ' Our server sends the totals described under Keeping Zolvery running well.' : ''}`}{' '}
      Deleting your account deletes our record of which identifier was yours, so the one left with
      PostHog no longer matches anyone until we remove it.
    </p>
  </>
);

export default defineFeature({
  moderation: [{ area: 'settings', order: 30, component: Status }],
  slots: {
    'privacy.section': [{ order: 10, component: Privacy }],
  },
});
