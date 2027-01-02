import type { ComponentType } from 'react';
import {
  type Actor,
  BILLING_TERMS_PATH,
  billingOn,
  can,
  isPaidPlan,
  offered,
  PLAN_NAMES,
  PLANS_PATH,
  plansOf,
  plansPath,
  plansWith,
  upgradeFor,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { useEntitlements } from '../app/entitlements';
import { defineFeature, type Slots } from '../app/features';
import { Link, type Params } from '../app/router';
import { previews, SHELL, sells } from '../app/shell';
import { ButtonLink, later, Missing, Notice, Page, RowLink } from '../app/ui';
import { admitGame } from './games';
import { AfterGame, BeforeGame } from './offers';
import { plansFromHere, Upgrade } from './upgrade';
import './upgrade.css';

/** Whether to show the way to the actor's plan. */
const manages = (a: Actor) =>
  can(a, 'plan.manage') && (previews() || isPaidPlan(a.plan) || !!a.subscribed);

function PlanLink({ action }: Slots['plan.link']) {
  const { actor, offline } = useSession();
  const e = useEntitlements();
  if (SHELL === 'embed' || offline || !manages(actor)) return null;
  const plan = sells(SHELL) && offered(actor, 'plan.buy') ? upgradeFor(actor, action) : null;
  if (!plan || !e?.tiers.some((t) => t.plan === plan && t.buy))
    return (
      <Link className="text-link" to={plansFromHere()}>
        Manage plan
      </Link>
    );
  return (
    <span className="upgrade">
      <Link className="text-link" to={plansFromHere(plan)}>
        Upgrade to {PLAN_NAMES[plan]}
      </Link>
    </span>
  );
}

function AccountLink() {
  const { actor } = useSession();
  if (!manages(actor)) return null;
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
  const plan = plansWith(plansOf(actor), 'on')[0];
  if (!billingOn(actor) || !previews() || offline || !plan) return null;
  return <Link to={PLANS_PATH}>Zolvery {PLAN_NAMES[plan]}</Link>;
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
        When a plan limits how much you play in a day, we keep that day's count with your account.
        If the limit is on different games, the count includes which games you started. A later
        day's count replaces it, and deleting your account deletes it. Without an account, that list
        stays on your device.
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
      <p>
        If you have AI make daily puzzles for a game of yours, we send your description, the game's
        name and rules, and some of its daily content to OpenRouter, which passes them to an AI
        model provider. We ask for providers that don't collect that data. Your name and email
        aren't included. We keep your five latest requests for each game and delete them with the
        game or your account.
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
  admit: admitGame,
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
    'plan.link': [{ component: PlanLink }],
    'setup.waiting': [{ order: -10, component: BeforeGame }],
    'game.result': [{ order: 150, component: AfterGame }],
    'account.links': [{ order: -10, component: AccountLink }],
    'account.delete': [{ component: Deleting }],
    'home.footer': [{ order: 90, component: Footer }],
    'privacy.section': [{ component: Privacy }],
    'profile.section': [
      {
        order: 90,
        webOnly: 'staff',
        component: ({ profile }) =>
          useModerates() && !profile.guest ? <GiftFor key={profile.id} profile={profile} /> : null,
      },
    ],
  },
});
