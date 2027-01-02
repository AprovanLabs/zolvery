import type { ComponentType } from 'react';
import {
  type Actor,
  BILLING_TERMS_PATH,
  type BillingState,
  billingOn,
  can,
  isAllowance,
  isPaidPlan,
  needsPlan,
  offered,
  type PaidPlan,
  type Perk,
  PLAN_NAMES,
  PLANS_PATH,
  plansOf,
  plansOnSale,
  plansPath,
  upgradeFor,
  upgradeLimit,
  upgradeName,
} from 'zolvery/platform';
import { api, shared, useLoad, useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { Link, type Params } from '../app/router';
import { previews, SHELL, sells } from '../app/shell';
import { ButtonLink, Icon, later, Missing, Notice, Page, RowLink } from '../app/ui';
import { admitGame } from './games';
import { AfterGame, BeforeGame } from './offers';
import './upgrade.css';

const counted = (n: number | null, what: string) =>
  n === null ? `you can play as many ${what} as you like.` : `you get ${n} ${what} a day.`;

const NOTES: Record<Perk, (plan: string, n: number | null) => string> = {
  'archive.full': (p) => `Earlier days come with ${p}.`,
  'game.offline': (p) => `Offline play comes with ${p}.`,
  'table.seek': (p) => `Finding players comes with ${p}.`,
  'table.private': (p) => `Private tables come with ${p}.`,
  'ai.credits': (p) => `Making games with AI comes with ${p}.`,
  dailyGames: (p, n) => `With ${p}, ${counted(n, 'games')}`,
  tableMatches: (p, n) => `With ${p}, ${counted(n, 'table games')}`,
  serverMatches: (p, n) => `With ${p}, ${counted(n, 'ranked games and replays')}`,
};

/** The plans page, returning here afterward. */
const plansFromHere = (plan?: PaidPlan) =>
  plansPath(location.pathname + location.search, plan ? { plan } : {});

function Upgrade({ action, note, at, card, otherwise = null }: Slots['upgrade']) {
  const { actor, offline } = useSession();
  if (SHELL === 'embed') return otherwise;
  if (at && !plansOf(actor).upsells[at]) return otherwise;
  const plan = upgradeFor(actor, action);
  const counts = isAllowance(action);
  if (counts ? !plan || actor.hidden : !needsPlan(actor, action)) return otherwise;
  // Where nothing is on offer, only what stands in the way is explained.
  if (!plan && (at || card)) return otherwise;
  const words =
    note ??
    NOTES[action](upgradeName(actor, action), counts ? upgradeLimit(actor, action, action) : null);
  const link = plan && previews() && !offline && (
    <Link className="text-link" to={plansFromHere(plan)}>
      See {PLAN_NAMES[plan]}
    </Link>
  );
  if (card)
    return link ? (
      <div className="upgrade upgrade-card">
        <Icon name={action === 'archive.full' ? 'lock' : 'spark'} size={17} />
        <p>
          <b>{card}</b>
          <span>{words}</span>
        </p>
        {link}
      </div>
    ) : (
      otherwise
    );
  return (
    <span className="upgrade">
      {words}
      {link && <> {link}</>}
    </span>
  );
}

/** Whether to show the way to the actor's plan. */
const manages = (a: Actor) =>
  can(a, 'plan.manage') && (previews() || isPaidPlan(a.plan) || !!a.subscribed);

const billing = shared((_key: string) => api<BillingState>('/billing'));

const ManageLink = () => (
  <Link className="text-link" to={plansFromHere()}>
    Manage plan
  </Link>
);

function BuyLink({ action }: Slots['plan.link']) {
  const { actor } = useSession();
  const state = useLoad(`billing:${actor.id}`, () => billing.get(actor.id!));
  if (state.status === 'loading') return null;
  const plans = state.status === 'ready' ? plansOnSale(state.data) : [];
  const plan = upgradeFor(actor, action);
  const sold = plan && plans.includes(plan) ? plan : null;
  if (!sold) return <ManageLink />;
  return (
    <span className="upgrade">
      <Link className="text-link" to={plansFromHere(sold)}>
        Upgrade to {PLAN_NAMES[sold]}
      </Link>
    </span>
  );
}

function PlanLink({ action }: Slots['plan.link']) {
  const { actor, offline } = useSession();
  if (SHELL === 'embed' || offline || !manages(actor)) return null;
  // Only a free account can buy a plan, so others needn't ask what is on sale.
  return sells(SHELL) && actor.plan === 'free' && offered(actor, 'plan.buy') ? (
    <BuyLink action={action} />
  ) : (
    <ManageLink />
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
  const plan = plansOf(actor).shown[0];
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
