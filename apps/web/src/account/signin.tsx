import { useEffect, useState } from 'react';
import {
  type Account,
  authPath,
  hasAccount,
  isSignInProvider,
  LEAVING,
  providerNames,
  SIGN_IN_PROVIDERS,
} from 'zolvery/platform';
import { useApi, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link, navigate } from '../app/router';
import { Button, ButtonLink, Load, Notice } from '../app/ui';
import { Suspended } from '../consent';
import { AgreeToTerms, acceptTerms } from '../terms';
import { NameForm, nextPath, query, Shell, SignInFirst } from './parts';

const ERRORS: Record<string, string> = {
  expired: 'That sign-in took too long or was opened in another tab. Try again.',
  cancelled: "Sign-in didn't finish. Try again when you're ready.",
  unverified: 'Verify your email address, then sign in again.',
  unlinked:
    "That email already has an account we couldn't connect. Sign in the way you did before.",
  mismatch: 'You confirmed with a different account. Try again with the one you use for Zolvery.',
  busy: 'Lots of people are signing in. Try again in a moment.',
  failed: "We couldn't sign you in. Try again.",
  kept: "That account isn't suspended, so nothing was deleted.",
  undeleted: "We couldn't delete that account. Try again in a moment.",
  settled: 'That email has no unfinished deletion. Nothing was removed.',
};

const DONE: Record<string, string> = {
  deleted: 'Your profile and results are gone.',
  guest: 'Your guest name and results are gone.',
  partial:
    'Your profile and results are gone, but our sign-in service still has your email. Sign in once more with the same email to remove it.',
};

const pick = (map: Record<string, string>, key: string | null) =>
  key && Object.hasOwn(map, key) ? map[key] : null;

export function SignIn() {
  const { actor, signIn, providers = [] } = useSession();
  const next = nextPath();
  const error = pick(ERRORS, query('error'));
  const done = pick(DONE, query('done'));
  const left = query('left');
  const leaving =
    query('done') === 'deleted' && isSignInProvider(left) && LEAVING[left]
      ? { ...LEAVING[left], name: SIGN_IN_PROVIDERS[left] }
      : null;

  if (done && query('done') === 'partial')
    return (
      <Shell>
        <Notice
          title="One step left"
          action={
            <div className="actions">
              <a className="btn btn-primary" href="/api/auth/finish">
                Remove my email
              </a>
              <ButtonLink to="/" kind="secondary">
                Later
              </ButtonLink>
            </div>
          }
        >
          {done}
        </Notice>
      </Shell>
    );
  if (done)
    return (
      <Shell>
        <Notice
          title={query('done') === 'guest' ? 'Guest data deleted' : 'Account deleted'}
          action={<ButtonLink to="/">See all games</ButtonLink>}
        >
          {done}
          {leaving && (
            <>
              {' '}
              {leaving.steps}{' '}
              <a className="text-link" href={leaving.href} rel="noopener noreferrer">
                More from {leaving.name}
              </a>
            </>
          )}
        </Notice>
      </Shell>
    );
  if (query('error') === 'suspended' && !hasAccount(actor))
    return (
      <Shell>
        <Suspended until={Number(query('until'))} />
        <footer className="foot">
          <Slot name="signin.footer" props={{}} />
        </footer>
      </Shell>
    );
  if (hasAccount(actor))
    return (
      <Shell>
        <Notice
          title={`You're signed in as ${actor.name}`}
          action={<ButtonLink to={next}>Continue</ButtonLink>}
        />
      </Shell>
    );
  if (!signIn)
    return (
      <Shell>
        <Notice
          title="Sign-in isn't available"
          action={<ButtonLink to="/">See all games</ButtonLink>}
        >
          You can still play as a guest.
        </Notice>
      </Shell>
    );
  return (
    <Shell>
      <Notice
        title={
          error ? "Couldn't sign in" : actor.guest ? 'Create your account' : 'Sign in to Zolvery'
        }
        action={
          <a className="btn btn-primary" href={authPath(next)}>
            {error ? 'Try again' : `Continue with ${providerNames(providers, 'email')}`}
          </a>
        }
      >
        {error ??
          (actor.guest
            ? `A new account keeps the name ${actor.name} and your results. If you sign in to one you already have, your games come along where they can.`
            : 'Keep your scores and join leaderboards. New here? You can create an account next.')}
      </Notice>
      <footer className="foot">
        <Slot name="signin.footer" props={{}} />
      </footer>
    </Shell>
  );
}

/** Stands in for the identity provider during development. */
export function DevSignIn() {
  const [code, setCode] = useState('dev');
  return (
    <Shell narrow>
      <h1 className="heading">Development sign-in</h1>
      <p className="muted">This server uses test accounts. Any name works.</p>
      <form className="form" action="/api/auth/callback" method="get">
        <input type="hidden" name="state" value={query('state') ?? ''} />
        <label className="field">
          Test account
          <input
            name="code"
            value={code}
            required
            pattern="[a-z0-9\-]{1,30}"
            title="Lowercase letters, numbers, and hyphens"
            autoComplete="off"
            onChange={(e) => setCode(e.target.value.toLowerCase())}
          />
        </label>
        <div className="actions">
          <Button type="submit" kind="primary">
            Sign in
          </Button>
        </div>
      </form>
    </Shell>
  );
}

export function Welcome() {
  const { actor } = useSession();
  return (
    <Shell narrow>
      {hasAccount(actor) ? (
        <ChooseName />
      ) : (
        <SignInFirst title="Sign in first">Sign in to choose your display name.</SignInFirst>
      )}
    </Shell>
  );
}

function ChooseName() {
  const { actor } = useSession();
  const [agreed, setAgreed] = useState(false);
  const account = useApi<Account>('/account');
  const next = nextPath();
  const named = account.status === 'ready' && account.data.named;
  useEffect(() => {
    if (named) navigate(next, true);
  }, [named, next]);
  return (
    <Load of={account}>
      {(a) =>
        !a.named && (
          <>
            <h1 className="heading">Welcome to Zolvery</h1>
            <p className="muted">Choose the name you'll play under.</p>
            <NameForm
              initial={a.name}
              action="Continue"
              before={async () => {
                if (!actor.terms) return;
                if (!agreed) throw new Error('Accept the terms of use to continue');
                await acceptTerms();
              }}
              onSaved={() => navigate(next, true)}
            >
              {actor.terms && <AgreeToTerms on={agreed} onChange={setAgreed} />}
            </NameForm>
            {actor.terms && (
              <p className="hint acct-skip">
                Rather not?{' '}
                <Link className="text-link" to="/account">
                  Go to your account
                </Link>{' '}
                to sign out or delete it.
              </p>
            )}
          </>
        )
      }
    </Load>
  );
}
