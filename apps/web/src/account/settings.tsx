import { useEffect, useRef, useState } from 'react';
import {
  type Account,
  can,
  GUEST_ACTIVE_DAYS,
  GUEST_DAYS,
  GUEST_MAX_DAYS,
  profilePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { useApi, useSession } from '../app/api';
import { host } from '../app/host';
import { Slot } from '../app/registry';
import { Link, useSearch } from '../app/router';
import { admits, PLATFORM } from '../app/shell';
import { Button, Detail, Load, Problem, RowLink, Section } from '../app/ui';
import { CreateAccount } from '../guest';
import { Reach, useContact } from '../privacy/policy';
import { date, Identity, leave, NameForm, query, Shell, SignInFirst } from './parts';

const ERRORS: Record<string, string> = {
  mismatch: 'You signed in with a different email, so nothing was deleted.',
  unlinked:
    "We couldn't connect that sign-in, so nothing was deleted. Sign in the way you did before.",
  cancelled: "You didn't finish signing in, so nothing was deleted.",
  busy: 'Zolvery is busy, so nothing was deleted. Try again in a moment.',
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
            This permanently removes your profile and profile picture, email, matches, results,
            votes, ratings, favorites, reports, feedback, blocks, notification settings, and the
            games you made. <Link to="/privacy">Privacy</Link> explains what remains.
          </p>
          <p>
            {!host.surface &&
              'Playing as a guest? Open the menu under your initial and choose Your games and data. '}
            Guest data is also deleted on its own after {GUEST_DAYS} days, or {GUEST_ACTIVE_DAYS}{' '}
            days after your last move and at most {GUEST_MAX_DAYS} days in all.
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
  const { actor, signIn } = useSession();
  const guest = actor.guest;
  const out = useAction();
  const del = useAction();
  const asked = new URLSearchParams(useSearch()).get('delete') === '1';
  const [confirming, setConfirming] = useState(asked);
  const confirm = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asked) setConfirming(true);
  }, [asked]);
  useEffect(() => {
    if (!asked || !confirming) return;
    // Sections above load late and push this down.
    const show = () => confirm.current?.scrollIntoView({ block: 'center' });
    show();
    const t = setTimeout(show, 600);
    return () => clearTimeout(t);
  }, [asked, confirming]);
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
      <Identity name={actor.name} player={guest ? undefined : account.id}>
        {guest
          ? `Guest until ${date(guest.until, true)}`
          : [...roles, `Joined ${date(account.joined)}`].join(' · ')}
      </Identity>

      {guest && (
        <div className="card acct-guest">
          {actor.hidden ? (
            <p>A moderator removed you from online tables. You can still play on your own.</p>
          ) : (
            <>
              <h3>You're playing as a guest</h3>
              <p className="muted">
                Your name and results stay on this {PLATFORM ? 'device' : 'browser'} until{' '}
                {date(guest.until, true)}. Playing moves that to {GUEST_ACTIVE_DAYS} days after your
                last move, up to {GUEST_MAX_DAYS} days in all. A free account keeps them for good
                and lets you host live games and play ranked.
              </p>
            </>
          )}
          {signIn && (
            <div className="actions">
              <CreateAccount />
            </div>
          )}
        </div>
      )}

      {!guest && (
        <Section title="Profile">
          <Slot name="account.profile" props={{}} />
          {actor.hidden ? (
            <p className="problem">
              A moderator hid your account. Other players can't see your profile or results, and
              ranked and online play are off. You can still practice.
            </p>
          ) : (
            <NameForm initial={account.name} action="Save name" done="Saved" />
          )}
        </Section>
      )}

      {guest && <Slot name="account.section" props={{}} />}

      <Section title={guest ? 'About' : 'Account'}>
        {!guest && <Detail label="Email">{account.email}</Detail>}
        <div className="acct-links">
          {!guest && <RowLink to={profilePath(account.id)}>View public profile</RowLink>}
          {can(actor, 'moderate') && admits('staff', actor) && (
            <RowLink to="/account/makers">Makers and invites</RowLink>
          )}
          <Slot name="account.links" props={{}} />
        </div>
      </Section>

      {!guest && <Slot name="account.section" props={{}} />}

      <Section title="Manage">
        <div className="actions">
          {!guest && (
            <Button disabled={out.busy} onClick={() => out.run(() => leave('/auth/signout'))}>
              Sign out
            </Button>
          )}
          {!confirming && (
            <Button kind={guest ? 'secondary' : 'quiet'} onClick={() => setConfirming(true)}>
              {guest ? 'Delete guest data' : 'Delete account'}
            </Button>
          )}
        </div>
        <Problem>{out.error}</Problem>
        {confirming && (
          <div className="card card acct-card" ref={confirm}>
            <h3>{guest ? 'Delete your guest data?' : 'Delete your account?'}</h3>
            <p className="muted">
              {guest
                ? 'This permanently removes your name and results and ends any game you have in progress.'
                : 'This permanently removes your profile, profile picture, and results. You may be asked to sign in once more to confirm.'}
            </p>
            {!guest && <Slot name="account.delete" props={{}} />}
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
                {guest ? 'Keep playing' : 'Keep account'}
              </Button>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}
