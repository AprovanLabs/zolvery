import { useEffect, useState } from 'react';
import {
  BILLING_TERMS,
  BILLING_TERMS_PATH,
  type BillingState,
  billingOn,
  dollars,
  type Entitlement,
  type Gift,
  hasAccount,
  isPaidPlan,
  type Offer,
  offered,
  type PaidPlan,
  PLAN_NAMES,
  type PlanConfig,
  type PretendCheckout,
  planIncludes,
  planRank,
  plansOf,
  plansOnSale,
  plansPath,
  REFUND_DAYS,
  type SetRenewal,
  SOLD,
  type StartCheckout,
  type Subscription,
  signInPath,
} from 'zolvery/platform';
import { leave, nextPath, query } from '../account/parts';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { fullDate, plural } from '../app/format';
import { Link, navigate, type Params } from '../app/router';
import { SHELL, sells } from '../app/shell';
import {
  Button,
  ButtonLink,
  Cards,
  ChoiceRow,
  Detail,
  Icon,
  type IconName,
  Load,
  Page,
  Problem,
  Section,
  Strip,
} from '../app/ui';
import { BACK } from '../play/layout';
import { Reach, useContact } from '../privacy/policy';
import { Agree } from '../terms';
import './billing.css';

const PERKS: Record<
  Entitlement,
  { icon: IconName; title: string; about: (c: PlanConfig, p: PaidPlan) => string }
> = {
  'ai.credits': {
    icon: 'spark',
    title: 'Make games with AI',
    about: ({ limits: l }, p) =>
      `Describe a game and AI builds it for you to play and change. You get ${l.aiCredits[p]} credits a month and can use up to ${l.aiDailyCredits[p]} a day. For now your games are private to you. Adults only.`,
  },
  'archive.full': {
    icon: 'clock',
    title: 'The full archive',
    about: ({ limits: l }) =>
      `Play every past daily puzzle. Free accounts get the latest ${l.archiveDays.free} days.`,
  },
  'game.offline': {
    icon: 'download',
    title: 'Play offline',
    about: () => 'Save games to this device and play without a connection.',
  },
  'table.seek': {
    icon: 'people',
    title: 'Find players',
    about: () => 'Get matched with other players when nobody you know is around.',
  },
  'table.private': {
    icon: 'shield',
    title: 'Private tables',
    about: ({ limits: l }, p) =>
      `Casual tables you open run on Zolvery's server, so no player's device holds hidden cards or roles and other players don't see anyone's IP address. At someone else's table, you can hide your own. Start up to ${l.tableMatches[p]} server-run table matches a day. Free accounts get ${l.tableMatches.free}.`,
  },
};

const PITCH: Record<PaidPlan, string> = {
  pro: 'More to play, and support for games without ads.',
  max: 'Turn your ideas into games you can play.',
};

const price = (o: { cents: number; interval: string }) => `${dollars(o.cents)} a ${o.interval}`;
const named = (plan: PaidPlan) => `Zolvery ${PLAN_NAMES[plan]}`;
const lasts = (g: Gift) => (g.until ? `until ${fullDate(g.until)}` : 'with no end date');

function Perks({ plan }: { plan: PaidPlan }) {
  const { actor } = useSession();
  return (
    <ul className="perks">
      {(Object.keys(PERKS) as Entitlement[])
        .filter((e) => planIncludes(plan, e, plansOf(actor)) && billingOn(actor, e))
        .map((e) => (
          <li key={e}>
            <Icon name={PERKS[e].icon} size={20} />
            <div>
              <b>{PERKS[e].title}</b>
              <p>{PERKS[e].about(plansOf(actor), plan)}</p>
            </div>
          </li>
        ))}
    </ul>
  );
}

const TermsLink = ({ aside }: { aside?: boolean }) =>
  aside ? (
    <a className="text-link" href={BILLING_TERMS_PATH} target="_blank" rel="noopener">
      subscription terms
    </a>
  ) : (
    <Link className="text-link" to={BILLING_TERMS_PATH}>
      Subscription terms
    </Link>
  );

/** Months a yearly offer saves over paying monthly. */
function saving(o: Offer, all: Offer[]) {
  const month = all.find((m) => m.plan === o.plan && m.interval === 'month');
  if (o.interval !== 'year' || !month) return '';
  const free = Math.floor(12 - o.cents / month.cents);
  return free > 0 ? `${plural(free, 'month')} free` : '';
}

