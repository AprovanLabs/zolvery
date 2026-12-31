import type { ComponentType } from 'react';
import {
  type Actor,
  BILLING_TERMS_PATH,
  billingOn,
  can,
  ENTITLEMENTS,
  type Entitlement,
  isPaidPlan,
  needsPlan,
  PLAN_NAMES,
  PLANS_PATH,
  plansPath,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { Link, type Params } from '../app/router';
import { ButtonLink, later, Missing, Notice, Page, RowLink } from '../app/ui';
import { SHELL } from './here';
import { sells } from './shell';
import './upgrade.css';

const NOTES: Record<Entitlement, string> = {
  'archive.full': 'Earlier days come with Zolvery Pro.',
  'table.private': 'Private tables come with Zolvery Pro.',
  'ai.credits': 'Making games with AI comes with Zolvery Max.',
};

function Upgrade({ action, note }: Slots['upgrade']) {
  const { actor, offline } = useSession();
  if (SHELL === 'embed' || !needsPlan(actor, action)) return null;
  return (
    <span className="upgrade">
      {note ?? NOTES[action]}
      {sells(SHELL) && !offline && (
        <>
          {' '}
          <Link
            className="text-link"
            to={plansPath(location.pathname + location.search, { plan: ENTITLEMENTS[action] })}
          >
            See {PLAN_NAMES[ENTITLEMENTS[action]]}
          </Link>
        </>
      )}
    </span>
  );
}

function AccountLink() {
  const { actor } = useSession();
  if (!can(actor, 'plan.manage')) return null;
  if (!sells(SHELL) && !isPaidPlan(actor.plan) && !actor.subscribed) return null;
  return (
    <RowLink to={plansPath('/account')}>
      <span className="plan-link">
        Plan <span className="muted">{actor.plan ? PLAN_NAMES[actor.plan] : 'Subscription'}</span>
      </span>
    </RowLink>
  );
}

function Footer() {
  const { actor, offline } = useSession();
  if (!billingOn(actor) || !sells(SHELL) || offline) return null;
  return <Link to={PLANS_PATH}>Zolvery Pro</Link>;
}

function Deleting() {
  const { actor } = useSession();
  if (actor.subscribed) return <p className="muted">Your subscription ends right away.</p>;
  return isPaidPlan(actor.plan) ? (
    <p className="muted">Your {PLAN_NAMES[actor.plan]} plan ends right away.</p>
  ) : null;
}

function Privacy({ plans }: Slots['privacy.section']) {
  if (!plans) return null;
  return (
    <>
      <h3>Paid plans</h3>
      <p>
        Stripe handles payments for paid plans. You enter your payment details, billing address, and
        email on Stripe's page, and we never see your card number. We give Stripe a random
        identifier for your account. We store which plan you have, its price and dates, whether it
        renews, Stripe's identifiers for it, and when you agreed to the subscription terms. Other
        players don't see your plan, though they may notice that a casual table you open runs on our
        server.
      </p>
      <p>
        Deleting your account ends your subscription. We keep the record of that subscription
        without your account's identifier, for as long as tax and accounting rules require, and
        Stripe keeps its own payment records.
      </p>
      <p>
        With Zolvery Max, we also store the AI credits you received and spent, and when you
        confirmed that you are 18 or older. We delete these with your account.
      </p>
    </>
  );
}

/** Subscribers keep their pages while billing is off. */
const kept = (a: Actor) => billingOn(a) || !!a.subscribed;

/** A page that exists only while billing is on. */
const page = (
  load: () => Promise<ComponentType<{ params: Params }>>,
  open: (a: Actor) => boolean = kept,
) => {
  const C = later(load);
  return (props: { params: Params }) => {
    const { actor, offline } = useSession();
    if (offline)
      return (
        <Page narrow>
          <Notice
            title="This page needs a connection"
            action={<ButtonLink to="/">See all games</ButtonLink>}
          >
            Connect to the internet and try again.
          </Notice>
        </Page>
      );
    return open(actor) ? <C {...props} /> : <Missing />;
  };
};

const Gifts = later(() => import('./gifts').then((m) => m.AllGifts), null);
const GiftFor = later(() => import('./gifts').then((m) => m.GiftFor), null);
const useModerates = () => can(useSession().actor, 'moderate');

export default defineFeature({
  moderation: [
    { area: 'settings', order: 20, component: () => (useModerates() ? <Gifts /> : null) },
  ],
  routes: [
    { path: PLANS_PATH, component: page(() => import('./plans').then((m) => m.Plans)) },
    {
      path: BILLING_TERMS_PATH,
      component: page(() => import('./terms').then((m) => m.BillingTerms)),
    },
    {
      path: `${PLANS_PATH}/test/:id`,
      component: page(
        () => import('./plans').then((m) => m.Pretend),
        (a) => billingOn(a),
      ),
    },
  ],
  slots: {
    upgrade: [{ component: Upgrade }],
    'account.links': [{ order: -10, component: AccountLink }],
    'account.delete': [{ component: Deleting }],
    'home.footer': [{ order: 90, component: Footer }],
    'privacy.section': [{ component: Privacy }],
    'profile.section': [
      {
        order: 90,
        component: ({ profile }) =>
          useModerates() && !profile.guest ? <GiftFor key={profile.id} profile={profile} /> : null,
      },
    ],
  },
});
