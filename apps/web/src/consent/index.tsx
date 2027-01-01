import { useEffect, useState } from 'react';
import { APPLE_DISCONNECT, SUSPENDED_DAYS, suspendedUntil } from 'zolvery/platform';
import { leave } from '../account/parts';
import { useAction } from '../app/actions';
import { useSession } from '../app/api';
import { bridge } from '../app/bridge';
import { defineFeature, type Slots } from '../app/features';
import { fullDate } from '../app/format';
import { Button, later, Notice, Problem } from '../app/ui';
import { Reach, useContact } from '../privacy/policy';
import { linker, VISITOR } from './link';

const links = bridge?.platform === 'ios' ? linker(bridge) : null;
if (links)
  bridge?.on('resume', () => {
    void links.retry();
  });

function Linking() {
  const { actor, offline } = useSession();
  const { id } = actor;
  useEffect(() => {
    if (!links || offline) return;
    if (id) void links.link(id);
    else links.left();
  }, [id, offline]);
  return null;
}

const useApple = () => !!useSession().providers?.includes('apple');

const Disconnect = () => (
  <a href={APPLE_DISCONNECT} rel="noopener noreferrer">
    Apple's instructions
  </a>
);

/** Shown when someone signs in to a suspended account, which is deleted at `until`. */
export function Suspended({ until }: { until: number }) {
  const apple = useApple();
  const [asking, setAsking] = useState(false);
  const contact = useContact();
  const act = useAction();
  if (asking)
    return (
      <>
        <Notice
          title="Delete this account?"
          action={
            <div className="actions">
              <Button
                kind="primary"
                disabled={act.busy}
                onClick={() => act.run(() => leave('/auth/leave'))}
              >
                Delete permanently
              </Button>
              <Button kind="quiet" disabled={act.busy} onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          }
        >
          Your profile, matches, and results will be gone for good. Sign in once more to confirm.
        </Notice>
        <Problem>{act.error}</Problem>
      </>
    );
  const now = Date.now();
  const when =
    !(until > 0) || until > suspendedUntil(now) + 86_400_000
      ? `${SUSPENDED_DAYS} days after it was suspended`
      : until <= now
        ? 'soon'
        : `on ${fullDate(until)}`;
  return (
    <Notice
      title="This account is suspended"
      more={
        apple && (
          <>
            If you sign in with Apple, deleting the account yourself also disconnects it from Apple.
            After we delete it, you can disconnect it with <Disconnect />.
          </>
        )
      }
      action={<Button onClick={() => setAsking(true)}>Delete account</Button>}
    >
      A parent or guardian withdrew permission to use Zolvery, so this account can't be used. We'll
      permanently delete it {when} unless we restore access first.
      {contact && (
        <>
          {' '}
          If you think this is a mistake, <Reach contact={contact} /> before then.
        </>
      )}
    </Notice>
  );
}

function Privacy({ emailStays }: Slots['privacy.section']) {
  const apple = useApple();
  return (
    <>
      <h3>Age checks in the app</h3>
      <p>
        Where the law requires it, the Zolvery app you download from Apple asks Apple for your age
        range to check that you are 13 or older. The app uses the answer only for that check. It
        doesn't store your age range or send it to us.
      </p>
      <p>
        When you play in that app with an account, as a guest, or in a daily game without an
        account, the app sends us a record from Apple that proves where the app came from. From it
        we keep only an identifier Apple gives your download of Zolvery, whether it came from the
        public release or a test version, and when we linked it to you. We do this for every player,
        whatever their age. We use it only to find your account if a parent or guardian withdraws
        permission for you to use the app. Nobody else sees it.
      </p>
      <p>
        If that permission is withdrawn, we suspend every account and guest linked to that download,
        except our moderators' accounts. We sign them out everywhere, turn off their notifications,
        take them out of open tables, and hide their profile and results. We keep a note that the
        account is suspended and when that happened. Our moderators can see suspended accounts and
        may get an email that counts them without naming anyone. For 30 days we also keep the
        identifier of Apple's message, without yours, so that we act on it once. The identifier of
        your download moves with you when a guest signs in, and we delete it with your account or
        guest data.
      </p>
      <p>
        {SUSPENDED_DAYS} days after suspending an account, we delete it the same way as if you had
        deleted it yourself, unless we restore access before then. When unusually many come due at
        once, we wait for a moderator to check them. If we restore access, we keep the random
        identifier of your account and when it was suspended for 40 days, so that restoring a backup
        doesn't suspend it again. Suspended guest data goes when it expires, and no later than that.
        To delete a suspended account sooner, sign in and choose Delete account.
        {emailStays &&
          " When we delete a suspended account ourselves, your email stays with Amazon Cognito until we can remove it. We keep Cognito's identifier for you until then, and the next time you sign in with that email we'll ask you to finish removing it."}
      </p>
      {apple && (
        <p>
          If you use Sign in with Apple, we need you to confirm with Apple before we can end that
          connection, so it stays in place when we delete a suspended account ourselves. Deleting
          the account yourself ends it
          {emailStays ? ', and so does finishing the removal later' : ''}. You can also end it at
          any time by following <Disconnect />.
        </p>
      )}
    </>
  );
}

const Suspensions = later(() => import('./suspended').then((m) => m.Suspensions), null);

export default defineFeature({
  moderation: [{ area: 'reports', order: 50, component: Suspensions }],
  slots: {
    'app.overlay': links ? [{ component: Linking }] : [],
    'privacy.section': [{ order: 20, component: Privacy }],
  },
  // A daily game gives a visitor a session the page isn't told about.
  watch: (_, mode, actor) =>
    links && mode !== 'local' && actor && !actor.id
      ? {
          open: () => {
            void links.link(VISITOR);
            return undefined;
          },
        }
      : null,
});