function Buy({ offers, next, pretend }: { offers: Offer[]; next: string; pretend?: true }) {
  const { actor, signIn } = useSession();
  const [id, setId] = useState(offers[0].id);
  const [agreed, setAgreed] = useState(false);
  const [gone, setGone] = useState(false);
  const act = useAction();
  const o = offers.find((x) => x.id === id) ?? offers[0];

  // Coming back from checkout with the back button restores this page as it was.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => e.persisted && setGone(false);
    addEventListener('pageshow', shown);
    return () => removeEventListener('pageshow', shown);
  }, []);

  const buy = () => {
    if (!agreed) return act.setError('Tick the box to agree first.');
    act.run(async () => {
      const ask: StartCheckout = { offer: o.id, agree: BILLING_TERMS, next };
      await leave('/billing/checkout', ask);
      setGone(true);
    });
  };

  return (
    <div className="plan-buy">
      {offers.length > 1 ? (
        <Cards
          label="How often to pay"
          value={o.id}
          onChange={(v) => {
            setId(v);
            act.setError(null);
          }}
          options={offers.map((x) => ({
            value: x.id,
            label: price(x),
            about:
              saving(x, offers) || (x.interval === 'month' ? 'Billed monthly' : 'Billed yearly'),
          }))}
        />
      ) : (
        <p className="plan-price">{price(o)}</p>
      )}
      {!hasAccount(actor) ? (
        signIn ? (
          <ButtonLink
            to={signInPath(plansPath(next, SOLD.includes(o.plan) ? {} : { plan: o.plan }))}
          >
            Sign in to get {PLAN_NAMES[o.plan]}
          </ButtonLink>
        ) : (
          <p className="muted">Sign-in isn't available right now.</p>
        )
      ) : !offered(actor, 'plan.buy') ? (
        <p className="muted">You can't subscribe while a moderator hides your account.</p>
      ) : (
        <>
          <p className="plan-fine">
            You pay {price(o)}, plus any tax, and your plan renews automatically every {o.interval}{' '}
            until you cancel. Cancel anytime on this page. Ask within {REFUND_DAYS} days of your
            first payment for a full refund.
          </p>
          <Agree
            on={agreed}
            onChange={(on) => {
              setAgreed(on);
              act.setError(null);
            }}
          >
            I agree to automatic renewal and the <TermsLink aside />.{' '}
            {planIncludes(o.plan, 'ai.credits', plansOf(actor))
              ? "I'm 18 or older."
              : "I'm 18 or older, or have a parent's permission."}
          </Agree>
          <Problem>{act.error}</Problem>
          <Button kind="primary" disabled={act.busy || gone} onClick={buy}>
            {act.busy || gone ? 'Opening checkout…' : 'Continue to payment'}
          </Button>
          <p className="hint plan-under">
            {pretend
              ? 'This is a test server. No money changes hands.'
              : 'Stripe handles payment securely.'}
          </p>
        </>
      )}
    </div>
  );
}

function Help() {
  const c = useContact();
  return c ? (
    <>
      To ask for a refund, <Reach contact={c} />.{' '}
    </>
  ) : null;
}

