// The one way the app offers a plan that gives more of something.
import { useEffect } from 'react';
import {
  type Allowance,
  isAllowance,
  isEntitlement,
  leftWords,
  moreWithPlan,
  type PaidPlan,
  PLAN_NAMES,
  plansPath,
  upgradeOffer,
  usedUpWords,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { entitlements, offersUpgrade, renewEntitlements, useUsage } from '../app/entitlements';
import type { Slots } from '../app/features';
import { number } from '../app/format';
import { Link } from '../app/router';
import { previews, SHELL } from '../app/shell';
import { Button, ButtonLink, Dialog, Icon, Meter, Notice, WayOut } from '../app/ui';

/** The plans page, returning here afterward. */
export const plansFromHere = (plan?: PaidPlan) =>
  plansPath(location.pathname + location.search, plan ? { plan } : {});

const See = ({ plan }: { plan: PaidPlan }) => (
  <Link className="text-link" to={plansFromHere(plan)}>
    See {PLAN_NAMES[plan]}
  </Link>
);

function Left({
  action,
  usage,
  within = Infinity,
  optional,
  otherwise = null,
}: Slots['upgrade'] & { action: Allowance }) {
  const { actor, offline } = useSession();
  const known = useUsage(action);
  const given = !!usage;
  useEffect(() => {
    if (!given) void renewEntitlements();
  }, [given]);
  const u = usage ?? known;
  if (!u) return otherwise;
  const left = Math.max(0, u.most - u.used);
  if (left > within) return otherwise;
  const o = upgradeOffer(actor, action);
  const offers =
    !!o.plan &&
    !offline &&
    previews() &&
    (!optional || offersUpgrade(actor, action, optional === true ? action : optional));
  if (optional && !offers) return otherwise;
  return (
    <div className="upgrade upgrade-meter">
      <p>
        <span>{leftWords(action, left, u.most)}</span>
        <small>
          {number.format(u.used)} of {number.format(u.most)}
        </small>
      </p>
      <Meter value={u.used} max={u.most} />
      {offers && (
        <p className="upgrade-more">
          {o.note} <See plan={o.plan!} />
        </p>
      )}
    </div>
  );
}

export function Upgrade(props: Slots['upgrade']) {
  const { action, as = 'line', optional, note, onClose, otherwise = null } = props;
  const { actor, offline } = useSession();
  if (SHELL === 'embed' || !isEntitlement(action)) return otherwise;
  if (as === 'meter') return isAllowance(action) ? <Left {...props} action={action} /> : otherwise;
  if (!moreWithPlan(actor, action)) return otherwise;
  if (optional && (offline || !offersUpgrade(actor, action, optional === true ? action : optional)))
    return otherwise;
  const o = upgradeOffer(actor, action);
  const plan = previews() && !offline ? o.plan : null;
  const words = (o.custom ? undefined : note) ?? o.note;

  if (as === 'card')
    return plan ? (
      <div className="upgrade upgrade-card">
        <Icon name={o.icon} size={17} />
        <p>
          <b>{o.title}</b>
          <span>{words}</span>
        </p>
        <See plan={plan} />
      </div>
    ) : (
      otherwise
    );

  const go = plan && <ButtonLink to={plansFromHere(plan)}>See {PLAN_NAMES[plan]}</ButtonLink>;
  if (as === 'dialog') {
    const close = onClose ?? (() => {});
    const u = isAllowance(o.what) ? entitlements()?.usage[o.what] : undefined;
    const lead =
      isAllowance(o.what) && u && u.used >= u.most ? usedUpWords(o.what, u.most) : o.about;
    return (
      <Dialog title={o.title} onClose={close}>
        <p className="ask-says">
          {lead} {words}
        </p>
        <div className="actions ask-actions">
          <Button onClick={close}>Not now</Button>
          {go}
        </div>
      </Dialog>
    );
  }
  if (as === 'page')
    return (
      <Notice title={o.title} action={go || <WayOut />} more={words}>
        {o.about}
      </Notice>
    );
  return (
    <>
      {as === 'after' && ' '}
      <span className="upgrade">
        {words}
        {plan && (
          <>
            {' '}
            <See plan={plan} />
          </>
        )}
      </span>
    </>
  );
}
