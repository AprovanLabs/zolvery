import { profilePath } from 'zolvery/platform';
import { Avatar, Problem, useAction } from '../account/parts';
import { ago } from '../app/actions';
import { Link } from '../app/router';
import { Button, Section } from '../app/ui';
import { useBlocks } from './blocks';

export function BlockedList() {
  const blocks = useBlocks();
  const act = useAction();
  if (!blocks.list && !blocks.error) return null;
  return (
    <Section title="Blocked players" aside={blocks.list?.length || undefined}>
      <Problem>{act.error ?? blocks.error}</Problem>
      {blocks.error && !blocks.list && (
        <Button kind="quiet" onClick={() => blocks.reload()}>
          Try again
        </Button>
      )}
      {blocks.list &&
        (blocks.list.length ? (
          <ul className="acct-list">
            {blocks.list.map((b) => (
              <li key={b.id}>
                <Link to={profilePath(b.id)} className="acct-grow acct-person">
                  <Avatar name={b.name} />
                  <span>
                    {b.name}
                    <small>Blocked {ago(b.at)}</small>
                  </span>
                </Link>
                <Button
                  kind="quiet"
                  disabled={act.busy}
                  aria-label={`Unblock ${b.name}`}
                  onClick={() => act.run(() => blocks.set(b.id, false))}
                >
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="acct-empty">
            You haven't blocked anyone. Block a player from their profile, a leaderboard, or an
            online table.
          </p>
        ))}
    </Section>
  );
}