function Manage({
  sub,
  portal,
  next,
  off,
  changed,
}: {
  sub: Subscription;
  off?: true;
  portal: boolean;
  next: string;
  changed: (s: BillingState) => void;
}) {
  const { actor } = useSession();
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const name = PLAN_NAMES[sub.plan];
  const day = fullDate(sub.until);
  const renew = (renews: boolean) =>
    act.run(async () => {
      changed(await api<BillingState>('/billing/renew', { renews } satisfies SetRenewal));
      setAsking(false);
    });
  const open = () => act.run(() => leave('/billing/portal', { next }));
  const outside = sells(SHELL);

  return (
    <Section title="Subscription">
      {sub.status === 'late' && (
        <p className="problem">
          Your last payment didn't go through.{' '}
          {outside && portal && `Update your payment method to keep ${name}.`}
        </p>
      )}
      {outside && <Detail label="Price">{price(sub)}</Detail>}
      <Detail label={sub.renews ? (sub.status === 'late' ? 'Paid through' : 'Renews') : 'Ends'}>
        {day}
      </Detail>
      {!sub.renews && (
        <p className="muted plan-note">
          {off
            ? "You cancelled and won't be charged again."
            : `You cancelled. You keep ${name} until then and won't be charged again.`}
        </p>
      )}
      <Problem>{act.error}</Problem>
      {asking ? (
        <div className="card plan-ask">
          <h3>Cancel {named(sub.plan)}?</h3>
          <p className="muted">
            {off
              ? `Your subscription ends on ${day} and you won't be charged again.`
              : `You keep ${name} until ${day}. After that your account goes back to the free plan.`}
          </p>
          <div className="actions">
            <Button kind="primary" disabled={act.busy} onClick={() => renew(false)}>
              Cancel subscription
            </Button>
            <Button kind="quiet" disabled={act.busy} onClick={() => setAsking(false)}>
              Keep {name}
            </Button>
          </div>
        </div>
      ) : (
        <div className="actions plan-actions">
          {portal && outside && (
            <Button
              kind={sub.status === 'late' ? 'primary' : 'secondary'}
              disabled={act.busy}
              onClick={open}
            >
              Payment and receipts
            </Button>
          )}
          {sub.renews ? (
            <Button
              kind={portal && outside ? 'quiet' : 'secondary'}
              disabled={act.busy}
              onClick={() => setAsking(true)}
            >
              Cancel subscription
            </Button>
          ) : (
            outside &&
            offered(actor, 'plan.buy') && (
              <Button disabled={act.busy} onClick={() => renew(true)}>
                Resume for {price(sub)}
              </Button>
            )
          )}
        </div>
      )}
      {outside && (
        <p className="hint plan-help">
          <Help />
          <TermsLink />
        </p>
      )}
    </Section>
  );
}

function Shown({
  first,
  next,
  returned,
}: {
  first: BillingState;
  next: string;
  returned: boolean;
}) {
  const session = useSession();
  const [s, set] = useState(first);
  const [waited, setWaited] = useState(false);
  const waiting = returned && !s.subscription;
  const check = useAction();
  const [chosen, choose] = useState<PaidPlan | null>(() => {
    const p = query('plan');
    return isPaidPlan(p) ? p : null;
  });

  useEffect(() => {
    if (!s.off && s.plan !== session.actor.plan) void session.refresh();
  }, [s.plan]);
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const t = setInterval(async () => {
      if (++tries > 5) {
        clearInterval(t);
        return setWaited(true);
      }
      const now = await api<BillingState>('/billing').catch(() => null);
      if (now?.subscription) set(now);
    }, 2000);
    return () => clearInterval(t);
  }, [waiting]);

  const paid = s.plan === 'free' ? null : s.plan;
  const onward = next !== '/' && next !== '/account';

  if (waiting)
    return (
      <div className="plan-head" role="status">
        <h2 className="heading">Confirming your payment</h2>
        <p className="muted">
          {waited
            ? 'This is taking longer than usual. Your plan starts as soon as the payment clears.'
            : 'This usually takes a few seconds.'}
        </p>
        {waited && (
          <div className="actions plan-actions">
            <Button
              disabled={check.busy}
              onClick={() =>
                check.run(async () => set(await api<BillingState>('/billing/confirm', {})))
              }
            >
              Check again
            </Button>
          </div>
        )}
        <Problem>{check.error}</Problem>
      </div>
    );

  if (s.off && s.subscription)
    return (
      <>
        <div className="plan-head">
          <h2 className="heading">Your {named(s.subscription.plan)} subscription</h2>
          <p className="muted">
            Paid plans are switched off for now, so everything is open to you. You can still manage
            or cancel your subscription here.
          </p>
        </div>
        <Manage sub={s.subscription} portal={s.portal} next={next} off changed={set} />
      </>
    );

  if (paid)
    return (
      <>
        {returned && s.subscription && (
          <Strip end={null}>
            <span className="plan-thanks" role="status">
              <Icon name="check" /> Thank you for supporting Zolvery.
            </span>
          </Strip>
        )}
        <div className="plan-head">
          <h2 className="heading">You have {named(paid)}</h2>
          {s.gift && (
            <p className="muted">
              {s.subscription ? `${PLAN_NAMES[s.gift.plan]} is also` : 'It was'} given to you at no
              charge {lasts(s.gift)}.
            </p>
          )}
        </div>
        <Perks plan={paid} />
        {planIncludes(paid, 'ai.credits', plansOf(session.actor)) &&
        (!onward || next.startsWith('/make')) ? (
          <div className="plan-buy">
            <ButtonLink to={onward ? next : '/make'}>Make a game</ButtonLink>
          </div>
        ) : (
          onward && (
            <div className="plan-buy">
              <ButtonLink to={next}>Back to your game</ButtonLink>
            </div>
          )
        )}
        {chosen &&
          sells(SHELL) &&
          s.subscription &&
          planRank(chosen) > planRank(paid) &&
          s.offers.some((o) => o.plan === chosen) && (
            <p className="muted plan-note">
              To switch to {named(chosen)}, cancel {PLAN_NAMES[paid]} and choose{' '}
              {PLAN_NAMES[chosen]} once it ends.
            </p>
          )}
        {s.subscription && (
          <Manage sub={s.subscription} portal={s.portal} next={next} changed={set} />
        )}
      </>
    );

  // A late payment can outlast the grace period.
  if (s.subscription)
    return (
      <>
        <h2 className="heading">Your {PLAN_NAMES[s.subscription.plan]} plan is paused</h2>
        <Manage sub={s.subscription} portal={s.portal} next={next} changed={set} />
      </>
    );

  const plans = plansOnSale(s);
  const plan = chosen && plans.includes(chosen) ? chosen : plans[0];
  if (!sells(SHELL) || !plan)
    return (
      <>
        <div className="plan-head">
          <h2 className="heading">You're on the free plan</h2>
          <p className="muted">
            {sells(SHELL)
              ? "Paid plans aren't on sale yet. Check back soon."
              : "Paid plans can't be bought in this app."}
          </p>
        </div>
        <ButtonLink kind="secondary" to={next}>
          {onward ? 'Back to your game' : 'Keep playing'}
        </ButtonLink>
      </>
    );

  return (
    <>
      {plans.length > 1 && (
        <ChoiceRow
          label="Plan"
          value={plan}
          onChange={choose}
          options={plans.map((p) => ({ value: p, label: PLAN_NAMES[p] }))}
          about={PITCH[plan]}
        />
      )}
      <div className="plan-head">
        <h2 className="heading">{named(plan)}</h2>
        {plans.length === 1 && <p className="muted">{PITCH[plan]}</p>}
      </div>
      <Perks plan={plan} />
      <Buy
        key={plan}
        offers={s.offers.filter((o) => o.plan === plan)}
        next={next}
        pretend={s.pretend}
      />
    </>
  );
}

