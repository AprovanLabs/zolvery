import { defineFeature, type Slots } from '../app/features';
import { later } from '../app/ui';

const Status = later(() => import('./status').then((m) => m.Status), null);

const Privacy = ({ voiceTotals, analytics }: Slots['privacy.section']) => (
  <>
    <h3>New features</h3>
    <p>
      We use PostHog to choose who gets new features. To give one to particular players, we may
      store a random identifier for your account with PostHog. That identifier doesn't include your
      name, email, or the identifier Zolvery uses for your account.{' '}
      {analytics ? (
        <>
          For this, neither your browser nor the Zolvery app contacts PostHog, and we don't send it
          anything about how you use Zolvery under that identifier. The website analytics described
          above is kept apart from it
          {voiceTotals ? ', and so are the anonymous totals described under Voice control' : ''}.
        </>
      ) : (
        <>
          Your browser and the Zolvery app never contact PostHog, and we don't send it anything
          about how you use Zolvery
          {voiceTotals ? ' apart from the anonymous totals described under Voice control' : ''}.
        </>
      )}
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
