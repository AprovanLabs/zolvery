import { useState } from 'react';
import { type Account, can, profilePath } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { useApi, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, Detail, Load, Problem, RowLink, Section } from '../app/ui';
import { Reach, useContact } from '../privacy/policy';
import { date, Identity, leave, NameForm, query, Shell, SignInFirst } from './parts';

const ERRORS: Record<string, string> = {
  mismatch: 'You signed in with a different email, so nothing was deleted.',
  cancelled: "You didn't finish signing in, so nothing was deleted.",
  busy: 'The server is busy, so nothing was deleted. Try again in a moment.',
  undeleted: "We couldn't delete your account. Nothing was removed. Try again.",
};

export function Settings() {
  const { actor } = useSession();
  return <Shell>{actor.id ? <Loaded /> : <SignedOut />}</Shell>;
}

/** Google Play links here for account deletion, so the way is spelled out before sign-in. */
function SignedOut() {
  const contact = useContact();
  return (
    <div className="acct-out">
      <SignInFirst title="Your account">Sign in to manage your account.</SignInFirst>
      <Section title="Delete your Zolvery account">
        <div className="prose">
          <ol>
            <li>Sign in with the email address you use for Zolvery.</li>
            <li>
              Choose <strong>Delete account</strong> on this page.
            </li>
            <li>
              Choose <strong>Delete permanently</strong> and sign in again if asked.
            </li>
          </ol>
          <p>
            This permanently removes your profile, email, matches, results, votes, reports, blocks,
            and the games you made. <Link to="/privacy">Privacy</Link> explains what remains.
          </p>
          {contact && (
            <p>
              If you can't sign in, <Reach contact={contact} /> to ask for deletion.
            </p>
          )}
        </div>
      </Section>
    </div>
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
          <p className="problem">
            A moderator hid your account. Other players can't see your profile or results, and
            ranked and online play are off. You can still practice.
          </p>
        ) : (
          <NameForm initial={account.name} action="Save name" done="Saved" />
        )}
      </Section>

      <Section title="Account">
        <Detail label="Email">{account.email}</Detail>
        <div className="acct-links">
          <RowLink to={profilePath(account.id)}>View public profile</RowLink>
          {can(actor, 'moderate') && <RowLink to="/account/makers">Makers and invites</RowLink>}
          <Slot name="account.links" props={{}} />
        </div>
      </Section>

      <Slot name="account.section" props={{}} />

      <Section title="Manage">
        <div className="actions">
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
          <div className="card card acct-card">
            <h3>Delete your account?</h3>
            <p className="muted">
              This permanently removes your profile and results. You may be asked to sign in once
              more to confirm.
            </p>
            <Problem>{del.error}</Problem>
            <div className="actions">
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