export function Plans() {
  const { actor } = useSession();
  const [next] = useState(nextPath);
  const [from] = useState(() => (query('done') ? 'done' : query('back') ? 'back' : null));
  const member = hasAccount(actor);
  const state = useLoad(`billing:${actor.id}`, async () => {
    if (!from || !member) return api<BillingState>('/billing');
    const s = await api<BillingState>('/billing/confirm', {}).catch(() =>
      api<BillingState>('/billing'),
    );
    navigate(plansPath(next), true, true);
    return s;
  });
  const back = next === '/' ? BACK : { to: next, label: next === '/account' ? 'Account' : 'Back' };
  return (
    <Page narrow title="Plans" back={back}>
      <main className="column plans">
        <Load of={state}>
          {(s) => (
            <Shown key={actor.id} first={s} next={next} returned={from === 'done' && member} />
          )}
        </Load>
      </main>
    </Page>
  );
}

/** Stands in for the payment page on development servers. */
export function Pretend({ params }: { params: Params }) {
  const at = `/dev/checkout/${encodeURIComponent(params.id)}`;
  const c = useApi<PretendCheckout>(at);
  const act = useAction();
  return (
    <Page narrow title="Test checkout" back={{ to: plansPath(), label: 'Plans' }}>
      <main className="column plans">
        <Load of={c}>
          {({ offer, back }) => (
            <>
              <div className="plan-head">
                <h2 className="heading">Test checkout</h2>
                <p className="muted">This stands in for the payment page. Nothing is charged.</p>
              </div>
              <Detail label="Plan">{named(offer.plan)}</Detail>
              <Detail label="Price">{price(offer)}</Detail>
              <div className="plan-buy">
                <Problem>{act.error}</Problem>
                <Button kind="primary" disabled={act.busy} onClick={() => act.run(() => leave(at))}>
                  Pay {dollars(offer.cents)}
                </Button>
                <ButtonLink kind="quiet" to={back}>
                  Go back
                </ButtonLink>
              </div>
            </>
          )}
        </Load>
      </main>
    </Page>
  );
}
