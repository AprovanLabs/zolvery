// Draft subscription terms. `BILLING_TERMS_DRAFT` keeps real payments off until they are final.
import {
  AI_CREDITS,
  BILLING_TERMS_DRAFT,
  FREE_ARCHIVE_DAYS,
  PLANS_PATH,
  REFUND_DAYS,
  type TERMS,
  TERMS_PATH,
} from 'zolvery/platform';
import { Page, Strip } from '../app/ui';
import { Questions } from '../privacy/policy';
import { TermsBody } from '../terms';
import './billing.css';

const DRAFT: typeof TERMS = {
  intro:
    'These terms apply when you subscribe to a paid Zolvery plan. They add to our terms of use. "We" means [legal name of the seller].',
  sections: [
    {
      title: 'Who can subscribe',
      body: [
        'You need a Zolvery account. You must be 18 or older, or have permission from a parent or guardian who agrees to these terms.',
      ],
    },
    {
      title: 'What a plan includes',
      body: [
        `A paid plan opens the features listed on the [plans page](${PLANS_PATH}) when you subscribe, such as the full archive of past puzzles and tables run on our server. Free accounts keep today's puzzles and the latest ${FREE_ARCHIVE_DAYS} days of the archive.`,
        'Plans are for your own personal use. Daily limits on server-run matches apply to prevent abuse. Games and puzzles in the archive can change or be removed.',
      ],
    },
    {
      title: 'Zolvery Max and AI credits',
      body: [
        'You must be 18 or older to use AI game building with Zolvery Max.',
        [
          `Max includes ${AI_CREDITS.month} AI credits each month. You can use up to ${AI_CREDITS.day} a day.`,
          'Each request uses credits for the work it actually took. The amount shown beforehand is an estimate. We never charge you for more than your credits.',
          "Unused credits expire when the next month's credits arrive. Credits have no cash value and can't be transferred.",
          'We return credits when a request fails on our side. A request you stop yourself uses credits for the work already done.',
        ],
        'AI can make mistakes, and we may change the models behind it. Games you make with Max are private to you unless we have invited you to publish. When Max ends, you lose access to those drafts until you subscribe again.',
      ],
    },
    {
      title: 'Payment and automatic renewal',
      body: [
        [
          'Your subscription renews automatically every month or every year, as you chose, until you cancel.',
          'We charge the price shown when you subscribed, plus any tax, at the start of each period.',
          'Stripe, through its Link service, sells the subscription as merchant of record. It takes your payment, calculates tax, and sends receipts.',
          'If a renewal payment fails, your plan continues for a few days while the payment is retried and then pauses.',
        ],
      ],
    },
    {
      title: 'Cancelling',
      body: [
        `Cancel anytime on the [plans page](${PLANS_PATH}). You keep your plan until the end of the period you paid for and won't be charged again.`,
        'Deleting your account ends your subscription immediately.',
      ],
    },
    {
      title: 'Refunds',
      body: [
        `Ask within ${REFUND_DAYS} days of your first payment and we'll refund it in full. A refund ends your plan. After that, payments aren't refunded except where the law requires it. Stripe may also issue refunds under its own policies.`,
      ],
    },
    {
      title: 'Changes',
      body: [
        "We'll tell you before a price change applies to you, and you can cancel before it does. If we end paid plans or remove a main feature, we'll refund the unused part of what you paid.",
      ],
    },
    {
      title: 'Complimentary plans and suspension',
      body: [
        'We may give a plan at no charge and end it at any time.',
        `If we suspend your account for breaking the [terms of use](${TERMS_PATH}), paid features are unavailable during the suspension. You can still cancel.`,
      ],
    },
    {
      title: 'Games made by players',
      body: [
        'If you publish a game on Zolvery, you allow us to offer it and its past puzzles to subscribers as part of a paid plan.',
      ],
    },
  ],
};

export function BillingTerms() {
  return (
    <Page narrow title="Terms" back={{ to: PLANS_PATH, label: 'Plans' }}>
      <main className="column privacy terms terms-page prose">
        <h2>Subscription terms</h2>
        <p className="privacy-date">{BILLING_TERMS_DRAFT ? 'Draft' : ''}</p>
        {BILLING_TERMS_DRAFT && (
          <Strip end={null}>These terms are a draft and aren't in effect.</Strip>
        )}
        <TermsBody of={DRAFT} />
        <section className="terms-contact">
          <Questions about="subscriptions" />
        </section>
      </main>
    </Page>
  );
}
