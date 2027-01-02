// What an author is told while their own entry is out of sight.
import type { ReactNode } from 'react';
import { TERMS_PATH, type VoteSheet } from 'zolvery/platform';
import { Link } from '../app/router';

const Outside = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

/** `closed` says judging is over. `options` sits beside an entry its author may still withdraw. */
export function Gone({
  sheet: { ownGone, ownScreening },
  closed,
  options,
}: {
  sheet: Pick<VoteSheet, 'ownGone' | 'ownScreening'>;
  closed?: boolean;
  options?: ReactNode;
}) {
  const waits = ownGone === 'held' || ownGone === 'pending';
  const rule = ownScreening?.rule;
  const line =
    ownGone === 'withdrawn' ? (
      'You withdrew your entry.'
    ) : ownGone === 'held' ? (
      'Your entry is on hold while a moderator looks at it.'
    ) : ownGone === 'pending' ? (
      closed ? (
        "Your entry couldn't be checked before judging closed."
      ) : (
        'Your entry will appear once it has been checked.'
      )
    ) : rule ? (
      <>
        Your entry was removed because it may break the{' '}
        <Link className="text-link" to={TERMS_PATH}>
          rules
        </Link>{' '}
        on {rule}.
      </>
    ) : (
      'Your entry is hidden.'
    );
  return (
    <>
      {waits && options ? (
        <div className="judge-own">
          <p className="muted board-own">{line}</p>
          {options}
        </div>
      ) : (
        <p className="muted">{line}</p>
      )}
      {ownScreening?.support && (
        <p className="muted">
          If you're going through something hard, you can talk to someone now. In the US and Canada,
          call or text 988. Elsewhere,{' '}
          <Outside href="https://findahelpline.com">Find A Helpline</Outside> lists free support
          near you.
        </p>
      )}
    </>
  );
}
