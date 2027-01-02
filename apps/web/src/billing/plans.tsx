import { type ReactNode, useEffect, useState } from 'react';
import {
  ALLOWANCES,
  BILLING_TERMS,
  BILLING_TERMS_PATH,
  type BillingState,
  dollars,
  ENTITLEMENT_IDS,
  type Gift,
  grantedBy,
  hasAccount,
  type Interval,
  isPaidPlan,
  OFFERS,
  type Offer,
  offered,
  type PaidPlan,
  PLAN_NAMES,
  PLANS,
  type Plan,
  type PlanConfig,
  type PretendCheckout,
  planIncludes,
  planRank,
  plansOf,
  plansOnSale,
  plansPath,
  plansWith,
  REFUND_DAYS,
  type SetRenewal,
  type StartCheckout,
  type Subscription,
  signInPath,
  specOf,
  usageWords,
} from 'zolvery/platform';
import { leave, nextPath, query } from '../account/parts';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { renewEntitlements, useEntitlements } from '../app/entitlements';
import { fullDate, number, plural } from '../app/format';
import { Link, navigate, type Params } from '../app/router';
import { previews, SHELL, sells } from '../app/shell';
import {
  Button,
  ButtonLink,
  Cards,
  Detail,
  Dialog,
  Icon,
  Load,
  Logo,
  Meter,
  Page,
  Problem,
  Section,
  Strip,
  Tabs,
} from '../app/ui';
import { BACK } from '../play/layout';
import { Reach, useContact } from '../privacy/policy';
import { Agree } from '../terms';
import { added, type Cell, listed, over, type PerkRow, perkRows } from './perks';
import './billing.css';

const price = (o: { cents: number; interval: string }) => `${dollars(o.cents)} a ${o.interval}`;
const named = (plan: PaidPlan) => `Zolvery ${PLAN_NAMES[plan]}`;
const lasts = (g: Gift) => (g.until ? `until ${fullDate(g.until)}` : 'with no end date');

function usePerks(c: PlanConfig, plans: readonly Plan[]) {
  const { actor } = useSession();
  return perkRows(c, actor, plans);
}

