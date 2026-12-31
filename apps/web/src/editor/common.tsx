import type { ReactNode } from 'react';
import { billingOn, can, hasAccount, signInPath } from 'zolvery/platform';
import { useSession } from '../app/api';
import { Locked } from '../app/registry';
import { usePath } from '../app/router';
import { ButtonLink, Notice } from '../app/ui';

/** Shows its children to those who may keep drafts. */
export function MakersOnly({
  children,
  frame = (n) => n,
  invited = false,
}: {
  children: ReactNode;
  /** True for pages only invited makers use. */
  invited?: boolean;
  frame?: (notice: ReactNode) => ReactNode;
}) {
  const { actor, signIn, offline } = useSession();
  const path = usePath();
  if (can(actor, invited ? 'game.create' : 'draft.create')) return children;
  if (offline)
    return frame(
      <Notice
        title="This page needs a connection"
        action={<ButtonLink to="/">See all games</ButtonLink>}
      >
        Connect to the internet to make games.
      </Notice>,
    );
  if (!hasAccount(actor) && signIn)
    return frame(
      <Notice
        title="Sign in to make games"
        action={<ButtonLink to={signInPath(path)}>Sign in</ButtonLink>}
      >
        {billingOn(actor)
          ? 'Build and play games of your own here.'
          : 'Invited makers build and publish games here.'}
      </Notice>,
    );
  if (actor.hidden)
    return frame(
      <Notice
        title="Your account is hidden"
        action={<ButtonLink to="/account">See your account</ButtonLink>}
      >
        A moderator hid your account, so making games is off for now.
      </Notice>,
    );
  const closed = (
    <Notice
      title="Making games is by invitation"
      action={<ButtonLink to="/">See all games</ButtonLink>}
    >
      For now only invited makers can build and publish on Zolvery.
    </Notice>
  );
  return frame(Locked && !invited ? <Locked otherwise={closed} /> : closed);
}
