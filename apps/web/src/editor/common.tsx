import type { ReactNode } from 'react';
import { can, signInPath } from 'zolvery/platform';
import { useSession } from '../app/api';
import { usePath } from '../app/router';
import { ButtonLink, Notice } from '../app/ui';

export { ago, useAction } from '../app/actions';
export { plural } from '../boards/format';

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p className="mk-error" role="alert">
      {children}
    </p>
  ) : null;
}

/** Shows its children to makers only. */
export function MakersOnly({
  children,
  frame = (n) => n,
}: {
  children: ReactNode;
  frame?: (notice: ReactNode) => ReactNode;
}) {
  const { actor, signIn, offline } = useSession();
  const path = usePath();
  if (can(actor, 'game.create')) return children;
  if (offline)
    return frame(
      <Notice
        title="This page needs a connection"
        action={<ButtonLink to="/">Play games</ButtonLink>}
      >
        Connect to the internet to make games.
      </Notice>,
    );
  if (!actor.id && signIn)
    return frame(
      <Notice
        title="Sign in to make games"
        action={<ButtonLink to={signInPath(path)}>Sign in</ButtonLink>}
      >
        Invited makers build and publish games here.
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
  return frame(
    <Notice
      title="Making games is by invitation"
      action={<ButtonLink to="/">Play games</ButtonLink>}
    >
      For now only invited makers can build and publish on Zolvery.
    </Notice>,
  );
}
