import { type ReactNode, useCallback, useState } from 'react';
import { can, signInPath } from 'zolvery/platform';
import { useSession } from '../app/api';
import { usePath } from '../app/router';
import { ButtonLink, Notice } from '../app/ui';

export function ago(at: number, now = Date.now()) {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(at).toLocaleDateString();
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Runs one action at a time and keeps its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: () => setError(null) };
}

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
  return frame(
    <Notice
      title="Making games is by invitation"
      action={<ButtonLink to="/">Play games</ButtonLink>}
    >
      For now only invited makers can build and publish on Zolvery.
    </Notice>,
  );
}
