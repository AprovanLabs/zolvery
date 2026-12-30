import { useState } from 'react';
import { type Account, can, profilePath } from 'zolvery/platform';
import { useApi, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, Load, Section } from '../app/ui';
import {
  date,
  Identity,
  leave,
  NameForm,
  Problem,
  query,
  Shell,
  SignInFirst,
  useAction,
} from './parts';

const ERRORS: Record<string, string> = {
  mismatch: 'You signed in with a different email, so nothing was deleted.',
  cancelled: "You didn't finish signing in, so nothing was deleted.",
  busy: 'The server is busy, so nothing was deleted. Try again in a moment.',
  undeleted: "We couldn't delete your account. Nothing was removed. Try again.",
};

export function Settings() {
  const { actor } = useSession();
  return (
    <Shell>
      {actor.id ? (
        <Loaded />
      ) : (
        <SignInFirst title="Your account">Sign in to manage your account.</SignInFirst>
      )}
    </Shell>
  );
}

function Loaded() {
  const account = useApi<Account>('/account');
  return <Load of={account}>{(a) => <Details account={a} />}</Load>;
}

function Details({ account }: { account: Account }) {
  const { actor } = useSession();
  const out = useAction();
  const del = useAction();
  const [confirming, setConfirming] = useState(false);
  const code = query('error');
  const returned = code
    ? Object.hasOwn(ERRORS, code)
      ? ERRORS[code]
      : "We couldn't confirm it's you, so nothing was deleted. Try again."
    : null;
  const roles = [actor.moderator && 'Moderator', actor.maker && 'Maker'].filter(Boolean);

  return (
    <>
      <Problem>{returned}</Problem>
      <Identity name={actor.name}>
        {[...roles, `Joined ${date(account.joined)}`].join(' · ')}
      </Identity>

      <Section title="Profile">
        {actor.hidden ? (
          <p className="acct-problem">
            A moderator hid your account. Other players can't see your profile or results, and
            ranked and online play are off. You can still practice.
          </p>
        ) : (
          <NameForm initial={account.name} action="Save name" done="Saved" />
        )}
      </Section>

      <Section title="Account">
        <div className="kv">
          Email <b>{account.email}</b>
        </div>
        <div className="acct-links">
          <Link to={profilePath(account.id)} className="acct-link">
            View public profile <span aria-hidden="true">›</span>
          </Link>
          <Slot name="account.links" props={{}} />
          {can(actor, 'moderate') && (
            <Link to="/account/makers" className="acct-link">
              Makers and invites <span aria-hidden="true">›</span>
            </Link>
          )}
        </div>
      </Section>

      <Slot name="account.section" props={{}} />

      <Section title="Manage">
        <div className="acct-actions">
          <Button disabled={out.busy} onClick={() => out.run(() => leave('/auth/signout'))}>
            Sign out
          </Button>
          {!confirming && (
            <Button kind="quiet" onClick={() => setConfirming(true)}>
              Delete account
            </Button>
          )}
        </div>
        <Problem>{out.error}</Problem>
        {confirming && (
          <div className="acct-card">
            <h3>Delete your account?</h3>
            <p>
              This permanently removes your profile and results. You may be asked to sign in once
              more to confirm.
            </p>
            <Problem>{del.error}</Problem>
            <div className="acct-actions">
              <Button
                kind="primary"
                disabled={del.busy}
                onClick={() => del.run(() => leave('/account/delete'))}
              >
                Delete permanently
              </Button>
              <Button kind="quiet" onClick={() => setConfirming(false)}>
                Keep account
              </Button>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}