/** What the player has used of the allowances their plan counts. */
function Used({ c }: { c: PlanConfig }) {
  const e = useEntitlements();
  useEffect(() => void renewEntitlements(), []);
  // Quiet bounds show once half of them is used.
  const rows = ALLOWANCES.filter((a) => {
    const u = e?.usage[a];
    return u && listed(c, a) && (!specOf(a).quiet || u.used * 2 >= u.most);
  });
  if (!e || !rows.length) return null;
  return (
    <section className="plan-use" aria-label="Your usage">
      <h2>Your usage</h2>
      <ul>
        {rows.map((a) => {
          const { used, most } = e.usage[a]!;
          return (
            <li key={a}>
              <span>{usageWords(a)}</span>
              <small>
                {number.format(used)} of {number.format(most)}
              </small>
              <Meter value={used} max={most} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Perks({ plan, c }: { plan: PaidPlan; c: PlanConfig }) {
  const rows = added(c, usePerks(c, ['free', plan]), plan);
  if (!rows.length) return null;
  return (
    <ul className="perks">
      {rows.map((r) => (
        <li key={r.id}>
          <Icon name={r.icon} size={20} />
          <div>
            <b>{r.title(plan)}</b>
            <p>{r.about(plan)}</p>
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
function saving(o: Offer, all: readonly Offer[]) {
  const month = all.find((m) => m.plan === o.plan && m.interval === 'month');
  if (o.interval !== 'year' || !month) return '';
  const free = Math.floor(12 - o.cents / month.cents);
  return free > 0 ? `${plural(free, 'month')} free` : '';
}

function Buy({
  offers,
  first,
  next,
  pretend,
  c,
}: {
  offers: Offer[];
  first: Offer;
  next: string;
  pretend?: true;
  c: PlanConfig;
}) {
  const { actor } = useSession();
  const [id, setId] = useState(first.id);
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
    <div className="plan-buy plan-checkout">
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
      {!offered(actor, 'plan.buy') ? (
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
            {ENTITLEMENT_IDS.some((e) => specOf(e).adults && planIncludes(o.plan, e, c))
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

function Mark({ v }: { v: Cell }) {
  if (typeof v === 'string') return v;
  return v ? (
    <>
      <Icon name="check" size={16} />
      <span className="sr-only">Included</span>
    </>
  ) : (
    <>
      <span className="plan-none" aria-hidden="true" />
      <span className="sr-only">Not included</span>
    </>
  );
}

function Compare({ rows, plans, lead }: { rows: PerkRow[]; plans: Plan[]; lead?: Plan }) {
  return (
    <section className="plan-part">
      <h2>Compare plans</h2>
      <table className="plan-table">
        <thead>
          <tr>
            <td />
            {plans.map((p) => (
              <th key={p} scope="col" data-lead={p === lead || undefined}>
                {PLAN_NAMES[p]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">
                <span>
                  <Icon name={r.icon} size={16} />
                  {r.label}
                </span>
              </th>
              {plans.map((p) => (
                <td key={p} data-lead={p === lead || undefined}>
                  <Mark v={r.cell(p)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Answers({ c, rows, plans }: { c: PlanConfig; rows: PerkRow[]; plans: Plan[] }) {
  const has = (id: PerkRow['id']) => rows.some((r) => r.id === id);
  const ai = plans.find((p) => planIncludes(p, 'ai.credits', c));
  const qa: [string, ReactNode][] = [
    [
      'Do I have to pay to play?',
      'No. The free plan has no time limit and no ads. Paid plans help cover what it costs to run Zolvery.',
    ],
    [
      'Can I cancel anytime?',
      'Yes, on this page. You keep your plan until the end of the time you paid for.',
    ],
    [
      'What if I change my mind?',
      <>
        Ask within {REFUND_DAYS} days of your first payment and we'll refund it in full. <Help />
      </>,
    ],
  ];
  if (has('games.daily'))
    qa.push([
      'What counts toward the daily limit?',
      `Each different game you start counts once. Replaying a game is free, and so is playing online with friends.${c.dailiesCount ? '' : " Today's daily puzzles don't count."} The count starts over each day.`,
    ]);
  if (ai && has('ai.credits'))
    qa.push([
      'How do AI credits work?',
      `Each request uses credits for the work it took. ${
        plans.some((p) => p !== ai && planIncludes(p, 'ai.credits', c))
          ? `With ${PLAN_NAMES[ai]}, you`
          : 'You'
      } get ${number.format(grantedBy(c, ai, 'ai.credits')!)} a month and can use up to ${number.format(grantedBy(c, ai, 'ai.daily')!)} a day. Unused credits don't carry over, and we never charge for more. For now the games you make are private to you.`,
    ]);
  return (
    <section className="plan-part plan-answers">
      <h2>Questions</h2>
      {qa.map(([q, a]) => (
        <details key={q}>
          <summary>
            {q}
            <Icon name="down" size={16} />
          </summary>
          <p>{a}</p>
        </details>
      ))}
      <p className="hint">
        <TermsLink />
      </p>
    </section>
  );
}

const offerAt = (all: readonly Offer[], plan: Plan, every: Interval) =>
  all.find((o) => o.plan === plan && o.interval === every) ?? all.find((o) => o.plan === plan);

function Price({ o, all }: { o?: Offer; all: readonly Offer[] }) {
  if (!o)
    return (
      <div className="tier-price">
        <p>
          <b>$0</b>
        </p>
        <small>No card needed</small>
      </div>
    );
  const saved = saving(o, all);
  return (
    <div className="tier-price">
      <p>
        <b>{dollars(o.cents)}</b> <span>a {o.interval}</span>
      </p>
      <small>
        {o.interval === 'year'
          ? `${dollars(Math.round(o.cents / 12))} a month${saved ? `, ${saved}` : ''}`
          : 'Billed monthly'}
      </small>
    </div>
  );
}

function Shop({
  s,
  c,
  sale,
  chosen,
  next,
  onward,
}: {
  s: BillingState;
  c: PlanConfig;
  sale: PaidPlan[];
  chosen: PaidPlan | null;
  next: string;
  onward: boolean;
}) {
  const { actor, signIn } = useSession();
  const soon = plansWith(c, 'soon').filter((p) => !sale.includes(p));
  const plans = PLANS.filter((p) => p === 'free' || sale.includes(p) || soon.includes(p));
  const rows = usePerks(c, plans);
  const offers = [...s.offers, ...OFFERS.filter((o) => soon.includes(o.plan))];
  const lead =
    chosen && sale.includes(chosen)
      ? chosen
      : (c.featured && sale.includes(c.featured) && c.featured) || sale[0];
  const [every, setEvery] = useState<Interval>('month');
  const [buying, setBuying] = useState<PaidPlan | null>(null);
  const both = (['month', 'year'] as const).every((i) => s.offers.some((o) => o.interval === i));
  const yearly = s.offers.find((o) => o.interval === 'year' && o.plan === lead);
  const saved = yearly ? saving(yearly, s.offers) : '';
  const back = onward ? 'Back to your game' : 'Keep playing';

  const action = (p: Plan, o?: Offer) => {
    const kind = p === lead ? 'primary' : 'secondary';
    if (p === 'free')
      return (
        <ButtonLink kind="secondary" to={next}>
          {back}
        </ButtonLink>
      );
    if (!sale.includes(p)) return <Button disabled>Coming soon</Button>;
    if (!sells(SHELL)) return <Button disabled>Preview only</Button>;
    if (!hasAccount(actor))
      return signIn ? (
        <ButtonLink
          kind={kind}
          to={signInPath(
            plansPath(next, p === (c.featured ?? sale[0]) && !chosen ? {} : { plan: p }),
          )}
        >
          Sign in to get {PLAN_NAMES[p]}
        </ButtonLink>
      ) : (
        <p className="muted">Sign-in isn't available right now.</p>
      );
    return (
      o && (
        <Button kind={kind} aria-haspopup="dialog" onClick={() => setBuying(p)}>
          Get {PLAN_NAMES[p]}
        </Button>
      )
    );
  };

  return (
    <>
      <header className="plan-hero">
        <Logo size={44} />
        <h2>Get more out of Zolvery</h2>
        <p>
          {grantedBy(c, 'free', 'games.daily') === null
            ? 'Play free for as long as you like.'
            : 'Play free every day.'}{' '}
          Upgrade when you want more.
        </p>
        {both && (
          <div className="plan-every">
            <Tabs
              label="Billing period"
              segmented
              value={every}
              onChange={setEvery}
              tabs={[
                { id: 'month', label: 'Monthly' },
                { id: 'year', label: saved ? `Yearly, ${saved}` : 'Yearly' },
              ]}
            />
          </div>
        )}
      </header>
      <div className="tiers" data-count={plans.length}>
        {plans.map((p, i) => {
          const below = plans[i - 1] ?? 'free';
          const o = offerAt(offers, p, every);
          const later = p !== 'free' && !sale.includes(p);
          const mine = added(c, rows, p, below);
          return (
            <section
              key={p}
              className="tier"
              aria-label={p === 'free' ? 'Free' : named(p)}
              data-lead={p === lead || undefined}
              data-later={later || undefined}
              data-free={p === 'free' || undefined}
            >
              <div className="tier-head">
                <h3>{p === 'free' ? 'Free' : named(p)}</h3>
                {p === 'free' && <span className="tier-tag">Your plan</span>}
                {p === lead && sale.length + soon.length > 1 && (
                  <span className="tier-tag">Recommended</span>
                )}
              </div>
              <p className="tier-pitch">{c.tiers[p].pitch}</p>
              <Price o={o} all={offers} />
              <div className="tier-act">{action(p, o)}</div>
              <p className="tier-over">{p === 'free' ? 'Includes' : over(below)}</p>
              <ul>
                {p === 'free'
                  ? rows
                      .filter((r) => r.free)
                      .map((r) => (
                        <li key={r.id}>
                          <Icon name="check" size={16} />
                          <span>{r.free}</span>
                        </li>
                      ))
                  : mine.map((r) => (
                      <li key={r.id}>
                        <Icon name={r.icon} size={16} />
                        <span>
                          <b>{r.title(p, below)}</b>
                          <small>{r.about(p, below)}</small>
                        </span>
                      </li>
                    ))}
              </ul>
            </section>
          );
        })}
      </div>
      <ul className="plan-promises">
        <li>
          <Icon name="check" size={15} /> Cancel anytime
        </li>
        <li>
          <Icon name="undo" size={15} /> Full refund within {REFUND_DAYS} days
        </li>
        <li>
          <Icon name="block" size={15} /> No ads on any plan
        </li>
      </ul>
      <Used c={c} />
      <Compare rows={rows} plans={plans} lead={lead} />
      <Answers c={c} rows={rows} plans={plans} />
      {buying && (
        <Dialog title={`Get ${named(buying)}`} onClose={() => setBuying(null)}>
          <Buy
            offers={s.offers.filter((o) => o.plan === buying)}
            first={offerAt(s.offers, buying, every)!}
            next={next}
            pretend={s.pretend}
            c={c}
          />
        </Dialog>
      )}
    </>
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
  const [chosen] = useState<PaidPlan | null>(() => {
    const p = query('plan');
    return isPaidPlan(p) ? p : null;
  });
  const c = plansOf(session.actor);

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

  const inner = () => {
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
              Paid plans are switched off for now, so everything is open to you. You can still
              manage or cancel your subscription here.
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
                {s.subscription ? `${PLAN_NAMES[s.gift.plan]} is also` : 'It was'} given to you at
                no charge {lasts(s.gift)}.
              </p>
            )}
          </div>
          <Perks plan={paid} c={c} />
          {planIncludes(paid, 'ai.credits', c) && (!onward || next.startsWith('/make')) ? (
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
          {s.plan === session.actor.plan && <Used c={c} />}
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
    if (previews() && plans.length)
      return (
        <main className="plan-shop" data-replay="show">
          <Shop s={s} c={c} sale={plans} chosen={chosen} next={next} onward={onward} />
        </main>
      );
    return (
      <>
        <div className="plan-head">
          <h2 className="heading">You're on the free plan</h2>
          <p className="muted">
            {previews()
              ? "Paid plans aren't on sale yet. Check back soon."
              : "Paid plans can't be bought in this app."}
          </p>
        </div>
        <Used c={c} />
        <ButtonLink kind="secondary" to={next}>
          {onward ? 'Back to your game' : 'Keep playing'}
        </ButtonLink>
      </>
    );
  };
  const out = inner();
  return out.type === 'main' ? out : <main className="column plans">{out}</main>;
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
    <Page title="Plans" back={back}>
      <Load of={state}>
        {(s) => <Shown key={actor.id} first={s} next={next} returned={from === 'done' && member} />}
      </Load>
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
